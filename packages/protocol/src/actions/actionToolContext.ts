import { z } from '../zodRuntimePolicy.js';
import { getActionContextualDefaults, getActionSpec } from './actionSpecs.js';
import { RuntimeActionIdV1Schema } from './actionIds.js';
import { resolveRuntimeActionExecutionFamily } from './executor/dispatch.js';
import type { ActionContextualDefaults } from './contextualDefaults.js';
import type { WorkspaceAddressV1 } from '../workspaces/workspaceRefV1.js';
import type { ArtifactRevisionV1 } from '../artifacts/artifactRevisionV1.js';
import {
  isAbsoluteWorkspaceRootPathV1,
  resolveWorkspaceSubpathV1,
} from '../workspaces/workspaceRefResolutionV1.js';

export type SessionBoundActionToolContext = Readonly<{
  defaultSessionId?: string | null;
  defaultSessionMachineId?: string | null;
  defaultSessionRootPath?: string | null;
  defaultSessionWorkspace?: WorkspaceAddressV1 | null;
  defaultDiscussionId?: string | null;
  defaultArtifactId?: string | null;
  defaultArtifactRevision?: ArtifactRevisionV1 | null;
}>;

function normalizeContextValue(value: unknown): string | null {
  const normalized = typeof value === 'string' ? value.trim() : '';
  return normalized.length > 0 ? normalized : null;
}

function schemaDeclaresField(schema: unknown, field: string): boolean {
  if (schema instanceof z.core.$ZodObject) return Object.prototype.hasOwnProperty.call(schema._zod.def.shape, field);
  if (schema instanceof z.core.$ZodIntersection) {
    return schemaDeclaresField(schema._zod.def.left, field) || schemaDeclaresField(schema._zod.def.right, field);
  }
  return false;
}

/** One normalization for execution and exact transcript correlation; explicit operands stay explicit. */
export function bindContextualActionToolInput(params: Readonly<{
  actionId: string;
  input: unknown;
  contextualDefaults?: ActionContextualDefaults | null;
  context: SessionBoundActionToolContext;
}>): unknown {
  if (!params.input || typeof params.input !== 'object' || Array.isArray(params.input)) return params.input;
  const defaults = params.contextualDefaults ?? getActionContextualDefaults(params.actionId, params.input);
  const given = params.input as Readonly<Record<string, unknown>>;
  // The Action spec prints each default's name; an Agent that sends the name back means the default.
  const named = Object.entries(defaults ?? {}).filter(([field, name]) => given[field] === name).map(([field]) => field);
  const input = named.length === 0 ? given : Object.fromEntries(Object.entries(given).filter(([field]) => !named.includes(field)));
  const additions: Record<string, unknown> = {};
  if (defaults?.discussionId === 'current_discussion' && !Object.prototype.hasOwnProperty.call(input, 'discussionId')) {
    const value = normalizeContextValue(params.context.defaultDiscussionId);
    if (value) additions.discussionId = value;
  }
  if (defaults?.artifactId === 'current_artifact' && !Object.prototype.hasOwnProperty.call(input, 'artifactId')) {
    const value = normalizeContextValue(params.context.defaultArtifactId);
    if (value) additions.artifactId = value;
  }
  if (defaults?.expectedRevision === 'current_artifact_revision' && !Object.prototype.hasOwnProperty.call(input, 'expectedRevision')) {
    const artifactId = normalizeContextValue(params.context.defaultArtifactId);
    const selectedArtifactId = normalizeContextValue(input.artifactId)
      ?? (typeof additions.artifactId === 'string' ? additions.artifactId : null);
    const revision = params.context.defaultArtifactRevision;
    // A captured revision belongs to its Artifact, just as the Session root belongs to its Machine.
    if (revision && artifactId && selectedArtifactId === artifactId) additions.expectedRevision = revision;
  }
  if (defaults?.sessionId === 'current_session' && !Object.prototype.hasOwnProperty.call(input, 'sessionId')) {
    const value = normalizeContextValue(params.context.defaultSessionId);
    if (value) additions.sessionId = value;
  }
  if (defaults?.serverId === 'current_session_server' && !Object.prototype.hasOwnProperty.call(input, 'serverId')) {
    const value = normalizeContextValue(params.context.defaultSessionWorkspace?.serverId);
    if (value) additions.serverId = value;
  }
  if (defaults?.machineId === 'current_session_machine' && normalizeContextValue(input.machineId) === null) {
    const value = normalizeContextValue(params.context.defaultSessionMachineId);
    if (value) additions.machineId = value;
  }
  if (defaults?.rootPath === 'current_session_root' && !Object.prototype.hasOwnProperty.call(input, 'rootPath')) {
    const machineId = normalizeContextValue(params.context.defaultSessionMachineId);
    const selectedMachineId = normalizeContextValue(input.machineId)
      ?? (typeof additions.machineId === 'string' ? additions.machineId : null);
    const rootPath = normalizeContextValue(params.context.defaultSessionRootPath);
    // The Session root belongs to its Machine; an explicit other Machine needs its own root.
    if (rootPath && machineId && selectedMachineId === machineId) additions.rootPath = rootPath;
  }
  if (defaults?.workspace && !Object.prototype.hasOwnProperty.call(input, 'workspace')) {
    const ws = params.context.defaultSessionWorkspace;
    const serverId = normalizeContextValue(ws?.serverId);
    const workspaceId = normalizeContextValue(ws?.workspaceId);
    if (defaults.workspace === 'current_session_workspace_config') {
      if (serverId && workspaceId) additions.workspace = { serverId, refId: workspaceId };
    } else if (defaults.workspace === 'current_session_workspace') {
      const machineId = normalizeContextValue(ws?.machineId);
      const rootPath = normalizeContextValue(ws?.rootPath);
      if (serverId && workspaceId && machineId && rootPath) {
        additions.workspace = { serverId, workspaceId, machineId, rootPath };
      }
    }
  }
  if (params.actionId === 'projects.compute.exec' && typeof input.cwd === 'string') {
    const effectiveWorkspace = (additions.workspace ?? input.workspace) as Readonly<{ rootPath?: unknown }> | undefined;
    const workspaceRootPath = typeof effectiveWorkspace?.rootPath === 'string' ? effectiveWorkspace.rootPath.trim() : '';
    if (workspaceRootPath && isAbsoluteWorkspaceRootPathV1(workspaceRootPath)) {
      const resolvedCwd = resolveWorkspaceSubpathV1(workspaceRootPath, input.cwd);
      if (resolvedCwd.ok && resolvedCwd.path !== input.cwd) {
        additions.cwd = resolvedCwd.path;
      }
    }
  }
  const sessionId = normalizeContextValue(params.context.defaultSessionId);
  if (sessionId && !Object.prototype.hasOwnProperty.call(input, 'browserSessionId')) {
    const action = RuntimeActionIdV1Schema.safeParse(params.actionId);
    if (action.success && resolveRuntimeActionExecutionFamily(action.data) === 'browser'
      && schemaDeclaresField(getActionSpec(action.data).inputSchema, 'browserSessionId')) {
      additions.browserSessionId = sessionId;
    }
  }
  return Object.keys(additions).length === 0 ? input : { ...input, ...additions };
}
