import type { Metadata } from '@/api/types';
import {
  normalizeHerdrCoreTerminalIdentity,
  readAgentManagerTerminalIdentity,
} from '@happier-dev/protocol/sessions/metadata/terminalMetadata';
import { formatTmuxSessionIdentifier, parseTmuxSessionIdentifier } from '@/integrations/tmux';
import { join } from 'node:path';

export type TerminalAttachRefusalCode = 'unmanaged_terminal' | 'windows_hidden';

export const UNMANAGED_TERMINAL_ATTACH_REFUSAL = {
  reasonCode: 'unmanaged_terminal',
  reason: 'Happier cannot reattach to this session because it has no managed terminal target.',
} as const;

export type TerminalAttachPlan =
  | { type: 'not-attachable'; reason: string; reasonCode?: TerminalAttachRefusalCode }
  /** The Agent runs in its Session holder's terminal: attached by Session id through the runner. */
  | { type: 'pty' }
  | {
      type: 'windows_terminal_host';
      windowId: string;
    }
  | {
      type: 'windows_console_host';
      pid: number;
    }
  | { type: 'zellij'; sessionName: string; paneId?: string }
  | { type: 'herdr'; sessionName: string; socketPath: string; terminalId: string }
  | { type: 'herdr_core'; sessionName: string; socketPath: string; terminalId: string }
  | {
      type: 'tmux';
      socketPath?: string;
      sessionName: string;
      target: string;
      selectWindowArgs: string[];
      attachSessionArgs: string[];
      tmuxCommandEnv: Record<string, string>;
      /**
       * True when we should clear TMUX/TMUX_PANE from the environment for tmux
       * commands (e.g. isolated tmux server selected via TMUX_TMPDIR).
       */
      shouldUnsetTmuxEnv: boolean;
      /**
       * True when we should run `tmux attach-session ...` after selecting the window.
       * When already inside a shared tmux server, selecting the window is sufficient.
       */
      shouldAttach: boolean;
    };

export function createTerminalAttachPlan(params: {
  terminal: NonNullable<Metadata['terminal']>;
  insideTmux: boolean;
  /**
   * When inside tmux, pass the current tmux socket path (from $TMUX env var).
   * If it matches the session's isolated tmux server, we can avoid forcing an attach-session.
   */
  currentTmuxSocketPath?: string | null;
  /**
   * Optional explicit uid for deterministic tests/callers. When omitted, this is resolved
   * from process.getuid() when available.
   */
  currentUid?: number | null;
}): TerminalAttachPlan {
  if (params.terminal.mode === 'plain') {
    if (params.terminal.requested === 'windows_terminal' || params.terminal.requested === 'console') {
      return {
        type: 'not-attachable',
        reasonCode: 'windows_hidden',
        reason: 'This Windows session was started hidden and cannot be attached later.',
      };
    }
    return {
      type: 'not-attachable',
      ...UNMANAGED_TERMINAL_ATTACH_REFUSAL,
    };
  }

  if (params.terminal.mode === 'windows_terminal') {
    const windowId = params.terminal.windows?.windowId;
    if (typeof windowId !== 'string' || windowId.trim().length === 0) {
      return {
        type: 'not-attachable',
        reason: 'Session does not include a Windows Terminal window id.',
      };
    }
    return {
      type: 'windows_terminal_host',
      windowId,
    };
  }

  if (params.terminal.mode === 'pty') {
    return params.terminal.pty?.host === 'holder'
      ? { type: 'pty' }
      : { type: 'not-attachable', reason: 'Session does not include its holder terminal.' };
  }

  if (params.terminal.mode === 'windows_console') {
    const pid = params.terminal.windows?.pid;
    if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
      return {
        type: 'not-attachable',
        reason: 'Session does not include a Windows console process id.',
      };
    }
    return {
      type: 'windows_console_host',
      pid,
    };
  }

  if (params.terminal.mode === 'zellij') {
    const sessionName = params.terminal.zellij?.sessionName?.trim();
    if (!sessionName) return { type: 'not-attachable', reason: 'Session does not include a Zellij session name.' };
    const paneId = params.terminal.zellij?.paneId?.trim();
    return { type: 'zellij', sessionName, ...(paneId ? { paneId } : {}) };
  }

  if (params.terminal.mode === 'agent_manager') {
    const identity = readAgentManagerTerminalIdentity(params.terminal.agentManager);
    if (!identity) return { type: 'not-attachable', reason: 'Session does not include its Agent Manager terminal identity.' };
    const { sessionName, socketPath, paneId } = identity;
    const target = formatTmuxSessionIdentifier({ session: sessionName, window: paneId }, { exactSession: true });
    const inOwningServer = params.insideTmux && params.currentTmuxSocketPath === socketPath;
    return {
      type: 'tmux', sessionName, socketPath, target,
      selectWindowArgs: ['select-window', '-t', target],
      attachSessionArgs: [inOwningServer ? 'switch-client' : 'attach-session', '-t', target],
      tmuxCommandEnv: {},
      shouldUnsetTmuxEnv: !inOwningServer,
      shouldAttach: true,
    };
  }
  if (params.terminal.mode === 'herdr') {
    const sessionName = params.terminal.herdr?.sessionName?.trim();
    const socketPath = params.terminal.herdr?.socketPath?.trim();
    const terminalId = params.terminal.herdr?.terminalId?.trim();
    if (!sessionName || !socketPath || !terminalId) {
      return { type: 'not-attachable', reason: 'Session does not include a complete Herdr terminal identity.' };
    }
    return { type: 'herdr', sessionName, socketPath, terminalId };
  }

  if (params.terminal.mode === 'herdr_core') {
    const identity = normalizeHerdrCoreTerminalIdentity(params.terminal.herdrCore);
    if (!identity) {
      return { type: 'not-attachable', reason: 'Session does not include a complete herdr-core terminal identity.' };
    }
    return { type: 'herdr_core', ...identity };
  }

  const target = params.terminal.tmux?.target;
  if (typeof target !== 'string' || target.trim().length === 0) {
    return {
      type: 'not-attachable',
      reason: 'Session does not include a tmux target.',
    };
  }

  let parsed: ReturnType<typeof parseTmuxSessionIdentifier>;
  try {
    parsed = parseTmuxSessionIdentifier(target);
  } catch {
    return {
      type: 'not-attachable',
      reason: 'Session includes an invalid tmux target.',
    };
  }

  const tmpDir = params.terminal.tmux?.tmpDir;
  const tmuxCommandEnv: Record<string, string> =
    typeof tmpDir === 'string' && tmpDir.trim().length > 0 ? { TMUX_TMPDIR: tmpDir } : {};

  const hasTmpDir = Object.prototype.hasOwnProperty.call(tmuxCommandEnv, 'TMUX_TMPDIR');
  const resolvedTarget = formatTmuxSessionIdentifier(parsed, { exactSession: true });

  let shouldUnsetTmuxEnv = hasTmpDir;
  let shouldAttach = !params.insideTmux || shouldUnsetTmuxEnv;

  // If the session was started in an isolated tmux server (TMUX_TMPDIR),
  // we historically forced `tmux attach-session` even when already inside tmux.
  //
  // However, when the current process is already inside that *same* isolated server
  // (TMUX socket path matches), selecting the window is sufficient and avoids
  // unnecessary/interactive attach behavior.
  if (params.insideTmux && hasTmpDir && typeof params.currentTmuxSocketPath === 'string' && params.currentTmuxSocketPath.trim().length > 0) {
    const processUid = typeof process.getuid === 'function' ? process.getuid() : null;
    const uid = typeof params.currentUid === 'number' ? params.currentUid : processUid;
    if (typeof uid === 'number') {
      const expectedSocketPath = join(tmpDir as string, `tmux-${uid}`, 'default');
      if (params.currentTmuxSocketPath === expectedSocketPath) {
        shouldUnsetTmuxEnv = false;
        shouldAttach = false;
        // No need to force TMUX_TMPDIR for tmux commands; they can use the current tmux server via $TMUX.
        for (const k of Object.keys(tmuxCommandEnv)) delete tmuxCommandEnv[k];
      }
    }
  }

  return {
    type: 'tmux',
    sessionName: parsed.session,
    target: resolvedTarget,
    shouldAttach,
    shouldUnsetTmuxEnv,
    tmuxCommandEnv,
    selectWindowArgs: ['select-window', '-t', resolvedTarget],
    attachSessionArgs: ['attach-session', '-t', formatTmuxSessionIdentifier({ session: parsed.session }, { exactSession: true })],
  };
}
