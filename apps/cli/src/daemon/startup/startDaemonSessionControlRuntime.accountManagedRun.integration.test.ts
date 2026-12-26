import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { FeaturesResponseSchema } from '@happier-dev/protocol';
import { createStreamingSpeechTextChunker } from '@happier-dev/protocol/voice/speechText';
import { expect, it } from 'vitest';
import { bindBackgroundTaskBrokerRequest, bindBackgroundTaskGeneration } from '@/providers/broker/backgroundTaskRequest';
import { setActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createAttachedManagedRunFixture } from './startDaemonSessionControlRuntime.accountManagedRun.testkit';

it('admits exact Account Run proofs, recovers only captured proofs after transport loss, isolates release, and refuses an Account lifetime replacement', async () => {
  let homeAvailable = true;
  let runAuthorityReads = 0;
  const fixture = await createAttachedManagedRunFixture({ resolveRunAuthority: request => {
    runAuthorityReads++;
    if (!homeAvailable) throw new Error('Authenticated Home RPC unavailable');
    return { status: 'current', executionRunId: request.executionRunId, occurrenceId: request.expectedOccurrenceId!,
      parentSessionId: 'parent-session', intent: 'review', runtimeState: 'idle', teamCredentialProviderModel: null };
  } });
  const { dispatch, proof } = fixture;
  try {
    const opened = await dispatch({ kind: 'provider_managed.binding.open', requestId: 'open', ...proof });
    expect(opened, JSON.stringify(opened)).toMatchObject({ ok: true, result: { kind: 'provider_managed.binding' } });
    if (!opened.ok || opened.result.kind !== 'provider_managed.binding') throw new Error('Expected real private consumer');
    expect(runAuthorityReads).toBe(1);
    const physicalPid = Number(await readFile(join(fixture.directory, 'gateway-started'), 'utf8'));
    expect(physicalPid).toBeGreaterThan(0);
    const send = (binding: typeof opened.result) => fetch(`${binding.endpointUrl}/responses`, {
      method: 'POST', headers: binding.headers, body: JSON.stringify({ model: 'example', input: 'hello' }),
    });
    expect((await send(opened.result)).ok).toBe(true);
    expect((await send(opened.result)).ok).toBe(true);
    expect(runAuthorityReads).toBe(1);
    const changed = await dispatch({ kind: 'provider_managed.binding.read', requestId: 'tampered', ...proof,
      bindingId: opened.result.bindingId, modelId: 'different-model' });
    expect(changed).toMatchObject({ ok: false, error: { code: 'provider_endpoint_unavailable' } });
    expect((await send(opened.result)).ok).toBe(true);

    const secondProof = { ...proof, executionRunId: 'run-second', executionRunOccurrenceId: 'second-occurrence' };
    const second = await dispatch({ kind: 'provider_managed.binding.open', requestId: 'second', ...secondProof });
    if (!second.ok || second.result.kind !== 'provider_managed.binding') throw new Error(JSON.stringify(second));
    expect(second.result.headers).not.toEqual(opened.result.headers);
    expect((await send(second.result)).ok).toBe(true);
    expect(Number(await readFile(join(fixture.directory, 'gateway-started'), 'utf8'))).toBe(physicalPid);
    await expect(dispatch({ kind: 'provider_managed.binding.close', requestId: 'close', bindingId: opened.result.bindingId }))
      .resolves.toMatchObject({ ok: true, result: { kind: 'provider_managed.binding.closed' } });
    await expect(send(opened.result)).rejects.toBeDefined();
    expect((await send(second.result)).ok).toBe(true);

    // Lost process-private cleanup handles do not change the captured proof.
    const recovered = await dispatch({ kind: 'provider_managed.binding.read', requestId: 'recovered', ...proof,
      bindingId: opened.result.bindingId });
    if (!recovered.ok || recovered.result.kind !== 'provider_managed.binding') throw new Error(JSON.stringify(recovered));
    expect((await send(recovered.result)).ok).toBe(true);
    expect(Number(await readFile(join(fixture.directory, 'gateway-started'), 'utf8'))).toBe(physicalPid);
    await dispatch({ kind: 'provider_managed.binding.close', requestId: 'close-recovered', bindingId: recovered.result.bindingId });
    expect((await send(second.result)).ok).toBe(true);

    // An admitted call uses its captured Run proof and local lifetime; losing
    // the admission RPC does not re-decide it on each later model request.
    homeAvailable = false;
    const readsBeforeContinuedTurn = runAuthorityReads;
    await expect(dispatch({ kind: 'provider_managed.binding.read', requestId: 'home-outage', ...secondProof,
      bindingId: second.result.bindingId })).resolves.toMatchObject({ ok: true, result: { kind: 'provider_managed.binding' } });
    expect((await send(second.result)).ok).toBe(true);
    expect(runAuthorityReads).toBe(readsBeforeContinuedTurn);
    // End releases the existing listener. Reopening is a new admission and
    // requires the original Run authority again, never an inference replay.
    await dispatch({ kind: 'provider_managed.binding.close', requestId: 'close-second', bindingId: second.result.bindingId });
    await expect(send(second.result)).rejects.toBeDefined();
    await expect(dispatch({ kind: 'provider_managed.binding.read', requestId: 'home-unavailable-new-admission', ...secondProof,
      bindingId: second.result.bindingId })).resolves.toMatchObject({ ok: false, error: { code: 'provider_endpoint_unavailable' } });
    homeAvailable = true;
    const afterOutage = await dispatch({ kind: 'provider_managed.binding.read', requestId: 'home-restored', ...secondProof,
      bindingId: second.result.bindingId });
    expect(afterOutage).toMatchObject({ ok: true, result: { kind: 'provider_managed.binding' } });
    if (!afterOutage.ok || afterOutage.result.kind !== 'provider_managed.binding') throw new Error(JSON.stringify(afterOutage));
    expect(afterOutage.result.headers).not.toEqual(second.result.headers);
    expect((await send(afterOutage.result)).ok).toBe(true);

    setActiveAccountSettingsSnapshot({ ...fixture.snapshot, scopeKey: 'another-account-scope' });
    await expect(dispatch({ kind: 'provider_managed.binding.read', requestId: 'scope-changed', ...secondProof,
      bindingId: afterOutage.result.bindingId })).resolves.toMatchObject({ ok: false, error: { code: 'provider_endpoint_unavailable' } });
    await expect(send(afterOutage.result)).rejects.toBeDefined();
    await expect(dispatch({ kind: 'provider_managed.binding.read', requestId: 'no-fallback', ...secondProof }))
      .resolves.toMatchObject({ ok: false, error: { code: 'provider_endpoint_unavailable' } });
  } finally { await fixture.cleanup(); }
});

it('delivers speech before a brokered Account response ends and aborts upstream on Stop', { timeout: 60_000 }, async () => {
  const upstreamClosed = Promise.withResolvers<void>();
  let upstreamRequests = 0;
  const upstream = createServer((_request, response) => {
    upstreamRequests++;
    response.on('close', upstreamClosed.resolve);
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.write('data: {"type":"response.output_text.delta","delta":"Ready. Next."}\n\n');
  });
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const address = upstream.address();
  let fixture: Awaited<ReturnType<typeof createAttachedManagedRunFixture>> | undefined;
  let snapshotId: string | undefined;
  try {
    if (!address || typeof address === 'string') throw new Error('Expected upstream address');
    fixture = await createAttachedManagedRunFixture({
      issuedRequester: true,
      upstreamUrl: `http://127.0.0.1:${address.port}`,
      resolveRunAuthority: request => ({ status: 'current', executionRunId: request.executionRunId,
        occurrenceId: request.expectedOccurrenceId!, parentSessionId: 'parent-session', intent: 'voice_agent',
        runtimeState: 'idle', teamCredentialProviderModel: null }),
      browserStartup: { resolveServerFeaturesSnapshot: () => ({ status: 'ready', features: FeaturesResponseSchema.parse({
        features: { providers: { enabled: true } },
      }) }) },
    });
    const backendTarget = { kind: 'backend', backendId: fixture.fixture.agentId } as const;
    const acquired = await fixture.dispatch({ kind: 'execution_run.snapshot.acquire_v1', backendTarget });
    if (!acquired.ok || acquired.result.kind !== 'execution_run.snapshot') throw new Error('Expected Run snapshot');
    snapshotId = acquired.result.snapshotId;
    const prepared = await fixture.dispatchRequest({ v: 1,
      context: { token: 'a'.repeat(43), sessionId: 'parent-session', executionRunSnapshotId: snapshotId },
      operation: { kind: 'execution_run.provider.prepare_v1', backgroundTaskDirect: 'voice_auto', backendTarget,
        selection: { agentTargetKey: fixture.fixture.agentTargetKey, providerConnectionId: 'run-gateway', modelId: 'example' },
        agentId: fixture.fixture.agentId, runId: fixture.proof.executionRunId,
        controllerOccurrenceId: fixture.proof.executionRunOccurrenceId,
        expectedAccountSettingsScopeKey: fixture.proof.expectedAccountSettingsScopeKey },
    });
    if (!prepared.ok || prepared.result.kind !== 'execution_run.provider.prepared'
      || !prepared.result.ok || !prepared.result.voiceStreamingEndpoint) throw new Error(JSON.stringify(prepared));
    const endpoint = prepared.result.voiceStreamingEndpoint;
    const request = bindBackgroundTaskBrokerRequest(endpoint);
    const refused = await request(endpoint.route.path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'outside-the-run' }),
    });
    expect(await refused.json()).toMatchObject({ error: { code: 'model_not_allowed' } });
    expect(upstreamRequests).toBe(0);

    const send = bindBackgroundTaskGeneration({ ...endpoint, request }).createStreaming?.([]);
    if (!send) throw new Error('Expected a streaming Voice sender');
    const controller = new AbortController();
    const chunker = createStreamingSpeechTextChunker();
    const speech = Promise.withResolvers<string>();
    const pending = send({ text: 'Start', signal: controller.signal, onTextDelta: delta => {
      for (const sentence of chunker.push(delta)) speech.resolve(sentence);
    } }).then(value => ({ value }), error => ({ error }));
    try {
      await expect(Promise.race([speech.promise, pending])).resolves.toBe('Ready.');
      expect(upstreamRequests).toBe(1);
    } finally {
      controller.abort();
    }
    await expect(pending).resolves.toMatchObject({ error: { name: 'AbortError' } });
    await upstreamClosed.promise;
  } finally {
    upstream.closeAllConnections();
    await new Promise<void>(resolve => upstream.close(() => resolve()));
    try {
      if (snapshotId) {
        await expect(fixture!.dispatch({ kind: 'execution_run.snapshot.release_v1', snapshotId }))
          .resolves.toMatchObject({ ok: true, result: { kind: 'execution_run.snapshot.released' } });
      }
    } finally {
      await fixture?.cleanup();
    }
  }
});
