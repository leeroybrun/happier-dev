/* eslint-disable @typescript-eslint/naming-convention */
/**
 * GENERATED FILE CONTRACT (PS-04)
 *
 * This file is the UI-side generated bundled entry map for first-party bundled
 * Agent UI descriptors and predecessor-scoped message metadata writers.
 *
 * It is split out from `generatedBundledPluginEntries.ts` to avoid import cycles
 * between agent UI behavior graphs, message compatibility, and registry maps.
 *
 * This file is emitted by:
 * - `apps/cli/scripts/build-owned/generateBundledPluginEntries.ts`
 */

import type { CanonicalAgentId } from './registryCore';
import { buildClaudePredecessorMessageMeta } from '@happier-dev/protocol/agents/claude/predecessor-message-meta';

export type BundledAgentUiBehaviorDescriptor = Readonly<{
    agentId: CanonicalAgentId;
    descriptor: Readonly<Record<string, unknown>>;
}>;

export const BUNDLED_CANONICAL_AGENT_UI_BEHAVIOR_DESCRIPTORS: Readonly<
    Partial<Record<CanonicalAgentId, BundledAgentUiBehaviorDescriptor>>
> = Object.freeze({
    antigravity: Object.freeze({
        agentId: 'antigravity' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  }
} as const),
    }),
    auggie: Object.freeze({
        agentId: 'auggie' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": [
      {
        "chip": {
          "iconName": "magnifying-glass",
          "kind": "booleanOption",
          "offLabelKey": "agentInput.auggieIndexingChip.off",
          "onLabelKey": "agentInput.auggieIndexingChip.on",
          "optionStateKey": "allowIndexing"
        },
        "id": "auggie-allow-indexing",
        "slot": "newSession.agentInputExtraActionChips"
      }
    ]
  },
  "descriptorId": "auggie.uiBehavior.v1",
  "newSession": {
    "agentOptions": [
      {
        "key": "allowIndexing",
        "kind": "boolean",
        "spawnConfigOption": true
      }
    ]
  }
} as const),
    }),
    claude: Object.freeze({
        agentId: 'claude' as CanonicalAgentId,
        descriptor: Object.freeze({
  "accountingSourcePresentation": [
    {
      "sourceId": "claude-assistant-usage",
      "title": {
        "fallback": "Claude responses",
        "key": "usage.board.page.sourceClaudeResponses"
      }
    },
    {
      "sourceId": "claude-sdk-result",
      "title": {
        "fallback": "Claude session summaries",
        "key": "usage.board.page.sourceClaudeSessionSummaries"
      }
    }
  ],
  "askUserQuestion": {
    "dialogs": [
      {
        "dialogId": "switch_model",
        "terminalSecondaryAction": {
          "descriptionKey": "tools.askUserQuestion.attachedTerminalNotice.description",
          "kind": "openAttachedTerminal",
          "labelKey": "tools.askUserQuestion.attachedTerminalNotice.openTerminal"
        }
      },
      {
        "dialogId": "usage_limit",
        "terminalSecondaryAction": {
          "descriptionKey": "tools.askUserQuestion.attachedTerminalNotice.description",
          "kind": "openAttachedTerminal",
          "labelKey": "tools.askUserQuestion.attachedTerminalNotice.openTerminal"
        }
      },
      {
        "dialogId": "resume_choice",
        "settingMutation": {
          "allowedValues": [
            "resume_from_summary",
            "resume_full_session"
          ],
          "settingId": {
            "localId": "claudeUnifiedTerminalResumeChoice",
            "scope": "account"
          }
        },
        "terminalSecondaryAction": {
          "descriptionKey": "tools.askUserQuestion.attachedTerminalNotice.description",
          "kind": "openAttachedTerminal",
          "labelKey": "tools.askUserQuestion.attachedTerminalNotice.openTerminal"
        }
      },
      {
        "dialogId": "safeguard_pause",
        "terminalSecondaryAction": {
          "descriptionKey": "tools.askUserQuestion.attachedTerminalNotice.description",
          "kind": "openAttachedTerminal",
          "labelKey": "tools.askUserQuestion.attachedTerminalNotice.openTerminal"
        }
      },
      {
        "dialogId": "effort_change",
        "terminalSecondaryAction": {
          "descriptionKey": "tools.askUserQuestion.attachedTerminalNotice.description",
          "kind": "openAttachedTerminal",
          "labelKey": "tools.askUserQuestion.attachedTerminalNotice.openTerminal"
        }
      },
      {
        "dialogId": "trust_folder",
        "settingMutation": {
          "allowedValues": [
            "always_trust_happier_workspaces",
            "always_reject_happier_workspaces"
          ],
          "settingId": {
            "localId": "claudeUnifiedTerminalWorkspaceTrust",
            "scope": "account"
          }
        },
        "terminalSecondaryAction": {
          "descriptionKey": "tools.askUserQuestion.attachedTerminalNotice.description",
          "kind": "openAttachedTerminal",
          "labelKey": "tools.askUserQuestion.attachedTerminalNotice.openTerminal"
        }
      },
      {
        "dialogId": "unrecognized_confirmation",
        "terminalNotice": {
          "headerKey": "tools.askUserQuestion.attachedTerminalNotice.header",
          "questionKey": "tools.askUserQuestion.attachedTerminalNotice.question"
        },
        "terminalSecondaryAction": {
          "descriptionKey": "tools.askUserQuestion.attachedTerminalNotice.description",
          "kind": "openAttachedTerminal",
          "labelKey": "tools.askUserQuestion.attachedTerminalNotice.openTerminal"
        }
      }
    ]
  },
  "attachedSessionTerminal": {
    "supported": true
  },
  "components": {
    "slots": [
      {
        "id": "claude.subagentLaunchCards",
        "props": {
          "teamIds": {
            "kind": "subagentGroupKeys",
            "subagentKinds": [
              "agent_team_member"
            ]
          }
        },
        "slot": "sessionSubagents.launchCards",
        "surfaceId": "subagent-launch"
      },
      {
        "iconName": "users",
        "id": "claude.teammateDetailsTab",
        "resourceKind": "claudeSubagentLauncher",
        "slot": "sessionSubagents.teammateDetailsTab",
        "surfaceId": "subagent-details",
        "tab": {
          "keyPrefix": "claude-subagent-launcher",
          "subtitleKey": "session.subagents.panel.launchClaudeTeamsSubtitle",
          "titleKey": "session.subagents.panel.claudeTeamTitle"
        }
      }
    ]
  },
  "connectedServices": {
    "poolSettings": [
      {
        "id": "claude-auto-continue",
        "kind": "boolean",
        "policyKey": "nativeUsageLimitContinuation",
        "serviceLocalIds": [
          "claude-subscription",
          "anthropic"
        ],
        "subtitleKey": "connectedServicesPool.nativeUsageLimitContinuationSubtitle",
        "titleKey": "connectedServicesPool.nativeUsageLimitContinuationTitle"
      }
    ]
  },
  "contextWindow": {
    "defaultTokens": 200000,
    "modelRules": [
      {
        "descriptionIncludesAny": [
          "1 million",
          "1m context"
        ],
        "idSuffix": "[1m]",
        "tokens": 1000000
      }
    ],
    "observedUsageBumpTokens": [
      200000,
      1000000
    ],
    "trustObservedUsageBeyondKnown": true
  },
  "descriptorId": "claude.uiBehavior.v1",
  "externalSessions": {
    "browse": {
      "compatibleSource": {
        "optionalFields": [
          "configDir",
          "projectId"
        ],
        "sourceKind": "claudeConfig"
      },
      "linkEnsureRequestExtras": {
        "sourceFromCandidate": {
          "optionalFields": [
            "configDir",
            "projectId"
          ],
          "sourceKind": "claudeConfig"
        }
      },
      "order": 20,
      "sourceOptions": [
        {
          "key": "claude:default",
          "labelKey": "externalSessions.browseSourceClaudeDefault",
          "source": {
            "kind": "claudeConfig"
          }
        }
      ]
    },
    "sessionHandoff": {
      "clearMetadataKeys": [
        "claudeTranscriptPath",
        "claudeLastCheckpointId",
        "claudeLastAssistantUuid"
      ]
    }
  },
  "message": {
    "metaOverrides": [
      {
        "id": "reasoning-effort",
        "normalize": "trimLowercase",
        "targetKey": "reasoningEffort",
        "value": {
          "key": "reasoning_effort",
          "kind": "sessionConfigOptionOverride"
        }
      }
    ]
  },
  "payload": {
    "sessionExtras": {
      "booleanValues": {
        "false": "agentSdk",
        "true": "unifiedTerminal"
      },
      "defaultValue": "agentSdk",
      "settingKey": {
        "localId": "claudeUnifiedTerminalEnabled",
        "scope": "account"
      },
      "values": [
        "agentSdk",
        "unifiedTerminal"
      ]
    }
  },
  "pendingDelivery": {
    "custodyLabelKey": "session.pendingMessages.deliveryStatus.queuedInClaude",
    "interruptAndRun": true
  },
  "sessionComposer": {
    "nonSteerableWhileBusy": {
      "freshModelOverride": true,
      "metaKeys": [
        "reasoningEffort"
      ],
      "reason": "provider_config_change_refused",
      "sessionConfigOptionIds": [
        "reasoning_effort"
      ]
    }
  },
  "workState": {
    "editableGoals": {
      "capabilityDriven": true,
      "persistedGoalSnapshot": {
        "itemKind": "goal",
        "path": [
          "sessionWorkStateV1"
        ],
        "providerFields": [
          "agentId",
          "backendId"
        ]
      }
    }
  }
} as const),
    }),
    codebuddy: Object.freeze({
        agentId: 'codebuddy' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  }
} as const),
    }),
    codex: Object.freeze({
        agentId: 'codex' as CanonicalAgentId,
        descriptor: Object.freeze({
  "accountingSourcePresentation": [
    {
      "sourceId": "codex-app-server-token-usage",
      "title": {
        "fallback": "usage · {agent}",
        "key": "usage.board.page.sourceAccountingAgent",
        "params": {
          "agent": "Codex"
        }
      }
    },
    {
      "sourceId": "codex-app-server-response-usage",
      "title": {
        "fallback": "usage · {agent}",
        "key": "usage.board.page.sourceAccountingAgent",
        "params": {
          "agent": "Codex"
        }
      }
    },
    {
      "sourceId": "codex-native-accounting",
      "title": {
        "fallback": "usage · {agent}",
        "key": "usage.board.page.sourceAccountingAgent",
        "params": {
          "agent": "Codex"
        }
      }
    }
  ],
  "cloud": {
    "cloudResumeById": true,
    "destination": {
      "labelKey": "newSession.codexCloud.inCloud",
      "mark": "agent",
      "titleKey": "newSession.codexCloud.provider"
    },
    "environment": {
      "defaultRepository": "github",
      "defaultRepositoryOrigin": {
        "alternateSshAuthority": "ssh.github.com:443",
        "host": "github.com"
      },
      "fields": [
        {
          "key": "id",
          "kind": "text",
          "labelKey": "newSession.codexCloud.environmentId",
          "testId": "new-session-codex-cloud-environment-id"
        }
      ],
      "helpKey": "newSession.codexCloud.localFolderUnsupported",
      "helpLink": {
        "labelKey": "newSession.codexCloud.getEnvironmentId",
        "url": "https://chatgpt.com/codex/cloud"
      },
      "options": {
        "actionId": "happier.agent.codex/actions/cloud-environments",
        "credentialService": {
          "localId": "openai-codex",
          "pluginId": "happier.agent.codex"
        },
        "fieldPath": "savedEnvironment"
      },
      "requiredKey": "newSession.codexCloud.provideEnvironmentId",
      "selection": {
        "kind": "savedId"
      },
      "supportsDefault": true
    },
    "payer": {
      "controllerLabelKey": "newSession.codexCloud.controllerConsequence",
      "labelKey": "newSession.codexCloud.consequence"
    },
    "readiness": {
      "installKey": "newSession.codexCloud.installRequired",
      "kind": "native",
      "readyKey": "newSession.codexCloud.ready",
      "signInKey": "newSession.codexCloud.signInRequired",
      "testId": "new-session-codex-cloud-readiness",
      "updateKey": "newSession.codexCloud.updateRequired"
    },
    "textOnlyKey": "newSession.codexCloud.textOnly",
    "vendorLink": {
      "activePausedKey": "newSession.codexCloud.activePaused",
      "copyIdKey": "newSession.codexCloud.copyThreadId",
      "idPattern": {
        "ignoreCase": true,
        "source": "^[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}$"
      },
      "labelKey": "newSession.codexCloud.open",
      "pausedKey": "newSession.codexCloud.statusPaused",
      "resume": {
        "command": "codex resume --cloud",
        "labelKey": "newSession.codexCloud.copyResumeCommand"
      },
      "url": "https://chatgpt.com/codex/cloud",
      "waitingKey": "newSession.codexCloud.inputRequired"
    }
  },
  "components": {
    "slots": []
  },
  "contextWindow": {
    "defaultTokens": 372000,
    "modelRules": [
      {
        "idSuffix": "gpt-5.6-sol",
        "tokens": 372000
      },
      {
        "idSuffix": "gpt-5.6-terra",
        "tokens": 372000
      },
      {
        "idSuffix": "gpt-5.6-luna",
        "tokens": 372000
      },
      {
        "idSuffix": "gpt-5.5",
        "tokens": 272000
      },
      {
        "idSuffix": "gpt-5.4",
        "tokens": 272000
      },
      {
        "idSuffix": "gpt-5.4-mini",
        "tokens": 272000
      }
    ]
  },
  "externalSessions": {
    "browse": {
      "compatibleSource": {
        "optionalFields": [
          "home",
          "connectedServiceId",
          "connectedServiceProfileId",
          "connectedServiceGroupId",
          "homePath"
        ],
        "sourceKind": "codexHome"
      },
      "connectedServiceProfileSources": [
        {
          "keyPrefix": "codex:connected-service",
          "labelKey": "externalSessions.browseSourceCodexConnectedServices",
          "labelParams": {
            "service": "OpenAI Codex"
          },
          "profileIdField": "connectedServiceProfileId",
          "serviceId": "openai-codex",
          "serviceIdField": "connectedServiceId",
          "source": {
            "home": "connectedService",
            "kind": "codexHome"
          }
        }
      ],
      "linkEnsureRequestExtras": {
        "sourceFromCandidate": {
          "optionalFields": [
            "home",
            "connectedServiceId",
            "connectedServiceProfileId",
            "connectedServiceGroupId",
            "homePath"
          ],
          "sourceKind": "codexHome"
        }
      },
      "lockedConnectedServiceSource": {
        "groupIdField": "connectedServiceGroupId",
        "keyPrefix": "codex:connected-service",
        "profileIdField": "connectedServiceProfileId",
        "serviceId": "openai-codex",
        "serviceIdField": "connectedServiceId",
        "source": {
          "home": "connectedService",
          "kind": "codexHome"
        }
      },
      "order": 10,
      "sourceOptions": [
        {
          "key": "codex:user",
          "labelKey": "externalSessions.browseSourceCodexUserHome",
          "source": {
            "home": "user",
            "kind": "codexHome"
          }
        }
      ]
    }
  },
  "guidance": {
    "includeInSessionGettingStartedCliExamples": true
  },
  "newSession": {
    "relevantInstallableDeps": [
      {
        "keys": [
          "codex-acp"
        ],
        "when": {
          "all": [
            {
              "kind": "experimentsEnabled"
            },
            {
              "any": [
                {
                  "aliases": {
                    "mcp": "mcp",
                    "mcp_resume": "acp"
                  },
                  "kind": "settingEquals",
                  "settingKey": {
                    "localId": "codexBackendMode",
                    "scope": "account"
                  },
                  "value": "acp"
                },
                {
                  "kind": "settingTrue",
                  "settingKey": {
                    "localId": "experimentalCodexAcp",
                    "scope": "account"
                  }
                }
              ]
            }
          ]
        }
      }
    ]
  },
  "payload": {
    "sessionExtras": {
      "aliases": {
        "mcp": "mcp",
        "mcp_resume": "acp"
      },
      "defaultValue": "appServer",
      "outputKey": "codexBackendMode",
      "settingKey": {
        "localId": "codexBackendMode",
        "scope": "account"
      },
      "values": [
        "acp",
        "appServer"
      ]
    }
  },
  "resume": {
    "experimentSwitches": [
      {
        "id": "resumeAcp",
        "when": {
          "aliases": {
            "mcp": "mcp",
            "mcp_resume": "acp"
          },
          "kind": "settingEquals",
          "settingKey": {
            "localId": "codexBackendMode",
            "scope": "account"
          },
          "value": "acp"
        }
      }
    ]
  },
  "workState": {
    "editableGoals": {
      "capabilityDriven": true,
      "persistedGoalSnapshot": {
        "itemKind": "goal",
        "path": [
          "sessionWorkStateV1"
        ],
        "providerFields": [
          "agentId",
          "backendId"
        ]
      }
    }
  }
} as const),
    }),
    copilot: Object.freeze({
        agentId: 'copilot' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  }
} as const),
    }),
    cursor: Object.freeze({
        agentId: 'cursor' as CanonicalAgentId,
        descriptor: Object.freeze({
  "cloud": {
    "cloudResumeById": true,
    "destination": {
      "labelKey": "newSession.cursorCloud.placement",
      "mark": "agent",
      "titleKey": "newSession.cursorCloud.title"
    },
    "environment": {
      "fields": [
        {
          "key": "id",
          "kind": "text",
          "labelKey": "newSession.cursorCloud.environment",
          "testId": "new-session-cursor-cloud-environment-id"
        }
      ],
      "options": {
        "actionId": "happier.agent.cursor/actions/cloud-environments",
        "credentialService": {
          "localId": "cursor-account",
          "pluginId": "happier.agent.cursor"
        },
        "fieldPath": "savedEnvironment",
        "repositoryFilter": true
      },
      "requiredKey": "newSession.cursorCloud.environmentRequired",
      "selection": {
        "kind": "savedId"
      }
    },
    "payer": {
      "labelKey": "newSession.cursorCloud.consequence"
    },
    "readiness": {
      "checkingKey": "newSession.cursorCloud.checking",
      "kind": "credential",
      "missingKey": "newSession.cursorCloud.needsKey",
      "purpose": {
        "consumer": {
          "localId": "cursor",
          "pluginId": "happier.agent.cursor"
        },
        "purpose": "cloud-session"
      },
      "testId": "new-session-cursor-cloud-readiness",
      "unavailableKey": "newSession.cursorCloud.unknown"
    },
    "textOnlyKey": "newSession.cursorCloud.textOnly",
    "vendorLink": {
      "appendSessionId": true,
      "copyIdKey": "newSession.cursorCloud.copyAgentId",
      "idPattern": {
        "ignoreCase": true,
        "source": "^bc-[a-f\\d]{8}-(?:[a-f\\d]{4}-){3}[a-f\\d]{12}$"
      },
      "labelKey": "newSession.cursorCloud.open",
      "pausedKey": "newSession.cursorCloud.paused",
      "url": "https://cursor.com/agents",
      "waitingKey": "newSession.cursorCloud.waiting"
    }
  },
  "components": {
    "slots": []
  },
  "externalSessions": {
    "browse": {
      "sourceOptions": [
        {
          "key": "cursor:cli",
          "labelKey": "externalSessions.browseSourceCursorCli",
          "source": {
            "kind": "cursorHome"
          }
        },
        {
          "key": "cursor:app",
          "labelKey": "externalSessions.browseSourceCursorApp",
          "source": {
            "kind": "cursorApp"
          }
        }
      ]
    }
  }
} as const),
    }),
    devin: Object.freeze({
        agentId: 'devin' as CanonicalAgentId,
        descriptor: Object.freeze({
  "cloud": {
    "destination": {
      "labelKey": "newSession.devinCloud.inCloud",
      "mark": "agent",
      "titleKey": "newSession.devinCloud.title"
    },
    "environment": {
      "fields": [
        {
          "key": "organizationId",
          "kind": "text",
          "labelKey": "newSession.devinCloud.organization",
          "pattern": "^[^/\\s]+$(?![\\s\\S])",
          "testId": "new-session-devin-cloud-organization"
        },
        {
          "key": "repo",
          "kind": "text",
          "labelKey": "newSession.devinCloud.repository",
          "pattern": "^[^/\\s]+\\/[^/\\s]+$",
          "placeholder": "owner/repository",
          "testId": "new-session-devin-cloud-repository"
        }
      ],
      "requiredKey": "newSession.devinCloud.environmentRequired",
      "selection": {
        "kind": "savedId",
        "separator": "/"
      }
    },
    "payer": {
      "environmentFieldKey": "organizationId",
      "environmentLabelKey": "newSession.devinCloud.organizationConsequence",
      "labelKey": "newSession.devinCloud.consequence"
    },
    "readiness": {
      "checkingKey": "newSession.devinCloud.checking",
      "kind": "credential",
      "missingKey": "newSession.devinCloud.connectKey",
      "purpose": {
        "consumer": {
          "localId": "devin",
          "pluginId": "happier.agent.devin"
        },
        "purpose": "devin-rest"
      },
      "readyKey": "newSession.devinCloud.ready",
      "testId": "new-session-devin-cloud-readiness",
      "unavailableKey": "newSession.devinCloud.readinessUnknown"
    },
    "textOnlyKey": "newSession.devinCloud.textOnly",
    "vendorLink": {
      "appendSessionId": true,
      "labelKey": "newSession.devinCloud.open",
      "pausedKey": "newSession.devinCloud.paused",
      "url": "https://app.devin.ai/sessions",
      "waitingKey": "newSession.devinCloud.waiting"
    }
  },
  "components": {
    "slots": []
  }
} as const),
    }),
    droid: Object.freeze({
        agentId: 'droid' as CanonicalAgentId,
        descriptor: Object.freeze({
  "cloud": {
    "cloudResumeById": true,
    "destination": {
      "labelKey": "newSession.factoryCloud.title",
      "mark": "agent",
      "titleKey": "newSession.factoryCloud.title"
    },
    "environment": {
      "fields": [
        {
          "key": "id",
          "kind": "text",
          "labelKey": "newSession.factoryCloud.environmentId",
          "testId": "new-session-factory-cloud-workspace-id"
        }
      ],
      "requiredKey": "newSession.factoryCloud.workspaceRequired",
      "selection": {
        "choices": [
          {
            "fieldLabelKey": "newSession.factoryCloud.environmentId",
            "id": "environment",
            "labelKey": "newSession.cloudWhere.environment"
          },
          {
            "fieldLabelKey": "newSession.factoryCloud.computerId",
            "id": "computer",
            "labelKey": "newSession.factoryCloud.computer"
          }
        ],
        "choiceTestIdPrefix": "new-session-factory-cloud-target",
        "kind": "savedId"
      }
    },
    "payer": {
      "labelKey": "newSession.factoryCloud.consequence"
    },
    "readiness": {
      "checkingKey": "common.loading",
      "kind": "credential",
      "missingKey": "newSession.factoryCloud.connect",
      "purpose": {
        "consumer": {
          "localId": "droid",
          "pluginId": "happier.agent.droid"
        },
        "purpose": "factory-cloud"
      },
      "recovery": "connectedAccounts",
      "unavailableKey": "common.unavailable"
    },
    "textOnlyKey": "newSession.factoryCloud.textOnly",
    "vendorLink": {
      "copyIdKey": "sessionInfo.copyProviderSessionId",
      "labelKey": "newSession.factoryCloud.open",
      "pausedKey": "newSession.factoryCloud.paused",
      "url": "https://app.factory.ai",
      "waitingKey": "newSession.factoryCloud.waiting"
    }
  },
  "components": {
    "slots": []
  }
} as const),
    }),
    fx: Object.freeze({
        agentId: 'fx' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  }
} as const),
    }),
    gemini: Object.freeze({
        agentId: 'gemini' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  }
} as const),
    }),
    grok: Object.freeze({
        agentId: 'grok' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  }
} as const),
    }),
    kilo: Object.freeze({
        agentId: 'kilo' as CanonicalAgentId,
        descriptor: Object.freeze({
  "cloud": {
    "cloudResumeById": true,
    "destination": {
      "labelKey": "newSession.kiloCloud.inCloud",
      "mark": "agent",
      "titleKey": "newSession.kiloCloud.title"
    },
    "environment": {
      "fields": [
        {
          "key": "repo",
          "kind": "text",
          "labelKey": "newSession.kiloCloud.repository",
          "placeholder": "owner/repository",
          "testId": "new-session-kilo-cloud-repository"
        },
        {
          "key": "branch",
          "kind": "text",
          "labelKey": "newSession.kiloCloud.branch",
          "testId": "new-session-kilo-cloud-branch"
        }
      ],
      "requiredKey": "newSession.kiloCloud.repositoryRequired",
      "selection": {
        "key": "repository",
        "kind": "object"
      }
    },
    "payer": {
      "labelKey": "newSession.kiloCloud.executionConsequence",
      "scopes": {
        "organization": "newSession.kiloCloud.organization",
        "personal": "newSession.kiloCloud.personal",
        "unavailable": "newSession.kiloCloud.payerUnavailable"
      }
    },
    "readiness": {
      "credential": {
        "checkingKey": "newSession.cloudWhere.checking",
        "missingKey": "newSession.kiloCloud.selectedKeyUnavailable",
        "purpose": {
          "consumer": {
            "localId": "kilo",
            "pluginId": "happier.agent.kilo"
          },
          "purpose": "kilo-cloud"
        },
        "readyKey": "newSession.kiloCloud.selectedKeyReady",
        "recovery": "connectedAccounts",
        "unavailableKey": "newSession.cloudWhere.readinessUnknown"
      },
      "installKey": "newSession.kiloCloud.installRequired",
      "kind": "native",
      "readyKey": "newSession.kiloCloud.ready",
      "signInKey": "newSession.kiloCloud.signInRequired",
      "testId": "new-session-kilo-cloud-readiness",
      "updateKey": "newSession.kiloCloud.updateRequired"
    }
  },
  "components": {
    "slots": []
  }
} as const),
    }),
    kimi: Object.freeze({
        agentId: 'kimi' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  }
} as const),
    }),
    kiro: Object.freeze({
        agentId: 'kiro' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  },
  "externalSessions": {
    "browse": {
      "sourceOptions": [
        {
          "key": "kiro:cli-v3",
          "labelKey": "externalSessions.browseSourceKiroCliV3",
          "source": {
            "kind": "kiroAcpLocal"
          }
        },
        {
          "key": "kiro:cli-v1",
          "labelKey": "externalSessions.browseSourceKiroCliV1",
          "source": {
            "kind": "kiroChatStore"
          }
        }
      ]
    }
  }
} as const),
    }),
    muse: Object.freeze({
        agentId: 'muse' as CanonicalAgentId,
        descriptor: Object.freeze({
  "accountingSourcePresentation": [
    {
      "sourceId": "muse-native-accounting",
      "title": {
        "fallback": "usage · {agent}",
        "key": "usage.board.page.sourceAccountingAgent",
        "params": {
          "agent": "Muse"
        }
      }
    }
  ]
} as const),
    }),
    ohMyPi: Object.freeze({
        agentId: 'ohMyPi' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  },
  "externalSessions": {
    "browse": {
      "compatibleSource": {
        "optionalFields": [
          "agentDir"
        ],
        "sourceKind": "ohMyPiAgentDir"
      },
      "linkEnsureRequestExtras": {
        "sourceFromCandidate": {
          "optionalFields": [
            "agentDir"
          ],
          "sourceKind": "ohMyPiAgentDir"
        }
      },
      "order": 25,
      "sourceOptions": [
        {
          "detail": "~/.omp/agent",
          "key": "ohMyPi:default-agent-dir",
          "labelKey": "agentInput.agent.ohMyPi",
          "source": {
            "kind": "ohMyPiAgentDir"
          }
        }
      ]
    }
  }
} as const),
    }),
    opencode: Object.freeze({
        agentId: 'opencode' as CanonicalAgentId,
        descriptor: Object.freeze({
  "accountingSourcePresentation": [
    {
      "sourceId": "opencode-native-accounting",
      "title": {
        "fallback": "usage · {agent}",
        "key": "usage.board.page.sourceAccountingAgent",
        "params": {
          "agent": "OpenCode"
        }
      }
    }
  ],
  "attachedSessionTerminal": {
    "supported": true
  },
  "components": {
    "slots": []
  },
  "descriptorId": "opencode.uiBehavior.v1",
  "externalSessions": {
    "browse": {
      "compatibleSource": {
        "optionalFields": [
          "baseUrl",
          "directory"
        ],
        "sourceKind": "opencodeServer"
      },
      "order": 30,
      "sourceOptions": [
        {
          "key": "opencode:default",
          "labelKey": "externalSessions.browseSourceOpenCodeDefault",
          "source": {
            "kind": "opencodeServer"
          }
        }
      ]
    }
  },
  "guidance": {
    "includeInSessionGettingStartedCliExamples": true
  },
  "newSession": {
    "transcriptStorageModesByBackendMode": {
      "acp": [
        "persisted"
      ],
      "server": [
        "persisted",
        "direct"
      ]
    }
  },
  "payload": {
    "environmentVariables": {
      "backendMode": {
        "defaultValue": "server",
        "envKey": "HAPPIER_OPENCODE_BACKEND_MODE",
        "settingKey": {
          "localId": "opencodeBackendMode",
          "scope": "account"
        },
        "values": [
          "server",
          "acp"
        ]
      },
      "serverBaseUrl": {
        "allowedProtocols": [
          "http:",
          "https:"
        ],
        "byServerIdSettingKey": {
          "localId": "opencodeServerBaseUrlByServerIdV1",
          "scope": "account"
        },
        "envKey": "HAPPIER_OPENCODE_SERVER_URL",
        "explicitEnvKey": "HAPPIER_OPENCODE_SERVER_URL_EXPLICIT",
        "originOnly": true,
        "rejectCredentials": true,
        "settingKey": {
          "localId": "opencodeServerBaseUrl",
          "scope": "account"
        }
      }
    }
  }
} as const),
    }),
    pi: Object.freeze({
        agentId: 'pi' as CanonicalAgentId,
        descriptor: Object.freeze({
  "accountingSourcePresentation": [
    {
      "sourceId": "pi-native-accounting",
      "title": {
        "fallback": "usage · {agent}",
        "key": "usage.board.page.sourceAccountingAgent",
        "params": {
          "agent": "Pi"
        }
      }
    },
    {
      "sourceId": "pi-session-stats",
      "title": {
        "fallback": "usage · {agent}",
        "key": "usage.board.page.sourceAccountingAgent",
        "params": {
          "agent": "Pi"
        }
      }
    }
  ],
  "components": {
    "slots": []
  },
  "descriptorId": "pi.uiBehavior.v1"
} as const),
    }),
    qwen: Object.freeze({
        agentId: 'qwen' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  }
} as const),
    }),
    coderabbit: Object.freeze({
        agentId: 'coderabbit' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  }
} as const),
    }),
    deepsec: Object.freeze({
        agentId: 'deepsec' as CanonicalAgentId,
        descriptor: Object.freeze({
  "components": {
    "slots": []
  }
} as const),
    }),
});

const CLAUDE_PREDECESSOR_MESSAGE_META_DEFAULTS = {
  "claudeCodeExperimentalAgentTeamsEnabled": false,
  "claudeCodeIncludeInNativeHistory": false,
  "claudeCodeModeEnabled": false,
  "claudeDynamicModelProbeEnabled": true,
  "claudeLocalPermissionBridgeEnabled": true,
  "claudeLocalPermissionBridgeTimeoutSeconds": 600,
  "claudeLocalPermissionBridgeWaitIndefinitely": true,
  "claudeRemoteAdvancedOptionsJson": "",
  "claudeRemoteAgentSdkEnabled": true,
  "claudeRemoteDebugCategories": [],
  "claudeRemoteDebugEnabled": false,
  "claudeRemoteDisableTodos": false,
  "claudeRemoteEnableFileCheckpointing": false,
  "claudeRemoteIdleReclaimEnabled": false,
  "claudeRemoteIdleReclaimTimeoutMinutes": 30,
  "claudeRemoteMaxThinkingTokens": null,
  "claudeRemoteSettingSources": "user_project",
  "claudeRemoteSettingSourcesV2": [
    "user",
    "project",
    "local"
  ],
  "claudeRemoteStrictMcpServerConfig": false,
  "claudeRemoteVerboseEnabled": false,
  "claudeSessionRetentionV1": null,
  "claudeUnifiedTerminalEnabled": false,
  "claudeUnifiedTerminalHost": "auto",
  "claudeUnifiedTerminalPermissionResponseLocation": "app_and_terminal",
  "claudeUnifiedTerminalQuestionResponseLocation": "app_and_terminal",
  "claudeUnifiedTerminalResumeChoice": "ask_every_time",
  "claudeUnifiedTerminalWorkspaceTrust": "ask_every_time"
} as const;

export type BundledAgentPredecessorMessageMetaWriter = Readonly<{
    buildPredecessorMessageMeta(settings: Readonly<Record<string, unknown>>):
        Readonly<Record<string, string | number | boolean | null | readonly string[]>>;
}>;

export const BUNDLED_CANONICAL_AGENT_PREDECESSOR_MESSAGE_META_WRITERS: Readonly<
    Partial<Record<CanonicalAgentId, BundledAgentPredecessorMessageMetaWriter>>
> = Object.freeze({
    claude: {
        buildPredecessorMessageMeta: (settings) => buildClaudePredecessorMessageMeta(settings, CLAUDE_PREDECESSOR_MESSAGE_META_DEFAULTS),
    },
});
