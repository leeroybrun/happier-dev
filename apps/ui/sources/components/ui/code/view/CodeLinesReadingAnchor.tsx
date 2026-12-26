import React from 'react';
import { asWebHTMLElement } from '@happier-dev/plugin-ui/presentation/webFocusableElements';
import type { CodeLine } from '../model/codeLineTypes';
import { mapCodeReadingAnchor } from '../model/mapCodeReadingAnchor';
import { findFirstVisibleDomRow, findVerticalScroller, readCodeViewReadingLine } from './readCodeViewReadingLine';

export type NativeCodeReadingAnchor = Readonly<{ index: number; offset: number }>;
type Props = Readonly<{
    lines: readonly CodeLine[];
    scrollToLineId?: string;
    viewId?: string;
    getRoot: () => unknown;
    getNativeAnchor?: (lines: readonly CodeLine[]) => NativeCodeReadingAnchor | null;
    nativeAnchor?: React.RefObject<NativeCodeReadingAnchor | null>;
    scrollToIndex?: (index: number, offset: number) => void;
    onRememberReadingLine?: (line: number) => void;
    children: React.ReactNode;
}>;
type ReadingSnapshot = Readonly<{
    index: number;
    offset: number;
    scroller?: HTMLElement;
}> | null;
type Snapshot = Readonly<{ anchor: ReadingSnapshot; remember: Readonly<{ line: number; write(line: number): void }> | null }>;

/** Capture layout before React replaces index-keyed rows, including external scroll parents. */
export class CodeLinesReadingAnchor extends React.Component<Props, object, Snapshot> {
    private frame: number | null = null;

    private readLine(props = this.props): number | null {
        const web = readCodeViewReadingLine(props.getRoot());
        if (web) return web.top.line;
        const anchor = props.getNativeAnchor?.(props.lines) ?? props.nativeAnchor?.current;
        const line = anchor ? props.lines[anchor.index] : undefined;
        return line?.newLine ?? line?.oldLine ?? null;
    }

    getSnapshotBeforeUpdate(previous: Props): Snapshot {
        const line = previous.onRememberReadingLine && previous.onRememberReadingLine !== this.props.onRememberReadingLine
            ? this.readLine(previous) : null;
        return { anchor: this.captureReadingAnchor(previous), remember: line !== null && previous.onRememberReadingLine
            ? { line, write: previous.onRememberReadingLine } : null };
    }

    private captureReadingAnchor(previous: Props): ReadingSnapshot {
        if (previous.lines === this.props.lines || previous.scrollToLineId !== this.props.scrollToLineId) return null;
        if (previous.lines.length === this.props.lines.length
            && previous.lines.every((line, index) => line.renderCodeText === this.props.lines[index]?.renderCodeText)) return null;
        const root = asWebHTMLElement(this.props.getRoot());
        let anchor: ReadingSnapshot = this.props.getNativeAnchor?.(previous.lines) ?? this.props.nativeAnchor?.current ?? null;
        if (root) {
            if (!this.props.viewId) return null;
            const scroller = findVerticalScroller(root);
            if (!scroller || scroller.clientHeight === 0) return null;
            const viewportTop = scroller.getBoundingClientRect().top;
            const viewportBottom = viewportTop + scroller.clientHeight;
            const bounds = root.getBoundingClientRect();
            if (bounds.top > viewportTop || bounds.bottom <= viewportTop) return null;
            const prefix = `${this.props.viewId}-`;
            const candidates = Array.from(root.querySelectorAll<HTMLElement>(`[id^="${prefix}"]`));
            const hit = findFirstVisibleDomRow(candidates, viewportTop, viewportBottom);
            if (!hit) return null;
            const targetLineId = hit.row.id.startsWith(prefix) ? hit.row.id.slice(prefix.length) : null;
            const foundIndex = targetLineId === null ? -1 : previous.lines.findIndex((line) => line.id === targetLineId);
            anchor = { index: foundIndex, offset: hit.rect.top - viewportTop, scroller };
        }
        if (!anchor) return null;
        const index = mapCodeReadingAnchor(
            previous.lines.map((line) => line.renderCodeText),
            this.props.lines.map((line) => line.renderCodeText),
            anchor.index,
        );
        return index < 0 ? null : { ...anchor, index };
    }

    componentDidUpdate(_previous: Props, _state: object, snapshot: Snapshot) {
        snapshot.remember?.write(snapshot.remember.line);
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
        if (!snapshot.anchor) return;
        const { scroller, index, offset } = snapshot.anchor;
        if (!scroller) {
            if (this.props.nativeAnchor?.current) this.props.nativeAnchor.current = { index, offset };
            this.props.scrollToIndex?.(index, offset);
            return;
        }
        const restore = () => {
            const root = this.props.getRoot();
            if (!(root instanceof HTMLElement) || scroller.clientHeight === 0) return false;
            const targetId = `${this.props.viewId}-${this.props.lines[index]?.id}`;
            const direct = root.ownerDocument?.getElementById?.(targetId) ?? null;
            const row = direct && root.contains(direct)
                ? direct
                : Array.from(root.querySelectorAll<HTMLElement>(`[id^="${this.props.viewId}-"]`)).find((candidate) => candidate.id === targetId);
            if (!row) return false;
            scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset;
            return true;
        };
        if (!restore() && this.props.scrollToIndex) {
            this.props.scrollToIndex(index, offset);
            this.frame = requestAnimationFrame(() => { this.frame = null; restore(); });
        }
    }

    componentWillUnmount() {
        const line = this.props.onRememberReadingLine ? this.readLine() : null;
        if (line !== null) this.props.onRememberReadingLine?.(line);
        if (this.frame !== null) cancelAnimationFrame(this.frame);
    }

    render() { return this.props.children; }
}
