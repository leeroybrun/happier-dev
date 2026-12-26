import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import { IconButton } from '@/components/ui/buttons/IconButton';
import { DropdownMenu, type DropdownMenuItem } from '@/components/ui/forms/dropdown/DropdownMenu';
import { KeyboardShortcutHint } from '@/components/ui/keyboard/KeyHint';
import { formatKeybindingLabel } from '@/keyboard/bindings';
import { resolveKeyboardPlatform } from '@/keyboard/runtime';
import { t } from '@/text';
import { SelectionListOptionStateContext } from '@/components/ui/selectionList/SelectionListOptionStateContext';

const stylesheet = StyleSheet.create((theme) => ({
    row: { flexDirection: 'row', alignItems: 'center', gap: theme.space.s4 },
    visible: { opacity: 1 },
    hidden: { opacity: 0 },
}));

const chooseTargetShortcutByPlatform = new Map<string, string>();
function readChooseTargetShortcut(): string {
    const platform = resolveKeyboardPlatform();
    const cached = chooseTargetShortcutByPlatform.get(platform);
    if (cached !== undefined) return cached;
    const label = formatKeybindingLabel({ binding: 'Alt+Enter' }, platform);
    chooseTargetShortcutByPlatform.set(platform, label);
    return label;
}

export const CommandPaletteRowAccessory = React.memo(function CommandPaletteRowAccessory(props: Readonly<{
    commandId: string;
    shortcut?: string;
    onChooseTarget?: () => void;
    onAssignShortcut?: () => void;
}>): React.ReactElement {
    const { commandId, shortcut, onChooseTarget, onAssignShortcut } = props;
    const [open, setOpen] = React.useState(false);
    // The "…" waits until the person reaches the row (as a machine row's star does): a column of them at rest is
    // noise. It keeps its place while hidden, so the row's keys never shift under the pointer.
    const rowState = React.useContext(SelectionListOptionStateContext);
    const reached = open || rowState === null || rowState.hovered || rowState.focused;
    const hasChooseTarget = Boolean(onChooseTarget);
    const hasAssignShortcut = Boolean(onAssignShortcut);
    const items = React.useMemo<DropdownMenuItem[]>(() => [
        ...(hasChooseTarget ? [{ id: 'choose-target', title: t('commandPalette.chooseTarget'), shortcut: readChooseTargetShortcut() }] : []),
        ...(hasAssignShortcut ? [{ id: 'assign-shortcut', title: t('commandPalette.assignShortcut') }] : []),
    ], [hasChooseTarget, hasAssignShortcut]);
    const handleSelect = React.useCallback((id: string) => {
        setOpen(false);
        if (id === 'choose-target') onChooseTarget?.();
        else if (id === 'assign-shortcut') onAssignShortcut?.();
    }, [onChooseTarget, onAssignShortcut]);
    const renderTrigger = React.useCallback(({ toggle }: Readonly<{ toggle: () => void }>) => (
        <IconButton variant="plain" iconName="dots-three"
            testID={`command-palette:actions:${commandId}`}
            tabIndex={reached ? undefined : -1}
            accessibilityLabel={t('commandPalette.commandActions')} onPress={toggle} />
    ), [commandId, reached]);
    return <View style={stylesheet.row}>
        {shortcut ? <KeyboardShortcutHint label={shortcut} /> : null}
        <View aria-hidden={!reached} style={reached ? stylesheet.visible : stylesheet.hidden}>
        <DropdownMenu open={open} onOpenChange={setOpen} items={items} selectedId={null}
            onSelect={handleSelect}
            placement="bottom" matchTriggerWidth={false}
            trigger={renderTrigger} />
        </View>
    </View>;
});
