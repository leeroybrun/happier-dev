/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { undo } from '@tiptap/pm/history';
import { formatInlineReferenceTokenV1 } from '@happier-dev/protocol/runtime/input/inlineReferenceTokenV1';
import { createComposerEditorController } from './composerEditorController.web';
import * as composerEditorSchema from './composerEditorSchema.web';
import * as documentMapping from './composerTextDocMapping';
import type { ComposerEditorReference } from './composerEditorTypes';

const instances: ReturnType<typeof createComposerEditorController>[] = [];
function createTestController(...args: Parameters<typeof createComposerEditorController>) {
    const controller = createComposerEditorController(...args);
    instances.push(controller);
    return controller;
}

afterEach(() => {
    const controllers = instances.splice(0);
    for (const controller of controllers) controller.destroy();
    // Returning a controller to the pool leaves its ProseMirror DOM observer alive.
    for (const editor of new Set(controllers.map(controller => controller.editor))) editor.destroy();
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

function makeReference(ref = 'session:auth', label = 'Auth', start = 0): ComposerEditorReference {
    const token = formatInlineReferenceTokenV1({ ref, label });
    return {
        ref,
        label,
        token,
        kind: 'happier.session',
        start,
        end: start + token.length,
        readableMarker: `@Session "${label}"`,
    };
}

describe('composerEditorController.web ProseMirror reuse cost contract', () => {
    it('reuses a pooled Editor/Schema across 5 sequential session switches with zero state, history, or DOM attribute leakage', () => {
        const schemaSpy = vi.spyOn(composerEditorSchema, 'createComposerEditorExtensions');

        // Switch 1: mount, type text, add a chip, add caller DOM attributes & styles, then unmount.
        const host1 = document.createElement('div');
        document.body.append(host1);
        const ref1 = makeReference('session:one', 'One', 0);
        const chipDestroy = vi.fn();
        const onChange1 = vi.fn();
        const ctrl1 = createTestController(host1, {
            text: `${ref1.token} hello`,
            references: [ref1],
            onChange: onChange1,
            renderChip: () => ({ update: () => {}, destroy: chipDestroy }),
        });
        const firstEditor = ctrl1.editor;
        const firstSchema = ctrl1.editor.schema;
        ctrl1.editor.view.dispatch(ctrl1.editor.state.tr.insertText(' world'));
        ctrl1.editor.view.dom.setAttribute('aria-label', 'Session 1 composer');
        ctrl1.editor.view.dom.setAttribute('data-testid', 'session-1-input');
        ctrl1.editor.view.dom.style.color = 'red';
        expect(ctrl1.read().text).toBe(`${ref1.token} hello world`);

        ctrl1.destroy();
        // Chip NodeView must be destroyed immediately and DOM detached from host1.
        expect(chipDestroy).toHaveBeenCalledTimes(1);
        expect(host1.childElementCount).toBe(0);
        host1.remove();
        onChange1.mockClear();

        // Switches 2..5: empty draft, draft with chip reference, empty draft, draft with text.
        for (let step = 2; step <= 5; step += 1) {
            const host = document.createElement('div');
            document.body.append(host);
            const isChipStep = step === 3;
            const stepRef = isChipStep ? makeReference(`session:${step}`, `Session ${step}`, 0) : null;
            const initialText = isChipStep ? `${stepRef!.token} draft-${step}` : step === 5 ? `draft-${step}` : '';
            const initialReferences = stepRef ? [stepRef] : [];
            const onChange = vi.fn();
            const stepChipDestroy = vi.fn();
            const ctrl = createTestController(host, {
                text: initialText,
                references: initialReferences,
                onChange,
                ...(isChipStep
                    ? { renderChip: () => ({ update: () => {}, destroy: stepChipDestroy }) }
                    : {}),
            });

            // Must reuse the exact pooled Editor and Schema instead of rebuilding ProseMirror from scratch.
            expect(ctrl.editor).toBe(firstEditor);
            expect(ctrl.editor.schema).toBe(firstSchema);
            expect(host.contains(ctrl.editor.view.dom)).toBe(true);

            // Zero leaked attributes/styles from Session 1.
            expect(ctrl.editor.view.dom.getAttribute('aria-label')).toBeNull();
            expect(ctrl.editor.view.dom.getAttribute('data-testid')).toBeNull();
            expect(ctrl.editor.view.dom.style.color).toBe('');

            // Zero leaked text or undo history from prior session.
            expect(ctrl.read().text).toBe(initialText);
            expect(ctrl.read().references).toEqual(initialReferences);
            expect(undo(ctrl.editor.state, ctrl.editor.view.dispatch)).toBe(false);

            // Editing in the new session notifies ONLY the new session's callback.
            ctrl.editor.view.dispatch(ctrl.editor.state.tr.insertText('!'));
            expect(ctrl.read().text).toBe(`${initialText}!`);
            expect(onChange).toHaveBeenCalledTimes(1);
            expect(onChange1).not.toHaveBeenCalled();

            // Undo inside the new session works normally without crossing into the prior session.
            expect(undo(ctrl.editor.state, ctrl.editor.view.dispatch)).toBe(true);
            expect(ctrl.read().text).toBe(initialText);
            expect(undo(ctrl.editor.state, ctrl.editor.view.dispatch)).toBe(false);

            ctrl.destroy();
            if (isChipStep) expect(stepChipDestroy).toHaveBeenCalledTimes(1);
            host.remove();
        }

        // Across 5 sequential session switches, TipTap/ProseMirror extension+schema instantiation runs at most ONCE.
        expect(schemaSpy.mock.calls.length).toBeLessThanOrEqual(1);
    });

    it('keeps simultaneously mounted composers isolated on separate Editor instances', () => {
        const hostA = document.createElement('div');
        const hostB = document.createElement('div');
        document.body.append(hostA, hostB);

        const ctrlA = createTestController(hostA, { text: 'alpha' });
        const ctrlB = createTestController(hostB, { text: 'beta' });

        expect(ctrlA.editor).not.toBe(ctrlB.editor);
        expect(ctrlA.read().text).toBe('alpha');
        expect(ctrlB.read().text).toBe('beta');

        ctrlA.editor.view.dispatch(ctrlA.editor.state.tr.insertText('1'));
        expect(ctrlA.read().text).toBe('alpha1');
        expect(ctrlB.read().text).toBe('beta');
    });

    it('avoids redundant document rebuild dispatch when mounting with an empty draft', () => {
        const host = document.createElement('div');
        document.body.append(host);
        const toDocSpy = vi.spyOn(documentMapping, 'composerTextToDoc');
        const ctrl = createTestController(host, { text: '' });

        expect(ctrl.read()).toEqual({ text: '', references: [], selection: { start: 0, end: 0 } });
        expect(toDocSpy).not.toHaveBeenCalled();
    });
});
