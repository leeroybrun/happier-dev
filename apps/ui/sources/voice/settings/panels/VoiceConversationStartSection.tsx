import * as React from 'react';

import { SettingAnchor } from '@/components/settings/shell/SettingRow';
import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { readLocalConversationVoiceSettings, type VoiceSettings } from '@/sync/domains/settings/voiceSettings';
import { t } from '@/text';
import { createDefaultVoiceProviderRegistry } from '@/voice/registry/defaultRegistry';
import { useVoiceProviderRegistryRevision } from '@/voice/registry/useVoiceProviderRegistryRevision';
import { canVoiceAdapterStartNewConversation, resolveVoiceAdapterSurfaceCapabilities } from '@/voice/session/voiceAdapterRegistry';
import { updateVoiceLocalConversationSetting } from '@/voice/settings/voiceSettingBinding';
import { VOICE_CONVERSATIONS_SETTINGS } from '@/voice/settings/voiceSettingsDeclarations';
import { useVoiceSettingsSearchPrerequisite } from '@/voice/settings/VoiceSettingsSearchPrerequisite';

const SETTING = VOICE_CONVERSATIONS_SETTINGS.settings.rootSessionPolicy;
const voiceProviderRegistry = createDefaultVoiceProviderRegistry();

/**
 * Conversations → When you start Voice: continue the last conversation or start a new one each time.
 * It is offered for every Voice that runs a conversation it can continue (Local Agent Voice, a native
 * Agent such as Codex), decided by the same capability that offers New conversation on the Glance.
 */
export function VoiceConversationStartSection(props: Readonly<{
  voice: VoiceSettings;
  setVoice: (next: VoiceSettings) => void;
  popoverBoundaryRef?: React.RefObject<unknown> | null;
}>) {
  const [open, setOpen] = React.useState(false);
  const { voice, setVoice } = props;
  const searchPrerequisite = useVoiceSettingsSearchPrerequisite();
  const registryRevision = useVoiceProviderRegistryRevision(voiceProviderRegistry);
  const capabilities = React.useMemo(
    () => (voice.providerId ? resolveVoiceAdapterSurfaceCapabilities(voice.providerId, voice) : null),
    [voice, registryRevision],
  );
  if (!canVoiceAdapterStartNewConversation(capabilities, 'global')) {
    const reason = voice.providerId === 'local_conversation'
      ? t('settingsVoice.pages.search.select', {
        choice: t('settingsVoice.pages.conversations.talkToAgent'),
        control: t('settingsVoice.pages.conversations.talkToTitle'),
      })
      : t('settingsVoice.pages.search.chooseService');
    return searchPrerequisite({ settings: [SETTING], reason, group: true });
  }
  const cfg = readLocalConversationVoiceSettings(voice);
  return (
    <ItemGroup>
      <SettingAnchor setting={SETTING}>
        <DropdownMenu
          testID="settings.voice.conversations.rootSessionPolicy"
          open={open}
          onOpenChange={setOpen}
          variant="selectable"
          search={false}
          selectedId={cfg.agent.rootSessionPolicy}
          showCategoryTitles={false}
          matchTriggerWidth={true}
          connectToTrigger={true}
          rowKind="item"
          popoverBoundaryRef={props.popoverBoundaryRef}
          itemTrigger={{ title: t(SETTING.titleKey), showSelectedSubtitle: false }}
          items={[
            { id: 'continue', title: t('settingsVoice.local.conversation.rootSessionPolicy.continueTitle'),
              subtitle: t('settingsVoice.local.conversation.rootSessionPolicy.continueSubtitle') },
            { id: 'new', title: t('settingsVoice.local.conversation.rootSessionPolicy.newTitle'),
              subtitle: t('settingsVoice.local.conversation.rootSessionPolicy.newSubtitle') },
          ]}
          onSelect={(id) => {
            setOpen(false);
            // Changing what the next Start does never touches the conversation that is running now.
            if (id !== 'continue' && id !== 'new') return;
            const next = updateVoiceLocalConversationSetting(voice, 'agent.rootSessionPolicy', id);
            if (next) setVoice(next);
          }}
        />
      </SettingAnchor>
    </ItemGroup>
  );
}
