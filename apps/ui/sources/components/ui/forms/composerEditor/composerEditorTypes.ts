import type { ReactNode } from 'react';

/** A reference chip presentation. The composer carries its identity through an owner binding when present. */
export type ComposerEditorReference<TBinding = unknown> = Readonly<{
    ref: string;
    token: string;
    start: number;
    end: number;
    kind: string;
    label: string;
    state?: 'ready' | 'pending' | 'removed' | 'unavailable';
    /** Why the reference is in that state, in the words its owner already shows elsewhere. */
    stateDetail?: string;
    accessibilityLabel?: string;
    readableMarker?: string;
    thumbnail?: ReactNode;
    onOpen?: (origin?: HTMLElement) => void;
    activation?: 'button';
    /** Opaque owner binding retained by undo; the editor never interprets it. */
    binding?: TBinding;
}>;

export type ComposerEditorDecoration = Readonly<{
    start: number;
    end: number;
    treatment: 'highlight' | 'muted' | 'warning' | 'success' | 'code' | Readonly<{ kind: 'link'; url: string }>;
    label?: string;
}>;

export type ComposerEditorSelection = Readonly<{ start: number; end: number }>;
export type ComposerEditorCaretRect = Readonly<{ left: number; top: number; height: number }>;

/** Replays an admitted composer operation and returns the attachment IDs it restored. */
export type ComposerEditorHistoryDirection = 'undo' | 'redo';
export type ComposerEditorHistoryEffect = (direction: ComposerEditorHistoryDirection) => readonly string[];
