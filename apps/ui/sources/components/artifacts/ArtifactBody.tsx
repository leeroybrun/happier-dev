import * as React from 'react';
import { isArtifactHtmlHeaderV1 } from '@happier-dev/protocol/artifacts/artifactHtmlV1';
import { WIDGET_DEFINITION_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/widgets';

import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import type { ArtifactViewRead } from '@/sync/engine/artifacts/syncArtifacts';
import { sync } from '@/sync/sync';
import { t } from '@/text';

import { isArtifactTextDocument, readArtifactBodyText, readArtifactCodeLanguage } from './artifactBrowserModel';
import { artifactDocumentMarkdown } from './artifactCodeLanguage';
import { ArtifactBinaryBody } from './ArtifactBinaryBody';
import { ArtifactHtmlBody } from './ArtifactHtmlBody';
import { ArtifactWidgetBody } from './ArtifactWidgetBody';
import { ArtifactPassageSelection, type ArtifactPassageMargin } from './ArtifactPassageSelection';
import { showArtifactPassageRefineSheet } from './ArtifactPassageRefineSheet';
import { ArtifactProseBody } from './ArtifactProseBody';
import { ArtifactReadOnlyPreview } from './ArtifactReadOnlyPreview';

/** Dispatch the opened body through its one kind-specific renderer. */
type ArtifactBodyProps = Readonly<{
    artifact: DecryptedArtifact;
    prepared: ArtifactViewRead | null;
    onRetry: () => void;
    margin?: ArtifactPassageMargin;
    /** The Home this document was opened on, when its link names one. */
    lifetime?: ServerAccountScopeLifetime;
}>;

export function ArtifactBody(props: ArtifactBodyProps) {
    return <ArtifactReadOnlyPreview artifact={props.artifact} binaryBytes={props.prepared?.binaryBytes}>
        <ArtifactBodyFallback {...props} />
    </ArtifactReadOnlyPreview>;
}

function ArtifactBodyFallback(props: ArtifactBodyProps) {
    const artifact = props.artifact;
    if (isArtifactHtmlHeaderV1(artifact.rawHeader ?? artifact.header)) return <ArtifactHtmlBody
        artifactId={artifact.id} headerVersion={artifact.headerVersion} bodyVersion={artifact.bodyVersion}
        body={artifact.body} name={artifact.title || t('artifacts.untitled')} readPreview={sync.fetchArtifactHtmlPreview}
        preview={props.prepared?.htmlPreview} onRetry={props.onRetry} />;
    if ((artifact.rawHeader ?? artifact.header)?.kind === WIDGET_DEFINITION_ARTIFACT_KIND_V1) return <ArtifactWidgetBody
        artifact={artifact} lifetime={props.lifetime} />;
    if (artifact.body !== null && typeof artifact.body === 'object') return <ArtifactBinaryBody
        artifactId={artifact.id} reference={artifact.body} name={artifact.title || t('artifacts.untitled')} readBytes={sync.fetchArtifactBinary}
        initialBytes={props.prepared?.binaryBytes} onRetry={props.onRetry} scope={props.lifetime?.scope} />;
    const body = typeof artifact.body === 'string' ? artifact.body : '';
    const text = readArtifactBodyText(artifact, body);
    const language = readArtifactCodeLanguage(artifact);
    // A code document's fence is presentation, never a selectable Doc passage; nor is a structured kind's body, or the text inside an envelope.
    if (language || text !== body || artifact.bodyVersion === undefined || typeof artifact.body !== 'string' || !isArtifactTextDocument(artifact)) {
        return <ArtifactProseBody key={artifact.id} testID="artifact:body" markdown={artifactDocumentMarkdown(text, language)} />;
    }
    return <ArtifactPassageSelection artifactId={artifact.id} markdown={body}
        revision={{ headerVersion: artifact.headerVersion, bodyVersion: artifact.bodyVersion }}
        margin={props.margin} onRequestNativeSelection={showArtifactPassageRefineSheet} scope={props.lifetime?.scope} />;
}
