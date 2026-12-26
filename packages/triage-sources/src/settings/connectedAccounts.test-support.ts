import { CONNECTED_SERVICES_ACCOUNTS_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/connect/configurationActionIdsV1';
import { CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/connect/configurationActionsV1';

export { CONNECTED_SERVICES_ACCOUNTS_LIST_ACTION_ID_V1 };

export const emptySavedAccounts = CONNECTED_SERVICE_CONFIGURATION_ACTION_OUTPUT_SCHEMAS_V1[
  CONNECTED_SERVICES_ACCOUNTS_LIST_ACTION_ID_V1
].parse({
  accounts: [],
  pools: [],
  source: { completeness: 'complete', observedAtMs: null },
  healthBasis: 'credentials',
});
