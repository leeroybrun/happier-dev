import * as React from 'react';
import {
  DatabaseConnectionSavedSecretReadResultV1Schema, DATABASE_DESCRIBE_ACTION_ID_V1, DATABASE_TARGETS_CONNECT_ACTION_ID_V1,
  DATABASE_TARGETS_FORGET_ACTION_ID_V1, DatabaseTargetsForgetResultV1Schema, DatabaseTeamLoginRetirementV1Schema,
  type DatabaseTargetsConnectInputV1,
} from '@happier-dev/database-protocol';
import { databaseActionLocalIdV1, isPluginActionApprovalRequestCreated, PersonalSavedSecretListResultV1Schema } from '@happier-dev/plugin-sdk/actions';
import { DatabaseDescriptorV1Schema, type DatabaseDescriptorV1 } from '@happier-dev/plugin-sdk/database';
import { PluginError } from '@happier-dev/plugin-sdk';
import { defineProtocolLiteral, defineProtocolObject, defineProtocolString, projectNativeJsonValueForTransport } from '@happier-dev/plugin-sdk/protocol';
import { Action, Button, CodeBlock, ErrorState, FlowSheet, Form, ModalCardFooterActions, Row, SelectionTiles, Stack, Text, TextField, usePluginTranslation } from '@happier-dev/plugin-ui';
import { Checkbox, SavedSecretChoiceList, useSurfaceContext } from '@happier-dev/plugin-ui/components';
import {
  projectPluginActionControlExecutionV1, projectPluginActionRejectionV1, usePluginHostApi, type PluginActionExecution,
  usePluginUiEphemeralSharedScope,
} from '@happier-dev/plugin-ui/hostApi';
import { mintOneTimeConnectionId } from '../../targetIdentity.js';
import { holdOneTimeConnection } from './oneTimeConnection.js';
import {
  DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1, DATABASE_CONNECTION_SAVE_FOR_TEAM_ACTION_LOCAL_ID_V1,
  DATABASE_CONNECTION_SHARE_READ_ONLY_ACTION_LOCAL_ID_V1, DATABASE_CONNECTION_SHARED_SECRET_ID, DATABASE_CONNECTION_SHARED_SECRET_PURPOSE,
  DATABASE_CONNECTION_UNSHARE_ACTION_LOCAL_ID_V1,
} from '../../actionIdsDatabaseConnections.js';
import { databaseActionSettlement } from '../actionSettlement.js';
import { useSomebodyElsesComputer } from '../hooks.js';
import { WorkbenchOperationError } from '../operationError.js';
import type { WorkbenchLaunchInput } from './mount.js';
import { openWorkbenchPage } from './openWorkbenchPage.js';
import { TeamField, useSavedQueryTeams } from './SavedQueries.js';

const connectAction = databaseActionLocalIdV1(DATABASE_TARGETS_CONNECT_ACTION_ID_V1);
const describeAction = databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1);
const forgetAction = databaseActionLocalIdV1(DATABASE_TARGETS_FORGET_ACTION_ID_V1);
const DatabaseConnectionUnshareResultSchema = defineProtocolObject({
  ok: defineProtocolLiteral(true),
  sharedSecretRef: defineProtocolString({ minLength: 1 }).optional(),
  teamLogin: DatabaseTeamLoginRetirementV1Schema.optional(),
}, { policy: 'closed' });
type WorktreeScope = Extract<WorkbenchLaunchInput['scope'], { kind: 'worktree' }>;
/** Without a checkout, the page's Machine reaches the database. */
type MachineScope = Extract<DatabaseTargetsConnectInputV1['scope'], { kind: 'machine' }>;

/**
 * Connecting a database is one flow sheet, whichever page asks: the Databases page (its Machine reaches the server), a
 * Project's Databases section or the rail (which also offer a file of that checkout). A closed sheet holds no address.
 */
export function ConnectDatabaseSheet({ open, scope, onConnected, onFileOpened, onCancel }: Readonly<{
  open: boolean;
  scope: WorktreeScope | MachineScope;
  onConnected(descriptor: DatabaseDescriptorV1): void;
  onFileOpened?(): void;
  onCancel(): void;
}>) {
  const t = usePluginTranslation();
  return <FlowSheet open={open} onOpenChange={next => { if (!next) onCancel(); }} testID="database-connect"
    title={t('plugins.database.connect.open', 'Connect a database')}
    subtitle={scope.kind === 'worktree'
      ? t('plugins.database.connect.description', 'Choose a database server’s Saved Secret or a SQLite file in this checkout. Happier tests it, then opens it.')
      : t('plugins.database.connect.machineDescription', 'Choose or add the database’s address. The Machine chosen on this page connects to it.')}>
    {!open ? null : scope.kind === 'worktree'
      ? <CheckoutConnection scope={scope} onConnected={onConnected} onFileOpened={onFileOpened ?? onCancel} onCancel={onCancel} />
      : <SavedSecretConnection scope={scope} onConnected={onConnected} onCancel={onCancel} />}
  </FlowSheet>;
}

function CheckoutConnection({ scope, onConnected, onFileOpened, onCancel }: Readonly<{
  scope: WorktreeScope;
  onConnected(descriptor: DatabaseDescriptorV1): void;
  onFileOpened(): void;
  onCancel(): void;
}>) {
  const t = usePluginTranslation();
  const [source, selectSource] = React.useState<'server' | 'once' | 'file'>('server');

  // What to connect is one visible choice (lab dbFind-connectFile engine tiles), never a toggle that swaps the form.
  return <Stack gap="medium">
    <SelectionTiles testID="database-connect-source" density="compact" maximumColumns={2}
      accessibilityLabel={t('plugins.database.connect.source', 'What to connect')}
      value={source} onChange={selectSource} options={[
        { id: 'server', icon: 'database', title: t('plugins.database.connect.sourceServer', 'A database server'),
          subtitle: t('plugins.database.connect.sourceServerDetail', 'Its address, kept as a Saved Secret') },
        { id: 'once', icon: 'database', title: t('plugins.database.connect.sourceOnce', 'A database server, once'),
          subtitle: t('plugins.database.connect.sourceOnceDetail', 'Its address, forgotten when you close it') },
        { id: 'file', icon: 'file', title: t('plugins.database.connect.sourceFile', 'A SQLite file'),
          subtitle: t('plugins.database.connect.sourceFileDetail', 'A file in this checkout') },
      ]} />
    {source === 'file'
      ? <SQLiteFileConnection scope={scope} onOpened={onFileOpened} onCancel={onCancel} />
      : source === 'once'
        ? <OneTimeConnectionForm scope={scope} onOpened={onFileOpened} onCancel={onCancel} />
        : <SavedSecretConnection scope={scope} onConnected={onConnected} onCancel={onCancel} />}
  </Stack>;
}

/** A sheet's operations beside Cancel, with what they will do. */
function ConnectActions(props: Readonly<{ children: React.ReactNode; onCancel(): void; footnote?: string }>) {
  return <ModalCardFooterActions cancel={{ onPress: props.onCancel }} note={props.footnote}>{props.children}</ModalCardFooterActions>;
}

function SavedSecretConnection({ scope, onConnected, onCancel }: Readonly<{
  scope: WorktreeScope | MachineScope;
  onConnected(descriptor: DatabaseDescriptorV1): void;
  onCancel(): void;
}>) {
  const t = usePluginTranslation();
  const [ref, setRef] = React.useState<string | null>(null);
  const [name, setName] = React.useState('');
  const [execution, setExecution] = React.useState<PluginActionExecution>({ status: 'idle' });
  const awaitingApproval = execution.status === 'success' && isPluginActionApprovalRequestCreated(execution.result);
  const failed = execution.status === 'error' || execution.status === 'outcomeUnknown';
  const connectionName = t('plugins.database.connect.name', 'Connection name');
  const encrypted = useSurfaceContext().accountEncryptionMode === 'e2ee';
  const theirs = useSomebodyElsesComputer(scope.kind === 'machine' ? 'page'
    : scope.workspace.kind === 'managed' ? scope.workspace.controller.machineId : scope.workspace.machineId);

  return <Stack gap="medium">
    <SavedSecretChoiceList testIDPrefix="database-connect-secret" selectedRef={ref}
      connectionStringLabel={t('plugins.database.connect.connectionString', 'Connection string')}
      onSelect={({ ref: next }) => { setExecution({ status: 'idle' }); setRef(next); }} />
    {ref ? <Form.Field label={connectionName}>
      <TextField label={connectionName} value={name} onChange={setName}
        placeholder={t('plugins.database.connect.namePlaceholder', 'The database’s own name')} />
    </Form.Field> : null}
    <Action.Failure execution={execution} />
    {awaitingApproval ? <Text tone="secondary" value={t('plugins.database.connect.pending', 'Waiting for approval.')} /> : null}
    <ConnectActions onCancel={onCancel} footnote={encrypted && theirs
      ? t('plugins.database.connect.footnoteTheirComputer', 'The address stays in your Saved Secrets. This computer’s owner can read it while you use it here, also for a connection shared with you.')
      : t('plugins.database.connect.footnote', 'The address stays in your Saved Secrets.')}>
    <Action.Control action={connectAction}
      variant="primary"
      title={failed ? t('plugins.database.retry', 'Try again') : t('plugins.database.connect.test', 'Connect')}
      disabled={!ref || awaitingApproval}
      controller={{
        prepare: () => ref ? { input: projectNativeJsonValueForTransport({
          scope, savedSecretRef: ref, ...(name.trim() ? { label: name.trim() } : {}),
        }) } : null,
        onSettled: value => {
          const result = projectPluginActionControlExecutionV1(value, t);
          setExecution(result);
          if (result.status !== 'success') return;
          const accepted = DatabaseDescriptorV1Schema.safeParse(result.result);
          if (accepted.success) onConnected(accepted.data);
        },
      }} />
    </ConnectActions>
  </Stack>;
}

/**
 * The destination opens its daemon demand and sends the address to the confidential Connect Action once.
 * Closing the destination drops the daemon's connection. Agents use saved connections.
 */
function OneTimeConnectionForm({ scope, onOpened, onCancel }: Readonly<{ scope: WorktreeScope; onOpened(): void; onCancel(): void }>) {
  const t = usePluginTranslation();
  const host = usePluginHostApi();
  const sharedScope = usePluginUiEphemeralSharedScope();
  const [address, setAddress] = React.useState('');
  const [execution, setExecution] = React.useState<PluginActionExecution>({ status: 'idle' });
  // The hand-off outlives this form when opening the page unmounts it; Cancel ends it.
  const handoff = React.useRef<{ release(): void } | null>(null);
  const cancel = () => {
    handoff.current?.release();
    handoff.current = null;
    onCancel();
  };
  const connect = async () => {
    const target = { kind: 'connection' as const, ownerAccountId: scope.accountId, connectionId: mintOneTimeConnectionId() };
    const machine = scope.workspace.kind === 'managed' ? scope.workspace.controller : scope.workspace;
    const oneTimeConnection = { connectionString: address.trim(),
      placement: { accountId: scope.accountId, serverId: scope.workspace.serverId, machineId: machine.machineId, installationId: scope.installationId } };
    const held = holdOneTimeConnection(sharedScope, target, oneTimeConnection);
    if (!held) {
      setExecution(projectPluginActionRejectionV1(new PluginError({ code: 'database_target_unavailable' }), t));
      return;
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      held.take();
      held.settle({});
      held.release();
    };
    handoff.current = { release };
    setExecution({ status: 'pending' });
    try {
      await openWorkbenchPage(host, { target, placement: oneTimeConnection.placement });
      const { error } = await held.settled;
      if (released) return;
      if (error !== undefined) throw error;
      setAddress('');
      onOpened();
    } catch (error) {
      setExecution(projectPluginActionRejectionV1(error, t));
    } finally {
      release();
      if (handoff.current?.release === release) handoff.current = null;
    }
  };
  const connectionString = t('plugins.database.connect.connectionString', 'Connection string');
  return <Stack gap="medium">
    <Form.Field label={connectionString}>
      <TextField label={connectionString} value={address} onChange={setAddress} secure
        placeholder={t('plugins.database.connect.oncePlaceholder', 'postgresql://user:password@host/database')} />
    </Form.Field>
    <Action.Failure execution={execution} />
    <ConnectActions onCancel={cancel} footnote={t('plugins.database.connect.onceFootnote', 'Nothing is saved. Close the database to forget its address.')}>
      <Button variant="primary" title={t('plugins.database.connect.once', 'Connect once')} busy={execution.status === 'pending'}
        disabled={!address.trim() || execution.status === 'pending'} onPress={() => { void connect(); }} />
    </ConnectActions>
  </Stack>;
}

export function SQLiteFileConnection({ scope, onOpened, onCancel }: Readonly<{ scope: WorktreeScope; onOpened?(): void; onCancel?(): void }>) {
  const t = usePluginTranslation();
  const host = usePluginHostApi();
  // App pages carry the file address, while the host picker needs a checkout bound to the surface.
  const canPick = useSurfaceContext().target.kind !== 'app';
  const [path, setPath] = React.useState('');
  const [execution, setExecution] = React.useState<PluginActionExecution>({ status: 'idle' });
  const [picking, setPicking] = React.useState(false);
  const [unavailable, setUnavailable] = React.useState<'checkout_unavailable' | 'outside_checkout' | null>(null);
  // The host's checkout picker fills the same field typing does: a dismissal changes nothing and is not an error, and a
  // checkout the host cannot offer says its typed reason (Host API 1.3 pickWorkspaceFile).
  const pick = async () => {
    setPicking(true);
    try {
      const picked = await host.pickWorkspaceFile();
      if (picked.kind === 'picked') {
        setUnavailable(null);
        setPath(picked.relativePath);
      } else if (picked.kind === 'unavailable') {
        setUnavailable(picked.reason);
      }
    } catch (error) {
      setExecution(projectPluginActionRejectionV1(error, t));
    } finally {
      setPicking(false);
    }
  };

  const open = <Action.Control
      action={describeAction}
      variant="primary"
      title={t('plugins.database.connect.openFile', 'Open SQLite file')}
      disabled={!path.trim() || execution.status === 'pending'}
      controller={{
        prepare: () => {
          return path.trim() ? { input: projectNativeJsonValueForTransport({
            operation: 'describe',
            target: { ...scope, source: { kind: 'sqlite_file', path } },
          }) } : null;
        },
        onSettled: value => {
          const settled = databaseActionSettlement(value, 'describe');
          if (settled.status !== 'success') {
            setExecution(settled);
            return;
          }
          const result = settled.result;
          if (!result.ok) {
            setExecution(projectPluginActionRejectionV1(new WorkbenchOperationError(result), t));
            return;
          }
          if (result.operation === 'describe') {
            setExecution({ status: 'pending' });
            void openWorkbenchPage(host, result.descriptor).then(() => {
              setExecution({ status: 'idle' });
              onOpened?.();
            }, error => {
              setExecution(projectPluginActionRejectionV1(error, t));
            });
          }
        },
      }}
  />;
  return <Stack gap="medium">
    <Row gap="small" align="flex-end">
      <Stack grow>
        <TextField
          label={t('plugins.database.connect.filePath', 'SQLite file path')}
          placeholder={t('plugins.database.connect.filePathPlaceholder', 'Path relative to the checkout')}
          value={path}
          onChange={setPath}
        />
      </Stack>
      {canPick ? <Button variant="secondary" title={t('plugins.database.connect.chooseFile', 'Choose file…')} busy={picking}
        disabled={picking} onPress={() => { void pick(); }} /> : null}
    </Row>
    {unavailable === null ? null : <ErrorState layout="line" title={unavailable === 'outside_checkout'
      ? t('plugins.database.connect.fileOutsideCheckout', 'That file is outside this checkout')
      : t('plugins.database.connect.checkoutUnavailable', 'This checkout isn’t available on its Machine right now')} />}
    <Action.Failure execution={execution} />
    {onCancel ? <ConnectActions onCancel={onCancel}>{open}</ConnectActions> : open}
  </Stack>;
}

export function SaveDatabaseForTeam({ target }: Readonly<{
  target: Extract<DatabaseDescriptorV1['target'], { kind: 'connection' }>;
}>) {
  const t = usePluginTranslation();
  const host = usePluginHostApi();
  const [presenting, setPresenting] = React.useState(false);
  const teams = useSavedQueryTeams(presenting);
  const [teamId, setTeamId] = React.useState<string>();
  const [login, setLogin] = React.useState<'read-only' | 'own'>('read-only');
  const [execution, setExecution] = React.useState<PluginActionExecution>({ status: 'idle' });
  const [retired, setRetired] = React.useState<{ sharedSecretRef: string; stillAccepted: boolean } | null>(null);
  const ref = React.useMemo(() => ({ ownerAccountId: target.ownerAccountId, connectionId: target.connectionId }),
    [target.ownerAccountId, target.connectionId]);
  // What is already shared, read each time the form opens.
  const [shared, setShared] = React.useState<Readonly<{ teamIds: readonly string[]; readOnly: boolean }>>();
  React.useEffect(() => {
    if (!presenting) return;
    const controller = new AbortController();
    setShared(undefined);
    host.executeAction(DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1, ref, { signal: controller.signal }).then(value => {
      if (controller.signal.aborted) return;
      const { teamIds, teamReadSecretRef } = DatabaseConnectionSavedSecretReadResultV1Schema.parse(value);
      setShared({ teamIds, readOnly: teamReadSecretRef !== undefined });
    }).catch(error => {
      if (!controller.signal.aborted) setExecution(projectPluginActionRejectionV1(error, t));
    });
    return () => controller.abort();
  }, [host, presenting, ref, t]);
  // Teams that read through the read-only login already have what this form gives.
  const choices = Array.isArray(teams) && shared?.readOnly ? teams.filter(({ id }) => !shared.teamIds.includes(id)) : teams;
  // Only a Team the list still shows by name is sent.
  const team = Array.isArray(choices) ? choices.find(({ id }) => id === teamId) : undefined;
  const input = !team ? null : {
    target: ref,
    id: DATABASE_CONNECTION_SHARED_SECRET_ID,
    purpose: DATABASE_CONNECTION_SHARED_SECRET_PURPOSE,
    // Every Team of the connection gets the login that is saved, so adding one leaves the others reading.
    audience: { teamGrants: [...new Set([...shared?.teamIds ?? [], team.id])] },
  };
  const unshare = { target: ref };
  const settle = (result: Parameters<typeof projectPluginActionControlExecutionV1>[0]) => {
    const settled = projectPluginActionControlExecutionV1(result, t);
    setExecution(settled);
    return settled.status === 'success' && !isPluginActionApprovalRequestCreated(settled.result) ? settled.result : undefined;
  };
  const retiredLogin = retired ? <TeamLoginRetirement {...retired} onFailure={setExecution} /> : null;
  const sharedNames = shared?.teamIds.map(id => (Array.isArray(teams) ? teams.find(entry => entry.id === id)?.name : undefined)
    ?? t('plugins.database.savedQuery.team', 'Team')).join(', ');
  // Stop sharing took the Teams away but couldn't turn their login off; it has to end before another share.
  const stopUnfinished = shared?.readOnly === true && shared.teamIds.length === 0;
  const canShare = !stopUnfinished && (!shared?.readOnly || !Array.isArray(choices) || choices.length > 0);
  // A second Team reads through the login the first one has.
  const sharedLogin = shared?.readOnly ? 'read-only' : login;
  const close = () => { setPresenting(false); setExecution({ status: 'idle' }); };
  return <Stack gap="small">
    <Button title={t('plugins.database.connect.shareWithTeam', 'Share with Team')} variant="secondary" onPress={() => setPresenting(true)} />
    {retiredLogin}
    {retired && !presenting ? <Action.Failure execution={execution} /> : null}
    <FlowSheet open={presenting} onOpenChange={next => { if (!next) close(); }} testID="database-share"
      title={t('plugins.database.connect.shareWithTeam', 'Share with Team')}>
    {!presenting ? null : <Stack gap="medium">
    {sharedNames ? <Text value={t('plugins.database.connect.sharedWith', 'Shared with {teams}', { teams: sharedNames })} /> : null}
    {stopUnfinished ? <Text tone="warning" value={t('plugins.database.failure.database_team_login_not_disabled',
      'The Team’s read-only login still works in the database. Stop sharing again once the database is reachable and your login may change roles.')} /> : null}
    {canShare ? <><TeamField teams={choices} value={teamId} onChange={setTeamId} />
    {/* The database itself limits the Team to reading; sharing the owner's own login stays the explicit alternative. */}
    {shared?.readOnly ? null : <SelectionTiles testID="database-team-login" density="compact" maximumColumns={2} minimumTileWidth={220}
      accessibilityLabel={t('plugins.database.connect.teamGets', 'What the Team gets')}
      value={login} onChange={setLogin} options={[
        { id: 'read-only', icon: 'shield', title: t('plugins.database.connect.teamReadOnly', 'A read-only login'),
          subtitle: t('plugins.database.connect.teamReadOnlyDetail', 'The database makes a new one that can only read, also tables your login creates later.') },
        { id: 'own', icon: 'locked', title: t('plugins.database.connect.teamFullLogin', 'My own login'),
          subtitle: t('plugins.database.connect.teamFullLoginDetail', 'The Team can only look here, but holds your login and keeps it after you stop sharing.') },
      ]} />}</> : null}
    <Action.Failure execution={execution} />
    <ConnectActions onCancel={close}>
    {canShare ? <Action.Control key={sharedLogin} variant="primary"
      action={sharedLogin === 'own' ? DATABASE_CONNECTION_SAVE_FOR_TEAM_ACTION_LOCAL_ID_V1 : DATABASE_CONNECTION_SHARE_READ_ONLY_ACTION_LOCAL_ID_V1}
      title={t('plugins.database.connect.shareWithTeam', 'Share with Team')} disabled={!input}
      {...(input ? { reviewedInput: input } : {})}
      controller={{ prepare: () => input ? { input } : null, onSettled: result => {
        if (settle(result) !== undefined) setPresenting(false);
      } }} /> : null}
    {/* Also offered when what is shared could not be read. */}
    {(shared ? shared.teamIds.length > 0 || shared.readOnly : execution.status !== 'idle') ? <Action.Control action={DATABASE_CONNECTION_UNSHARE_ACTION_LOCAL_ID_V1} variant="secondary"
      title={t('plugins.database.connect.unshare', 'Stop sharing with Team')} reviewedInput={unshare}
      controller={{ prepare: () => ({ input: unshare }), onSettled: result => {
        const value = settle(result);
        if (value === undefined) return;
        const parsed = DatabaseConnectionUnshareResultSchema.safeParse(value);
        setRetired(parsed.success && parsed.data.sharedSecretRef
          ? { sharedSecretRef: parsed.data.sharedSecretRef, stillAccepted: parsed.data.teamLogin?.status === 'not_disabled' } : null);
        setPresenting(false);
      } }} /> : null}
    </ConnectActions>
    </Stack>}
    </FlowSheet>
  </Stack>;
}

/** The Team's read-only login is a shared Saved Secret; its owner retires it there. */
function TeamLoginRetirement({ sharedSecretRef, stillAccepted = false, removed, onFailure }: Readonly<{
  sharedSecretRef: string;
  /** The database could not be reached to disable the login, so it still works until it is retired. */
  stillAccepted?: boolean;
  /** The connection is gone too, so only the database itself can end the login. */
  removed?: Readonly<{ statement?: string }>;
  onFailure(execution: PluginActionExecution): void;
}>) {
  const t = usePluginTranslation();
  const host = usePluginHostApi();
  return <Stack gap="small">
    {removed ? <Text tone="warning" value={t('plugins.database.connect.removedLoginWorks',
      'The connection is removed, but the Team’s read-only login still works in the database.')} /> : null}
    {removed?.statement ? <>
      <Text value={t('plugins.database.connect.endLoginStatement', 'To end it, run this in the database with a login that may change roles:')} />
      <CodeBlock code={removed.statement} language="sql" wrap copyLabel={t('plugins.database.connect.copyStatement', 'Copy statement')} />
    </> : null}
    {stillAccepted ? <Text variant="meta" tone="warning"
      value={t('plugins.database.failure.database_team_login_not_disabled',
        'The Team’s read-only login still works in the database. Stop sharing again once the database is reachable and your login may change roles.')} /> : null}
    <Text variant="meta" tone="secondary" value={removed
      ? t('plugins.database.connect.deleteTeamLoginCopy', 'The Team keeps a copy of this login until you delete it in Saved Secrets.')
      : t('plugins.database.connect.retireTeamLogin', 'Delete the Team’s read-only login in Saved Secrets to retire it.')} />
    <Stack align="flex-start">
      <Button variant="plain" size="small" title={t('plugins.database.connect.openSavedSecret', 'Open Saved Secret')}
        onPress={async () => {
          try { await host.openResource({ kind: 'saved_secret', ref: sharedSecretRef }); }
          catch (error) { onFailure(projectPluginActionRejectionV1(error, t)); }
        }} />
    </Stack>
  </Stack>;
}

export function DatabaseForget({ target, onForgot }: Readonly<{
  target: Extract<DatabaseDescriptorV1['target'], { kind: 'connection' }>;
  onForgot(): void;
}>) {
  const t = usePluginTranslation();
  const host = usePluginHostApi();
  const [review, setReview] = React.useState(false);
  const [secret, setSecret] = React.useState<
    { secretId: string; name: string; updatedAt: number } | { sharedSecretRef: string } | null
  >();
  const [teamLogin, setTeamLogin] = React.useState<string | null>(null);
  const [stillAccepted, setStillAccepted] = React.useState<{ sharedSecretRef: string; statement?: string } | null>(null);
  const privateSecret = secret && 'secretId' in secret ? secret : undefined;
  const [deleteSecret, setDeleteSecret] = React.useState(false);
  const [removed, setRemoved] = React.useState(false);
  const [execution, setExecution] = React.useState<PluginActionExecution>({ status: 'idle' });
  const input = React.useMemo(() => projectNativeJsonValueForTransport({ target }), [target]);
  const ref = React.useMemo(() => projectNativeJsonValueForTransport({
    ownerAccountId: target.ownerAccountId, connectionId: target.connectionId,
  }), [target.ownerAccountId, target.connectionId]);
  React.useEffect(() => {
    if (!review) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    void (async () => {
      const result = await host.executeAction(DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1, ref, options);
      if (controller.signal.aborted) return;
      if (result && typeof result === 'object' && !Array.isArray(result)) {
        setTeamLogin('teamReadSecretRef' in result && typeof result.teamReadSecretRef === 'string' ? result.teamReadSecretRef : null);
        if ('sharedSecretRef' in result && typeof result.sharedSecretRef === 'string') {
          setSecret({ sharedSecretRef: result.sharedSecretRef });
          return;
        }
        if ('secretId' in result && typeof result.secretId === 'string') {
          const secretId = result.secretId;
          const response = await host.executeAction('secrets.list', { secretId }, options);
          const listed = PersonalSavedSecretListResultV1Schema.parse(response);
          const entry = listed.secrets.find(candidate => candidate.secretId === secretId);
          if (!controller.signal.aborted) setSecret(entry ?? null);
          return;
        }
      }
      setSecret(null);
    })().catch(error => {
      if (!controller.signal.aborted) {
        setSecret(null);
        setExecution(projectPluginActionRejectionV1(error, t));
      }
    });
    return () => controller.abort();
  }, [host, ref, review, t]);
  const close = () => {
    setReview(false);
    setSecret(undefined);
    setTeamLogin(null);
    setDeleteSecret(false);
    setExecution({ status: 'idle' });
  };
  const title = t('plugins.database.connect.remove', 'Remove connection');
  const content = stillAccepted ? <>
    <TeamLoginRetirement sharedSecretRef={stillAccepted.sharedSecretRef} removed={stillAccepted} onFailure={setExecution} />
    <Action.Failure execution={execution} />
    <ModalCardFooterActions>
      <Button title={t('plugins.database.done', 'Done')} variant="primary" onPress={() => {
        if (!privateSecret || !deleteSecret) return onForgot();
        // The person also asked to delete their own Saved Secret; that step comes next.
        setStillAccepted(null);
        setRemoved(true);
      }} />
    </ModalCardFooterActions>
  </> : removed && privateSecret ? <>
    <Action.Failure execution={execution} />
    <ModalCardFooterActions>
      <Button title={t('plugins.database.connect.keepSecret', 'Keep Saved Secret')} variant="secondary" onPress={onForgot} />
      <Action.Control action="secrets.delete" title={t('plugins.database.connect.deleteSecret', 'Delete {name}', { name: privateSecret.name })}
        variant="primary" controller={{
          prepare: () => ({ input: { secretId: privateSecret.secretId, expectedUpdatedAt: privateSecret.updatedAt } }),
          onSettled: value => {
            const result = projectPluginActionControlExecutionV1(value, t);
            setExecution(result);
            if (result.status === 'success' && !isPluginActionApprovalRequestCreated(result.result)) onForgot();
          },
        }} />
    </ModalCardFooterActions>
  </> : <>
    <Text value={t('plugins.database.connect.removeDetail',
      'Happier forgets how to reach this database. The database and its data stay as they are.')} />
    {privateSecret ? <Checkbox checked={deleteSecret} onChange={setDeleteSecret}
      label={t('plugins.database.connect.alsoDeleteSecret', 'Also delete saved secret {name}', { name: privateSecret.name })} /> : null}
    {secret && 'sharedSecretRef' in secret ? <Stack gap="small" align="flex-start">
      <Text variant="meta" tone="secondary" value={t('plugins.database.connect.retainSharedSecret', 'Its Saved Secret stays in Saved Secrets.')} />
      <Button variant="plain" size="small" title={t('plugins.database.connect.openSavedSecret', 'Open Saved Secret')}
        onPress={async () => {
          try { await host.openResource({ kind: 'saved_secret', ref: secret.sharedSecretRef }); }
          catch (error) { setExecution(projectPluginActionRejectionV1(error, t)); }
        }} />
    </Stack> : null}
    {teamLogin ? <TeamLoginRetirement sharedSecretRef={teamLogin} onFailure={setExecution} /> : null}
    <Action.Failure execution={execution} />
    <ConnectActions onCancel={close}>
      <Action.Control action={forgetAction} title={title}
        disabled={secret === undefined} variant="primary" reviewedInput={input} controller={{ prepare: () => ({ input }), onSettled: value => {
          const result = projectPluginActionControlExecutionV1(value, t);
          setExecution(result);
          const forgotten = result.status === 'success' ? DatabaseTargetsForgetResultV1Schema.safeParse(result.result) : undefined;
          if (!forgotten?.success) return;
          // A Team login the database still accepts keeps this sheet open, so its retirement stays in reach.
          if (forgotten.data.teamLogin?.status === 'not_disabled' && forgotten.data.sharedSecretRef) {
            setStillAccepted({ sharedSecretRef: forgotten.data.sharedSecretRef, statement: forgotten.data.teamLogin.statement });
            return;
          }
          if (privateSecret && deleteSecret) setRemoved(true);
          else onForgot();
        } }} />
    </ConnectActions>
  </>;
  return <>
    <Button title={title} variant="secondary" onPress={() => setReview(true)} />
    {/* Once the connection is gone, closing the sheet leaves its page too. */}
    <FlowSheet open={review} onOpenChange={next => { if (!next) (removed || stillAccepted ? onForgot : close)(); }}
      testID="database-forget" title={title}>
      {review ? <Stack gap="medium">{content}</Stack> : null}
    </FlowSheet>
  </>;
}
