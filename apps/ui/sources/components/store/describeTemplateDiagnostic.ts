import { t } from '@/text';

/** What the template reader found, in the person's words; its reasons are an open list, so an unknown one gets the general sentence. */
export function describeTemplateDiagnostic(reason: string): string {
  switch (reason) {
    case 'unresolved_file_variable':
    case 'unresolved_domain_reference':
    case 'unsupported_variable':
    case 'unsupported_helper':
    case 'unsupported_generator':
    case 'unsupported_environment':
    case 'cyclic_variable': return t('capabilities.store.appPage.reviewVariable');
    case 'secret_content_requires_binding':
    case 'secret_default_requires_review': return t('capabilities.store.appPage.reviewSecret');
    case 'sidecar_file_requires_review':
    case 'directory_source_requires_preparation': return t('capabilities.store.appPage.reviewFile');
    case 'ambiguous_domain_port':
    case 'conflicting_domain_owner':
    case 'unknown_domain_service':
    case 'unsupported_domain':
    case 'invalid_domains': return t('capabilities.store.appPage.reviewAddress');
    default: return t('capabilities.store.appPage.reviewUnsupported');
  }
}
