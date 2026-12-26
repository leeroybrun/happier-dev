
export const OPENCODE_UI_DESCRIPTOR = Object.freeze({
  kind: 'plugin.ui.v1',
  pluginId: 'opencode',
  agentId: 'opencode',
  version: 1,
  identityColor: { light: '#4a3aa7', dark: '#9085e9' },
  display: {
    nameKey: 'agentInput.agent.opencode',
    subtitleKey: 'profiles.aiBackend.opencodeSubtitle',
    permissionModeI18nPrefix: 'agentInput.codexPermissionMode',
    availability: { experimental: false },
    connectedService: { serviceId: null, labelKey: 'agentInput.agent.opencode', connectRoute: null },
    flavorAliases: ['opencode', 'open-code'],
    permissions: {
      promptProtocol: 'codexDecision',
    },
    resume: {
      uiVendorResumeIdLabelKey: 'sessionInfo.opencodeSessionId',
      uiVendorResumeIdCopiedKey: 'sessionInfo.opencodeSessionIdCopied',
    },
    localControl: true,
    toolRendering: {
      hideUnknownToolsByDefault: false,
    },
    picker: {
      iconName: 'code',
      iconScale: 0.9,
      cliGlyph: '</>',
      cliGlyphScale: 1.0,
      profileCompatibilityGlyphScale: 1.0,
    },
    avatarOverlay: {
      circleScale: 0.35,
      iconScaleRatio: 0.22,
    },
    icon: { assetId: 'opencode' },
  },
  behavior: {
    accountingSourcePresentation: [
      {
        sourceId: 'opencode-native-accounting',
        title: {
          key: 'usage.board.page.sourceAccountingAgent',
          fallback: 'usage · {agent}',
          params: {
            agent: 'OpenCode'
          }
        }
      }
    ],
    descriptorId: 'opencode.uiBehavior.v1',
    attachedSessionTerminal: {
      supported: true,
    },
    guidance: { includeInSessionGettingStartedCliExamples: true },
    newSession: {
      transcriptStorageModesByBackendMode: {
        server: ['persisted', 'direct'],
        acp: ['persisted'],
      },
    },
    externalSessions: {
      browse: {
        order: 30,
        sourceOptions: [
          {
            key: 'opencode:default',
            labelKey: 'externalSessions.browseSourceOpenCodeDefault',
            source: { kind: 'opencodeServer' },
          },
        ],
        compatibleSource: {
          sourceKind: 'opencodeServer',
          optionalFields: ['baseUrl', 'directory'],
        },
      },
    },
    payload: {
      environmentVariables: {
        backendMode: {
          envKey: 'HAPPIER_OPENCODE_BACKEND_MODE',
          settingKey: { scope: 'account', localId: 'opencodeBackendMode' },
          defaultValue: 'server',
          values: ['server', 'acp'],
        },
        serverBaseUrl: {
          envKey: 'HAPPIER_OPENCODE_SERVER_URL',
          explicitEnvKey: 'HAPPIER_OPENCODE_SERVER_URL_EXPLICIT',
          settingKey: { scope: 'account', localId: 'opencodeServerBaseUrl' },
          byServerIdSettingKey: { scope: 'account', localId: 'opencodeServerBaseUrlByServerIdV1' },
          allowedProtocols: ['http:', 'https:'],
          rejectCredentials: true,
          originOnly: true,
        },
      },
    },
  },
  components: { slots: [] },
  assets: {
    svgIcon: {
      assetId: 'opencode',
      viewBox: '0 0 240 300',
      paths: [
        {
          fillToken: 'text.primary',
          fillRule: 'evenodd',
          clipRule: 'evenodd',
          d: 'M0 0H240V300H0V0ZM60 60H180V240H60V60Z',
        },
        {
          fillToken: 'text.primary',
          fillOpacity: 0.25,
          d: 'M60 120H180V240H60V120Z',
        },
      ],
    },
  },
});
