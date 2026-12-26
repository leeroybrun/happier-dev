import { readManagedServiceResponseJson } from '@/plugins/testkit/managedServiceResponse';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ManagedServiceSpec } from '@happier-dev/plugin-sdk/managed-services';
import type { AgentPreflightSessionControlsProbeContextV1 } from '@happier-dev/plugin-sdk/agents/runtime';
import { writeExecutableShimSync } from '@/testkit/fs/executableShim';
import { createManagedServicesOwner } from '@/plugins/runtime/invocation/services/managedServicesOwner';
import { createManagedServiceProcessSupervisorHost } from '@/plugins/runtime/invocation/services/managedProcessSupervisor';
import { projectAgentPreflightSessionControlsCatalogEntry } from './agentCatalogEntryHooks';
import { OPENCODE_PREFLIGHT_SESSION_CONTROLS } from '../../../../../../packages/plugins/opencode/src/agent/preflight/models';

export async function createManagedPreflightFixture(
  openCodeModes?: Readonly<{ bindProbe: boolean; requireDataHome?: boolean }>,
  callbackMethod: 'probeCatalogs' | 'probeModes' = 'probeCatalogs',
  sessionId?: string,
) {
  const root = await mkdtemp(join(tmpdir(), 'happier-managed-preflight-'));
  const script = join(root, 'server.cjs');
  const pendingMarker = join(root, 'inventory-pending');
  await writeFile(script, `const http=require('node:http');const args=process.argv.slice(2);if(args.includes('--version')){process.stdout.write('1.18.33');process.exit(0);}if (${Boolean(openCodeModes?.requireDataHome)} && process.env.XDG_DATA_HOME !== ${JSON.stringify(root)}) process.exit(1);const port=Number(args[args.indexOf('--port')+1]);http.createServer((req,res)=>{if(req.url==='/pending'||req.url==='/agent?pending'){require('node:fs').writeFileSync(${JSON.stringify(pendingMarker)},'pending');return;}res.setHeader('content-type','application/json');
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/api/plugin') return res.end(JSON.stringify({data: [{id: 'fixture'}]}));
    if (path === '/api/provider') return res.end(JSON.stringify({data: [{id: 'native-source'}]}));
    if (path === '/api/model') return res.end(JSON.stringify({data: [
      {id: 'native-model', providerID: 'native-source', name: 'Native model', capabilities: {input: ['text']}},
    ]}));
    const reply=()=>res.end(JSON.stringify(req.url.startsWith('/agent')?[{name:'build',description:'Native build mode'},{name:'custom-review',description:'Project mode'}]:{commands:[{name:'project-command'}],skills:[],cwd:process.cwd(),selected:process.env.SELECTED_NATIVE,authenticated:req.headers.authorization==='Basic '+Buffer.from('native:'+process.env.NATIVE_TEST_PASSWORD).toString('base64'),pid:process.pid}));if(req.url==='/agent?delayed')setTimeout(reply,300);else reply();}).listen(port,'127.0.0.1');`);
  const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
  const executable = writeExecutableShimSync({ dir: root, fileName: process.platform === 'win32' ? 'native.cmd' : 'native', contents: process.platform === 'win32' ? `@echo off\r\n"${process.execPath}" "${script}" %*\r\n` : `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(script)} "$@"\n` });
  const owner = createManagedServicesOwner({
    processSupervisorHost: createManagedServiceProcessSupervisorHost({ custodyOwner: 'daemon' }),
    dependencies: { status: async () => { throw new Error('not used'); }, ensure: async () => { throw new Error('not used'); }, update: async () => { throw new Error('not used'); }, remove: async () => { throw new Error('not used'); } },
    resolveScope: (scope) => scope,
    registerRawForRedaction: () => {},
  });
  const spec: ManagedServiceSpec = { id: 'catalog-probe', mode: { kind: 'spawn', launch: { executable: { kind: 'systemTool', id: 'native' }, args: ['serve'], cwd: { root: 'workspace', relativePath: '' } }, endpoint: { kind: 'assignAndInject', host: '127.0.0.1', port: { kind: 'allocated' }, inject: { argument: '--port' } } }, healthCheck: { kind: 'http', target: { kind: 'servicePath', path: '/health' } }, clientAccess: { kind: 'hostBasic', username: 'native', injectPasswordEnvironmentKey: 'NATIVE_TEST_PASSWORD' } };
  let pid: number | undefined;
  let inventoryStarted!: () => void;
  const inventory = new Promise<void>((resolve) => { inventoryStarted = resolve; });
  const inspect = async (context: AgentPreflightSessionControlsProbeContextV1) => await context.withDeclaredManagedService(spec, async (client) => {
    const response = await client.request({ pathAndQuery: '/catalog' });
    const payload = await readManagedServiceResponseJson(response);
    if (typeof payload !== 'object' || payload === null || !('pid' in payload) || typeof payload.pid !== 'number') {
      throw new Error('Managed preflight fixture returned no process identity');
    }
    pid = payload.pid;
    if (callbackMethod === 'probeModes') {
      inventoryStarted();
      const modes = await client.request({ pathAndQuery: context.accountSettings?.wait === true ? '/agent?pending' : '/agent?delayed' });
      return await readManagedServiceResponseJson(modes);
    }
    if (context.accountSettings?.wait === true) await client.request({ pathAndQuery: '/pending' });
    return payload;
  });
  const projected = projectAgentPreflightSessionControlsCatalogEntry({
    agentId: openCodeModes ? 'opencode' : 'fixture.native', systemTools: (openCodeModes
      ? ['opencode-cli', 'opencode-cli-stable', 'opencode-cli-v2'] : ['native'])
      .map(id => ({ id, title: 'Native', executableNames: [executable] })),
    preflightSessionControls: openCodeModes ? { ...OPENCODE_PREFLIGHT_SESSION_CONTROLS,
      ...(openCodeModes.bindProbe ? {} : { probeModes: undefined }) } : {
      managedServiceCommands: [{ toolId: 'native', args: ['serve'], environmentKeys: ['SELECTED_NATIVE', 'NATIVE_TEST_PASSWORD'], ci: 'omit' }],
      [callbackMethod]: inspect,
    },
    retirementSignal: new AbortController().signal, isCurrent: () => true,
    bindManagedServices: ({ exec, signal }) => owner.bindScope({ occurrenceId: 'test-occurrence', pluginId: 'fixture.native', contributionQualifiedId: 'fixture.native/agents/native', operationId: 'test-preflight', sessionId, signal, isOccurrenceCurrent: () => true }, exec),
  });
  const adapter = await projected.getPreflightSessionControlsProbeAdapter?.();
  return { root, adapter, inventory, pendingMarker, pid: () => pid, stop: () => owner.dispose(), dispose: async () => { await owner.dispose(); await rm(root, { recursive: true, force: true }); } };
}

