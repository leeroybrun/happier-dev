import * as React from 'react';
import { StyleSheet } from 'react-native-unistyles';

import { MarkdownView, type MarkdownImageResolver } from '@/components/markdown/MarkdownView';
import { Text } from '@/components/ui/text/Text';
import { t } from '@/text';
import { resolveWorkspaceMarkdownImage } from '@/utils/workspaceFileReferences/resolveWorkspaceFileReference';

const resolve: MarkdownImageResolver['resolve'] = destination =>
    resolveWorkspaceMarkdownImage({ destination, workspacePath: null, sourceFilePath: '' });

/** Empty prose keeps the same body slot, including its surrounding passage-thread presentation. */
export function ArtifactProseBody({ markdown, ...props }: Omit<React.ComponentProps<typeof MarkdownView>, 'images' | 'imageScope'>) {
    const [loadedMarkdown, setLoadedMarkdown] = React.useState<string | null>(null);
    const images = React.useMemo<MarkdownImageResolver>(() => ({
        resolve,
        remoteLoaded: loadedMarkdown === markdown,
        onLoadRemote: () => setLoadedMarkdown(markdown),
    }), [loadedMarkdown, markdown]);
    return markdown === ''
        ? <Text style={styles.noContent}>{t('artifacts.noContent')}</Text>
        : <MarkdownView {...props} markdown={markdown} images={images} />;
}

const styles = StyleSheet.create((theme) => ({
    noContent: { fontSize: 14, color: theme.colors.text.tertiary },
}));
