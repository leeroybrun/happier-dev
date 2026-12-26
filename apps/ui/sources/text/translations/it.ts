import type { TranslationStructure } from "../_types";

const mcpServersUxTranslationExtension = {
  mcpServersConfiguredEmptySubtitle: 'Crea un server, importa il JSON dell’host o installa un preset consigliato.',
  mcpServersHeroSubtitle: ({ configuredCount }: { configuredCount: number }) => `${configuredCount} configurati in Happier`,
  mcpServersHeroSubtitleEmpty: 'Crea i server una volta, verifica dove si applicano e importa ciò che già usano altri strumenti.',
  mcpServersSegmentConfigured: 'Configurato',
  mcpServersSegmentConfiguredSubtitle: 'Il tuo catalogo Happier',
  mcpServersSegmentDetected: 'Rilevato',
  mcpServersSegmentDetectedSubtitle: 'Trovato nei file di configurazione del provider',
  mcpServersSegmentPreview: 'Anteprima',
  mcpServersSegmentPreviewSubtitle: 'Ciò che riceverà questa sessione',
  mcpServersAdvancedTitle: 'Avanzate',
  mcpServersAdvancedSubtitle: 'Modalità rigorosa e comportamento di validazione',
  mcpServersDetectedDirectoryTitle: 'Directory del progetto',
  mcpServersDetectedDirectorySubtitle: 'Percorso workspace facoltativo per configurazioni a livello di progetto',
  mcpServersDetectedDirectoryPlaceholder: '/percorso/del/progetto',
  mcpServersPreviewAgentTitle: 'Motore',
  mcpServersPreviewMachineTitle: 'Macchina',
  mcpServersPreviewDeliveryTitle: 'Consegna degli strumenti',
  mcpServersPreviewDirectoryTitle: 'Directory del workspace',
  mcpServersPreviewDirectorySubtitle: 'Scegli la cartella in cui prevedi di avviare la sessione',
  mcpServersPreviewDirectoryPlaceholder: '/percorso/del/workspace',
  mcpServersPreviewRefreshTitle: 'Aggiorna anteprima',
  mcpServersPreviewRefreshSubtitle: 'Risolvi i server MCP di Happier e quelli nativi del provider per questo contesto',
  mcpServersPreviewEmptyTitle: 'Nessuna anteprima ancora',
  mcpServersPreviewEmptySubtitle: 'Scegli un backend, una macchina e una directory, quindi aggiorna per ispezionare l’insieme MCP effettivo.',
  mcpServersPreviewDirectoryRequired: 'Scegli una directory per l’anteprima di questa sessione.',
  mcpServersBuiltInDescription: 'Sempre disponibile nelle sessioni Happier.',
  mcpServersSourceHappier: 'Happier',
  mcpServersSourceBuiltIn: 'Integrato',
  mcpServersSourceDetected: 'Rilevato',
  mcpServersQuickInstallTitle: 'Installazione rapida',
  mcpServersQuickInstallSubtitle: 'Installa i server MCP comuni per sviluppatori in un solo passaggio.',
  mcpServersQuickInstallAction: 'Installa',
  mcpServersQuickInstallEmptyTitle: 'Scegli un preset',
  mcpServersQuickInstallEmptySubtitle: 'Seleziona uno dei server MCP consigliati per continuare.',
  mcpServersEditAction: 'Modifica',
  mcpServersDeleteAction: 'Rimuovi',
  mcpServersAddServerFlowSubtitle: 'Configura un server manualmente, importa il JSON dell’host o parti da un preset curato.',
  mcpServersAddFlowConfigureTitle: 'Configura',
  mcpServersAddFlowConfigureSubtitle: 'Configurazione manuale',
  mcpServersAddFlowImportJsonTitle: 'Importa JSON',
  mcpServersAddFlowImportJsonSubtitle: 'Incolla la configurazione dell’host',
  mcpServersAddFlowQuickInstallTitle: 'Installazione rapida',
  mcpServersAddFlowQuickInstallSubtitle: 'Preset curati',
  mcpServersFieldCommandLine: 'Riga di comando',
  mcpServersFieldCommandLinePlaceholder: 'npx -y @modelcontextprotocol/server-playwright',
  mcpServersTransportLocalTitle: 'Comando locale',
  mcpServersTransportLocalSubtitle: 'Esegue sulla macchina selezionata',
  mcpServersTransportHttpTitle: 'HTTP remoto',
  mcpServersTransportHttpSubtitle: 'Bridge da un endpoint HTTP',
  mcpServersTransportSseTitle: 'SSE remoto',
  mcpServersTransportSseSubtitle: 'Bridge dagli eventi inviati dal server',
  mcpServersAdvancedCommandEditorTitle: 'Editor comandi avanzato',
  mcpServersAdvancedCommandEditorSubtitle: 'Separa manualmente comando e argomenti',
  mcpServersCancelSubtitle: 'Esci senza salvare questa bozza',
  mcpServersImportJsonTitle: 'Incolla JSON host MCP',
  mcpServersImportJsonSubtitle: 'Supportiamo i formati comuni usati in README e host desktop.',
  mcpServersImportJsonPlaceholder: '{"mcpServers":{"prova":{"command":"npx","args":["-y","@playwright/mcp@latest"]}}}',
  mcpServersImportJsonErrorTitle: 'Errore di importazione',
  mcpServersImportJsonWarningsTitle: 'Avvisi di importazione',
  mcpServersImportJsonEmptyTitle: 'Nessun server ancora analizzato',
  mcpServersImportJsonEmptySubtitle: 'Incolla il JSON MCP dell’host per visualizzare l’anteprima dei server prima dell’importazione.',
  mcpServersImportJsonAction: 'Importa server',
  mcpServersImportMappingSavedSecret: 'Usa segreto salvato',
  mcpServersImportMappingMachineEnv: 'Usa variabili d’ambiente della macchina',
  mcpServersImportSecretNamePlaceholder: 'Nome del segreto salvato',
  mcpServersImportSecretValuePlaceholder: 'Valore del segreto salvato',
  mcpServersImportMachineEnvPlaceholder: 'ENV_VAR_NAME',
  mcpServersImportMappingMissingSecretName: ({ input }: { input: string }) => `Inserisci un nome di segreto salvato per ${input}.`,
  mcpServersImportMappingMissingSecretValue: ({ input }: { input: string }) =>
    `Inserisci un valore di segreto salvato per ${input} o passa alle variabili d’ambiente della macchina.`,
  mcpServersImportMappingMissingMachineEnvName: ({ input }: { input: string }) => `Inserisci un nome di variabile d’ambiente della macchina per ${input}.`,
  mcpServersAuthSavedSecret: 'Segreto salvato',
  mcpServersAuthMachineEnv: 'Variabili d’ambiente della macchina',
  mcpServersAuthPlainText: 'Testo normale',
  mcpServersAuthUnknown: 'Autenticazione sconosciuta',
  mcpServersAuthNone: 'Nessuna autenticazione',
  mcpServersScopeAllMachines: 'Tutte le macchine',
  mcpServersScopeMachine: 'Macchina',
  mcpServersScopeWorkspace: 'Area di lavoro',
  mcpServersScopeProviderProject: 'Configurazione progetto provider',
  mcpServersScopeProviderUser: 'Configurazione utente provider',
  mcpServersScopeBuiltIn: 'Integrato',
  mcpServersStatusActive: 'Attivo',
  mcpServersStatusAvailable: 'Disponibile',
  mcpServersStatusUnavailable: 'Non disponibile',
  mcpServersStatusDetected: ({ provider }: { provider: string }) => `Abilitato in ${provider}`,
  mcpServersStatusDisabledInProvider: ({ provider }: { provider: string }) => `Disabilitato in ${provider}`,
  mcpServersEditorAppliesTo: 'Si applica a',
  mcpServersEditorAppliesToSubtitle: 'Scegli dove Happier deve aggiungere questo server per impostazione predefinita.',
  mcpServersAddApplyRule: 'Aggiungi regola di applicazione',
  mcpServersAddApplyRuleSubtitle: 'Scegli dove questo server deve applicarsi per impostazione predefinita.',
  mcpServersAddApplyRuleHelp: 'Salva questa regola di applicazione per farla diventare parte di questa configurazione server.',
  mcpServersAddApplyRuleSave: 'Salva regola di applicazione',
  mcpServersDeliveryNativeTitle: 'MCP nativo',
  mcpServersDeliveryNativeSubtitle: 'Questo backend riceve gli strumenti di Happier come server MCP nativi.',
  mcpServersDeliveryShellBridgeTitle: 'Bridge shell di Happier',
  mcpServersDeliveryShellBridgeSubtitle: 'Questo backend chiama gli strumenti di Happier tramite il bridge `happier tools`.',
  mcpServersDeliveryUnsupportedTitle: 'Non supportato',
  mcpServersDeliveryUnsupportedSubtitle: 'Questo backend al momento non riceve strumenti di Happier.',
} as const;

const newSessionMcpTranslationExtension = {
  mcpChipLabel: 'MCP',
  mcpChipLabelWithCount: ({ count }: { count: number }) => `MCP ${count}`,
  mcpModalTitle: 'Server MCP',
  mcpModalSubtitle: ({ machineName, directory }: { machineName: string; directory: string }) =>
    `Anteprima dei server MCP disponibili su ${machineName} per ${directory}.`,
  mcpManagedToggleTitle: 'Server MCP gestiti',
  mcpManagedToggleSubtitle: 'Includi i server MCP gestiti quando sono disponibili per questa sessione.',
  mcpOpenSettingsTitle: 'Apri impostazioni MCP',
  mcpOpenSettingsSubtitle: 'Gestisci server configurati, binding e opzioni di importazione.',
  mcpUnavailableNoContextTitle: 'Scegli prima una macchina e una directory',
  mcpUnavailableNoContextSubtitle: 'L’anteprima MCP richiede sia una macchina di destinazione sia una directory di lavoro.',
  mcpSelectedSectionTitle: 'Selezionati',
  mcpAvailableSectionTitle: 'Disponibili',
  mcpUnavailableSectionTitle: 'Non disponibili',
  mcpDetectedSectionTitle: 'Rilevati nelle configurazioni del provider',
  mcpDetectedSectionTitleForAgent: ({ agentName }: { agentName: string }) => `Rilevati nella configurazione di ${agentName}`,
  mcpDetectedEmptyTitle: 'Nessun server MCP rilevato',
  mcpDetectedEmptySubtitle: 'Aggiorna per scansionare i file di configurazione del provider su questa macchina.',
  mcpDetectedUnsupportedTitle: 'I server MCP rilevati non sono disponibili',
  mcpDetectedUnsupportedSubtitle: 'Aggiorna Happier su questa macchina per abilitare la scansione della configurazione del provider.',
  mcpHappierSectionTitle: 'Server MCP di Happier',
  mcpHappierEmptyTitle: 'Nessun server MCP definito in Happier',
  mcpHappierEmptySubtitle: 'Definisci i server MCP nelle impostazioni per usarli nelle sessioni.',
  mcpReasonActiveByDefault: 'Inclusi per impostazione predefinita',
  mcpReasonForcedIncluded: 'Richiesti dalla configurazione',
  mcpReasonForcedExcluded: 'Esclusi dalla configurazione',
  mcpReasonManagedDisabled: 'I server MCP gestiti sono disabilitati',
  mcpReasonBindingDisabled: 'Disabilitati dal binding del server',
  mcpReasonAvailablePortable: 'Compatibili con questa sessione',
  mcpReasonNotPortable: 'Non compatibili con questa sessione',
} as const;

const settingsAppearanceTranslationExtension = {
  themeProfiles: {
    title: 'Themes',
    editorTitle: 'Theme profile',
    activeGroup: 'Active theme',
    activeFooter: 'Choose the theme used by the interface. Manage custom themes from the themes screen.',
    builtInGroup: 'Built-in themes',
    builtInFooter: 'Built-in themes are read-only. Duplicate one to customize it locally.',
    customGroup: 'Custom themes',
    customFooter: 'Tap a theme to activate it, or use row actions to edit, duplicate, or delete it.',
    defaultTheme: 'Default theme',
    defaultThemeSubtitle: 'Use Happier theme colors without a custom profile',
    active: 'Active',
    customProfileSubtitle: 'Custom local theme profile',
    tapToActivate: 'Tap to activate',
    actionsGroup: 'Theme actions',
    createProfile: 'Create theme',
    createProfileSubtitle: 'Start from any built-in or custom theme',
    importProfile: 'Import theme',
    importProfileSubtitle: 'Paste JSON or choose a Happier theme profile file',
    exportProfile: 'Export theme',
    exportProfileSubtitle: 'Export this theme as JSON',
    presetsGroup: 'Built-in presets',
    presetsFooter: 'Built-in profiles are read-only. Clone one to customize it.',
    presets: {
      premiumDark: 'Crisp Dark',
      pitchDark: 'Pitch Dark',
      sunsetDark: 'Sunset Dark',
      nightDark: 'Night Dark',
      classicDark: 'Classic Dark',
      graphiteDark: 'Graphite Dark',
      tokyoNight: 'Tokyo Night',
      premiumLight: 'Crisp Light',
      paperLight: 'Paper Light',
      catppuccinMocha: 'Catppuccin Mocha',
      catppuccinMacchiato: 'Catppuccin Macchiato',
      catppuccinFrappe: 'Catppuccin Frappé',
      oneDarkPro: 'One Dark Pro',
      monokaiPro: 'Monokai Pro',
      githubDark: 'GitHub Dark',
      darkModern: 'Dark Modern',
      catppuccinLatte: 'Catppuccin Latte',
      githubLight: 'GitHub Light',
    },
    readOnlyPreset: 'Read-only preset',
    clonePreset: 'Clone preset',
    cloneProfile: 'Clone profile',
    duplicateTheme: 'Duplicate theme',
    editProfile: 'Edit profile',
    newProfileName: ({ count }: { count: number }) => `Custom theme ${count}`,
    cloneName: ({ name }: { name: string }) => `${name} copy`,
    detailsGroup: 'Details',
    presetGroup: 'Preset',
    presetSource: 'Preset',
    presetSourceSubtitle: 'Choose a theme to use as the starting point',
    assetAppearance: 'Asset appearance',
    assetAppearanceSubtitle: 'Choose whether this theme uses light or dark app assets.',
    replacePresetTitle: 'Replace current colors?',
    replacePresetSubtitle: 'Changing preset will replace the current draft colors. Unsaved color edits will be discarded.',
    profileName: 'Profile name',
    editorModeGroup: 'Theme mode',
    editorModeFooter: 'This theme edits the color mode selected by its preset.',
    editorMode: 'Variant',
    lightMode: 'Light',
    darkMode: 'Dark',
    previewTitle: 'Theme preview',
    previewSubtitle: 'A local sandbox preview of surfaces, text, controls, state, and syntax colors.',
    previewButton: 'Primary action',
    previewStatus: 'Ready',
    previewCode: 'const theme = "happier";',
    colorInputPlaceholder: '#RRGGBB, rgba(...), transparent',
    tokenSubtitle: 'Public color token override',
    recentColors: 'Recent colors',
    colorPickerFallback: 'Enter a color value or reuse a recent color.',
    invalidColor: 'Use hex, rgb(...), rgba(...), or transparent.',
    invalidProfileName: 'Invalid profile name.',
    profileLimitReached: 'Theme limit reached.',
    contrastWarning: 'Low contrast for this token pair. You can still save or reset.',
    resetToken: 'Reset token',
    resetGroup: 'Reset and deactivate',
    resetMode: 'Reset theme colors',
    deactivateProfile: 'Use default theme',
    deactivateProfileSubtitle: 'Deactivate the custom profile and keep it saved',
    deleteProfile: 'Delete profile',
    deleteProfileSubtitle: 'Remove this local custom theme profile',
    saveAndActivate: 'Save & Activate',
    missingProfile: 'Theme profile not found',
    importFooter: ({ formats }: { formats: string }) => `Supported formats: ${formats}. Unknown tokens are reported as warnings.`,
    importJson: 'Theme JSON',
    importJsonPlaceholder: "Paste your theme's JSON here",
    importFile: 'Choose file',
    importWarnings: ({ count }: { count: number }) => `${count} warning(s) were found while importing.`,
    importErrors: {
      invalidJson: 'The pasted text is not valid JSON.',
      unsupportedSchema: 'This theme profile version is not supported.',
      invalidProfile: 'This theme profile could not be imported.',
      tooLarge: 'This theme profile JSON is too large.',
    },
    exportFooter: 'Exported JSON includes all public color token values for this theme.',
    exportJson: 'Export JSON',
    copyExportJson: 'Copy JSON',
    downloadExportJson: 'Download JSON',
    noProfiles: 'No custom themes yet',
    groups: {
      background: 'Background',
      surface: 'Surfaces',
      border: 'Borders',
      effect: 'Effects',
      chrome: 'Chrome',
      text: 'Text',
      state: 'State',
      control: 'Controls',
      composer: 'Composer',
      message: 'Messages',
      syntax: 'Syntax',
      versionControl: 'Version control',
      diff: 'Diffs',
      permission: 'Permissions',
      overlay: 'Overlays',
    },
  },
  sessionListDensity: {
    title: 'Densità elenco sessioni',
    subtitle: 'Scegli come visualizzare le sessioni nella barra laterale',
    detailed: 'Dettagliata',
    detailedDescription: 'Righe a dimensione completa con avatar e stato',
    cozy: 'Intermedia',
    cozyDescription: 'Righe più piccole con avatar',
    narrow: 'Stretta',
    narrowDescription: 'Righe strette con micro-avatar',
  },
} as const;

const acpCatalogTranslationExtension = {
  settings: {
    acpCatalog: 'Backend ACP',
    acpCatalogSubtitle: 'Gestisci i backend ACP integrati e personalizzati',
    acpCatalogBuiltIn: 'ACP integrato',
    acpCatalogBuiltInFooter:
      'Gli agenti ACP generici integrati sono definiti nel catalogo condiviso ed eseguiti tramite l’ambiente di esecuzione ACP condiviso.',
    acpCatalogBackends: 'Backend personalizzati',
    acpCatalogBackendsFooter:
      'Ogni backend personalizzato è una definizione CLI selezionabile compatibile con ACP, con il proprio avvio, i propri valori predefiniti e le impostazioni di autenticazione.',
    acpCatalogBackendsEmptyTitle: 'Nessun backend ACP personalizzato',
    acpCatalogBackendsEmptySubtitle: 'Aggiungi un backend per creare una scelta di backend ACP personalizzato selezionabile.',
    acpCatalogAddBackend: 'Aggiungi backend ACP',
    acpCatalogAddBackendSubtitle: 'Crea una scelta di backend ACP personalizzato',
    acpCatalogBackendEditorTitle: 'Backend ACP',
    acpCatalogBasics: 'Base',
    acpCatalogLauncher: 'Avvio',
    acpCatalogEnv: 'Ambiente',
    acpCatalogAddEnv: "Aggiungi variabile d'ambiente",
    acpCatalogAddEnvSubtitle: 'Memorizza valori letterali o associa Segreti salvati',
    acpCatalogEnvEmptyTitle: "Nessuna variabile d'ambiente",
    acpCatalogEnvEmptySubtitle: 'Aggiungi variabili di avvio per questo backend.',
    acpCatalogAuth: 'Autenticazione',
    acpCatalogAuthSupport: 'Supporto autenticazione',
    acpCatalogAuthParser: 'Parser dello stato',
    acpCatalogCapabilities: 'Funzionalità',
    acpCatalogTransportProfile: 'Profilo di trasporto',
    acpCatalogSupportsLoadSession: 'Supporta la ripresa delle sessioni',
    acpCatalogSupportsInFlightSteer: 'Supporta i messaggi durante un turno',
    acpCatalogSupportsModes: 'Supporta modalità',
    acpCatalogSupportsModels: 'Supporta modelli',
    acpCatalogSupportsConfigOptions: 'Supporta opzioni di configurazione',
    acpCatalogPromptImageSupport: 'Supporto immagini nei prompt',
    acpCatalogFieldId: 'ID',
    acpCatalogFieldName: 'Nome',
    acpCatalogFieldTitle: 'Titolo',
    acpCatalogFieldDescription: 'Descrizione',
    acpCatalogFieldCommand: 'Comando',
    acpCatalogFieldArgs: 'Argomenti (uno per riga)',
    acpCatalogMachineLoginKey: 'Chiave di accesso macchina',
    acpCatalogDocsUrl: 'URL della documentazione',
    acpCatalogLoginCommand: 'Comando di accesso',
    acpCatalogLoginArgs: 'Argomenti di accesso (uno per riga)',
    acpCatalogStatusCommand: 'Token del comando di stato (uno per riga)',
    acpCatalogDefaultMode: 'Modalità predefinita',
    acpCatalogDefaultModel: 'Modello predefinito',
    acpCatalogDeleteBackendTitle: 'Eliminare il backend ACP?',
    acpCatalogDeleteBackendConfirm: ({ name }: { name: string }) => `Eliminare "${name}"?`,
    acpCatalogValidationFailed: 'Le impostazioni del catalogo ACP non sono valide.',
  },
  newSession: {},
} as const;

const memoryEmbeddingsTranslationExtension = {
  status: {
    embeddingsTitle: 'Runtime degli embeddings',
    embeddingsProviderTitle: 'Provider degli embeddings',
    embeddingsModelTitle: 'Modello degli embeddings',
    embeddingsDisabled: 'Gli embeddings sono disattivati',
    embeddingsReady: 'Gli embeddings sono pronti',
    embeddingsDownloading: 'Il modello di embedding viene scaricato',
    embeddingsFallback: 'Embeddings non disponibili, uso del fallback solo testo',
    embeddingsUnavailable: 'Embeddings non disponibili',
    embeddingsError: 'Impossibile inizializzare gli embeddings',
    embeddingsProviderLocal: 'Modello locale',
    embeddingsProviderOpenAiCompatible: 'Endpoint compatibile con OpenAI',
  },
  embeddings: {
    groupTitle: 'Vettori',
    groupFooter:
      'Opzionale: migliora il ranking della ricerca profonda con un modello locale o con il tuo endpoint compatibile con OpenAI.',
    mode: {
      title: 'Modalità embeddings',
      options: {
        disabledTitle: 'Disattivato',
        disabledSubtitle: 'Usa il ranking solo testuale per la ricerca profonda',
        balancedTitle: 'Bilanciato',
        balancedSubtitle: 'Preset locale rapido e validato',
        longContextTitle: 'Contesto lungo',
        longContextSubtitle: 'Meglio per blocchi di conversazione più grandi',
        qualityTitle: 'Qualità',
        qualitySubtitle: 'Preset locale più costoso per la valutazione',
        customTitle: 'Personalizzato',
        customSubtitle: 'Scegli il tuo provider e modello',
      },
    },
    provider: {
      title: 'Provider',
      options: {
        localTitle: 'Modello locale',
        localSubtitle: 'Gestito da Happier e scaricato al primo utilizzo',
        openAiCompatibleTitle: 'Endpoint compatibile con OpenAI',
        openAiCompatibleSubtitle: 'Usa il tuo server embeddings e la tua API key',
      },
    },
    notSet: 'Non impostato',
    secretSet: 'Impostato',
    secretNotSet: 'Non impostato',
    queryPrefixTitle: 'Prefisso query',
    queryPrefixPromptBody: 'Prefisso opzionale aggiunto alle query di ricerca dell’utente prima di generare embeddings.',
    documentPrefixTitle: 'Prefisso documento',
    documentPrefixPromptBody: 'Prefisso opzionale aggiunto ai chunk di memoria indicizzati prima di generare embeddings.',
    openAi: {
      baseUrlTitle: 'URL base',
      baseUrlPromptBody: 'Inserisci l’URL base del tuo endpoint embeddings compatibile con OpenAI.',
      modelTitle: 'Modello remoto',
      modelPromptBody: 'Inserisci l’id del modello embeddings da richiedere all’endpoint remoto.',
      apiKeyTitle: 'Chiave API',
      apiKeyPromptBody: 'Inserisci la API key usata per l’endpoint remoto di embeddings.',
      dimensionsTitle: 'Dimensioni',
      dimensionsPromptBody: 'Sovrascrittura opzionale della dimensione di output per gli endpoint che la supportano.',
    },
    advanced: {
      ftsWeightTitle: 'Peso del ranking testuale',
      ftsWeightPromptBody: 'Peso relativo del ranking full-text di SQLite quando si combinano i risultati.',
      embeddingWeightTitle: 'Peso del ranking embeddings',
      embeddingWeightPromptBody: 'Peso relativo della similarità embeddings quando si combinano i risultati.',
    },
  },
} as const;

const promptLibraryUxRefinementTranslationExtension = {
  it: {
    promptsSubtitle: 'Documenti prompt riutilizzabili',
    skillsSubtitle: 'Pacchetti abilità riutilizzabili',
    addPrompt: 'Aggiungi nuovo prompt',
    addPromptSubtitle: 'Crea un nuovo documento prompt',
    addSkill: 'Aggiungi nuova abilità',
    addSkillSubtitle: 'Crea un nuovo pacchetto abilità',
    newTemplateSubtitle: 'Crea un modello slash riutilizzabile',
    noPrompts: 'Nessun prompt ancora',
    noPromptsSubtitle: 'Crea un prompt per iniziare con modelli e aggiunte al prompt di sistema.',
    noSkills: 'Nessuna abilità ancora',
    noSkillsSubtitle: 'Crea un pacchetto abilità per riutilizzare istruzioni SKILL.md.',
    imported: 'Importato',
    builtIn: 'Integrato',
    general: 'Generale',
    promptNameLabel: 'Nome del prompt',
    promptContent: 'Contenuto del prompt',
    skillNameLabel: 'Nome dell’abilità',
    skillContent: 'Contenuto di SKILL.md',
    supportingFiles: 'File di supporto',
    supportingFilesEmptyTitle: 'Nessun file di supporto ancora',
    supportingFilesEmptySubtitle: 'Aggiungi file riutilizzabili da esportare insieme a questa abilità.',
    supportingFilesSaveFirstTitle: 'Salva prima questa abilità',
    supportingFilesSaveFirstSubtitle: 'Crea l’abilità prima di aggiungere file di supporto.',
    addSupportingFile: 'Aggiungi file di supporto',
    addSupportingFileSubtitle: 'Crea un altro file in questo pacchetto abilità',
    editSupportingFile: 'Modifica file di supporto',
    newSupportingFile: 'Nuovo file di supporto',
    supportingFilePathLabel: 'Percorso del file',
    supportingFilePathPlaceholder: 'templates/review.md',
    supportingFileContent: 'Contenuto del file',
    supportingFileTextSubtitle: 'File di testo',
    supportingFileBinarySubtitle: 'File binario · solo esportazione',
    deleteSupportingFileTitle: 'Eliminare file di supporto?',
    deleteSupportingFileConfirm: 'Questo rimuove il file dal pacchetto abilità.',
    linkedAssetsCount: ({ count }: { count: number }) => `${count} esportazione${count === 1 ? '' : 'i'}`,
    manageExternalAssets: 'Gestisci risorse esterne',
    deleteLibraryItemTitle: 'Eliminare elemento della libreria?',
    deleteLibraryItemBody:
      'Rimuove l’elemento dalla libreria e scollega modelli o aggiunte al prompt di sistema che lo usano.',
    folders: 'Cartelle',
    foldersSubtitle: 'Organizza prompt e abilità in cartelle con nome',
    addFolder: 'Aggiungi cartella',
    addFolderSubtitle: 'Crea una cartella riutilizzabile per gli elementi della libreria',
    foldersEmptyTitle: 'Nessuna cartella ancora',
    foldersEmptySubtitle: 'Crea una cartella per organizzare prompt e abilità.',
    renameFolder: 'Rinomina cartella',
    deleteFolderTitle: 'Eliminare cartella?',
    deleteFolderBody: 'Questo rimuove l’assegnazione della cartella dai prompt e dalle abilità che la usano.',
    folderUsageCount: ({ count }: { count: number }) => `${count} elemento${count === 1 ? '' : 'i'}`,
    folderLabel: 'Cartella',
    folderPlaceholder: 'Nome cartella',
    tagsLabel: 'Tag',
    tagsPlaceholder: 'tag-uno, tag-due',
    addToStackSubtitle: 'Scegli un prompt o un’abilità da aggiungere qui',
    externalAssetsImportAction: 'Importa',
    externalAssetsLinkedTo: ({ title }: { title: string }) => `Collegato a ${title}`,
    externalAssetsExportTarget: 'Destinazione',
    externalAssetsInstallMethod: 'Metodo di installazione',
    externalAssetsInstallMethodCopy: 'Copia file',
    externalAssetsInstallMethodCopySubtitle: 'Scrive una copia autonoma nella destinazione selezionata',
    externalAssetsInstallMethodSymlink: 'Link simbolico (consigliato)',
    externalAssetsInstallMethodSymlinkSubtitle: 'Collega la destinazione a una copia gestita da Happier per aggiornamenti più semplici',
    registriesAddGitSourceSubtitle: 'Aggiungi un repository Git o una copia locale come sorgente registro',
    registriesSourceTitleLabel: 'Titolo sorgente',
    registriesSourceUrlLabel: 'URL repository o percorso locale',
    registriesSearchLabel: 'Cerca nel registro',
    registriesSearchPlaceholder: 'Cerca abilità (ad esempio: design)',
    registriesItemSource: 'Repository sorgente',
    registriesItemPath: 'Percorso registro',
    registriesItemFiles: 'File di supporto',
    registriesItemPreview: 'Anteprima SKILL.md',
    registriesItemPreviewUnavailable: 'Nessuna anteprima SKILL.md disponibile per questo elemento del registro.',
    registriesItemImportSubtitle: 'Importa questo pacchetto abilità nella libreria Happier',
    registriesItemInstallAction: 'Installa sulla macchina',
    registriesItemInstallConfirmTitle: 'Installare l’elemento del registro?',
    registriesItemInstallConfirmBody: 'Questo importa l’abilità nella tua libreria e la installa nella destinazione macchina selezionata.',
    templateTargetPromptLabel: 'Prompt di destinazione',
    templateTargetPromptPlaceholder: 'Seleziona un prompt',
    editSelectedPrompt: 'Modifica il prompt selezionato',
    editSelectedPromptDisabled: 'Seleziona prima un prompt',
    templateNameLabel: 'Nome del modello',
    templateTokenLabel: 'Comando slash',
    templatesEmptyTitle: 'Nessun modello ancora',
    templatesEmptySubtitle: 'Crea un modello slash per inserire rapidamente prompt.',
    librarySearchPlaceholder: 'Cerca nella libreria',
  },
} as const;

const sessionHandoffTranslationExtensions = {
  it: {
    transferSessionData: {
      title: "Trasferisci i dati della sessione",
      subtitle: "Copia la cronologia della conversazione di questa sessione sull’altro computer. Disattiva se è già presente.",
      checking: "Verifica del supporto su entrambi i computer…",
      agentRequiresTransfer: "Questo Agente richiede il trasferimento dei dati della sessione tra computer.",
      updateRequired: "Aggiorna Happier su entrambi i computer per disattivare questa opzione.",
      sessionMissing: "La cronologia di questa sessione non è sul computer di destinazione. Attiva «Trasferisci i dati della sessione» e riprova.",
      workspaceRequiresTransfer: "Attiva «Trasferisci i dati della sessione» per copiare o sincronizzare i file dell’area di lavoro.",
    },
    activeWarning: {
      title: 'Questa sessione è ancora in esecuzione qui',
      message: 'Il trasferimento fermerà questa sessione su questa macchina prima di trasferirla alla macchina selezionata.',
      confirm: 'Trasferisci e ferma qui',
    },
    progress: {
      title: 'Trasferimento della sessione',
      message: 'Preparazione della macchina di destinazione e spostamento dello stato della sessione.',
      planned: 'Pianificato',
      transferred: 'Trasferito',
      remaining: 'Rimanente',
      timeline: {
        scanSource: 'Scansione sorgente',
        plan: 'Pianificazione modifiche',
        transferBlobs: 'Trasferimento file',
        stageTarget: 'Preparazione destinazione',
        apply: 'Applicazione modifiche',
        importSession: 'Importazione sessione',
        finalize: 'Finalizzazione',
      },
    },
    failure: {
      title: 'Trasferimento della sessione non riuscito',
      message: 'Non e stato possibile completare il trasferimento. Puoi riprovare.',
    },
    recovery: {
      title: 'La sessione è stata fermata qui prima di completare il trasferimento',
      messageAfterSourceStop:
        'Happier ha già fermato questa sessione su questa macchina, ma non è riuscito a completarne l’avvio sulla macchina di destinazione. Riavviala qui oppure lasciala ferma mentre ripristini la macchina di destinazione.',
      restartOnSource: 'Riavvia sull origine',
      keepStopped: 'Lasciala arrestata',
    },
  },
} as const;

const settingsSessionHandoffTranslationExtensions = {
  it: {
    title: 'Trasferimento della sessione',
    groupTitle: 'Trasferimento della sessione',
    groupFooter: 'Scegli le opzioni predefinite per spostare una sessione tra macchine.',
    entrySubtitle: 'Apri i valori predefiniti del trasferimento',
    workspaceTransfer: {
      groupTitle: 'Trasferimento dell area di lavoro',
      groupFooter: 'Decidi se il trasferimento deve copiare l area di lavoro e come gestire i conflitti per impostazione predefinita.',
      title: 'Trasferisci area di lavoro',
      enabledSubtitle: 'Copia l area di lavoro sulla macchina di destinazione per impostazione predefinita.',
      disabledSubtitle: 'Lascia invariata l area di lavoro di destinazione per impostazione predefinita.',
      strategy: {
        title: 'Strategia di trasferimento dell area di lavoro',
        subtitle: 'Scegli tra uno snapshot completo o la sincronizzazione delle sole modifiche.',
        transferSnapshotTitle: 'Trasferisci snapshot',
        transferSnapshotSubtitle: 'Esporta e trasferisci uno snapshot completo dell area di lavoro.',
        syncChangesTitle: 'Sincronizza modifiche',
        syncChangesSubtitle: 'Confronta origine e destinazione e applica solo le modifiche unidirezionali necessarie.',
      },
    },
    conflictPolicy: {
      title: 'Criterio dei conflitti dell area di lavoro',
      subtitle: 'Scegli cosa succede quando il percorso di destinazione esiste gia.',
      createSiblingCopyTitle: 'Crea copia adiacente',
      createSiblingCopySubtitle: 'Mantieni il percorso di destinazione esistente e crea una copia adiacente per il trasferimento.',
      replaceExistingTitle: 'Sostituisci percorso esistente',
      replaceExistingSubtitle: 'Sostituisci il percorso di destinazione esistente dopo la conferma.',
    },
    includeIgnoredMode: {
      title: 'File ignorati',
      subtitle: 'Scegli come trattare i file ignorati da git durante il trasferimento dell area di lavoro.',
      excludeTitle: 'Escludi file ignorati',
      excludeSubtitle: 'Salta i file ignorati per impostazione predefinita.',
      includeSelectedTitle: 'Includi file ignorati selezionati',
      includeSelectedSubtitle: 'Copia solo i percorsi ignorati che corrispondono ai glob configurati.',
      globsTitle: 'Glob di inclusione ignorati',
      globsPlaceholder: 'dist/**, .env.local',
    },
    directTargetMode: {
      title: 'Modalita di destinazione per sessione diretta',
      subtitle: 'Scegli cosa deve succedere quando trasferisci una sessione diretta.',
      groupTitle: 'Trasferimento della sessione diretta',
      groupFooter: 'Si applica solo quando la sessione di origine e attualmente diretta.',
      keepDirectTitle: 'Mantieni diretta',
      keepDirectSubtitle: 'Riprendi la destinazione come sessione diretta quando il provider lo supporta.',
      convertToPersistedTitle: 'Converti in Happier',
      convertToPersistedSubtitle: 'Importa la trascrizione e continua come sessione Happier.',
    },
  },
} as const;

/**
 * Italian plural helper function
 * Italian has 2 plural forms: singular, plural
 * @param options - Object containing count, singular, and plural forms
 * @returns The appropriate form based on Italian plural rules
 */
function plural({
  count,
  singular,
  plural,
}: {
  count: number;
  singular: string;
  plural: string;
}): string {
  return count === 1 ? singular : plural;
}

/**
 * Italian translations for the Happier app
 * Must match the exact structure of the English translations
 */
export const it: TranslationStructure = {
    keepOrLetGo: {
        cardLeaves: ({ date, tab }: { date: string; tab: string }) => `Lascia Happier Cloud il ${date} e resta nella tua lista, in ${tab}.`,
        localLeaving: ({ count }: { count: number }) => `${count} sessioni conservate scadranno presto`,
        localKeepFor: ({ days }: { days: number }) => `Conserva per altri ${days} giorni`,
        localLetGoHint: 'L’agente può rimuovere questo registro alla data prevista.',
        localDecisionsSaved: 'Le tue scelte sono state salvate.',
        localSessionLabel: ({ id }: { id: string }) => `Sessione ${id}`,
        localKeepSession: 'Conserva questa sessione locale',
        footLeavingTitle: ({ count }: { count: number }) => (count === 1 ? '1 sessione in uscita' : `${count} sessioni in uscita`),
        footLeavingDetail: ({ date }: { date: string }) => `dal cloud, a partire dal ${date}`,
        review: 'Rivedi',
        dismiss: 'Nascondi',
        learnMore: 'Scopri di più',
        policyFoot: ({ date, days, serverName }: { date: string; days: number; serverName: string }) => `Dal ${date}, ${serverName} conserva le sessioni per ${days} giorni dopo l'ultima attività. Le più vecchie lasciano il cloud e restano nella tua lista.`,
        rowLeaves: ({ date }: { date: string }) => `Esce il ${date}`,
        open: 'Apri',
        openA11y: ({ title }: { title: string }) => `Apri ${title}`,
        openPreviewNote: 'Apre la sessione reale',
        viewCards: 'Schede',
        viewList: 'Elenco',
        kept: 'Mantenuta',
        letRestGo: ({ count }: { count: number }) => `Lascia andare le altre ${count}`,
        rowLeavingNow: 'In uscita ora',
        sheetTitle: "In uscita da Happier Cloud",
        sheetSubtitle: "Queste sessioni lasceranno presto Happier Cloud. Le tue copie locali restano sulla tua macchina: fissa quelle che vuoi mantenere sincronizzate tra i dispositivi.",
        leavesStaysOnMachine: ({ date, machine }: { date: string; machine: string }) => `Lascia il Cloud il ${date} · resta su ${machine}`,
        leavesStaysOnYourMachine: ({ date }: { date: string }) => `Lascia il Cloud il ${date} · resta sulla tua macchina`,
        leavesNoLocalCopy: ({ date }: { date: string }) => `Lascia il Cloud il ${date} · nessuna copia locale: fissala per tenerla`,
        leavesStaysInList: ({ date }: { date: string }) => `Lascia il Cloud il ${date} · resta nella tua lista`,
        cardLastActive: ({ date }: { date: string }) => `ultima attività ${date}`,
        keep: 'Mantieni',
        letGo: 'Lascia andare',
        keepInCloud: "Tieni nel Cloud",
        keptInCloud: "Nel Cloud",
        localOnly: "Solo locale",
        restLocalOnly: ({ count }: { count: number }) => `Lascia le altre ${count} solo in locale`,
        keepHint: 'Fissa questa sessione così resta su Happier Cloud.',
        letGoHint: "Per ora non cambia nulla. Lascerà Happier Cloud alla sua data e resterà nella tua lista.",
        swipeHint: 'Scorri a destra per mantenere, a sinistra per lasciare andare.',
        getPlus: 'Passa a Plus',
        loadFailed: 'Impossibile caricare le sessioni in uscita.',
        allSetTitle: 'Fatto.',
        allSetSummary: ({ kept, letGo, date, sameDay }: { kept: number; letGo: number; date: string; sameDay: boolean }) => {
            const keptPart = `${kept} nel Cloud`;
            if (letGo === 0) return keptPart;
            const letGoPart = `${letGo} solo in locale, ${letGo === 1 ? 'lascia' : 'lasciano'} Happier Cloud ${sameDay ? `il ${date}` : `entro il ${date}`}.`;
            return kept === 0 ? letGoPart : `${keptPart} · ${letGoPart}`;
        },
    },
    supporterAsk: {
        notNow: "Non ora",
        starTitle: "Ti piace Happier?",
        starBody: "Una stella su GitHub aiuta altri sviluppatori a trovarlo.",
        supportTitle: "Sostieni lo sviluppo di Happier",
        supportBody: "Happier è open source e viene sviluppato in modo indipendente. Se ti è utile, diventare Supporter aiuta a portarlo avanti.",
        supportAction: "Sostieni Happier",
        star: "Aggiungi una stella",
        starring: "Aggiunta della stella…",
        thankYou: "Grazie",
        openGithub: "Apri GitHub",
        starringAs: ({ login }: { login: string }) => `come @${login} · GitHub CLI`,
        starWithCount: ({ count }: { count: string }) => `Aggiungi una stella · ${count}`,
    },
    planSurface: {
        claimGitHubSponsor: "Hai sponsorizzato o contribuito su GitHub?",
        restorePurchases: "Ripristina acquisti",
        titlePlans: 'Piani e Sostenitore',
        titleSupport: 'Sostieni Happier',
        rowSubtitlePlans: 'Il tuo piano, la tua cronologia e il pacchetto Sostenitore',
        rowSubtitleSupport: 'Sostieni Happier e ricevi il pacchetto Sostenitore',
        free: 'Gratuito',
        selfHosted: 'Self-hosted',
        chipPlanNumber: ({ plan, number }: { plan: string; number: string }) => `${plan} · N. ${number}`,
        chipSupporterNumber: ({ number }: { number: string }) => `Sostenitore · N. ${number}`,
        noLimit: 'Nessun limite',
        days: ({ count }: { count: number }) => (count === 1 ? '1 giorno' : `${count} giorni`),
        daysShort: ({ count }: { count: number }) => `${count} g`,
        years: ({ count }: { count: number }) => (count === 1 ? '1 anno' : `${count} anni`),
        historyTitle: 'La tua cronologia su Happier Cloud',
        selfHistoryTitle: 'La tua cronologia su questo server',
        statSessions: 'sessioni su Happier Cloud',
        statPinsOf: ({ limit }: { limit: string }) => `di ${limit} fissati`,
        statPins: 'fissati',
        statFilesOf: ({ limit }: { limit: string }) => `di ${limit}, file`,
        keptFor: ({ period }: { period: string }) => `Conservate per ${period} dopo l’ultimo utilizzo`,
        leavingOn: ({ count, date }: { count: number; date: string }) =>
            `${count} ${count === 1 ? 'lascia' : 'lasciano'} il cloud il ${date}`,
        reviewLeaving: ({ count }: { count: number }) => `Rivedi le ${count} in uscita`,
        ribbonAxisStart: ({ days }: { days: number }) => `${days} giorni fa`,
        ribbonAxisToday: 'Oggi',
        ribbonEdge: ({ days }: { days: number }) => `${days} giorni · lascia il cloud`,
        ribbonKeySession: 'una sessione',
        ribbonKeyPinned: 'fissata, resta',
        ribbonKeyLeaving: 'esce questo mese',
        ribbonEmpty: 'Le tue sessioni appariranno qui',
        ribbonA11y: ({ sessions, pinned, leaving }: { sessions: number; pinned: number; leaving: number }) =>
            `${sessions} sessioni negli ultimi 90 giorni, ${pinned} fissate, ${leaving} in uscita a breve`,
        ribbonUnavailable: 'Il grafico della cronologia non è disponibile al momento.',
        exportEverything: 'Esporta tutto',
        keepMoreTitle: 'Conserva di più',
        keepMoreLeadFree: ({ plans }: { plans: string }) =>
            `Hai già tutte le funzionalità. ${plans} conservano più cronologia sui nostri server e includono il pacchetto Sostenitore.`,
        keepMoreLeadSupporter: ({ plans }: { plans: string }) =>
            `Hai già tutte le funzionalità. ${plans} conservano più cronologia sui nostri server.`,
        keepMoreLeadMember: ({ plan }: { plan: string }) => `${plan} conserva più sessioni, più elementi fissati e più spazio per i file.`,
        ladderSessions: 'Sessioni',
        ladderSessionsHint: 'dopo l’ultima attività',
        ladderSubagents: 'Trascrizioni dei subagenti',
        ladderPins: 'Fissati',
        ladderFiles: 'File e artefatti',
        ladderPack: 'Pacchetto Sostenitore',
        included: 'Incluso',
        notIncluded: 'Non incluso',
        yourPlan: 'Il tuo piano',
        you: 'Tu',
        perMonth: 'al mese',
        getPlan: ({ plan }: { plan: string }) => `Scegli ${plan}`,
        switchToPlan: ({ plan }: { plan: string }) => `Passa a ${plan}`,
        planPricePerMonth: ({ price }: { price: string }) => `${price} al mese`,
        billedMonthly: ({ days }: { days: number }) =>
            `Fatturato ogni mese, si rinnova fino all’annullamento. Se annulli, la tua cronologia resta ai limiti del tuo piano per ${days} giorni, poi si applicano i limiti di Gratuito.`,
        termsOfUse: 'Termini di utilizzo',
        termsOfUseEula: 'Termini di utilizzo (EULA)',
        storePurchaseUnavailable: 'In questa app non è ancora possibile acquistare piani.',
        memberTitle: 'Il tuo piano',
        thankYouName: ({ name }: { name: string }) => `Grazie, ${name}.`,
        thankYou: 'Grazie.',
        memberBody: ({ plan, period }: { plan: string; period: string }) =>
            `${plan} conserva ${period} della tua cronologia sui nostri server e aiuta a mantenere Happier Cloud gratuito per tutti gli altri.`,
        renews: 'Si rinnova',
        ends: 'Termina',
        renewsValue: ({ date, price }: { date: string; price: string }) => `${date} · ${price} al mese`,
        billedBy: 'Fatturato da',
        billedByWeb: 'Acquisto web',
        billedByAppStore: 'App Store',
        billedByPlay: 'Google Play',
        billedByHappier: 'Happier',
        ifYouCancel: 'Se annulli',
        nothingLeavesFor: ({ days }: { days: number }) => `Niente esce per ${days} giorni`,
        endsGrace: ({ date, days }: { date: string; days: number }) => `Termina il ${date}. Niente esce per i ${days} giorni successivi.`,
        overdue: 'Non siamo riusciti a confermare il tuo ultimo pagamento. Aggiorna la carta o controlla di nuovo.',
        manage: 'Gestisci',
        checkAgain: 'Controlla di nuovo',
        cancel: 'Annulla',
        pendingLine: 'Completa nel browser. Questa pagina si aggiorna quando hai finito.',
        packTitle: 'Il tuo pacchetto Sostenitore',
        perkNumber: 'Un numero di sostenitore permanente',
        perkNumberBody: 'Tuo per sempre, mai assegnato a nessun altro.',
        perkNumberShort: 'Un numero di sostenitore',
        perkPass: 'Pass e badge Sostenitore',
        perkPassBody: 'Nell’app, sul tuo profilo e attorno al tuo avatar.',
        perkPassShort: 'Pass e badge',
        perkListed: 'Elencato su happier.dev/supporters',
        perkListedBody: ({ number }: { number: string }) => `Con la tua pagina su /s/${number}, se lo desideri.`,
        perkListedShort: 'Pagina pubblica da supporter',
        perkCredits: 'Il tuo nome nei riconoscimenti',
        perkCreditsBody: 'Info › Riconoscimenti e il muro del README, se lo desideri.',
        perkCreditsShort: 'Nome nei riconoscimenti',
        supportTitle: 'Sostieni Happier',
        packHeadline: 'Pacchetto Sostenitore',
        packBody: 'Un pacchetto digitale che resta tuo, da qualsiasi server, ogni mese o una volta sola. Ogni importo riceve lo stesso pacchetto:',
        cloudPlanIncludesPack: ({ plan, price }: { plan: string; price: string }) =>
            `Su Happier Cloud, ${plan} include questo pacchetto e conserva più cronologia, a ${price}.`,
        supportCta: 'Sostieni Happier',
        fromAmount: ({ amount }: { amount: string }) => `Da ${amount}, ogni mese o una volta sola`,
        yourHistoryTitle: 'La tua cronologia',
        exportFormats: 'Markdown + JSON',
        localHistory: 'Cronologia locale',
        localHistoryHint: 'Log degli agenti sui tuoi computer',
        discordLinkTitle: 'Collega Discord',
        discordLinkFailed: 'Impossibile aprire Discord. Riprova tra poco.',
        supportAgain: "Sostieni di nuovo",
        planHeading: ({ plan }: { plan: string }) => `Happier ${plan}`,
        planRenewsLine: ({ date, price }: { date: string; price: string }) => `Si rinnova il ${date} · ${price} al mese`,
        planEndsLine: ({ date }: { date: string }) => `Termina il ${date}`,
        creditsOptInTitle: "Comparire nei crediti e sul muro dei supporter",
        creditsOptInSubtitle: "Visibile pubblicamente su happier.dev/supporters e nei crediti dell’app, con il nome che scegli.",
        creditsOptInNameLabel: "Nome visualizzato",
        creditsOptInNamePlaceholder: "Come vuoi essere citato",
        creditsOptInNameInvalid: "Usa un nome da 1 a 48 caratteri.",
        creditsOptInSaved: "Salvato.",
        creditsOptInSaveFailed: "Impossibile salvare. Riprova tra poco.",
        creditsOptInLoadFailed: "Impossibile caricare questa impostazione. Riprova più tardi.",
        ringTitle: 'Anello Sostenitore',
        ringSubtitle: 'Un anello discreto attorno al tuo avatar per le persone con cui lavori',
        ringFailed: 'Impossibile cambiare l’anello. Riprova.',
        readFailedTitle: 'Impossibile caricare il tuo piano',
        readFailedBody: 'Nella tua cronologia non è cambiato nulla. Riprova tra un attimo.',
        retry: 'Riprova',
        refreshFailedLine: ({ time }: { time: string }) => `Aggiornamento non riuscito · dati delle ${time}`,
        checkoutUnavailable: 'L’acquisto non è ancora disponibile. Torna presto.',
        checkoutOpenFailed: 'Impossibile aprire la pagina di acquisto.',
        manageOpenFailed: 'Impossibile aprire la pagina di fatturazione.',
        checkFailed: 'Impossibile controllare ora. Riprova tra un attimo.',
        passA11y: ({ edition, number, name, since }: { edition: string; number: string; name: string; since: string }) =>
            `Pass Happier ${edition}, numero ${number}, ${name}, dal ${since}`,
        passBlankA11y: 'Pass Happier Sostenitore, prima della tua adesione',
        passSupporterNo: 'Sostenitore N.',
        passContributorNo: 'Contributore N.',
        passName: 'Nome',
        passSince: 'Dal',
        supportingForMonths: ({ count, since }: { count: number; since: string }) => `Sostieni Happier da ${count} ${count === 1 ? 'mese' : 'mesi'} · da ${since}`,
        supporterSinceYear: ({ year }: { year: number }) => `Sostenitore dal ${year}`,
        passYou: 'Tu',
        passToday: 'Oggi',
        passSupporterEdition: 'Sostenitore',
        passContributorEdition: 'Contributore',
        passSavePng: "Salva PNG",
        passSaveSvg: "Salva SVG",
        passShare: "Condividi il pass",
        passShareTitle: "Condividi il tuo pass",
        passExportFailed: "Impossibile salvare il pass. Riprova.",
        walletAddApple: "Aggiungi a Apple Wallet",
        walletAddGoogle: "Aggiungi a Google Wallet",
        walletFailed: "Impossibile aggiungere il pass al wallet. Riprova.",
        copySupporterCode: "Copia il codice sostenitore",
        supporterCodeCopied: "Copiato",
        supporterCodeCopyFailed: "Impossibile copiare il codice sostenitore. Riprova.",
        passPreviewCaption: "Anteprima del tuo pass",
        alreadySupporterTitle: "Già sostenitore",
        pasteSupporterCodeRow: "Incolla un codice sostenitore",
        sheetTitle: 'Sostieni Happier',
        sheetSubtitle: 'Ogni importo sblocca tutto il pacchetto Supporter: il tuo numero permanente, un pass da personalizzare, un badge e il tuo nome nei crediti.',
        monthly: 'Ogni mese',
        once: 'Una volta',
        otherAmount: 'Altro',
        suggested: 'Consigliato',
        amountLabel: 'Importo in dollari',
        minimumAmount: ({ amount }: { amount: string }) => `Il minimo è ${amount}`,
        payMonthly: ({ amount }: { amount: string }) => `Sostieni con ${amount} al mese`,
        payOnce: ({ amount }: { amount: string }) => `Sostieni con ${amount}`,
        alreadySupporter: 'Sei già un sostenitore?',
        pasteCode: 'Incolla il tuo codice sostenitore',
        applyCode: 'Applica',
        codeInvalid: 'Questo codice non sembra corretto. Ha 32 lettere e numeri.',
        codeNotFound: 'Non troviamo ancora questo codice. Se hai appena completato l’acquisto, riprova tra un minuto.',
        codeConflict: 'Questo account ha già un altro codice sostenitore.',
        thanksTitle: 'Grazie.',
        thanksAgainTitle: 'Grazie, ancora.',
        thanksNumberPending: 'Il tuo numero apparirà sul tuo pass non appena lo store avrà confermato l’acquisto.',
        thanksNumberLine: ({ number }: { number: string }) => `Sostenitore N. ${number}`,
        thanksBody: ({ number }: { number: string }) => `Sei il sostenitore N. ${number}. Il pacchetto resta tuo.`,
        contributorHeadline: 'Contributore di Happier',
        contributorBody: 'Grazie per costruire Happier con noi. La tua pull request unita ti ha fatto guadagnare questo pass permanente e tutti i vantaggi Supporter:',
        contributorPerkNumber: 'Un numero di contributore',
        contributorPerkRing: 'Anello avatar argentato',
        contributorPerkIcons: 'Icone app alternative',
        contributorPerkListed: 'Pagina dei contributori',
        contributorPerkDiscord: 'Ruolo su Discord',
        contributorPerkExport: 'Export del pass e Wallet',
        contributorRingTitle: 'Anello da contributore',
        viewContributorsPage: 'Vedi la pagina dei contributori',
        thanksRingHint: 'Le persone con cui lavori vedono un anello discreto attorno al tuo avatar. Puoi disattivarlo quando vuoi.',
        done: 'Fatto',
        creditsTitle: 'Riconoscimenti',
        creditsSubtitle: 'Le persone che sostengono Happier',
        creditsEmpty: 'Sii il primo nome qui.',
        creditsLoadFailed: 'Impossibile caricare i riconoscimenti.',
        creditsSince: ({ year }: { year: string }) => `Dal ${year}`,
        storyNumberInvite: 'Prenditi uno dei primi numeri da supporter. È tuo per sempre.',
        sheetHeadline: 'Sostieni lo sviluppo open source indipendente',
        passStyleLabel: 'Scegli lo stile del tuo pass',
        passStyleGlyphNumber: 'Numero di glifi',
        passStyleGlyphSunrise: 'Alba di glifi',
        passStyleSmilePlanet: 'Pianeta sorridente',
        passStyleDawnHalftone: 'Alba a retino',
        passStyleHoloFoil: 'Olografico',
        passStyleStarChart: 'Carta stellare',
        passStyleEmbossedNumber: 'Numero in rilievo',
        storyLede: 'Happier è indipendente e open source, fatto per chi sviluppa con lui ogni giorno.',
        storyBodySelf: 'Ogni funzione è gratuita su tutti i tuoi dispositivi e sul tuo server, con licenza MIT. I supporter finanziano direttamente il lavoro, così Happier resta indipendente e continua a migliorare.',
        storyBodyCloud: 'Ogni funzione è gratuita su tutti i tuoi dispositivi e sul tuo server, con licenza MIT. I piani Cloud e i supporter finanziano direttamente il lavoro, così Happier resta indipendente e continua a migliorare.',
        storyFactOpenSource: 'Open source MIT',
        storyFactEverywhere: 'Tutto, ovunque',
        storyFactSupporters: 'Sostenuto dai supporter',
        statSessionsSelf: 'sessioni su questo server',
        passFinishLabel: 'Finitura della carta',
        passFinishDark: 'Scuro',
        passFinishLight: 'Chiaro',
    },
    transcriptExport: {
        session: "Esporta questa sessione",
        selection: "Esporta selezione",
        localUnavailable: "Trascrizione locale non disponibile su questo dispositivo",
        retry: "Riprova",
        everything: "Esporta tutto",
        prepareConversion: "Prepara la conversione nel cloud",
        directDisabled: "Le sessioni dirette sono disattivate.",
        scopeLabel: 'Cosa esportare',
        scopeSession: 'Questa sessione',
        scopeSelection: ({ count }: { count: number }) => `Selezionati · ${count}`,
        scopeEverything: 'Tutto',
        formatLabel: 'Formato',
        formatMarkdown: 'Markdown',
        formatJson: 'JSON',
        formatMarkdownHint: 'Leggibile, un titolo per messaggio.',
        formatJsonHint: 'Ogni messaggio, chiamata a strumento e orario.',
        zippedHint: 'Un file per sessione, compresso.',
        subagents: 'Trascrizioni dei subagenti',
        subagentsHint: 'Sotto la chiamata a strumento che le ha avviate',
        privacyLine: 'Decifrato e scritto su questo dispositivo. Il server invia solo messaggi cifrati, come quando scorri.',
        export: 'Esporta',
        readingSession: 'Lettura della trascrizione…',
        formattingSession: 'Formattazione della trascrizione…',
        savingSession: 'Salvataggio del file…',
        stepReadSession: 'Leggi la trascrizione',
        stepReadEverything: 'Leggi le tue sessioni',
        stepFormat: ({ format }: { format: string }) => `Formatta in ${format}`,
        stepSaveFile: 'Salva il file',
        stepSaveArchive: 'Comprimi e salva',
        progressOf: ({ done, total }: { done: number; total: number }) => `${done} di ${total} sessioni`,
        progressCount: ({ count }: { count: number }) => (count === 1 ? '1 sessione' : `${count} sessioni`),
        progressFailed: ({ count }: { count: number }) => `${count} non leggibili`,
        progressA11y: 'Avanzamento dell’esportazione',
        readyTitle: 'L’esportazione è pronta',
        readySubtitle: 'Creata su questo dispositivo. Il server non l’ha mai vista in chiaro.',
        failedSummary: ({ count }: { count: number }) => (count === 1 ? '1 sessione non è stata esportata.' : `${count} sessioni non sono state esportate.`),
        errorLine: ({ message }: { message: string }) => `L’esportazione si è fermata: ${message}`,
    },
    settingsKeyboard: {
        title: 'Keyboard shortcuts',
        entrySubtitle: 'Discover and control app shortcuts',
        generalGroupTitle: 'Keyboard controls',
        generalGroupFooter: 'Shortcut preferences are stored locally on this device.',
        enableShortcutsTitle: 'Enable unified shortcuts',
        enableShortcutsSubtitle: 'Use the new keyboard command registry for app shortcuts.',
        singleKeyTitle: 'Single-key shortcuts',
        singleKeySubtitle: 'Allow shortcuts such as ? when text input is not focused.',
        conflictsTitle: ({ count }: { count: number }) => `${count} shortcut conflict${count === 1 ? '' : 's'} detected`,
        conflictsSubtitle: ({ count }: { count: number }) => `${count} command${count === 1 ? '' : 's'} need review before all shortcuts can be active.`,
        conflictsGroupTitle: 'Diagnostics',
        commandsGroupTitle: 'Commands',
        commandsGroupFooter: 'Defaults are shown from the shortcut registry. Set a custom shortcut, disable a command, or reset it to recover the default binding.',
        noDefaultShortcut: 'No default shortcut',
        setCommandButton: 'Set',
        setCommandAccessibility: ({ command }: { command: string }) => `Set ${command} shortcut`,
        setShortcutPromptTitle: ({ command }: { command: string }) => `Set shortcut for ${command}`,
        setShortcutPromptMessage: 'Enter a shortcut such as Alt+K, Alt+ArrowDown, Mod+Enter, or ?.',
        setShortcutPromptPlaceholder: 'Alt+K',
        setShortcutInvalidTitle: 'Invalid shortcut',
        setShortcutInvalidMessage: 'Enter at least one non-modifier key, optionally with Mod, Ctrl, Shift, or Alt.',
        resetCommandAccessibility: ({ command }: { command: string }) => `Reset ${command} shortcut`,
        commands: {
            composerAbortConfirm: 'Conferma interruzione',
            composerFocus: 'Metti a fuoco il compositore',
            composerSendImmediate: 'Invio alternativo (coda / indirizza)',
            composerSendInterrupt: 'Interrompi e invia',
            composerSendAlternateAfterSend: "Invia e iniziane un’altra / apri",
            composerSendPending: 'Invia alla coda in sospeso',
            commandPaletteOpen: 'Apri palette comandi',
            modeCycle: 'Cambia modalità',
            shortcutsHelpOpen: 'Apri guida scorciatoie',
            sessionNew: 'Crea nuova sessione',
            sessionMruNext: 'Sessione recente successiva',
            sessionMruPrevious: 'Sessione recente precedente',
            sessionVisibleNext: 'Sessione visibile successiva',
            sessionVisiblePrevious: 'Sessione visibile precedente',
            sessionsRowMoveUp: 'Move selected row up',
            sessionsRowMoveDown: 'Move selected row down',
            sessionsRowMoveToFolder: 'Move selected row to folder',
            sessionsRowMoveToWorkspaceRoot: 'Move selected row to workspace root',
            sessionsSelectionToggleFocused: 'Seleziona la sessione attiva',
            sessionsSelectionExtendUp: 'Estendi la selezione delle sessioni verso l\'alto',
            sessionsSelectionExtendDown: 'Estendi la selezione delle sessioni verso il basso',
            sessionsSelectionSelectAll: 'Seleziona tutte le sessioni visibili',
            sessionsSelectionClear: 'Cancella la selezione delle sessioni',
            settingsOpen: 'Apri impostazioni',
            transcriptScrollBottom: 'Vai alla fine della trascrizione',
            transcriptScrollPageDown: 'Scorri trascrizione giù di una pagina',
            transcriptScrollPageUp: 'Scorri trascrizione su di una pagina',
            transcriptScrollTop: 'Vai all’inizio della trascrizione',
        },
    },

  tabs: {
    // Tab navigation labels
    inbox: "Posta",
    friends: "Amici",
    sessions: "Sessioni",
    settings: "Impostazioni",
  },

  transcript: {

    quote: {

      action: 'Cita',

      actionA11y: 'Cita il testo selezionato nel tuo messaggio',

    },

    selection: {

      enterA11y: 'Entra in modalità selezione',

      exitA11y: 'Esci dalla modalità selezione',

      rowA11y: ({ role, preview }: { role: string; preview: string }) => `${role}: ${preview}`,

      selectedCount: ({ count }: { count: number }) => count === 1 ? '1 messaggio selezionato' : `${count} messaggi selezionati`,

      selectAll: 'Seleziona tutto',

      deselectAll: 'Deseleziona tutto',

      cancel: 'Annulla',

      copy: 'Copia',

      copyA11y: ({ count }: { count: number }) => count === 1 ? 'Copia 1 messaggio' : `Copia ${count} messaggi`,

      send: 'Invia',

      sendA11y: ({ count }: { count: number }) => count === 1 ? 'Invia 1 messaggio a un\'altra sessione' : `Invia ${count} messaggi a un'altra sessione`,

      copySuccess: 'Copiato',

      copyFailed: 'Copia non riuscita',

      sendTo: {

        modalTitle: 'Invia alla sessione',

        modalSubtitle: 'Aggiungi i messaggi selezionati alla bozza di un’altra sessione',

        newSession: 'Nuova sessione',

        newSessionSubtitle: 'Aggiungi alla bozza della nuova sessione',

        searchPlaceholder: 'Cerca sessioni...',

        noResults: 'Nessuna sessione corrispondente',

        currentExcluded: 'La sessione corrente non è mostrata',

        preview: 'Anteprima',

        previewNote: 'Questo apparirà nel compositore di destinazione',

        addNote: 'Aggiungi una nota (facoltativo)',

        addNotePlaceholder: 'Digita una nota da anteporre...',

        send: 'Invia',

        cancel: 'Annulla',

        sendFailed: 'Invio non riuscito',

        sendSuccessNavigating: 'Inviato — apertura sessione',

      },

    },

    progress: {

      catchingUp: 'Aggiornamento in corso…',

    },

    unsupportedContent: {
      unparsedUserMessage: 'Messaggio utente non analizzato',
      unparsedAgentMessage: 'Messaggio assistente non analizzato',
      unsupportedAgentOutput: 'Output non supportato',
      unsupportedTranscriptRecord: 'Record non supportato',
    },

  },


  inbox: {
    // Inbox screen
    emptyTitle: "Sei aggiornato",
    emptyDescription: "Nessuna richiesta o aggiornamento in sospeso al momento.",
    approvals: "Approvazioni",
    permissions: "Permessi",
    errors: "Errori",
    markAllRead: "Segna tutto come letto",
    openInbox: "Apri posta in arrivo",
    updates: "Attività",
    actionOperations: {
      sections: { inProgress: "In corso", needsAttention: "Richiede attenzione", recent: "Recenti" },
      clearRecent: "Cancella recenti",
      status: { accepted: "Accettata", running: "In corso", succeeded: "Completata", failed: "Non riuscita", cancelled: "Annullata", reconnecting: "Riconnessione", unavailable: "Stato non disponibile", setupNeedsAttention: "Sessione creata; la configurazione richiede attenzione" },
      empty: "Le azioni di lunga durata appariranno qui.",
      openHint: "Apre i dettagli dell’azione",
      stop: "Interrompi",
      dismiss: "Nascondi",
      stopFailed: "Impossibile interrompere questa operazione. Potrebbe essere ancora in corso.",
      detail: { status: "Stato", progress: "Avanzamento", error: "Errore", warning: "Avviso", result: "Risultato", recoveryReference: "Riferimento di recupero" },
    },
  },

  approvals: {
    title: "Approvazione",
    untitled: "Approvazione senza titolo",
    details: "Dettagli",
    fieldStatus: "Stato",
    fieldAction: "Azione",
    fieldFailureReason: "Motivo dell’errore",
    approve: "Approva",
    reject: "Rifiuta",
    loadError: "Impossibile caricare l'approvazione.",
    decisionError: "Impossibile aggiornare l'approvazione.",
    confirmApproveTitle: "Approvare la richiesta?",
    confirmApproveBody: "Questo eseguirà l'azione richiesta.",
    confirmRejectTitle: "Rifiutare la richiesta?",
    confirmRejectBody: "Questo rifiuterà la richiesta.",
    status: {
      open: "In attesa",
      approved: "Approvata",
      rejected: "Rifiutata",
      executed: "Eseguita",
      failed: "Fallita",
      canceled: "Annullata",
    },
  },

  promptLibrary: {
    sections: "Sezioni",
    library: "Libreria",
    librarySubtitle: "Gestisci prompt e abilità",
    create: "Crea",
	    newPrompt: "Nuovo prompt",
	    templates: "Modelli",
	    templatesSubtitle: "Crea e gestisci modelli /slash",
	    newTemplate: "Nuovo modello",
	    newSkill: "Nuova abilità",
    prompts: "Prompt",
    skills: "Abilità",
    untitledPrompt: "Prompt senza titolo",
    untitledSkill: "Abilità senza titolo",
    origin: "Origine",
    schema: "Struttura",
    editPrompt: "Modifica prompt",
    editSkill: "Modifica abilità",
    titlePlaceholder: "Titolo",
	    saveError: "Impossibile salvare.",
	    stacks: "Stack",
	    stacksSubtitle: "Allega prompt e abilità a sessioni e profili",
        externalAssets: "Risorse esterne",
        externalAssetsSubtitle: "Importa skill e risorse di prompt dalle macchine connesse",
        externalAssetsContext: "Contesto di rilevamento",
        externalAssetsMachine: "Macchina",
        externalAssetsScope: "Ambito",
        externalAssetsProjectScope: "Progetto",
        externalAssetsProjectScopeSubtitle: "Rileva risorse all'interno del percorso di uno spazio di lavoro",
        externalAssetsUserScope: "Utente",
        externalAssetsUserScopeSubtitle: "Rileva risorse nelle cartelle a livello utente",
        externalAssetsProjectDirectory: "Directory del progetto",
        externalAssetsProjectDirectoryRequired: "Seleziona una directory del progetto prima di importare o esportare risorse con ambito progetto.",
        externalAssetsRefresh: "Aggiorna risorse esterne",
        externalAssetsRefreshSubtitle: "Rileva risorse di prompt per la macchina e l'ambito selezionati",
        externalAssetsTypes: "Tipi di risorse",
        externalAssetsNoMachine: "Seleziona una macchina per continuare.",
        externalAssetsNoTypes: "Nessun tipo di risorsa esterna",
        externalAssetsNoTypesSubtitle: "Questa macchina non espone ancora adattatori per risorse di prompt.",
        externalAssetsNoItems: "Nessuna risorsa esterna trovata",
        externalAssetsNoItemsSubtitle: "Aggiorna dopo aver scelto macchina, ambito o directory.",
        externalAssetsUnsupportedImport: "Qui è possibile importare solo risorse di prompt basate su bundle.",
        externalAssetsExportTitle: "Esporta risorsa esterna",
        externalAssetsExportOptions: "Opzioni di esportazione",
        externalAssetsExportType: "Tipo di risorsa",
        externalAssetsExportAction: "Esporta",
        externalAssetsExportConfirmTitle: "Esportare la risorsa esterna?",
        externalAssetsExportConfirmBody: "Questa operazione scriverà la risorsa prompt selezionata nella posizione esterna.",
        externalAssetsExportTargetPathPlaceholder: "Percorso di destinazione (ad es. review/code.md)",
        externalAssetsExportTargetNamePlaceholder: "Nome di destinazione (ad es. reviewer)",
        externalAssetsDeleteConfirmTitle: "Eliminare la risorsa esterna?",
        externalAssetsDeleteConfirmBody: "Questa operazione eliminerà dal disco la risorsa esterna collegata.",
        externalAssetsLinkedTitle: "Risorsa esterna collegata",
        registries: "Registri",
        registriesSubtitle: "Sfoglia i registri delle skill e importa bundle nella libreria",
        registriesContext: "Contesto del registro",
        registriesNoMachine: "Seleziona una macchina per continuare.",
        registriesRefresh: "Aggiorna registri",
        registriesRefreshSubtitle: "Carica le fonti di registro integrate e configurate per la macchina selezionata",
        registriesAddGitSource: "Aggiungi sorgente Git",
        registriesAddGitSourceAction: "Salva sorgente Git",
        registriesAddGitSourceActionSubtitle: "Salva questo repository come sorgente del registro",
        registriesAddGitSourceError: "Aggiungi sia un titolo sia un URL del repository.",
        registriesSourceTitlePlaceholder: "Titolo della sorgente",
        registriesSourceUrlPlaceholder: "URL del repository o percorso locale",
        registriesSources: "Sorgenti",
        registriesNoSources: "Nessuna sorgente del registro caricata",
        registriesNoSourcesSubtitle: "Aggiungi una sorgente Git o aggiorna per caricare le sorgenti integrate.",
        registriesItems: "Elementi del registro",
        registriesNoItems: "Nessun elemento del registro",
        registriesNoItemsSubtitle: "Seleziona una sorgente per analizzare le skill disponibili.",
	    editTemplate: "Modifica modello",
    tokenPlaceholder: "Token (es. /daily)",
    codingStack: "Stack di coding",
    codingStackSubtitle: "Applicato alle sessioni di coding",
    voiceStack: "Stack voce",
    voiceStackSubtitle: "Applicato a Happier Voice",
    profileStacks: "Stack profilo",
    profileStacksSubtitle: ({ count }: { count: number }) => (count === 1 ? "1 profilo" : `${count} profili`),
    profileStackCount: ({ count }: { count: number }) => (count === 1 ? "1 elemento" : `${count} elementi`),
    noProfilesTitle: "Nessun profilo",
    noProfilesSubtitle: "Crea un profilo per usare gli stack del profilo.",
    stackEntries: "Voci dello stack",
    stackPlacementSkill: "Istruzioni abilità",
    stackPlacementComposer: "Inserimento nel composer",
    stackPlacementSystem: "Aggiunta al sistema",
    stackEmptyTitle: "Niente in questo stack",
    stackEmptySubtitle: "Aggiungi prompt o abilità per iniziare.",
    actions: "Azioni",
    addToStack: "Aggiungi allo stack",
    stackAlreadyContainsPrompt: "Questo stack contiene già quell'elemento.",
    stackPickerNoPrompts: "Nessun prompt ancora.",
    stackPickerNoSkills: "Nessuna abilità ancora.",
    removeFromStack: "Rimuovere dallo stack?",
    removeFromStackConfirm: "Questo rimuoverà l'elemento dallo stack.",
    deleteTemplate: "Eliminare modello?",
    deleteTemplateConfirm: "Questo eliminerà il modello.",
    templateTokenReserved: "Quel token è riservato.",
    templateTokenConflictsWithAction: "Quel token entra in conflitto con un'azione integrata.",
    templateTokenDuplicate: "Quel token è già in uso.",
    templateTarget: "Prompt di destinazione",
    templateBehavior: "Comportamento",
    templateBehaviorInsert: "Inserisci",
    templateBehaviorInsertOnSend: "Inserisci all'invio",
    templateBehaviorInsertAndSend: "Inserisci e invia",
    templateAllowArgs: "Consenti argomenti",
    templateAllowArgsSubtitle: "Se attivo, il testo dopo il token viene passato come $args.",
        ...promptLibraryUxRefinementTranslationExtension.it,
  },

  runs: {
    title: "Esecuzioni",
    empty: "Ancora nessuna esecuzione.",
    groupLabel: ({ groupId }: { groupId: string }) => `Gruppo ${groupId}`,
    showFinished: "Mostra completate",
    unknownMachine: "Macchina sconosciuta",
    failedToLoad: "Impossibile caricare le esecuzioni",
    noMachinesAvailable: "Nessuna macchina disponibile.",
    serverTitle: ({ serverId }: { serverId: string }) => `Server ${serverId}`,
    machinesSubtitle: "Macchine",
    openMachine: "Apri macchina",
    a11y: {
      toggleFinished: "Attiva/disattiva esecuzioni completate",
      refresh: "Aggiorna esecuzioni",
    },
    openSession: "Apri sessione",
    sessionTitle: ({ sessionId }: { sessionId: string }) => `Sessione ${sessionId}`,
    runLabel: ({ runId }: { runId: string }) => `esecuzione ${runId}`,
    detail: {
      pid: ({ pid }: { pid: number }) => `pid ${pid}`,
      cpu: ({ percent }: { percent: string }) => `${percent}% CPU`,
      memory: ({ megabytes }: { megabytes: number }) => `${megabytes} MB`,
    },
    runDetails: {
      failedToLoad: "Impossibile caricare l'esecuzione",
      latestToolResultTitle: "Ultimo risultato dello strumento",
      a11y: {
        refreshRun: "Aggiorna esecuzione",
      },
    },
    stop: {
      stopRunA11y: "Interrompi esecuzione",
      stopLabel: "Interrompi esecuzione",
      stoppingLabel: "Interruzione…",
      stopRunFailedTitle: "Impossibile interrompere l'esecuzione",
      stopRunFailedBody:
        "L'interruzione di questa esecuzione tramite RPC della sessione non è riuscita. Vuoi interrompere invece l'intero processo della sessione? È un'azione distruttiva e interromperà tutte le esecuzioni in quella sessione.",
      stopSession: "Interrompi sessione",
      failedToStopRun: "Impossibile interrompere l'esecuzione",
      failedToStopSession: "Impossibile interrompere la sessione",
    },
    send: {
      placeholder: "Invia all'esecuzione…",
      a11y: {
        sendToRun: "Invia all'esecuzione",
      },
      sendLabel: "Invia",
      sendingLabel: "Invio…",
      failedToSend: "Invio non riuscito",
    },
    delivery: {
      title: "Consegna",
      cardDelivery: ({ label }: { label: string }) => `Consegna: ${label}`,
      steerLabel: "Guida",
      steerHelp:
        "Invia un messaggio di guida mentre l'esecuzione è occupata (se supportato).",
      interruptLabel: "Interrompi",
      interruptHelp:
        "Annulla il turno corrente, poi invia il messaggio come un nuovo turno.",
      promptLabel: "Richiesta",
    },
  },

  sessionLog: {
    title: "Log della sessione",
    devModeRequiredTitle: "È richiesto il modo sviluppatore",
    devModeRequiredBody:
      "Abilita il modo sviluppatore nelle impostazioni per vedere i log della sessione.",
    logPathTitle: "Percorso del log",
    unavailable: "Non disponibile",
    logPathCopyLabel: "Percorso del log della sessione",
    refreshTailTitle: "Aggiorna coda del log",
    refreshTailSubtitle: ({ maxBytes }: { maxBytes: string }) =>
      `Leggi gli ultimi ${maxBytes} byte`,
    copyVisibleTitle: "Copia log visibile",
    copyVisibleSubtitleLoaded:
      "Copia la coda corrente negli appunti",
    copyVisibleSubtitleEmpty: "Nessun contenuto di log caricato",
    copyLogLabel: "Log della sessione",
    statusTitle: "Stato del log",
    readErrorTitle: "Errore di lettura",
    tailTitle: "Coda del log",
    tailTitleTruncated: "Coda del log (troncata)",
    noOutputYet: "(Nessun output del log per ora)",
    readFailed: "Impossibile leggere il log della sessione",
  },

  automations: {
    openA11y: "Apri automazioni",
    gate: {
      disabledTitle: "Le automazioni sono disattivate",
      disabledBody:
        "Abilitale in Impostazioni, poi attiva Esperimenti e Automazioni.",
    },
    edit: {
      title: "Modifica automazione",
      saveAutomationLabel: "Salva automazione",
      messageLabel: "MESSAGGIO",
      messagePlaceholder: "Messaggio da inviare",
      messageHelpText:
        "Questo messaggio verrà accodato nella sessione come messaggio utente in sospeso.",
      updateFailed: "Impossibile aggiornare l'automazione.",
      loadTemplateFailed: "Impossibile caricare il modello di automazione.",
    },
    form: {
      groupAutomationTitle: "Automazione",
      groupScheduleTitle: "Pianificazione",
      toggleEnableTitle: "Abilita automazione",
      toggleEnableSubtitle:
        "Crea questo nuovo modello di sessione come automazione pianificata invece di avviare subito.",
      toggleEnabledTitle: "Abilitata",
      toggleEnabledSubtitle:
        "Se disabilitata, non verranno eseguite esecuzioni pianificate.",
      labels: {
        name: "NOME",
        descriptionOptional: "DESCRIZIONE (OPZIONALE)",
        everyMinutes: "OGNI (MINUTI)",
        cronExpression: "ESPRESSIONE CRON",
        timezoneOptional: "FUSO ORARIO (OPZIONALE)",
      },
      placeholders: {
        name: "Riassumi l’attività recente",
        description: "Note personali",
        everyMinutes: "60",
        cronExpression: "*/5 * * * *",
        timezone: "UTC o America/New_York",
      },
      schedule: {
        intervalTitle: "Intervallo",
        intervalSubtitle: "Esegui ogni N minuti.",
        cronTitle: "Espressione cron",
        cronSubtitle: "Espressione di pianificazione avanzata.",
        manualTitle: "Manuale",
        manualSubtitle: "Esegui solo quando attivata dall’app, dall’API o dalla CLI.",
        cronHelpText:
          "Cron standard a 5 campi: minuto ora giorno-del-mese mese giorno-della-settimana.",
      },
      sentence: {
        run: "Esegui",
        every: "ogni",
        onSchedule: "secondo pianificazione",
        runEvery: "Esegui ogni",
        minutes: "minuti",
        presets: "Predefiniti",
        intervalUnits: {
          minutes: "Minuti",
          hours: "Ore",
          days: "Giorni",
        },
        cronFieldGuide: {
          minute: "Minuto",
          hour: "Ora",
          dayOfMonth: "Giorno",
          month: "Mese",
          weekday: "Settimana",
        },
        useCron: "Usa un’espressione cron",
        useInterval: "Passa a intervallo",
        addNotes: "Aggiungi note",
        notes: "NOTE",
        localTimezone: "ora locale",
        scheduleControlA11y: "Modifica la pianificazione dell'automazione",
        intervalValue: ({ minutes }: { minutes: number }) => {
          if (minutes % (24 * 60) === 0) return `${minutes / (24 * 60)} giorn${minutes === 24 * 60 ? "o" : "i"}`;
          if (minutes === 60) return "1 ora";
          if (minutes % 60 === 0) return `${minutes / 60} ore`;
          return `${minutes} minut${minutes === 1 ? "o" : "i"}`;
        },
        intervalCadence: ({ minutes }: { minutes: number }) => {
          if (minutes % (24 * 60) === 0) return `ogni ${minutes / (24 * 60)} giorn${minutes === 24 * 60 ? "o" : "i"}`;
          if (minutes === 60) return "ogni ora";
          if (minutes % 60 === 0) return `ogni ${minutes / 60} ore`;
          return `ogni ${minutes} minut${minutes === 1 ? "o" : "i"}`;
        },
        cronPresets: {
          weekdays9am: "Giorni feriali alle 9:00",
          hourly: "Ogni ora",
          monday9am: "Lunedì alle 9:00",
          dailyMidnight: "Ogni giorno a mezzanotte",
        },
        cronCadences: {
          weekdays9am: "nei giorni feriali alle 9:00",
          hourly: "ogni ora",
          monday9am: "il lunedì alle 9:00",
          dailyMidnight: "ogni giorno a mezzanotte",
        },
        cronCadenceExpression: ({ expression }: { expression: string }) => `con pianificazione cron ${expression}`,
        timezone: ({ timezone }: { timezone: string }) => `Fuso orario: ${timezone}`,
      },
    },
    session: {
      emptyTitle: "Nessuna automazione",
      emptyBody:
        "Aggiungi un'automazione per accodare messaggi pianificati in questa sessione.",
      addAutomation: "Aggiungi automazione",
      failedToLoad: "Impossibile caricare le automazioni.",
    },
    screen: {
      emptyTitle: "Ancora nessuna automazione",
      emptyBody:
        "Creane una dal flusso Nuova sessione per eseguire sessioni pianificate sulle tue macchine.",
      createAutomationA11y: "Crea automazione",
    },
    detail: {
      invalidId: "ID automazione non valido.",
      notFound: "Automazione non trovata.",
      unknownDate: "Sconosciuto",
      notScheduled: "Non pianificata",
      overviewGroupTitle: "Panoramica",
      overview: {
        nameTitle: "Nome",
        scheduleTitle: "Pianificazione",
        statusTitle: "Stato",
        nextRunTitle: "Prossima esecuzione",
      },
      status: {
        active: "Attiva",
        paused: "In pausa",
      },
      actionsGroupTitle: "Azioni",
      runNowTitle: "Esegui ora",
      runNowQueuedBadge: "In coda",
      runNowQueuedLine: "In coda.",
      runNowQueuedSubtitle:
        "In coda. Il daemon assegnato la eseguirà quando disponibile.",
      pauseAutomation: "Metti in pausa l'automazione",
      resumeAutomation: "Riprendi automazione",
      editAutomation: "Modifica automazione",
      deleteAutomation: "Elimina automazione",
      deleteConfirmTitle: "Elimina automazione",
      deleteConfirmMessage:
        "Questa automazione e la sua pianificazione verranno rimosse.",
      deleteConfirmButton: "Elimina",
      machineAssignmentsTitle: "Assegnazioni macchina",
      machineAssignmentsFooter:
        "Abilita almeno una macchina perché questa automazione possa essere eseguita.",
      refreshFailed: "Impossibile aggiornare l'automazione.",
      runFailed: "Impossibile eseguire l'automazione.",
      deleteFailed: "Impossibile eliminare l'automazione.",
      assignmentsUpdateFailed:
        "Impossibile aggiornare le assegnazioni macchina.",
      recentRunsTitle: "Esecuzioni recenti",
      runMeta: {
        scheduled: ({ time }: { time: string }) => `Pianificata: ${time}`,
        updated: ({ time }: { time: string }) => `Aggiornata: ${time}`,
        error: ({ message }: { message: string }) => `Errore: ${message}`,
      },
    },
    create: {
      defaultName: "Messaggio programmato",
      createFailed: "Impossibile creare l'automazione.",
      unavailableGroupTitle: "Non disponibile",
      cannotCreateForSession: "Impossibile creare un'automazione per questa sessione",
      sessionNotFound: "Sessione non trovata.",
      missingMachineId: "Questa sessione non ha un ID macchina.",
      missingResumeKey:
        "Questa sessione non ha ancora caricato una chiave di crittografia per la ripresa.",
      createButtonTitle: "Crea automazione",
    },
  },

  appCrash: {
      saveDiagnostics: "Salva diagnostica",
      diagnosticsSaveFailed: "Impossibile salvare la diagnostica. I dettagli dell’errore sono ancora disponibili. Riprova o copiali.",
    copyFailed: "Impossibile copiare i dettagli del crash. Riprova.",
    discardFailed: "Impossibile eliminare il crash salvato. Riprova.",
    restartWithoutReport: "Riavvia senza salvare",
    reportSaveFailed: "Impossibile salvare i dettagli del crash. Copiali prima di riavviare oppure riprova la segnalazione.",
    savedReportNotice: "Il crash salvato è mostrato qui sotto. Controllalo e modificalo prima di inviarlo. Resta su questo dispositivo fino all’invio o all’eliminazione.",
    discardSavedReport: "Elimina il crash salvato",
    stackTruncated: "Stack abbreviato per questo campo. Il crash completo resta salvato su questo dispositivo.",
    title: "Qualcosa è andato storto",
    subtitle:
      "Happier ha riscontrato un errore imprevisto. Puoi riavviare l'interfaccia dell'app o copiare i dettagli per l'assistenza.",
    detailsTitle: "Dettagli dell'errore",
    restart: "Riavvia app",
    restartAndReportIssue: "Riavvia e apri segnalazione",
    copyDetails: "Copia dettagli dell'errore",
  },

  webCryptoGate: {
    title: "È richiesta una connessione sicura",
    subtitle:
      "Questa pagina richiede WebCrypto per mantenere i tuoi dati al sicuro. WebCrypto non è disponibile su questa origine perché i browser richiedono un contesto sicuro.",
    howToFix: "Come risolvere",
    fixHttps: "Apri la UI in HTTPS (consigliato).",
    fixTunnel: "Se ti serve l'accesso in LAN, usa un tunnel HTTPS o un reverse proxy con TLS.",
    fixLocalhost:
      "Se sei sulla stessa macchina, usa http://localhost (il loopback è considerato sicuro).",
    currentOrigin: "Origine corrente",
    secureContext: "Contesto sicuro",
    copyDetails: "Copia dettagli",
    reload: "Ricarica",
  },

  common: {
    // Simple string constants
    add: "Aggiungi",
    edit: "Modifica",
    duplicate: "Duplica",
    actions: "Azioni",
    moreActions: "Altre azioni",
    moreActionsHint: "Apre un menu con altre azioni",
    cancel: "Annulla",
    primaryModifierBypassWarning: {
        title: 'Avviso',
        body: ({ modifier }: { modifier: string }) => `Mantenendo ${modifier} mentre fai clic su questo controllo, la conferma verrà bypassata. Devi confermarlo una sola volta su questo dispositivo. Vale per l’interruzione delle sessioni, la rimozione dei messaggi e l’invio immediato dei messaggi.`,
        acknowledge: 'Ho capito',
    },
    close: "Chiudi",
    minimizeWindow: "Riduci a icona la finestra",
    maximizeWindow: "Ingrandisci la finestra",
    restoreWindow: "Ripristina la finestra",
    closeWindow: "Chiudi la finestra",
    dismissKeyboard: 'Nascondi tastiera',
      open: "Apri",
      done: "Fatto",
      reorder: "Riordina",
      moveUp: "Sposta su",
      moveDown: "Sposta giù",
      authenticate: "Autentica",
      save: "Salva",
		    error: "Errore",
		    success: "Successo",
		    info: "Informazioni",
		    comingSoon: "Prossimamente",
		    ok: "OK",
		    continue: "Continua",
		    back: "Indietro",
        previous: "Precedente",
        next: "Successivo",
	    start: "Avvia",
	    create: "Crea",
    rename: "Rinomina",
    remove: "Rimuovi",
    update: "Aggiorna",
    commit: "Esegui commit",
    history: "Cronologia",
    applied: "Applicato",
    signOut: "Disconnetti",
    keep: "Mantieni",
    use: "Usa",
    reset: "Ripristina",
    logout: "Esci",
    yes: "Sì",
    no: "No",
    on: "Attivo",
    off: "Disattivo",
    discard: "Scarta",
    discardChanges: "Scarta modifiche",
    unsavedChangesWarning: "Hai modifiche non salvate.",
    keepEditing: "Continua a modificare",
    version: "Versione",
    details: "Dettagli",
    copied: "Copiato",
    copy: "Copia",
    copyWithLabel: ({ label }: { label: string }) => `Copia ${label}`,
    paste: "Incolla",
    pasteImage: "Incolla immagine",
    expand: "Espandi",
    collapse: "Comprimi",
    command: "Comando",
    scanning: "Scansione...",
    urlPlaceholder: "https://esempio.com",
    home: "Inizio",
    message: "Messaggio",
    send: "Invia",
    attach: "Allega",
    addImage: "Aggiungi immagine",
    takePhoto: "Scatta foto",
    addFile: "Aggiungi file",
    linkFile: "Collega file",
    files: "File",
    path: "Percorso",
    fileViewer: "Visualizzatore file",
    loading: "Caricamento...",
    none: "—",
    unavailable: "Non disponibile",
    dialog: "Finestra di dialogo",
    retry: "Riprova",
    or: "oppure",
    delete: "Elimina",
    deleted: "Eliminato",
    optional: "opzionale",
    noMatches: "Nessuna corrispondenza",
    all: "Tutti",
    machine: "macchina",
    clearSearch: "Cancella ricerca",
    refresh: "Aggiorna",
    default: "Predefinito",
    enabled: "Abilitato",
    disabled: "Disabilitato",
    saveAs: "Salva con nome",
    requestFailed: "Richiesta non riuscita.",
  },

  ui: {
    resizableDockedPane: {
      resizeA11y: "Ridimensiona pannello",
      resizeHint:
        "Usa le frecce sinistra e destra per ridimensionare",
    },
  },

  dropdown: {
    category: {
      general: "Generale",
      results: "Risultati",
    },
    createItem: {
      prefix: "Aggiungi",
    },
  },

  profile: {
    userProfile: "Profilo utente",
    details: "Dettagli",
    firstName: "Nome",
    lastName: "Cognome",
    username: "Nome utente",
    status: "Stato",
  },

  profiles: {
    title: "Profili",
    subtitle: "Gestisci i profili delle variabili ambiente per le sessioni",
    sessionUses: ({ profile }: { profile: string }) =>
      `Questa sessione usa: ${profile}`,
    profilesFixedPerSession:
      "I profili sono fissi per sessione. Per usare un profilo diverso, avvia una nuova sessione.",
    noProfile: "Nessun profilo",
    noProfileDescription: "Usa le impostazioni ambiente predefinite",
    defaultModel: "Modello predefinito",
    addProfile: "Aggiungi profilo",
    profileName: "Nome profilo",
    enterName: "Inserisci nome profilo",
    baseURL: "URL base",
    authToken: "Token di autenticazione",
    enterToken: "Inserisci token di autenticazione",
    model: "Modello",
    tmuxSession: "Sessione Tmux",
    enterTmuxSession: "Inserisci nome sessione tmux",
    tmuxTempDir: "Directory temporanea Tmux",
    enterTmuxTempDir: "Inserisci percorso directory temporanea",
    tmuxUpdateEnvironment: "Aggiorna ambiente automaticamente",
    nameRequired: "Il nome del profilo è obbligatorio",
    invalidProfile: 'Controlla il nome del profilo, le variabili d’ambiente e i valori predefiniti prima di salvare.',
    deleteConfirm: ({ name }: { name: string }) =>
      `Sei sicuro di voler eliminare il profilo "${name}"?`,
    editProfile: "Modifica profilo",
    addProfileTitle: "Aggiungi nuovo profilo",
    builtIn: "Integrato",
    custom: "Personalizzato",
    builtInSaveAsHint:
      "Salvare un profilo integrato crea un nuovo profilo personalizzato.",
    builtInNames: {
      anthropic: "Anthropic (Predefinito)",
      deepseek: "DeepSeek (Ragionamento)",
      zai: "Z.AI (GLM-4.6)",
      minimax: "MiniMax (M3.1 Flash)",
      minimaxCn: "MiniMax (M3.1 Flash, CN)",
      codex: "Codex (Predefinito)",
      openai: "OpenAI (GPT-5)",
      azureOpenai: "Azure OpenAI",
      gemini: "Gemini (Predefinito)",
      geminiApiKey: "Gemini (API key)",
      geminiVertex: "Gemini (Vertex AI)",
    },
    groups: {
      favorites: "Preferiti",
      custom: "I tuoi profili",
      builtIn: "Profili integrati",
    },
    actions: {
      viewEnvironmentVariables: "Variabili ambiente",
      addToFavorites: "Aggiungi ai preferiti",
      removeFromFavorites: "Rimuovi dai preferiti",
      editProfile: "Modifica profilo",
      duplicateProfile: "Duplica profilo",
      deleteProfile: "Elimina profilo",
    },
    copySuffix: "(Copia)",
    duplicateName: "Esiste già un profilo con questo nome",
    setupInstructions: {
      title: "Istruzioni di configurazione",
      viewCloudGuide: "Visualizza la guida ufficiale di configurazione",
    },
    machineLogin: {
      title: "Login richiesto sulla macchina",
      subtitle:
        "Questo profilo si basa su una cache di login del CLI sulla macchina selezionata.",
      status: {
        loggedIn: "Accesso effettuato",
        notLoggedIn: "Accesso non effettuato",
      },
      claudeCode: {
        title: "Claude Code",
        instructions: "Esegui `claude`, poi digita `/login` per accedere.",
        warning:
          "Nota: impostare `ANTHROPIC_AUTH_TOKEN` sostituisce il login del CLI.",
      },
      codex: {
        title: "Codex",
        instructions: "Esegui `codex login` per accedere.",
      },
      geminiCli: {
        title: "Gemini CLI",
        instructions: "Esegui `gemini auth` per accedere.",
      },
    },
    requirements: {
      secretRequired: "Segreto",
      configured: "Configurata sulla macchina",
      notConfigured: "Non configurata",
      checking: "Verifica…",
      missingConfigForProfile: ({ env }: { env: string }) =>
        `Questo profilo richiede la configurazione di ${env} sulla macchina.`,
      modalTitle: "Segreto richiesto",
      modalBody:
        "Questo profilo richiede un segreto.\n\nOpzioni supportate:\n• Usa ambiente della macchina (consigliato)\n• Usa un segreto salvato nelle impostazioni dell’app\n• Inserisci un segreto solo per questa sessione",
      sectionTitle: "Requisiti",
      sectionSubtitle:
        "Questi campi servono per verificare lo stato e evitare fallimenti inattesi.",
      secretEnvVarPromptDescription:
        "Inserisci il nome della variabile d’ambiente segreta richiesta (es. OPENAI_API_KEY).",
      modalHelpWithEnv: ({ env }: { env: string }) =>
        `Questo profilo richiede ${env}. Scegli un’opzione qui sotto.`,
      modalHelpGeneric:
        "Questo profilo richiede un segreto. Scegli un’opzione qui sotto.",
      chooseOptionTitle: "Scegli un’opzione",
      machineEnvStatus: {
        theMachine: "la macchina",
        checkFor: ({ env }: { env: string }) => `Controlla ${env}`,
        checking: ({ env }: { env: string }) => `Verifica ${env}…`,
        found: ({ env, machine }: { env: string; machine: string }) =>
          `${env} trovato su ${machine}`,
        notFound: ({ env, machine }: { env: string; machine: string }) =>
          `${env} non trovato su ${machine}`,
      },
      machineEnvSubtitle: {
        checking: "Verifica ambiente del daemon…",
        found: "Trovato nell’ambiente del daemon sulla macchina.",
        notFound:
          "Impostalo nell’ambiente del daemon sulla macchina e riavvia il daemon.",
      },
      options: {
        none: {
          title: "Nessuno",
          subtitle: "Non richiede segreto né login CLI.",
        },
        machineLogin: {
          subtitle:
            "Richiede essere autenticati tramite un CLI sulla macchina di destinazione.",
          longSubtitle:
            "Richiede essere autenticati tramite il CLI per il backend IA scelto sulla macchina di destinazione.",
        },
        useMachineEnvironment: {
          title: "Usa ambiente della macchina",
          subtitleWithEnv: ({ env }: { env: string }) =>
            `Usa ${env} dall’ambiente del daemon.`,
          subtitleGeneric: "Usa il segreto dall’ambiente del daemon.",
        },
        useSavedSecret: {
          title: "Usa un segreto salvato",
          subtitle: "Seleziona (o aggiungi) un segreto salvato nell’app.",
        },
        enterOnce: {
          title: "Inserisci un segreto",
          subtitle:
            "Incolla un segreto solo per questa sessione (non verrà salvato).",
        },
      },
      secretEnvVar: {
        title: "Variabile d’ambiente del segreto",
        subtitle:
          "Inserisci il nome della variabile d’ambiente che questo provider si aspetta per il segreto (es. OPENAI_API_KEY).",
        label: "Nome variabile d’ambiente",
      },
      sections: {
        machineEnvironment: "Ambiente della macchina",
        useOnceTitle: "Usa una volta",
        useOnceLabel: "Inserisci un segreto",
        useOnceFooter:
          "Incolla un segreto solo per questa sessione. Non verrà salvato.",
      },
      actions: {
        useMachineEnvironment: {
          subtitle: "Inizia con la chiave già presente sulla macchina.",
        },
        useOnceButton: "Usa una volta (solo sessione)",
      },
    },
    defaultPermissionMode: {
      title: "Modalità di permesso predefinita",
      descriptions: {
        default: "Chiedi permessi",
        acceptEdits: "Approva automaticamente le modifiche",
        plan: "Pianifica prima di eseguire",
        bypassPermissions: "Salta tutti i permessi",
      },
    },
    defaultBackend: {
        title: 'Backend IA predefinito',
        footer: 'Avvia le nuove sessioni su questo backend quando il profilo è selezionato e non viene scelto un altro backend.',
        noneTitle: 'Nessun predefinito',
        noneSubtitle: 'Happier sceglie il backend come di consueto.',
        selectedSubtitle: 'Usato all\'avvio di una sessione con questo profilo.',
    },
    defaultPermissions: {
      title: "Permessi predefiniti",
      footer:
        "Sovrascrive i permessi predefiniti a livello account per le nuove sessioni quando questo profilo è selezionato.",
      accountDefaultSubtitle: ({ label }: { label: string }) =>
        `Predefinito account: ${label}`,
      useAccountDefault: "Usa predefinito account",
      currently: ({ label }: { label: string }) => `Attualmente: ${label}`,
    },
    defaultStorage: {
      title: "Tipo di sessione predefinito",
      footer:
        "Sovrascrive il tipo di sessione predefinito Happier/diretto a livello account per le nuove sessioni quando questo profilo è selezionato.",
      accountDefaultSubtitle: ({ label }: { label: string }) =>
        `Predefinito account: ${label}`,
      useAccountDefault: "Usa predefinito account",
      currently: ({ label }: { label: string }) => `Attualmente: ${label}`,
    },
    aiBackend: {
      title: "Backend IA",
      selectAtLeastOneError: "Seleziona almeno un backend IA.",
      claudeSubtitle: "CLI di Claude",
      codexSubtitle: "CLI di Codex",
      opencodeSubtitle: "CLI di OpenCode",
      geminiSubtitleExperimental: "Gemini CLI (sperimentale)",
      auggieSubtitle: "Auggie CLI",
      qwenSubtitleExperimental: "Qwen Code CLI (sperimentale)",
      kimiSubtitleExperimental: "Kimi Code CLI (sperimentale)",
      kiloSubtitleExperimental: "Kilo CLI (sperimentale)",
      kiroSubtitleExperimental: "Kiro CLI (sperimentale)",
      devinSubtitleExperimental: "Devin CLI (sperimentale)",
      agySubtitleExperimental: "CLI Antigravity (sperimentale)",
      fxSubtitleExperimental: "FX CLI (sperimentale)",
      droidSubtitleExperimental: "Factory Droid CLI (sperimentale)",
      codebuddySubtitleExperimental: "CodeBuddy Code CLI (sperimentale)",
      gooseSubtitleExperimental: "goose CLI (sperimentale)",
      customAcpSubtitleExperimental: "CLI ACP personalizzata (sperimentale)",
      grokSubtitleExperimental: "Grok Build CLI (sperimentale)",
      piSubtitleExperimental: "Pi CLI (sperimentale)",
      copilotSubtitleExperimental: "GitHub Copilot CLI (sperimentale)",
      cursorSubtitleExperimental: "Cursor Agent CLI (sperimentale)",
    },
    tmux: {
      title: "Tmux",
      spawnSessionsTitle: "Avvia sessioni in Tmux",
      spawnSessionsEnabledSubtitle:
        "Le sessioni vengono avviate in nuove finestre di tmux.",
      spawnSessionsDisabledSubtitle:
        "Le sessioni vengono avviate in una shell normale (senza integrazione tmux)",
      isolatedServerTitle: "Server tmux isolato",
      isolatedServerEnabledSubtitle:
        "Avvia le sessioni in un server tmux isolato (consigliato).",
      isolatedServerDisabledSubtitle:
        "Avvia le sessioni nel server tmux predefinito.",
      sessionNamePlaceholder: "Vuoto = sessione corrente/più recente",
      tempDirPlaceholder: "Lascia vuoto per generare automaticamente",
    },
    previewMachine: {
      title: "Anteprima macchina",
      itemTitle: "Macchina di anteprima per variabili d'ambiente",
      selectMachine: "Seleziona macchina",
      resolveSubtitle:
        "Usata solo per l'anteprima dei valori risolti sotto (non cambia ciò che viene salvato).",
      selectSubtitle:
        "Seleziona una macchina per l'anteprima dei valori risolti sotto.",
    },
    environmentVariables: {
      title: "Variabili ambiente",
      addVariable: "Aggiungi variabile",
      namePlaceholder: "Nome variabile (es., MY_CUSTOM_VAR)",
      valuePlaceholder: "Valore (es., my-value o ${MY_VAR})",
      validation: {
        nameRequired: "Inserisci un nome variabile.",
        invalidNameFormat:
          "I nomi delle variabili devono usare lettere maiuscole, numeri e underscore e non possono iniziare con un numero.",
        duplicateName: "Questa variabile esiste già.",
      },
      card: {
        valueLabel: "Valore:",
        fallbackValueLabel: "Valore di fallback:",
        valueInputPlaceholder: "Valore",
        defaultValueInputPlaceholder: "Valore predefinito",
        fallbackDisabledForVault:
          "I fallback sono disabilitati quando usi il vault dei segreti.",
        secretNotRetrieved: "Valore segreto - non recuperato per sicurezza",
        secretToggleLabel: "Nascondi il valore nella UI",
        secretToggleSubtitle:
          "Nasconde il valore nella UI ed evita di recuperarlo dalla macchina per l'anteprima.",
        secretToggleEnforcedByDaemon: "Imposto dal daemon",
        secretToggleEnforcedByVault: "Imposto dal vault dei segreti",
        secretToggleResetToAuto: "Ripristina su automatico",
        requirementRequiredLabel: "Obbligatorio",
        requirementRequiredSubtitle:
          "Blocca la creazione della sessione quando la variabile manca.",
        requirementUseVaultLabel: "Usa vault dei segreti",
        requirementUseVaultSubtitle:
          "Usa un segreto salvato (senza valori di fallback).",
        defaultSecretLabel: "Segreto predefinito",
        overridingDefault: ({ expectedValue }: { expectedValue: string }) =>
          `Sostituzione del valore predefinito documentato: ${expectedValue}`,
        useMachineEnvToggle: "Usa valore dall'ambiente della macchina",
        resolvedOnSessionStart:
          "Risolto quando la sessione viene avviata sulla macchina selezionata.",
        sourceVariableLabel: "Variabile sorgente",
        sourceVariablePlaceholder: "Nome variabile sorgente (es., Z_AI_MODEL)",
        checkingMachine: ({ machine }: { machine: string }) =>
          `Verifica ${machine}...`,
        emptyOnMachine: ({ machine }: { machine: string }) =>
          `Vuoto su ${machine}`,
        emptyOnMachineUsingFallback: ({ machine }: { machine: string }) =>
          `Vuoto su ${machine} (uso fallback)`,
        notFoundOnMachine: ({ machine }: { machine: string }) =>
          `Non trovato su ${machine}`,
        notFoundOnMachineUsingFallback: ({ machine }: { machine: string }) =>
          `Non trovato su ${machine} (uso fallback)`,
        valueFoundOnMachine: ({ machine }: { machine: string }) =>
          `Valore trovato su ${machine}`,
        differsFromDocumented: ({ expectedValue }: { expectedValue: string }) =>
          `Diverso dal valore documentato: ${expectedValue}`,
      },
      preview: {
        secretValueHidden: ({ value }: { value: string }) =>
          `${value} - nascosto per sicurezza`,
        hiddenValue: "***nascosto***",
        emptyValue: "(vuoto)",
        sessionWillReceive: ({
          name,
          value,
        }: {
          name: string;
          value: string;
        }) => `La sessione riceverà: ${name} = ${value}`,
      },
      previewModal: {
        titleWithProfile: ({ profileName }: { profileName: string }) =>
          `Variabili ambiente · ${profileName}`,
        descriptionPrefix:
          "Queste variabili ambiente vengono inviate all'avvio della sessione. I valori vengono risolti dal daemon su",
        descriptionFallbackMachine: "la macchina selezionata",
        descriptionSuffix: ".",
        emptyMessage:
          "Nessuna variabile ambiente è impostata per questo profilo.",
        checkingSuffix: "(verifica…)",
        detail: {
          fixed: "Fisso",
          machine: "Macchina",
          checking: "Verifica",
          fallback: "Alternativa",
          missing: "Mancante",
        },
      },
    },
    delete: {
      title: "Elimina profilo",
      message: ({ name }: { name: string }) =>
        `Sei sicuro di voler eliminare "${name}"? Questa azione non può essere annullata.`,
      confirm: "Elimina",
      cancel: "Annulla",
    },
  },

  status: {
    connected: "connesso",
    connecting: "connessione in corso",
    disconnected: "disconnesso",
    error: "errore",
    online: "in linea",
    working: "al lavoro...",
    workingRetained: "al lavoro, in attesa di aggiornamenti…",
    keptInAttention: "mantenuta in attenzione",
    lastTurnFailed: 'L’ultimo turno non è riuscito',
    lastTurnFailedBecause: ({ reason }: { reason: string }) => `L’ultimo turno non è riuscito: ${reason}`,
    failureSignInRequired: 'accesso richiesto',
    failureUsageLimit: 'limite di utilizzo raggiunto',
    archiving: "archiviazione…",
    backgroundActive: ({ count }: { count: number }) => `${count} in esecuzione in background`,
    activityUnknown: "stato dell'attività non disponibile",
    readyForReview: "pronto per la revisione",
    offline: "non in linea",
    lastSeen: ({ time }: { time: string }) => `visto l'ultima volta ${time}`,
    actionRequired: "azione richiesta",
    waitingForYourResponse: "In attesa della tua risposta",
    permissionRequired: "permesso richiesto",
    activeNow: "Attivo ora",
    unknown: "sconosciuto",
  },

  connectionStatus: {
    title: "Connessione",
    thisComputerConnectedTo: ({ relay }: { relay: string }) => `Questo computer è connesso a ${relay}`,
    thisComputerRelayConnected: 'Connesso',
    thisComputerRelayOffline: 'Non in linea',
    thisComputerRelayNeedsAttention: 'Richiede attenzione',
    thisComputerSetUpFor: ({ relay }: { relay: string }) => `Configurato per ${relay}`,
    labels: {
      server: "Server (servizio)",
      socket: "WebSocket",
      authenticated: "Autenticato",
      lastSync: "Ultima sincronizzazione",
      nextRetry: "Prossimo tentativo",
      lastError: "Ultimo errore",
      thisComputer: 'Questo computer',
    },
  },

  time: {
    justNow: "proprio ora",
    minutesAgo: ({ count }: { count: number }) =>
      `${count} ${count === 1 ? "minuto" : "minuti"} fa`,
    hoursAgo: ({ count }: { count: number }) =>
      `${count} ${count === 1 ? "ora" : "ore"} fa`,
    nowShort: "ora",
    minutesAgoShort: ({ count }: { count: number }) => `${count}m fa`,
    hoursAgoShort: ({ count }: { count: number }) => `${count}h fa`,
    daysAgoShort: ({ count }: { count: number }) => `${count}g fa`,
  },

  commandMenu: {
    empty: 'Nessun risultato',
  },

  selectionList: {
    emptyMatch: "Nessuna corrispondenza",
    clearInput: "Cancella",
    backTo: ({ label }: { label: string }) => `Torna a ${label}`,
    dynamicSectionError: "Qualcosa è andato storto",
    pathNotFound: "Percorso non trovato",
    backShortcut: "indietro",
  },

  connect: {
    restoreAccount: "Ripristina account",
    enterSecretKey: "Inserisci la chiave segreta",
    invalidSecretKey: "Chiave segreta non valida. Controlla e riprova.",
    enterUrlManually: "Inserisci URL manualmente",
    scanComputerQrUnavailableTitle: "Scansione QR dal computer non disponibile",
    scanComputerQrUnavailableBody:
      "Questo metodo di accesso è disattivato su questo server. Usa un’altra opzione qui sotto per ripristinare il tuo account.",
    scanComputerQrInstructions: "Scansiona il codice QR mostrato in Happier sul tuo computer (Impostazioni → Aggiungi il tuo telefono).",
    scanComputerQrButton: "Scansiona QR per accedere",
    waitingForApproval: "In attesa di approvazione…",
    showQrInstead: "Mostra invece un codice QR",
    addPhoneQrInstructions: "Scansiona questo codice QR con l’app mobile Happier per accedere sul tuo telefono.",
    serverUrlNotEmbeddedTitle: "Configura il server sul tuo telefono",
    serverUrlNotEmbeddedBody:
      "Questo codice QR non può includere l’indirizzo del server perché è impostato su localhost. Sul telefono, vai su Impostazioni → Server e aggiungi un URL raggiungibile dal telefono (IP LAN o Tailscale), poi scansiona di nuovo.",
    pairingRequestTitle: "Richiesta di abbinamento",
    pairingRequestBody: "Verifica che questo codice corrisponda a quello visualizzato sul telefono, poi approva.",
    pairingAlreadyRequestedTitle: "Codice già usato",
    pairingAlreadyRequestedBody:
      "Questo codice QR è già stato scansionato su un altro telefono. Chiedi al computer di generarne uno nuovo.",
    deviceLabel: "Dispositivo",
    confirmCodeLabel: "Codice di conferma",
    approveButton: "Approva",
    generateNewQrCode: "Genera un nuovo codice QR",
    pairingQrExpired: "Questo codice QR è scaduto. Generane uno nuovo.",
    openMachine: "Apri macchina",
    terminalUrlPlaceholder: "happier://terminal?...",
    accountUrlPlaceholder: "happier:///account?...",
    restoreQrInstructions:
      "Su un dispositivo dove hai già effettuato l’accesso, vai su Impostazioni → Account e scansiona questo codice QR.",
    externalAuthVerifiedTitle: ({ provider }: { provider: string }) =>
      `${provider} verificato`,
    externalAuthVerifiedBody: ({ provider }: { provider: string }) =>
      `Abbiamo trovato un account Happier esistente collegato a ${provider}. Per completare l'accesso su questo dispositivo, ripristina la chiave del tuo account con il codice QR o con la tua chiave segreta.`,
    restoreWithSecretKeyInstead: "Ripristina con chiave segreta",
    restoreWithSecretKeyDescription:
      "Inserisci la chiave segreta per ripristinare l’accesso al tuo account.",
    lostAccessLink: "Accesso perso?",
    lostAccessTitle: "Hai perso l’accesso al tuo account?",
    lostAccessBody:
      "Se non hai più alcun dispositivo collegato a questo account e hai perso la chiave segreta, puoi reimpostare l’account usando il provider di identità. Verrà creato un nuovo account Happier. La vecchia cronologia cifrata non può essere recuperata.",
    lostAccessContinue: ({ provider }: { provider: string }) =>
      `Continua con ${provider}`,
    lostAccessConfirmTitle: "Reimpostare l’account?",
    lostAccessConfirmBody:
      "Questo creerà un nuovo account e ricollegherà la tua identità del provider. La vecchia cronologia cifrata non può essere recuperata.",
    lostAccessConfirmButton: "Reimposta e continua",
    secretKeyPlaceholder: "XXXXX-XXXXX-XXXXX...",
    linkNewDeviceTitle: "Collega nuovo dispositivo",
    linkNewDeviceSubtitle: "Scansiona il codice QR mostrato sul nuovo dispositivo per collegarlo a questo account",
    pairingConnectionWarningTitle: "Server disconnesso",
    pairingConnectionWarningBody: "Per associare un dispositivo, il server deve essere raggiungibile. Controlla la connessione o scansiona un codice per un altro server.",
    linkNewDeviceQrInstructions: "Apri Happier sul nuovo dispositivo e mostra il codice QR",
    scanQrCodeOnDevice: "Scansiona codice QR",
    unsupported: {
      connectTitle: ({ name }: { name: string }) => `Connetti ${name}`,
      runCommandInTerminal: "Esegui il seguente comando nel terminale:",
      runCommandInTerminalWithCommand: ({ command }: { command: string }) =>
        `Esegui il seguente comando nel terminale:\n\n${command}`,
      command: ({ name }: { name: string }) => `happier connect ${name}`,
    },
  },

  bugReports: {
    reportSession: "Segnala un problema con questa sessione",
    sessionPickerTitle: "Sessione correlata",
    sessionPickerSubtitle: "Scegli la sessione a cui si riferisce questa segnalazione.",
    sessionPickerSearchPlaceholder: "Cerca sessioni",
    sessionPickerNoResults: "Nessuna sessione corrispondente",
    noRelatedSession: "Nessuna sessione correlata",
    composer: {
      scopeChanged: "L’account selezionato è cambiato. Scegli di nuovo la sessione prima di allegare i dati diagnostici.",
      addMoreDetails: "Aggiungi altri dettagli (facoltativo)",
      technicalInformation: "Informazioni tecniche",
      relatedSession: "Sessione correlata (facoltativa)",
      chooseSession: "Scegli una sessione",
      changeSession: "Cambia sessione",
      removeSession: "Rimuovi sessione",
      selectedSession: "Sessione selezionata",
      logOptions: {
        daemonTitle: "Log dell’app e del daemon",
        daemonDetail: "Attività dell’app e log di connessione dal computer e dal server selezionati.",
        sessionTitle: "Log della sessione Happier",
        sessionDetail: "Attività della sessione che ci aiuta a indagare sul problema.",
        providerTitle: "Trascrizione del provider",
        providerDetail: "Trascrizione della sessione del provider, quando serve.",
        technicalOnly: "Solo informazioni tecniche",
        technicalOnlyDetail: "Escludi tutti i log grezzi da questa segnalazione.",
      },
      collection: {
        collected: "Allegati",
        unavailable: "Non disponibili",
        disabled: "Non inclusi",
        unsupported: "Aggiorna la CLI per allegare questi log",
        skipped: "Ignorati",
        error: "Impossibile raccogliere",
      },
      alerts: {
        previewUnavailableTitle: "Anteprima non disponibile",
        previewUnavailableBody: "Impossibile creare l’anteprima della diagnostica.",
        submittedTitle: "Segnalazione bug inviata",
        submittedExistingIssueBody: ({ issueNumber, reportId }: { issueNumber: number; reportId: string }) =>
          `È stato pubblicato un commento sull’issue #${issueNumber}.\n\nID segnalazione: ${reportId}`,
        submittedNewIssueBody: ({ issueNumber, reportId }: { issueNumber: number; reportId: string }) =>
          `È stata creata l’issue #${issueNumber}.\n\nID segnalazione: ${reportId}`,
        submitFailedTitle: "Invio non riuscito",
        submitFailedFallbackMessage: "Impossibile inviare questa segnalazione.",
        submitFailedBody: ({ message }: { message: string }) =>
          `${message}\n\nVuoi invece aprire un’issue GitHub precompilata?`,
        openFallbackIssueButton: "Apri issue alternativa",
      },
      diagnostics: {
        title: "Diagnostica",
        subtitle: "Scegli cosa includere e fai un’anteprima prima di inviare.",
        includeTitle: "Includi diagnostica",
        includeSubtitle:
          "Allega artefatti di debug sanitizzati per una diagnosi più rapida.",
        disabledByServerSuffix: " (disabilitato dal server)",
        pasteDoctorJson: {
          title: "CLI doctor JSON (opzionale)",
          subtitle:
            "Se la tua macchina non è raggiungibile dalla UI, esegui `happier doctor --json` sul computer e incollalo qui.",
          placeholder: '{ "capturedAt": "...", ... }',
          invalid: ({ error }: { error: string }) => `Doctor JSON non valido: ${error}`,
          valid: "Il doctor JSON sembra valido e verrà allegato alla segnalazione.",
        },
        previewButton: "Anteprima diagnostica",
        preview: {
          title: "Anteprima diagnostica",
          helper:
            "Questi artefatti verranno caricati con la tua segnalazione (sanitizzati e con dimensione limitata). Tocca un elemento per vedere il contenuto completo.",
          empty: "Non verrebbero inviati artefatti diagnostici.",
          openArtifactA11y: ({ filename }: { filename: string }) =>
            `Apri ${filename}`,
        },
        kinds: {
          app: {
            title: "Diagnostica app",
            detail:
              "Log console dell’app, azioni recenti dell’utente e riepilogo sessione.",
          },
          daemon: {
            title: "Diagnostica demone",
            detail:
              "Riepilogo del demone e log recenti del demone dalle macchine selezionate.",
          },
          stackService: {
            title: "Diagnostica servizio Stack",
            detail:
              "Contesto dello stack e log recenti dello stack (se disponibili).",
          },
          server: {
            title: "Diagnostica server",
            detail: "Snapshot del server attualmente attivo.",
          },
        },
      },
      issueDetails: {
        title: "Descrivi il problema",
        subtitle: "Per iniziare bastano un titolo e una breve descrizione.",
        titleLabel: "Titolo (obbligatorio)",
        titlePlaceholder: "Titolo breve",
        githubUsernameLabel: "Username GitHub (opzionale)",
        githubUsernamePlaceholder:
          "Usato come contatto nel corpo dell’issue",
        summaryLabel: "Cos’è successo? (obbligatorio)",
        summaryPlaceholder: "Raccontaci cosa è andato storto.",
        currentBehaviorLabel: "Comportamento attuale (opzionale)",
        currentBehaviorPlaceholder: "Cosa succede davvero?",
        expectedBehaviorLabel: "Comportamento previsto (opzionale)",
        expectedBehaviorPlaceholder: "Cosa dovrebbe succedere invece?",
        reproductionStepsLabel: "Passaggi di riproduzione (opzionale)",
        reproductionStepsPlaceholder:
          "1. Apri Happier\n2. Avvia una sessione\n3. ...",
        whatChangedLabel: "Cosa è cambiato di recente (opzionale)",
        whatChangedPlaceholder:
          "Aggiornamenti, modifiche di configurazione, nuovi passaggi di setup...",
      },
      similarIssues: {
        title: "Possibili duplicati",
        subtitle:
          "Se uno di questi corrisponde, puoi pubblicare il tuo report come commento invece di aprire una nuova issue.",
        searching: "Ricerca delle issue…",
        selectedTitle: ({ number }: { number: number }) =>
          `Usando la issue #${number}`,
        selectedSubtitle: "Tocca per tornare a creare una nuova issue.",
        useIssueA11y: ({ number }: { number: number }) => `Usa issue #${number}`,
        issueState: {
          open: "Issue aperta",
          closed: "Issue chiusa",
        },
      },
      frequencySeverity: {
        title: "Frequenza e gravità",
        frequencyLabel: "Frequenza",
        severityLabel: "Gravità",
        frequency: {
          always: "Sempre",
          often: "Spesso",
          sometimes: "A volte",
          once: "Una volta",
        },
        severity: {
          blocker: "Bloccante",
          high: "Alta",
          medium: "Media",
          low: "Bassa",
        },
      },
      environment: {
        title: "Ambiente (modificabile)",
        appVersionLabel: "Versione app",
        platformLabel: "Piattaforma",
        osVersionLabel: "Versione OS",
        deviceModelLabel: "Modello dispositivo",
        serverUrlLabel: "URL server",
        serverVersionLabel: "Versione server (opzionale)",
        deploymentTypeLabel: "Tipo di deployment",
        deploymentType: {
          cloud: "Cloud (gestito)",
          selfHosted: "Autogestito",
          enterprise: "Aziendale",
        },
      },
      consent: {
        title: "Prima di inviare",
        understandTitle: "Condividi questa segnalazione e i dati diagnostici selezionati",
        understandSubtitle: "Il testo della segnalazione è pubblico. Gli allegati diagnostici vengono inviati privatamente ai manutentori di Happier. I log della sessione possono includere estratti delle conversazioni.",
      },
      submit: {
        requiredFieldsHint:
          "Completa i campi obbligatori per abilitare l’invio.",
        submitting: "Invio della segnalazione…",
        addToIssue: ({ number }: { number: number }) =>
          `Aggiungi all’issue #${number}`,
        submitNew: "Invia segnalazione bug",
      },
    },
  },

    memorySearchSettings: {
    disabled: {
      footer:
        "Abilita la ricerca memoria nelle Funzionalità per configurare l’indicizzazione locale.",
      title: "La ricerca memoria è disabilitata",
      subtitle: "Apri Impostazioni → Funzionalità per abilitare memory.search",
      openFeatureSettings: "Apri impostazioni delle funzionalità",
      alertTitle: "Ricerca memoria disabilitata",
      alertBody: "Abilita memory.search in Impostazioni → Funzionalità.",
    },
      enabled: {
        title: "Abilitato",
        subtitle: "Crea e mantieni un indice locale su questa macchina",
        footer:
          "Quando abilitato, Happier crea un indice locale sul dispositivo derivato da trascrizioni decriptate per supportare richiamo e ricerca rapidi.",
      },
      budgets: {
        groupTitle: "Budget disco",
        groupFooter:
          "Limita lo spazio su disco che può usare l'indice di memoria locale (evizione best-effort).",
        mbLabel: ({ mb }: { mb: number }) => `${mb} MB`,
        lightTitle: "Budget indice leggero",
        lightPromptTitle: "Budget indice leggero",
        lightPromptBody:
          "MB massimi per l’indice leggero (frammenti di riepilogo) su questa macchina.",
        deepTitle: "Budget indice profondo",
        deepPromptTitle: "Budget indice profondo",
        deepPromptBody:
          "MB massimi per l’indice profondo (chunk) su questa macchina.",
      },
      privacy: {
        groupTitle: "Riservatezza",
        groupFooter:
          "Elimina gli indici derivati locali e le cache dei modelli quando disattivi la ricerca nella memoria.",
        deleteOnDisableTitle: "Elimina alla disattivazione",
        deleteOnDisableSubtitle:
          "Rimuove indici e cache locali quando la ricerca nella memoria è disattivata",
      },
      screen: {
        machineLabel: ({ machine }: { machine: string }) => `Macchina: ${machine}`,
        searchPlaceholder: "Cerca nella memoria",
        enableLocalSearch: "Abilita ricerca memoria locale",
      emptyResults: "Nessun risultato memoria per ora",
      },
        status: {
            title: "Stato indice locale",
            diskUsageTitle: "Uso del disco",
            disabled: "La ricerca memoria locale è disabilitata su questa macchina",
            empty: "La ricerca nella memoria locale è attiva, ma non è ancora stato indicizzato contenuto ricercabile",
            indexing: "La ricerca nella memoria locale sta indicizzando il contenuto delle trascrizioni",
            waiting: "La ricerca nella memoria locale è in attesa prima della prossima indicizzazione",
            error: "La ricerca nella memoria locale richiede attenzione",
            readyLight: "Indice leggero pronto su questa macchina",
            readyDeep: "Indice profondo pronto su questa macchina",
            unavailableLight: "L’indice leggero non è ancora pronto su questa macchina",
            unavailableDeep: "L’indice profondo non è ancora pronto su questa macchina",
            diskUsage: ({ lightMb, deepMb }: { lightMb: number; deepMb: number }) => `Leggero ${lightMb} MB · Profondo ${deepMb} MB`,
            diskUsageFormatted: ({ light, deep }: { light: string; deep: string }) => `Light ${light} · Deep ${deep}`,
            diskUsageUnavailable: "Uso del disco non disponibile",
            ...memoryEmbeddingsTranslationExtension.status,
        },
    machine: {
      title: "Macchina",
      changeTitle: "Cambia macchina",
      noMachine: "Nessuna macchina",
    },
    indexMode: {
      title: "Modalità indice",
      footer:
        "La modalità leggera salva piccoli frammenti di riepilogo. La modalità profonda può trovare di più ma usa più disco.",
      triggerTitle: "Modalità",
      options: {
        lightTitle: "Leggera (consigliata)",
        lightSubtitle: "Solo frammenti di riepilogo",
        deepTitle: "Profonda",
        deepSubtitle: "Indicizza frammenti dei messaggi localmente",
      },
    },
      backfill: {
        title: "Recupero storico",
        footer:
          "Controlla quanta cronologia viene indicizzata quando abiliti la memoria locale.",
        triggerTitle: "Criterio",
        options: {
          newOnlyTitle: "Solo nuovo (consigliata)",
          newOnlySubtitle: "Indicizza solo contenuti creati dopo l’abilitazione",
          last30DaysTitle: "Ultimi 30 giorni",
        last30DaysSubtitle: "Backfill delle sessioni recenti",
        allHistoryTitle: "Tutta la cronologia",
        allHistorySubtitle: "Backfill di tutto (può richiedere tempo)",
      },
    },
    indexContents: {
      groupTitle: "Contenuti dell'indice",
      title: "Contenuto ricercabile",
      subtitle: ({ sessions, lightShards, deepChunks }: { sessions: number; lightShards: number; deepChunks: number }) =>
        `${sessions} sessioni · ${lightShards} shard leggeri · ${deepChunks} chunk profondi`,
    },
    queue: {
      groupTitle: "Backfill e coda",
      title: "Coda di indicizzazione",
      subtitle: ({ selected, queued, indexing, indexed, empty, failed, waiting }: { selected: number; queued: number; indexing: number; indexed: number; empty: number; failed: number; waiting: number }) =>
        `${selected} selezionati · ${queued} in coda · ${indexing} in indicizzazione · ${indexed} indicizzati · ${empty} vuoti · ${failed} non riusciti · ${waiting} in attesa`,
      workerPhase: ({ phase }: { phase: string }) => `Fase attuale: ${phase}`,
    },
    lastRun: {
      groupTitle: "Ultima indicizzazione",
      title: "Ultima esecuzione",
      subtitle: ({ considered, processed, semanticRows, failures }: { considered: number; processed: number; semanticRows: number; failures: number }) =>
        `${considered} considerati · ${processed} elaborati · ${semanticRows} righe semantiche · ${failures} errori`,
    },
    coverage: {
      title: "Copertura dei contenuti",
      footer: "Controlla quale contenuto semantico delle trascrizioni viene indicizzato nelle sessioni selezionate.",
      triggerTitle: "Copertura",
      options: {
        fullTitle: "Tutta la cronologia selezionata",
        fullSubtitle: "Indicizza ogni messaggio utente e assistente selezionato",
        latestMessagesTitle: "Messaggi più recenti",
        latestMessagesSubtitle: "Indicizza un numero limitato di messaggi semantici recenti per sessione",
        latestDaysTitle: "Giorni più recenti",
        latestDaysSubtitle: "Indicizza i messaggi semantici da una finestra recente di giorni",
        sinceEnabledTitle: "Da quando è attiva",
        sinceEnabledSubtitle: "Indicizza il contenuto creato dopo l'attivazione della memoria locale",
      },
    },
    contentPolicy: {
      title: "Contenuto indicizzato",
      footer: "I messaggi dell'utente e dell'assistente sono indicizzati per impostazione predefinita. I dettagli sensibili del provider restano esclusi salvo attivazione esplicita.",
      userMessagesTitle: "Messaggi utente",
      userMessagesSubtitle: "Includi prompt e risposte scritti da te",
      assistantMessagesTitle: "Messaggi dell'assistente",
      assistantMessagesSubtitle: "Includi le risposte finali dell'assistente",
      reasoningTitle: "Ragionamento",
      reasoningSubtitle: "Includi i riepiloghi del ragionamento solo quando il daemon li supporta",
      toolSummariesTitle: "Riepiloghi degli strumenti",
      toolSummariesSubtitle: "Includi riepiloghi sanificati dell'attività degli strumenti",
      toolOutputsTitle: "Output grezzi degli strumenti",
      toolOutputsSubtitle: "Lascia disattivato salvo tu voglia includere intenzionalmente negli indici locali il testo grezzo degli output degli strumenti",
    },
    hints: {
        title: "Generazione hint memoria",
      footer:
        "Controlla come vengono generati i frammenti di riepilogo per la ricerca memoria leggera.",
      backend: {
        title: "Backend del riepilogatore",
        promptTitle: "Backend del riepilogatore",
        promptBody:
          "Inserisci un id backend di execution-run (es. claude, codex).",
      },
      model: {
        title: "Modello del riepilogatore",
        promptTitle: "Modello del riepilogatore",
        promptBody: "Inserisci un id modello da passare al backend.",
      },
      permissions: {
        triggerTitle: "Permessi del riepilogatore",
        options: {
          noToolsTitle: "Nessun tool (consigliata)",
          noToolsSubtitle: "Riepiloga solo testo",
          readOnlyTitle: "Sola lettura",
          readOnlySubtitle:
            "Consenti tool non mutanti quando supportati",
        },
      },
    },
    embeddings: {
      modelTitle: "Modello embeddings",
      promptBody: "Inserisci un id di modello transformers locale.",
      modelPlaceholder: "Xenova/all-MiniLM-L6-v2",
      ...memoryEmbeddingsTranslationExtension.embeddings,
      groupTitle: "Vettori semantici",
      provider: {
        ...memoryEmbeddingsTranslationExtension.embeddings.provider,
        title: "Fornitore",
      },
    },
    },

      subAgentGuidance: {
        ruleEditor: {
        header: {
          newRule: "Nuova regola",
          editRule: "Modifica regola",
        },
        enabled: {
          title: "Abilitato",
        },
        enabledState: {
          enabled: "Abilitato",
          disabled: "Disabilitato",
        },
        common: {
          noPreference: "Nessuna preferenza",
        },
        titleField: {
          label: "Titolo (opzionale)",
          placeholder: "es. lavoro UI",
        },
        descriptionField: {
          label: "Quando l’agente dovrebbe delegare?",
          placeholder: "Descrivi quando/come delegare…",
        },
        backendPicker: {
          title: "Backend di destinazione (opzionale)",
          searchPlaceholder: "Cerca backend",
          noPreference: {
            subtitle: "Lascia che l’agente scelga un backend.",
          },
        },
        modelPicker: {
          title: "Modello di destinazione (opzionale)",
          searchPlaceholder: "Cerca modelli",
          noPreference: {
            subtitle: "Lascia che il backend scelga un modello predefinito.",
          },
        },
        intent: {
          title: "Intento suggerito (opzionale)",
          noPreference: {
            subtitle: "Lascia che l’agente decida l’intento.",
          },
          options: {
            review: {
              title: "Revisione",
              subtitle: "Revisione codice / risultati.",
            },
            plan: {
              title: "Piano",
              subtitle: "Pianificazione / architettura.",
            },
            delegate: {
              title: "Delega",
              subtitle: "Delega / esecuzione.",
            },
          },
        },
          exampleToolCalls: {
            label: "Esempi di chiamate agli strumenti (opzionale, una per riga)",
            placeholder: "es. execution.run.start …",
          },
        },
        settings: {
          groupTitle: "Subagenti",
          disabled: {
            footer:
              "Execution runs è disabilitato. Abilita Execution Runs in Impostazioni → Funzionalità per usare la guida alla delega.",
            enableExecutionRuns: {
              title: "Abilita Execution Runs",
              subtitle: "Apri le impostazioni Funzionalità",
            },
          },
          footer:
            "Le regole vengono aggiunte al prompt di sistema, così l’agente principale sa quando e come preferisci avviare run di sub-agenti.",
          overview: {
            groupTitle: "Panoramica",
            footer:
              "Usa questa pagina per configurare la guida dei subagenti e aprire le impostazioni correlate di provider, backend e sessione.",
            explainerTitle: "Cosa controlla questa pagina",
            explainerSubtitle:
              "Guida alla delega per i subagenti, più collegamenti alle impostazioni dei subagenti specifiche del provider.",
            happierStatusTitle: "Subagenti",
            happierStatusEnabledSubtitle:
              "Abilitato. Puoi avviare subagenti dalle sessioni supportate.",
            happierStatusDisabledSubtitle:
              "Disabilitato. Apri Impostazioni → Funzionalità per abilitare i subagenti.",
          },
          related: {
            groupTitle: "Impostazioni correlate",
            footer:
              "L’avvio e il controllo dei subagenti dipendono anche dal comportamento della sessione, dai provider e dai backend configurati.",
            sessionTitle: "Comportamento sessione",
            sessionSubtitle:
              "Invio messaggi, gestione quando l’agente è occupato e comportamento di replay/ripresa.",
            providersTitle: "Provider",
            providersSubtitle:
              "Autenticazione, runtime e impostazioni agente specifici del provider.",
            backendsTitle: "Catalogo ACP",
            backendsSubtitle: "Backend configurati e obiettivi di avvio personalizzati.",
          },
          enableInjection: {
            title: "Istruzioni per le esecuzioni Happier",
            subtitle: "Disattivandole, il routing nativo prioritario e i meccanismi delle esecuzioni Happier vengono rimossi dai prompt di sistema degli agenti di coding.",
          },
          notifyParentOnCompletion: { title: 'Avvisa il genitore al termine delle esecuzioni', subtitle: 'Invia all’agente genitore un evento di completamento strutturato.' },
          characterBudget: {
            title: "Limite regole personalizzate",
            subtitle: ({ value }: { value: string }) => `${value} caratteri`,
            promptTitle: "Limite regole personalizzate",
            promptBody:
              "Numero massimo di caratteri per le regole di esecuzione personalizzate nel prompt di sistema.",
          },
          rules: {
            groupTitle: "Regole di guida",
            footerEnabled:
              "Tocca una regola per modificarla. L’agente le usa come indizi di delega.",
            footerDisabled: "Abilita l’iniezione per attivare le regole.",
            emptyTitle: "Nessuna regola",
            emptySubtitle: "Aggiungi una regola per guidare la delega.",
            addRuleTitle: "Aggiungi regola",
            addRuleSubtitle: "Crea una nuova regola di guida",
            untitled: "Regola senza titolo",
            descriptionFallback: "Descrivi quando delegare.",
            tapToEdit: "Tocca per modificare",
            meta: {
              target: ({ value }: { value: string }) => `Obiettivo: ${value}`,
              model: ({ value }: { value: string }) => `Modello: ${value}`,
              intent: ({ value }: { value: string }) => `Intento: ${value}`,
            },
          },
        preview: {
            title: "Anteprima",
            footer:
              "Questo è il testo (troncato) aggiunto al prompt di sistema.",
            systemPromptLabel: "Prompt di sistema (aggiunto)",
          },
          providers: {
            claude: {
              title: "Agenti del team Claude",
              footer:
                "Il comportamento dei subagenti specifico del provider resta gestito dalla schermata impostazioni del provider.",
              openTitle: "Opzioni subagenti Claude",
              openSubtitle:
                "Gestisci Agent Teams e altri comportamenti dei subagenti specifici di Claude.",
            },
          },
        },
      },

    settings: {
      title: "Impostazioni",

      // Main settings hub category groups
      profileAndAccount: 'Profilo e account',
      aiAndAgents: 'IA e agenti',
      sessionsBehavior: 'Sessioni e comportamento',
      general: 'Generale',
      filesAndSourceControl: 'File e controllo sorgente',
      system: 'Sistema',

      // Renamed / promoted items
      sessions: 'Sessioni',
      transcript: 'Trascrizione',
      transcriptSubtitle: 'Ragionamento, rendering degli strumenti e visualizzazione del codice',
      permissions: 'Permessi',
      permissionsSubtitle: 'Modalità permessi e comportamento delle approvazioni',
      filesSourceControl: 'File e controllo sorgente',
      filesSourceControlSubtitle: 'Editor, diff e integrazione con il controllo sorgente',
      workspaces: 'Workspace',
      workspacesSubtitle: 'Gestisci workspace collegati, posizioni e checkout',

      connectedAccounts: "Account collegati",
    connectedAccountsDisabled: "I servizi connessi sono disabilitati.",
    connectAccount: "Collega account",
    github: "GitHub",
    machines: "Macchine",
    features: "Funzionalità",
    social: "Social (amici)",
    account: "Account utente",
    accountSubtitle: "Gestisci i dettagli del tuo account",
    addYourPhone: "Aggiungi il tuo telefono",
    addYourPhoneSubtitle: "Mostra un codice QR per accedere sul tuo telefono",
    addMachine: "Aggiungi una macchina",
    machineSetupCurrentMachineTitle: "Questo computer",
    machineSetupCurrentMachineSubtitle: "Configura Happier direttamente su questo dispositivo",
    machineSetupAdoptExistingTitle: "Adotta installazione esistente",
    machineSetupAdoptExistingSubtitle: "Usa una configurazione esistente di daemon/servizio su questo computer",
    machineSetupAdoptExistingProgressTitle: "Verifica installazione esistente",
    machineSetupAdoptExistingNotReady: "Nessuna installazione pronta trovata. Avvia la configurazione su questo computer.",
    machineSetupSshMachineTitle: "Macchina remota via SSH",
    machineSetupSshMachineSubtitle: "Collega un dev box, una VM o un server tramite SSH",
    machineSetupStagesTitle: "Cosa succede",
    machineSetupStageConnect: "Connetti e verifica l’accesso",
    machineSetupStageInstall: "Installa Happier e associa la macchina",
    machineSetupStageFinish: "Completa la configurazione nel terminale integrato",
    machineSetupComingSoon: "L’avvio della macchina arriverà presto.",
    machineSetupTaskWaitingForInput: "In attesa di input",
    machineSetupRemoteSshTargetLabel: "Destinazione SSH",
    machineSetupRemoteSshAgentAuthLabel: "Usa l’agente SSH",
    machineSetupRemoteSshKeyFileAuthLabel: "Usa il file di identità",
    machineSetupRemoteSshIdentityFileLabel: "Percorso del file di identità",
    machineSetupRemoteRelayRuntimeLabel: "Installa anche il runtime Relay sulla macchina remota",
    machineSetupRemoteRelayRuntimeTitle: "Runtime Relay remoto",
    machineSetupRemoteRelayRuntimeReadyTitle: "Pronto sulla macchina remota",
    machineSetupRemoteRelayRuntimeReadySubtitle: "Il runtime Relay è stato installato durante la configurazione SSH. Usa l’URL del Relay remoto per i passaggi di rete successivi su quella macchina.",
    machineSetupRemoteRelayRuntimeUrlTitle: "URL del Relay remoto",
    machineSetupRemoteRelayKeepCurrentTitle: "Mantieni il Relay attuale",
    machineSetupRemoteRelayKeepCurrentSubtitle: "Salva questo URL del Relay senza cambiare.",
    machineSetupRemoteRelaySwitchTitle: "Passa a questo Relay",
    machineSetupRemoteRelaySwitchSubtitle: "Passa ora e continua la configurazione con il nuovo Relay.",
    machineSetupRemoteRelaySwitchConfirmTitle: "Passare a questo Relay?",
    machineSetupRemoteRelaySwitchConfirmBody: ({ relayUrl }: { relayUrl: string }) =>
      `Passare Happier a ${relayUrl} e continuare la configurazione?`,
    machineSetupRemotePromptTrustAction: "Considera affidabile la chiave host",
    machineSetupRemotePromptReplaceAction: "Sostituisci la chiave salvata",
    machineSetupRemotePromptApproveAction: "Approva associazione",
    localRelayRuntime: {
      title: 'Runtime locale del Relay',
      statusTitle: 'Stato',
      statusChecking: 'Verifica del runtime locale del Relay in corso',
      statusNotInstalled: 'Non ancora installato su questo computer',
      statusStopped: 'Installato, ma al momento non è in esecuzione',
      statusRunningHealthy: 'In esecuzione e risponde normalmente',
      statusRunningNeedsAttention: 'In esecuzione, ma i controlli di salute richiedono attenzione',
      versionTitle: 'Versione installata',
      relayUrlTitle: 'URL locale del Relay',
      installOrUpdateAction: 'Installa o aggiorna il runtime del Relay',
      startAction: 'Avvia il runtime del Relay',
      stopAction: 'Arresta il runtime del Relay',
      refreshAction: 'Aggiorna lo stato del Relay',
      footer: 'Gestisci il Relay self-hosted che gira su questo computer prima di connettere altri dispositivi.',
      progressTitle: 'Aggiornamento del runtime locale del Relay',
      progressStepInspect: 'Esamina il runtime locale del Relay',
      progressStepHealth: 'Controlla lo stato del Relay',
      progressStepInstall: 'Installa il runtime del Relay',
      progressStepStart: 'Avvia il runtime del Relay',
      progressStepStop: 'Arresta il runtime del Relay',
    },
    localTailscale: {
      title: 'Accesso privato con Tailscale',
      statusTitle: 'Stato',
      statusUnavailable: 'Prima avvia il runtime locale del Relay',
      statusIdle: 'Non ancora attivato',
      statusWorking: 'Configurazione dell’accesso privato sicuro in corso',
      statusReady: 'Pronto per essere usato dagli altri dispositivi del tailnet',
      statusInstallRequired: 'Installa Tailscale per continuare',
      statusLoginRequired: 'Accedi a Tailscale per continuare',
      statusNeedsApproval: 'In attesa dell’approvazione di Tailscale',
      shareableUrlTitle: 'URL privato condivisibile',
      approvalTitle: 'Approvazione richiesta',
      approvalSubtitle: 'Completa il flusso di approvazione di Tailscale, poi torna qui.',
      installTitle: 'Installazione richiesta',
      installSubtitle: 'Installa Tailscale, poi torna qui.',
      loginTitle: 'Accesso richiesto',
      loginSubtitle: 'Completa l’accesso a Tailscale, poi torna qui.',
      enableAction: 'Abilita l’accesso privato con Tailscale',
      refreshAction: 'Ricontrolla l’accesso privato',
      openApprovalAction: 'Apri l’approvazione di Tailscale',
      openInstallAction: 'Apri il download di Tailscale',
      openLoginAction: 'Apri l’accesso a Tailscale',
      footer: 'Questo mantiene l’accesso privato all’interno del tailnet. Anche il tuo telefono o un altro computer devono unirsi allo stesso tailnet.',
      progressTitle: 'Configurazione dell’accesso sicuro con Tailscale in corso',
      progressStepDetect: 'Controlla la disponibilità di Tailscale',
      progressStepInstall: 'Installa Tailscale',
      progressStepLogin: 'Accedi a Tailscale',
      progressStepServeEnable: 'Abilita l’accesso privato al Relay',
      progressStepVerifyUrl: 'Verifica l’URL condivisibile',
    },
    systemTaskStepPrepare: "Prepara l'attività",
    systemTaskStepInstallRuntime: "Installa il runtime",
    systemTaskStepFinish: "Completa la configurazione",
    systemTaskCurrentStepLabel: "Passaggio corrente",
    systemTaskLatestUpdateLabel: "Ultimo aggiornamento",
    systemTaskBridgeUnavailable: "Le attività di sistema non sono ancora disponibili in questa build.",
    desktopSetupHelperMissing: "Happier Desktop non trova lo strumento di configurazione incluso (hsetup). Apri l’app installata. Se il problema persiste, esegui di nuovo il programma di installazione ufficiale.",
    systemTaskStartFailed: "Impossibile avviare l’attività di sistema.",
    appearance: "Aspetto",
    appearanceSubtitle: "Personalizza l'aspetto dell'app",
      voiceAssistant: "Assistente vocale",
      voiceAssistantSubtitle: "Configura le preferenze vocali",
      memorySearch: "Ricerca memoria locale",
      memorySearchSubtitle: "Cerca nelle conversazioni passate (sul dispositivo)",
      notifications: "Notifiche",
      notificationsSubtitle: "Preferenze notifiche push",
      attachments: "Allegati",
      attachmentsSubtitle: "Preferenze caricamento file",
      sourceControl: "Controllo di versione",
      sourceControlSubtitle: "Strategia di commit e comportamento del backend",
      automations: "Automazioni",
      automationsSubtitle: "Gestisci sessioni pianificate e run ricorrenti",
      executionRunsSubtitle: "Esecuzioni su più macchine",
      connectedServices: "Servizi connessi",
      connectedServicesSubtitle: "Abbonamenti Claude/Codex e profili OAuth",
      channelBridges: "Ponti di canale",
      channelBridgesSubtitle: "Collega chat esterne (Telegram) alle sessioni",
      featuresTitle: "Funzionalità",
      featuresSubtitle: "Abilita o disabilita le funzionalità dell'app",
      pets: "Mascotte",
      petsSubtitle: "Scegli Blink e le mascotte compagne del dispositivo",
    developer: "Sviluppatore",
    developerTools: "Strumenti sviluppatore",
    about: "Informazioni",
    actionsSettingsAboutSubtitle:
      "Abilita o disabilita le azioni globalmente, per superficie (UI/voce/MCP) e per posizionamento (dove compaiono nell’interfaccia). Le azioni disabilitate vengono bloccate in modo sicuro a runtime.",
    aboutFooter:
      "Happier Coder è un client mobile per Codex e Claude Code. Usa la crittografia end-to-end per impostazione predefinita, con ripristino dell'account sugli altri tuoi dispositivi. Non affiliato con Anthropic.",
    whatsNew: "Novità",
    whatsNewSubtitle: "Scopri gli ultimi aggiornamenti e miglioramenti",
    reportIssue: "Segnala un problema",
    privacyPolicy: "Informativa sulla privacy",
    termsOfService: "Termini di servizio",
    rateUs: "Valuta Happier",
    rateUsSubtitle: "Se l'app ti piace, una valutazione rapida ci aiuta molto",
    eula: "EULA",
    scanQrCodeToAuthenticate: "Scansiona il codice QR per connettere il terminale",
    githubConnected: ({ login }: { login: string }) =>
      `Connesso come @${login}`,
    connectGithubAccount: "Collega il tuo account GitHub",
    claudeAuthSuccess: "Connesso a Claude con successo",
    exchangingTokens: "Scambio dei token...",
    usage: "Utilizzo",
    usageSubtitle: "Vedi il tuo utilizzo API e i costi",
    profiles: "Profili",
    profilesSubtitle:
      "Gestisci i profili delle variabili ambiente per le sessioni",
    secrets: "Segreti",
    secretsSubtitle:
      "Gestisci i segreti salvati (non verranno più mostrati dopo l’inserimento)",
    terminal: "Terminale",
    session: "Sessione",
    sessionSubtitleTmuxEnabled: "Tmux abilitato",
    sessionSubtitleMessageSendingAndTmux: "Invio messaggi e tmux",
        actionsSubtitle: "Scegli dove compare ogni azione nell’app, nella voce e nelle integrazioni.",
    prompts: "Prompt e skill",
    promptsSubtitle: "Libreria prompt, template e stack",
    servers: "Relay",
    serversSubtitle: "Relay salvati, gruppi e impostazioni predefinite",
		    systemStatus: "Stato del sistema",
		    systemStatusSubtitle: "Relay, account, macchine, daemon",
		    mcpServers: "Server MCP",
		    mcpServersSubtitle: "Gestisci server MCP e associazioni",
		    mcpServersComingSoon: "Le impostazioni dei server MCP arriveranno presto.",
		    mcpServersStrictMode: "Modalità rigorosa",
		    mcpServersStrictModeSubtitle: "Blocca tutto quando le impostazioni del server MCP non sono valide.",
		    mcpServersCatalogTitle: "Catalogo",
		    mcpServersUnnamed: "Server senza nome",
		    mcpServersEmptyTitle: "Nessun server MCP",
		    mcpServersEmptySubtitle: "Aggiungi server MCP per usarli nelle sessioni.",
		    mcpServersAddServer: "Aggiungi server",
		    mcpServersAddServerSubtitle: "Crea una nuova voce server MCP",
		    mcpServersEditorTitle: "Server MCP",
		    mcpServersPickSecretTitle: "Scegli un segreto",
		    mcpServersPickSecretNoneSubtitle: "Nessun segreto selezionato",
		    mcpServersEditorBasics: "Base",
		    mcpServersEditorStdio: "Input/output standard",
		    mcpServersEditorRemote: "Remoto",
		    mcpServersEditorBindings: "Associazioni",
		    mcpServersFieldName: "Nome",
		    mcpServersFieldTitle: "Titolo",
		    mcpServersFieldTitlePlaceholder: "Titolo facoltativo da visualizzare",
		    mcpServersFieldTransport: "Trasporto",
		    mcpServersFieldCommand: "Comando",
		    mcpServersFieldArgs: "Argomenti",
		    mcpServersFieldUrl: "URL",
		    mcpServersBindingTitle: "Associazione",
		    mcpServersBindingEnabled: "Abilitata",
		    mcpServersBindingEnabledSubtitle: "Attiva o disattiva questa associazione",
		    mcpServersBindingTarget: "Destinazione",
		    mcpServersBindingTargetSubtitle: "Dove questo server è disponibile",
		    mcpServersBindingMachine: "Macchina",
		    mcpServersBindingMachineSubtitle: "Seleziona una macchina",
		    mcpServersBindingDeleteSubtitle: "Rimuovi questa associazione",
		    mcpServersBindingTargetAllMachines: "Tutte le macchine",
		    mcpServersBindingTargetMachine: ({ machine }: { machine: string }) => `Macchina: ${machine}`,
		    mcpServersBindingTargetWorkspace: ({ machine, path }: { machine: string; path: string }) =>
		      `Workspace collegato: ${machine} • ${path}`,
		    mcpServersBindingTargetAllMachinesSubtitle: "Abilita su ogni macchina",
		    mcpServersBindingTargetMachineTitle: "Macchina",
		    mcpServersBindingTargetMachineSubtitle: "Abilita su una sola macchina",
		    mcpServersBindingTargetWorkspaceTitle: "Area di lavoro",
		    mcpServersBindingTargetWorkspaceSubtitle: "Abilita solo per uno specifico percorso workspace",
		    mcpServersValidationFailed: "Le impostazioni del server MCP non sono valide.",
		    mcpServersServerNotFound: "Server non trovato.",
		    mcpServersBindingsEmptyTitle: "Nessuna associazione",
		    mcpServersBindingsEmptySubtitle: "Aggiungi un’associazione per usare questo server.",
		    mcpServersAddBinding: "Aggiungi associazione",
		    mcpServersAddBindingSubtitle: "Abilita questo server per macchine o workspace",
		    mcpServersSaveDisabledSubtitle: "Nessuna modifica da salvare.",
			    mcpServersDeleteTitle: "Eliminare il server MCP?",
			    mcpServersDeleteConfirm: ({ name }: { name: string }) => `Eliminare "${name}"?`,
			    mcpServersDeleteSubtitle: "Rimuovi questo server dal catalogo",
			    mcpServersNoMachineSelected: "Nessuna macchina selezionata",
			    mcpServersDetectedTitle: "Rilevati dalle configurazioni dei provider",
			    mcpServersDetectedMachineTitle: "Macchina",
			    mcpServersDetectedRefreshTitle: "Aggiorna server rilevati",
			    mcpServersDetectedRefreshSubtitle: "Analizza i file di configurazione dei provider su questa macchina",
			    mcpServersDetectedWarningsTitle: "Avvisi di rilevamento",
			    mcpServersDetectedEmptyTitle: "Nessun server MCP rilevato",
			    mcpServersDetectedEmptySubtitle: "Tocca aggiorna per analizzare le configurazioni di Claude/Codex/OpenCode.",
			    mcpServersImportTitle: "Importare il server MCP?",
			    mcpServersImportConfirm: ({ provider, name }: { provider: string; name: string }) =>
			      `Importare "${name}" da ${provider}?`,
			    mcpServersImportAction: "Importa",
			    mcpServersBindingSummaryAllMachines: "Tutte le macchine",
			    mcpServersBindingSummaryMachines: ({ count }: { count: number }) =>
			      `${count} ${plural({ count, singular: "macchina", plural: "macchine" })}`,
			    mcpServersBindingSummaryWorkspaces: ({ count }: { count: number }) =>
			      `${count} ${plural({ count, singular: "workspace", plural: "workspace" })}`,
			    mcpServersBindingSummaryNone: "Non associato",
			    mcpServersPickWorkspaceTitle: "Scegli la radice del workspace",
			    mcpServersBindingWorkspaceRootTitle: "Radice del workspace",
			    mcpServersBindingOverridesTitle: "Sovrascritture",
			    mcpServersBindingOverridesNone: "Nessuna sovrascrittura",
			    mcpServersBindingOverridesCount: ({ count }: { count: number }) =>
			      `${count} ${plural({ count, singular: "sovrascrittura", plural: "sovrascritture" })}`,
			    mcpServersEditorEnv: "Ambiente",
			    mcpServersEnvAdd: "Aggiungi variabile d’ambiente",
			    mcpServersEnvAddSubtitle: "Imposta le variabili d’ambiente per questo server",
			    mcpServersEnvEmptyTitle: "Nessuna variabile d’ambiente",
			    mcpServersEnvEmptySubtitle: "Aggiungi variabili d’ambiente o usa i segreti salvati.",
			    mcpServersEditorHeaders: "Header",
			    mcpServersHeadersAdd: "Aggiungi header",
			    mcpServersHeadersAddSubtitle: "Imposta gli header HTTP/SSE per questo server",
			    mcpServersHeadersEmptyTitle: "Nessun header",
			    mcpServersHeadersEmptySubtitle: "Aggiungi header se il server richiede autenticazione.",
			    mcpServersEnvEditorTitle: "Modifica variabile d’ambiente",
			    mcpServersHeadersEditorTitle: "Modifica header",
			    mcpServersEnvKeyLabel: "Nome variabile d’ambiente",
			    mcpServersEnvKeyPlaceholder: "API_KEY",
			    mcpServersHeaderKeyLabel: "Nome header",
			    mcpServersHeaderKeyPlaceholder: "Authorization",
			    mcpServersValueSourceTitle: "Origine valore",
			    mcpServersArgsPlaceholder: "--flag\nvalue",
			    mcpServersValueSourceLiteral: "Letterale",
			    mcpServersValueSourceLiteralSubtitle: "Memorizza un valore (supporta template ${VAR})",
			    mcpServersValueSourceSavedSecret: "Segreto salvato",
			    mcpServersValueSourceSavedSecretNamed: ({ name }: { name: string }) => `Segreto salvato: ${name}`,
			    mcpServersValueSourceSavedSecretSubtitle: "Fai riferimento a un segreto salvato",
			    mcpServersValueLiteralLabel: "Valore",
			    mcpServersValueLiteralPlaceholder: "Valore o ${ENV_VAR}",
			    mcpServersValueSecretLabel: "Segreto salvato",
			    mcpServersValueSecretSelect: "Seleziona segreto",
			    mcpServersValueSecretSelectSubtitle: "Scegli un segreto salvato",
			    mcpServersKeyInvalid: "La chiave non è valida.",
			    mcpServersKeyAlreadyExists: "La chiave esiste già.",
			    mcpServersOverridesStdioTitle: "Sovrascritture Stdio",
			    mcpServersOverridesCommandTitle: "Sovrascrivi comando",
			    mcpServersOverridesCommandSubtitle: "Usa un comando diverso per questa associazione",
			    mcpServersOverridesArgsTitle: "Sovrascrivi argomenti",
			    mcpServersOverridesArgsSubtitle: "Usa argomenti diversi per questa associazione (vuoto = nessun argomento)",
			    mcpServersOverridesRemoteTitle: "Sovrascritture remote",
			    mcpServersOverridesUrlTitle: "Sovrascrivi URL",
			    mcpServersOverridesUrlSubtitle: "Usa un URL diverso per questa associazione",
			    mcpServersOverridesEnvPatchTitle: "Patch env",
			    mcpServersOverridesEnvPatchEmptyTitle: "Nessuna sovrascrittura env",
			    mcpServersOverridesEnvPatchEmptySubtitle: "Aggiungi sovrascritture o eliminazioni per le variabili d’ambiente.",
			    mcpServersOverridesHeadersPatchTitle: "Patch header",
			    mcpServersOverridesHeadersPatchEmptyTitle: "Nessuna sovrascrittura header",
			    mcpServersOverridesHeadersPatchEmptySubtitle: "Aggiungi sovrascritture o eliminazioni per gli header.",
			    mcpServersOverridesDeleteValue: "Elimina questa chiave per questa associazione",
			    mcpServersOverridesEnvPatchAddTitle: "Aggiungi sovrascrittura env",
			    mcpServersOverridesEnvPatchAddSubtitle: "Imposta o sovrascrivi una variabile d’ambiente per questa associazione",
			    mcpServersOverridesEnvPatchDeleteTitle: "Elimina chiave env",
			    mcpServersOverridesEnvPatchDeleteSubtitle: "Rimuovi una variabile d’ambiente per questa associazione",
			    mcpServersOverridesHeadersPatchAddTitle: "Aggiungi sovrascrittura header",
			    mcpServersOverridesHeadersPatchAddSubtitle: "Imposta o sovrascrivi un header per questa associazione",
			    mcpServersOverridesHeadersPatchDeleteTitle: "Elimina chiave header",
			    mcpServersOverridesHeadersPatchDeleteSubtitle: "Rimuovi un header per questa associazione",
			    mcpServersOverridesDeleteEnvTitle: "Elimina chiave env",
			    mcpServersOverridesDeleteEnvPrompt: "Inserisci il nome della variabile d’ambiente da eliminare per questa associazione.",
			    mcpServersOverridesDeleteHeaderTitle: "Elimina chiave header",
			    mcpServersOverridesDeleteHeaderPrompt: "Inserisci il nome dell’header da eliminare per questa associazione.",
			    mcpServersOverridesCommandRequired: "La sovrascrittura del comando è abilitata ma vuota.",
			    mcpServersOverridesUrlRequired: "La sovrascrittura dell’URL è abilitata ma vuota.",
			    mcpServersTestTitle: "Verifica",
			    mcpServersTestFooter: "Viene eseguito sulla macchina selezionata. I segreti non sono mostrati nei risultati.",
			    mcpServersTestMachineTitle: "Prova su macchina",
			    mcpServersTestBindingTitle: "Usa associazione",
			    mcpServersTestNoBinding: "Nessuna associazione",
			    mcpServersTestNoBindingSubtitle: "Prova senza sovrascritture dell’associazione",
			    mcpServersTestDirectoryTitle: "Directory di lavoro",
			    mcpServersTestDirectorySubtitle: "Tocca per impostare una directory",
			    mcpServersTestDirectoryPrompt: "Inserisci la directory di lavoro per il test.",
			    mcpServersTestRunTitle: "Prova server",
			    mcpServersTestRunSubtitle: "Connetti ed elenca gli strumenti",
			    mcpServersTestResultOkTitle: "Test riuscito",
			    mcpServersTestResultOkSubtitle: ({
			      toolCount,
			      durationMs,
			    }: {
			      toolCount: number;
			      durationMs: number;
			    }) => `${toolCount} strumenti · ${durationMs}ms`,
			    mcpServersTestResultErrorTitle: "Test non riuscito",
        ...mcpServersUxTranslationExtension,
        ...acpCatalogTranslationExtension.settings,

			    // Dynamic settings messages
			    accountConnected: ({ service }: { service: string }) =>
			      `Account ${service} collegato`,
    machineStatus: ({
      name,
      status,
    }: {
      name: string;
      status: "online" | "offline";
    }) => `${name} è ${status === "online" ? "online" : "offline"}`,
  featureToggled: ({
      feature,
      enabled,
    }: {
      feature: string;
      enabled: boolean;
    }) => `${feature} ${enabled ? "abilitata" : "disabilitata"}`,
  },

  systemStatus: {
    sections: {
      application: "Applicazione",
      updates: "Aggiornamenti",
      appHealth: "Salute app e sincronizzazione",
      currentServer: "Relay attuale",
      identity: "Identità autenticata",
      configuredServers: "Relay configurati",
      machinesActiveServer: "Macchine (relay attivo)",
      machinesOtherServer: ({ server }: { server: string }) => `Macchine (${server})`,
      actions: "Azioni",
    },
    application: {
      appVersion: "Versione app",
      nativeVersion: "Versione nativa",
      buildNumber: "Numero build",
      applicationId: "ID applicazione",
      updateChannel: "Canale aggiornamenti",
      updateId: "ID aggiornamento corrente",
      runtimeVersion: "Versione runtime",
      updateCreatedAt: "Data aggiornamento corrente",
      launchSource: "Origine avvio",
      launchSourceEmbedded: "Binario nativo integrato",
      launchSourceOta: "Aggiornamento OTA scaricato",
      launchSourceUnknown: "Sconosciuto",
    },
    updates: {
      otaStatus: "Stato OTA",
      lastChecked: "Ultimo controllo",
      openStore: "Apri aggiornamento store",
      available: "Disponibile",
      checkNow: "Controlla ora",
      checkNowSubtitle: "Controlla manualmente se esiste un OTA più recente sul canale corrente.",
      applyNow: "Applica aggiornamento ora",
      disabled: "Disabilitato",
      applying: "Applicazione aggiornamento",
      readyToApply: "Pronto da applicare",
      downloading: "Download in corso",
      downloadingProgress: ({ progress }: { progress: string }) => `Download in corso (${progress})`,
      checking: "Controllo in corso",
      error: "Errore",
      upToDate: "Aggiornato",
      unknown: "Sconosciuto",
    },
    ui: {
      dataReady: "Dati pronti",
      realtime: "Tempo reale",
      socket: "Socket (WebSocket)",
      socketLastError: ({ error }: { error: string }) => `Ultimo errore: ${error}`,
      lastSync: "Ultima sincronizzazione",
    },
    server: {
      activeServer: "Relay attivo",
    },
    identity: {
      accountId: "ID account",
      username: "Nome utente",
    },
    servers: {
      noneConfigured: "Nessun relay configurato",
      active: "Attivo",
    },
    machines: {
      none: "Nessuna macchina",
      status: ({ status }: { status: string }) => `Stato: ${status}`,
    },
    machine: {
      unknownHost: "Macchina sconosciuta",
      online: "In linea",
      offline: "Non in linea",
      fetchDoctorSnapshot: {
        loading: "Recupero relay/account del daemon…",
        invalid: "Impossibile leggere lo snapshot doctor dalla macchina",
      },
      daemonAttributionUnknown: "Relay/account del daemon: sconosciuto",
      daemonAttribution: ({ serverUrl, accountId }: { serverUrl: string; accountId: string }) =>
        `Demone: ${serverUrl} • ${accountId}`,
      daemonAttributionAge: ({ age }: { age: string }) => `Ultimo controllo: ${age}`,
      cliVersionBullet: ({ version }: { version: string }) => ` • v${version}`,
    },
    mismatch: "Incongruenza",
    time: {
      secondsAgo: ({ count }: { count: number }) => `${count}s fa`,
      minutesAgo: ({ count }: { count: number }) => `${count}m fa`,
      hoursAgo: ({ count }: { count: number }) => `${count}h fa`,
      daysAgo: ({ count }: { count: number }) => `${count}g fa`,
    },
    actions: {
      runDiagnosis: "Esegui diagnosi",
      runDiagnosisSubtitle: "Rileva mismatch di relay/account/daemon",
      refreshMachineAttribution: "Aggiorna attribuzione daemon",
      refreshMachineAttributionSubtitle: "Recupera relay/account del daemon per alcune macchine online",
      copyJson: "Copia JSON Stato del sistema",
      copyJsonSubtitle: "Condividi uno snapshot redatto per il supporto",
    },
  },

  diagnosis: {
    title: "Diagnosi",
    sections: {
      overview: "Panoramica",
      actions: "Azioni",
      pasteDoctorJson: "Incolla doctor JSON del CLI",
      machineRuns: "Esecuzioni sulle macchine",
      serverProbe: "Probe server",
      findings: "Risultati",
    },
    overview: {
      activeServer: "Relay attivo",
      account: "Account utente",
      onlineMachines: "Macchine online (server attivo)",
      cachedAttribution: ({ count }: { count: number }) => `${count} snapshot doctor in cache disponibili`,
    },
    actions: {
      run: "Esegui diagnosi",
      runSubtitle: "Controlla server, account, macchine e targeting del daemon",
      copyReport: "Copia report di diagnosi",
      copyReportSubtitle: "Copia un report JSON redatto per il supporto",
    },
    pasteDoctorJson: {
      footer: "Suggerimento: esegui `happier doctor --json` sul computer e incollalo qui.",
      placeholder: '{ "capturedAt": "...", ... }',
      parse: "Valida JSON incollato",
      ok: "Il doctor JSON incollato sembra valido.",
      helper: "Opzionale: incolla doctor JSON per diagnosticare mismatch quando la macchina non è raggiungibile.",
      error: ({ error }: { error: string }) => `Doctor JSON non valido: ${error}`,
    },
    machine: {
      invalidDoctorSnapshot: "La macchina ha restituito uno snapshot doctor non valido",
    },
    machineRuns: {
      none: "Nessuna macchina online disponibile",
      idle: "Inattivo",
      loading: "In esecuzione…",
      ready: "Pronto",
      error: "Errore",
    },
    serverProbe: {
      title: "Diagnostica server",
      httpError: ({ status }: { status: string }) => `HTTP ${status}`,
    },
    findings: {
      notRun: "Esegui la diagnosi per vedere i risultati",
      notRunSubtitle: "Esegue controlli sicuri e redatti (nessun log a meno che non includi diagnostica in un bug report).",
      none: "Nessun problema rilevato",
      noneSubtitle: "Se il problema persiste, invia un bug report con diagnostica.",
      code: ({ code }: { code: string }) => `Codice: ${code}`,
      generic: {
        subtitle: ({ code }: { code: string }) => `Dettagli per ${code}`,
        steps: {
          reportIssue: "Invia un bug report e includi questo report di diagnosi.",
        },
      },
      serverMismatch: {
        title: "Mismatch server (UI vs daemon)",
        subtitle: ({ ui, machine }: { ui: string; machine: string }) => `UI: ${ui} • Demone: ${machine}`,
        steps: {
          chooseAccount: "Decidi quale server/account vuoi usare.",
          switchUiServer: "Allinea UI e daemon allo stesso server.",
          restartDaemon: "Riavvia il daemon puntando al server corretto e riprova.",
        },
      },
      serverMismatchPasted: {
        title: "Mismatch server (UI vs doctor incollato)",
        subtitle: ({ ui, pasted }: { ui: string; pasted: string }) => `UI: ${ui} • Incollato: ${pasted}`,
      },
      settingsMismatch: {
        title: "Mismatch tra settings del CLI e server risolto",
        subtitle: ({ settings, resolved }: { settings: string; resolved: string }) => `settings.json: ${settings} • risolto: ${resolved}`,
      },
      accountMismatch: {
        title: "L’app e la CLI usano account diversi",
        subtitle: ({ ui, machine }: { ui: string; machine: string }) => `App: ${ui} • CLI: ${machine}`,
        steps: {
          signInSameAccount: "Assicurati che UI e CLI usino lo stesso account sullo stesso server.",
          cliReauth: "Nel CLI: disconnettiti e autentica di nuovo sul server corretto.",
        },
      },
      machineMissingAccount: {
        title: "La macchina non ha informazioni sull’account",
      },
      noOnlineMachines: {
        title: "Nessuna macchina online",
        steps: {
          startDaemon: "Avvia il daemon (e assicurati che rimanga in esecuzione).",
          checkNetwork: "Controlla la rete e riprova.",
        },
      },
      serverDiagnosticsDisabled: {
        title: "Diagnostica server disabilitata",
        steps: {
          ok: "È normale se il tuo server ha la diagnostica disabilitata.",
        },
      },
      serverAuthError: {
        title: "Errore di autenticazione server (401)",
      },
      serverUnreachable: {
        title: "Server non raggiungibile",
        steps: {
          checkServerUrl: "Verifica l’URL del server e la connettività di rete.",
          tryAgain: "Riprova tra un momento.",
        },
      },
      serverHttpError: {
        title: "Errore HTTP diagnostica server",
        subtitle: ({ status }: { status: string }) => `Il server ha risposto con ${status}`,
      },
      activeServerNotInProfiles: {
        title: "Server attivo non presente nei profili salvati",
      },
      multipleServers: {
        title: "Rilevati più server tra le macchine",
      },
    },
  },

  connectedServices: {
    accountStatusConsent: {
      sectionTitle: "Stato dell’account",
      toggleTitle: "Leggi l’utilizzo dell’account",
      toggleSubtitle: "Legge i limiti di utilizzo e lo stato di verifica degli account di questo servizio. I pool lo attivano per i loro membri.",
      toggleSubtitleDefaultOn: "Mostra la quota e gli orari di reset degli account di questo servizio.",
      noticeTitle: "Informazioni sullo stato dell’account",
      noticeBody: "Legge l’utilizzo dal servizio account di Google. Google non supporta ufficialmente l’accesso di terze parti a questi servizi; l’attivazione è a tua discrezione.",
      devinNoticeBody: "Invia la credenziale di accesso della CLI Devin al servizio account di Devin per leggere i limiti di utilizzo.",
      learnMore: "Scopri di più",
    },
    importAccounts: {
        unknownResult: "Il risultato dell’importazione è sconosciuto. Aggiorna l’elenco degli account e verifica questo profilo prima di riprovare.",
        title: "Importa un accesso esistente",
        failed: "Impossibile importare l’accesso. Verifica di aver effettuato l’accesso sul computer selezionato, poi riprova.",
        actionDescription: "Copia un accesso da una delle tue macchine",
        description: "Copia l’accesso nel profilo crittografato. I token di rinnovo condivisi possono cambiare e l’app locale potrebbe richiedere un nuovo accesso.",
        unsupported: "Importazione non disponibile. Scegli un’altra macchina o aggiorna la sua CLI.",
        credentialsUnavailable: "Nessun accesso utilizzabile. Accedi nell’app locale e riprova.",
        profileConflict: "Il profilo appartiene a un altro account o è cambiato durante l’importazione. Scegli un nuovo nome.",
        reauthorizationRequired: "Accedi di nuovo nell’app locale e riprova.",
        imported: "Accesso importato",
        refreshFailed: "L’accesso è stato importato, ma l’elenco degli account non si è aggiornato. Riapri i servizi connessi.",
    },
      subscription: {
          title: "Abbonamento",
          currentPeriod: "Periodo attuale",
          renewal: "Rinnovo",
          renewalOn: "Attivo",
          renewalOff: "Disattivo",
          active: "Attivo",
          renews: ({ date }: { date: string }) => `Si rinnova il ${date}`,
          ends: ({ date }: { date: string }) => `Termina il ${date}`,
          renewsInDays: ({ days }: { days: number }) => `Si rinnova tra ${days} ${days === 1 ? 'giorno' : 'giorni'}`,
          endsInDays: ({ days }: { days: number }) => `Termina tra ${days} ${days === 1 ? 'giorno' : 'giorni'}`,
          periodEnds: ({ date }: { date: string }) => `Il periodo attuale termina il ${date}`,
          period: ({ start, end }: { start: string; end: string }) => `${start} – ${end}`,
          periodStarted: ({ date }: { date: string }) => `Iniziato il ${date}`,
          accessUntil: ({ date }: { date: string }) => `Accesso disponibile fino al ${date}`,
          checked: ({ time }: { time: string }) => `Verificato alle ${time}`,
          lastKnown: ({ summary }: { summary: string }) => `Ultime informazioni: ${summary}`,
          unavailable: "Dettagli dell’abbonamento non disponibili",
          refreshFailed: "Impossibile aggiornare i dettagli dell’abbonamento. Vengono mostrate le ultime informazioni note.",
          outdated: "I dettagli dell’abbonamento potrebbero non essere aggiornati.",
          none: "Nessun abbonamento",
      },
    fallbackName: "Servizio connesso",
    serviceNames: {
      claudeSubscription: "Abbonamento Claude",
      openaiCodex: "Codex di OpenAI",
      openai: "Chiave API OpenAI",
      anthropic: "Chiave API Anthropic",
      gemini: "Gemini di Google",
      antigravity: 'Google Antigravity',
      github: "GitHub",
    },
    title: "Servizi connessi",
    authChip: {
      label: "Autenticazione",
      labelWithCount: ({ count }: { count: number }) => `Autenticazione: ${count}`,
      nativeLabel: "Auth CLI",
      connectedCountLabel: ({ count }: { count: number }) => `${count} connessi`,
    },
    authSwitch: {
      activeTurnDisabled:
        "Completa o interrompi il turno corrente prima di cambiare autenticazione.",
      readOnlyDisabled:
        "Ti serve l'accesso in modifica per cambiare autenticazione.",
      switchFailed: "Impossibile cambiare l'autenticazione per questa sessione.",
            errors: {
                groupGenerationConflict: 'Il Pool di account è cambiato prima del completamento del cambio. Aggiorna l’elenco degli account e riprova.',
                providerStateSharingUnavailable: 'Non è stato possibile controllare le impostazioni di condivisione dello stato del provider su questa macchina. Aggiorna la connessione al daemon e riprova.',
                profileDisconnected: 'L’account connesso selezionato deve essere autenticato di nuovo prima dell’uso.',
                profileMissing: 'L’account connesso selezionato non è più disponibile. Aggiorna l’elenco degli account e scegline un altro.',
                groupMissing: 'Il Pool di account selezionato non è più disponibile. Aggiorna l’elenco degli account e scegli un altro Pool.',
                metadataUpdateFailed: 'La sessione non ha potuto salvare la nuova selezione di autenticazione. Riprova dopo il completamento della sincronizzazione.',
                restartDisallowedByExecutionPolicy: 'Questa modifica dell’autenticazione richiede un riavvio non consentito mentre la sessione è in esecuzione. Arresta la sessione prima di modificarne l’autenticazione.',
                restartFailed: 'Non è stato possibile riavviare la sessione con la nuova selezione di autenticazione. Arresta la sessione e riprova.',
                hotApplyFailed: 'La sessione in esecuzione ha rifiutato la nuova selezione di autenticazione. Riavvia la sessione e riprova.',
                agentMismatch: 'Questa selezione di autenticazione non corrisponde al backend della sessione.',
                sessionNotFound: 'Questa sessione non è più disponibile sulla macchina selezionata.',
                unsupportedService: 'Questo backend non supporta il servizio connesso selezionato.',
                accountSettingsRefreshFailed: 'Il daemon non ha potuto aggiornare le impostazioni dell’account prima di cambiare autenticazione. Riconnettiti e riprova.',
            },
      confirmTitle: "Cambiare l'autenticazione della sessione?",
      confirmBody:
        "La sessione verrà riavviata o aggiornerà le credenziali del servizio collegato prima del prossimo turno.",
      confirmAction: "Cambia autenticazione",
      status: {
        liveApplied: "Autenticazione cambiata nella sessione in esecuzione",
        credentialsRefreshed: "Autenticazione aggiornata",
        restarting: "Riavvio sessione",
        appliesOnNextResume: "Si applica al prossimo ripristino",
        partialApplication: "Autenticazione cambiata parzialmente",
        partialApplicationForService: ({ service }: { service: string }) => `Autenticazione di ${service} non cambiata completamente`,
      },
      partialApply: {
        title: 'Autenticazione cambiata parzialmente',
        body: "Il nuovo account è stato salvato, ma l'applicazione a questa sessione attiva non è stata completata del tutto. Riprova o ripristina per mantenere questa sessione sull'account precedente.",
        retry: 'Riprova ad applicare a questa sessione',
        revert: "Ripristina l'account precedente",
      },
    },
    diagnostics: {
      title: {
        provider_session_state_unavailable_for_resume: "Cambio non disponibile",
        connected_service_materialization_identity_missing: "Identità del servizio connesso mancante",
        resume_reachability_inputs_missing: "Impossibile verificare la ripresa della sessione",
        metadata_update_failed: "La selezione dell'autenticazione non è stata salvata",
        no_eligible_group_member: "Nessun account di fallback disponibile",
        recovery_retry_scheduled: "Recupero del provider pianificato",
        recovery_dead_lettered: "Il recupero del provider richiede attenzione",
        runtime_auth_recovery_superseded: "Il recupero del provider è stato sostituito",
        runtime_auth_generation_stale: "Il recupero del provider è obsoleto",
        hot_apply_unavailable: "Il cambio account a caldo non è disponibile",
        app_server_unavailable: "Il server app del provider non è disponibile",
        provider_account_adoption_mismatch: "Il provider non ha cambiato account",
        provider_account_identity_unverified: "L’identità dell’account del provider non è verificata",
        post_switch_verification_failed: "Impossibile verificare l'account del provider",
        quota_snapshot_stale: "I dati della quota sono obsoleti",
        quota_fetch_disabled: "I controlli quota sono disattivati",
        quota_fetch_backoff: "I controlli quota sono in backoff",
        auth_surface_weakly_verified: "Riscrittura dell’autenticazione verificata",
        connected_service_restart_requested: "Riavvio della sessione richiesto",
        connected_service_credential_reconnect_required: "L'account collegato deve essere riconnesso",
        connected_service_profile_missing: 'L’account collegato non esiste più',
        claude_subscription_missing_claude_code_scope: "L'accesso a Claude Code richiede una nuova connessione",
        claude_subscription_native_auth_materialization_failed: "Non è stato possibile preparare le credenziali di Claude Code",
        claude_subscription_setup_token_not_supported_for_unified: "Il token di configurazione di Claude non può avviare la modalità Unified",
      },
      status: {
        providerSessionStateUnavailableForResume: "Impossibile trasferire lo stato della sessione",
        providerAccountAdoptionMismatch: "Il provider è rimasto su un altro account",
        postSwitchVerificationFailed: "Impossibile verificare l'account del provider",
        recoveryRetryScheduled: "Riprova del ripristino del provider pianificata",
        metadataUpdateFailed: "Impossibile salvare la selezione di autenticazione",
        noEligibleGroupMember: "Nessun account di riserva è idoneo",
        provider_session_state_unavailable_for_resume: "Impossibile trasferire lo stato della sessione",
        connected_service_materialization_identity_missing: "Identità del servizio connesso mancante",
        resume_reachability_inputs_missing: "Impossibile verificare la ripresa della sessione",
        metadata_update_failed: "Impossibile salvare la selezione di autenticazione della sessione",
        no_eligible_group_member: "Nessun account di fallback è idoneo",
        recovery_retry_scheduled: "Nuovo tentativo di recupero del provider pianificato",
        recovery_dead_lettered: "Il recupero del provider ha raggiunto il limite di tentativi",
        runtime_auth_recovery_superseded: "Il recupero del provider è stato sostituito",
        runtime_auth_generation_stale: "La generazione del recupero del provider è obsoleta",
        hot_apply_unavailable: "Cambio account a caldo non disponibile",
        app_server_unavailable: "Server app del provider non disponibile",
        provider_account_adoption_mismatch: "Il provider è rimasto su un altro account",
        provider_account_identity_unverified: "Identità dell’account del provider non verificata",
        post_switch_verification_failed: "Impossibile verificare l'account del provider",
        quota_snapshot_stale: "I dati della quota sono obsoleti",
        quota_fetch_disabled: "Controlli quota disattivati",
        quota_fetch_backoff: "Controlli quota temporaneamente in backoff",
        auth_surface_weakly_verified: "Riscrittura dell’autenticazione verificata debolmente",
        connected_service_restart_requested: "Riavvio della sessione richiesto",
        connected_service_credential_reconnect_required: "L'account collegato deve essere riconnesso",
        connected_service_profile_missing: 'L’account collegato non esiste più',
        claude_subscription_missing_claude_code_scope: "Riconnetti l'abbonamento Claude per Claude Code",
        claude_subscription_native_auth_materialization_failed: "Non è stato possibile preparare l'autenticazione nativa di Claude Code",
        claude_subscription_setup_token_not_supported_for_unified: "Riconnetti Claude con OAuth per la modalità Unified",
      },
      body: {
        default: "Controlla gli account connessi e riprova.",
        provider_session_state_unavailable_for_resume: ({ reason, agentId }: { reason: string; agentId: string }) =>
            `Review connected accounts, then start fresh under the selected account or continue with the current account. ${agentId} reported: ${reason}.`,
        connected_service_materialization_identity_missing: "A questa sessione manca l'identità del servizio connesso necessaria per riutilizzare lo stato materializzato del provider. Avvia una nuova sessione con l'account selezionato o continua con l'account attuale.",
        resume_reachability_inputs_missing: ({ reason, agentId }: { reason: string; agentId: string }) =>
            `The daemon could not verify ${agentId} resume state because required resume inputs were missing. Reported reason: ${reason}. Start fresh under the selected account or continue with the current account.`,
        metadata_update_failed: "La sessione non ha potuto salvare la nuova selezione di autenticazione. Riprova dopo il termine della sincronizzazione della sessione.",
        no_eligible_group_member: "Nessun account in questo Pool è attualmente idoneo per il fallback. Controlla gli account connessi e riconnetti un profilo se necessario.",
        recovery_retry_scheduled: "Happier ha pianificato un nuovo tentativo di recupero del provider. Puoi riprovare ora o controllare gli account connessi.",
        recovery_dead_lettered: "Happier ha esaurito i tentativi automatici di recupero del provider. Controlla gli account connessi o riconnetti il profilo selezionato.",
        runtime_auth_recovery_superseded: "Questo tentativo di recupero del provider è stato sostituito da uno stato più recente del servizio connesso. Happier non continuerà a riprovare con l’account obsoleto.",
        runtime_auth_generation_stale: "Questo tentativo di recupero del provider appartiene a una generazione precedente del servizio connesso. Attendi l’ultimo cambio o controlla gli account collegati.",
        hot_apply_unavailable: "Questo provider non può cambiare autenticazione in modo sicuro nella sessione in corso. Happier attenderà un riavvio sicuro o il prossimo percorso di recupero idoneo.",
        app_server_unavailable: "Il server app del provider non era disponibile per verificare o applicare il cambio di autenticazione. Riprova quando la sessione è pronta.",
        provider_account_adoption_mismatch: "Il provider è rimasto su un altro account dopo il cambio. Controlla gli account connessi o riprova il cambio.",
        provider_account_identity_unverified: "Happier non ha potuto dimostrare l’identità dell’account provider attivo. Eviterà la distribuzione sullo stesso account finché non sarà disponibile una prova più forte.",
        post_switch_verification_failed: "Happier non ha potuto verificare che il provider abbia adottato l'account selezionato. Controlla gli account connessi o riprova il cambio.",
        quota_snapshot_stale: "L’ultimo snapshot della quota è troppo vecchio per guidare un cambio proattivo. Happier continuerà a usare il recupero reattivo finché non saranno disponibili dati quota aggiornati.",
        quota_fetch_disabled: "I controlli quota sono attualmente disattivati per questo provider. Happier continuerà a usare il recupero reattivo.",
        quota_fetch_backoff: "I controlli quota sono temporaneamente in backoff dopo una risposta del provider o della rete. Happier riproverà ad aggiornare la quota più tardi.",
        auth_surface_weakly_verified: "Happier ha verificato che i file di autenticazione selezionati sono stati riscritti, ma questo provider non espone l’identità esatta dell’account attivo.",
        connected_service_restart_requested: "Happier ha richiesto un riavvio sicuro della sessione per applicare l’account collegato selezionato.",
        connected_service_credential_reconnect_required: "L'account collegato selezionato deve essere riconnesso prima che questa sessione possa riprendere. Riconnetti il profilo, poi riprova.",
        connected_service_profile_missing: 'Questa sessione è impostata su un account collegato che non esiste più, quindi non può avviarsi. Scegli un altro account per la sessione dal menu degli account e riprova.',
        claude_subscription_missing_claude_code_scope: "Questo profilo Claude è stato collegato prima che fossero concessi gli ambiti di Claude Code. Ricollegalo, poi riprova la sessione o il cambio di Pool.",
        claude_subscription_native_auth_materialization_failed: "Happier non ha potuto creare il file delle credenziali native di Claude Code per questo profilo. Ricollega il profilo o scegli un altro membro del Pool.",
        claude_subscription_setup_token_not_supported_for_unified: "La modalità Claude Unified deve avviare la CLI di Claude con credenziali OAuth native. Ricollega questo profilo con OAuth invece di un token di configurazione.",
      },
      actions: {
        viewLatestFork: "Visualizza l'ultimo fork",
        viewNativeFork: "Visualizza fork nativo",
      },
    },
    reconnect: {
      identityMismatchTitle: "Sostituire l'account connesso?",
      identityMismatchBody: "Le nuove credenziali appartengono a un account provider diverso. Conferma per mantenere lo stesso id profilo e sostituire l'account collegato.",
      identityMismatchConfirm: "Sostituisci account",
      targetMismatch: "Questa riconnessione ha restituito credenziali per un altro profilo connesso. Avvia di nuovo la riconnessione dal profilo di destinazione.",
    },
    defaultAuth: {
      title: "Configurazione backend predefinita",
      footer:
        "Scegli quale account connesso deve usare ogni backend quando inizia una nuova sessione.",
      agentDetailTitle: "Autenticazione predefinita",
      agentDetailFooter:
        "Scrive lo stesso valore predefinito usato dalle impostazioni dei servizi connessi.",
      rowDetail: "Predefinito",
      warning: {
        connected_profile_unavailable:
          "L'account connesso predefinito non è disponibile; viene usata l'autenticazione nativa.",
        connected_group_unavailable:
          "Il Pool connesso predefinito non è disponibile; viene usata l'autenticazione nativa.",
        connected_group_disabled:
          "I Pool connessi sono disattivati qui; viene usata l'autenticazione nativa.",
        connected_service_unsupported:
          "Questo backend non supporta quel servizio connesso; viene usata l'autenticazione nativa.",
      },
      poolSuggestion: {
        body: ({ pool }: { pool: string }) => `Usa il pool ${pool} così le sessioni ruotano oltre i limiti di frequenza.`,
        accept: "Usa pool",
        dismiss: "Ignora",
      },
    },
    list: {
      empty: "Nessun servizio connesso per ora.",
      connectedCount: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "connesso", plural: "connessi" })}`,
      needsReauth: "richiede ri-autenticazione",
      notConnected: "non connesso",
      addServiceTitle: "Connetti un servizio",
      addServiceMessage: "Scegli un servizio per connettere un account.",
    },
    providerStateSharing: {
      title: "Condivisione stato provider",
      footer: "L'autenticazione dei servizi connessi resta sempre isolata. Lo stato delle sessioni è condiviso tra i tuoi account connessi per impostazione predefinita, così i provider supportati possono riprendere le stesse sessioni; disattivalo per tenere le sessioni separate.",
      configTitle: "Condividi configurazione provider",
      agentConfigTitle: ({ agent }: { agent: string }) => `Condivisione configurazione ${agent}`,
      configLinkedTitle: "Collega configurazione attiva",
      configLinkedSubtitle: "Usa collegamenti dove supportati così le sessioni connesse leggono la configurazione provider attuale.",
      configCopiedTitle: "Copia snapshot configurazione",
      configCopiedSubtitle: "Copia la configurazione provider ogni volta che l'autenticazione viene materializzata.",
      configIsolatedTitle: "Mantieni configurazione isolata",
      configIsolatedSubtitle: "Non condividere la configurazione nativa del provider con le home dei servizi connessi.",
      stateTitle: "Condividi sessioni e stato provider",
      agentStateTitle: ({ agent }: { agent: string }) => `Condivisione sessioni e stato ${agent}`,
      stateEnabledSubtitle: "Consenti ai provider supportati di riprendere le stesse sessioni tra autenticazione nativa e connessa.",
      stateDisabledSubtitle: "Mantieni separati sessioni e stato locale del provider salvo flussi specifici.",
      sharedStatePrivacyTitle: "Condividi stato provider",
      sharedStatePrivacyBody: ({ agent }: { agent: string }) =>
        `${agent} può leggere file di sessione locali del provider dalle home dei servizi connessi. Abilitalo solo per account che vuoi collegare.`,
      sharedStateActiveNoteTitle: "Le sessioni sono condivise tra gli account connessi",
      sharedStateActiveNoteBody: "I provider supportati possono leggere i tuoi file di sessione locali del provider su tutti gli account che connetti. Disattiva \"Condividi sessioni e stato provider\" per tenere separate le sessioni di ogni account.",
      unavailable: {
        notImplemented: "La condivisione non è ancora disponibile per questo provider.",
        dynamicDiagnosticsRequired: "La condivisione richiede una verifica di disponibilità a runtime prima di essere abilitata.",
      },
    },
    quota: {
      refreshing: "Aggiornamento dell’utilizzo…",
      loading: "Caricamento…",
      error: ({ message }: { message: string }) => `Errore: ${message}`,
      lastUpdated: ({ time }: { time: string }) =>
        `Ultimo aggiornamento: ${time}`,
      lastUpdatedStale: ({ time }: { time: string }) =>
        `Ultimo aggiornamento: ${time} • obsoleto`,
      noData: "Nessun dato quota ancora",
      planLabel: ({ plan }: { plan: string }) => `Piano: ${plan}`,
      recoveryCreditTitle: ({ count }: { count: number }) => count === 1 ? "1 reset available" : `${count} resets available`,
      recoveryCreditSubtitle: "Applica un reset dell’utilizzo per recuperare quota ora.",
      recoveryCreditExpires: ({ time }: { time: string }) => `Expires: ${time}`,
      recoveryCreditApplying: "Applicazione del reset…",
      recoveryCreditMachineUnavailable: "Nessuna macchina attiva è disponibile per applicare questo reset.",
      recoveryCreditNothingToReset: "Al momento nessuna finestra di utilizzo esaurita richiede un ripristino.",
      recoveryCreditBadge: ({ count }: { count: number }) => count === 1 ? "1 reset" : `${count} resets`,
      remaining: ({ percent }: { percent: string }) => `${percent} rimanente`,
      remainingWithReset: ({ percent, reset }: { percent: string; reset: string }) =>
        `${percent} rimanente · si reimposta tra ${reset}`,
      usageCount: ({ used, limit }: { used: number; limit: number }) =>
        `${used}/${limit} usato`,
      duration: {
        seconds: ({ seconds }: { seconds: number }) => `${seconds} s`,
        now: "ora",
        outdated: "non aggiornato",
        daysHours: ({ days, hours }: { days: number; hours: number }) =>
          `${days}g ${hours}h`,
        hoursMinutes: ({ hours, minutes }: { hours: number; minutes: number }) =>
          `${hours}h ${minutes}m`,
        hours: ({ hours }: { hours: number }) => `${hours}h`,
        minutes: ({ minutes }: { minutes: number }) => `${minutes}m`,
      },
    },
    account: {
      refreshA11y: "Aggiorna utilizzo e limiti",
      usageCaption: "Utilizzo",
      resetsCaption: "Ripristini quota",
      credits: {
        title: "Crediti",
        balance: ({ balance }: { balance: string }) => `${balance} crediti`,
        spent: "Esauriti",
        includedUsed: "Limiti inclusi esauriti · crediti disponibili",
      },
      usedDetail: ({ used, limit }: { used: string; limit: string }) => `${used}/${limit} usati`,
      capacity: ({ percent }: { percent: number }) => `${percent}% di capacità`,
      memberEnabledLabel: "Abilitato nel Pool",
      poolsLabel: "Pool",
      planEmailSubtitle: ({ plan, email }: { plan: string; email: string }) => `${plan} · ${email}`,
      poolsCount: ({ count }: { count: number }) => count === 1 ? "1 Pool" : `${count} Pool`,
      defaultStarA11y: "Account predefinito",
      setActiveA11y: "Imposta come account attivo",
      activeMemberA11y: "Account attivo",
      resets: {
        use: "Usa",
        available: "Ripristino disponibile",
        remainingCount: ({ count }: { count: number }) => `Ripristini salvati: ${count}`,
        appliesTo: ({ limits }: { limits: string }) => `Si applica a: ${limits}`,
        fiveHourLimit: "Limite di 5 ore",
        weeklyLimit: "Limite settimanale",
        unavailableReasons: {
          paused: "In pausa",
          cooldown: "In attesa del periodo di recupero",
          ineligible: "Non idoneo",
          not_selected: "Non selezionato",
          provider_unavailable: "Provider non disponibile",
          not_started: "Non ancora iniziato",
          expired: "Scaduto",
          consumed: "Già usato",
          unknown: "Al momento non disponibile",
        },
        rowLabel: ({ date, countdown }: { date: string; countdown: string }) => `Scade ${date} · ${countdown}`,
        now: "ora",
        inDays: ({ days }: { days: number }) => `tra ${days}g`,
        confirmTitle: "Usare questo ripristino?",
        confirmMessage: "Applica un ripristino dell'utilizzo per recuperare subito la quota. Non può essere annullato.",
        confirmCta: "Usa ripristino",
      },
    },
    requestErrors: {
      unreachable: "Impossibile connettersi al server Happier. Controlla la rete o la connessione VPN e riprova.",
      timeout: "Il server Happier non ha risposto in tempo.",
      serverHttp: ({ status }: { status: string }) => `Il server Happier ha restituito un errore (${status}). Riprova tra un attimo.`,
    },
    oauthPaste: {
      invalidConfig: "Configurazione del servizio connesso non valida.",
      connectWebGroupTitle: "Connetti (web)",
      connectWebDescription:
        "Apri l’URL di autorizzazione, completa OAuth nel browser e poi copia/incolla l’URL finale reindirizzato di nuovo in Happier.",
      openAuthorizationUrl: "Apri URL di autorizzazione",
      opensInNewTab: "Si apre in una nuova scheda",
      preparing: "Preparazione…",
      pasteRedirectUrl: "Incolla URL di reindirizzamento",
      pasteRedirectUrlPlaceholder: "Incolla URL di reindirizzamento",
      pasteRedirectUrlPromptBody:
        "Dopo aver completato OAuth, copia l’URL finale reindirizzato dalla barra degli indirizzi del browser e incollalo qui.",
      providerOverrides: {
        antigravity: {
          connectWebDescription: "Passaggio successivo: accedi con Google. Antigravity mostra un codice di autorizzazione da copiare.",
          pasteRedirectUrlPromptBody: "1) Accedi con Google. 2) Copia il codice di autorizzazione mostrato su antigravity.google. 3) Incollalo qui sotto mantenendo aperto questo accesso.",
          pasteRedirectUrlPlaceholder: "Incolla il codice di autorizzazione Antigravity",
          pasteRedirectUrlTitle: "Incolla codice di autorizzazione",
        },
        claudeSubscription: {
          connectWebDescription:
            "Passaggio successivo: accedi nella pagina che si apre. Claude potrebbe mostrare una stringa di codice invece di reindirizzare automaticamente.",
          pasteRedirectUrlPromptBody:
            "1) Accedi nella pagina che si apre. 2) Copia l'URL finale oppure il valore completo \"code#state\" mostrato da Claude. 3) Incollalo nel campo qui sotto.",
          pasteRedirectUrlPlaceholder: "Incolla URL di reindirizzamento o code#state",
          errors: {
            missingState:
              "Manca lo stato OAuth. Se Claude mostra un codice, copia il valore completo \"code#state\", non solo il codice.",
          },
        },
      },
      tryDeviceInstead: "Prova l’autenticazione del dispositivo",
      tryEmbeddedInstead: "Prova il browser integrato",
      working: "Elaborazione…",
      alerts: {
        connectedTitle: "Connesso",
        connectedBody: ({ serviceId, profileId }: { serviceId: string; profileId: string }) =>
          `${serviceId} (${profileId}) è connesso.`,
        failedToOpenUrl: "Impossibile aprire l’URL",
        failedToConnect: "Connessione non riuscita",
      },
      errors: {
        missingState: "Stato OAuth mancante nell’URL di reindirizzamento.",
        stateMismatch: "Questa risposta di autorizzazione non corrisponde al tentativo corrente. Avvia una nuova autorizzazione.",
        rejected: ({ reason }: { reason: string }) => `Il provider ha rifiutato l'autorizzazione: ${reason}`,
        rejectedGeneric: "Il provider ha rifiutato l'autorizzazione.",
        exchangeOutcomeUnknown: "Non è stato possibile confermare il completamento dell’accesso. Controlla gli account connessi e, se necessario, accedi di nuovo con un nuovo codice.",
        responseKept: "La richiesta non è stata inviata. Controlla la connessione, quindi premi Continua per usare la risposta che hai già incollato.",
      },
    },
    oauthEmbedded: {
      title: "Connetti (browser nell’app)",
      description:
        "Avvia l’accesso in un browser incorporato. Se non funziona, usa il metodo di incollare la redirezione.",
      startButton: "Avvia accesso",
    },
    deviceAuth: {
      invalidConfig: "Configurazione del servizio connesso non valida.",
      title: "Connetti (dispositivo)",
      description:
        "Apri la pagina di verifica, inserisci il codice e mantieni questa schermata aperta finché la connessione non è completata.",
      openVerificationUrl: "Apri pagina di verifica",
      userCode: "Codice utente",
      securityHint:
        "Suggerimento: tocca Copia per copiare il codice. Inseriscilo solo su auth.openai.com. Non condividerlo con nessuno.",
      deviceAuthDisabledHint:
        "Se la pagina di verifica indica che l'autorizzazione tramite codice dispositivo è disabilitata, abilita “Enable device code authorization for Codex” nelle impostazioni di ChatGPT e riprova.",
      preparing: "Preparazione…",
      waiting: "In attesa di approvazione…",
      polling: "Verifica dell'approvazione…",
      usePasteInstead: "Usa invece l'URL di reindirizzamento incollato",
      useBrowserInstead: "Usa invece il browser in-app",
      alerts: {
        connectedTitle: "Connesso",
        connectedBody: ({ serviceId, profileId }: { serviceId: string; profileId: string }) =>
          `${serviceId} (${profileId}) è connesso.`,
        failedToConnect: "Connessione non riuscita",
        failedToStart: "Impossibile avviare l'autenticazione del dispositivo",
      },
    },
    detail: {
      unknownService: "Servizio connesso sconosciuto.",
      actionsGroupTitle: "Azioni",
      actions: {
        setDefault: "Imposta come predefinito",
        unsetDefault: "Rimuovi predefinito",
        editLabel: "Modifica etichetta",
        reconnect: "Riconnetti",
        replaceToken: "Sostituisci token",
        openAccount: "Apri account",
      },
      segments: {
        accounts: "Account",
        pools: "Pool",
      },
      setDefaultProfileTitle: "Imposta profilo predefinito",
      setDefaultProfileSubtitleDefault: ({ profileId }: { profileId: string }) =>
        `Predefinito: ${profileId}`,
      setDefaultProfileSubtitleChoose:
        "Scegli quale profilo è selezionato per impostazione predefinita",
      setProfileLabelTitle: "Imposta etichetta profilo",
      setProfileLabelSubtitle:
        "Etichetta facoltativa mostrata nei selettori di autenticazione",
      addOauthProfileTitle: "Aggiungi profilo OAuth",
      addOauthProfileSubtitle: "Collega un nuovo profilo account",
      addOauthProfileDeviceTitle: "Aggiungi con auth dispositivo",
      addOauthProfileDeviceSubtitle: "Consigliato per web/ambienti remoti",
      addOauthProfilePasteTitle: "Aggiungi con incolla reindirizzamento",
      signInWithGoogle: 'Accedi con Google',
      addOauthProfilePasteSubtitle: "Flusso manuale di copia/incolla URL di reindirizzamento",
      addOauthProfileBrowserTitle: "Aggiungi con browser in-app",
      addOauthProfileBrowserSubtitle: "Usa un browser incorporato dove supportato",
      connectApiKeyTitle: "Connetti con chiave API",
      connectApiKeySubtitle: "Incolla una chiave API di Anthropic",
      connectSetupTokenTitle: "Connetti con setup-token",
      connectSetupTokenSubtitle: "Incolla un setup-token di Claude (da claude setup-token)",
      connectAccessTokenTitle: "Connetti con token di accesso",
      connectAccessTokenSubtitle: "Incolla un token di accesso personale di GitHub",
      openGithubTokenTemplateTitle: "Crea token GitHub",
      openGithubTokenTemplateSubtitle: "Apri GitHub con i permessi necessari a Happier già compilati",
      disconnectConfirmBody: ({ service, profileId }: { service: string; profileId: string }) =>
        `Disconnettere ${service} (${profileId})?`,
      disconnectGroupCleanupConfirmBody: ({ service, profileId, groups }: { service: string; profileId: string; groups: string }) =>
        `Disconnettere ${service} (${profileId}) e rimuoverlo da ${groups}?`,
      prompts: {
        profileIdTitle: "ID profilo",
        profileIdBody: "Usa un’etichetta breve come work, personal, alt.",
        profileIdPlaceholder: "lavoro",
        apiKeyTitle: "Chiave API",
        apiKeyBody: "Incolla la tua chiave API di Anthropic.",
        apiKeyPlaceholder: "es. sk-ant-…",
        setupTokenTitle: "Token di configurazione",
        setupTokenBody: "Incolla il tuo setup-token di Claude (da claude setup-token).",
        setupTokenPlaceholder: "es. sk-ant-oat01-…",
        accessTokenTitle: "Token di accesso",
        accessTokenBody: "Incolla il tuo token di accesso personale di GitHub. Usa un token fine-grained con Contenuti, Pull request e Amministrazione in lettura e scrittura, così i flussi di PR e pubblicazione repository possono funzionare.",
        accessTokenPlaceholder: "github_pat_…",
        profileLabelTitle: "Etichetta profilo",
        profileLabelBody: "Facoltativo. Mostrato nei selettori di autenticazione.",
        profileLabelPlaceholder: "Account lavoro",
      },
      alerts: {
        invalidProfileIdTitle: "ID profilo non valido",
        invalidProfileIdBody:
          "Usa lettere, numeri, trattino o underscore (max 64).",
        unknownProfileTitle: "Profilo sconosciuto",
        unknownProfileBody: ({ profileId, service }: { profileId: string; service: string }) =>
          `Nessun profilo chiamato \"${profileId}\" esiste per ${service}.`,
        failedToOpenTokenSetupUrl: "Impossibile aprire le impostazioni del token GitHub.",
      },
      errors: {
        credentialReferencedByGroup: "Questo account è ancora usato da un Pool di account. Rimuovilo dal Pool e riprova.",
        credentialNotFound: "Questo account connesso è già stato rimosso.",
        serviceUnsupportedServer: 'Questo relay non supporta questo servizio connesso. Aggiorna il relay per collegarlo.',
        credentialRequestFailed: "La richiesta dell'account connesso non è riuscita. Aggiorna i servizi connessi e riprova.",
        groupRequestFailed: "La richiesta del Pool di account non è riuscita. Aggiorna i servizi connessi e riprova.",
        generationConflict: "Questo Pool di account è cambiato prima del completamento dell'azione. Aggiorna i servizi connessi e riprova.",
        groupNotFound: "Questo Pool di account non esiste più. Aggiorna i servizi connessi e riprova.",
        memberNotFound: "Questo account non fa più parte del Pool. Aggiorna i servizi connessi e riprova.",
        profileNotFound: "Questo account connesso non esiste più. Aggiorna i servizi connessi e riprova.",
        fallbackDisabled: "Il cambio manuale di Pool è disattivato da questo server.",
        requestFailed: "La richiesta del servizio connesso non è riuscita. Aggiorna i servizi connessi e riprova.",
        runtimeCooldown: ({ reset }: { reset: string }) =>
          `Questo account è in cooldown fino a ${reset}.`,
        runtimeCooldownWithoutReset: "Questo account è temporaneamente in cooldown.",
        runtimeCooldownOverrideTitle: "Passare a un account in cooldown?",
        runtimeCooldownOverrideBody: ({ reset }: { reset: string }) =>
          `Questo account è in cooldown fino a ${reset}. Passare comunque a questo account?`,
        runtimeCooldownOverrideBodyWithoutReset: "Questo account è temporaneamente in cooldown. Passare comunque a questo account?",
        runtimeCooldownOverrideConfirm: "Passa comunque",
        disconnectGroupCleanupRetryTitle: "Rimuovere dai Pool?",
        disconnectGroupCleanupRetryBody: ({ service, profileId }: { service: string; profileId: string }) =>
          `${service} (${profileId}) è ancora usato da un Pool di account. Rimuoverlo dai Pool e disconnetterlo?`,
        disconnectGroupCleanupRetryConfirm: "Rimuovi e disconnetti",
      },
      profiles: {
        empty: "Nessun profilo ancora.",
        connected: "Connesso",
        defaultBadge: "Predefinito",
        needsReauth: "Richiede ri-autenticazione",
        refreshing: "Aggiornamento",
        refreshFailedRetryable: "Aggiornamento non riuscito; verrà riprovato",
      },
      groups: {
        title: "Pool",
        empty: "Nessun Pool ancora.",
        activeMember: ({ member }: { member: string }) => `Attivo ${member}`,
        memberIdentity: ({ label, id }: { label: string; id: string }) => `${label} (${id})`,
        enabledMembers: ({ enabled, total }: { enabled: number; total: number }) => `${enabled}/${total} abilitati`,
        autoFallbackEnabled: "Fallback automatico attivo",
        autoFallbackDisabled: "Fallback automatico disattivato",
        strategyPriority: "Ordine di priorità",
        strategyLeastLimited: "Meno limitato per primo",
        strategyExpiryFirst: "Prima la quota in scadenza",
        strategyManual: "Cambio manuale",
        priority: ({ priority }: { priority: string }) => `Priorità ${priority}`,
        statusReady: "Pronto",
        statusExhausted: "Esaurito",
        statusNeedsMembers: "Servono membri abilitati",
        cooldown: ({ time }: { time: string }) => `Cooldown fino a ${time}`,
        memberActive: "Membro attivo",
        memberEnabled: "Abilitato",
        memberDisabled: "Disabilitato",
        memberPriority: ({ priority }: { priority: number }) => `Priorità ${priority}`,
        memberExhaustedUntil: ({ time }: { time: string }) => `Esaurito fino a ${time}`,
        memberQuotaExhaustedUntil: ({ time }: { time: string }) => `Uso limitato fino a ${time}`,
        memberRateLimitedUntil: ({ time }: { time: string }) => `Frequenza limitata fino a ${time}`,
        memberCapacityLimitedUntil: ({ time }: { time: string }) => `Capacità limitata fino a ${time}`,
        memberAuthInvalidUntil: ({ time }: { time: string }) => `Autenticazione non valida fino a ${time}`,
        memberPlanUnavailableUntil: ({ time }: { time: string }) => `Piano non disponibile fino a ${time}`,
        memberValidationBlockedUntil: ({ time }: { time: string }) => `Convalida bloccata fino a ${time}`,
        memberLastFailure: ({ reason }: { reason: string }) => `Ultimo problema: ${reason}`,
        memberAutoDisabledModelNotEntitled: "Disattivato automaticamente: modello selezionato non disponibile",
        warningNoEnabledMembers: "Nessun membro abilitato è disponibile per il fallback.",
        warningNoFallbackMember: "Aggiungi o abilita un altro membro prima che il fallback automatico possa cambiare account.",
      },
      groupActions: {
        title: "Azioni Pool",
        createTitle: "Crea Pool",
        createSubtitle: "Aggiungi un Pool di fallback per questo servizio connesso.",
        groupIdTitle: "ID Pool",
        groupIdBody: "Scegli un ID breve per questo Pool di servizio connesso.",
        groupIdPlaceholder: "pool-team",
        invalidGroupIdTitle: "ID Pool non valido",
        invalidGroupIdBody: "Usa lettere, numeri, punto, trattino o underscore (max 64).",
        displayNameTitle: "Nome visualizzato del Pool",
        displayNameBody: "Opzionale. Mostrato nei selettori di autenticazione e nelle impostazioni.",
        displayNamePlaceholder: "Pool del team",
        editTitle: "Modifica nome visualizzato",
        deleteTitle: "Elimina Pool",
        deleteConfirmTitle: "Elimina Pool",
        deleteConfirmBody: ({ group }: { group: string }) => `Eliminare "${group}"? Le sessioni che usano questo Pool richiederanno un'altra selezione account.`,
        enableFallback: "Abilita fallback automatico",
        disableFallback: "Disabilita fallback automatico",
        accountFallbackDisabled: "Il fallback automatico è disabilitato da questo server.",
        runtimeFallbackUnsupported: "Questo servizio non può essere usato come account di fallback in runtime.",
        useManualStrategy: "Usa cambio manuale",
        usePriorityStrategy: "Usa ordine di priorità",
        addMember: "Aggiungi membro",
        addMemberSubtitle: "Aggiungi un profilo connesso esistente a questo Pool.",
        noProfilesAvailable: "Tutti i profili connessi sono già membri.",
        memberProfileTitle: "Profilo membro",
        memberProfileBody: "Inserisci l'ID profilo da aggiungere a questo Pool.",
        makeActive: "Rendi attivo",
        activeMember: "Membro attivo",
        enableMember: "Abilita membro",
        disableMember: "Disabilita membro",
        editPriority: "Modifica priorità",
        priorityTitle: "Priorità membro",
        priorityBody: "I numeri più bassi vengono provati per primi.",
        invalidPriorityTitle: "Priorità non valida",
        invalidPriorityBody: "Inserisci un numero intero.",
        removeMember: "Rimuovi membro",
        removeMemberConfirmTitle: "Rimuovi membro",
        removeMemberConfirmBody: ({ profileId }: { profileId: string }) => `Rimuovere "${profileId}" da questo Pool?`,
        removeMembersConfirmBody: ({ count, members }: { count: number; members: string }) => `Rimuovere ${count === 1 ? "questo membro" : `questi ${count} membri`} da questo Pool?\n\n${members}`,
        manageMembersTitle: 'Gestisci membri',
        manageMembersSubtitle: ({ count, total }: { count: number; total: number }) => `${count} di ${total} account`,
        searchMembersPlaceholder: "Cerca profili",
        membersTitle: "Membri",
        membersSubtitle: "Seleziona i profili da includere in questo Pool.",
      },
      groupDetail: {
        routeTitle: "Pool",
        nameTitle: "Nome Pool",
        namePromptBody: "Scegli il nome mostrato nelle impostazioni e nei selettori di autenticazione.",
        groupIdTitle: "ID Pool",
        membersTitle: "Membri",
        membersSubtitle: ({ enabled, total }: { enabled: number; total: number }) => `${enabled}/${total} abilitati`,
        optionsTitle: "Opzioni",
        autoSwitchTitle: "Fallback automatico",
        claudeCodeAutoContinueAtUsageLimitTitle: "Lascia che Claude attenda ai limiti di utilizzo",
        claudeCodeAutoContinueAtUsageLimitSubtitle: "Nelle nuove sessioni, Claude attende e riprende automaticamente quando il limite si reimposta. Disattiva per affidare il recupero a Happier.",
        autoQuotaResetTitle: "Usa automaticamente i reset della quota",
        autoQuotaResetSubtitle: "Consuma un reset disponibile solo quando nessun account del pool è pronto e la quota esaurita può essere ripristinata. Disattivato per impostazione predefinita.",
        autoDisablePlanInvalidTitle: "Disattiva gli account che non possono usare il modello selezionato",
        autoDisablePlanInvalidSubtitle: "Disattiva automaticamente un account del pool quando il suo piano non può usare il modello selezionato. Puoi riattivarlo manualmente. Disattivato per impostazione predefinita.",
        autoSwitchEnabledSubtitle: "Passa a un altro membro quando l'account attivo richiede recupero.",
        autoSwitchDisabledSubtitle: "Continua a usare il membro attivo finché non lo cambi manualmente.",
        strategyTitle: "Strategia di selezione",
        strategyPriorityTitle: "Ordine di priorità",
        strategyPrioritySubtitle: "Prova prima i numeri di priorità più bassi.",
        strategyLeastLimitedTitle: "Meno limitato prima",
        strategyLeastLimitedSubtitle: "Preferisci il membro con più quota utilizzabile.",
        strategyExpiryFirstSubtitle: "Preferisci la quota utilizzabile che si ripristina o scade prima, mantenendo un margine sufficiente.",
        strategyManualTitle: "Cambio manuale",
        strategyManualSubtitle: "Usa solo il membro attivo finché non viene cambiato manualmente.",
        softSwitchThresholdTitle: "Soglia di cambio leggero",
        softSwitchThresholdSubtitle: ({ percent }: { percent: string }) => `Cambia sotto il ${percent}% rimanente quando questo Pool ha un altro membro con quota utilizzabile più recente.`,
        softSwitchThresholdTurnEndNote: ({ agents }: { agents: string }) => `${agents}: non può cambiare account a metà turno, quindi il cambio attende la fine del turno corrente.`,
        softSwitchThresholdPromptTitle: "Soglia di cambio leggero",
        softSwitchThresholdPromptBody: "Inserisci la percentuale rimanente alla quale Happier dovrebbe preferire un membro più sicuro in questo Pool multi-account. Usa 0 per disattivare il cambio preventivo.",
        invalidSoftSwitchThresholdTitle: "Soglia non valida",
        invalidSoftSwitchThresholdBody: "Inserisci un numero da 0 a 100.",
        staleProbeTitle: "Controlla quota obsoleta dopo",
        staleProbeSubtitle: ({ minutes }: { minutes: string }) => `Ricontrolla quando i dati quota hanno più di ${minutes} min.`,
        staleProbePromptTitle: "Controlla quota obsoleta dopo",
        staleProbePromptBody: "Inserisci per quanti minuti i dati quota possono essere riutilizzati prima che Happier ricontrolli.",
        invalidStaleProbeTitle: "Intervallo di controllo non valido",
        invalidStaleProbeBody: "Inserisci almeno 1 minuto.",
        switchBudgetTitle: "Limiti di cambio automatico",
        switchBudgetSubtitle: ({ perTurn, perHour }: { perTurn: string; perHour: string }) => `Fino a ${perTurn} cambi automatici per turno e ${perHour} per ora di sessione.`,
        recoveryModeTitle: "Modalità di recupero",
        recoveryModeOffSubtitle: "Non recuperare automaticamente questo Pool.",
        recoveryModeWaitUntilResetSubtitle: "Attendi il ripristino del limite, poi riprendi.",
        recoveryModeSwitchThenResumeSubtitle: "Passa a un altro membro, poi riprendi.",
        recoveryModeSwitchOrWaitSubtitle: "Passa a un altro membro quando possibile, altrimenti attendi il ripristino.",
        recoveryPromptTitle: "Prompt di recupero",
        recoveryPromptSubtitle: "Usa i prompt standard di recupero e ripresa per questo Pool.",
        missingTitle: "Pool non trovato",
        missingBody: ({ service, groupId }: { service: string; groupId: string }) =>
          `Nessun Pool chiamato "${groupId}" esiste per ${service}.`,
      },
    },
    pools: {
      title: "Pool",
      autoBadge: "Automatico",
      manualBadge: "Manuale",
      capacity: ({ percent }: { percent: number }) => `${percent}% di capacità`,
      avatarOverflowA11y: ({ count }: { count: number }) => `${count} altri membri`,
      memberWarningsA11y: ({ count }: { count: number }) => `${count} membri richiedono attenzione`,
      create: {
        title: "Crea Pool",
        subtitle: "Aggiungi un Pool di fallback per questo servizio connesso.",
      },
      empty: {
        title: "Nessun Pool ancora",
        subtitle: "Crea un Pool per il fallback automatico tra account.",
      },
      loadError: {
        title: "Impossibile caricare i Pool",
        subtitle: "Impossibile caricare i Pool di account. Controlla la connessione e riprova.",
        staleTitle: "Mostrati gli ultimi Pool noti",
        staleSubtitle: "Impossibile aggiornare l'elenco dei Pool più recente. Riprova per aggiornarlo.",
        retry: "Riprova",
      },
      detail: {
        summaryTitle: "Panoramica",
        serverActiveStatusTitle: "Salvato sul server",
        serverActiveStatusSubtitle: "Questo è l’account attivo permanente. Le macchine offline lo applicheranno quando si riconnetteranno; questa schermata non indica che tutte le macchine abbiano completato la convergenza.",
        summary: ({ count, strategy }: { count: number; strategy: string }) => `${count} account · ${strategy}`,
        membersTitle: "Membri",
        moveUp: "Sposta su",
        moveDown: "Sposta giù",
        activeBadge: "Attivo",
        noMembersTitle: "Nessun membro ancora",
        noMembersSubtitle: "Aggiungi un account connesso a questo Pool.",
        behaviorTitle: "Comportamento",
        quotaLimitsTitle: "Limiti di utilizzo",
        quotaLimitsAll: "Tutti i limiti segnalati",
        quotaLimitsAllDescription: "Usa tutti i limiti segnalati dagli account abilitati del pool; i nuovi limiti vengono inclusi automaticamente.",
        quotaLimitsRefreshing: ({ count }: { count: number }) => `Aggiornamento di ${count} account abilitati; l’elenco potrebbe essere incompleto.`,
        quotaLimitsSelected: ({ count }: { count: number }) => `${count} ${count === 1 ? 'limite selezionato' : 'limiti selezionati'}`,
        quotaLimitsUnavailable: "I limiti appaiono dopo l’aggiornamento degli account.",
        quotaLimitsSearch: "Cerca limiti di utilizzo",
        quotaLimitNotReportedWithId: ({ id }: { id: string }) => `Non segnalato attualmente da un account abilitato · ID provider: ${id}`,
        quotaLimitProviderTitle: "Limite del provider",
        quotaLimitDetails: ({ windowCount, windowSummary, accountCount, totalAccountCount }: { windowCount: number; windowSummary: string | null; accountCount: number; totalAccountCount: number }) => `${windowSummary ? `${windowSummary} · ` : windowCount > 1 ? `${windowCount} finestre · ` : ''}${accountCount} di ${totalAccountCount} account abilitati`,
        quotaLimitModelDetails: ({ model, windowCount, windowSummary, accountCount, totalAccountCount }: { model: string; windowCount: number; windowSummary: string | null; accountCount: number; totalAccountCount: number }) => `${model} · ${windowSummary ? `${windowSummary} · ` : windowCount > 1 ? `${windowCount} finestre · ` : ''}${accountCount} di ${totalAccountCount} account abilitati`,
        quotaLimitProviderDetails: ({ id, windowCount, windowSummary, accountCount, totalAccountCount }: { id: string; windowCount: number; windowSummary: string | null; accountCount: number; totalAccountCount: number }) => `${windowSummary ? `${windowSummary} · ` : windowCount > 1 ? `${windowCount} finestre · ` : ''}${accountCount} di ${totalAccountCount} account abilitati · ID: ${id}`,
        advancedTitle: "Avanzate",
        advancedSubtitle: "Regola quando e come questo Pool cambia account.",
                manualApplyDivergenceTitle: "Cambiato sul server, non nelle sessioni attive",
                manualApplyDivergenceSubtitle: ({ detail }: { detail: string }) => `L'account attivo è cambiato sul server, ma non è stato possibile applicarlo alle sessioni attive (${detail}). Riprova o ripristina per mantenere tutto sull'account precedente.`,
                manualApplyRetry: "Riprova ad applicare alle sessioni attive",
                manualApplyRevert: "Ripristina l'account precedente",
                machineTarget: {
                  title: "Impossibile applicare a una sessione attiva",
                  noBoundSession: "Al momento nessuna sessione attiva usa questo Pool, quindi il cambio non può essere applicato in tempo reale. Avvia una sessione su questo Pool e riprova.",
                  offline: "La macchina che esegue la sessione di questo Pool è offline, quindi il cambio non può raggiungerla. Riporta la macchina online e riprova.",
                },
      },
      behavior: {
        autoRestorePrimaryTitle: "Ripristina il principale al reset",
        autoRestorePrimarySubtitle: "Torna al membro principale quando la sua quota si ripristina.",
        switchOnGroupSubtitle: "Passa a un altro membro quando accade questo.",
        switchOn: {
          usageLimit: "Limite di utilizzo raggiunto",
          authExpired: "Autenticazione scaduta",
          accountChanged: "Account cambiato",
          refreshFailure: "Aggiornamento non riuscito",
        },
      },
      delete: {
        title: "Elimina Pool",
        subtitle: "Rimuovi questo Pool. Gli account membri restano connessi.",
        confirmTitle: "Elimina Pool",
        confirmMessage: ({ name }: { name: string }) => `Eliminare "${name}"? Le sessioni che usano questo Pool richiederanno un'altra selezione account.`,
      },
    },
    profile: {
      profileId: "ID profilo",
      status: "Stato",
      email: "E-mail",
      accountId: "ID account",
      quotaTitle: "Quote",
      defaultSubtitle: "Questo profilo è selezionato come predefinito",
      setDefaultSubtitle: "Usa questo profilo come predefinito",
      disconnectSubtitle: "Rimuovi le credenziali per questo profilo",
      reconnectSubtitle: "Ri-autentica questo profilo",
      replaceTokenSubtitle: "Sostituisci le credenziali per questo profilo",
      connectionGroupTitle: "Connessione",
      connectedVia: "Connesso tramite",
      connectedViaToken: "Token di accesso",
      connectedViaOauth: "OAuth",
      lastRefreshed: "Ultimo aggiornamento",
      refreshQuotaNow: "Aggiorna quota ora",
      refreshQuotaNowSubtitle: "Recupera l'utilizzo più recente per questo account.",
      poolsGroupTitle: "Pool",
      pools: {
        emptyTitle: "In nessun Pool",
        emptySubtitle: "Aggiungi questo account a un Pool per il fallback automatico.",
      },
      addToPool: "Aggiungi a un Pool",
      addToPoolSubtitle: "Usa questo account come fallback in un Pool.",
      settingsGroupTitle: "Impostazioni",
      setDefaultRowTitle: "Imposta come predefinito",
      removeGroupTitle: "Rimuovi",
    },
    authModal: {
      nativeAuthTitle: "Autenticazione nativa del backend",
      nativeAuthSubtitle: "Usa il login della CLI locale / chiavi API",
      groupReadySubtitle: "Usa il membro attivo, con fallback disponibile",
      groupExhaustedSubtitle: "Tutti i membri abilitati stanno aspettando quota",
      groupNeedsMembersSubtitle: "Aggiungi o abilita un membro prima di usare questo Pool",
      groupSwitchingSubtitle: "Cambio membro del Pool",
      groupErrorSubtitle: "Questo Pool richiede attenzione",
      groupUnknownSubtitle: "La disponibilità è ancora in sincronizzazione",
      groupUnsupportedSubtitle: "Questo runtime non può cambiare Pool di account",
      connectedServicesTitle: "Usa servizi connessi",
      connectedServicesSubtitle: "Recupera e materializza dal cloud di Happier",
      notConnectedTitle: "Nessun servizio connesso",
      notConnectedSubtitle: "Tocca per aprire le impostazioni",
      profileLabel: "Profilo",
    },
  },

  attachments: {
    alerts: {
      fileTooLargeTitle: "File troppo grande",
      fileTooLargeBody: ({ count }: { count: number }) =>
        `Saltati ${count} ${plural({ count, singular: "file", plural: "file" })} che superano la dimensione massima dell’allegato.`,
      noClipboardImageTitle: "Nessuna immagine negli appunti",
      noClipboardImageBody: "Copia un'immagine e incollala come allegato.",
      cameraPermissionDeniedTitle: "Accesso alla fotocamera necessario",
      cameraPermissionDeniedBody: "Consenti l'accesso alla fotocamera nelle impostazioni del dispositivo per scattare una foto.",
    },
  },

  settingsAttachments: {
    disabled: {
      title: "Allegati",
      footer:
        "Questa funzionalità è disabilitata dal server o dalla policy di build.",
    },
    fileUploads: {
      title: "Caricamenti file",
    },
    uploadLocation: {
      title: "Posizione di caricamento",
      footer:
        "I caricamenti nel workspace sono l’opzione più compatibile. I caricamenti nella directory temporanea del sistema possono essere utili per evitare artefatti nel repository, ma potrebbero non essere leggibili in sandboxes più rigide.",
      options: {
        workspace: {
          title: "Directory del workspace (consigliata)",
          subtitle:
            "I caricamenti vengono scritti in una directory relativa al workspace così il sandbox dell’agente può leggerli in modo affidabile.",
        },
        osTemp: {
          title: "Directory temporanea del sistema",
          subtitle:
            "I caricamenti vengono scritti nella directory temporanea del sistema operativo. Questo può rompersi in sandboxes più rigide.",
        },
      },
    },
    workspaceDirectory: {
      title: "Directory del workspace",
      footer:
        "Usata solo quando la posizione di caricamento è impostata su Directory del workspace.",
      uploadsDirectory: {
        title: "Directory degli upload",
        promptTitle: "Directory degli upload",
        promptMessage:
          "Inserisci una directory relativa al workspace (niente percorsi assoluti, niente ..).",
        invalidDirectoryTitle: "Directory non valida",
        invalidDirectoryMessage: "Usa un percorso relativo come `.happier/uploads`.",
      },
    },
    sourceControlIgnore: {
      title: "Ignore nel controllo di versione",
      footer:
        "Gli ignore solo locali evitano commit accidentali. Se scegli .gitignore, questo può modificare un file tracciato.",
      options: {
        gitInfoExclude: {
          title: "Ignora localmente (.git/info/exclude) (consigliato)",
          subtitle:
            "Evita commit accidentali senza modificare file del repository.",
        },
        gitignore: {
          title: "Ignora tramite .gitignore",
          subtitle:
            "Scrive una voce nel file .gitignore del workspace (può essere committata).",
        },
        none: {
          title: "Non scrivere regole di ignore",
          subtitle:
            "I caricamenti potrebbero essere rilevati dal controllo di versione a seconda della configurazione del repo.",
        },
      },
      writeIgnoreRules: {
        title: "Scrivi regole di ignore",
      },
    },
    limits: {
      title: "Limiti",
      footer:
        "Questi limiti sono applicati dal gestore locale di upload del CLI (best-effort).",
      invalidValueTitle: "Valore non valido",
      maxAttachmentSize: {
        title: "Dimensione massima allegato (byte)",
        promptTitle: "Dimensione massima allegato (byte)",
        promptMessage: "Esempio: 26214400 per 25MB.",
        invalidValueMessage: "Inserisci un numero tra 1024 e 1073741824.",
      },
    },
  },

  settingsSourceControl: {
    title: 'File e controllo sorgente',
    editor: 'Editor file',
    editorFooter: 'Configura il comportamento dell’editor di file.',
    editorAutoSave: 'Salvataggio automatico',
    editorAutoSaveDescription: 'Salva automaticamente i file dopo la modifica.',
    markdownEditMode: {
      title: 'Modalita di modifica Markdown predefinita',
      footer: 'Scegli come si aprono i file Markdown per la modifica. La modalita avanzata offre un editor WYSIWYG; la modalita grezza modifica direttamente il sorgente Markdown. I file che non possono essere convertiti in modo sicuro in entrambe le direzioni si aprono sempre come grezzi.',
      options: {
        rich: {
          title: 'Avanzata (WYSIWYG)',
          subtitle: 'Modifica Markdown visivamente con formattazione in tempo reale.',
        },
        raw: {
          title: 'Testo grezzo',
          subtitle: 'Modifica direttamente il sorgente Markdown.',
        },
      },
      disabledReason: {
        mdx: 'Modifica come testo grezzo perche questo e un file MDX.',
        tooLarge: 'Modifica come testo grezzo perche questo file e troppo grande per l\'editor avanzato.',
        referenceLinks: 'Modifica come testo grezzo perche questo file contiene link in stile riferimento.',
        footnotes: 'Modifica come testo grezzo perche questo file contiene note a pie di pagina.',
        htmlOrJsx: 'Modifica come testo grezzo perche questo file contiene HTML o JSX.',
      },
    },
    commitStrategy: {
      title: "Strategia di commit",
      footer:
        "Il commit atomico evita interferenze tra agenti nell’indice. Lo staging Git abilita flussi interattivi di include/exclude.",
      options: {
        atomic: {
          title: "Commit atomico (consigliato)",
          subtitle:
            "Nessuno staging live nell’indice del repository. Effettua il commit di tutte le modifiche in sospeso in una sola operazione RPC.",
        },
        gitStaging: {
          title: "Workflow di staging Git",
          subtitle:
            "Abilita include/exclude e staging parziale per riga per i repository Git.",
        },
      },
    },
    gitRoutingPreference: {
      title: "Preferenza di instradamento per .git",
      footer:
        "Seleziona quale backend preferire quando la modalità del repository è .git.",
      options: {
        git: {
          title: "I repository .git usano Git",
          subtitle: "Predefinito e consigliato per compatibilità.",
        },
        sapling: {
          title: "I repository .git preferiscono Sapling",
          subtitle:
            "Usa il backend Sapling quando sono disponibili sia Git che Sapling.",
        },
      },
    },
    remoteConfirmation: {
      title: "Conferma remota",
      footer: "Controlla se le operazioni pull/push richiedono conferma.",
      pull: {
        title: "Chiedi prima del pull",
        subtitle: "Mostra una conferma prima di scaricare modifiche remote.",
      },
      push: {
        title: "Chiedi prima del push",
        subtitle: "Mostra una conferma prima di inviare commit locali.",
      },
    },
    pushRejectionRecovery: {
      title: "Recupero dopo rifiuto push",
      footer:
        "Comportamento quando il push viene rifiutato perché il branch è indietro rispetto all’upstream.",
      options: {
        promptFetch: {
          title: "Chiedi prima di fare fetch",
          subtitle:
            "Chiede prima di eseguire fetch quando il push non fast-forward viene rifiutato.",
        },
        autoFetch: {
          title: "Fetch automatico",
          subtitle:
            "Esegue automaticamente fetch dopo un rifiuto push non fast-forward.",
        },
        manual: {
          title: "Recupero manuale",
          subtitle:
            "Non eseguire fetch automaticamente dopo il rifiuto del push.",
        },
      },
    },
    commitMessageGenerator: {
      title: "Generatore di messaggi di commit",
      footer:
        "Opzionale: genera suggerimenti per i messaggi di commit con un’attività LLM one-shot. Richiede supporto per execution runs sul daemon.",
      backendItemTitle: ({ backendId }: { backendId: string }) =>
        `Backend generatore: ${backendId}`,
      backendItemSubtitle:
        "ID backend usato per la generazione one-shot dei messaggi di commit.",
      backendPromptTitle: "Backend messaggio di commit",
      backendPromptMessage: "Inserisci l’ID del backend",
      instructionsPlaceholder: "Istruzioni per il messaggio di commit",
    },
    commitAttribution: {
      title: "Attribuzione commit",
      footer:
        "Quando abilitato, i messaggi di commit generati dall’IA includeranno i crediti Co-Authored-By.",
      includeCoAuthoredBy: {
        title: "Includi Co-Authored-By",
      },
    },
    filesDisplay: {
      title: "Visualizzazione file",
      footer:
        "L’evidenziazione della sintassi è sperimentale e può essere disabilitata per diff molto grandi.",
      diffRenderer: {
        options: {
          pierre: {
            title: "Renderer diff: Pierre",
            subtitle:
              "Miglior rendering dei diff su web/desktop. Usa una pipeline con worker e fa fallback in modo sicuro se non disponibile.",
          },
          happier: {
            title: "Renderer diff: Happier",
            subtitle:
              "Renderer di fallback per compatibilità e risoluzione problemi.",
          },
        },
      },
      diffPresentation: {
        options: {
          unified: {
            title: "Layout diff: Unificato",
            subtitle:
              "Vista in linea (una colonna). Ideale per schermi stretti e scansione rapida.",
          },
          split: {
            title: "Layout diff: Affiancato",
            subtitle:
              "Vista divisa (due colonne). Ideale per schermi grandi e confronti precisi.",
          },
        },
      },
      syntaxHighlighting: {
        options: {
          off: {
            title: "Evidenziazione sintassi: Disattivata",
            subtitle:
              "Mostra diff e file come testo monospaziato semplice.",
          },
          simple: {
            title: "Evidenziazione sintassi: Semplice",
            subtitle:
              "Evidenziazione rapida basata su token per linguaggi comuni.",
          },
          advanced: {
            title: "Evidenziazione sintassi: Avanzata",
            subtitle:
              "Evidenziazione più fedele su web/desktop; fallback a semplice su native.",
          },
        },
      },
      changedFilesDensity: {
        options: {
          comfortable: {
            title: "Densità file modificati: Confortevole",
            subtitle:
              "Righe più grandi con sottotitoli file e stato più chiari.",
          },
          compact: {
            title: "Densità file modificati: Compatta",
            subtitle:
              "Righe più piccole per una scansione più facile quando cambiano molti file.",
          },
        },
      },
    },
    backends: {
      backendGroupTitle: ({ backendTitle }: { backendTitle: string }) =>
        `Backend: ${backendTitle}`,
      defaultDiffItemTitle: ({
        backendTitle,
        diffModeTitle,
      }: {
        backendTitle: string;
        diffModeTitle: string;
      }) => `Diff predefinito di ${backendTitle}: ${diffModeTitle}`,
      defaultDiffItemSubtitle:
        "Modalità predefinita quando si visualizzano file con delta inclusi e in sospeso.",
    },
    diffMode: {
      pending: "In attesa",
      combined: "Combinato",
      included: "Incluso",
    },
  },

  settingsDesktop: {
    nativeTitleBarTitle: 'Usa la barra del titolo di Windows',
    windowControlsLoadFailed: 'Impossibile caricare le impostazioni dei controlli della finestra.',
    nativeTitleBarSubtitle: 'Mostra la cornice e i controlli della finestra standard di Windows.',
    nativeTitleBarChangeFailed: 'Impossibile modificare la barra del titolo. Riprova.',
    nativeTitleBarPersistenceFailed: 'Impossibile caricare o salvare la preferenza della barra del titolo. Modificala di nuovo per riprovare.',
    title: 'Scrivania',
    footer: 'Controlla come si comporta Happier su questo computer.',
    backgroundServiceTitle: 'Restare raggiungibile in background',
    backgroundServiceSubtitle: 'Questo computer continua a rispondere dopo che esci da Happier, su ogni relay a cui è connesso: Happier si avvia all\u2019accesso e resta nella barra dei menu o nell\u2019area di notifica. Se lo disattivi, uscire da Happier arresta il servizio in background, e telefono e browser non potranno raggiungerlo finché non riapri l\u2019app.',
    backgroundServiceUnknown: 'La riga di comando di Happier su questo computer non indica se il servizio in background si avvia all’accesso.',
    backgroundServiceNotSetUp: 'Disponibile dopo aver configurato questo computer.',
    backgroundServiceChangeFailed: 'La modifica non è andata a buon fine. Riprova.',
    trayOpen: 'Apri Happier',
    trayQuit: 'Esci da Happier',
    trayQuitKeepServices: 'Esci da Happier (i servizi in background restano attivi)',
    trayQuitStopServices: 'Esci da Happier e ferma i servizi in background',
    trayOpenInHappier: 'Apri in Happier',
    traySettings: 'Impostazioni…',
    trayStartAtLogin: 'Avvia all’accesso',
    trayStopAndQuit: 'Esci da Happier (arresta i servizi in background)',
    trayStart: 'Avvia',
    trayRestart: 'Riavvia',
    trayStop: 'Arresta',
    trayUserOwned: 'Configurato fuori da Happier',
    trayChecking: 'Controllo dei servizi in background…',
    trayReadFailed: 'Impossibile leggere i servizi in background',
    trayIncomplete: 'Alcuni servizi in background non sono stati letti',
    trayNoServices: 'Questo computer non è ancora configurato',
    trayWorking: 'In corso…',
    trayStopConfirmTitle: ({ relay }: { relay: string }) => `Arrestare il servizio in background di Happier per ${relay}?`,
    trayStopConfirmBody: ({ relay }: { relay: string }) => `Le sessioni degli agenti in esecuzione su questo computer per ${relay} termineranno, e telefono e browser non potranno raggiungerlo lì finché non si riavvia.`,
    trayStopAllConfirmTitle: 'Arrestare i servizi in background di Happier e uscire?',
    trayStopAllConfirmBody: 'Le sessioni degli agenti in esecuzione su questo computer termineranno, e telefono e browser non potranno raggiungerlo finché non riapri Happier.',
    trayStopConfirmAction: 'Arresta',
    trayActionFailedTitle: 'Non è andato a buon fine',
    trayQuitWaitForSystemTasks: "Happier sta ancora configurando o rimuovendo componenti. Attendi il completamento, poi prova di nuovo a uscire.",
    trayLoginItemFailed: 'Impossibile aggiornare l’elemento di login di Happier',
    traySessions: ({ count }: { count: string }) => `Sessioni: ${count}`,
    closeStopTitle: 'Ci sono ancora sessioni agente in corso',
    closeStopBody: 'Chiudere Happier arresta il servizio in background su questo computer e termina le sessioni in esecuzione qui.',
    closeStopUnknownTitle: 'Arrestare il servizio in background?',
    closeStopUnknownBody: 'Happier non vede quali sessioni sono in esecuzione su questo computer. Chiuderlo arresta il servizio in background e termina quelle attive.',
    closeStopConfirm: 'Arresta comunque',
    closeStopKeep: 'Lascialo in esecuzione',
    closeStopFailedBody: 'Happier non è riuscito a fermare i servizi in background, quindi resta nella barra dei menu o nell’area di notifica, da dove puoi riprovare.',
  },

  settingsPets: {
    title: 'Mascotte',
    previewTitle: 'Compagno Blink',
    previewSubtitle: 'Un piccolo compagno per lo stato della sessione e le revisioni da seguire.',
    disabledTitle: 'Le mascotte sono disattivate',
    disabledSubtitle: 'Attiva Mascotte in Funzioni per usare i compagni su questo dispositivo.',
    disabledByServerTitle: 'Questo server ha disattivato le mascotte',
    disabledByServerSubtitle: 'L’amministratore ha disattivato i compagni mascotte per questo server.',
    accountTitle: 'Impostazione predefinita account',
    enabledTitle: 'Attiva mascotte',
    enabledSubtitle: 'Mostra le superfici di compagnia per questo account.',
    companionSizeTitle: 'Dimensione mascotte',
    companionSizeSubtitle: 'Regola la dimensione del compagno su questo dispositivo.',
    companionSizeValue: ({ percent }: { percent: number }) => `${percent}%`,
    deviceOverrideTitle: 'Usa su questo dispositivo',
    deviceOverrideSubtitle: 'Sovrascrivi localmente l’impostazione mascotte dell’account.',
    sourceTitle: 'Origine mascotte',
    builtInSubtitle: 'Incluso in Happier.',
    builtInBlinkSubtitle: 'Trasforma i segnali di sessione in piccole luci di stato tranquille.',
    builtInFurySubtitle: 'Stressa i flussi difficili prima che arrivino in produzione.',
    builtInMiloSubtitle: 'Tiene ordinata la UI e sonnecchia sui test falliti.',
    builtInOliSubtitle: 'Spedisce fix furtivi prima che la build se ne accorga.',
    builtInTitiSubtitle: 'Smista le note di release con attenzione da staff senior.',
    localLibraryTitle: 'Questo dispositivo',
    localLibraryFooter: 'Le mascotte locali restano su questo dispositivo salvo importazione nell’account.',
    helpDocsTitle: 'Aiuto mascotte',
    helpDocsSubtitle: 'Apri la documentazione Happier per configurazione e risoluzione problemi.',
    detectCodexPetsTitle: 'Rileva mascotte Codex',
    detectCodexPetsSubtitle: 'Cerca mascotte compatibili nelle home Codex locali.',
    detectedCodexPetsTileSubtitle: 'Trovata in Codex e pronta a unirsi a questo dispositivo.',
    detectedCodexPetsEmptyTitle: 'Nessuna mascotte Codex trovata',
    detectedCodexPetsEmptySubtitle: 'Creane una in Codex, quindi esegui di nuovo il rilevamento.',
    detectedCodexPetsErrorTitle: 'Impossibile rilevare mascotte Codex',
    detectedCodexPetsErrorSubtitle: 'Controlla che il daemon sia connesso e riprova.',
    detectedCodexPetsNoTargetTitle: 'Nessun daemon disponibile',
    detectedCodexPetsNoTargetSubtitle: 'Avvia Happier su questo computer, quindi rileva di nuovo le mascotte Codex.',
    detectedCodexPetsDaemonMismatchTitle: 'Aggiorna il daemon per rilevare mascotte',
    detectedCodexPetsDaemonMismatchSubtitle: 'Questo daemon non espone ancora il rilevamento mascotte. Aggiorna lo stack e riprova.',
    useOnThisDeviceTitle: 'Usa su questo dispositivo',
    useOnThisDeviceSubtitle: 'Seleziona una mascotte locale senza modificare il valore predefinito dell’account.',
    importedLocalSubtitle: 'Importata da Codex su questo dispositivo.',
    removeFromDeviceTitle: 'Rimuovi dal dispositivo',
    removeFromDeviceSubtitle: 'Rimuovi questa mascotte locale da questo dispositivo.',
    accountLibraryTitle: 'Libreria account',
    accountLibraryFooter: 'Le mascotte sincronizzate sono disponibili sui dispositivi con accesso.',
    accountPetTileSubtitle: 'Sincronizzata dal tuo account.',
    removeFromDeviceDaemonErrorTitle: 'Rimossa localmente; pulizia del daemon non riuscita',
    removeFromDeviceDaemonErrorSubtitle: ({ code }: { code: string }) => `La mascotte è stata rimossa dall’elenco di questo dispositivo, ma la pulizia del daemon ha restituito ${code}.`,
    importToDeviceDaemonErrorTitle: 'Impossibile importare la mascotte',
    importToDeviceDaemonErrorSubtitle: ({ code }: { code: string }) => `Il daemon non ha potuto importare questa mascotte. Rileva di nuovo le mascotte Codex e riprova. (${code})`,
    importToAccountTitle: 'Importa nell’account',
    importToAccountSubtitle: 'Carica una mascotte locale compatibile per usarla tra dispositivi.',
    desktopOverlayTitle: 'Sovrapposizione desktop',
    overlayTrayTitle: 'Attività della mascotte',
    overlayStatusWaiting: 'In attesa',
    overlayStatusFailed: 'Non riuscito',
    overlayStatusReview: 'Revisione',
    overlayStatusRunning: 'In esecuzione',
    overlayQuickReplyPlaceholder: 'Risposta rapida',
    overlayReplyAction: 'Rispondi',
    overlayQuickReplyAction: 'Invia risposta rapida',
    overlayDismissAction: 'Ignora attività',
    overlayTuckAction: 'Nascondi',
    overlayClosePetAction: 'Chiudi mascotte',
    desktopOverlayEnabledTitle: 'Attiva sovrapposizione desktop',
    desktopOverlayEnabledSubtitle: 'Mostra la mascotte in una finestra desktop trasparente.',
    desktopOverlayDeviceOverrideTitle: 'Sovrapposizione desktop su questo dispositivo',
    desktopOverlayVisibilityModeTitle: 'Visibilità della sovrapposizione su questo dispositivo',
    desktopOverlayVisibilityModeSubtitle: 'Scegli quando la mascotte desktop appare localmente.',
    desktopOverlayResetPositionTitle: 'Ripristina posizione',
    desktopOverlayResetPositionSubtitle: 'Riporta la sovrapposizione nell’angolo in basso a destra.',
    overrideInherit: 'Valore account',
    overrideEnabled: 'Attivato',
    overrideDisabled: 'Disattivato',
    visibilityModeInherit: 'Valore account',
    visibilityModeAlwaysWhenEnabled: 'Sempre quando attiva',
    visibilityModeAttentionOrActive: 'Attenzione o attività',
    visibilityModeAttentionOnly: 'Solo attenzione',
  },

  settingsNotifications: {
        mutePhoneWhenComputerFocusedTitle: "Silenzia il telefono quando il computer è attivo",
        mutePhoneWhenComputerFocusedSubtitle: "Silenzia le notifiche Pronto e le richieste mentre una finestra di Happier su un computer ha il focus. Riprendono quando nessuna finestra su computer ha il focus.",
    badges: {
      title: "Badge su questo dispositivo",
      footer:
        "Scegli quale attività contribuisce al badge dell’icona dell’app su questo dispositivo.",
      enabledTitle: "Abilita badge",
      enabledSubtitle: "Mostra un badge sull’icona dell’app quando un’attività richiede attenzione",
      unreadTitle: "Sessioni non lette",
      unreadSubtitle: "Conta le sessioni con attività non letta nella trascrizione",
      permissionRequestsTitle: "Richieste di autorizzazione",
      permissionRequestsSubtitle: "Conta le sessioni in attesa di approvazione",
      userActionsTitle: "Richieste di azione",
      userActionsSubtitle: "Conta le sessioni in attesa di una risposta o conferma",
      queuedTitle: "Input utente in coda",
      queuedSubtitle: "Conta le sessioni con lavoro in coda che devi ancora inviare",
      friendRequestsTitle: "Richieste di amicizia",
      friendRequestsSubtitle: "Aggiungi le richieste di amicizia in arrivo al badge numerico",
      desktopDotTitle: "Puntino nel dock desktop",
      desktopDotSubtitle: "Su desktop, mostra un puntino quando esiste solo attività inbox non numerica",
    },
    local: {
      title: "Notifiche locali su questo dispositivo",
      footer: "Questi controlli influiscono su come le notifiche appaiono su questo dispositivo specifico.",
      enabledSubtitle: "Consenti a questo dispositivo di mostrare notifiche locali",
      readyTitle: "Pronto",
      readySubtitle: "Mostra una notifica locale quando un turno termina",
      readyPreviewTitle: "Anteprime dei messaggi pronti",
      readyPreviewSubtitle: "Includi l’ultimo messaggio dell’assistente nelle notifiche di pronto su questo dispositivo",
      requestPreviewTitle: "Anteprime delle richieste",
      requestPreviewSubtitle: "Includi comandi da autorizzare, domande e opzioni di risposta. Potrebbero apparire sulla schermata di blocco.",
      permissionRequestsTitle: "Richieste di autorizzazione",
      permissionRequestsSubtitle: "Mostra una notifica locale quando una sessione richiede approvazione",
      userActionsTitle: "Richieste di azione",
      userActionsSubtitle: "Mostra una notifica locale quando una sessione richiede il tuo input",
    },
    desktop: {
      title: "Notifiche desktop",
      footer: "Verifica la consegna delle notifiche locali per questa app desktop.",
      permission: {
        title: "Permesso di sistema",
        checkingSubtitle: "Controllo del permesso notifiche di macOS",
        grantedSubtitle: "macOS consente a questa app di inviare notifiche",
        notGrantedSubtitle: "Tocca per richiedere il permesso notifiche di macOS",
        errorSubtitle: "Impossibile leggere il permesso notifiche di macOS",
      },
    },
    push: {
      title: "Notifiche push",
      footer:
        "Queste notifiche vengono inviate dal tuo CLI tramite Expo quando la sessione richiede attenzione.",
      enabledSubtitle: "Consenti le notifiche push su questo account",
      troubleshootTitle: "Risoluzione problemi",
      troubleshootSubtitle: "Vedi permessi e dispositivi registrati",
    },
    connectedServices: {
      title: "Ripristino provider",
      footer: "Controlla le notifiche di cambio account e recupero quota.",
      accountSwitch: {
        title: "Cambi account",
        subtitle: "Notifica quando Happier passa automaticamente un provider a un altro account collegato",
      },
      quotaBlocked: {
        title: "Quota bloccata",
        subtitle: "Notifica quando un provider non può continuare perché la quota è esaurita",
      },
      quotaRecovered: {
        title: "Quota recuperata",
        subtitle: "Notifica quando un provider bloccato può continuare di nuovo",
      },
    },
    pushPriming: {
        title: 'Attivare le notifiche?',
        body: 'Happier può avvisarti quando un agente termina, richiede una decisione sui permessi o è in attesa. Puoi modificarlo in qualsiasi momento nelle Impostazioni.',
        accept: 'Attiva',
        decline: 'Non ora',
        blockedTitle: 'Le notifiche sono bloccate',
        blockedBody: 'Le notifiche sono disattivate per questa app nelle impostazioni di sistema. Apri le impostazioni per consentirle.',
        openSettings: 'Apri impostazioni',
        openSettingsFailed: 'Impossibile aprire le impostazioni di sistema.',
    },
    pushTroubleshooting: {
            remoteTest: {
                title: "Invia un test remoto",
                subtitle: "Invia una vera notifica push a questo telefono tramite una macchina connessa a questa Home.",
                notRegistered: "Registra il token di questo telefono, poi riprova.",
                noMachine: "Connetti una macchina a questa Home per inviare un test remoto.",
                accepted: "Il servizio push ha accettato il test. Questo non conferma che il telefono l’abbia ricevuto o mostrato. Controlla le notifiche.",
                rejected: "Il servizio push non ha confermato l’accettazione. Controlla le notifiche e la registrazione prima di riprovare.",
                invalidCredentials: "Il provider push ha rifiutato le credenziali di questa app. Controlla la configurazione APNs o FCM.",
                unsupported: "Aggiorna la CLI Happier della macchina connessa per inviare test remoti.",
                unconfirmed: "Non è stato possibile confermare il risultato. La richiesta potrebbe ancora completarsi; controlla le notifiche prima di riprovare.",
            },
      status: {
        title: "Stato",
        footer: "Controlla l’impostazione dell’account, il permesso del sistema e la registrazione sul server.",
        accountSettingTitle: "Impostazione account",
        accountSettingEnabledSubtitle: "Le notifiche push sono abilitate per questo account",
        accountSettingDisabledSubtitle: "Le notifiche push sono disabilitate per questo account",
      },
      permission: {
        title: "Permesso",
        loading: "Caricamento…",
        loadingSubtitle: "Verifica dei permessi di notifica",
        runtimeUnavailable: 'Non disponibile',
        runtimeUnavailableSubtitle: 'Non è stato possibile raggiungere il servizio di notifiche su questo dispositivo.',
        runtimeTimeoutSubtitle: 'Il servizio di notifiche non ha risposto. Verifica la connessione al server di sviluppo e riprova.',
        unsupported: "Non supportato",
        unsupportedSubtitle: "I permessi push non sono disponibili sul web.",
        allowed: "Consentito",
        allowedSubtitle: "Le notifiche sono consentite per questa app.",
        denied: "Negato",
        notRequested: "Non richiesto",
        canAskAgainSubtitle: "Tocca per richiedere il permesso.",
        openSettingsSubtitle: "Tocca per aprire le impostazioni di sistema.",
      },
      token: {
        title: "Questo dispositivo",
        subtitle: ({ fingerprint }: { fingerprint: string }) =>
          `Token attuale: ${fingerprint}`,
        unavailableSubtitle: "Impossibile leggere un token push di Expo.",
        checkingSubtitle: 'Lettura del token di questo dispositivo…',
        runtimeUnavailableSubtitle: 'Non è stato possibile raggiungere il servizio di notifiche su questo dispositivo.',
        runtimeTimeoutSubtitle: 'Il servizio di notifiche non ha risposto in tempo.',
        deviceUnavailableSubtitle: 'Questa build non può fornire un token push. Verifica che le notifiche push siano abilitate per questa build.',
        registered: "Registrato",
      },
      actions: {
        title: "Azioni",
        footer: "Usa questi passaggi se le notifiche push non arrivano.",
        requestPermissionTitle: "Richiedi permesso",
        requestPermissionSubtitle: "Chiedi al sistema il permesso di notifica.",
        reregisterTitle: "Ri-registrare il token",
        reregisterSubtitle: "Invia di nuovo il token di questo dispositivo al server.",
        refreshTitle: "Aggiorna",
        refreshSubtitle: "Ricarica permesso, token e dispositivi sul server.",
      },
      devices: {
        title: "Dispositivi registrati",
        footer: ({ count, serverUrl }: { count: string; serverUrl: string }) =>
          `${count} token${Number(count) === 1 ? "" : "s"} su ${serverUrl}`,
        emptyTitle: "Nessun dispositivo",
        emptySubtitle: "Nessun token push è registrato sul server per questo account.",
        clientServerUrl: ({ url }: { url: string }) => `Server: ${url}`,
        registeredAt: ({ at }: { at: string }) => `Registrato: ${at}`,
        lastSeenAt: ({ at }: { at: string }) => `Ultima attività: ${at}`,
        thisDevice: "Questo dispositivo",
      },
      loadError: "Impossibile caricare lo stato delle notifiche push.",
      authRequired: "Accedi per gestire le notifiche push.",
      remove: {
        confirmTitle: "Rimuovi dispositivo",
        confirmBody: ({ fingerprint }: { fingerprint: string }) =>
          `Rimuovere il token push ${fingerprint}?`,
        error: "Impossibile rimuovere il token push.",
      },
    },
    webhooks: {
      title: "Notifiche webhook",
      footer: "Invia notifiche di attività remota a endpoint webhook aggiuntivi su questo account.",
      addTitle: "Aggiungi webhook",
      addSubtitle: "Consegna le notifiche a un altro endpoint",
      emptyTitle: "Nessun canale webhook",
      emptySubtitle: "Aggiungi un webhook per inviare eventi di attività remota fuori da Expo push.",
      enabledTitle: "Abilita webhook",
      enabledSubtitle: "Le notifiche webhook sono abilitate",
      disabledSubtitle: "Le notifiche webhook sono disabilitate",
      channelEnabledSubtitle: "Consenti a questo endpoint di ricevere notifiche di attività",
      urlPromptTitle: "URL webhook",
      urlPromptSubtitle: "Inserisci l’URL di destinazione per questo webhook di notifica.",
      urlPromptPlaceholder: "https://hooks.example.test/notify",
      invalidUrlTitle: "URL webhook non valido",
      invalidUrlSubtitle: "Inserisci un URL HTTP o HTTPS valido.",
      deleteTitle: "Rimuovi webhook",
      deleteConfirm: ({ url }: { url: string }) =>
        `Interrompere l’invio delle notifiche a ${url}?`,
      signingSecretTitle: "Segreto di firma",
      signingSecretEmptySubtitle: "Aggiungi un segreto condiviso per firmare i payload webhook",
      signingSecretConfiguredSubtitle: "I payload webhook sono firmati con un segreto condiviso",
      signingSecretPromptTitle: "Segreto di firma webhook",
      signingSecretPromptSubtitleAdd: "Inserisci un segreto condiviso per firmare il payload di questo webhook.",
      signingSecretPromptSubtitleReplace: "Inserisci un nuovo segreto condiviso per sostituire l’attuale segreto di firma.",
      signingSecretPromptPlaceholder: "shared-secret",
      signingSecretClearAction: "Cancella segreto",
      readyTitle: "Pronto",
      readySubtitle: "Invia quando un turno termina e l’agente è in attesa del tuo comando",
      readyPreviewTitle: "Anteprime dei messaggi pronti",
      readyPreviewSubtitle: "Includi il testo dell’ultimo messaggio dell’assistente nelle notifiche di pronto per questo webhook",
      requestPreviewTitle: "Anteprime delle richieste",
      requestPreviewSubtitle: "Includi comandi da autorizzare, domande e opzioni di risposta nei dati di questo webhook.",
      permissionRequestsTitle: "Richieste di autorizzazione",
      permissionRequestsSubtitle: "Invia quando una sessione è bloccata in attesa di approvazione",
      userActionsTitle: "Richieste di azione",
      userActionsSubtitle: "Invia quando una sessione richiede una risposta o conferma",
    },
    foregroundBehavior: {
      title: "Notifiche in-app",
      footer:
        "Controlla le notifiche mentre usi l'app. Le notifiche per la sessione che stai visualizzando vengono sempre silenziate.",
      full: "Complete",
      fullDescription: "Mostra banner e riproduci suono",
      silent: "Silenziose",
      silentDescription: "Mostra banner senza suono",
      off: "Disattivate",
      offDescription: "Solo badge, nessun banner",
    },
    types: {
      title: "Tipi",
      footer:
        "Disattiva i singoli tipi se vuoi ricevere solo alcuni avvisi.",
      ready: {
        title: "Pronto",
        subtitle:
          "Notifica quando un turno termina e l’agente è in attesa del tuo comando",
      },
      readyPreview: {
        title: "Anteprime dei messaggi pronti",
        subtitle: "Includi il testo dell’ultimo messaggio dell’assistente nelle notifiche push per i turni pronti",
      },
      requestPreview: {
          title: "Anteprime delle richieste",
          subtitle: "Includi comandi da autorizzare, domande e opzioni di risposta. Potrebbero apparire sulla schermata di blocco.",
      },
      permissionRequests: {
        title: "Richieste di autorizzazione",
        subtitle:
          "Notifica quando una sessione è bloccata in attesa di un’approvazione",
      },
      userActions: {
        title: "Richieste di azione",
        subtitle: "Notifica quando una sessione richiede una risposta o una conferma",
      },
    },
  },

    notifications: {
        permissionActionNeedsReview: "Non è stato possibile confermare la risposta inviata dalla notifica. Controlla le richieste in sospeso prima di rispondere di nuovo.",
        permissionActionReviewUnavailable: "Impossibile aprire l’Home e l’account di questa risposta. Controlla la connessione e l’accesso nelle impostazioni, poi le richieste in sospeso.",
      actions: {
            reviewPendingRequests: "Controlla le richieste in sospeso",
            questionReply: "Rispondi",
            questionPlaceholder: "La tua risposta",
        allow: 'Consenti',
        deny: 'Nega',
        answer: 'Rispondi',
      },
      activity: {
        defaultSessionTitle: "Sessione",
        readyFallbackBody: "Turno terminato. Apri la sessione per continuare.",
        permissionFallbackBody: "Approvazione richiesta.",
        userActionFallbackBody: "Questa sessione richiede il tuo input.",
        requestLabels: {
            command: "Comando",
            file: "File",
            selectOne: "Seleziona una risposta",
            selectMultiple: "Seleziona più risposte",
            customAnswer: "Risposta personalizzata consentita",
            localMessages: "Messaggi locali",
            remoteMessages: "Messaggi remoti",
        },
      },
      channels: {
        default: 'Predefinito',
        permissionRequests: 'Richieste di autorizzazione',
        userActionRequests: 'Richieste di azione',
      },
    },

  settingsProviders: {
        sessionRetention: {
            invalidSettings: "Correggi il JSON delle impostazioni Claude e riconnetti il computer per riprovare.",
            permissionDenied: "Consenti l’accesso al file delle impostazioni Claude e riconnetti il computer.",
            writeFailed: "Impossibile salvare le impostazioni Claude. Controlla l’accesso al file e riconnetti il computer.",
            managedUnreadable: "Impossibile leggere le impostazioni dell’organizzazione. Controlla i permessi in Claude prima di modificare la conservazione.",
            group: "Gruppo",
            title: "Conservazione sessioni",
            footer: "Configura la conservazione di Claude a livello utente su tutte le tue macchine. Le impostazioni del progetto, dell’organizzazione o di avvio esplicito possono sostituirla.",
            policy: "Conserva cronologia locale",
            unmanaged: "Mantieni impostazioni esistenti",
            unmanagedHint: "Interrompi la gestione; le modifiche precedenti restano.",
            providerDefault: "Predefinito Claude",
            providerDefaultHint: "Rimuovi il periodo utente e usa quello predefinito di Claude.",
            year: "1 anno (365 giorni)",
            century: "100 anni (36.500 giorni)",
            custom: "Giorni personalizzati",
            customDays: "Numero di giorni",
            invalidDays: "Inserisci un numero intero positivo di giorni.",
            machines: "Stato dei computer",
            noMachines: "I computer associati appariranno qui.",
            native: "Claude nativo",
            profile: "Profilo",
            applied: "Configurato",
            unmanagedStatus: "Non gestito",
            pending: "In attesa del computer",
            unknown: "Aggiorna il daemon per vedere lo stato",
            error: "Impossibile applicare la conservazione",
            managed: "Le regole dell’organizzazione possono prevalere sulla conservazione",
            offline: "Offline · ultimo stato confermato",
            confirmTitle: "Ridurre la conservazione Claude?",
            confirmBody: "Un periodo più breve può consentire a Claude di eliminare la vecchia cronologia locale. La cronologia eliminata non è recuperabile. Le impostazioni del progetto o dell’organizzazione possono prevalere.",
            confirmAction: "Applica conservazione",
        },
        title: "Impostazioni del provider IA",
        entrySubtitle: "Configura opzioni specifiche del provider",
        footer:
        "Configura opzioni specifiche del provider. Queste impostazioni possono influire sul comportamento della sessione.",
      configuration: 'Configurazione',
      cliConnection: 'Connessione CLI',
      capabilities: 'Capacità',
      models: 'Modelli',
      providerSubtitle: "Impostazioni specifiche del provider",
      stateEnabled: "Abilitato",
      stateDisabled: "Disabilitato",
      channelStable: "Stabile",
      channelExperimental: "Sperimentale",
      supported: "Supportato",
      notSupported: "Non supportato",
      allowed: "Consentito",
      notAllowed: "Non consentito",
      notAvailable: "Non disponibile",
      enabledTitle: "Abilitato",
      enabledSubtitle: "Usa questo backend in selettori, profili e sessioni",
      releaseChannelTitle: "Canale di rilascio",
      capabilitiesTitle: "Funzionalità",
      resumeSupportTitle: "Supporto ripresa",
      sessionModeSupportTitle: "Supporto modalità sessione",
      runtimeModeSwitchingTitle: "Cambio modalità in runtime",
      localControlTitle: "Controllo locale",
      resumeSupportSupported: "Supportato",
      resumeSupportSupportedExperimental: "Supportato (sperimentale)",
      resumeSupportNotSupported: "Non supportato",
      sessionModeNone: "Nessuna modalità ACP",
      sessionModeAcpPolicyPresets: "Preset policy ACP",
      sessionModeAcpAgentModes: "Modalità agente ACP",
      sessionModeDynamicPolicyModes: "Modalità dinamiche di policy",
      sessionModeDynamicAgentModes: "Modalità dinamiche dell'agente",
      sessionModeStaticAgentModes: "Modalità agente statiche",
      runtimeSwitchNone: "Nessun cambio in runtime",
      runtimeSwitchMetadataGating: "Limitato dai metadati",
      runtimeSwitchAcpSetSessionMode: "ACP: setSessionMode",
      runtimeSwitchSessionModeApi: "API modalità sessione",
      runtimeSwitchProviderNative: "Nativo del provider",
      modelsTitle: "Modelli",
      modelSelectionTitle: "Selezione modello",
      freeformModelIdsTitle: "ID modello liberi",
      defaultModelTitle: "Modello predefinito",
      catalogModelListTitle: "Elenco modelli catalogo",
      catalogModelListEmpty: "Nessun modello di catalogo disponibile",
      dynamicModelProbeTitle: "Rilevamento dinamico modelli",
      dynamicModelProbeAuto: "Automatico",
      dynamicModelProbeStaticOnly: "Solo statico",
      nonAcpApplyScopeTitle: "Ambito applicazione modello (non-ACP)",
      nonAcpApplyScopeSpawnOnly: "Applica all'avvio sessione",
      nonAcpApplyScopeNextPrompt: "Applica al prossimo messaggio",
      acpApplyBehaviorTitle: "Comportamento applicazione modello (ACP)",
      acpApplyBehaviorSetModel: "Imposta modello in diretta",
      acpApplyBehaviorRestartSession: "Riavvia sessione",
        acpConfigOptionTitle: "ID opzione config modello ACP",
        cliConnectionTitle: "CLI e connessione",
        targetMachineTitle: "Macchina di destinazione",
        detectedCliTitle: "CLI rilevato",
      installSetupTitle: "Installazione / configurazione",
      installInfoSeeSetupGuide: "Vedi guida configurazione",
      installInfoUseProviderCliInstaller: "Usa l'installer CLI del provider",
      setup: {
          selectionFooter: "Scegli uno o più provider, poi completali uno alla volta sulla macchina selezionata.",
          startTitle: "Configura i provider",
          startDescription: "Metti in coda i provider selezionati e completa installazione e accesso in un unico flusso canonico.",
          queueTitle: "Coda configurazione provider",
          queueDescription: ({ provider }: { provider: string }) => `Completa ${provider}, poi continua con il provider successivo nella coda.`,
          activeDescription: "Provider attuale nella coda",
          activeStatus: "In corso",
          completedStatus: "Completato",
          skippedStatus: "Saltato",
          skipAction: "Salta questo provider",
          completedTitle: "Configurazione provider completata",
          completedDescription: "Hai raggiunto la fine della coda di provider selezionata.",
      },
      cliSourcePreference: {
        title: "Preferenza origine CLI",
        subtitle:
          "Scegli se Happier deve preferire la CLI di sistema o l'installazione gestita quando entrambe sono disponibili.",
        options: {
          systemFirst: {
            title: "Preferisci installazione di sistema",
            subtitle: "Preferisci la CLI già installata su questa macchina.",
          },
          managedFirst: {
            title: "Preferisci installazione gestita",
            subtitle: "Preferisci la CLI installata da Happier per questo provider.",
          },
        },
      },
      cliInstaller: {
        installTitle: ({ provider }: { provider: string }) => `Installa CLI ${provider}`,
        reinstallTitle: ({ provider }: { provider: string }) => `Reinstalla CLI ${provider}`,
        autoInstallUnavailable:
          "L’installazione automatica non è disponibile per questa macchina.",
        installSubtitle:
          "Installa la CLI del provider sulla macchina selezionata (best-effort).",
        reinstallSubtitle:
          "Esegue di nuovo l’installer del provider anche se la CLI è già presente.",
        confirmInstallTitle: ({ provider }: { provider: string }) => `Installare la CLI ${provider}?`,
        confirmReinstallTitle: ({ provider }: { provider: string }) => `Reinstallare la CLI ${provider}?`,
        confirmBody: ({ provider }: { provider: string }) =>
          `Questo eseguirà i comandi dell’installer di ${provider} sulla macchina selezionata. Continua solo se ti fidi del provider.`,
        confirmInstallConfirm: "Installa",
        confirmReinstallConfirm: "Reinstalla",
        noMachineSelected: "Nessuna macchina selezionata.",
        installNotSupported: "Installazione non supportata su questa macchina.",
        installFailed: "Installazione non riuscita.",
        installed: "Installato.",
        logPath: ({ logPath }: { logPath: string }) => `Percorso log: ${logPath}`,
      },
      setupGuideUrlTitle: "URL guida configurazione",
      authentication: {
        title: "Autenticazione",
        footer: "Controlla lo stato di autenticazione locale della CLI e avvia l'accesso quando supportato.",
        terminalTitle: "Terminale di accesso del provider",
        logInTitle: "Accedi",
        logInSubtitle: "Apri un terminale ed esegui il flusso di accesso del provider su questa macchina.",
        reauthenticateTitle: "Riautentica",
        reauthenticateSubtitle: "Apri un terminale e rinnova l'accesso del provider su questa macchina.",
        deviceCodeTitle: "Usa codice dispositivo",
        deviceCodeSubtitle: "Autenticati da una macchina remota o senza interfaccia con un codice dispositivo.",
        checkNowTitle: "Controlla ora",
        checkNowSubtitle: "Aggiorna lo stato di autenticazione locale rilevato.",
        statusTitle: "Stato",
        loggedInAsTitle: "Accesso effettuato come",
        methodTitle: "Metodo di autenticazione",
        sourceTitle: "Origine delle credenziali",
        reasonTitle: "Problema",
        lastCheckedTitle: "Ultimo controllo",
        stateUnknown: "Sconosciuto",
        stateLoggedIn: "Accesso effettuato",
        stateLoggedOut: "Disconnesso",
        methods: {
          apiKeyEnv: "Variabile d'ambiente della chiave API",
          authTokenEnv: "Variabile d'ambiente del token di autenticazione",
          credentialsFile: "File credenziali",
          oauthCli: "Accesso OAuth della CLI",
          configFile: "File di configurazione",
          gcloudAdc: "Credenziali predefinite dell'applicazione Google Cloud",
          unknown: "Sconosciuto",
        },
        reasons: {
          missingCredentials: "Credenziali mancanti",
          expired: "Credenziali scadute",
          cliMissing: "CLI non installata",
          probeFailed: "Controllo stato fallito",
          timeout: "Controllo stato scaduto",
          unsupported: "Autenticazione locale non supportata",
          interactiveBlocked: "Accesso interattivo bloccato",
          notConfigured: "Non configurato",
        },
        sources: {
          environment: "Ambiente",
          file: "File locale",
          command: "Comando",
          mixed: "Misto",
        },
      },
      connectedServiceTitle: "Servizio connesso",
      notFoundTitle: "Provider non trovato",
      notFoundSubtitle: "Questo provider non ha una schermata impostazioni.",
      noOptionsAvailable: "Nessuna opzione disponibile",
      invalidNumber: "Numero non valido",
    invalidJson: "JSON non valido",
      plugins: {
            claude: {
                title: "Claude Code",
                responseLocationOptions: {
                    app_and_terminal: { title: "App e terminale", subtitle: "Rispondi nell’app Happier o nel terminale Claude Code." },
                    app_only: { title: "Richieste nell’app", subtitle: "Usa il flusso di richieste esistente nell’app. Claude potrebbe continuare ad accettare risposte nel suo terminale." },
                    terminal_only: { title: "Solo terminale", subtitle: "Rispondi nel terminale Claude Code." },
                },
                sections: {
                    claudeModelDiscovery: {
                        title: "Rilevamento dei modelli",
                        footer: "Controlla se Happier chiede ad Anthropic quali modelli sono disponibili per l'account Claude selezionato."
                    },
                    claudeUnifiedTerminal: {
                        title: "Runtime terminale unificato",
                        footer: "Quando è attivo, Happier invia i prompt alla stessa sessione terminale di Claude Code invece di avviare un runner Agent SDK separato."
                    },
                    claudeCodeExperiments: {
                        title: "Esperimenti di Claude Code",
                        footer: "Queste impostazioni si applicano sia alle sessioni Claude locali (terminale) sia a quelle remote (Agent SDK) avviate da Happier."
                    },
                    claudeIdleReclaim: {
                        title: "Sessioni inattive",
                        footer: "Il prossimo prompt riprende la stessa sessione Claude e potrebbe richiedere un po’ più di tempo. Lo stato in memoria viene liberato. Attività in background, lavoro pianificato e checkpoint dei file la mantengono attiva. Le sessioni del terminale unificato restano attive."
                    },
                    claudeRemoteSdk: {
                        title: "Runtime classico (fallback Agent SDK)",
                        footer: "Usa il percorso Agent SDK quando il runtime terminale unificato è disattivato o non disponibile."
                    }
                },
                fields: {
                    claudeDynamicModelProbeEnabled: {
                        title: "Rileva i modelli disponibili",
                        subtitle: "Consente a Happier di interrogare Anthropic con l'account Claude selezionato. Disattiva questa opzione per usare il catalogo integrato di Happier senza leggere le credenziali native di Claude Code."
                    },
                    claudeUnifiedTerminalEnabled: {
                        title: "Usa runtime terminale unificato",
                        subtitle: "Controlla Claude tramite la sessione terminale in modo che UI e terminale condividano una sola esecuzione di Claude Code."
                    },
                    claudeUnifiedTerminalHost: {
                        title: "Host terminale",
                        subtitle: "Scegli come Happier ospita la sessione terminale condivisa di Claude.",
                        options: {
                            auto: {
                                title: "Automatico",
                                subtitle: "Usa tmux quando disponibile; altrimenti usa zellij incluso."
                            },
                            tmux: {
                                title: "tmux",
                                subtitle: "Usa l'installazione tmux di sistema."
                            },
                            zellij: {
                                title: "zellij",
                                subtitle: "Usa l'host zellij incluso con Happier."
                            }
                        }
                    },
                    claudeUnifiedTerminalQuestionResponseLocation: {
                        title: "Rispondi alle domande",
                        subtitle: "Scegli dove rispondere alle domande durante le sessioni del terminale unificato."
                    },
                    claudeUnifiedTerminalPermissionResponseLocation: {
                        title: "Approva le richieste di autorizzazione",
                        subtitle: "Scegli dove approvare le richieste di autorizzazione durante le sessioni del terminale unificato."
                    },
                    claudeUnifiedTerminalResumeChoice: {
                        title: "Ripresa di sessioni grandi",
                        subtitle: "Scegli come risponde Happier quando Claude chiede come riprendere una sessione grande.",
                        options: {
                            ask_every_time: {
                                title: "Chiedi ogni volta",
                                subtitle: "Mostra un'azione utente nella sessione ogni volta che Claude lo chiede."
                            },
                            resume_from_summary: {
                                title: "Riprendi dal riepilogo",
                                subtitle: "Usa il riepilogo di Claude per riprendere piu rapidamente le sessioni grandi."
                            },
                            resume_full_session: {
                                title: "Riprendi sessione completa",
                                subtitle: "Carica tutto il contesto della sessione quando Claude offre la scelta."
                            }
                        }
                    },
                    claudeUnifiedTerminalWorkspaceTrust: {
                        title: "Attendibilità del workspace",
                        subtitle: "Scegli come risponde Happier quando Claude chiede se considerare attendibile un workspace.",
                        options: {
                            ask_every_time: {
                                title: "Chiedi ogni volta",
                                subtitle: "Mostra nella sessione la domanda esatta sull’attendibilità del workspace."
                            },
                            always_trust_happier_workspaces: {
                                title: "Considera sempre attendibili i workspace di Happier",
                                subtitle: "Considera attendibile il prompt Claude corrente riacquisito per i workspace aperti da Happier."
                            },
                            always_reject_happier_workspaces: {
                                title: "Rifiuta sempre i workspace di Happier",
                                subtitle: "Rifiuta il prompt Claude corrente riacquisito per i workspace aperti da Happier."
                            }
                        }
                    },
                    claudeCodeIncludeInNativeHistory: {
                        title: "Mostra le sessioni in Claude Code",
                        subtitle: "Usa l’attribuzione Happier per le nuove sessioni Claude, incluse quelle Agent SDK. Disattivato mantiene le impostazioni predefinite."
                    },
                    claudeCodeExperimentalAgentTeamsEnabled: {
                        title: "Forza l’attivazione di Agent Teams",
                        subtitle: "Abilita Agent Teams sperimentale di Claude Code (sciame di agenti) in tutte le sessioni Claude avviate da Happier."
                    },
                    claudeRemoteIdleReclaimEnabled: {
                        title: "Libera i processi Claude inattivi",
                        subtitle: "Libera memoria dopo un periodo di inattività. Disattivato per impostazione predefinita."
                    },
                    claudeRemoteIdleReclaimTimeoutMinutes: {
                        title: "Durata dell’inattività (minuti)",
                        subtitle: "Scegli per quanto tempo una sessione Claude remota con questa opzione attiva resta pronta."
                    },
                    claudeRemoteAgentSdkEnabled: {
                        title: "Usa fallback Agent SDK",
                        subtitle: "Quando il runtime terminale unificato è disattivato, instrada le sessioni Claude controllate da Happier tramite l'Agent SDK."
                    },
                    claudeRemoteDebugEnabled: {
                        title: "Modalita debug",
                        subtitle: "Abilita i log di debug di Claude Code (equivalente a --debug)."
                    },
                    claudeRemoteVerboseEnabled: {
                        title: "Dettagliato",
                        subtitle: "Abilita il logging verboso (equivalente a --verbose)."
                    },
                    claudeRemoteDebugCategories: {
                        title: "Categorie debug",
                        subtitle: "Filtro opzionale delle categorie. Se vuoto, Claude registra tutte le categorie debug.",
                        options: {
                            api: {
                                title: "API",
                                subtitle: "Richieste e risposte HTTP/API."
                            },
                            mcp: {
                                title: "MCP",
                                subtitle: "Connessioni ai server MCP e traffico degli strumenti."
                            },
                            hooks: {
                                title: "Hooks",
                                subtitle: "Ciclo di vita degli hook ed esecuzione dei comandi."
                            },
                            file: {
                                title: "File",
                                subtitle: "Operazioni sul filesystem e helper file."
                            },
                            '1p': {
                                title: "1p",
                                subtitle: "Categoria interna first-party."
                            }
                        }
                    },
                    claudeRemoteSettingSourcesV2: {
                        title: "Origini impostazioni",
                        subtitle: "Controlla quali impostazioni di Claude vengono caricate.",
                        options: {
                            user: {
                                title: "Utente",
                                subtitle: "Carica la configurazione globale utente di Claude."
                            },
                            project: {
                                title: "Progetto",
                                subtitle: "Carica le impostazioni del repository (incluso CLAUDE.md)."
                            },
                            local: {
                                title: "Locale",
                                subtitle: "Carica le override solo locali."
                            }
                        }
                    },
                    claudeLocalPermissionBridgeEnabled: {
                        title: "Sperimentale: bridge permessi locale",
                        subtitle: "Inoltra a Happier le richieste di autorizzazione delle sessioni Claude locali classiche. Le sessioni del terminale unificato usano le opzioni di risposta sopra."
                    },
                    claudeLocalPermissionBridgeWaitIndefinitely: {
                        title: "Mantieni aperte le richieste finche non rispondi",
                        subtitle: "Quando abilitato, Happier mantiene in sospeso le richieste di permesso locali di Claude finche non le approvi o rifiuti dall’interfaccia."
                    },
                    claudeLocalPermissionBridgeTimeoutSeconds: {
                        title: "Timeout permessi opzionale (secondi)",
                        subtitle: "Usato solo quando l’attesa indefinita e disattivata. Dopo questo ritardo, Happier torna al prompt del terminale di Claude."
                    },
                    claudeRemoteEnableFileCheckpointing: {
                        title: "Checkpoint file + /rewind",
                        subtitle: "Abilita checkpoint dei file e /rewind (solo file; non riavvolge la conversazione). Usa /checkpoints per elencare e /rewind --confirm per applicare (maggiore overhead)."
                    },
                    claudeRemoteMaxThinkingTokens: {
                        title: "Token massimi di ragionamento",
                        subtitle: "Limita il budget interno di ragionamento di Claude (null = predefinito)."
                    },
                    claudeRemoteDisableTodos: {
                        title: "Disabilita TODO",
                        subtitle: "Impedisce a Claude di creare elementi TODO in modalita remota."
                    },
                    claudeRemoteStrictMcpServerConfig: {
                        title: "Configurazione server MCP rigorosa",
                        subtitle: "Fallisce se una qualsiasi configurazione del server MCP non e valida."
                    },
                    claudeRemoteAdvancedOptionsJson: {
                        title: "Opzioni avanzate (JSON)",
                        subtitle: "Override avanzate dell’Agent SDK per utenti esperti (validate lato client)."
                    }
                }
            },
            opencode: {
                title: "OpenCode",
                sections: {
                    cliGeneration: {
                        title: "Versione di OpenCode",
                        footer: "Automatico preferisce opencode, ripiega su opencode2 e rileva l’API server dopo l’avvio. Stabile seleziona sempre opencode, ma rileva comunque V1 o V2. V2 preferisce opencode2 e altrimenti usa opencode con V2 selezionato. Gli strumenti MCP di Happier funzionano con V2 in modalità ACP; la sua API server non supporta ancora la registrazione MCP dinamica."
                    },
                    backendMode: {
                        title: "Modalita backend",
                        footer: "La modalita server sblocca domande e fork nativo. La modalita ACP e un fallback legacy."
                    },
                    server: {
                        title: "Connessione server",
                        footer: "Lascia vuoto per usare il ciclo di vita del server OpenCode gestito da Happier. Imposta un URL http(s) assoluto per collegarti a un server OpenCode esistente."
                    }
                },
                fields: {
                    opencodeCliGeneration: {
                        title: "Generazione CLI",
                        subtitle: "Scegli quale comando OpenCode installato avvia Happier.",
                        options: {
                            auto: { title: "Automatico (consigliato)", subtitle: "Preferisce opencode e ripiega su opencode2." },
                            stable: { title: "Stabile", subtitle: "Avvia sempre opencode e rileva l’API dopo l’avvio." },
                            v2: { title: "V2", subtitle: "Preferisce opencode2; altrimenti avvia opencode con V2 selezionato." }
                        }
                    },
                    opencodeBackendMode: {
                        title: "Modalita backend OpenCode",
                        subtitle: "Scegli il backend di integrazione.",
                        options: {
                            server: {
                                title: "Server (consigliato)",
                                subtitle: "Usa le API server di OpenCode per funzioni piu ricche e maggiore affidabilita."
                            },
                            acp: {
                                title: "ACP (precedente)",
                                subtitle: "Instrada OpenCode tramite ACP; meno funzionalita."
                            }
                        }
                    },
                    opencodeServerBaseUrl: {
                        title: "URL server OpenCode esistente",
                        subtitle: "Override opzionale per un server OpenCode gestito dall’utente."
                    }
                }
            },
            auggie: {
                title: "Auggie"
            },
            copilot: {
                title: "Copilot"
            },
            cursor: {
                title: "Cursor",
                sections: {
                    cli: {
                        title: "CLI di Cursor",
                        footer: "Usa un binario Cursor specifico quando il rilevamento automatico non basta. Happier preferisce cursor-agent e può usare agent come fallback quando è abilitato."
                    }
                },
                fields: {
                    cursorBinaryPath: {
                        title: "Percorso del binario Cursor",
                        subtitle: "Percorso assoluto opzionale verso cursor-agent o agent."
                    },
                    cursorApiEndpoint: {
                        title: "Endpoint API di Cursor",
                        subtitle: "Override opzionale dell’endpoint API di Cursor Agent."
                    },
                    cursorAgentFallbackEnabled: {
                        title: "Consenti fallback agent",
                        subtitle: "Usa il comando agent quando cursor-agent non è disponibile."
                    }
                }
            },
            customAcp: {
                title: "ACP personalizzato"
            },
            gemini: {
                title: "Gemini"
            },
            kilo: {
                title: "Kilo"
            },
            kimi: {
                title: "Kimi"
            },
            kiro: {
                title: "Kiro"
            },
            devin: { title: "Devin" },
            agy: { title: 'Antigravity' },
            fx: { title: "FX" },
            droid: { title: "Factory Droid" },
            codebuddy: { title: "CodeBuddy" },
            goose: { title: "goose" },
            grok: {
                title: "Grok Build"
            },
            pi: {
                title: "Pi",
                nativeTerminal: {
                    title: "Usa il terminale nativo di Pi",
                    subtitle: "Si applica alle nuove sessioni Pi avviate nel terminale. La lettura automatica in modalità nativa richiede un’app Happier aggiornata.",
                },
            },
            qwen: {
                title: "Qwen Code"
            },
            codex: {
          title: "Codex",
          sections: {
            backendMode: {
              title: "Modalità di instradamento",
              footer:
                "Scegli come instradare Codex. App Server è l'impostazione predefinita consigliata. Il cambio locale/remoto e la ripresa funzionano con App Server; ACP resta disponibile come fallback legacy.",
            },
            installOverrides: {
              title: "Override origine installazione",
              footer:
                "Opzionale. Lascia vuoto per usare le origini di installazione predefinite.",
            },
          },
          fields: {
            codexReasoningSummaries: {
                title: "Riepiloghi del ragionamento",
                footer: "Controlla se Codex genera riepiloghi, indipendentemente dalla visualizzazione nella conversazione. Si applica all’avvio o alla ripresa di una sessione. La disponibilità dipende dal modello.",
                generation: "Generazione",
                options: {
                    default: "Usa la configurazione di Codex o il valore predefinito del modello.",
                    enabled: "Richiedi riepiloghi quando il modello li supporta.",
                    disabled: "Non generare riepiloghi del ragionamento.",
                },
            },
            codexBackendMode: {
              title: "Modalità di instradamento di Codex",
              subtitle: "Seleziona App Server, ACP o MCP.",
              options: {
                appServer: {
                  title: "Server dell'app",
                  subtitle: "Modalità ufficiale consigliata di Codex app-server",
                },
                acp: {
                  title: "ACP",
                  subtitle: "Instrada Codex tramite ACP (codex-acp)",
                },
                mcp: {
                  title: "MCP",
                  subtitle: "Modalità MCP predefinita di Codex",
                },
              },
            },
          },
        },
      },
  },

  workspaceCockpit: {
    openCockpit: 'Apri cockpit',
    openClassicView: 'Apri vista classica',
    tabs: 'Schede',
    previousSession: 'Sessione precedente',
    nextSession: 'Sessione successiva',
    sessionPosition: ({ position, total }: { position: number; total: number }) => position + ' di ' + total,
    switchedToSession: ({ name, position, total }: { name: string; position: number; total: number }) => 'Passaggio a ' + name + ', ' + position + ' di ' + total,
  },

  settingsAppearance: {
    appIcon: {
      title: "Icona dell’app",
      rowSubtitle: "Scegli l’icona di Happier su questo dispositivo",
      chooseTitle: "Scegli un’icona",
      supporterTag: "Supporter",
      introSupporter: "Grazie per sostenere Happier. Queste sono tue.",
      introLocked: "Sei icone sono un grazie a chi sostiene Happier: qualsiasi pagamento Supporter, di qualunque importo, o un piano a pagamento le sblocca tutte.",
      noteIos: "iPhone e iPad chiedono di confermare ogni modifica.",
      noteAndroid: "L’icona cambia quando il launcher si aggiorna. Alcuni launcher rimuovono Happier dalla schermata Home; aggiungilo di nuovo dalle tue app.",
      noteDesktop: "Cambia l’icona nel Dock e nella barra delle applicazioni mentre Happier è aperto.",
      failed: "Impossibile cambiare l’icona. Riprova.",
      unsupported: "Questa versione di Happier non può cambiare l’icona. Aggiorna l’app per sceglierne una.",
      names: {
        default: "Happier",
        night: "Notte",
        paper: "Carta",
        gold: "Oro",
        aurora: "Aurora",
        sunrise: "Alba",
        blueprint: "Progetto",
        pixel: "Pixel",
      },
    },
    tabBarAppearance: {
      sideRailTitle: "Schede nella barra laterale",
      sideRailSubtitle: "Disattiva questa opzione per usare la barra delle schede di Happier e i suoi gesti di scorrimento.",
      title: 'Barra schede',
      footer: 'Personalizza la barra delle schede in basso.',
      showLabels: 'Mostra etichette schede',
      size: 'Dimensione barra schede',
      sizeCompact: 'Compatta',
      sizeRegular: 'Normale',
      sizeLarge: 'Grande',
    },
    glass: {
      title: 'Superfici in vetro',
      footer: 'Usa un materiale sfocato traslucido per le superfici in vetro fluttuanti: la barra delle schede, il pulsante per andare in fondo e altro ancora.',
      enable: 'Sfocatura vetro',
      intensity: 'Intensità sfocatura',
      intensityLight: 'Leggera',
      intensityRegular: 'Normale',
      intensityStrong: 'Forte',
      composer: 'Compositore in vetro',
      composerHint: 'Abbina la barra delle schede — usa il suo colore di superficie e proietta un\'ombra per il compositore di messaggi.',
    },
    tabBarBadges: {
      title: 'Badge della barra schede',
      footer: 'Scegli quali badge mostrare nella barra delle schede in basso.',
      gitTitle: 'Badge della scheda Git',
      gitChangedFiles: 'File modificati',
      gitDiffLines: 'Righe aggiunte e rimosse',
      gitOff: 'Disattivato',
    },
    ...settingsAppearanceTranslationExtension,
    // Appearance settings screen
    theme: "Tema",
    themeDescription: "Scegli lo schema di colori preferito",
    themeOptions: {
      adaptive: "Adattivo",
      light: "Chiaro",
      dark: "Scuro",
    },
    themeDescriptions: {
      adaptive: "Segui le impostazioni di sistema",
      light: "Usa sempre il tema chiaro",
      dark: "Usa sempre il tema scuro",
    },
    display: "Schermo",
    displayDescription: "Controlla layout e spaziatura",
    contentWidth: "Larghezza contenuto",
    contentWidthDescription:
      "Scegli quanto può allargarsi il contenuto principale",
    contentWidthOptions: {
      compact: "Compatta",
      compactDescription: "Mantieni il contenuto principale limitato a 850 px",
      medium: "Media",
      mediumDescription: "Consenti al contenuto principale di arrivare a 960 px",
      full: "Larghezza completa",
      fullDescription: "Usa la larghezza disponibile della finestra",
    },
    feedback: "Risposta al tocco",
    haptics: "Feedback aptico",
    hapticsDescription: "Usa il feedback tattile per le azioni e il riordino su questo dispositivo.",
    backdropBlur: "Sfocatura sfondo",
    backdropBlurDescription:
      "Usa la sfocatura dello sfondo dietro modali e menu. Disattivala per migliorare le prestazioni del browser.",
    multiPanePanels: "Pannelli destri",
    multiPanePanelsDescription:
      "Mostra pannelli laterali ridimensionabili per file e controllo versione (web/tablet)",
    sessionsRightPaneDefaultOpen:
      "Mostra sempre la barra laterale destra nelle sessioni",
    sessionsRightPaneDefaultOpenDescription:
      "Apri automaticamente la barra laterale destra quando entri in una sessione (web/tablet)",
    detailsPaneTabsBehavior: "Schede editor",
    detailsPaneTabsBehaviorDescription:
      "Scegli come si comportano le schede dei file nel pannello editor",
    detailsPaneTabsBehaviorOptions: {
      preview: "Scheda anteprima",
      persistent: "Schede persistenti",
    },
    inlineToolCalls: "Chiamate strumenti inline",
    inlineToolCallsDescription:
      "Mostra le chiamate agli strumenti direttamente nei messaggi di chat",
    expandTodoLists: "Espandi liste di attività",
    expandTodoListsDescription:
      "Mostra tutte le attività invece dei soli cambiamenti",
    showLineNumbersInDiffs: "Mostra numeri di riga nelle differenze",
    showLineNumbersInDiffsDescription:
      "Mostra i numeri di riga nei diff del codice",
    showLineNumbersInToolViews: "Mostra numeri di riga nelle viste strumenti",
    showLineNumbersInToolViewsDescription:
      "Mostra i numeri di riga nei diff delle viste strumenti",
    chatCodeBlocks: {
        title: 'Blocchi di codice della chat',
        showWrapControls: 'Mostra i controlli di a capo',
        showWrapControlsDescription: 'Mostra un pulsante di a capo su ogni blocco di codice della chat',
        wrapByDefault: 'A capo automatico predefinito',
        wrapByDefaultDescription: 'Manda a capo le righe lunghe nei blocchi di codice della chat, salvo scelta diversa per un blocco',
    },
    wrapLinesInDiffs: "A capo nelle viste del codice",
    wrapLinesInDiffsDescription:
      "Manda a capo le righe lunghe nelle anteprime del codice e negli editor invece di scorrere orizzontalmente",
    alwaysShowContextSize: "Mostra sempre dimensione contesto",
    alwaysShowContextSizeDescription:
      "Mostra l'uso del contesto anche quando non è vicino al limite",
    agentInputActionBarLayout: "Barra azioni di input",
    agentInputActionBarLayoutDescription:
      "Scegli come vengono mostrati i chip azione sopra il campo di input",
    agentInputActionBarLayoutOptions: {
      auto: "Automatico",
      wrap: "A capo",
      scroll: "Scorrevole",
      collapsed: "Compresso",
    },
    agentInputChipDensity: "Densità dei chip azione",
    agentInputChipDensityDescription:
      "Scegli se i chip azione mostrano etichette o icone",
    agentInputChipDensityOptions: {
      auto: "Automatico",
      labels: "Etichette",
      icons: "Solo icone",
    },
    loadingIndicator: "Indicatore di caricamento",
    loadingIndicatorStyle: "Stile",
    loadingIndicatorDescription: "Come appaiono gli indicatori mentre il lavoro è in corso",
    loadingIndicatorFooter: "Con Riduci movimento attivo, gli stili a punti restano fermi e sfumano dolcemente, e l'Anello classico smette di girare.",
    loadingIndicatorOptions: {
      wave: "Onda",
      handwritten: "Scritto a mano",
      buildAndRelease: "Costruisci e rilascia",
      relay: "Staffetta",
      twinStems: "Steli gemelli",
      slowBreath: "Respiro lento",
      starfield: "Campo stellare",
      sweep: "Scansione",
      radar: "Radar",
      ripple: "Increspatura",
      aurora: "Aurora",
      hWave: "H · Onda",
      hHandwritten: "H · Scritto a mano",
      hBuildAndRelease: "H · Costruisci e rilascia",
      hRelay: "H · Staffetta",
      hTwinStems: "H · Steli gemelli",
      hSlowBreath: "H · Respiro lento",
      hStarfield: "H · Campo stellare",
      hSweep: "H · Scansione",
      hRadar: "H · Radar",
      hRipple: "H · Increspatura",
      hAurora: "H · Aurora",
      classicRing: "Anello classico",
    },
    loadingIndicatorSpeed: "Velocità",
    loadingIndicatorSpeedDescription: "Quanto velocemente la luce attraversa i punti",
    loadingIndicatorSpeedOptions: {
      slow: "Lenta",
      normal: "Normale",
      fast: "Veloce",
    },
    loadingIndicatorPause: "Pausa",
    loadingIndicatorPauseDescription: "Quanto riposano i punti prima di ogni ciclo",
    loadingIndicatorPauseOptions: {
      none: "Nessuna",
      short: "Breve",
      long: "Lunga",
    },
    loadingIndicatorPauseUnavailable: "Questo stile si ripete senza pause.",
    loadingIndicatorSpeedUnavailable: "L'anello classico gira al proprio ritmo fisso.",
    avatarStyle: "Stile avatar",
    avatarStyleDescription: "Scegli l'aspetto dell'avatar di sessione",
    avatarOptions: {
      pixelated: "Pixelato",
      gradient: "Gradiente",
      brutalist: "Brutalista",
      meshGradient: "Gradiente mesh",
      meshGradientOrganic: "Gradiente mesh: organico",
      meshGradientRows: "Gradiente mesh: righe",
      meshGradientColumns: "Gradiente mesh: colonne",
      meshGradientDiagonal: "Gradiente mesh: diagonale",
      meshGradientOval: "Gradiente mesh: ovale",
      meshGradientWaves: "Gradiente mesh: onde",
      meshGradientSoftNoise: "Gradiente mesh: rumore morbido",
      photoGradient: "Gradiente stratificato",
      photoGradientRows: "Gradiente stratificato: righe",
      photoGradientColumns: "Gradiente stratificato: colonne",
      photoGradientDiagonal: "Gradiente stratificato: diagonale",
      photoGradientWaves: "Gradiente stratificato: onde",
      photoGradientOval: "Gradiente stratificato: ovale",
      photoGradientValueNoise: "Gradiente stratificato: rumore morbido",
      photoGradientVoronoi: "Gradiente stratificato: celle",
      photoGradientMeshGrid: "Gradiente stratificato: griglia",
    },
    showFlavorIcons: "Mostra icone provider IA",
    showFlavorIconsDescription:
      "Mostra le icone del provider IA sugli avatar di sessione",
    compactSessionView: "Vista sessioni compatta",
    compactSessionViewDescription:
      "Mostra le sessioni attive in un layout più compatto",
    compactSessionViewMinimal: "Vista compatta minima",
    compactSessionViewMinimalDescription:
      "Usa il layout di riga sessione più stretto",
    text: "Testo",
    textDescription: "Regola la dimensione del testo nell'app",
    textSize: "Dimensione testo",
    textSizeDescription: "Rendi il testo più grande o più piccolo",
    textSizeOptions: {
      xxsmall: "Molto molto piccolo",
      xsmall: "Molto piccolo",
      small: "Piccolo",
      default: "Predefinito",
      large: "Grande",
      xlarge: "Molto grande",
      xxlarge: "Molto molto grande",
      huge: "Enorme",
      giant: "Gigante",
    },
    itemDensity: "Densità elementi",
    itemDensityDescription: "Scegli quanto grandi devono apparire righe e impostazioni in tutta l'app",
    itemDensityOptions: {
      comfortable: "Predefinita",
      comfortableDescription: "Usa dimensioni e spaziatura standard per le righe",
      cozy: "Intermedia",
      cozyDescription: "Usa righe leggermente più compatte senza arrivare al layout compatto",
      compact: "Compatta",
      compactDescription: "Mostra più righe sullo schermo con spaziatura ridotta",
    },
  },

  settingsChannelBridges: {
    unsupported: "I ponti di canale non sono supportati in questo ambiente.",
    enableInFeatures: "Abilita i ponti di canale",
    enableInFeaturesSubtitle: "I ponti di canale sono sperimentali e disattivati per impostazione predefinita.",
    description: "I ponti di canale ti permettono di collegare chat esterne (Telegram) alle sessioni e inoltrare i messaggi all'agente.",
    telegramTitle: "Telegram",
    telegramFooter: "Configura Telegram tramite CLI, poi gestisci i collegamenti in Telegram con /sessions, /attach, /detach, /help.",
  },

  settingsFeatures: {
    // Features settings screen
    experiments: "Esperimenti",
    experimentsDescription:
      "Abilita funzionalità sperimentali ancora in sviluppo. Queste funzionalità possono essere instabili o cambiare senza preavviso.",
    experimentalFeatures: "Funzionalità sperimentali",
    experimentalFeaturesEnabled: "Funzionalità sperimentali abilitate",
    experimentalFeaturesDisabled: "Usando solo funzionalità stabili",
    experimentalOptions: "Opzioni sperimentali",
    experimentalOptionsDescription:
      "Scegli quali funzionalità sperimentali sono abilitate.",
    localTogglesTitle: "Funzionalità",
    localTogglesFooter:
      "Interruttori locali per funzionalità (indipendenti dal supporto del server).",
    featureDiagnostics: {
      title: "Diagnostica funzionalità",
      footer:
        "Decisioni sulle funzionalità risolte (policy di build, policy locale, probe daemon/server e ambito).",
      decisionUnknown: "sconosciuto",
      decisionEnabled: "abilitato",
      decisionBlocked: ({
        state,
        blockedBy,
        code,
      }: {
        state: string;
        blockedBy: string | null;
        code: string;
      }) => `${state} (bloccatoDa=${blockedBy ?? "null"}, codice=${code})`,
    },
        expAutomations: "Automazioni",
        expAutomationsSubtitle:
          "Abilita superfici UI e pianificazione delle automazioni",
        expExecutionRuns: "Esecuzioni",
      expExecutionRunsSubtitle:
        "Abilita superfici di controllo per le esecuzioni (sub‑agenti / revisioni)",
      expAttachmentsUploads: "Caricamento allegati",
      expAttachmentsUploadsSubtitle:
        "Abilita caricamento di file/immagini così l'agente può leggerli dal disco",
      expUsageReporting: "Report di utilizzo",
      expUsageReportingSubtitle: "Abilita schermate di utilizzo e report dei token",
    expScmOperations: "Operazioni di controllo versione",
    expScmOperationsSubtitle:
      "Abilita operazioni di scrittura sperimentali di controllo versione (stage/commit/push/pull)",
      expFilesReviewComments: "Commenti di revisione file",
      expFilesReviewCommentsSubtitle:
        "Aggiungi commenti di revisione a livello di riga dalle viste file e diff, poi inviali come messaggio strutturato",
      expFilesDiffSyntaxHighlighting: "Evidenziazione sintassi diff",
      expFilesDiffSyntaxHighlightingSubtitle:
        "Abilita evidenziazione sintassi nelle viste diff e codice (con limiti prestazionali)",
      expFilesAdvancedSyntaxHighlighting: "Evidenziazione sintassi avanzata",
      expFilesAdvancedSyntaxHighlightingSubtitle:
        "Usa evidenziazione più pesante e ad alta fedeltà (solo web, può essere più lenta)",
      expFilesEditor: "Editor file incorporato",
      expFilesEditorSubtitle:
        "Abilita modifica dei file direttamente dal browser file (Monaco su web/desktop, CodeMirror su native)",
      expMarkdownRichEditor: "Editor Markdown avanzato",
      expMarkdownRichEditorSubtitle:
        "Abilita un editor avanzato (WYSIWYG) per i file Markdown nell'editor file, con ripiego al testo grezzo quando necessario",
      expEmbeddedTerminal: "Terminale incorporato",
      expEmbeddedTerminalSubtitle:
        "Apri un vero terminale nelle sessioni.",
      expSessionType: "Selettore tipo sessione",
      expSessionTypeSubtitle:
        "Mostra il selettore del tipo di sessione (semplice vs worktree)",
      expZen: "Modalità Zen",
      expZenSubtitle: "Abilita la voce di navigazione Zen",
      expVoiceAuthFlow: "Flusso di autenticazione voce",
      expVoiceAuthFlowSubtitle:
        "Usa flusso token voce autenticato (consapevole del paywall)",
    voice: "Voce",
    voiceSubtitle: "Abilita le funzioni vocali",
      expVoiceAgent: "Agente vocale",
      expVoiceAgentSubtitle:
        "Abilita superfici agente vocale supportate dal daemon (richiede esecuzioni)",
      expConnectedServices: "Servizi connessi",
      expConnectedServicesSubtitle:
        "Abilita impostazioni servizi connessi e collegamenti di sessione",
      expConnectedServicesQuotas: "Quote servizi connessi",
      expConnectedServicesQuotasSubtitle:
        "Mostra badge quota e indicatori di utilizzo per i servizi connessi",
      expChannelBridges: "Bridge di canale",
      expChannelBridgesSubtitle: "Collega Telegram e altri canali di chat alle sessioni Happier (sperimentale)",
      expMemorySearch: "Ricerca memoria",
      expMemorySearchSubtitle:
        "Abilita schermate e impostazioni di ricerca memoria locale",
    expSessionsDirect: "Sessioni dirette",
    expSessionsDirectSubtitle: "Mostra e apri nella barra laterale le sessioni dirette basate sul provider",
    expSessionsFolders: "Cartelle sessioni",
    expSessionsFoldersSubtitle: "Organizza le sessioni Happier della barra laterale in cartelle workspace",
    expPetsCompanion: "Mascotte",
    expPetsCompanionSubtitle: "Attiva le superfici compagno di Blink e la selezione locale delle mascotte",
    expFriends: "Amici",
    expFriendsSubtitle: "Abilita le funzioni Amici (scheda Posta in arrivo e condivisione sessioni)",
    webFeatures: "Funzionalità web",
    webFeaturesDescription:
      "Funzionalità disponibili solo nella versione web dell'app.",
    enterToSend: "Invio con Enter",
    enterToSendEnabled:
      "Premi Invio per inviare (Maiusc+Invio per una nuova riga)",
    enterToSendDisabled: "Invio inserisce una nuova riga",
      historyScope: "Cronologia messaggi",
      historyScopePerSession: "Scorri cronologia per sessione",
      historyScopeGlobal: "Scorri cronologia su tutte le sessioni",
      historyScopeModalTitle: "Cronologia messaggi",
      historyScopeModalMessage:
        "Scegli se Freccia su/Freccia giù scorre solo i messaggi inviati in questa sessione o su tutte le sessioni.",
      historyScopePerSessionOption: "Per sessione",
      historyScopeGlobalOption: "Globale",
      commandPalette: "Palette comandi",
      commandPaletteEnabled: "Usa la scorciatoia per aprire",
      commandPaletteDisabled: "Accesso rapido ai comandi disabilitato",
      hideInactiveSessions: "Nascondi sessioni inattive",
      hideInactiveSessionsSubtitle: "Mostra solo le chat attive nella tua lista",
      hiddenInactiveSessionsEmptyStateTitle: "Nessuna sessione attiva in questo momento",
      hiddenInactiveSessionsEmptyStateSubtitle: "Le sessioni inattive sono nascoste in questo elenco",
      hiddenInactiveSessionsSectionTitle: "Sessioni inattive",
      hiddenInactiveSessionsSectionSubtitle: "Nascoste nell'elenco principale perché lì vengono mostrate solo le chat attive",
    sessionListGroupGitWorktrees: "Raggruppa i worktree Git per repository",
    sessionListGroupGitWorktreesSubtitle: "Mantieni insieme le sessioni dello stesso repository. Disattiva per raggruppare per directory.",
    sessionListActiveGrouping: "Raggruppamento sessioni attive",
    sessionListActiveGroupingSubtitle:
      "Scegli come raggruppare le sessioni attive nella barra laterale",
    sessionListInactiveGrouping: "Raggruppamento sessioni inattive",
    sessionListInactiveGroupingSubtitle:
      "Scegli come raggruppare le sessioni inattive nella barra laterale",
    sessionListGrouping: {
      projectTitle: "Progetto",
      projectSubtitle: "Raggruppa le sessioni per macchina + percorso",
      dateTitle: "Data",
      dateSubtitle: "Raggruppa le sessioni per data dell'ultima attività",
    },
    groupInactiveSessionsByProject: "Raggruppa sessioni inattive per progetto",
    groupInactiveSessionsByProjectSubtitle:
      "Organizza le chat inattive per progetto",
      environmentBadge: "Badge ambiente",
      environmentBadgeSubtitle:
        "Mostra un piccolo badge accanto al titolo Happier che indica l'ambiente corrente dell'app",
    enhancedSessionWizard: "Wizard sessione avanzato",
    enhancedSessionWizardEnabled: "Avvio sessioni con profili attivo",
    enhancedSessionWizardDisabled: "Usando avvio sessioni standard",
    profiles: "Profili IA",
    profilesEnabled: "Selezione profili abilitata",
    profilesDisabled: "Selezione profili disabilitata",
    pickerSearch: "Ricerca nei selettori",
    pickerSearchSubtitle:
      "Mostra un campo di ricerca nei selettori di macchina e percorso",
    machinePickerSearch: "Ricerca macchine",
    machinePickerSearchSubtitle:
      "Mostra un campo di ricerca nei selettori di macchine",
    pathPickerSearch: "Ricerca percorsi",
    pathPickerSearchSubtitle:
      "Mostra un campo di ricerca nei selettori di percorsi",
  },

  errors: {
    quotaRefreshFailed: "Impossibile aggiornare l’utilizzo. Riprova.",
    quotaRefreshRetryAt: ({ time }: { time: string }) => `Impossibile aggiornare l’utilizzo. Riprova dopo ${time}.`,
    machineRpcDecryptionFailed: "Impossibile decifrare i dati di questa macchina. Accedi con la chiave dell’account corrispondente e riprova.",
    machineRpcContextUnavailable: "La connessione a questa macchina non è disponibile. Aggiorna le macchine e riprova.",
    networkError: "Si è verificato un errore di rete",
    serverError: "Si è verificato un errore del server",
    unknownError: "Si è verificato un errore sconosciuto",
    connectionTimeout: "Connessione scaduta",
    authenticationFailed: "Autenticazione non riuscita",
    permissionDenied: "Permesso negato",
    permissionDeniedReadOnlyMode: "Negato dalla modalità Sola lettura (le azioni di scrittura sono negate).",
    permissionCanceled: "Permesso annullato",
    permissionCanceledSessionInactive: "La sessione è inattiva — questa richiesta di permesso non può essere approvata.",
      fileNotFound: "File non trovato",
      invalidFormat: "Formato non valido",
      operationFailed: "Operazione non riuscita",
      signupDisabled: "Questo server ha disattivato la creazione di nuovi account. Accedi con un account esistente o chiedi all'amministratore del server di attivare le registrazioni.",
      failedToForkSession: "Impossibile derivare la sessione",
      daemonUnavailableTitle: "Daemon non disponibile",
      daemonUnavailableBody:
        "Happier non riesce a raggiungere il daemon su questa macchina. Potrebbe essere offline, in avvio o disconnesso dal server.",
      tryAgain: "Per favore riprova",
      contactSupport: "Contatta l'assistenza se il problema persiste",
      sessionNotFound: "Sessione non trovata",
      voiceSessionFailed: "Avvio della sessione vocale non riuscito",
      voiceServiceUnavailable:
      "Il servizio vocale non è temporaneamente disponibile",
      voiceSessionLimitStarted: ({ duration }: { duration: string }) =>
      `Limite sessione vocale: circa ${duration}.`,
      voiceSessionLimitExpiring: ({ duration }: { duration: string }) =>
      `La sessione vocale terminerà tra circa ${duration}.`,
      voiceSessionLimitExpired:
      "La sessione vocale ha raggiunto il limite di tempo corrente ed è terminata.",
    voiceAlreadyStarting: "La voce si sta già avviando in un’altra sessione",
    oauthInitializationFailed: "Impossibile inizializzare il flusso OAuth",
    tokenStorageFailed: "Impossibile salvare i token di autenticazione",
    oauthStateMismatch: "Convalida di sicurezza non riuscita. Riprova",
    providerAlreadyLinked: ({ provider }: { provider: string }) =>
      `${provider} è già collegato a un account Happier esistente. Per accedere su questo dispositivo, collegalo da un dispositivo che ha già effettuato l’accesso.`,
    tokenExchangeFailed: "Impossibile scambiare il codice di autorizzazione",
    oauthAuthorizationDenied: "Autorizzazione negata",
    webViewLoadFailed: "Impossibile caricare la pagina di autenticazione",
    failedToLoadProfile: "Impossibile caricare il profilo utente",
    userNotFound: "Utente non trovato",
    sessionDeleted: "La sessione non è disponibile",
    sessionDeletedDescription:
      "Potrebbe essere stata eliminata o potresti non avere più accesso.",

    // Error functions with context
    fieldError: ({ field, reason }: { field: string; reason: string }) =>
      `${field}: ${reason}`,
    validationError: ({
      field,
      min,
      max,
    }: {
      field: string;
      min: number;
      max: number;
    }) => `${field} deve essere tra ${min} e ${max}`,
    retryIn: ({ seconds }: { seconds: number }) =>
      `Riprova tra ${seconds} ${seconds === 1 ? "secondo" : "secondi"}`,
    errorWithCode: ({
      message,
      code,
    }: {
      message: string;
      code: number | string;
    }) => `${message} (Errore ${code})`,
    disconnectServiceFailed: ({ service }: { service: string }) =>
      `Impossibile disconnettere ${service}`,
    connectServiceFailed: ({ service }: { service: string }) =>
      `Impossibile connettere ${service}. Riprova.`,
    failedToLoadFriends: "Impossibile caricare la lista amici",
    failedToAcceptRequest: "Impossibile accettare la richiesta di amicizia",
    failedToRejectRequest: "Impossibile rifiutare la richiesta di amicizia",
    failedToRemoveFriend: "Impossibile rimuovere l'amico",
    searchFailed: "Ricerca non riuscita. Riprova.",
    failedToSendRequest: "Impossibile inviare la richiesta di amicizia",
    failedToResumeSession: "Impossibile riprendere la sessione",
    failedToSendMessage: "Impossibile inviare il messaggio",
    failedToSwitchControl: "Impossibile cambiare la modalità di controllo",
    cannotShareWithSelf: "Non puoi condividere con te stesso",
    canOnlyShareWithFriends: "Puoi condividere solo con amici",
    shareNotFound: "Condivisione non trovata",
    publicShareNotFound: "Link pubblico non trovato o scaduto",
    consentRequired: "Consenso richiesto per l'accesso",
    maxUsesReached: "Numero massimo di utilizzi raggiunto",
    invalidShareLink: "Link di condivisione non valido o scaduto",
    missingPermissionId: "Manca l'ID del permesso",
    codexResumeNotInstalledTitle:
      "Il server di ripresa di Codex non è installato su questa macchina",
    codexResumeNotInstalledMessage:
      "Per riprendere una conversazione di Codex, installa il server di ripresa di Codex sulla macchina di destinazione (Dettagli macchina → Installables).",
    codexAcpNotInstalledTitle: "Codex ACP non è installato su questa macchina",
    codexAcpNotInstalledMessage:
      "Per usare l'esperimento Codex ACP, installa codex-acp sulla macchina di destinazione (Dettagli macchina → Installables) o disattiva l'esperimento.",
  },

  deps: {
    installNotSupported:
      "Aggiorna Happier CLI per installare questa dipendenza.",
    installFailed: "Installazione non riuscita",
    installed: "Installato",
    installLog: ({ path }: { path: string }) => `Log di installazione: ${path}`,
    installable: {
        downloading: "Download in corso… Tocca per aggiornare.",
        install: "Installa",
        update: "Aggiorna",
        reinstall: "Reinstalla",
        localEmbeddings: {
            title: "Runtime per embedding locali",
            description: "Installa solo il runtime. Per la ricerca semantica offline, carica anche il modello locale selezionato mentre sei online.",
        },
        difftastic: {
            title: "Difftastic",
            description: "Installa Difftastic per confrontare il codice in base alla sintassi prima di passare offline.",
        },
      codexResume: {
        title: "Server di ripresa Codex",
      },
      codexAcp: {
        title: "Adattatore Codex ACP",
      },
      githubCli: {
        title: "CLI GitHub",
      },
    },
    ui: {
      notAvailable: "Non disponibile",
      notAvailableUpdateCli: "Non disponibile (aggiorna CLI)",
      errorRefresh: "Errore (aggiorna)",
      installed: "Installato",
      installedWithVersion: ({ version }: { version: string }) =>
        `Installato (v${version})`,
      installedUpdateAvailable: ({
        installedVersion,
        latestVersion,
      }: {
        installedVersion: string;
        latestVersion: string;
      }) =>
        `Installato (v${installedVersion}) — aggiornamento disponibile (v${latestVersion})`,
      notInstalled: "Non installato",
      latest: "Ultimo",
      latestSubtitle: ({ version, tag }: { version: string; tag: string }) =>
        `${version} (tag: ${tag})`,
      registryCheck: "Controllo registro",
      registryCheckFailed: ({ error }: { error: string }) =>
        `Non riuscito: ${error}`,
      installSource: "Origine installazione",
      installSourceDefault: "(predefinito)",
      lastInstallLog: "Ultimo log di installazione",
      installLogTitle: "Log di installazione",
    },
  },

  newSession: {
    modelMissingFromCatalogTitle: "Il modello configurato non compare nell’elenco di Codex",
    modelMissingFromCatalogMessage: ({ model }: { model: string }) => `L’elenco dei modelli di Codex non include ${model}, il modello impostato nella CLI. Torna indietro per scegliere un modello dall’elenco oppure aggiorna Codex sulla macchina selezionata.`,
    terminalHostUnavailableTitle: "Host del terminale non disponibile",
    terminalHostUnavailableBody: ({ host }: { host: string }) => `Installa o aggiorna ${host} e riavvia il suo server su questa macchina, oppure scegli un altro host del terminale. La bozza viene conservata.`,
    ...newSessionMcpTranslationExtension,
    ...acpCatalogTranslationExtension.newSession,
    // Used by new-session screen and launch flows
    title: "Avvia nuova sessione",
    selectAiProfileTitle: "Seleziona profilo IA",
    selectAiProfileDescription:
      "Seleziona un profilo IA per applicare variabili d’ambiente e valori predefiniti alla sessione.",
    changeProfile: "Cambia profilo",
    aiBackendSelectedByProfile:
      "Il backend IA è determinato dal profilo. Per cambiarlo, seleziona un profilo diverso.",
    selectAiBackendTitle: "Seleziona backend IA",
    aiBackendLimitedByProfileAndMachineClis:
      "Limitato dal profilo selezionato e dalle CLI disponibili su questa macchina.",
    aiBackendSelectWhichAiRuns: "Seleziona quale IA esegue la sessione.",
    aiBackendNotCompatibleWithSelectedProfile:
      "Non compatibile con il profilo selezionato.",
    aiBackendCliNotDetectedOnMachine: ({ cli }: { cli: string }) =>
      `CLI di ${cli} non rilevata su questa macchina.`,
    selectMachineTitle: "Seleziona macchina",
    selectMachineDescription: "Scegli dove viene eseguita questa sessione.",
    selectPathTitle: "Seleziona percorso",
    selectWorkingDirectoryTitle: "Seleziona directory di lavoro",
    selectWorkingDirectoryDescription:
      "Scegli la cartella usata per comandi e contesto.",
    selectPermissionModeTitle: "Seleziona modalità di permessi",
    selectPermissionModeDescription:
      "Controlla quanto rigidamente le azioni richiedono approvazione.",
    selectModelTitle: "Seleziona modello IA",
    selectModelDescription: "Scegli il modello usato da questa sessione.",
    checkout: {
      selectTitle: "Seleziona checkout",
      noWorktree: "Cartella corrente",
      noWorktreeSubtitle:
        "Usa la cartella già selezionata senza collegare un checkout del workspace.",
      noWorktreeSectionTitle: "Cartella corrente",
      existingWorktreesSectionTitle: "Checkout collegati",
      actionsSectionTitle: "Azioni",
      newWorktree: "Nuovo worktree",
      newWorktreeSubtitle: "Crea e usa un nuovo worktree Git per questa sessione.",
      pendingWorktreeSubtitle: ({ branch, path }: { branch: string; path: string }) => `Da ${branch} · ${path}`,
      existingWorktree: "Worktree esistente",
      existingWorktreeSubtitle:
        "Scegli un worktree Git esistente per questa sessione.",
      existingWorktreeEmptyTitle: "Nessun worktree esistente",
      existingWorktreeEmptySubtitle:
        "Crea prima un worktree Git oppure scegli Nuovo worktree.",
      newWorktreeDetailWorkspace:
        "Crea un nuovo checkout collegato in questo workspace.",
      newWorktreeDetailBranch:
        "Parti dallo stato attuale del repository e scegli un nuovo nome branch/worktree.",
      branchPickerTitle: "Da dove partire",
      branchPickerCurrentHead: "Ramo corrente",
      branchPickerCurrentHeadDescription:
        "Parti dal ramo attualmente selezionato in questo repository.",
      branchPickerEmpty: "Nessun ramo disponibile per questo repository.",
      branchPickerSearchPlaceholder: "Cerca rami…",
      branchPickerRefreshA11y: "Aggiorna rami",
      branchPickerLoadingA11y: "Caricamento rami",
      branchPickerRefreshingA11y: "Aggiornamento rami",
      primaryDetailDescription:
        "Usa il checkout principale collegato di questo workspace sulla macchina selezionata.",
      gitWorktreeDetailDescription:
        "Usa un checkout Git worktree già collegato per questa sessione.",
      existingBranchWorktreeDescription:
        "Questo ramo ha già un worktree. Puoi riutilizzarlo direttamente oppure creare da lì un nuovo ramo.",
      existingBranchDescription:
        "Questo ramo può essere usato direttamente in un nuovo worktree, oppure puoi creare da lì un nuovo ramo.",
      createNewBranchFromBranchHint:
        "Usa Applica per creare un nuovo ramo e worktree da questo ramo.",
      useExistingBranchAction: "Usa ramo esistente",
      useExistingWorktreeAction: "Usa worktree esistente",
      detailBranch: ({ branch }: { branch: string }) => `Ramo: ${branch}`,
      detailPath: ({ path }: { path: string }) => `Percorso: ${path}`,
      detailLinkedWorkspace: "Collegato all'area di lavoro corrente.",
    },
    selectSessionTypeTitle: "Seleziona tipo di sessione",
    selectSessionTypeDescription:
      "Scegli una sessione semplice o una collegata a una worktree Git.",
    searchPathsPlaceholder: "Cerca percorsi...",
    noMachinesFound:
      "Nessuna macchina trovata. Avvia prima una sessione Happier sul tuo computer.",
    allMachinesOffline: "Tutte le macchine sembrano offline",
    machineOfflineInlineTitle: "La macchina è offline",
    machineOfflineInlineBody:
      "Avvia il daemon su questa macchina o scegli un’altra macchina prima di creare una sessione.",
    machineOfflineCannotStartStatus: "offline (impossibile avviare la sessione)",
    automationChip: {
      default: "Automatizza",
      interval: ({ minutes }: { minutes: number }) => `Ogni ${minutes} min`,
      cron: "Programmazione cron",
    },
    machineDetails: "Visualizza dettagli macchina →",
    directoryDoesNotExist: "Directory non trovata",
    createDirectoryConfirm: ({ directory }: { directory: string }) =>
      `La directory ${directory} non esiste. Vuoi crearla?`,
    sessionStarted: "Sessione avviata",
    sessionStartedMessage: "La sessione è stata avviata con successo.",
    sessionSpawningFailed:
      "Avvio sessione non riuscito - nessun ID sessione restituito.",
    startingSession: "Avvio sessione...",
    startNewSessionInFolder: "Nuova sessione qui",
    failedToStart:
      "Impossibile avviare la sessione. Assicurati che il daemon sia in esecuzione sulla macchina di destinazione.",
    sessionTimeout:
      "Avvio sessione scaduto. La macchina potrebbe essere lenta o il daemon potrebbe non rispondere.",
    notConnectedToServer:
      "Non connesso al server. Controlla la tua connessione Internet.",
    daemonRpcUnavailableTitle: "Daemon non disponibile",
    daemonRpcUnavailableBody:
      "Happier non riesce a raggiungere il daemon su questa macchina. Potrebbe essere offline, in avvio o disconnesso dal server.",
    launchStillPendingTitle: "L’avvio è ancora in corso",
    createdWithSetupIssueTitle: "Sessione creata",
    createdWithSetupIssueBody: "La sessione è stata creata, ma la configurazione iniziale non è stata completata. Puoi riprovare da questa schermata senza creare un’altra sessione.",
    launchStillPendingBody:
      "Happier non ha ancora confermato la nuova sessione. La richiesta di avvio è ancora salvata. Riprova per continuare lo stesso avvio senza creare una sessione duplicata.",
    connectedServiceSwitchUnavailable: {
      title: "Cambio non disponibile",
      body: ({ reason, agentId }: { reason: string; agentId: string }) =>
        `Questa sessione non può continuare con il nuovo account perché non è stato possibile trasferire la conversazione ${agentId} precedente (${reason}).\n\nPuoi invece ricominciare da capo con il nuovo account: questo avvia una nuova conversazione senza la cronologia precedente.`,
      startFreshAction: "Ricomincia da capo con il nuovo account",
    },
    noMachineSelected: "Seleziona una macchina per avviare la sessione",
    noPathSelected: "Seleziona una directory in cui avviare la sessione",
    machinePicker: {
      searchPlaceholder: "Cerca macchine...",
      recentTitle: "Recenti",
      favoritesTitle: "Preferiti",
      allTitle: "Tutte",
      emptyMessage: "Nessuna macchina disponibile",
    },
    pathPicker: {
      enterPathTitle: "Inserisci percorso",
      enterPathPlaceholder: "Inserisci un percorso...",
      customPathTitle: "Percorso personalizzato",
      truncatedDirectoryInfo: ({ count }: { count: number }) => `Mostrati i primi ${count} elementi`,
      recentTitle: "Recenti",
      favoritesTitle: "Preferiti",
      suggestedTitle: "Suggeriti",
      allTitle: "Tutte",
      emptyRecent: "Nessun percorso recente",
      emptyFavorites: "Nessun percorso preferito",
      emptySuggested: "Nessun percorso suggerito",
      emptyAll: "Nessun percorso",
      inThisFolderTitle: "In questa cartella",
      openInTreeBrowserLabel: "Apri nel browser ad albero",
      openFolderLabel: "Mostra contenuto della cartella",
      emptyInThisFolder: "Nessuna corrispondenza in questa cartella",
      favoriteAdd: "Aggiungi ai preferiti",
      favoriteRemove: "Rimuovi dai preferiti",
      hints: {
        navigate: "naviga",
        commit: "conferma percorso",
        autocomplete: "completa",
        walkUp: "sali di un livello",
      },
    },
    sessionType: {
      title: "Tipo di sessione",
      simple: "Semplice",
      worktree: "Worktree (Git)",
      comingSoon: "In arrivo",
    },
    profileAvailability: {
      requiresAgent: ({ agent }: { agent: string }) => `Richiede ${agent}`,
      cliNotDetected: ({ cli }: { cli: string }) =>
        `CLI di ${cli} non rilevata`,
    },
    profileSelection: {
      workspaceDefault: "Predefinito dell'area di lavoro",
    },
    cliBanners: {
      cliNotDetectedTitle: ({ cli }: { cli: string }) =>
        `CLI di ${cli} non rilevata`,
      dontShowFor: "Non mostrare questo avviso per",
      thisMachine: "questa macchina",
      anyMachine: "qualsiasi macchina",
      installCommand: ({ command }: { command: string }) =>
        `Installa: ${command} •`,
      installCliIfAvailable: ({ cli }: { cli: string }) =>
        `Installa la CLI di ${cli} se disponibile •`,
      viewInstallationGuide: "Vedi guida di installazione →",
      viewGeminiDocs: "Vedi documentazione Gemini →",
    },
    worktree: {
      creating: ({ name }: { name: string }) =>
        `Creazione worktree '${name}'...`,
      notGitRepo: "Le worktree richiedono un repository git",
      failed: ({ error }: { error: string }) =>
        `Impossibile creare la worktree: ${error}`,
      success: "Worktree creata con successo",
      createTitle: "Nuova worktree da un branch",
      backToRoot: "Worktrees",
      searchPlaceholder: "Cerca worktrees",
      searchBranchPlaceholder: "Cerca branch",
      sections: {
        localBranches: "BRANCH LOCALI",
        remoteBranches: "BRANCH REMOTI",
      },
      statusPill: {
        clean: "pulita",
        idle: "inattivo",
        // FR4-10: StatusPill renders the count separately; suffix-only.
        changesSuffix: ({ count }: { count: number }) =>
          count === 1 ? "modifica" : "modifiche",
      },
      branchRow: {
        reuseLabel: "Ha un worktree",
        reuseSubtitle: ({ path }: { path: string }) => path,
      },
      nameStep: {
        title: "Assegna un nome al worktree",
        backLabel: "Branch",
        placeholder: "Assegna un nome a questo worktree",
        emptyHint: "Diventerà il nome del nuovo branch e del worktree.",
        suggestedSectionTitle: "Suggerito",
        suggestedSubtitle: "Usa il nome generato",
        useSuggested: ({ name }: { name: string }) => `Usa il nome suggerito: ${name}`,
        createNamed: ({ name }: { name: string }) => `Crea worktree: ${name}`,
        customHint: "Oppure digita un nome sopra per un worktree personalizzato",
        hints: {
          create: "crea",
          back: "indietro",
        },
      },
      reuseOrCreate: {
        title: "Il branch ha già un worktree",
        useExisting: "Usa worktree esistente",
        createNew: "Crea nuovo worktree da questo branch",
        createNewSubtitle: "Dirama in un nuovo worktree con nome",
      },
      hints: {
        navigate: "naviga",
        select: "seleziona",
        back: "indietro",
      },
    },
    resume: {
      title: "Riprendi sessione",
      optional: "Riprendi: Opzionale",
      chipOptional: ({ agent }: { agent: string }) => `Riprendi sessione ${agent}`,
      pickerTitle: "Riprendi sessione",
      subtitle: ({ agent }: { agent: string }) =>
        `Incolla un ID sessione ${agent} per riprendere`,
      placeholder: ({ agent }: { agent: string }) =>
        `Incolla ID sessione ${agent}…`,
      browse: "Sfoglia sessioni",
      paste: "Incolla",
      save: "Salva",
      clearAndRemove: "Cancella",
      helpText: "Puoi trovare gli ID sessione nella schermata Info sessione.",
      cannotApplyBody:
        "Questo ID di ripresa non può essere applicato ora. Happier avvierà invece una nuova sessione.",
    },
    codexResumeBanner: {
      title: "Server di ripresa di Codex",
      updateAvailable: "Aggiornamento disponibile",
      systemCodexVersion: ({ version }: { version: string }) =>
        `Codex di sistema: ${version}`,
      resumeServerVersion: ({ version }: { version: string }) =>
        `Server Codex resume: ${version}`,
      notInstalled: "non installato",
      latestVersion: ({ version }: { version: string }) =>
        `(più recente ${version})`,
      registryCheckFailed: ({ error }: { error: string }) =>
        `Controllo del registro non riuscito: ${error}`,
      install: "Installa",
      update: "Aggiorna",
      reinstall: "Reinstalla",
    },
    codexResumeInstallModal: {
      installTitle: "Installare il server di ripresa di Codex?",
      updateTitle: "Aggiornare il server di ripresa di Codex?",
      reinstallTitle: "Reinstallare il server di ripresa di Codex?",
      description:
        "Questo installa un wrapper sperimentale del server MCP di Codex usato solo per operazioni di ripresa.",
    },
    codexAcpBanner: {
      title: "Codex ACP",
      install: "Installa",
      update: "Aggiorna",
      reinstall: "Reinstalla",
    },
    codexAcpInstallModal: {
      installTitle: "Installare Codex ACP?",
      updateTitle: "Aggiornare Codex ACP?",
      reinstallTitle: "Reinstallare Codex ACP?",
      description:
        "Questo installa un adattatore ACP sperimentale per Codex che supporta il caricamento/la ripresa dei thread.",
    },
        githubCliBanner: {
            title: 'GitHub CLI',
            install: 'Installa',
            update: 'Aggiorna',
            reinstall: 'Reinstalla',
        },
    githubCliInstallModal: {
      installTitle: "Installare GitHub CLI?",
      updateTitle: "Aggiornare GitHub CLI?",
      reinstallTitle: "Reinstallare GitHub CLI?",
      description:
        "Questo installa GitHub CLI così Happier può usare la tua autenticazione GitHub locale per i flussi di pull request.",
    },
  },

  sessionHistory: {
    // Used by session history screen
    title: "Cronologia sessioni",
    empty: "Nessuna sessione trovata",
    today: "Oggi",
    yesterday: "Ieri",
    daysAgo: ({ count }: { count: number }) =>
      `${count} ${count === 1 ? "giorno" : "giorni"} fa`,
    viewAll: "Visualizza tutte le sessioni",
  },

  sessionHandoff: sessionHandoffTranslationExtensions.it,

  session: {
    inputPlaceholder: "Scrivi un messaggio ...",
    transcriptNavigation: {
      title: "Naviga",
      modeAll: "Tutti",
      modePinned: "Fissati",
      entryCount: ({ count }: { count: number }) => `${count} ${count === 1 ? "voce" : "voci"}`,
      pinnedCount: ({ count }: { count: number }) => `${count} fissati`,
      emptyPinnedTitle: "Nessun messaggio fissato",
      emptyPinnedBody: "Fissa i messaggi per tenere qui i turni importanti.",
      emptyAllTitle: "Nessuna voce di navigazione",
      emptyAllBody: "I turni utente e i messaggi fissati appariranno qui.",
      entryA11y: ({ label }: { label: string }) => `Vai a ${label}`,
      entryPinnedA11y: ({ label }: { label: string }) => `Vai al messaggio fissato: ${label}`,
      fallbackPinnedAssistant: "Messaggio assistente fissato",
      fallbackPinnedTool: "Messaggio strumento fissato",
      fallbackPinnedMessage: "Messaggio fissato",
      pinMessageA11y: "Fissa messaggio",
      unpinMessageA11y: "Rimuovi fissaggio messaggio",
      pinToolCallA11y: "Fissa chiamata strumento",
      unpinToolCallA11y: "Rimuovi fissaggio chiamata strumento",
      jumpFailed: "Impossibile passare a questo messaggio.",
      emptyPinnedHint: "Passa il cursore su un messaggio e scegli l'icona di fissaggio per fissarlo.",
      emptyPinnedPrivacy: "I messaggi fissati vengono salvati solo su questo dispositivo.",
      awaitingReply: "In attesa della risposta",
      replyNotLoaded: "Risposta non ancora caricata",
      loadingBody: "Creazione della cronologia di questa sessione",
      railScrollUpA11y: "Scorri la navigazione verso l’alto",
      railScrollDownA11y: "Scorri la navigazione verso il basso",
    },
    usageLimitRecovery: {
        overloadTitle: "Modello sovraccarico",
        overloadWaiting: "In attesa di riprovare.",
        overloadDispatching: "Nuovo tentativo in corso.",
        overloadAwaiting: "In attesa di una risposta dal modello.",
        overloadStopped: "Tentativi automatici interrotti. Puoi riprovare.",
        overloadExhausted: "Tentativi automatici esauriti. Puoi riprovare.",
        overloadOffline: "Riconnettiti alla macchina della sessione per verificare i tentativi.",
        stopRetrying: "Interrompi tentativi",
        overloadCountdown: ({ seconds, attempt }: { seconds: number; attempt: number }) => `Modello sovraccarico — nuovo tentativo tra ${seconds} secondi · tentativo ${attempt}`,
        overloadAttempt: ({ attempt }: { attempt: number }) => `Tentativo ${attempt}`,
      title: "Limite di utilizzo raggiunto",
      readyTitle: "Limite di utilizzo reimpostato",
      resetBody: ({ time, duration }: { time: string; duration?: string }) =>
        `Questo provider chiede alla sessione di attendere fino a ${time}${duration ? ` (${duration})` : ''} prima di continuare.`,
      genericBody: "Questo provider chiede alla sessione di attendere prima di continuare.",
      stoppedBody: "Il recupero automatico si è interrotto e non riproverà da solo. Riprova qui sotto.",
      resetCreditBody: ({ count }: { count: number }) =>
        `${count} ${count === 1 ? "reset di utilizzo disponibile" : "reset di utilizzo disponibili"}.`,
      resetCreditExpiresBody: ({ count, time }: { count: number; time: string }) =>
        `${count} ${count === 1 ? "reset di utilizzo disponibile" : "reset di utilizzo disponibili"}; il prossimo scade ${time}.`,
      readyBody: "Ora puoi riprendere questa sessione.",
      enableAction: "Riprendi quando il limite si reimposta",
      cancelAction: "Smetti di attendere",
      checkNowAction: "Controlla il limite ora",
      consumeResetCreditAction: "Applica reset",
      resumeNowAction: "Riprendi ora",
      switchFallbackNowAction: "Passa all'alternativa ora",
      switchAccountNowAction: "Cambia account ora",
      retryTemporaryThrottleAction: "Riprova ora",
      rememberAction: "Attendi e riprendi sempre",
      forgetAction: "Chiedi ogni volta",
      hideBannerAction: "Nascondi banner del limite di utilizzo",
      showBannerAction: "Mostra banner del limite di utilizzo",
      statusLimitReached: "Limite raggiunto",
      statusTemporaryThrottle: "Limitato temporaneamente",
      statusReady: "Pronto per riprendere",
      statusWaiting: "In attesa del ripristino del limite",
      statusWaitingUntil: ({ time }: { time: string }) => `In attesa fino a ${time}`,
      statusWaitingResetUntil: ({ time }: { time: string }) => `In attesa del ripristino della quota (si ripristina alle ${time})`,
      statusAccountRotationPending: "Rotazione account in sospeso",
      statusChecking: "Controllo del limite",
      statusPaused: "Attesa in pausa",
      statusExhausted: "Gruppo esaurito",
    },
    workState: {
      commandDescription: "Imposta o consulta l’obiettivo della sessione",
      unsupportedTitle: "Obiettivo non disponibile",
      unsupportedMessage:
        "Questo backend non supporta ancora obiettivi di sessione modificabili.",
      notReadyTitle: "Controlli dell'obiettivo non ancora pronti",
      notReadyMessage:
        "Questa sessione è ancora in fase di avvio. Riprova a impostare l'obiettivo tra un momento.",
      noCurrentGoalTitle: "Nessun obiettivo da aggiornare",
      noCurrentGoalMessage:
        "Imposta un obiettivo prima di metterlo in pausa o riprenderlo.",
      dirtyCloseTitle: "Scartare le modifiche all’obiettivo?",
      dirtyCloseBody: "Le modifiche non salvate all’obiettivo andranno perse.",
      emptyPlaceholder: "Ancora niente qui",
      badge: {
        goal: ({ title }: { title: string }) => `Obiettivo: ${title}`,
        goalPaused: "Obiettivo in pausa",
        goalBlocked: "Obiettivo bloccato",
        goalBudgetLimited: "Obiettivo limitato dal budget",
        goalComplete: "Obiettivo completato",
        item: ({ title }: { title: string }) => title,
      },
      group: {
        active: "Attivo",
        pending: "In sospeso",
        blockedPaused: "Bloccato o in pausa",
        done: "Completato o annullato",
      },
    activity: {
        sectionTitle: "In esecuzione ora",
        openFullRoster: "Apri tutti gli agenti",
    },
    workflow: {
        join: ({ left, right }: { left: string; right: string }) => `${left} · ${right}`,
    },
      goal: {
        title: "Obiettivo",
        placeholder: "Su cosa dovrebbe concentrarsi questa sessione?",
        set: "Imposta obiettivo",
        setTitle: "Imposta un obiettivo",
        setSubtitle: "Dai un focus a questa sessione così l’agente resta in carreggiata.",
        addBudget: "+ Aggiungi un limite di budget (opzionale)",
        removeBudget: "Rimuovi budget",
        noUsageYet: "Ancora nessun utilizzo",
        tokensSuffix: ({ count }: { count: string }) => `${count} token`,
        pause: "Pausa",
        resume: "Riprendi",
        clear: "Cancella",
        clearTitle: "Cancellare l’obiettivo?",
        clearBody: "Rimuove l’obiettivo modificabile da questa sessione.",
        statusActive: "Attivo",
        statusPaused: "In pausa",
        statusComplete: "Completato",
        statusBudgetLimited: "Limitato dal budget",
        budgetReachedBody: "Questo obiettivo ha raggiunto il budget di token. Rimuovi il budget per continuare.",
        removeBudgetAndResume: "Rimuovi budget e continua",
        statusInterrupted: "Interrotto",
        tokenBudget: "Budget token",
        budgetProgress: ({ used, budget }: { used: string; budget: string }) => `${used} / ${budget}`,
        budgetCaption: ({ budget }: { budget: string }) => `su ${budget} di budget`,
        budgetPlaceholder: "Limite token",
        invalidBudget: "Inserisci un budget token positivo.",
        pending: "Impostazione obiettivo…",
        stillWaiting: "In attesa di conferma…",
        accessibilityCurrent: ({ objective }: { objective: string }) => `Obiettivo attuale: ${objective}`,
        errorUnsupportedResponse: "Risposta RPC della sessione non supportata",
        errorUnknown: "Errore sconosciuto",
        errorCannotResume: "Impossibile riprendere la sessione per aggiornare l’obiettivo nativo",
      },
    },
    rightPanel: {
      tabs: {
        git: "Git",
      },
    },
    toolCalls: "Chiamate strumento",
    toolCallsCollapsedPreviewMore: ({ count }: { count: number }) => `+${count} in più…`,
    agentContinuation: {
      currentAgentAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Esegue questa sessione.`,
      currentAgentLastUsedAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Ultimo usato da questa sessione.`,
      currentAgentLastReportedAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Ultimo segnalato per questa sessione.`,
      armedAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Selezionato per il tuo prossimo messaggio.`,
      detailTitle: ({ agent }: { agent: string }) => `Continua con ${agent}`,
      sendLabel: ({ agent }: { agent: string }) => `Continua con ${agent}`,
      detailDescription: 'La conversazione recente resta come testo; immagini e file no. Non viene inviato nulla fino al prossimo messaggio.',
      detailDescriptionEmpty: 'Non c’è ancora una conversazione da conservare. Non viene inviato nulla fino al prossimo messaggio.',
      announcement: ({ agent }: { agent: string }) => `${agent} selezionato per il prossimo messaggio. Non è stato inviato nulla.`,
      dividerTitle: ({ from: from_, to }: { from: string; to: string }) => `Questa sessione è continuata da ${from_} a ${to}`,
      handedOver: {
          open: "Mostra il contesto trasferito qui",
          title: "Contesto trasferito",
          reconstructed: "Ricostruito ora dalla trascrizione di questa sessione, non salvato all’epoca: può quindi differire da ciò che è stato inviato. Ciò che l’Agent precedente stava seguendo, e il suo registro, non possono essere ricostruiti e vengono quindi omessi.",
          loading: "Ricostruzione…",
          empty: "Non è stato trasferito nulla. Non c’era alcuna conversazione precedente da riprodurre.",
          unavailableOperation: "Aggiorna o riconnetti la CLI su questa macchina per ricostruirlo.",
          notRebuildable: "Qui è stato trasferito del contesto, ma la trascrizione di questa sessione non lo contiene più, quindi non può essere ricostruito.",
          unavailableSource: "Happier non è riuscito a leggere la trascrizione di questa sessione, quindi non può ricostruirlo.",
          unreachable: "Happier non è riuscito a raggiungere la macchina che ospita questa sessione.",
          retryAction: "Riprova",
          jumpAction: "Vai all’ultimo messaggio incluso",
      },
      checking: "Verifica della disponibilità…",
      unavailable: {
        unsupportedSession: ({ agent }: { agent: string }) => `Questa sessione non può continuare con ${agent}.`,
        updateCli: "Aggiorna la CLI su questa macchina per cambiare agente.",
        updateOrReconnect: "Aggiorna o riconnetti la CLI per cambiare agente.",
        targetNotProven: ({ agent }: { agent: string }) => `Il passaggio a ${agent} non è ancora supportato.`,
        targetUnavailable: ({ agent }: { agent: string }) => `${agent} non è disponibile su questa macchina.`,
      },
      transition: {
        rejected: {
          unsupportedOperation: 'Questa sessione non supporta il cambio di agente. Non è stato inviato nulla.',
          forbidden: 'Non hai i permessi per cambiare l’agente di questa sessione. Non è stato inviato nulla.',
          sameTarget: ({ agent }: { agent: string }) => `Questa sessione usa già ${agent}. Non è stato inviato nulla.`,
          staleSelection: 'La sessione è cambiata mentre sceglievi. Non è stato inviato nulla: riprova.',
          targetUnavailable: ({ agent }: { agent: string }) => `${agent} non è disponibile su questa macchina. Non è stato inviato nulla.`,
          sourceNotIdle: ({ agent }: { agent: string }) => `${agent} sta ancora lavorando. Non è stato inviato nulla: riprova quando ha finito.`,
          sourceStopFailed: ({ agent }: { agent: string }) => `Non è stato possibile arrestare ${agent}, quindi non è cambiato nulla. Non è stato inviato nulla.`,
          connectedAccountUnsupported: ({ agent }: { agent: string }) => `Questo account non può essere usato con ${agent}. Non è stato inviato nulla: scegli un altro account e riprova.`,
          connectedAccountMissing: ({ account }: { account: string }) => `L’account selezionato «${account}» non esiste più. Il cambio non è iniziato e la sessione corrente è invariata. Scegli un altro account e riprova.`,
        },
        conflictingDestination: ({ agent }: { agent: string }) => `Non è stato inviato nulla. Questo messaggio ha già un’altra destinazione, quindi non può anche passare questa sessione a ${agent}. Rimuovine uno dei due e invia di nuovo.`,
        sourceStopped: ({ source, agent }: { source: string; agent: string }) => `${source} si è arrestato, ma il passaggio a ${agent} non è stato completato. Il messaggio non è stato inviato.`,
        switched: ({ agent }: { agent: string }) => `Questa sessione ora usa ${agent}, ma il messaggio non è stato inviato. Invialo di nuovo.`,
        /** Compact status for the collapsed composer banner badge. */
        badgeLabel: 'Cambio di Agente',
        /** Delegates to the Session’s existing resume owner; never a second start path. */
        resumeAction: 'Riprendi sessione',
        unknown: 'Happier non è riuscito a confermare cosa è successo. Controlla questa sessione prima di inviare di nuovo.',
      },
    },
    sourceContext: {
        chipLabel: ({ session }: { session: string }) => `Da ${session}`,
        unknownSession: "un’altra sessione",
        detailTitle: "Continuazione da un’altra sessione",
        detailBodyLatest: ({ session }: { session: string }) => `La conversazione di ${session} verrà portata come contesto di questa nuova sessione.`,
        detailBodyAtMessage: ({ session }: { session: string }) => `La conversazione di ${session}, fino al messaggio scelto, verrà portata come contesto di questa nuova sessione.`,
        carriedOver: "La conversazione verrà portata con te",
        removeAction: "Rimuovi",
        removeA11y: "Rimuovi la conversazione di origine",
        keepAction: "Mantienila",
        serverMismatch: "Quella conversazione si trova su un altro server Happier. Torna a quel server oppure rimuovi la conversazione di origine per ripartire da zero.",
    },
    forking: {
      dividerTitle: "Derivato da un contesto precedente",
      dividerTitleWithParent: ({ parent }: { parent: string }) => `Derivato da ${parent}`,
      dividerSubtitle: "Contesto precedente (sola lettura)",
      openParent: "Apri",
      openParentA11y: "Apri la sessione padre",
      forkFromMessageA11y: "Deriva da questo messaggio",
      strategy: {
          title: "Deriva questa sessione",
          subtitleLatest: "Crea un ramo dal punto in cui si trova ora questa conversazione.",
          subtitleFromMessage: "Crea un ramo da questo punto della conversazione.",
          recommended: "Consigliato",
          native: {
              title: "Derivazione nativa",
              subtitle: "L’agente deriva la propria conversazione. Il più fedele all’originale.",
          },
          replay: {
              title: "Derivazione con Replay",
              subtitle: "Happier riproduce la conversazione fatta finora come contesto della nuova sessione.",
          },
          configure: {
              title: "Configura una nuova sessione",
              subtitle: "Scegli un altro agente, modello, macchina o cartella e porta con te questa conversazione.",
          },
          unavailable: {
              nativeAgent: "Questo agente non può derivare la propria conversazione.",
              nativeFromMessage: "Questo agente può derivare l’intera conversazione, ma non da un messaggio precedente.",
              replayOff: "Replay è disattivato nelle Impostazioni.",
              replaySettingsAction: "Impostazioni Replay",
          },
          progress: {
              creatingNative: "Creazione della derivazione nativa…",
              creatingReplay: "Creazione della derivazione con Replay…",
              opening: "Apertura della derivazione…",
              stalledTitle: "La derivazione è stata creata",
              stalledBody: "Non è ancora comparsa qui. Prova ad aprirla di nuovo.",
              openAction: "Apri la derivazione",
          },
          unknown: {
              title: "Happier non ha potuto confermare la derivazione",
              body: "La richiesta è partita, quindi una derivazione potrebbe già esistere. Controlla invece di riprovare, perché un secondo tentativo potrebbe crearne una duplicata.",
              checkAction: "Cerca la derivazione",
              checking: "Ricerca della derivazione…",
              noneFound: "Ancora nessuna derivazione corrispondente. Potrebbe essere in avvio, puoi controllare di nuovo.",
              ambiguous: "È comparsa più di una derivazione corrispondente. Apri l’elenco delle sessioni per scegliere quella giusta.",
          },
          failure: {
              updateRequired: "Aggiorna o riconnetti la CLI su questa macchina per derivare questa sessione.",
              generic: "Happier non è riuscito a creare la derivazione.",
          },
      },
	    },
	    transcriptGap: {
	      earlierMessages: "Messaggi precedenti",
	      laterMessages: "Messaggi successivi",
	    },
	    rollback: {
	      latestTurnA11y: "Ripristina l'ultimo turno",
	      beforeUserMessageA11y: 'Ripristina fino a prima di questo messaggio',
	    },
	    resuming: "Ripresa in corso...",
	    resumeFailed: "Impossibile riprendere la sessione",
        pendingActivation: {
            waiting_offline: { title: 'Messaggio in coda per questa macchina', body: 'Verrà elaborato quando questa macchina e il relativo daemon torneranno online.' },
            waiting: { title: 'In attesa di ripresa', body: 'Il messaggio è al sicuro nella coda mentre il daemon riprende questa sessione.' },
            failed: { title: 'Impossibile riprendere la sessione', body: 'Il messaggio è ancora al sicuro nella coda. Riprova quando vuoi.' },
            queued: { title: 'Messaggio in coda', body: 'Questa sessione inattiva ha un messaggio in coda. Riprendila quando vuoi.' },
            queued_offline: { title: 'Messaggio in attesa di ripresa manuale', body: 'Resterà in coda finché non riprenderai questa sessione.' },
            actions: { retry: 'Riprova', resume: 'Riprendi', process_when_online: 'Elabora quando online', keepQueued: 'Mantieni in coda', autoResumeOptions: 'Opzioni di ripresa automatica' },
        },
        composerBanners: {
            showBannerAction: 'Mostra banner',
            hideBannerAction: 'Nascondi banner',
	    },
	    runnerRestartBackgroundWork: {
	        title: 'Lavoro in background in corso',
	        body: ({ count }: { count: number }) => `È in corso del lavoro in background (${count}). Il riavvio lo interromperà.`,
	        confirmAction: 'Interrompi e riavvia',
	    },
	    staleRunner: {
	      title: "La sessione è ancora in esecuzione su una CLI precedente",
	      body: "Riavvia il runner di questa sessione per continuare con la CLI del daemon aggiornata. La sessione Happier resta la stessa.",
	      busyBody: "Il runner della sessione è occupato. Riprova al termine dell’attività corrente.",
	      failureBody: "Happier non è riuscito a riavviare questo runner di sessione. Riprova dopo l’aggiornamento della sessione.",
	      identityChangedBody: "Il runner della sessione è cambiato durante la richiesta di riavvio. Aggiorna la sessione e riprova.",
	      ineligibleBody: "Questo runner di sessione non è più idoneo per un riavvio pianificato.",
	      unsupportedBody: "Questo daemon non espone ancora l’operazione di riavvio del runner di sessione.",
	      versionUnknownBody: "Happier non può ancora confermare quale versione della CLI stia usando questo runner.",
	      restartAction: "Riavvia runner",
	      restartPendingAction: "Riavvio...",
	      statusBadge: "CLI precedente",
	      showBannerAction: "Mostra avviso CLI precedente",
	      hideBannerAction: "Nascondi avviso CLI precedente",
	      errorTitle: "Riavvio runner non disponibile",
	      errorBody: "Il daemon non è riuscito a riavviare questo runner di sessione. La sessione è ancora disponibile.",
	    },
	    mcpRestartRequired: {
	        title: "Riavvia per applicare le modifiche MCP",
	        body: "I server MCP vengono applicati all’avvio di una sessione. Riavvia questo runner per usare la selezione aggiornata.",
	        failureBody: "Happier non ha potuto riavviare questo runner. La selezione MCP è salvata e verrà applicata al prossimo avvio.",
	        restartAction: "Riavvia sessione",
	        restartPendingAction: "Riavvio…",
	        badgeLabel: "Modifiche MCP",
	        showBannerAction: "Mostra avviso di riavvio MCP",
	        hideBannerAction: "Nascondi avviso di riavvio MCP",
	        errorTitle: "Riavvio sessione non disponibile",
	        errorBody: "Il runner non è stato riavviato. La selezione MCP è salvata e verrà applicata al prossimo avvio della sessione.",
	    },
	    invalidLinkTitle: "Link di sessione non valido",
	    invalidLinkDescription: "Il link della sessione è mancante o non valido. Controlla l’URL e riprova.",
	    resumeSupportNoteChecking:
	      "Nota: Happier sta ancora verificando se questa macchina può riprendere la sessione del provider.",
	    resumeSupportNoteUnverified:
	      "Nota: Happier non è riuscito a verificare il supporto alla ripresa su questa macchina.",
    resumeSupportDetails: {
      cliNotDetected: "CLI non rilevata sulla macchina.",
      capabilityProbeFailed: "Verifica delle capacità non riuscita.",
      acpProbeFailed: "Verifica ACP non riuscita.",
      loadSessionFalse: "L’agente non supporta il caricamento delle sessioni.",
    },
    inactiveResumable: "Inattiva (riprendibile)",
    inactiveMachineOffline: "Inattiva (macchina offline)",
    inactiveNotResumable: "Inattiva",
    inactiveNotResumableNoticeTitle: "Questa sessione non può essere ripresa",
    inactiveNotResumableNoticeBody: ({ provider }: { provider: string }) =>
      `Questa sessione è terminata e non può essere ripresa perché ${provider} non supporta il ripristino del contesto qui. Avvia una nuova sessione per continuare.`,
    machineOfflineNoticeTitle: "La macchina è offline",
    machineOfflineNoticeBody: ({ machine }: { machine: string }) =>
      `“${machine}” è offline. Puoi mettere in coda un messaggio ora; Happier continuerà quando la macchina tornerà online.`,
      machineOfflineCannotResume:
        "La macchina è offline. Riportala online per riprendere questa sessione.",
          openRuns: "Apri esecuzioni della sessione",
          openAutomations: "Apri automazioni della sessione",
          openSubagents: ({ count }: { count: number }) => (count > 0 ? `Apri agenti (${count})` : 'Apri agenti'),
          openTranscriptNavigation: "Apri navigazione della trascrizione",
          participants: {
            to: 'A',
            lead: 'Principale',
            sendToTitle: 'Invia a',
            broadcast: ({ teamId }: { teamId: string }) => `Trasmissione: ${teamId}`,
            executionRun: ({ runId }: { runId: string }) => `Esecuzione ${runId}`,
            cardTo: ({ label }: { label: string }) => `A: ${label}`,
            unsupportedAttachmentsOrReviewComments: 'L’invio a un destinatario non supporta ancora allegati o commenti di revisione.',
          },
          // Agent-activity row vocabulary. Status is rendered as a translated word, never as a raw
          // enum, so colour is never the only carrier of an abnormal state.
          agentActivity: {
              composer: {
                  workflowsWithAgents: ({ workflows, agents }: { workflows: number; agents: number }) =>
                    `${workflows} ${workflows === 1 ? 'workflow' : 'workflow'}, ${agents} ${agents === 1 ? 'agente' : 'agenti'}`,
                  workflowsRunning: ({ count }: { count: number }) => (count === 1 ? '1 workflow in corso' : `${count} workflow in corso`),
                  subagentsWorking: ({ count }: { count: number }) => (count === 1 ? '1 subagente al lavoro' : `${count} subagenti al lavoro`),
                  backgroundTasksRunning: ({ count }: { count: number }) => (count === 1 ? '1 comando in background in corso' : `${count} comandi in background in corso`),
              },
            untitled: "Agente senza nome",
            screenTitle: "Agenti",
            transcriptScreenTitle: "Trascrizione dell'agente",
            menuTitle: "Azioni dell’agente",
            row: {
              a11yLabel: ({ title, status }: { title: string; status: string }) => `${title}, ${status}`,
                expand: ({ title }: { title: string }) => `Mostra l’attività recente di ${title}`,
                collapse: ({ title }: { title: string }) => `Nascondi l’attività recente di ${title}`,
            },
            staleness: {
              quiet: "Nessun aggiornamento recente",
              stale: ({ minutes }: { minutes: number }) => `Nessun aggiornamento da oltre ${minutes} min`,
            },
            sessionNotice: {
              stopped: "Questa sessione si è interrotta: ciò che è mostrato potrebbe non essere più in esecuzione.",
              stoppedAuth: "Questa sessione si è interrotta perché l'accesso è scaduto: ciò che è mostrato potrebbe non essere più in esecuzione.",
              unobserved: "Questa sessione non è più osservata: ciò che è mostrato potrebbe non essere più in esecuzione.",
            },
            backgroundTask: {
                title: "Comando in background",
                statusWithDuration: ({ status, duration }: { status: string; duration: string }) => `${status} · ${duration}`,
                openCommand: "Apri il comando nella trascrizione",
            },
            preview: {
                openDetails: 'Apri i dettagli',
                empty: 'Ancora nulla da mostrare',
            },
            status: {
              queued: "In coda",
              starting: "Avvio in corso",
              running: "In esecuzione",
              waiting: "In attesa di approvazione",
              blocked: "Bloccato",
              succeeded: "Completato",
              failed: "Non riuscito",
              timedOut: "Tempo scaduto",
              cancelled: "Annullato",
              unknown: "Sconosciuto",
            },
            time: {
              staleA11y: ({ duration }: { duration: string }) => `${duration} trascorsi, nessun aggiornamento recente`,
              hoursMinutes: ({ hours, minutes }: { hours: number; minutes: string }) => `${hours} h ${minutes} min`,
              elapsedA11y: ({ duration }: { duration: string }) => `In esecuzione da ${duration}`,
              totalA11y: ({ duration }: { duration: string }) => `Durata ${duration}`,
            },
            action: {
              openFull: "Apri vista completa",
              openAdvanced: "Dettagli avanzati",
              send: "Invia messaggio",
              stop: "Interrompi",
              delete: "Elimina",
              deleteConfirmTitle: "Eliminare questo agente?",
              deleteConfirmMessage: ({ title }: { title: string }) => `${title} verrà rimosso da questa sessione.`,
              deleteConfirmAction: "Elimina",
              deleteTeam: "Elimina team",
              deleteTeamConfirmTitle: "Eliminare questo team?",
              deleteTeamConfirmMessage: "Tutti i compagni di questo team verranno arrestati. L'operazione non è reversibile.",
              deleteTeamConfirmAction: "Elimina team",
            },
            section: {
              working: "In corso",
              finished: "Completati",
            },
            list: {
              showAllFinished: ({ count }: { count: number }) => `Mostra tutti (${count})`,
            },
            empty: {
              firstUseTitle: "I tuoi agenti compariranno qui",
              firstUseSubtitle: "Avviane uno e potrai seguire cosa sta facendo, quanto ha impiegato e il momento in cui ha bisogno di te.",
            },
          },
          subagents: {
            messages: {
              teamLabel: ({ teamId }: { teamId: string }) => `Squadra: ${teamId}`,
              memberLabel: ({ memberLabel, teamId }: { memberLabel: string; teamId: string }) =>
                `${memberLabel} · ${teamId}`,
              launch: {
                createTeamTitle: "Crea team",
                createMemberTitle: "Avvia compagno di squadra",
              },
              command: {
                deleteTeamTitle: "Elimina team",
                deleteMemberTitle: "Arresta compagno di squadra",
              },
            },
                        panel: {
              title: "Agenti",
              active: "Attivi",
              recent: "Recenti",
              emptyActive: "Nessun agente attivo.",
              emptyRecent: "Nessun agente recente per ora.",
              tabWithRunningCount: ({ count }: { count: number }) => `Agenti, ${count} in esecuzione`,
              openFull: "Apri vista completa",
              openAdvancedRun: "Dettagli esecuzione",
              send: "Invia messaggio",
              delete: "Elimina",
              launchSectionTitle: "Avvio",
              launchSectionSubtitle: "Avvia nuovi agenti ed esecuzioni da questa sessione.",
              sectionCount: ({ count }: { count: number }) => `${count}`,
              groupCount: ({ count }: { count: number }) => `${count} agenti`,
              launchExecutionRunsTitle: "Avvia esecuzioni",
              launchExecutionRunsSubtitle: "Apri il launcher delle esecuzioni con preset di revisione, piano o delega.",
              launchExecutionRunsAdvanced: "Avanzate…",
              launchClaudeTeamsTitle: "Avvia team Claude",
              launchClaudeTeamsSubtitle: "Crea un team o avvia un compagno con comandi strutturati dei team Claude.",
              teamIdLabel: "ID team",
              teamIdPlaceholder: "id-team",
              teamDescriptionPlaceholder: "Di cosa si occupa questo team?",
              launchClaudeTeamA11y: "Crea team Claude",
              launchClaudeTeamAction: "Crea team",
              teammateTeamIdLabel: "Team del compagno",
              teammateLabelPlaceholder: "Etichetta del compagno",
              teammateInstructionsPlaceholder: "Cosa deve fare questo compagno?",
              launchTeammateA11y: "Avvia compagno",
              launchTeammateAction: "Avvia compagno",
            typeFact: ({ value }: { value: string }) => `Tipo: ${value}`,
            nativeTypeFact: ({ value }: { value: string }) => `Tipo nativo: ${value}`,
            modelFact: ({ value }: { value: string }) => `Modello: ${value}`,
            agentIdFact: ({ value }: { value: string }) => `ID agente: ${value}`,
            durationFact: ({ value }: { value: string }) => `Durata: ${value}`,
              providerFact: ({ value }: { value: string }) => `Fornitore: ${value}`,
              backendFact: ({ value }: { value: string }) => `Backend: ${value}`,
              intentFact: ({ value }: { value: string }) => `Intenzione: ${value}`,
              errors: {
                teamIdRequired: "Inserisci prima un ID team.",
                memberTeamIdRequired: "Inserisci prima l'ID team del compagno.",
                memberLabelRequired: "Inserisci prima un'etichetta per il compagno.",
                memberInstructionsRequired: "Inserisci prima le istruzioni per il compagno.",
              },
            },
            details: {
              unavailable: "Questa trascrizione dell'agente non è più disponibile.",
            },
            kind: {
              execution_run: "Esecuzione",
              agent_team_member: "Agente del team",
              subagent_sidechain: "Subagente",
            },
            intent: {
              review: "Revisione",
              plan: "Piano",
              delegate: "Delega",
            },
          },
          actionMenu: {
            openA11y: "Apri azioni della sessione",
          },
        detailsPanel: {
          emptyHint: "Apri un file o un diff dal pannello di destra.",
          unsupportedTab: "Scheda dettagli non supportata.",
          transcriptFromOtherSession: "Questa trascrizione appartiene a un'altra sessione.",
          closeA11y: "Chiudi dettagli",
              openRightSidebarA11y: "Apri barra laterale destra",
              closeRightSidebarA11y: "Chiudi barra laterale destra",
              openTabA11y: ({ title }: { title: string }) => `Apri scheda ${title}`,
              pinTabA11y: "Fissa scheda",
              unpinTabA11y: "Rimuovi fissaggio scheda",
              pinnedTabA11y: "Scheda fissata",
              closeTabA11y: "Chiudi scheda",
              enterFocusModeA11y: "Entra in modalità focus pannello",
              exitFocusModeA11y: "Esci dalla modalità focus pannello",
        },
  
      actionsDraft: {
        noInputHints: "Questa azione non ha suggerimenti di input.",
        validation: {
          requiredField: ({ field }: { field: string }) =>
            `${field} è obbligatorio.`,
        },
      },

    planOutput: {
      title: "Piano",
      recommendedBackend: "Backend consigliato",
      risks: "Rischi",
      milestones: "Traguardi",
      adoptPlan: "Adotta piano",
      sending: "Invio…",
      failedToAdopt: "Impossibile adottare il piano",
      a11y: {
        adoptPlan: "Adotta piano",
      },
    },

    reviewFindings: {
      title: ({ count }: { count: number }) => `Risultati della revisione (${count})`,
      questionsTitle: "Domande del revisore",
      assumptionsTitle: "Ipotesi",
      findingTitle: ({
        status,
        severity,
        category,
        title,
      }: {
        status: string;
        severity: string;
        category: string;
        title: string;
      }) => `[${status}] [${severity}/${category}] ${title}`,
      status: {
        untriaged: "In sospeso",
        accept: "Implementa correzione",
        reject: "Ignora",
        defer: "Decidi più tardi",
        needsRefinement: "Chiedi chiarimenti",
      },
      refinementPlaceholder: "Cosa richiede chiarimenti?",
      actions: {
        applyTriage: "Applica azioni di revisione",
        applying: "Applicazione…",
        askReviewer: "Chiedi al revisore",
        answerQuestion: "Rispondi al revisore",
        applyAcceptedFindings: "Implementa correzioni selezionate",
        sendFollowUp: "Invia follow-up",
        sending: "Invio…",
      },
      errors: {
        applyTriageFailed: "Impossibile applicare le azioni di revisione.",
        followUpFailed: "Impossibile inviare il follow-up della revisione.",
        applyAcceptedFailed: "Impossibile inviare le correzioni selezionate.",
      },
    },

        pendingMessages: {
          title: "Messaggi in sospeso",
          indicator: ({ count }: { count: number }) => `In sospeso (${count})`,
          badgeLabel: ({ count }: { count: number }) =>
            count > 0 ? `In sospeso (+${count})` : "In sospeso",
          deliveryStatus: {
            blocked: "Bloccato",
            deliveryUncertain: 'Stato della consegna incerto',
            delivering: "In consegna",
            queuedInClaude: "In coda in Claude",
            queued: 'In coda',
            sending: 'Invio in corso…',
            sendFailed: 'Non inviato',
            waitingForTurn: 'In attesa',
          },
          deliveryBlockedReasons: {
            terminalComposerDraft: "Una bozza nel terminale blocca la consegna",
            runtimeConfigBlocked: "La configurazione di runtime blocca la consegna",
            unsupportedAction: "Questo messaggio usa un'azione di consegna non supportata",
            providerUnavailableBeforeAcceptance: "Il provider è temporaneamente non disponibile",
            ambiguousTerminalDelivery: "Lo stato della consegna è ambiguo",
            terminalHostUnreachable: "L'host del terminale non è raggiungibile",
            runtimeDisposedBeforeDelivery: "Il runtime si è chiuso prima della consegna",
            invalidPromptText: "Il testo del messaggio non può essere consegnato",
            manualUserHandled: "Segnato come gestito",
            attemptExpiredBeforeWrite: "Il tentativo di consegna è scaduto prima della scrittura",
            providerRejectedBeforeAcceptance: "Il provider ha rifiutato il messaggio",
            steeringUnavailable: "Non è possibile dirigere il turno attivo",
            payloadTooLarge: "Il messaggio è troppo grande",
            unknown: "Lo stato della consegna richiede verifica",
          },
	          empty: "Nessun messaggio in sospeso.",
	          decryptFailed: "Impossibile decifrare questo messaggio in sospeso.",
	          sendFailedNotice: 'Messaggio non inviato. Controlla la connessione e riprova.',
	          waitingForTurnNotice: ({ minutes }: { minutes: number }) =>
	              minutes > 0
	                  ? `In attesa del completamento dell’attività corrente · in esecuzione da ${minutes} min`
	                  : 'In attesa del completamento dell’attività corrente',
	          waitingForPredecessorNotice: 'In attesa di un messaggio precedente',
	          waitingForRuntimeActivityNotice: 'In attesa che termini l’attività del runtime',
	          runtimeActivityUnknownNotice: 'In attesa dello stato di attività del runtime',
	          waitingForRuntimeNotice: 'In attesa che il runtime si riconnetta',
	          steerUnavailableWaitingForTurnNotice: 'Non può essere inserito in questo turno ora · verrà inviato alla fine',
	          nonSteerableNotice: "Il turno corrente non può accettare inserimenti dopo questo cambio di modalità. Verrà eseguito dopo, oppure usa Invia ora per interrompere.",
	          steerBlockedTerminalDraftNotice: 'In attesa: una bozza nel compositore del terminale blocca la consegna. Cancellala nel terminale o interrompi il turno.',
	          clearTerminalComposer: {
	            action: "Cancella compositore",
	            confirmTitle: "Cancellare il compositore del terminale?",
	            confirmBody: "Questo elimina il testo non inviato attualmente scritto nel terminale. I messaggi in coda potranno continuare dopo.",
	            confirmButton: "Cancella compositore",
	          },
	          actions: {
            up: "Su",
            down: "Giù",
          edit: "Modifica",
            viewMore: "Mostra di più",
            viewLess: "Mostra meno",
          steerNow: "Inserisci ora",
          sendNow: "Invia ora",
          sendNowInterrupt: "Invia ora (interrompi)",
          interruptAndRunNow: "Interrompi ed esegui ora",
          continueWaiting: "Continua ad aspettare",
          dismiss: "Archivia",
          sendAsNew: "Invia come nuovo",
          retryDelivery: "Riprova",
          retrySend: 'Riprova invio',
          markHandled: "Segna come gestito",
          requeue: "Rimetti in coda",
        },
        editPrompt: {
          title: "Modifica messaggio in sospeso",
        },
        removeConfirm: {
          title: "Rimuovere il messaggio in sospeso?",
          body: "Questo eliminerà il messaggio in sospeso.",
        },
        discardConfirm: {
          title: "Scartare il messaggio in sospeso?",
          body: "Questo conserva una copia scartata e impedisce a Happier di consegnare questo messaggio in sospeso.",
        },
        markHandledConfirm: {
          title: "Segnare il messaggio in sospeso come gestito?",
          body: "Usalo solo se il provider ha già gestito il messaggio o non vuoi più che Happier lo consegni.",
        },
        dismissDeliveryConfirm: {
          title: "Archiviare la consegna incerta?",
          body: "Questo archivia il messaggio originale senza inviarlo di nuovo. Se il provider conferma la consegna in seguito, Happier può ancora aggiungere il messaggio originale alla trascrizione.",
        },
        sendAsNewConfirm: {
          title: "Inviare questo messaggio come nuovo?",
          body: "Questo archivia la consegna incerta e mette in coda una nuova copia. Il provider potrebbe aver già ricevuto l’originale, quindi il messaggio potrebbe essere gestito due volte.",
        },
        sendConfirm: {
          title: "Inviare ora?",
          interruptTitle: "Inviare ora (interrompere)?",
          body: "Questo fermerà il turno corrente e invierà questo messaggio immediatamente.",
          resumeBody: "Questo riprenderà la sessione e invierà immediatamente il messaggio.",
          takenTitle: 'Messaggio già in consegna',
          takenBody: 'L’agente ha preso questo messaggio prima di poter essere interrotto e continua il lavoro in corso. Fermare ora quel lavoro?',
        },
        discarded: {
          title: "Messaggi scartati",
          subtitle:
            "Questi messaggi non sono più in coda. La consegna potrebbe essere incerta; controlla la trascrizione prima di inviarli di nuovo.",
          label: "Scartato",
          removeConfirm: {
            title: "Rimuovere il messaggio scartato?",
            body: "Questo eliminerà il messaggio scartato.",
          },
        },
        errors: {
          updateFailed: "Impossibile aggiornare il messaggio in sospeso",
          deleteFailed: "Impossibile eliminare il messaggio in sospeso",
          discardFailed: "Impossibile scartare il messaggio in sospeso",
          sendFailed: "Impossibile inviare il messaggio in sospeso",
          restoreFailed: "Impossibile ripristinare il messaggio scartato",
          deleteDiscardedFailed: "Impossibile eliminare il messaggio scartato",
          sendDiscardedFailed: "Impossibile inviare il messaggio scartato",
          reorderFailed: "Impossibile riordinare i messaggi in sospeso",
          retryDeliveryFailed: "Impossibile riprovare la consegna in sospeso",
          actionConflict: "Questo messaggio in sospeso è cambiato durante l’applicazione dell’azione. Controlla lo stato attuale e riprova.",
          retrySendFailed: 'Impossibile inviare di nuovo il messaggio',
          markHandledFailed: "Impossibile segnare la consegna in sospeso come gestita",
          clearTerminalComposerFailed: "Impossibile cancellare il compositore del terminale",
          clearTerminalComposerUnsupported: "Questa sessione non supporta la cancellazione del compositore del terminale da Happier.",
          clearTerminalComposerUnsafe: "Il compositore del terminale non può essere cancellato in sicurezza in questo momento.",
        },
      },

      sharing: {
        title: "Condivisione",
        directSharing: "Condivisione diretta",
        addShare: "Condividi con un amico",
      accessLevel: "Livello di accesso",
      shareWith: "Condividi con",
      sharedWith: "Condiviso con",
      noShares: "Non condiviso",
      viewOnly: "Solo visualizzazione",
      viewOnlyDescription: "Può vedere la sessione ma non inviare messaggi.",
      viewOnlyMode: "Solo visualizzazione (sessione condivisa)",
      noEditPermission: "Hai accesso in sola lettura a questa sessione.",
      canEdit: "Può modificare",
      canEditDescription: "Può inviare messaggi. L’agente li esegue sul tuo computer con il tuo accesso, quindi condividi solo con persone di cui ti fidi.",
      canManage: "Può gestire",
      canManageDescription: "Può gestire la condivisione.",
      manageSharingDenied:
        "Non hai il permesso di gestire le impostazioni di condivisione per questa sessione.",
      stopSharing: "Interrompi condivisione",
      stopSharingDescription: "Revoca l’accesso diretto di questa persona.",
      recipientMissingKeys:
        "Questo utente non ha ancora registrato le chiavi di crittografia.",
      permissionApprovals: "Può approvare i permessi",
      allowPermissionApprovals: "Consenti approvazione permessi",
      allowPermissionApprovalsDescription:
        "Consente a questo utente di approvare le richieste di permesso ed eseguire strumenti sulla tua macchina.",
      permissionApprovalsDisabledTitle:
        "L’approvazione dei permessi è disattivata",
      permissionApprovalsDisabledPublic:
        "I link pubblici sono di sola lettura. Non è possibile approvare i permessi.",
      permissionApprovalsDisabledReadOnly:
        "Hai accesso di sola lettura a questa sessione.",
      permissionApprovalsDisabledInactive:
        "Questa sessione è inattiva. Non è possibile approvare i permessi.",
      permissionApprovalsDisabledNotGranted:
        "Il proprietario non ti ha consentito di approvare i permessi per questa sessione.",
      publicReadOnlyTitle: "Link pubblico (sola lettura)",
      publicReadOnlyBody:
        "Questa sessione è condivisa tramite un link pubblico. Puoi vedere messaggi e output degli strumenti, ma non puoi interagire né approvare permessi.",

      publicLink: "Link pubblico",
      publicLinkActive: "Link pubblico attivo",
      publicLinkDescription:
        "Chiunque abbia questo link può visualizzare la sessione in modo anonimo. Eliminalo o rigeneralo per revocare l’accesso a tutti.",
      createPublicLink: "Crea link pubblico",
      regeneratePublicLink: "Rigenera link pubblico",
      deletePublicLink: "Elimina link pubblico",
      linkToken: "Token del link",
      tokenNotRecoverable: "Token non disponibile",
      tokenNotRecoverableDescription:
        "Per motivi di sicurezza, i token dei link pubblici vengono salvati come hash e non possono essere recuperati. Rigenera il link per creare un nuovo token.",

      expiresIn: "Scade tra",
      expiresOn: "Scade il",
      days7: "7 giorni",
      days30: "30 giorni",
      never: "Mai",

      maxUsesLabel: "Utilizzi massimi",
      unlimited: "Illimitato",
      uses10: "10 utilizzi",
      uses50: "50 utilizzi",
      usageCount: "Conteggio utilizzi",
      usageCountWithMax: ({ used, max }: { used: number; max: number }) =>
        `${used}/${max} utilizzi`,
      usageCountUnlimited: ({ used }: { used: number }) => `${used} utilizzi`,

      requireConsent: "Richiedi consenso",
      requireConsentDescription:
        "Chiedi il consenso prima di registrare l'accesso.",
      consentRequired: "Consenso richiesto",
      consentDescription:
        "Questo link richiede il tuo consenso per registrare IP e user agent.",
      acceptAndView: "Accetta e visualizza",
      sharedBy: ({ name }: { name: string }) => `Condiviso da ${name}`,

      shareNotFound: "Link di condivisione non trovato o scaduto",
      failedToDecrypt: "Impossibile decifrare la sessione",
      noMessages: "Nessun messaggio",
      session: "Sessione",
    },
  },

  commandPalette: {
    placeholder: "Digita un comando o cerca...",
    noCommandsFound: "Nessun comando trovato",
        shortcutsHelpTitle: 'Scorciatoie da tastiera',
        shortcutsHelpBody: ({ shortcuts }: { shortcuts: string }) => `Scorciatoie attive:\n${shortcuts}`,
        shortcutsHelpEmpty: 'Nessuna scorciatoia attiva su questo dispositivo.',
        shortcutsHelpCommandPalette: 'Apri la palette dei comandi',
        shortcutsHelpHelp: 'Apri le scorciatoie da tastiera',
        shortcutsHelpNewSession: 'Nuova sessione',
        commands: {
            sessionsCategory: 'Sessions',
            navigationCategory: 'Navigation',
            recentSessionsCategory: 'Recent Sessions',
            runsCategory: 'Runs',
            voiceCategory: 'Voice',
            systemCategory: 'System',
            developerCategory: 'Developer',
            newSessionTitle: 'New Session',
            newSessionSubtitle: 'Start a new chat session',
            viewAllSessionsTitle: 'View All Sessions',
            viewAllSessionsSubtitle: 'Browse your chat history',
            settingsTitle: 'Settings',
            settingsSubtitle: 'Configure your preferences',
            accountTitle: 'Account',
            accountSubtitle: 'Manage your account',
            connectTerminalTitle: 'Scan QR to connect terminal',
            connectTerminalSubtitle: 'Approve the connection shown in your terminal',
            memorySearchTitle: 'Search Memory',
            memorySearchSubtitle: 'Search across past conversations',
            sessionFallbackTitle: ({ id }: { id: string }) => `Session ${id}`,
            sessionFallbackSubtitle: 'Switch to session',
            sessionRequiredTitle: 'Session required',
            sessionRequiredBody: 'Open a session first so this command can target it.',
            startReviewRunTitle: 'Start review run',
            startPlanRunTitle: 'Start plan run',
            startDelegationRunTitle: 'Start delegation run',
            executionRunsSubtitle: 'Execution runs',
            openSessionRunsTitle: 'Open session runs',
            runsForCurrentSessionSubtitle: 'Runs for current session',
            runsAcrossMachinesSubtitle: 'Runs across machines',
            resetVoiceAgentTitle: 'Reset voice agent',
            voiceSubtitle: 'Voice',
            signOutTitle: 'Sign Out',
            signOutSubtitle: 'Sign out of your account',
            developerMenuTitle: 'Developer Menu',
            developerMenuSubtitle: 'Access developer tools',
        },
    pets: {
      category: "Mascotte",
      wakeTitle: "Sveglia mascotte",
      wakeSubtitle: "Mostra la compagna su questa superficie.",
      tuckTitle: "Metti via la mascotte",
      tuckSubtitle: "Nasconde la compagna su questa superficie.",
      resetPositionTitle: "Ripristina posizione mascotte",
      resetPositionSubtitle: "Riporta la compagna nella posizione predefinita.",
      chooseTitle: "Scegli mascotte",
      chooseSubtitle: "Apri le impostazioni delle mascotte.",
      refreshCodexTitle: "Aggiorna mascotte Codex",
      refreshCodexSubtitle: "Apri le impostazioni e rileva le mascotte Codex locali.",
    },
  },

  commandView: {
    completedWithNoOutput: "[Comando completato senza output]",
  },

  delegation: {
    output: {
      title: "Delega",
      deliverablesTitle: "Deliverable",
    },
  },

  modelPickerOverlay: {
    refreshModelsA11y: "Aggiorna i modelli",
    loadingModelsA11y: "Caricamento modelli…",
    refreshingModelsA11y: "Aggiornamento modelli…",
    searchPlaceholder: "Cerca modelli…",
    customTitle: "Personalizzato…",
    effectiveLabel: ({ label }: { label: string }) => `Effettivo: ${label}`,
  },

  voiceAssistant: {
    connecting: "Connessione...",
    active: "Assistente vocale attivo",
    connectionError: "Errore di connessione",
    label: "Assistente vocale",
    tapToEnd: "Tocca per terminare",
  },

  voiceSurface: {
    start: "Avvia",
    stop: "Ferma",
    selectSessionToStart: "Seleziona una sessione per avviare la voce",
    targetSession: "Sessione target",
    noTarget: "Nessuna sessione selezionata",
    clearTarget: "Cancella target",
    errors: {
        sendFailed: "Impossibile inviare il tuo messaggio alla sessione.",
        sttFailed: "Impossibile trascrivere quello che hai detto. Riprova.",
        sttTimeout: "Il riconoscimento vocale è scaduto. Controlla la connessione e riprova.",
        sttAuthFailed: "Il riconoscimento vocale ha rifiutato la chiave API. Controlla la chiave e le sue restrizioni in Impostazioni → Voce.",
        sttRateLimited: "Il riconoscimento vocale ha raggiunto il limite di richieste. Attendi un momento e riprova.",
        missingSttBaseUrl: "Imposta l'URL del server di riconoscimento vocale in Impostazioni → Voce.",
        missingSttApiKey: "Aggiungi una chiave API per il riconoscimento vocale in Impostazioni → Voce.",
        recordingStartFailed: "Impossibile avviare il microfono. Verifica che nessun'altra app lo stia usando.",
        recordingStopFailed: "Impossibile completare la registrazione. Riprova.",
        deviceSttUnavailable: "Il riconoscimento vocale non è disponibile su questo dispositivo. Scegli un altro provider di riconoscimento vocale in Impostazioni → Voce.",
        speechPermissionDenied: "L'accesso al microfono o al riconoscimento vocale è stato negato. Consentilo nelle impostazioni del dispositivo.",
        deviceSttStartFailed: "Impossibile avviare il riconoscimento vocale. Riprova.",
        localNeuralSttUnavailable: "Il riconoscimento vocale sul dispositivo non è disponibile in questa build. Scegli un altro provider di riconoscimento vocale in Impostazioni → Voce.",
        localNeuralPackNotInstalled: "Scarica il modello vocale in Impostazioni → Voce.",
        localNeuralSttStartFailed: "Impossibile avviare il riconoscimento vocale sul dispositivo. Riprova.",
        localNeuralAudioCaptureFailed: "Il microfono si è interrotto inaspettatamente. Riprova.",
        ttsFailed: "Impossibile riprodurre la risposta vocale. Controlla la sintesi vocale in Impostazioni → Voce.",
        voiceAgentRequiresFeature: ({ feature }: { feature: string }) => `La modalità agente richiede di attivare «${feature}» in Impostazioni → Funzionalità.`,
        voiceAgentUnavailable: "L'agente vocale non è disponibile su questo server.",
        generic: "La voce ha riscontrato un problema.",
    },
    a11y: {
      teleport: "Teletrasporta l’agente vocale",
      toggleActivity: "Mostra/nascondi attività vocale",
      clearActivity: "Cancella attività vocale",
      bargeIn: "Interrompi",
      cancelTurn: "Annulla risposta",
    },
  },

  voiceActivity: {
    title: "Attività vocale",
    empty: "Nessuna attività vocale.",
    clear: "Cancella",
    format: {
      voiceAgent: "Agente vocale",
      you: "Tu",
      assistant: "Assistente",
      assistantStreaming: "Assistente…",
      action: "Azione",
      error: "Errore",
      status: "Stato",
      started: "Avviato",
      stopped: "Interrotto",
      errorFallback: "errore",
      eventFallback: "evento",
    },
  },

  devVoiceQa: {
    menuTitle: "Banco di prova QA vocale",
    menuSubtitle: "Controlla il vero agente vocale con prompt di testo",
    title: "Banco di prova QA vocale",
    subtitle: "Avvia il runtime vocale configurato e invia prompt senza usare il microfono.",
    instructions: "Usa questa schermata per testare il vero agente vocale locale o una sessione ElevenLabs con prompt di testo deterministici. Lascia vuoto l'ID sessione per usare il target vocale corrente o la sessione globale dell'agente vocale.",
    configurationTitle: "Configurazione",
    configuredProvider: "Provider configurato",
    qaProvider: "Provider QA attivo",
    qaStatus: "Stato QA",
    targetSession: "Sessione di destinazione corrente",
    runtimeSession: "Sessione runtime attiva",
    inputsTitle: "Input",
    sessionIdLabel: "Override ID sessione",
    sessionIdPlaceholder: "Lascia vuoto per usare il target vocale corrente",
    initialContextLabel: "Contesto iniziale",
    initialContextPlaceholder: "Contesto opzionale inviato all'avvio della sessione QA",
    promptLabel: "Richiesta",
    promptPlaceholder: "Digita il testo da inviare all'agente vocale",
    contextUpdateLabel: "Aggiornamento contesto",
    contextUpdatePlaceholder: "Aggiornamento di contesto opzionale successivo",
    actionsTitle: "Azioni",
    sendContext: "Invia contesto",
    usesCurrentProvider: "Questo banco di prova usa sempre le impostazioni vocali correnti e le integrazioni runtime reali.",
    localModeHint: "Il QA locale richiede Local voice con la modalità conversazione impostata su Agent.",
    elevenLabsHint: "Il QA ElevenLabs richiede che il provider ElevenLabs sia configurato e che la sessione realtime si connetta correttamente.",
    transcriptTitle: "Trascrizione QA",
    transcriptEmpty: "Nessuna trascrizione QA.",
    activityTitle: "Attività vocale",
    activityEmpty: "Nessuna attività vocale acquisita per la sessione QA attiva.",
  },

  server: {
    // Used by Server Configuration screen (app/(app)/server.tsx)
    serverConfiguration: "Impostazioni Relay",
    enterServerUrl: "Inserisci un URL del Relay",
    notValidHappyServer: "Non è un Happier Relay valido",
    changeServer: "Cambia Relay",
    continueWithServer: "Continuare con questo Relay?",
    resetToDefault: "Ripristina predefinito",
    resetServerDefault: "Ripristinare il Relay predefinito?",
    validating: "Verifica...",
    validatingServer: "Verifica del Relay...",
    serverReturnedError: "Il Relay ha restituito un errore",
    failedToConnectToServer: "Impossibile connettersi al Relay",
    currentlyUsingCustomServer: "Attualmente si usa un Relay personalizzato",
    customServerUrlLabel: "URL Relay personalizzato",
    advancedFeatureFooter:
      "Questa è una funzionalità avanzata. Cambia il Relay solo se sai cosa stai facendo. Dovrai disconnetterti e accedere di nuovo dopo aver cambiato Relay.",
    useThisServer: "Usa questo Relay",
    autoConfigHint:
      "Se fai self-hosting: configura prima il Relay, poi accedi (o crea un account) e infine collega il tuo terminale.",
    renameServer: "Rinomina Relay",
    renameServerPrompt: "Inserisci un nuovo nome per questo Relay.",
    renameServerGroup: "Rinomina gruppo di Relay",
    renameServerGroupPrompt: "Inserisci un nuovo nome per questo gruppo di Relay.",
    serverNamePlaceholder: "Nome del Relay",
    cannotRenameCloud: "Non puoi rinominare il Relay cloud.",
    removeServer: "Rimuovi Relay",
    removeServerConfirm: ({ name }: { name: string }) =>
      `Rimuovere "${name}" dai Relay salvati?`,
    removeServerDisconnectsThisComputer: ({ name }: { name: string }) => `Questo computer si disconnetterà anche da "${name}" e le sessioni agente in esecuzione qui per quel relay si fermeranno.`,
    removeServerMayDisconnectThisComputer: ({ name }: { name: string }) => `Se questo computer è connesso a "${name}", si disconnetterà anche lui e le sessioni agente in esecuzione qui per quel relay si fermeranno.`,
    removeServerEndsSessions: ({ count }: { count: number }) => count === 1 ? 'Ora qui è in esecuzione 1 sessione agente.' : `Ora qui sono in esecuzione ${count} sessioni agente.`,
    removeServerKeepsUserService: ({ name }: { name: string }) => `Il servizio in background di questo computer per "${name}" è stato configurato fuori da Happier, quindi resta com\u2019è.`,
    removeServerDisconnectFailed: 'Questo computer non è riuscito a disconnettersi da questo relay, quindi il relay è stato mantenuto. Riprova.',
    removeServerAnywayTitle: 'Rimuovere comunque?',
    removeServerAnywayBody: ({ name }: { name: string }) => `Non è stato possibile controllare i servizi in background di questo computer, quindi un servizio per "${name}" potrebbe continuare a funzionare qui dopo la rimozione. Puoi rimuoverlo più tardi con la CLI di Happier.`,
    removeServerAnywayConfirm: 'Rimuovi comunque',
    removeServerGroup: "Rimuovi gruppo di Relay",
    removeServerGroupConfirm: ({ name }: { name: string }) =>
      `Rimuovere "${name}" dai gruppi di Relay salvati?`,
    cannotRemoveCloud: "Non puoi rimuovere il Relay cloud.",
    signOutThisServer: "Vuoi disconnetterti anche da questo Relay?",
    signOutThisServerPrompt:
      "Sono state trovate credenziali salvate per questo Relay su questo dispositivo.",
    savedServersTitle: "Relay salvati",
    signedIn: "Connesso",
    signedOut: "Disconnesso",
    authStatusUnknown: "Stato di autenticazione sconosciuto",
    switchToServer: "Passa a questo Relay",
    active: "Attivo",
    default: "Predefinito",
    addServerTitle: "Aggiungi Relay",
    switchForThisTab: "Passa per questa scheda",
    makeDefaultOnDevice: "Imposta come predefinito su questo dispositivo",
    serverNameLabel: "Nome del Relay",
    addAndUse: "Aggiungi e usa",
      addTargetsTitle: "Aggiungi",
      addServerSubtitle: "Aggiungi un nuovo Relay e passa ad esso",
      notificationAddServerHint: "Questo Relay non è ancora salvato su questo dispositivo. Aggiungilo qui sotto per continuare.",
      serverCount: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "Relay", plural: "Relay" })}`,
      useCanonicalServerUrlTitle: "Usare l'URL canonico del Relay?",
    useCanonicalServerUrlBody:
      "Questo Relay annuncia un URL canonico che dovrebbe funzionare da altri dispositivi. Vuoi usarlo invece di quello inserito?",
    insecureHttpUrlTitle: "URL del Relay non sicuro",
    insecureHttpUrlBody:
      "Questo URL usa http:// e potrebbe non funzionare dal telefono o fuori dalla LAN. Usa HTTPS se possibile. Continuare comunque?",
    signedOutSwitchConfirmTitle: "Non sei connesso",
    signedOutSwitchConfirmBody:
      "Vuoi passare a questo Relay e tornare alla schermata iniziale per accedere o creare un account?",
    addServerGroupTitle: "Aggiungi gruppo di Relay",
    addServerGroupSubtitle: "Crea un gruppo di Relay riutilizzabile",
    serverGroupNameLabel: "Nome gruppo",
    serverGroupNamePlaceholder: "Il mio gruppo di Relay",
    serverGroupServersLabel: "Relay",
    saveServerGroup: "Salva gruppo",
    serverGroupMustHaveServer:
      "Un gruppo di Relay deve includere almeno un Relay.",
    relayDrift: {
        bannerDifferentRelayTitle: 'Il tuo servizio in background è connesso a un altro Relay',
        bannerNeedsAuthTitle: 'Il tuo servizio in background deve accedere a questo Relay',
        bannerNeedsAuthDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) =>
            `L’app sta usando ${activeRelayUrl}, ma il servizio in background ha ancora bisogno di approvazione o accesso.`,
        bannerAccountMismatchTitle: 'Il tuo servizio in background ha eseguito l’accesso con un altro account',
        bannerAccountMismatchDescription: ({ relay, account, appAccount }: { relay: string; account: string; appAccount: string }) => `Questo computer è connesso a ${relay} come ${account}, non come ${appAccount}.`,
        bannerNotConfiguredTitle: 'Il tuo servizio in background non è ancora connesso a questo Relay',
        bannerNotConfiguredDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) =>
            `L’app sta usando ${activeRelayUrl}, ma questo computer non ha ancora terminato la connessione del servizio in background.`,
        bannerNotInstalledTitle: 'Il tuo servizio in background non è installato per questo Relay',
        bannerNotInstalledDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) =>
            `L’app sta usando ${activeRelayUrl}, ma questo computer deve ancora installare il servizio in background per usarlo.`,
        bannerNotRunningTitle: 'Il tuo servizio in background è installato ma non è in esecuzione',
        bannerNotRunningDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) =>
            `L’app sta usando ${activeRelayUrl}, ma il servizio in background è fermo e deve essere riavviato.`,
        repairAction: 'Connetti il servizio in background a questo Relay',
        connectHereAction: 'Connetti qui questo computer',
        connectedElsewhere: ({ relay }: { relay: string }) => `Questo computer è connesso a ${relay}.`,
        connectedElsewhereAs: ({ relay, account }: { relay: string; account: string }) => `Questo computer è connesso a ${relay} come ${account}.`,
        serviceConnectedElsewhere: ({ relay }: { relay: string }) => `Il servizio in background è connesso a ${relay}.`,
        progressTitle: 'Connessione del servizio in background a questo Relay in corso',
        progressStepPrepare: 'Prepara il servizio in background',
        progressStepAuthenticate: 'Completa accesso e approvazione',
        statusUnknown: 'Sconosciuto',
    },
    retention: {
      title: "Criterio di conservazione",
      summary: "Riepilogo",
      keepForever: "Nessuna eliminazione automatica",
      automaticDeletionEnabled: "L'eliminazione automatica è attiva",
      detailsUnavailable: "L'eliminazione automatica è attiva, ma questo client non può mostrare tutte le politiche attive",
      singlePolicySummary: ({ domain, policy }: { domain: string; policy: string }) => `${domain}: ${policy}`,
      relayCleanupSummary: ({ policies }: { policies: string }) => `Questo relay elimina ${policies}.`,
      relayCleanupAfterDays: ({ domain, count }: { domain: string; count: number }) => `${domain} dopo ${count} ${plural({ count, singular: 'giorno', plural: 'giorni' })}`,
      relayCleanupInactiveSessionsAfterDays: ({ count }: { count: number }) => `le sessioni inattive dopo ${count} ${plural({ count, singular: 'giorno', plural: 'giorni' })}`,
      deleteInactiveSessionsDays: ({ count }: { count: number }) => `Elimina le sessioni inattive dopo ${count} ${plural({ count, singular: "giorno", plural: "giorni" })}.`,
      deleteOlderThanDays: ({ count }: { count: number }) => `Elimina i dati dopo ${count} ${plural({ count, singular: "giorno", plural: "giorni" })}.`,
      sessionNotice: ({ count }: { count: number }) => `Questo Relay elimina le sessioni inattive dopo ${count} ${plural({ count, singular: "giorno", plural: "giorni" })} di inattività.`,
      sessions: "Sessioni",
      sessionMessages: "Trascrizioni delle sessioni",
      sidechainMessages: "Trascrizioni dei sottoagenti",
      accountChanges: "Modifiche account",
      voiceSessionLeases: "Lease delle sessioni vocali",
      feedItems: "Elementi del feed",
      sessionShareAccessLogs: "Log di accesso alle condivisioni di sessione",
      publicShareAccessLogs: "Log di accesso alle condivisioni pubbliche",
      terminalAuthRequests: "Richieste di autorizzazione terminale",
      accountAuthRequests: "Richieste di autorizzazione account",
      authPairingSessions: "Sessioni di pairing autenticazione",
      repeatKeys: "Chiavi di ripetizione",
      globalLocks: "Blocchi globali",
      automationRuns: "Esecuzioni automazioni",
      automationRunEvents: "Eventi di esecuzione automazioni",
    },
    multiServerView: {
      title: "Vista concorrente multi-Relay",
      footer: "Scegli se combinare più Relay in un’unica lista di sessioni.",
      enableTitle: "Abilita vista concorrente",
      enableSubtitle: "Mostra insieme le sessioni dei Relay selezionati",
      presentationTitle: "Modalità di presentazione",
      presentation: {
        flatWithBadges: "Elenco piatto con badge del Relay",
        groupedByServer: "Raggruppato per Relay",
      },
    },
  },

  sessionTags: {
    searchOrAddPlaceholder: "Cerca o aggiungi tag",
    editTagsLabel: "Modifica tag",
    noTagsFound: "Nessun tag trovato",
    newTagItem: "Nuovo tag…",
    newTagTitle: "Nuovo tag",
    newTagMessage: "Inserisci un nome per il nuovo tag.",
    newTagConfirm: "Aggiungi",
  },

  sessionDrafts: {
    sectionTitle: 'Bozze', badge: 'Bozza', untitled: 'Bozza senza titolo', continueEditing: 'Continua a modificare', startAnother: 'Iniziane un’altra', startedOpen: "Sessione avviata · Apri",
    status: { offline: 'Non in linea', syncing: 'Sincronizzazione', conflict: 'Conflitto', machineUnavailable: 'Computer non disponibile', attachmentNeedsAttention: 'Allegato da controllare', starting: 'Avvio in corso', startFailed: 'Avvio non riuscito' },
    error: { title: 'Errore della bozza', storageDescription: 'Non è stato possibile salvare questa bozza su questo dispositivo. Copia il testo in un posto sicuro prima di uscire; il salvataggio verrà ritentato alla prossima modifica.', encryptionDescription: "Questo dispositivo non è riuscito a sincronizzare la bozza.", showDetailsHint: 'Mostra perché questa bozza ha un errore' },
    new: { action: 'Nuova bozza' }, delete: { action: 'Elimina bozza', confirmTitle: 'Eliminare la bozza?', confirmDescription: 'Questa bozza verrà rimossa dai tuoi dispositivi.' },
    conflict: { title: 'Conflitto della bozza', description: 'Questo campo è cambiato su un altro dispositivo.', mine: 'Su questo dispositivo', synced: 'Sincronizzato', useSynced: 'Usa sincronizzato', keepDevice: 'Mantieni dispositivo', copyMine: 'Copia il mio', copied: 'Copiato', copyFailed: 'Impossibile copiare', field: { text: 'Testo', mentions: 'Menzioni', attachments: 'Allegati', recipient: 'Destinatario', agentContinuation: 'Continuazione agente', executionRunDelivery: 'Consegna esecuzione' } },
  },
  sessionsList: {
    serverHeader: ({ server }: { server: string }) => `Server: ${server}`,
    storagePersistedTab: "Happier",
    storageDirectTab: "Dirette",
    renameWorkspace: 'Rinomina area di lavoro',
    renameWorkspacePromptTitle: 'Rinomina area di lavoro',
    renameWorkspacePromptPlaceholder: 'Inserisci un nome...',
    resetWorkspaceName: 'Reimposta nome',
    viewOptions: 'Opzioni vista',
    searchSessions: 'Cerca sessioni',
    searchSessionsPlaceholder: 'Cerca sessioni...',
    filterByTags: 'Filtra per tag',
    folders: 'Cartelle',
    addFolder: 'Aggiungi cartella',
    addFolderPromptTitle: 'Aggiungi cartella',
    addSubfolder: 'Aggiungi sottocartella',
    addSubfolderPromptTitle: 'Aggiungi sottocartella',
    folderNamePlaceholder: 'Nome cartella',
    renameFolder: 'Rinomina cartella',
    renameFolderPromptTitle: 'Rinomina cartella',
    moveFolder: 'Sposta cartella',
    deleteFolder: 'Elimina cartella',
    deleteFolderPromptTitle: 'Elimina cartella',
    deleteFolderPromptDescription: 'Le sessioni in questa cartella resteranno nello spazio di lavoro.',
    newSessionInFolder: 'Nuova sessione nella cartella',
    clearFolderFocus: 'Cancella focus cartella',
    folderVisibility: 'Visibilità cartelle',
    folderViewTree: 'Vista cartelle',
    folderViewOff: 'Nascondi cartelle',
    folderSortMode: 'Ordine cartelle',
    folderSortFoldersFirst: 'Cartelle prima',
    folderSortFoldersFirstDescription: 'Mostra le cartelle prima delle sessioni in ogni gruppo.',
    folderSortMixed: 'Mescolate con sessioni',
    folderSortMixedDescription: 'Mantieni cartelle e sessioni in ordine personalizzato.',
    folderSortMixedDisabledInDateMode: 'L’ordine misto delle cartelle è disponibile con l’ordine personalizzato.',
    filters: 'Filtri',
    moveToFolder: 'Sposta nella cartella',
    moveToWorkspaceRoot: "Radice dell'area di lavoro",
        sessionFallbackLabel: 'Session',
        moveSheetTitle: ({ item }: { item: string }) => 'Move ' + item,
        moveSheetDestinationLabel: 'Destination',
        moveSheetSubmit: 'Move',
        moveSheetSearchPlaceholder: 'Search folders...',
        moveSheetEmpty: 'No move targets available',
        moveSheetDestinations: 'Destinations',
        moveSheetDisabledDescendant: 'Cannot move into itself or a child folder.',
        moveSheetDisabledMaxDepth: 'This would exceed the folder depth limit.',
        moveSheetDisabledCurrent: 'Already in this location.',
        moveSheetDisabledUnavailable: 'This destination is not available.',
        dragHandleA11yLabel: 'Drag handle',
        dragA11yPickedUp: ({ item }: { item: string }) => 'Picked up ' + item + '.',
        dragA11yDroppedReorder: ({ item, destination }: { item: string; destination: string }) => 'Moved ' + item + ' near ' + destination + '.',
        dragA11yDroppedNest: ({ item, destination }: { item: string; destination: string }) => 'Moved ' + item + ' into ' + destination + '.',
        dragA11yDroppedRoot: ({ item, destination }: { item: string; destination: string }) => 'Moved ' + item + ' to ' + destination + '.',
        dragA11yCancelled: ({ item }: { item: string }) => 'Move cancelled for ' + item + '.',
        dragA11yBlocked: ({ item, reason }: { item: string; reason: string }) => 'Could not move ' + item + ': ' + reason,
        dragA11yBlockedDescendantCycle: 'destination is inside the moved folder',
        dragA11yBlockedLeafCannotBeParent: 'sessions cannot contain other items',
        dragA11yBlockedMaxDepth: 'folder depth limit reached',
        dragA11yBlockedSamePosition: 'already in that position',
        dragA11yBlockedWorkspaceScope: 'destination is in another workspace',
        dragA11yBlockedNoTarget: 'no destination selected',
        dragA11yBlockedDirectSession: 'direct sessions cannot be moved to folders',
        dragA11yBlockedFeatureDisabled: 'session folders are not enabled',
        dragA11yBlockedUnsupportedItem: 'this item cannot be moved to folders',
        dragA11yBlockedDateOrderingMode: 'L’ordine delle sessioni è controllato dall’ordinamento per data attuale.',
        selectionSelectedCount: ({ count }: { count: number }) => count === 1 ? '1 session selected' : `${count} sessions selected`,
        selectionA11ySelectedCount: ({ count }: { count: number }) => count === 1 ? '1 session selected' : `${count} sessions selected`,
        selectionCheckboxA11yLabel: 'Seleziona sessione',
        selectionSelectAction: 'Seleziona',
        selectionSelectAllVisible: 'Seleziona tutto',
        selectionSelectAllVisibleA11yLabel: 'Seleziona tutte le sessioni visibili',
        selectionAddTags: 'Aggiungi tag',
        selectionRemoveTags: 'Rimuovi tag',
        selectionSetTags: 'Imposta tag',
        selectionKeepInAttention: 'Mantieni in Richiede attenzione',
        selectionRemoveFromAttention: 'Rimuovi da Richiede attenzione',
        selectionAddTagsPromptTitle: 'Aggiungi tag',
        selectionRemoveTagsPromptTitle: 'Rimuovi tag',
        selectionSetTagsPromptTitle: 'Imposta tag',
        selectionTagsPromptMessage: 'Separa i tag con virgole.',
        selectionTagsPlaceholder: 'tag-uno, tag-due',
        selectionCancelA11yLabel: 'Annulla selezione sessioni',
        selectionProgress: ({ action, completed, total }: { action: string; completed: number; total: number }) => `${action} · ${completed} di ${total}`,
        selectionCancelRunningA11yLabel: 'Annulla l\'azione sulle sessioni selezionate',
        selectionResult: ({ action, succeeded, failed, skipped, cancelled }: { action: string; succeeded: number; failed: number; skipped: number; cancelled: number }) => [action, ...[succeeded > 0 ? `${succeeded} completate` : null, failed > 0 ? `${failed} non riuscite` : null, skipped > 0 ? `${skipped} saltate` : null, cancelled > 0 ? `${cancelled} annullate` : null].filter(Boolean)].join(' · '),
        selectionStop: 'Interrompi',
        selectionSelectFailed: 'Seleziona non riuscite',
        selectionConfirm: ({ action, count }: { action: string; count: number }) => `${action} ${count} selected ${count === 1 ? 'session' : 'sessions'}?`,
        selectionConfirmA11yLabel: ({ action }: { action: string }) => `Confirm ${action}`,
        selectionMoveSheetSourceLabel: ({ count }: { count: number }) => `${count} selected ${count === 1 ? 'session' : 'sessions'}`,
        orderingMode: {
            title: 'Ordine delle sessioni',
            description: 'Scegli l’ordine manuale o un ordinamento stabile basato sulla data.',
            custom: 'Custom order',
            created: 'Sort by created date',
            updated: 'Sort by last activity',
        },
    attentionSectionTitle: 'Richiede attenzione',
    reminders: {
      due: 'Promemoria attivo',
      title: 'Ricordamelo', inOneHour: 'Tra 1 ora', inThreeHours: 'Tra 3 ore',
      tomorrowMorning: 'Domani mattina', nextWeek: 'La prossima settimana', custom: 'Scegli data e ora…',
      customTitle: 'Scegli data e ora', customMessage: 'Inserisci una data e un’ora locali',
      customPlaceholder: '2026-09-08 09:00', futureTimeRequired: 'Scegli un orario futuro.',
      dateLabel: 'Data', timeLabel: 'Ora', addToPresets: 'Aggiungi ai preset',
      datePlaceholder: 'AAAA-MM-GG', hourLabel: 'h', minuteLabel: 'min',
      setReminder: 'Imposta promemoria',
      remove: 'Rimuovi promemoria',
      presetPreviewUnavailable: 'Scegli un orario futuro valido per vedere l’anteprima.',
      managePresets: 'Gestisci preset', managePresetsMessage: 'Rinomina, riordina o rimuovi i promemoria salvati.',
      presetName: 'Nome del preset', movePresetUp: 'Sposta in alto', movePresetDown: 'Sposta in basso',
      noPresets: 'Nessun preset salvato', noPresetsMessage: 'Salvane uno quando scegli un promemoria personalizzato.',
    },
    appearance: {
      setColor: 'Imposta colore',
      customColor: 'Colore personalizzato…',
      customColorTitle: 'Colore personalizzato',
      customColorMessage: 'Scegli una tonalità o inserisci un valore esadecimale.',
      invalidColor: 'Usa un valore esadecimale come #3A7BD5.',
      resetColor: 'Reimposta colore',
      inheritedFromProject: 'Dal progetto',
      customColorLabel: ({ hex }: { hex: string }) => `Colore personalizzato ${hex}`,
      colors: { blue: 'Blu', green: 'Verde', orange: 'Arancione', yellow: 'Giallo', red: 'Rosso', indigo: 'Indaco', purple: 'Viola' },
    },
    workingSectionTitle: 'In lavorazione',
    hideInactiveSessions: 'Nascondi sessioni inattive',
    showInactiveSessions: 'Mostra sessioni inattive',
  },

  directSessions: {
    browseTitle: "Sfoglia le sessioni del provider",
    browseOpenExisting: "Sfoglia le sessioni del provider",
    browseActionSubtitle: "Scegli una macchina, un provider e una sessione per aprirla qui.",
    browseFiltersTitle: "Seleziona origine",
    browseMachines: "Macchine",
    browseProviders: "Provider",
    browseSources: "Sorgenti",
    browseSourceCodexUserHome: "La mia home di Codex",
    browseSourceCodexConnectedServices: ({ service }: { service: string }) => `${service} servizi collegati`,
    browseSourceClaudeDefault: "Configurazione predefinita di Claude",
    browseSourceOpenCodeDefault: "Server OpenCode predefinito",
    browseSourceAcpAgentSessions: "Sessioni dell'agente",
    browseSourcePiDefault: "Directory predefinita dell'agente Pi",
    browseCandidates: "Sessioni disponibili",
    browseNoMachines: "Non ci sono ancora macchine disponibili per le sessioni dirette.",
    browseNoCandidates: "Nessuna sessione del provider trovata per questa macchina e questo provider.",
    browseActivityRunning: "In esecuzione",
        browseActivityRunningNow: "In esecuzione",
    browseActivityRecent: "Recente",
    browseActivityIdle: "Inattiva",
    browseActivityUnknown: "Sconosciuta",
        browseSearchPlaceholder: "Cerca sessioni…",
        browseNoSearchResults: "Nessuna sessione corrisponde ancora a questa ricerca.",
    browseLoadMore: "Carica altre sessioni",
    browseFailedToLoad: "Impossibile caricare le sessioni del provider.",
    browseRequiresDaemonUpgrade: "Aggiorna Happier su questa macchina per sfogliare le sessioni del provider.",
    browseLinkFailed: "Impossibile collegare la sessione del provider selezionata.",
    deleteCandidateActionsAccessibilityLabel: ({ title }: { title: string }) => `Altre azioni per ${title}`,
    deleteCandidateConfirmTitle: "Eliminare la sessione del provider?",
    deleteCandidateConfirmMessage: ({ title, provider }: { title: string; provider: string }) => `Eliminare “${title}” da ${provider}? Questa azione non può essere annullata.`,
    deleteCandidateFailed: "Impossibile eliminare la sessione del provider.",
  },

    workspacePresentation: {
        checkoutKinds: {
            primary: 'Checkout principale',
            git_worktree: 'worktree Git',
        },
    },
    sourceControlWorkspace: {
        createTitle: 'Crea workspace collegato',
        createSubtitle: 'Aggiungi questo checkout a un\'area di lavoro collegata e aprine le impostazioni.',
        otherCheckoutsTitle: 'Altri checkout',
        unlinkedWorktreesTitle: 'Worktree non collegati',
        createSessionInWorktreeTitle: 'Crea sessione qui',
        adoptWorktreeTitle: 'Aggiungi worktree al workspace',
    },

	  sessionInfo: {
	    // Used by Session Info screen (app/(app)/session/[id]/info.tsx)
	    title: "Informazioni sulla sessione",
	    killSession: "Termina sessione",
    killSessionConfirm: "Sei sicuro di voler terminare questa sessione?",
    stopSession: "Ferma sessione",
    stopSessionConfirm: "Sei sicuro di voler fermare questa sessione?",
    stopSessionControlUnavailable: "Happier non è riuscito a raggiungere i controlli della sessione. Assicurati che il computer della sessione e il daemon siano online, quindi riprova.",
    archiveSession: "Archivia sessione",
    archiveSessionConfirm: "Sei sicuro di voler archiviare questa sessione?",
    workspaceTitle: "Area di lavoro",
    workspaceLabel: "Area di lavoro",
    linkWorkspaceTitle: "Collega questo workspace",
    linkWorkspaceSubtitle: "Crea un workspace collegato da questo percorso di sessione e aprine le impostazioni.",
    openWorkspaceTitle: "Apri workspace",
    openWorkspaceSubtitle: "Apri i dettagli e le impostazioni del workspace collegato.",
    createWorktreeTitle: "Crea worktree",
    createWorktreeSubtitle: "Avvia una nuova sessione che creerà un Git worktree in questo workspace collegato.",
    locationLabel: "Posizione",
    checkoutLabel: "Check-out",
    happySessionIdCopied: "ID sessione Happier copiato negli appunti",
    failedToCopySessionId: "Impossibile copiare l'ID sessione Happier",
    happySessionId: "ID sessione Happier",
    claudeCodeSessionId: "ID sessione Claude Code",
    claudeCodeSessionIdCopied: "ID sessione Claude Code copiato negli appunti",
    aiProfile: "Profilo IA",
    aiProvider: "Provider IA",
    failedToCopyClaudeCodeSessionId:
      "Impossibile copiare l'ID sessione Claude Code",
    codexSessionId: "ID sessione Codex",
    codexSessionIdCopied: "ID sessione Codex copiato negli appunti",
    failedToCopyCodexSessionId: "Impossibile copiare l'ID sessione Codex",
    opencodeSessionId: "ID sessione OpenCode",
    opencodeSessionIdCopied: "ID sessione OpenCode copiato negli appunti",
    auggieSessionId: "ID sessione Auggie",
    auggieSessionIdCopied: "ID sessione Auggie copiato negli appunti",
    geminiSessionId: "ID sessione Gemini",
    geminiSessionIdCopied: "ID sessione Gemini copiato negli appunti",
    qwenSessionId: "ID sessione Qwen Code",
    qwenSessionIdCopied: "ID sessione Qwen Code copiato negli appunti",
    kimiSessionId: "ID sessione Kimi",
    kimiSessionIdCopied: "ID sessione Kimi copiato negli appunti",
    kiloSessionId: "ID sessione Kilo",
    kiloSessionIdCopied: "ID sessione Kilo copiato negli appunti",
    kiroSessionId: "ID sessione Kiro",
    kiroSessionIdCopied: "ID sessione Kiro copiato negli appunti",
    devinSessionId: "ID sessione Devin",
    devinSessionIdCopied: "ID sessione Devin copiato negli appunti",
    agySessionId: "ID sessione Agy",
    agySessionIdCopied: "ID sessione Agy copiato negli appunti",
    fxSessionId: "ID sessione FX",
    fxSessionIdCopied: "ID sessione FX copiato negli appunti",
    droidSessionId: "ID sessione Factory Droid",
    codebuddySessionId: "ID sessione CodeBuddy",
    gooseSessionId: "ID sessione goose",
    droidSessionIdCopied: "ID sessione Factory Droid copiato negli appunti",
    codebuddySessionIdCopied: "ID sessione CodeBuddy copiato negli appunti",
    gooseSessionIdCopied: "ID sessione goose copiato negli appunti",
    customAcpSessionId: "ID sessione ACP personalizzata",
    grokSessionId: "ID sessione Grok",
    grokSessionIdCopied: "ID sessione Grok copiato negli appunti",
    customAcpSessionIdCopied: "ID sessione ACP personalizzata copiato negli appunti",
    piSessionId: "ID sessione Pi",
    piSessionIdCopied: "ID sessione Pi copiato negli appunti",
    copilotSessionId: "ID sessione Copilot",
    copilotSessionIdCopied: "ID sessione Copilot copiato negli appunti",
    cursorSessionId: "ID sessione Cursor",
    cursorSessionIdCopied: "ID sessione Cursor copiato negli appunti",
    metadataCopied: "Metadati copiati negli appunti",
    failedToCopyMetadata: "Impossibile copiare i metadati",
    failedToKillSession: "Impossibile terminare la sessione",
    failedToStopSession: "Impossibile fermare la sessione",
    failedToArchiveSession: "Impossibile archiviare la sessione",
    connectionStatus: "Stato connessione",
    created: "Creato",
    lastUpdated: "Ultimo aggiornamento",
    sequence: "Sequenza",
    quickActions: "Azioni rapide",
    markSessionRead: "Segna come letta",
    markSessionReadSubtitle: "Rimuovi l'attenzione non letta per questa sessione",
    markSessionUnread: "Segna come non letta",
    markSessionUnreadSubtitle: "Mantieni questa sessione nell'elenco dei non letti",
    keepInAttention: "Mantieni in Richiede attenzione",
    keepInAttentionSubtitle: "La tiene qui anche dopo che l’hai letta",
    removeFromAttention: "Rimuovi da Richiede attenzione",
    removeFromAttentionSubtitle: "Falla tornare più in basso nell’elenco una volta letta",
    executionRunsSubtitle: "Vedi le esecuzioni di questa sessione",
    automationsTitle: "Automazioni",
    automationsSubtitle: "Gestisci i messaggi programmati per questa sessione",
    viewSessionLogTitle: "Visualizza log della sessione",
    viewSessionLogSubtitle: "Apri la coda del log in tempo reale per questa sessione",
    pinSession: "Fissa sessione",
        unpinSession: "Rimuovi fissaggio",
        pinLimitExceeded: ({ count }: { count: number }) => `Puoi fissare fino a ${count.toLocaleString()} sessioni. Rimuovi il fissaggio da un’altra sessione e riprova.`,
    copyResumeCommand: "Copia comando di ripresa",
    resumeCommand: ({ sessionId }: { sessionId: string }) => `happier resume ${sessionId}`,
    viewMachine: "Visualizza macchina",
    viewMachineSubtitle: "Visualizza dettagli e sessioni della macchina",
    killSessionSubtitle: "Termina immediatamente la sessione",
    stopSessionSubtitle: "Ferma il processo della sessione",
    archiveSessionSubtitle: "Sposta questa sessione in Archiviate",
    archivedSessions: "Session archiviate",
    inactiveAndArchivedSessions: "Sessioni inattive e archiviate",
    unarchiveSession: "Rimuovi dall'archivio",
    unarchiveSessionConfirm: "Sei sicuro di voler rimuovere questa sessione dall'archivio?",
    unarchiveSessionSubtitle: "Sposta questa sessione di nuovo tra Inattive",
    failedToUnarchiveSession: "Impossibile rimuovere la sessione dall'archivio",
    metadata: "Metadati",
    host: "Host (server)",
    path: "Percorso",
    operatingSystem: "Sistema operativo",
    processId: "ID processo",
    happyHome: "Home di Happier",
    attachFromTerminal: "Collega dal terminale",
    tmuxTarget: "Destinazione tmux",
    tmuxFallback: "Fallback tmux",
    copyMetadata: "Copia metadati",
    copyDebugInformation: "Copia informazioni",
    sessionInformation: "Informazioni sulla sessione",
    happierSessionId: "ID sessione Happier",
    providerSessionId: ({ provider }: { provider: string }) => `ID sessione ${provider}`,
    debugInformationCopyLabel: "Informazioni",
    providerSessionLogs: ({ provider }: { provider: string }) => `Log sessione ${provider}`,
    agentState: "Stato agente",
    rawJsonDevMode: "JSON grezzo (modalità sviluppatore)",
    sessionStatus: "Stato sessione",
    fullSessionObject: "Oggetto sessione completo",
    controlledByUser: "Controllato dall'utente",
    pendingRequests: "Richieste in sospeso",
    activity: "Attività",
    thinking: "Pensando",
    thinkingGroupCount: ({ count }: { count: number }) => `Pensiero ×${count}`,
    thinkingSince: "Pensando da",
    thinkingLevel: "Livello di pensiero",
    peerReportFrom: ({ name }: { name: string }) => `Report di ${name}`,
    peerMessageFrom: ({ name }: { name: string }) => `Messaggio di ${name}`,
    peerUnnamedSender: "un altro agente",
    cliVersion: "Versione CLI",
    cliVersionOutdated: "Aggiornamento CLI richiesto",
    cliVersionOutdatedMessage: ({
      currentVersion,
      requiredVersion,
    }: {
      currentVersion: string;
      requiredVersion: string;
    }) =>
      `Versione ${currentVersion} installata. Aggiorna a ${requiredVersion} o successiva`,
    updateCliInstructions: "Esegui happier self update",
    deleteSession: "Elimina sessione",
    deleteSessionSubtitle: "Rimuovi definitivamente questa sessione",
    deleteSessionConfirm: "Eliminare definitivamente la sessione?",
    deleteSessionWarning:
      "Questa azione non può essere annullata. Tutti i messaggi e i dati associati a questa sessione verranno eliminati definitivamente.",
    stopAndDeleteSession: "Interrompi ed elimina",
    stopAndDeleteSessionWarning: "Questa azione interromperà la sessione ed eliminerà definitivamente tutti i suoi messaggi e dati. Questa azione non può essere annullata.",
    failedToDeleteSession: "Impossibile eliminare la sessione",
    sessionDeleted: "Sessione eliminata con successo",
    manageSharing: "Gestisci condivisione",
    manageSharingSubtitle:
      "Condividi questa sessione con amici o crea un link pubblico",
    renameSession: "Rinomina sessione",
    renameSessionSubtitle: "Cambia il nome visualizzato di questa sessione",
    renameSessionPlaceholder: "Inserisci nome sessione...",
    forkSession: "Deriva sessione",
    forkSessionSubtitle: "Crea una nuova sessione dal contesto più recente",
    newSessionSameSetup: "Nuova sessione con la stessa configurazione",
    newSessionSameSetupSubtitle: "Riutilizza macchina, cartella, motore, modello e opzioni di questa sessione.",
    failedToRenameSession: "Impossibile rinominare la sessione",
    failedToMarkSessionRead: "Impossibile segnare la sessione come letta",
    failedToMarkSessionUnread: "Impossibile segnare la sessione come non letta",
    sessionRenamed: "Sessione rinominata con successo",
  },

  components: {
    emptyMainScreen: {
      // Used by SessionGettingStartedGuidance component
      readyToCode: "Pronto a programmare?",
      installCli: "Installa la CLI Happier",
      runIt: "Avviala",
      scanQrCode: "Scansiona il codice QR",
      openCamera: "Apri fotocamera",
      runCommand: "$ happier",
    },
    emptyMessages: {
      noMessagesYet: "Ancora nessun messaggio",
      created: ({ time }: { time: string }) => `Creato ${time}`,
    },
    emptySessionsTablet: {
      noActiveSessions: "Nessuna sessione attiva",
      startNewSessionDescription:
        "Avvia una nuova sessione su una delle tue macchine collegate.",
      startNewSessionButton: "Avvia nuova sessione",
      openTerminalToStart:
        "Apri un nuovo terminale sul computer per avviare una sessione.",
    },
  },

  zen: {
    title: "Zen",
    add: {
      placeholder: "Cosa bisogna fare?",
    },
    home: {
      noTasksYet: "Ancora nessuna attività. Tocca + per aggiungerne una.",
    },
    view: {
      workOnTask: "Lavora sul compito",
      clarify: "Chiarisci",
      delete: "Elimina",
      linkedSessions: "Sessioni collegate",
      tapTaskTextToEdit: "Tocca il testo del compito per modificarlo",
    },
  },

  agentInput: {
      keepKeyboard: { label: "Tieni aperta la tastiera dopo l’invio" },
      historyPosition: ({ index, total }: { index: number; total: number }) => `${index} di ${total}`,
      sendOptions: {
          title: "Opzioni di invio",
          sendAndStartAnother: "Invia e iniziane un’altra",
          sendAndOpen: "Invia e apri la sessione",
          queue: "Accoda",
          hint: "Tieni premuto per scegliere come inviare",
      },
      chipPicker: {
          selectedOptionAccessibilityLabel: ({ option }: { option: string }) => `${option}. Selezionato.`,
      },
    suggestionGroups: {
      files: 'File',
      plugins: 'Plugin',
      sessions: 'Sessioni',
      skills: 'Competenze',
      commands: 'Comandi',
    },
    nonSteerableSend: {
      title: 'L\'agente è occupato',
      modeChangeMessage: 'La modifica della modalità permessi non può essere applicata al turno in corso.',
      providerConfigMessage: 'La modifica di questa impostazione del provider non può essere applicata al turno in corso.',
      specialCommandMessage: 'Questo comando non può essere eseguito durante il turno attivo.',
      interruptAndSend: 'Interrompi e invia ora',
      applySettingAndSteer: "Applica l'impostazione e indirizza ora",
      applyNamedSettingAndSteer: ({ setting, value }: { setting: string; value: string }) => `Applica ${setting} → ${value} e indirizza ora`,
      steerWithoutApplying: 'Indirizza ora senza applicare (si applicherà al prossimo messaggio)',
      queueForAfterTurn: 'Metti in coda per dopo il turno',
    },
    dropToAttach: "Rilascia per allegare file",
    providerUsage: {
      title: "Utilizzo provider",
      titleForProvider: ({ provider }: { provider: string }) => `Utilizzo ${provider}`,
      activeAccount: ({ account }: { account: string }) => `Account: ${account}`,
      accessibilityLabel: ({ value }: { value: string }) =>
        `Utilizzo provider: ${value}`,
      remaining: ({ percent }: { percent: string }) => `${percent} rimanente`,
      remainingWithReset: ({ percent, reset }: { percent: string; reset: string }) =>
        `${percent} rimanente · si reimposta tra ${reset}`,
      usedCount: ({ used, limit }: { used: string; limit: string }) =>
        `${used}/${limit} usato`,
      duration: {
        now: "ora",
        outdated: "non aggiornato",
        daysHours: ({ days, hours }: { days: number; hours: number }) =>
          `${days}g ${hours}h`,
        hoursMinutes: ({ hours, minutes }: { hours: number; minutes: number }) =>
          `${hours}h ${minutes}m`,
        hours: ({ hours }: { hours: number }) => `${hours}h`,
        minutes: ({ minutes }: { minutes: number }) => `${minutes}m`,
      },
    },
    usageOverflow: {
      accessibilityLabel: "Mostra dettagli di utilizzo nascosti",
    },
    envVars: {
      title: "Var env",
      titleWithCount: ({ count }: { count: number }) => `Var env (${count})`,
    },
    resumeChip: {
      withId: ({ title, id }: { title: string; id: string }) =>
        `${title}: ${id}`,
      withIdTruncated: ({
        title,
        prefix,
        suffix,
      }: {
        title: string;
        prefix: string;
        suffix: string;
      }) => `${title}: ${prefix}…${suffix}`,
    },
    permissionMode: {
      title: "MODALITÀ PERMESSI",
      approvalPresets: {
        manualApproval: {
          label: "Chiedi approvazione",
          description: "L’agente chiede prima di usare gli strumenti che richiedono approvazione. Le sue regole restano valide.",
        },
        smartApproval: {
          label: "Approvazione intelligente",
          description: "L’agente valuta quali usi degli strumenti richiedono approvazione. Le sue regole restano valide.",
        },
      },
      effectiveLabel: ({ label }: { label: string }) => `Effettivo: ${label}`,
      nativeModeOverrides: ({ mode }: { mode: string }) => `La modalità agente ${mode} ha priorità su questa impostazione dei permessi. Cancella la selezione di Modalità per usare i permessi.`,
      planModeGuidance: "Usa il controllo separato «Modalità» per passare a Plan quando il provider lo offre.",
      agentDefaultPermissions: ({ agent }: { agent: string }) => `La modalità predefinita usa le impostazioni di approvazione di ${agent}.`,
      default: "Predefinito",
      readOnly: "Sola lettura",
      acceptEdits: "Accetta modifiche",
      safeYolo: "Auto",
      yolo: "YOLO",
      plan: "Modalità piano",
      bypassPermissions: "Modalità YOLO",
      badgeAccept: "Accetta",
      badgePlan: "Piano",
      badgeReadOnly: "Sola lettura",
      badgeSafeYolo: "Auto",
      badgeYolo: "YOLO",
      badgeAcceptAllEdits: "Accetta tutte le modifiche",
      badgeBypassAllPermissions: "Bypassa tutti i permessi",
      badgePlanMode: "Modalità piano",
    },
    agent: {
      claude: "Claude",
      codex: "Codex",
      opencode: "OpenCode",
      gemini: "Gemini",
      auggie: "Auggie",
      qwen: "Qwen Code",
      kimi: "Kimi",
      kilo: "Kilo",
      kiro: "Kiro",
      devin: "Devin",
      agy: 'Antigravity',
      fx: "FX",
      droid: "Factory Droid",
      codebuddy: "CodeBuddy",
      goose: "goose",
      customAcp: "ACP personalizzato",
      pi: "Pi",
      copilot: "Copilot",
      cursor: "Cursor",
      grok: "Grok",
    },
    auggieIndexingChip: {
      on: "Indicizzazione attiva",
      off: "Indicizzazione disattiva",
    },
      model: {
        title: "MODELLO",
        useCliSettings: "Usa le impostazioni CLI",
        configureInCli: "Configura i modelli nelle impostazioni CLI",
        running: ({ model }: { model: string }) => `In esecuzione: ${model}`,
        lastUsed: ({ model }: { model: string }) => `Ultimo utilizzo: ${model}`,
        lastReported: ({ model }: { model: string }) => `Ultimo segnalato: ${model}`,
        applyTimingNextMessage: "Si applica dal prossimo messaggio",
        applyTimingNewSession: "Si applica quando avvii una nuova sessione",
        selectedForResume: "Il modello selezionato verrà usato alla ripresa di questa sessione.",
        extendedContextToggleLabel: 'Contesto da 1M',
        extendedContextToggleDescription: 'Usa la finestra di contesto estesa da 1M di token per questo modello.',
        extendedContextLabel: ({ model }: { model: string }) => `${model} (1M)`,
        customDescription: "Usa un id modello che non è in elenco.",
        customPromptBody: "Inserisci un id modello",
        customPlaceholder: "es. claude-3.5-sonnet",
      },
    codexPermissionMode: {
      title: "MODALITÀ PERMESSI",
      default: "Impostazioni CLI",
      plan: "Modalità piano",
      readOnly: "Modalità sola lettura",
      safeYolo: "Auto",
      yolo: "YOLO",
      badgePlan: "Piano",
      badgeReadOnly: "Modalità sola lettura",
      badgeSafeYolo: "Auto",
      badgeYolo: "YOLO",
    },
    codexModel: {
      title: "MODELLO CODEX",
      gpt5CodexLow: "gpt-5-codex basso",
      gpt5CodexMedium: "gpt-5-codex medio",
      gpt5CodexHigh: "gpt-5-codex alto",
      gpt5Minimal: "GPT-5 Minimo",
      gpt5Low: "GPT-5 Basso",
      gpt5Medium: "GPT-5 Medio",
      gpt5High: "GPT-5 Alto",
    },
    geminiPermissionMode: {
      title: "MODALITÀ PERMESSI GEMINI",
      default: "Predefinito",
      readOnly: "Modalità sola lettura",
      safeYolo: "YOLO sicuro",
      yolo: "YOLO",
      badgeReadOnly: "Modalità sola lettura",
      badgeSafeYolo: "YOLO sicuro",
      badgeYolo: "YOLO",
    },
    geminiModel: {
      title: "MODELLO GEMINI",
      gemini25Pro: {
        label: "Gemini 2.5 Pro",
        description: "Il più potente",
      },
      gemini25Flash: {
        label: "Gemini 2.5 Flash",
        description: "Veloce ed efficiente",
      },
      gemini25FlashLite: {
        label: "Gemini 2.5 Flash Lite",
        description: "Il più veloce",
      },
    },
    context: {
      remaining: ({ percent }: { percent: number }) => `${percent}% restante`,
      badgeLabel: "Contesto",
      windowTitle: "Finestra di contesto",
      usedDetail: ({
        percent,
        used,
        total,
      }: {
        percent: string;
        used: string;
        total: string;
      }) => `${percent} • ${used}/${total} di contesto usato`,
      description: "Compatta automaticamente il contesto quando necessario.",
    },
    suggestion: {
      fileLabel: "FILE",
      folderLabel: "CARTELLA",
    },
    mode: {
      sectionTitle: "Modalità",
      badge: ({ name }: { name: string }) => `Modalità: ${name}`,
      badgePending: ({ name }: { name: string }) => `Modalità: ${name} (in sospeso)`,
      refreshModesA11y: "Aggiorna modalità",
      pendingSwitching: ({ from, to }: { from: string; to: string }) =>
        `In sospeso: passaggio da ${from} a ${to}`,
      currentMode: ({ name }: { name: string }) => `Attuale: ${name}`,
      loadingModes: "Caricamento modalità…",
      refreshingModes: "Aggiornamento modalità…",
      useDefaultModeHint: "Usa la modalità predefinita per questo agente.",
      startIn: ({ name }: { name: string }) => `Avvia in: ${name}`,
      build: "Costruisci",
      buildDescription: "Comportamento predefinito",
      plan: "Pianifica",
      planDescription: "Pensa prima",
    },
    acp: {
      modeSectionTitle: "Modalità",
      refreshModesA11y: "Aggiorna modalità",
      pendingSwitching: ({ from, to }: { from: string; to: string }) =>
        `In sospeso: passaggio da ${from} a ${to}`,
      currentMode: ({ name }: { name: string }) => `Attuale: ${name}`,
      loadingModes: "Caricamento modalità…",
      refreshingModes: "Aggiornamento modalità…",
      useDefaultModeHint: "Usa la modalità predefinita per questo agente.",
      startIn: ({ name }: { name: string }) => `Avvia in: ${name}`,
      optionsSectionTitle: "Opzioni",
      currentValue: ({ value }: { value: string }) => `Attuale: ${value}`,
      optionOverriddenBy: ({ name }: { name: string }) => `Sovrascritto da ${name}`,
      pendingValue: ({
        current,
        requested,
      }: {
        current: string;
        requested: string;
      }) => `In sospeso: ${current} → ${requested}`,
    },
    actionMenu: {
      title: "AZIONI",
      files: "File",
      stop: "Ferma",
    },
    noMachinesAvailable: "Nessuna macchina",
  },

  machineLauncher: {
    showLess: "Mostra meno",
    showAll: ({ count }: { count: number }) =>
      `Mostra tutto (${count} percorsi)`,
    enterCustomPath: "Inserisci percorso personalizzato",
    offlineUnableToSpawn: "Impossibile avviare una nuova sessione, offline",
  },

  sidebar: {
    sessionsTitle: "Happier",
  },

  toolView: {
    open: "Apri dettagli",
    expand: "Espandi/Comprimi",
    input: "Ingresso",
    output: "Uscita",
    payloadTruncated: "Payload grande troncato per prestazioni.",
    showFullPayload: "Mostra payload completo",
    showLessPayload: "Mostra meno",
  },

    tools: {
      common: {
        more: ({ count }: { count: number }) => `+${count} altri`,
        elapsedSeconds: ({ seconds }: { seconds: string }) => `${seconds}s`,
        unknownToolTitle: "Strumento",
        autoApproved: "approvato automaticamente",
        autoReviewAsked: "la revisione automatica ti ha chiesto",
        autoReviewAskedNoRule: "chiesto: nessuna regola di revisione automatica corrisponde",
      },
      taskOutputView: {
        waitingForTask: "In attesa che l’attività in background termini.",
      },
      taskStopView: {
        stoppedCommandLabel: "Comando interrotto",
      },
      bashView: {
      cwd: ({ cwd }: { cwd: string }) => `📁 ${cwd}`,
        backgroundNotice: "Inviato in background: questo passaggio non attende il completamento.",
        commandDiffTitle: "Comando grezzo",
        commandDiffHint:
          "L’anteprima del comando nasconde un breve prefisso di pulizia dell’ambiente per mantenerlo leggibile. Il comando grezzo completo è mostrato qui sotto.",
      },
      webFetch: {
        httpStatus: ({ status }: { status: number }) => `HTTP ${status}`,
      },
      codeSearch: {
        aggregateMatchUnavailable: '1 corrispondenza; i dettagli non sono stati forniti.',
        aggregateMatchesUnavailable: ({ count }: { count: number }) => `${count} corrispondenze; i dettagli non sono stati forniti.`,
        aggregateFilesUnavailable: ({ count }: { count: number }) => `${count} file; i dettagli non sono stati forniti.`,
        detailsUnavailable: "Ricerca completata; i dettagli non sono stati forniti.",
        truncated: "I risultati potrebbero essere troncati.",
      },
    fullView: {
      description: "Descrizione",
      inputParams: "Parametri di input",
      output: "Uscita",
      error: "Errore",
      completed: "Strumento completato con successo",
      noOutput: "Nessun output prodotto",
      running: "Strumento in esecuzione...",
      debug: "Diagnostica",
      show: "Mostra",
      hide: "Nascondi",
      rawJsonDevMode: "JSON grezzo (Modalità sviluppatore)",
    },
    agentTeamView: {
      team: "Squadra",
      member: "Membro",
      type: "Tipo",
      content: "Contenuto",
      status: "Stato",
      description: "Descrizione",
    },
    subAgentRunView: {
      planTitle: "Piano",
      delegateTitle: "Delega",
      reviewDigestTitle: "Riepilogo revisione",
    },
  workflowActivityView: {
      untitled: "Flusso di lavoro",
      loading: "Caricamento…",
      unavailable: "Dettagli non disponibili",
      noDetail: "Nessun altro dettaglio",
      statusActive: "In esecuzione",
      statusComplete: "Completato",
      statusFailed: "Non riuscito",
      statusStopped: "Interrotto",
      statusInterrupted: "Interrotto",
      statusBlocked: "Bloccato",
      statusCancelled: "Annullato",
      statusUnknown: "Sconosciuto",
      phaseUntitled: "Fase",
      phaseActivity: "Attività",
      phaseComplete: ({ complete, total }: { complete: number; total: number }) => `${complete}/${total} completati`,
      phaseActive: ({ count }: { count: number }) => `${count} attivi`,
      phaseFailed: ({ count }: { count: number }) => `${count} falliti`,
      phaseBlocked: ({ count }: { count: number }) => `${count} bloccati`,
      phasePending: ({ count }: { count: number }) => `${count} in attesa`,
      phaseSummary: ({ index, total, complete, agents }: { index: number; total: number; complete: number; agents: number }) => `Fase ${index} di ${total} · ${complete}/${agents} agenti`,
      agentFraction: ({ complete, total }: { complete: number; total: number }) => `${complete}/${total} agenti`,
      agentsCount: ({ count }: { count: number }) => `${count} agenti`,
      tokens: ({ tokens }: { tokens: string }) => `${tokens} token`,
      toolCalls: ({ count }: { count: number }) => `${count} strumenti`,
      showMore: ({ count }: { count: number }) => `Mostra ${count}`,
      detailShowMore: 'Mostra altro',
      detailShowLess: 'Mostra meno',
  },
    changeTitleView: {
      titleLabel: "Titolo",
    },
    enterPlanMode: {
      title: "Modalità piano attivata",
      body:
        "Ora l’agente fornirà un piano strutturato prima di agire. Puoi uscire dalla modalità piano o richiedere modifiche quando sei pronto.",
    },
    structuredResult: {
      exit: "Codice di uscita",
      stdout: "Output standard",
      stderr: "Errore standard",
      diff: "Differenze",
      result: "Risultato",
      items: "Elementi",
      more: ({ count }: { count: number }) => `+${count} in più`,
    },
    taskLikeSummary: {
        submitted: 'Inviato',
      createTaskWithSubject: ({ subject }: { subject: string }) => `Crea subagente: ${subject}`,
      createTask: "Crea subagente",
      listTasks: "Elenca subagenti",
      updateTaskWithIdStatus: ({ id, status }: { id: string; status: string }) => `Aggiorna subagente ${id} → ${status}`,
      updateTaskWithId: ({ id }: { id: string }) => `Aggiorna subagente ${id}`,
      updateTask: "Aggiorna subagente",
    },
    taskView: {
      moreTools: ({ count }: { count: number }) => `+${count} altri strumenti`,
    },
    workspaceIndexingPermission: {
      defaultTitle: "Indicizzazione workspace",
      description:
        "L’indicizzazione aiuta l’agente a cercare nel tuo codice più velocemente e a fornire risposte più accurate. Potrebbe analizzare i file del tuo workspace.",
      optionFallback: "Opzione",
      chooseOptionHint: "Scegli un’opzione qui sotto per continuare.",
    },
    acpHistoryImport: {
      title: "Importare la cronologia della sessione?",
      defaultNote:
        "Questa cronologia della sessione è diversa da quella già presente in Happier. L’importazione potrebbe creare duplicati.",
      counts: {
        local: ({ count }: { count: number }) => `Locale: ${count}`,
        remote: ({ count }: { count: number }) => `Remoto: ${count}`,
      },
      preview: {
        localTail: "Locale (coda)",
        remoteTail: "Remoto (coda)",
        unknownRole: "sconosciuto",
      },
      actions: {
        import: "Importa",
        skip: "Salta",
      },
    },
    askUserQuestion: {
        submit: "Invia risposta",
        dismiss: 'Ignora la domanda',
        dismissed: 'Domanda ignorata',
        submissionFailures: {
            unconfirmed: "Happier non ha potuto confermare la tua risposta. Riprova oppure apri il terminale Claude per verificarla.",
            update: "Aggiorna Happier CLI e riprova.",
            reconnect: "Riconnetti questa sessione e riprova.",
            retry: "La risposta non è stata accettata. Controllala e riprova.",
        },
      claudeDialogNotice: {
        header: "Finestra di dialogo di Claude",
        question: "Claude mostra una finestra di dialogo. Apri il terminale per esaminarla e scegliere come continuare.",
        openTerminal: "Apri terminale",
        description: "Esamina e rispondi alla finestra di dialogo nel terminale di Claude.",
        closedInTerminal: "Chiuso nel terminale di Claude",
      },
      multipleQuestions: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "domanda", plural: "domande" })}`,
      other: "Altro",
      otherDescription: "Scrivi la tua risposta",
      otherPlaceholder: "Scrivi la tua risposta...",
    },
    exitPlanMode: {
    selectionLimit: ({ count }: { count: number }) => `Seleziona fino a ${count} risposte. Deselezionane una per sceglierne un'altra.`,
      approve: "Approva piano",
      reject: "Rifiuta",
      requestChanges: "Richiedi modifiche",
      planMissing:
        "Il testo del piano non è stato fornito. Consulta il piano nel messaggio precedente oppure chiedi all’agente di includerlo nella richiesta di approvazione.",
      requestChangesPlaceholder:
        "Spiega a Claude cosa vuoi cambiare in questo piano…",
      requestChangesSend: "Invia feedback",
      requestChangesEmpty: "Scrivi cosa vuoi cambiare.",
      requestChangesFailed:
        "Impossibile inviare la richiesta di modifiche. Riprova.",
      responded: "Risposta inviata",
      approvalMessage: "Approvo questo piano. Procedi con l’implementazione.",
      rejectionMessage:
        "Non approvo questo piano. Rivedilo o chiedimi quali modifiche desidero.",
    },
    multiEdit: {
      editNumber: ({ index, total }: { index: number; total: number }) =>
        `Modifica ${index} di ${total}`,
      replaceAll: "Sostituisci tutto",
      summaryEdits: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "modifica", plural: "modifiche" })}`,
    },
    subAgentTitle: ({ label }: { label: string }) => `${label} Agente`,
    names: {
      task: "Attività",
      subAgent: "Sub-agente",
      terminal: "Terminale",
      searchFiles: "Cerca file",
      search: "Cerca",
      searchContent: "Cerca contenuto",
      listFiles: "Elenca file",
      planProposal: "Proposta di piano",
      readFile: "Leggi file",
      editFile: "Modifica file",
      writeFile: "Scrivi file",
      fetchUrl: "Recupera URL",
      readNotebook: "Leggi notebook",
      editNotebook: "Modifica notebook",
      todoList: "Elenco attività",
      webSearch: "Ricerca web",
      reasoning: "Ragionamento",
      applyChanges: "Aggiorna file",
      viewDiff: "Differenze",
      turnDiff: "Differenze turno",
      question: "Domanda",
      changeTitle: "Cambia titolo",
      switchMode: "Cambia modalità",
      taskOutput: "Output dell’attività",
      taskStop: "Interrompi attività",
    },
    desc: {
      terminalCmd: ({ cmd }: { cmd: string }) => `Terminale(cmd: ${cmd})`,
      searchPattern: ({ pattern }: { pattern: string }) =>
        `Cerca(pattern: ${pattern})`,
      searchPath: ({ basename }: { basename: string }) =>
        `Cerca(path: ${basename})`,
      fetchUrlHost: ({ host }: { host: string }) =>
        `Recupera URL(url: ${host})`,
      editNotebookMode: ({ path, mode }: { path: string; mode: string }) =>
        `Modifica notebook(file: ${path}, mode: ${mode})`,
      todoListCount: ({ count }: { count: number }) =>
        `Elenco attività(count: ${count})`,
      webSearchQuery: ({ query }: { query: string }) =>
        `Ricerca web(query: ${query})`,
      grepPattern: ({ pattern }: { pattern: string }) =>
        `grep(pattern: ${pattern})`,
      multiEditEdits: ({ path, count }: { path: string; count: number }) =>
        `${path} (${count} modifiche)`,
      readingFile: ({ file }: { file: string }) => `Leggendo ${file}`,
      writingFile: ({ file }: { file: string }) => `Scrivendo ${file}`,
      modifyingFile: ({ file }: { file: string }) => `Modificando ${file}`,
      modifyingFiles: ({ count }: { count: number }) =>
        `Modificando ${count} file`,
      modifyingMultipleFiles: ({
        file,
        count,
      }: {
        file: string;
        count: number;
      }) => `${file} e altri ${count}`,
      showingDiff: "Mostrando modifiche",
      turnDiffRecap: "Riepilogo delle modifiche di questo turno",
    },
  },

  files: {
            revealInFiles: "Mostra in File",
            openChanges: "Apri modifiche",
    searchPlaceholder: "Cerca file...",
    clearSearchA11y: "Cancella ricerca",
    createFileA11y: "Crea file",
    createFolderA11y: "Crea cartella",
    createFilePromptTitle: "Crea file",
    createFilePromptBody: "Inserisci un percorso relativo alla radice del progetto.",
    createFileInvalidPath:
      "Percorso file non valido. Usa un percorso relativo al workspace come src/new-file.ts.",
    createFileFailed: "Impossibile creare il file.",
    createFolderPromptTitle: "Crea cartella",
	    createFolderPromptBody:
	      "Inserisci un percorso di cartella relativo alla radice del progetto.",
	    createFolderInvalidPath:
	      "Percorso cartella non valido. Usa un percorso relativo al workspace come src/new-folder.",
	    createFolderFailed: "Impossibile creare la cartella.",
	    repositoryTree: {
	      actions: {
	        copyPath: "Copia percorso",
	        download: "Scarica",
	        downloadAsZip: "Scarica come ZIP",
	        openWith: 'Apri con',
	        share: 'Condividi',
	      },
	      dropToUpload: "Trascina i file per caricare",
	      rename: {
	        title: "Rinomina",
	        body: "Inserisci un nuovo percorso relativo alla radice del progetto.",
	        invalidPath:
	          "Percorso non valido. Usa un percorso relativo al workspace come src/new-file.ts.",
	        failed: "Impossibile rinominare.",
	        conflicts: {
	          title: "La destinazione esiste già",
	          body: ({ path }: { path: string }) => `"${path}" esiste già. Cosa vuoi fare?`,
	        },
	      },
	      deleteFolder: {
	        title: "Eliminare la cartella?",
	        body: ({ path }: { path: string }) =>
	          `Eliminare la cartella ${path} e tutto il suo contenuto?`,
	        confirm: "Elimina cartella",
	      },
	      deleteFile: {
	        title: "Eliminare il file?",
	        body: ({ path }: { path: string }) => `Eliminare il file ${path}?`,
	      },
	      delete: {
	        failed: "Impossibile eliminare.",
	      },
	      download: {
	        notReady: "Il download non è ancora disponibile.",
	      },
	    },
	    changeRow: {
	      viewDiffA11y: ({ file }: { file: string }) => `Visualizza diff per ${file}`,
	      status: {
	        untracked: "File non tracciato",
        added: "Nuovo file",
        deleted: "File eliminato",
        renamed: "File rinominato",
        copied: "File copiato",
        conflicted: "File in conflitto",
        modified: "File modificato",
      },
    },
    projectLinkPicker: {
      title: "Collega file di progetto",
      searchFailed: "Ricerca non riuscita. Riprova.",
    },
    detachedHead: "HEAD scollegato",
    branchSwitchDialog: {
      title: "Cambia ramo",
      body: "Hai modifiche non committate. Come vuoi gestirle?",
      leaveTitle: ({ branch }: { branch: string }) => `Lascia le mie modifiche su ${branch}`,
      leaveSubtitle: "Crea uno stash sul ramo corrente e cambia.",
      bringTitle: ({ branch }: { branch: string }) => `Porta le mie modifiche su ${branch}`,
      bringSubtitle: "Prova a cambiare e mantenere le modifiche sul nuovo ramo.",
    },
    branchMenu: {
      openA11y: "Apri menu dei rami",
      failedToLoad: "Impossibile caricare i rami.",
      unavailable: "Elenco dei rami non disponibile",
      empty: "Nessun ramo trovato",
      searchPlaceholder: "Cerca rami...",
        category: {
        actions: "Azioni",
        branches: "Rami",
        worktrees: "Worktree",
        remote: "Remoti",
        local: "Locali",
        options: "Opzioni",
      },
      publish: {
        title: "Pubblica ramo",
        subtitle: "Invia il ramo corrente a un ramo remoto upstream",
        short: "Pubblica",
        failed: "Impossibile pubblicare il ramo.",
      },
      create: {
        title: "Crea ramo",
        subtitle: ({ name }: { name: string }) => `Crea \"${name}\"`,
        failed: "Impossibile creare il ramo.",
      },
      switch: {
        failed: "Impossibile cambiare ramo.",
      },
      branch: {
        upstream: ({ upstream }: { upstream: string }) => `Remoto upstream: ${upstream}`,
      },
      remotes: {
        show: "Mostra rami remoti",
        hide: "Nascondi rami remoti",
        subtitle: "Includi i rami remoti nell'elenco",
      },
      worktrees: {
        createFromCurrentBranchTitle: "Nuovo worktree dal ramo corrente",
        createFromCurrentBranchSubtitle: ({ branch }: { branch: string }) =>
          `Crea un nuovo worktree da ${branch} e avvia lì una sessione.`,
        createFromCurrentBranchDetachedSubtitle:
          "Passa a un ramo prima di creare un worktree dal ramo corrente.",
        createFromAnotherBranchTitle: "Nuovo worktree da un altro ramo",
        createFromAnotherBranchSubtitle:
          "Apri il flusso nuova sessione per scegliere un altro ramo o riutilizzare un worktree esistente.",
        removeTitle: "Rimuovi worktree",
        removeSubtitle: ({ target }: { target: string }) =>
          `Rimuovi ${target} da questo repository.`,
        removeConfirmTitle: "Rimuovere il worktree?",
        removeConfirmBody: ({ path }: { path: string }) =>
          `Rimuovere il worktree in ${path}? Questa operazione non può essere annullata.`,
        removeConfirmButton: "Rimuovi worktree",
        pruneTitle: "Pulisci worktree obsoleti",
        pruneSubtitle: "Pulisci i metadati dei worktree obsoleti per questo repository.",
        createFailed: "Impossibile creare il worktree.",
        removeFailed: "Impossibile rimuovere il worktree.",
        pruneFailed: "Impossibile pulire i worktree obsoleti.",
      },
      pullRequests: {
        checkoutLocalTitle: "Checkout della pull request",
        checkoutLocalSubtitle: "Incolla l'URL di una PR o merge request, un numero o un comando di checkout.",
        openWorktreeTitle: "Apri pull request in un worktree",
        openWorktreeSubtitle: "Prepara la pull request in un worktree separato e avvia una sessione lì.",
        promptTitle: "Riferimento pull request",
        promptBody: "Incolla l'URL di una pull request o merge request, un numero o un comando di checkout.",
        promptPlaceholder: "https://github.com/owner/repo/pull/123",
        invalidReferenceBody: "Inserisci un riferimento valido a una pull request o merge request.",
        checkoutFailed: "Checkout della pull request non riuscito.",
        worktreeFailed: "Preparazione del worktree della pull request non riuscita.",
      },
      indexLock: {
        title: "Rimuovere il lock Git obsoleto?",
        body: "Git ha segnalato un lock dell'indice. Se non è in esecuzione un altro comando Git, Happier può rimuovere il lock obsoleto e riprovare.",
        confirm: "Rimuovi lock e riprova",
        recoveryFailed: "Impossibile rimuovere il lock dell'indice Git.",
      },
      stashOverwrite: {
        title: "Sovrascrivere lo stash del ramo?",
        body: ({ branch }: { branch: string }) =>
          `Esiste già uno stash per ${branch}. Sovrascriverlo?`,
        confirm: "Sovrascrivi stash",
      },
    },
    stash: {
      summaryA11y: "Apri dettagli stash",
      summaryTitle: "Stash gestiti",
      detailsTitle: "Stash gestiti",
      empty: "Nessuno stash gestito.",
      failedToLoad: "Impossibile caricare gli stash.",
      failedToLoadDiff: "Impossibile caricare la diff dello stash.",
      diffTruncated: "Diff troncata (limite di output).",
      writeDisabled: "Le operazioni di scrittura del controllo versione sono disabilitate.",
      noSelection: "Seleziona uno stash per continuare.",
      selectA11y: ({ stash }: { stash: string }) => `Seleziona stash ${stash}`,
      restore: "Ripristina",
      discard: "Scarta",
      restoreFailed: "Impossibile ripristinare lo stash.",
      discardFailed: "Impossibile scartare lo stash.",
      restoreConfirm: {
        title: "Ripristinare le modifiche nello stash?",
        body: "Applicherà le modifiche salvate al tuo working tree. I conflitti potrebbero richiedere una risoluzione manuale.",
        confirm: "Ripristina",
      },
      discardConfirm: {
        title: "Scartare le modifiche nello stash?",
        body: "Questo eliminerà definitivamente questo stash.",
        confirm: "Scarta",
      },
    },
    summary: ({ staged, unstaged }: { staged: number; unstaged: number }) =>
      `${staged} in stage • ${unstaged} non in stage`,
    branchSummary: {
      ahead: "Avanti",
      behind: "Indietro",
      included: "Incluso",
      staged: "In stage",
      pending: "In sospeso",
      unstaged: "Non in stage",
      upstreamLabel: ({ upstream }: { upstream: string }) => `Remoto upstream ${upstream}`,
      noUpstream: "Nessun upstream",
    },
    stageActions: {
      selectPendingDiffMode:
        "Seleziona la modalità diff In sospeso per scegliere le righe per il commit.",
      unableToBuildPatchFromSelection:
        "Impossibile creare la patch dalle righe selezionate.",
      diffChangedRefreshAndReselect:
        "Il diff è cambiato; aggiorna e seleziona di nuovo le righe.",
    },
    discardChangesFor: ({ path }: { path: string }) => `Scarta le modifiche per ${path}`,
    commitSelection: {
      addToCommit: "Aggiungi al commit",
      removeFromCommit: "Rimuovi dal commit",
    },
    sourceControlStatus: {
      changedFilesLabel: ({ count }: { count: number }) => `${count} file`,
    },
    repositoryChangedFiles: ({ count }: { count: number }) =>
      `File modificati nel repository (${count})`,
    sessionAttributedChanges: ({ count }: { count: number }) =>
      `Modifiche attribuite alla sessione (${count})`,
    latestTurnChanges: ({ count }: { count: number }) =>
      `Modifiche dell'ultimo turno (${count})`,
    selectedForCommitChanges: ({ count }: { count: number }) =>
      `Selezionati per il commit (${count})`,
    latestTurnDescription:
      'Modifiche supportate dal provider per il turno completato più recente.',
    otherRepositoryChanges: ({ count }: { count: number }) =>
      `Altre modifiche del repository (${count})`,
    attributionReliabilityHigh:
      "Attribuzione best-effort. La vista del repository resta la fonte di verità.",
    attributionReliabilityLimited:
      "Affidabilità limitata: più sessioni sono attive per questo repository. Mostro solo attribuzione diretta.",
    attributionLegendFull:
      "direct = dalle operazioni di questa sessione, inferred = attribuzione basata su snapshot",
    attributionLegendDirectOnly: "direct = dalle operazioni di questa sessione",
    inferredSuppressed: ({ count }: { count: number }) =>
      `${count} file inferit${count === 1 ? "o" : "i"} mantenut${count === 1 ? "o" : "i"} nelle modifiche solo repository.`,
    noSessionAttributedChanges:
      "Nessuna modifica attribuita alla sessione rilevata.",
    noLatestTurnChanges:
      "Nessuna modifica dell'ultimo turno rilevata.",
    notRepo: "Non è un repository di controllo versione",
    notUnderSourceControl: "Questa directory non è sotto controllo versione",
    repositoryInit: {
      initialize: "Inizializza repository",
      initializing: "Inizializzazione…",
      confirmTitle: "Inizializzare il repository?",
      confirmBody: "Crea un repository Git in questa cartella. I file esistenti non verranno aggiunti allo stage né committati.",
      errors: {
        failed: "Impossibile inizializzare il repository.",
      },
    },
    searching: "Ricerca file...",
      noFilesFound: "Nessun file trovato",
      noFilesInProject: "Nessun file nel progetto",
      repositoryFolderLoadFailed: "Impossibile caricare la cartella",
      repositoryCollapseAll: "Comprimi tutto",
    commitCreated: "Commit creato",
    commitRefreshFailed: ({ sha }: { sha: string }) => `Il commit ${sha} è stato creato, ma l’aggiornamento del repository non è riuscito. Riprova ad aggiornare lo stato del controllo versione.`,
    refreshingRepository: "Aggiornamento del repository…",
    retryRefresh: "Riprova aggiornamento",
    sourceControlOperationsLog: {
      title: "Operazioni recenti di controllo versione",
      allSessions: "Tutte le sessioni",
      thisSession: "Questa sessione",
      emptyThisSession: "Nessuna operazione recente per questa sessione.",
    },
    operationsHistory: {
      recentCommits: "Commit recenti",
      noCommitsAvailable: "Nessun commit disponibile.",
      loadMore: "Carica altri commit",
    },
      reviewFilterPlaceholder: "Filtra file...",
      reviewNoMatches: "Nessuna corrispondenza",
      reviewLargeDiffOneAtATime: "Diff grande rilevato; i diff verranno caricati mentre scorri.",
      reviewDiffRequestFailed: "Impossibile caricare il diff",
      reviewPreviousHunk: "Blocco precedente",
      reviewNextHunk: "Blocco successivo",
      reviewUnableToLoadDiff: "Impossibile caricare il diff",
      tryDifferentTerm: "Prova un termine di ricerca diverso",
      previousSearchResults: "Risultati della ricerca precedente",
      searchResults: ({ count }: { count: number }) =>
        `Risultati ricerca (${count})`,
    projectRoot: "Radice progetto",
    stagedChanges: ({ count }: { count: number }) =>
      `Modifiche in stage (${count})`,
      unstagedChanges: ({ count }: { count: number }) =>
        `Modifiche non in stage (${count})`,
      // File viewer strings
      fileReadFailed: "Impossibile leggere il file",
      androidFileActionsUnavailable: "Le azioni sui file Android non sono disponibili in questa versione dell’app. Aggiorna Happier e riprova.",
      fileSharingUnavailable: "La condivisione dei file non è disponibile su questo dispositivo.",
      fileCleanupFailed: "Impossibile rimuovere il file temporaneo",
      fileTooLargeToPreview: "Il file è troppo grande per l'anteprima",
      fileWriteFailed: "Impossibile scrivere il file",
    fileEditor: {
      experimentalHint:
        "La modifica è sperimentale. Salva per scrivere le modifiche nel worktree della sessione.",
      frontmatterReadOnly: "Frontmatter (sola lettura)",
    },
      fileEditingUnsupported:
        "La modifica dei file non è supportata dal daemon connesso. Aggiorna Happier sulla macchina per abilitare le operazioni di scrittura.",
      fileChangedExternally:
        "Questo file è cambiato su disco mentre lo modificavi. La bozza è rimasta invariata; controlla il file più recente prima di salvare.",
      selectionFailed: "Impossibile aggiornare la selezione",
      openReviewCommentsFailed: "Impossibile aprire i commenti di revisione",
          reviewPreviousFile: "File precedente",
                  reviewNextFile: "File successivo",
                  reviewComments: {
          title: ({ count }: { count: number }) =>
            `Commenti di revisione (${count})`,
            placeholder: "Aggiungi un commento di revisione…",
          jump: "Vai",
          addCommentA11y: "Aggiungi commento",
          closeCommentA11y: "Chiudi commento",
          draftsChipLabel: ({ count }: { count: number }) => `Revisione (${count})`,
          modalSubtitle: "Rivedi quali commenti verranno inviati con il prossimo messaggio.",
          modalSummary: ({ included, count }: { included: number; count: number }) =>
            `${included} di ${count} selezionati per il prossimo prompt`,
          goToComposer: 'Vai al messaggio',
          detachOrDiscardTitle: "Rimuovere i commenti di revisione?",
          detachOrDiscardBody:
            "Scollega li mantiene salvati ma li esclude dal prossimo prompt. Scarta li elimina.",
          detachFromPrompt: "Scollega dal prompt",
            errors: {
              empty: "Il commento non può essere vuoto",
              couldNotMapSelection: "Impossibile associare la selezione a una riga del diff",
            },
          },
        commitDetails: {
          missingContext: "Contesto del commit mancante",
          failedToLoadDiff: "Impossibile caricare il diff del commit",
          diffUnavailableTitle: "Diff del commit non disponibile",
          diffUnavailableHint:
            "Prova ad aprire di nuovo il commit dalla schermata File.",
          commitLabel: "Commit (Git)",
          running: ({ operation }: { operation: string }) =>
            `In esecuzione: ${operation}`,
          revert: {
            title: "Reverti commit",
            button: "Reverti commit",
            confirm: "Reverti",
            success: "Commit annullato con successo",
            failed: "Impossibile annullare il commit",
          },
        },
        commitRevertUnavailable: "Il revert non è disponibile per questo commit.",
	        commitMessageEditor: {
	          placeholder: "Messaggio di commit",
	          generate: "Genera",
	          generating: "Generazione…",
	          applySuggestion: "Applica suggerimento",
	          suggestionReady: "È pronto un suggerimento. Applicarlo?",
	          commit: "Esegui commit",
	          generateFailed: "Impossibile generare il messaggio di commit",
	          generatorDisabled: "Il generatore di messaggi di commit è disabilitato",
	        },
      commitAdjacentPush: {
        accessibilityLabel: ({ target }: { target: string }) => `Push verso ${target}`,
        confirm: {
          title: "Inviare i commit locali?",
          body: ({ target }: { target: string }) =>
            `Invia i tuoi commit locali a ${target}.`,
          push: "Sì",
          notNow: "Non ora",
          pushAndDontAskAgain: "Push e non chiedere più",
        },
      },
      loadingFile: ({ fileName }: { fileName: string }) =>
        `Caricamento ${fileName}...`,
        binaryFile: "File binario",
        videoPreview: 'Anteprima video',
        imagePreviewTooLarge: "L'anteprima dell'immagine è troppo grande per essere visualizzata",
        sessionMedia: {
          generatedImageA11y: ({ name }: { name: string }) => `Apri immagine generata ${name}`,
          attachmentImageA11y: ({ name }: { name: string }) => `Apri immagine allegata ${name}`,
          toolArtifactImageA11y: ({ name }: { name: string }) => `Apri immagine artefatto dello strumento ${name}`,
          imageUnavailable: 'Immagine non disponibile',
        },
        cannotDisplayBinary: "Impossibile mostrare il contenuto del file binario",
        diff: "Differenze",
      file: "Documento",
      markdown: "Markdown",
    diffModes: {
      pending: "In sospeso",
      included: "Incluso",
      combined: "Combinato",
    },
    fileActions: {
      selectEntireFileForCommit: 'Seleziona tutto il file per il commit',
      selectLines: 'Seleziona righe',
      selectForCommit: "Seleziona per il commit",
      selectFilesToCommit: "Seleziona file per il commit",
      stageFile: "Metti in stage il file",
      removeFromSelection: "Rimuovi dalla selezione",
      removeFromCommitSelection: "Rimuovi dalla selezione del commit",
      unstageFile: "Rimuovi dallo stage",
      selectionHint:
        "Seleziona Incluso o In sospeso per abilitare la selezione delle righe.",
      selectedLines: {
        selectLinesForCommit: "Seleziona righe per il commit",
        stageSelectedLines: "Metti in stage le righe selezionate",
        unstageSelectedLines: "Rimuovi dallo stage le righe selezionate",
      },
      clearSelection: "Cancella selezione",
    },
    toolbar: {
      changedFiles: "File modificati",
      projectFiles: "Progetto",
      allFiles: "Tutti i file",
      projectFilesUnavailable: "Il filtro del progetto non è disponibile qui. Sono mostrati tutti i file.",
      hiddenFiles: "Mostra file nascosti",
      details: "Dettagli",
      upload: "Carica",
      uploadFiles: "Carica file",
      uploadFolder: "Carica cartella",
      allRepositoryFiles: "Tutti i file del repository",
      repositoryView: "Vista repository",
      selectedForCommitView: "Selezionati per il commit",
      turnView: "Vista turno",
      sessionView: "Vista sessione",
      view: "Vista",
      review: "Revisione",
      list: "Elenco",
      scm: "Git",
    },
    transfers: {
      preparingUpload: ({ count }: { count: number }) =>
        `Preparazione caricamento (${count} file)…`,
      uploading: ({
        completed,
        total,
        uploaded,
        totalBytes,
      }: {
        completed: number;
        total: number;
        uploaded: string;
        totalBytes: string;
      }) => `Caricamento ${completed}/${total} · ${uploaded} / ${totalBytes}`,
      downloading: ({
        name,
        downloaded,
        totalBytes,
      }: {
        name: string;
        downloaded: string;
        totalBytes: string;
      }) => `Download ${name} · ${downloaded} / ${totalBytes}`,
    },
    upload: {
      conflicts: {
        title: "Conflitti di caricamento",
        body: ({
          conflictCount,
          totalCount,
        }: {
          conflictCount: number;
          totalCount: number;
        }) =>
          `${conflictCount} di ${totalCount} file esistono già. Cosa vuoi fare?`,
        keepBoth: {
          title: "Mantieni entrambi",
          subtitle:
            "Aggiungi “ (1)”, “ (2)”, … ai nomi in conflitto.",
        },
        replace: {
          title: "Sostituisci",
          subtitle: "Sovrascrivi i file esistenti.",
        },
        skip: {
          title: "Salta",
          subtitle: "Carica solo i file che non esistono già.",
        },
      },
    },
    fileEmpty: "File vuoto",
    noChanges: "Nessuna modifica da mostrare",
    sourceControlOperations: {
      title: "Controllo di versione",
      actorThisSession: "questa sessione",
      actorSession: ({ sessionIdPrefix }: { sessionIdPrefix: string }) =>
        `sessione ${sessionIdPrefix}`,
      running: ({ operation, actor }: { operation: string; actor: string }) =>
        `In esecuzione: ${operation} · ${actor}`,
      lockedBy: ({ actor }: { actor: string }) =>
        `Le operazioni di controllo versione sono bloccate da ${actor}.`,
      globalLock:
        "Le operazioni sono temporaneamente bloccate perché un'altra sessione sta eseguendo un comando di controllo versione.",
      selection: ({ count }: { count: number }) =>
        count === 1
          ? "1 file selezionato per il prossimo commit."
          : `${count} file selezionati per il prossimo commit.`,
      clear: "Cancella",
      conflictsDetected:
        "Conflitti rilevati. Commit, pull e push sono bloccati finché i conflitti non vengono risolti.",
      actions: {
        fetch: "Recupera",
        pull: "Scarica",
        push: "Invia",
      },
      blockedHints: {
        lock: "Blocco",
        commitBlocked: "Commit bloccato",
        pullBlocked: "Pull bloccato",
        pushBlocked: "Push bloccato",
      },
      update: {
        remotes: {
          title: "Remoti",
          empty: "Nessun remoto configurato per questo repository.",
          addTitle: "Aggiungi remoto",
          editTitle: ({ name }: { name: string }) => `Modifica ${name}`,
          add: "Aggiungi remoto",
          remove: "Rimuovi",
          nameLabel: "Nome remoto",
          fetchUrlLabel: "URL di fetch",
          pushUrlLabel: "URL di push",
          namePlaceholder: "origin",
          fetchUrlPlaceholder: "URL di fetch",
          pushUrlPlaceholder: "URL di push (opzionale)",
          noFetchUrl: "Nessun URL di fetch",
          removeConfirmTitle: "Rimuovere il remoto?",
          removeConfirmBody: ({ name }: { name: string }) =>
            `Rimuovere ${name} da questo repository?`,
          errors: {
            nameRequired: "Inserisci un nome remoto.",
            fetchUrlRequired: "Inserisci un URL di fetch.",
            addFailed: "Impossibile aggiungere il remoto.",
            saveFailed: "Impossibile aggiornare il remoto.",
            removeFailed: "Impossibile rimuovere il remoto.",
          },
        },
        publishRepository: {
          title: "Pubblica su GitHub",
          body: "Crea un repository GitHub e aggiungilo come origin.",
          ownerLabel: "Proprietario",
          repositoryNameLabel: "Nome repository",
          repositoryNamePlaceholder: "nome-repository",
          visibilityLabel: "Visibilità",
          private: "Privato",
          public: "Pubblico",
          internal: "Interno",
          remoteKindLabel: "URL remoto",
          httpsRemote: "Remoto HTTPS",
          sshRemote: "Remoto SSH",
          originConflictLabel: "Origin esistente",
          keepOrigin: "Non sostituire",
          setOriginUrl: "Imposta URL di origin",
          pushCurrentBranch: "Esegui push del branch attuale",
          publish: "Pubblica repository",
          publishing: "Pubblicazione…",
          noTargets: "Connetti GitHub o accedi con gh CLI per pubblicare questo repository.",
          errors: {
            targetRequired: "Scegli un account o un'organizzazione GitHub.",
            nameRequired: "Inserisci un nome repository.",
            loadTargetsFailed: "Impossibile caricare le destinazioni di pubblicazione GitHub.",
            publishFailed: "Impossibile pubblicare il repository.",
          },
        },
        branchIntegration: {
          title: "Merge e rebase",
          sourceLabel: "Branch sorgente",
          sourcePlaceholder: "Branch o riferimento remoto",
          merge: "Unisci",
          rebase: "Ribasa",
          continue: "Continua",
          abort: "Interrompi",
          operationInProgress: ({ operation, source }: { operation: string; source: string }) =>
            `${operation} in corso da ${source}`,
          errors: {
            sourceRequired: "Inserisci un branch o riferimento sorgente.",
            mergeFailed: "Impossibile eseguire il merge del branch.",
            rebaseFailed: "Impossibile eseguire il rebase del branch.",
            continueFailed: "Impossibile continuare l’operazione.",
            abortFailed: "Impossibile interrompere l’operazione.",
          },
        },
        pullRequests: {
          title: "Richiesta pull",
          readyTitle: "Pronto per aprire una pull request",
          view: "Apri PR",
          openOrReuse: "Apri o riusa PR",
          pushAndOpen: "Pubblica e apri PR",
          createFeatureBranch: "Crea branch di funzionalità",
          createFeatureBranchAndOpen: "Crea branch e apri PR",
          featureBranchPromptTitle: "Nome branch di funzionalità",
          featureBranchPromptBody: "Happier passerà a questo branch prima di continuare.",
          defaultBranchRequiresFeature: "Crea un branch di funzionalità prima di aprire una pull request dal branch predefinito.",
          defaultBranchDenied: "Non è possibile aprire pull request direttamente dal branch predefinito.",
          states: {
            ready: "Pronto",
            open: "Aperta",
            closed: "Chiusa",
            merged: "Unita",
          },
          status: {
            creating: "Apertura pull request…",
            creatingFeatureBranch: "Creazione branch di funzionalità…",
            creatingFeatureBranchPullRequest: "Creazione branch di funzionalità e apertura pull request…",
            pushingAndCreating: "Pubblicazione branch e apertura pull request…",
          },
          unavailable: {
            notRepositoryTitle: "Nessun repository rilevato",
            notRepositoryBody: "Le azioni pull request appaiono quando questa sessione è collegata a un repository di controllo versione.",
            unknownProviderTitle: "Nessun provider di hosting rilevato",
            unknownProviderBody: "Aggiungi un remoto GitHub, GitLab o Bitbucket per abilitare le azioni pull request.",
            noBranchTitle: "Nessun branch selezionato",
            noBranchBody: "Passa a un branch prima di aprire una pull request.",
            detachedHeadTitle: "HEAD scollegato",
            detachedHeadBody: "Passa a un branch prima di aprire una pull request.",
          },
          errors: {
            featureBranchRequired: "Crea un branch di funzionalità prima di aprire una pull request.",
            openFailed: "Impossibile aprire la pull request.",
            branchNameRequired: "Inserisci un nome di branch di funzionalità.",
            createBranchFailed: "Impossibile creare il branch di funzionalità.",
            stackedFailed: "Impossibile completare il flusso pull request.",
          },
        },
      },
    },
  },

  executionRuns: {
    newRun: {
      headerTitle: "Avvia esecuzione",
      sections: {
        intent: "Intento",
        permissions: "Permessi",
        backends: "Backend",
        instructions: "Istruzioni",
      },
      intents: {
        review: "Revisione",
        plan: "Piano",
        delegate: "Delega",
      },
      permissionModes: {
        readOnly: "Sola lettura",
        default: "Predefinito",
      },
      instructionsPlaceholder: "Cosa deve fare il sub‑agente?",
      actions: {
        start: "Avvia",
      },
      guidancePreview: "Anteprima guida",
      a11y: {
        startRun: "Avvia esecuzione",
        cancel: "Annulla",
        selectIntent: ({ intent }: { intent: string }) =>
          `Seleziona intento ${intent}`,
        selectPermissionMode: ({ mode }: { mode: string }) =>
          `Seleziona permessi ${mode}`,
        toggleBackend: ({ backendId }: { backendId: string }) =>
          `Attiva/disattiva backend ${backendId}`,
      },
    },
            details: {
      titles: {
        executionRun: "Esecuzione",
        executionRunWithIntent: ({ intent }: { intent: string }) => `${intent} · esecuzione`,
      },
      labels: {
        status: "Stato",
        statusValue: ({ value }: { value: string }) => `Stato: ${value}`,
        runId: ({ value }: { value: string }) => `ID esecuzione: ${value}`,
        backend: ({ value }: { value: string }) => `Backend: ${value}`,
        permissions: ({ value }: { value: string }) => `Permessi: ${value}`,
        mode: ({ value }: { value: string }) => `Modalità: ${value}`,
        intent: "Intento",
        backendId: "ID backend",
        permissionMode: "Modalità permessi",
        retentionPolicy: "Criterio di conservazione",
        runClass: "Classe esecuzione",
        ioMode: "Modalità I/O",
      },
      launchOrigin: {
        crossSession: ({ sessionId }: { sessionId: string }) => `Avviato dalla sessione ${sessionId}`,
        externalCli: "Avviato esternamente dalla CLI",
        externalMcp: "Avviato esternamente tramite MCP",
        externalAction: "Avviato esternamente tramite un'azione Happier",
        externalUnknown: "Avviato esternamente (origine sconosciuta)",
        legacyUnknown: "Origine di avvio sconosciuta",
      },
      timestamps: {
        started: "Avviato",
        finished: "Terminato",
      },
    },
  },

        settingsActions: {
        aboutSubtitle: "Scegli dove viene mostrata ogni azione nell’app, nella voce e nelle integrazioni. I riquadri non disponibili restano visibili così puoi capire cosa è bloccato da funzionalità, privacy o supporto runtime.",
        aboutFooter: "Queste impostazioni si applicano globalmente ai valori predefiniti del tuo account. I riquadri non disponibili spiegano perché una destinazione è attualmente bloccata.",
        searchPlaceholder: "Cerca azioni",
        detailSearchPlaceholder: "Cerca superfici",
        noResults: "Nessuna azione corrisponde alla ricerca attuale.",
        noTargetsMatch: "Nessuna superficie corrisponde alla ricerca attuale.",
        noDescription: "Nessuna descrizione ancora disponibile.",
        requireApproval: "Richiedi approvazione",
        invalidActionTitle: "Azione non trovata",
        invalidActionSubtitle: "Questa azione non è più disponibile in questa build.",
        configureActionAccessibilityLabel: "Configura azione",
        approvalHelpTitle: "Modalità di approvazione",
        approvalHelpBody: "“Chiedi prima” richiede l’approvazione prima di eseguire questa azione da quella superficie. I controlli dell’app possono mostrare una finestra di conferma. Per le sessioni AI, la richiesta resta nella superficie di approvazioni esistente e non attende in un modale. “Consentito” permette l’esecuzione senza una richiesta di approvazione.",
        toolExposure: {
            title: "Esposizione strumento",
            footer: "Controlla se le azioni idonee compaiono come strumenti diretti o restano disponibili solo tramite individuazione delle azioni.",
            subtitle: "Controlla la registrazione dello strumento diretto per questa superficie.",
            disabledSubtitle: "Attiva questa superficie prima di modificare l’esposizione dello strumento.",
            options: {
                default: {
                    subtitle: "Usa l’impostazione predefinita del prodotto per questa superficie.",
                },
                defaultDiscoverableOnly: {
                    title: "Usa predefinito (solo individuabile)",
                },
                defaultDirect: {
                    title: "Usa predefinito (strumento diretto)",
                },
                discoverableOnly: {
                    title: "Solo individuabile",
                    subtitle: "Disponibile tramite individuazione delle azioni senza aggiungere uno strumento diretto.",
                },
                direct: {
                    title: "Strumento diretto",
                    subtitle: "Registra questa azione come strumento richiamabile direttamente.",
                },
            },
        },
        spawnPolicy: {
            title: "Criteri di creazione sessioni IA",
            footer: "Questi controlli si applicano solo quando un assistente dentro una sessione Happier crea un’altra sessione. Le impostazioni ereditate dalla sessione padre restano consentite; gli elementi negati rifiutano sostituzioni esplicite con un errore chiaro.",
            toggles: {
                allowCustomDirectory: { title: "Directory personalizzata", subtitle: "Consenti all’assistente di scegliere una directory di lavoro diversa." },
                allowCrossMachine: { title: "Destinazioni tra macchine", subtitle: "Consenti la creazione su un’altra macchina disponibile." },
                allowBackendTargetOverride: { title: "Destinazione backend", subtitle: "Consenti di scegliere un agente o una destinazione backend diversi." },
                allowModelOverride: { title: "Modello", subtitle: "Consenti di scegliere un modello invece di ereditare quello padre." },
                allowPermissionModeOverride: { title: "Modalità permessi", subtitle: "Consenti sostituzioni uguali o inferiori. Le escalation vengono comunque rifiutate." },
                allowAgentModeOverride: { title: "Modalità agente", subtitle: "Consenti di scegliere una modalità agente o sessione." },
                allowConfigOptionOverrides: { title: "Opzioni di configurazione", subtitle: "Consenti opzioni provider come sforzo di ragionamento e workflow." },
                allowProfileOverride: { title: "Profilo", subtitle: "Consenti di selezionare un profilo per id senza esporre segreti." },
                allowEnvironmentVariables: { title: "Variabili d’ambiente", subtitle: "Consenti variabili d’ambiente esplicite nelle nuove sessioni." },
                allowConnectedServicesOverride: { title: "Servizi connessi", subtitle: "Consenti di selezionare associazioni di servizi connessi per riferimento." },
                allowMcpSelectionOverride: { title: "Selezione MCP", subtitle: "Consenti di sostituire la selezione MCP ereditata." },
                allowTranscriptStorageOverride: { title: "Archiviazione trascrizione", subtitle: "Consenti di scegliere una modalità di archiviazione compatibile." },
            },
            permissionCeiling: {
                title: "Limite permessi",
                subtitle: "Limite aggiuntivo opzionale sotto i permessi del chiamante.",
                options: {
                    inherit: { title: "Nessun limite aggiuntivo", subtitle: "Usa i permessi del chiamante come unico limite." },
                    default: { title: "Predefinito", subtitle: "Richiede il normale comportamento di approvazione o inferiore." },
                    acceptEdits: { title: "Accetta modifiche", subtitle: "Consente modifiche automatiche ma non bypass completo." },
                    bypassPermissions: { title: "Bypass permessi", subtitle: "Consente fino al bypass completo solo se anche il chiamante lo possiede." },
                    plan: { title: "Piano", subtitle: "Limita le sessioni create a pianificazione o sola lettura." },
                    "read-only": { title: "Sola lettura", subtitle: "Limita le sessioni create al comportamento di sola lettura." },
                    "safe-yolo": { title: "Yolo sicuro", subtitle: "Consente scritture automatiche sicure nello spazio di lavoro." },
                    yolo: { title: "Modalità yolo", subtitle: "Consente fino a yolo solo se anche il chiamante lo possiede." },
                },
            },
        },
        status: {
            allowed: ({ count }: { count: number }) => `${count} consentite`,
            askFirst: ({ count }: { count: number }) => `${count} chiedi prima`,
            off: ({ count }: { count: number }) => `${count} disattivate`,
            unavailable: ({ count }: { count: number }) => `${count} non disponibili`,
        },
        modes: {
            off: "Disattivato",
            askFirst: "Chiedi prima",
            allowed: "Consentito",
        },
        sections: {
            app: "Nell’app",
            voice: "Voce",
            integrations: "Integrazioni",
        },
        badges: {
            unavailable: "Non disponibile",
        },
        reasons: {
            voiceFeature: "Abilita le impostazioni dell’assistente vocale per usare questa destinazione.",
            voiceInventoryPrivacy: "Attiva Condividi inventario dispositivo nelle impostazioni privacy dell’assistente vocale per usare questa destinazione.",
            mcpFeature: "Abilita i server MCP per esporre questa azione tramite MCP.",
            executionRunsFeature: "Abilita le execution run per usare questa azione o destinazione.",
            memorySearchFeature: "Abilita la ricerca memoria locale per usare questa azione.",
            sessionHandoffFeature: "Abilita il supporto handoff sessione per usare questa azione.",
            notAvailableInThisApp: "Questa destinazione non è ancora disponibile in questo client.",
        },
        targets: {
            session_header: {
                title: "Intestazione sessione",
                subtitle: "Visibile nella barra strumenti dell’intestazione sessione.",
            },
            session_action_menu: {
                title: "Menu sessione",
                subtitle: "Visibile nel menu azioni della sessione.",
            },
            session_info: {
                title: "Dettagli sessione",
                subtitle: "Visibile nella schermata informazioni sessione.",
            },
            command_palette: {
                title: "Palette comandi",
                subtitle: "Visibile nella palette comandi globale.",
            },
            slash_command: {
                title: "Comando slash",
                subtitle: "Disponibile dai selettori azione in stile slash command.",
            },
            agent_input_chips: {
                title: "Chip del composer",
                subtitle: "Mostrato come chip rapidi vicino all’input dell’agente.",
            },
            voice_panel: {
                title: "Pannello vocale",
                subtitle: "Mostrato nel pannello dell’assistente vocale.",
            },
            run_list: {
                title: "Elenco esecuzioni",
                subtitle: "Visibile negli elenchi delle execution run.",
            },
            run_card: {
                title: "Schede esecuzione",
                subtitle: "Visibile sulle schede delle execution run.",
            },
            voice_tool: {
                title: "Strumento vocale",
                subtitle: "Disponibile all’agente vocale come strumento invocabile.",
            },
            voice_action_block: {
                title: "Blocco azione vocale",
                subtitle: "Mostrato dentro ai blocchi e alle affordance delle azioni vocali.",
            },
            session_agent: {
                title: "Sessione IA",
                subtitle: "Controlla gli strumenti disponibili per l'assistente in esecuzione dentro una sessione Happier.",
            },
            mcp: {
                title: "MCP",
                subtitle: "Controlla i client MCP esterni che usano il catalogo azioni MCP di Happier.",
            },
            cli: {
                title: "CLI di controllo sessione",
                subtitle: "Disponibile tramite la superficie CLI di controllo sessione.",
            },
            contextual_ui: {
                title: "UI contestuale",
                subtitle: "Mostrata nelle superfici UI contestuali che non hanno un posizionamento dedicato.",
            },
        },
    },

settingsSession: {
    localHistory: {
        title: "Cronologia locale",
        openHint: "Gestisci per quanto tempo gli agenti conservano le trascrizioni su una macchina.",
        never: "Mai",
        neverHint: "Claude Code non consente di disattivare la pulizia. Questa opzione imposta un periodo di 100 anni e può usare più spazio su disco.",
        period: ({ days }: { days: number }) => `${days.toLocaleString()} giorni`,
        accountPolicy: "La conservazione a livello di account è attiva. Apri le impostazioni di Claude e scegli Mantieni le impostazioni esistenti.",
        unavailable: "Aggiorna il daemon per gestire la cronologia locale.",
    },
    terminalHostTitle: 'Host terminale per le nuove sessioni',
    terminalHostNone: 'Nessun host terminale',
    newSessionAfterSend: { title: "Dopo l’invio", footer: "Scegli cosa succede quando invii dall’editor di nuova sessione. Tieni premuto Invia per scegliere l’altra opzione per un solo messaggio.", openTitle: "Apri la sessione", openSubtitle: "Vai alla sessione appena si avvia.", startAnotherTitle: "Resta e iniziane un’altra", startAnotherSubtitle: "Continua l’avvio in background e apri una nuova bozza." },
    newSessionDraftEntry: {
        title: 'Bozze di nuova sessione',
        footer: 'Scegli se Nuova sessione continua la bozza di questo dispositivo o ne apre una nuova.',
        resumeTitle: 'Riprendi la bozza precedente',
        resumeSubtitle: 'Continua la bozza avviata da Nuova sessione su questo dispositivo.',
        freshTitle: 'Inizia sempre da zero',
        freshSubtitle: 'Apri una nuova bozza ogni volta che scegli Nuova sessione.',
    },
	      sessionList: {
	          title: 'Elenco sessioni',
	          footer: 'Personalizza cosa appare in ogni riga della sessione.',
	          tagsTitle: 'Tag della sessione',
	          tagsEnabledSubtitle: "Controlli tag visibili nell'elenco sessioni",
	          tagsDisabledSubtitle: 'Controlli tag nascosti',
           agentActivityCountTitle: 'Conteggio agenti nelle righe',
           agentActivityCountEnabledSubtitle: 'Mostra quanti agenti lavorano su ogni sessione',
           agentActivityCountDisabledSubtitle: 'Mantieni le righe senza conteggi di agenti',
	          workingStatusAnimatedTextTitle: 'Testo di lavoro animato',
	          workingStatusAnimatedTextEnabledSubtitle: 'Alterna verbi di lavoro mentre una sessione è in esecuzione',
	          workingStatusAnimatedTextDisabledSubtitle: 'Mostra un’etichetta fissa al lavoro... mentre una sessione è in esecuzione',
	          backgroundWorkAttentionModeTitle: "Risposte non lette durante il lavoro in background",
	          backgroundWorkAttentionModeSubtitle: "Scegli dove mostrare le risposte non lette mentre il lavoro in background continua. Le richieste rivolte a te richiedono comunque attenzione.",
	          backgroundWorkAttentionKeepWorkingTitle: "Mantieni lo stato di lavorazione",
	          backgroundWorkAttentionKeepWorkingSubtitle: "Mantieni lo stato di lavorazione e mostra un punto centrale blu per le risposte non lette",
	          backgroundWorkAttentionKeepWorkingUnreadTitle: "Mostra lo stato non letto in In lavorazione",
	          backgroundWorkAttentionKeepWorkingUnreadSubtitle: "Mantieni le sessioni in “In lavorazione” e mostra lo stato non letto finché non leggi la risposta",
	          backgroundWorkAttentionShowUnreadTitle: "Sposta le sessioni non lette in Richiede attenzione",
	          backgroundWorkAttentionShowUnreadSubtitle: "Sposta le sessioni con risposte non lette in Richiede attenzione mentre il lavoro in background continua",
	          attentionPromotionModeTitle: 'Sessioni che richiedono attenzione',
	          attentionPromotionModeSubtitle: 'Scegli dove appaiono le sessioni in attesa di te o pronte per la revisione',
	          attentionPromotionModeOffTitle: 'Lascia nella posizione normale',
	          attentionPromotionModeOffSubtitle: 'Mantieni l\'elenco esattamente com\'è raggruppato e ordinato',
	          attentionPromotionModeGlobalTitle: 'Raggruppa in alto',
	          attentionPromotionModeGlobalSubtitle: 'Mostra una sezione di attenzione sopra il resto',
	          attentionPromotionModeWithinGroupsTitle: 'Sposta in cima al gruppo attuale',
	          attentionPromotionModeWithinGroupsSubtitle: 'Mantieni le sessioni nella loro cartella o area di lavoro',
	          reminderAutoClearOnOpenTitle: "Cancella i promemoria all’apertura",
	          reminderAutoClearOnOpenSubtitle: "Disattiva per rimuovere manualmente i promemoria scaduti. Quelli futuri restano programmati.",
	          attentionStandingDefaultTitle: 'Mantieni le sessioni in Richiede attenzione',
	          attentionStandingDefaultEnabledSubtitle: 'Ogni sessione resta finché non la rimuovi',
	          attentionStandingDefaultDisabledSubtitle: 'Mantieni le sessioni una alla volta',
	          attentionStandingDefaultUnavailableSubtitle: 'Scegli prima una posizione in Sessioni che richiedono attenzione',
	          workingPlacementModeTitle: 'Sessioni in lavorazione',
	          workingPlacementModeSubtitle: 'Scegli dove appaiono le sessioni attualmente in lavorazione',
	          workingPlacementModeOffTitle: 'Lascia nella posizione normale',
	          workingPlacementModeOffSubtitle: 'Mantieni le sessioni in lavorazione esattamente come sono raggruppate e ordinate',
	          workingPlacementModeGlobalTitle: 'Raggruppa in alto',
	          workingPlacementModeGlobalSubtitle: 'Mostra una sezione di lavoro sotto le sessioni che richiedono attenzione',
	          workingPlacementModeWithinGroupsTitle: 'Sposta in cima al gruppo attuale',
	          workingPlacementModeWithinGroupsSubtitle: 'Mantieni le sessioni in lavorazione nella loro cartella o area di lavoro',
	          narrowWorkingIndicatorTitle: 'Indicatore di lavoro stretto',
	          narrowWorkingIndicatorSpinnerSelectedSubtitle: 'Mostra uno spinner piccolo e neutro nelle righe strette',
	          narrowWorkingIndicatorPulseSelectedSubtitle: 'Mostra un punto pulsante nelle righe strette',
	          narrowWorkingIndicatorSpinnerTitle: 'Spinner',
	          narrowWorkingIndicatorSpinnerSubtitle: 'Uno spinner compatto e neutro mentre la sessione lavora.',
	          narrowWorkingIndicatorPulseTitle: 'Punto pulsante',
	          narrowWorkingIndicatorPulseSubtitle: 'Un punto animato compatto mentre la sessione lavora.',
	          workingIndicatorTitle: 'Indicatore di lavoro',
	          workingIndicatorSpinnerSelectedSubtitle: 'Mostra un piccolo spinner neutro mentre le sessioni lavorano',
	          workingIndicatorPulseSelectedSubtitle: 'Mostra un punto pulsante mentre le sessioni lavorano',
	          workingIndicatorSpinnerTitle: 'Spinner',
	          workingIndicatorSpinnerSubtitle: 'Uno spinner compatto e neutro mentre la sessione lavora.',
	          workingIndicatorPulseTitle: 'Punto pulsante',
	          workingIndicatorPulseSubtitle: 'Un punto animato compatto mentre la sessione lavora.',
	          identityDisplayTitle: 'Identità della sessione',
	          identityDisplaySubtitle: 'Scegli cosa appare prima dei nomi delle sessioni nell’elenco.',
	          identityDisplayAvatarTitle: 'Avatar',
	          identityDisplayAvatarSubtitle: 'Mostra l’avatar generato di ogni sessione.',
	          identityDisplayAgentLogoTitle: 'Logo agente',
	          identityDisplayAgentLogoSubtitle: 'Mostra il logo dell’agente per ogni sessione.',
	          identityDisplayNoneTitle: 'Nessuno',
	          identityDisplayNoneSubtitle: 'Nascondi il marcatore di identità nelle righe delle sessioni.',
	          headerIdentityDisplayTitle: "Identità dell'intestazione",
	          headerIdentityDisplaySubtitle: 'Scegli cosa appare prima del titolo dentro una sessione.',
	          headerIdentityDisplayAvatarTitle: 'Avatar',
	          headerIdentityDisplayAvatarSubtitle: "Mostra l'avatar generato della sessione.",
	          headerIdentityDisplayAgentLogoTitle: "Logo dell'agente",
	          headerIdentityDisplayAgentLogoSubtitle: "Mostra il logo dell'agente che esegue la sessione.",
	          headerIdentityDisplayNoneTitle: 'Nessuno',
	          headerIdentityDisplayNoneSubtitle: "Inizia l'intestazione con il titolo della sessione.",
	          activeColorTitle: 'Colore attivo del titolo',
	          activeColorSubtitle: 'Scegli quali sessioni usano il colore attivo del titolo.',
	          activeColorActivityAndAttentionTitle: 'Attività e attenzione',
	          activeColorActivityAndAttentionSubtitle: 'Usa il colore attivo per sessioni in corso e sessioni che richiedono attenzione.',
	          activeColorAttentionOnlyTitle: 'Solo attenzione',
	          activeColorAttentionOnlySubtitle: 'Usa il colore attivo solo per le sessioni che richiedono la tua attenzione.',
	          activeColorAllActiveTitle: 'Tutte le sessioni attive',
	          activeColorAllActiveSubtitle: 'Usa il colore attivo per ogni sessione attiva e connessa.',
	          folderSortModeTitle: 'Ordine cartelle',
	          folderSortModeSubtitle: 'Scegli come cartelle e sessioni condividono l’elenco.',
	          folderSortModeFoldersFirstTitle: 'Prima le cartelle',
	          folderSortModeFoldersFirstSubtitle: 'Raggruppa le cartelle sopra le sessioni in ogni spazio di lavoro o cartella.',
	          folderSortModeMixedTitle: 'Miste con le sessioni',
	          folderSortModeMixedSubtitle: 'Consenti a cartelle e sessioni di mantenere un ordine condiviso esatto.',
	          sectionModeTitle: 'Sezioni delle sessioni',
	          sectionModeActivitySelectedSubtitle: 'Separa sessioni attive e inattive',
	          sectionModeSingleSelectedSubtitle: 'Mostra una sola sezione sessioni raggruppata per workspace',
	          sectionModeActivityTitle: 'Attive e inattive',
	          sectionModeActivitySubtitle: 'Separa le sessioni per attivita prima di raggrupparle per workspace.',
	          sectionModeSingleTitle: 'Tutte le sessioni insieme',
	          sectionModeSingleSubtitle: 'Usa una sola sezione sessioni e mantieni il raggruppamento per workspace per ogni sessione.',
	          workspacePathDisplayTitle: 'Nomi degli spazi di lavoro',
	          workspacePathDisplayNameSelectedSubtitle: 'Mostra il nome dell’ultima cartella per impostazione predefinita',
	          workspacePathDisplayPathSelectedSubtitle: 'Mostra il percorso completo dello spazio di lavoro',
	          workspacePathDisplayName: 'Nome cartella',
	          workspacePathDisplayNameDescription: 'Usa l’ultimo segmento del percorso, salvo se hai rinominato lo spazio di lavoro.',
	          workspacePathDisplayPath: 'Percorso completo',
	          workspacePathDisplayPathDescription: 'Usa il percorso formattato dello spazio di lavoro, salvo se lo hai rinominato.',
	          workspaceFaviconsTitle: 'Favicon degli spazi di lavoro',
	          workspaceFaviconsEnabledSubtitle: 'Mostra le favicon del progetto rilevate accanto ai nomi degli spazi di lavoro',
	          workspaceFaviconsDisabledSubtitle: 'Nascondi le favicon del progetto dalle intestazioni degli spazi di lavoro',
	          workspaceMachineSubtitlesTitle: 'Nomi macchina',
	          workspaceMachineSubtitlesEnabledSubtitle: 'Mostra il nome della macchina sotto i nomi degli spazi di lavoro quando serve',
	          workspaceMachineSubtitlesDisabledSubtitle: 'Nascondi i nomi macchina dalle intestazioni degli spazi di lavoro',
	      },
	      mobileWorkspaceExperience: {
	          groupTitle: 'Area di lavoro mobile',
	          groupFooter: 'Controlla come sono organizzate le schermate di sessione sui telefoni.',
	          title: 'Modalità cockpit',
	          subtitle: 'Scegli il layout per telefono usato nelle sessioni.',
	          options: {
	              cockpitTitle: 'Cruscotto',
	              cockpitSubtitle: 'Usa schede in basso per chat, file, Git, schede e terminale.',
	              classicTitle: 'Classico',
	              classicSubtitle: 'Usa il layout sessione precedente.',
	          },
	      },
	      cockpitSwipeNavigation: {
	          title: 'Scorri tra le sessioni',
	          enabledSubtitle: 'Scorri sulla barra in basso per cambiare sessione',
	          disabledSubtitle: 'Gli scorrimenti sulla barra in basso non cambiano sessione',
	      },
	      input: {
	          title: 'Aspetto dell\'immissione',
	          footer: "Configura l'aspetto della barra di input dell'agente.",
	      },
          detailedBehavior: {
              title: 'Comportamento dettagliato sessione',
              footer: 'Apri pagine dedicate per compositore, limiti provider, ripresa e terminale.',
          },
          rootGroups: {
              launchDefaults: { title: 'Impostazioni predefinite nuova sessione', footer: 'Scegli come iniziano le nuove sessioni e quali scelte vengono ricordate.' },
              listOrganization: { title: 'Organizzazione elenco sessioni', footer: 'Controlla ordine, raggruppamento, sezioni, sessioni inattive e pannello desktop predefinito.' },
              rowDetails: { title: 'Dettagli righe sessione', footer: 'Scegli quali etichette e dettagli visivi compaiono in ogni riga della sessione.' },
              activitySignals: { title: 'Segnali di attività e stato', footer: 'Controlla come vengono evidenziate le sessioni attive, in esecuzione e che richiedono attenzione.' },
              mobileLayout: { title: 'Layout sessione mobile', footer: 'Scegli il layout per telefono usato dentro le sessioni. In modalità cockpit, scorrendo a sinistra o a destra sulla barra in basso passi alla sessione successiva o precedente, nell’ordine della lista visto per ultimo.' },
              agentPersonalization: { title: 'Istruzioni prompt per l’agente', footer: 'Controlla le istruzioni che chiedono agli agenti di nominare le sessioni e suggerire risposte.' },
          },
          composer: {
              title: 'Compositore e invio',
              entrySubtitle: 'Invio con Enter, cronologia, aspetto del compositore e invio mentre l’agente è occupato.',
          },
          providerLimits: {
              title: 'Limiti e uso provider',
              entrySubtitle: 'Recupero dai limiti d’uso e indicatore di utilizzo accanto al compositore.',
          },
          resume: {
              title: 'Ripresa e handoff',
              entrySubtitle: 'Ripresa tramite replay del transcript e opzioni per spostare sessioni tra macchine.',
          },
          runtime: {
              title: 'Runtime e terminale',
              entrySubtitle: 'Tmux, finestre Windows Terminal e compatibilità Terminal Connect.',
          },
      banners: {
          title: 'Banner',
          footer: 'I banner sopra il campo di scrittura possono essere ridotti a un badge di stato. Scegli se ricordarlo.',
          rememberVisibilityTitle: 'Ricorda la visibilità dei banner',
          rememberVisibilitySubtitle: 'I banner che chiudi restano nascosti in tutte le sessioni su questo dispositivo.',
          resetHiddenTitle: 'Mostra tutti i banner nascosti',
          resetHiddenSubtitle: 'Cancella i banner nascosti su questo dispositivo.',
      },
      inputBehavior: {
          keepFocusTitle: "Mantieni l’editor attivo dopo l’invio",
          keepFocusSubtitle: "Resta nel campo del messaggio per scrivere subito il successivo.",
          typeToFocusTitle: "Scrivi da qualsiasi punto",
          typeToFocusSubtitle: "Inizia a digitare fuori da un campo di testo per passare al campo del messaggio.",
          title: 'Comportamento dell\'immissione',
          footer: 'Configura Invio con Enter e il comportamento della cronologia dei messaggi.',
          enterToSendEnabledNativeSubtitle: 'Premi Invio per inviare',
      },
      windows: {
          title: 'Windows',
          defaultModeTitle: 'Modalità remota predefinita di Windows',
          windowNameTitle: 'Nome finestra di Windows Terminal',
          windowNamePlaceholder: 'happier',
          windowNameHint: 'Le sessioni aperte in Windows Terminal usano questa finestra con nome, così le nuove sessioni possono apparire come schede.',
      },
      advanced: {
          title: 'Avanzate',
      },
      messageSending: {
        inactiveResumePolicyTitle: "Ripresa automatica dopo l'invio",
        inactiveResumePolicySubtitle: "Scegli cosa deve fare Happier dopo l'invio a una sessione inattiva.",
        inactiveResumePolicy: {
          whenAvailableTitle: "Ora o quando la macchina torna disponibile",
          whenAvailableSubtitle: "Riprendi subito se raggiungibile; altrimenti elabora alla riconnessione del daemon.",
          onlineOnlyTitle: "Solo se la macchina è online",
          onlineOnlySubtitle: "Prova una volta all'invio. Se non disponibile, mantieni il messaggio in coda.",
          manualTitle: "Mai automaticamente",
          manualSubtitle: "Mantieni sempre i messaggi in coda finché non riprendi la sessione.",
        },
        title: "Invio messaggi",
        footer: 'Scegli cosa succede quando invii un messaggio mentre l’agente lavora.',
        busySend: {
          addToTurnTitle: 'Inserisci nel turno corrente',
          addToTurnSubtitle: 'L’agente lo legge subito e continua a lavorare, come scrivere nel suo terminale. Se non può accettarlo a metà turno, il messaggio attende in In sospeso fino alla fine del turno.',
          waitForTurnTitle: 'Accoda fino alla fine del turno',
          waitForTurnSubtitle: 'Tiene il messaggio in In sospeso, dove puoi modificarlo o riordinarlo, e lo invia a fine turno.',
          interruptTitle: 'Interrompi e invia',
          interruptSubtitle: 'Ferma ciò che l’agente sta facendo e invia subito il messaggio.',
        },
        inactiveSessionsTitle: 'Sessioni inattive',
        inactiveSessionsFooter: 'Si applica quando invii a una sessione il cui agente si è fermato o la cui macchina è offline.',
        pendingDeliveryTimingTitle: "Tempistica della coda in attesa",
        pendingDeliveryTimingFooter:
          "Scegli se i messaggi in attesa partono quando la risposta principale è pronta o aspettano che tutta l'attività runtime tracciata sia inattiva.",
        pendingDeliveryTiming: {
          afterForegroundReadyTitle: "Dopo la risposta principale",
          afterForegroundReadySubtitle:
            "Invia i messaggi in attesa appena l'agente può accettare il turno successivo.",
          afterRuntimeIdleTitle: "Quando il runtime è inattivo",
          afterRuntimeIdleSubtitle:
            "Mantieni i messaggi in attesa finché l'attività runtime tracciata è ancora attiva.",
        },
        nonSteerablePromptTitle: 'Quando un messaggio non può guidare il turno attivo',
        nonSteerablePromptFooter: 'Le modifiche alla modalità permessi e /clear o /compact non possono essere applicate a metà turno. Scegli cosa fa Happier con questi messaggi mentre l\'agente è occupato.',
        nonSteerablePrompt: {
          askTitle: 'Chiedi ogni volta',
          askSubtitle: 'Offri “Interrompi e invia ora” o “Metti in coda per dopo il turno”.',
          queueSilentlyTitle: 'Metti in coda in silenzio',
          queueSilentlySubtitle: 'Metti il messaggio in In attesa senza chiedere.',
          offTitle: 'Disattivato (legacy)',
          offSubtitle: 'Invia come prima anche se la modifica non può essere applicata a metà turno.',
        },
      },
      usageLimitRecovery: {
        title: "Recupero del limite di utilizzo",
        footer:
          "Scegli cosa fa Happier quando un provider chiede di attendere prima di continuare.",
        modeTitle: "Quando viene raggiunto un limite di utilizzo",
        askTitle: "Chiedi ogni volta",
        askSubtitle: "Mostra azioni della sessione prima di attendere o riprovare.",
        askSelectedSubtitle: "Chiedi prima di attendere o riprovare.",
        autoWaitTitle: "Continua automaticamente",
        autoWaitSubtitle:
          "Attendi e riprendi quando il provider segnala che l'utilizzo è di nuovo disponibile.",
        autoWaitSelectedSubtitle: "Attendi e riprendi automaticamente.",
        resumePromptTitle: "Prompt di continuazione",
        resumePromptStandardTitle: "Invia prompt di continuazione",
        resumePromptStandardSubtitle:
          "Dopo il recupero, chiedi al provider di continuare dal contesto interrotto.",
        resumePromptStandardSelectedSubtitle:
          "Invia un prompt di continuazione dopo il recupero.",
        resumePromptOffTitle: "Non inviare automaticamente",
        resumePromptOffSubtitle:
          "Lascia la sessione in attesa di input manuale dopo il recupero.",
        resumePromptOffSelectedSubtitle:
          "Attendi input manuale dopo il recupero.",
        resumePromptCustomTitle: "Invia prompt personalizzato",
        resumePromptCustomSubtitle:
          "Dopo il recupero, invia il tuo prompt di continuazione.",
        resumePromptCustomSelectedSubtitle:
          "Invia un prompt di continuazione personalizzato dopo il recupero.",
        customResumePromptTitle: "Prompt di continuazione personalizzato",
        customResumePromptPlaceholder: "Continua da dove eri rimasto.",
      },
      providerUsageGauge: {
          numberTitle: "Numero al centro degli anelli",
          numberSubtitle: "Scegli il limite per il numero negli anelli. Se non è disponibile, viene usato quello più restrittivo.",
        title: "Uso del provider",
        footer:
          "Scegli gli indicatori del compositore per tutti gli account. Rispettano i limiti selezionati in ogni pool. I preferiti aggiungono indicatori per l’account attivo.",
        visibilityTitle: "Mostra l'indicatore di uso del provider",
        visibilityEnabledSubtitle:
          "Mostra la quota restante del provider accanto al compositore quando disponibile.",
        visibilityHiddenSubtitle: "Nascondi la quota del provider dal compositore.",
        windowTitle: "Finestre degli indicatori",
        labelsTitle: 'Mostra le etichette di utilizzo',
        labelsSubtitle: 'Etichetta gli indicatori di contesto e del provider.',
        windowMostConstrainedTitle: "Più vincolata",
        windowMostConstrainedSubtitle:
          "Mostra la finestra di quota affidabile con meno quota restante.",
        windowDailyTitle: "Giornaliera",
        windowDailySubtitle: "Preferisci la finestra di quota giornaliera.",
        windowWeeklyTitle: "Settimanale",
        windowWeeklySubtitle: "Preferisci la finestra di quota settimanale.",
        windowSessionTitle: "Finestra breve",
        windowSessionSubtitle: "Mostra finestre brevi di quota, come un limite di cinque ore.",
        windowPrimaryTitle: "Primaria",
        windowPrimarySubtitle: "Preferisci la finestra di quota primaria del provider.",
        windowSecondaryTitle: "Secondaria",
        windowSecondarySubtitle: "Preferisci la finestra di quota secondaria del provider.",
      },
      thinking: {
        title: "Pensiero",
        footer:
          "Controlla come i messaggi di pensiero dell'agente appaiono nella trascrizione della sessione.",
          displayModeTitle: "Visualizzazione del pensiero",
          displayMode: {
            inlineSummaryTitle: "In linea (riepilogo)",
            inlineSummarySubtitle: "Mostra un riepilogo su una riga; tocca per espandere.",
            inlineTitle: "In linea (completo)",
            inlineSubtitle: "Mostra il messaggio di pensiero completo direttamente nella trascrizione.",
            toolTitle: "Scheda strumento",
            toolSubtitle:
              "Mostra i messaggi di pensiero come scheda strumento \"Ragionamento\".",
            hiddenTitle: "Nascosto",
            hiddenSubtitle: "Nascondi i messaggi di pensiero dalla trascrizione.",
          },
              inlineChromeTitle: "Schede di pensiero",
              inlineChromeSubtitle: "Mostra il pensiero in linea con uno sfondo a scheda discreto.",
        },
      toolRendering: {
        title: "Rendering strumenti",
        footer:
          "Controlla quanto dettaglio degli strumenti viene mostrato nella timeline della sessione. È una preferenza UI; non cambia il comportamento dell'agente.",
          defaultToolDetailLevelTitle:
            "Livello di dettaglio predefinito degli strumenti",
          expandedToolDetailLevelTitle: "Livello di dettaglio espanso",
          cardTapActionTitle: "Azione al tocco",
          timelineChrome: {
            title: "Stile strumenti nella timeline",
            cardsTitle: "Schede",
          cardsSubtitle:
            "Schede strumento con contenuto inline (in base al livello di dettaglio).",
          activityFeedTitle: "Feed strumenti",
          activityFeedSubtitle:
            "Righe compatte ottimizzate per alta densità di strumenti.",
        },
        cardDensity: {
          title: "Densità schede",
          comfortableTitle: "Confortevole",
          comfortableSubtitle: "Più spazio e separazione più chiara.",
          compactTitle: "Compatta",
          compactSubtitle: "Intestazioni più strette e padding ridotto.",
        },
        activityFeed: {
          defaultDetailTitle: "Dettaglio predefinito (feed strumenti)",
          expandedDetailTitle: "Dettaglio espanso (feed strumenti)",
          tapActionTitle: "Azione al tocco (feed strumenti)",
          tapAction: {
            expandTitle: "Espandi",
            expandSubtitle: "Tocca per espandere o comprimere i dettagli inline.",
            openTitle: "Apri",
            openSubtitle: "Tocca per aprire la schermata vista completa strumento.",
          },
          defaultExpandedTitle: "Espanso per impostazione predefinita",
          defaultExpandedSubtitle:
            "Espandi le righe strumento per impostazione predefinita nel feed strumenti.",
        },
        localControlDefaultTitle: "Predefinito (controllo locale)",
        showDebugByDefaultTitle: "Mostra debug per impostazione predefinita",
        showDebugByDefaultSubtitle:
          "Espandi automaticamente i payload grezzi degli strumenti nella vista completa.",
      },
      transcript: {
        title: "Trascrizione",
        entrySubtitle: "Apri impostazioni trascrizione",
        footer:
          "Personalizza come vengono mostrati i chat e come si comporta la trascrizione.",
        codeDiffs: 'Codice e diff',
        codeDiffsFooter: 'Configura come codice e diff vengono mostrati nella trascrizione.',
        layoutTitle: "Disposizione",
        layoutFooter:
          "Scegli tra una trascrizione lineare e il raggruppamento per turni.",
        layoutPickerTitle: "Layout trascrizione",
        messageTimestampsTitle: "Mostra ora e data sotto i messaggi",
        messageTimestampsSubtitle:
          "Mostra sotto ogni messaggio utente e assistente la relativa marca temporale.",
        messageTimestamps: {
          hoverWebHiddenMobileTitle: "Al passaggio sul web, nascosto su mobile",
          hoverWebHiddenMobileSubtitle:
            "Mostra le marche temporali con le azioni del messaggio sul web e nascondile su mobile.",
          hoverWebAlwaysMobileTitle: "Al passaggio sul web, sempre su mobile",
          hoverWebAlwaysMobileSubtitle:
            "Mostra le marche temporali con le azioni del messaggio sul web e mantienile visibili su mobile.",
          alwaysTitle: "Sempre visibile",
          alwaysSubtitle: "Mostra sempre le marche temporali sotto i messaggi della trascrizione.",
          neverTitle: "Mai",
          neverSubtitle: "Nascondi le marche temporali sotto i messaggi della trascrizione.",
        },
        hideSuggestedRepliesTitle: "Nascondi le risposte suggerite dopo aver risposto",
        hideSuggestedRepliesSubtitle: "Rimuove i pulsanti di risposta di un agente quando invii un messaggio successivo. Disattiva per mantenerli tutti visibili.",
        messageActions: {
          groupTitle: 'Azioni messaggio',
          groupFooter: 'Configura la selezione dei messaggi e le azioni di inoltro nella trascrizione.',
          selectionEnabled: {
            title: 'Abilita selezione messaggi',
            subtitle: 'Mostra un’icona di selezione sotto i messaggi per copiarli o inoltrarli in blocco',
          },
          sendToSessionEnabled: {
            title: 'Abilita Invio alla sessione',
            subtitle: 'Mostra un’azione di invio in blocco che aggiunge i messaggi selezionati alla bozza di un’altra sessione',
          },
          template: {
            title: 'Template di invio alla sessione',
            subtitle: 'Usa {{MESSAGES}}, {{SELECTED_COUNT}} e {{SOURCE_SESSION_NAME}} come segnaposto',
            placeholder: '{{MESSAGES}}',
            warningMissingPlaceholder: 'Suggerimento: aggiungi {{MESSAGES}} per controllare dove appaiono i messaggi selezionati',
          },
          bulkCopyFormat: {
            title: 'Formato copia',
            subtitle: 'Come formattare i messaggi copiati',
            markdownLabeled: 'Markdown con etichette dei ruoli (consigliato)',
            plain: 'Testo semplice',
          },
        },
        layout: {
          linearTitle: "Lineare",
          linearSubtitle: "Mostra i messaggi come lista piatta.",
          turnsTitle: "Turni",
          turnsSubtitle: "Raggruppa i messaggi in turni utente/assistente.",
        },
        toolCallsGroupTitle: "Raggruppa chiamate strumento",
        toolCallsGroupSubtitle:
          "Compatta le chiamate strumento in una sezione chiamate strumento dentro ogni turno.",
        toolCallsGroupBackgroundTitle: "Sfondo gruppo chiamate",
        toolCallsGroupBackgroundSubtitle:
          "Mostra uno sfondo dietro i gruppi di chiamate in modalità feed strumenti.",
        toolAppearanceTitle: "Aspetto strumenti",
        toolAppearanceSubtitle:
          "Personalizza come appaiono gli strumenti nella trascrizione.",
        motionTitle: "Movimento",
        motionFooter: "Controlla le animazioni nella trascrizione.",
        motionPickerTitle: "Animazioni",
        motion: {
          offTitle: "Disattivato",
          offSubtitle: "Disattiva le animazioni della trascrizione.",
          subtleTitle: "Sottile (predefinito)",
          subtleSubtitle: "Movimento minimo e veloce per nuova attività.",
          fullTitle: "Completo",
          fullSubtitle: "Movimento e transizioni più espressive.",
        },
        advancedMotionTitle: "Movimento avanzato…",
        advancedMotionSubtitle:
          "Regola finestra di freschezza e toggle animazioni.",
        scrollTitle: "Scorrimento",
        scrollFooter: "Controlla pin e comportamento vai in fondo.",
        scrollPinTitle: "Ancora in fondo",
          scrollPinSubtitle:
            "Segui i nuovi messaggi quando sei in fondo.",
            jumpToBottomTitle: "Vai in fondo",
            jumpToBottomButtonLabel: "Vai in fondo",
            jumpToBottomButtonNewActivityLabel: ({ count }: { count: number }) => `${count} ${count === 1 ? "nuova attività" : "nuove attività"}, vai in fondo`,
            jumpToBottomSubtitle:
              "Mostra un pulsante quando scorri su e arriva nuova attività.",
            advancedScrollTitle: "Scorrimento avanzato…",
          advancedScrollSubtitle: "Regola soglie e contatori.",
          advancedTitle: "Avanzato…",
          advancedSubtitle: "Controlli di prestazioni e debug.",
          advanced: {
            turnGroupingTitle: "Raggruppamento per turni",
            turnGroupingFooter:
            "Controlla come si formano i gruppi di chiamate strumento dentro i turni.",
            performanceTitle: "Prestazioni",
            performanceFooter: "Controlli prestazioni per streaming e liste.",
            coalesceEnabledTitle: "Raggruppa aggiornamenti in streaming",
            coalesceEnabledSubtitle:
              "Raggruppa gli aggiornamenti socket per mantenere lo scorrimento fluido.",
            coalesceWindowTitle: "Finestra di raggruppamento",
            coalesceWindowSubtitle: ({ value }: { value: string }) => `Attuale: ${value}ms`,
            coalesceWindowPromptTitle: "Finestra di raggruppamento (ms)",
            coalesceWindowPromptBody:
              "Imposta ogni quanto gli aggiornamenti raggruppati vengono applicati allo store.",
            coalesceMaxBatchTitle: "Dimensione massima batch",
            coalesceMaxBatchSubtitle: ({ value }: { value: string }) => `Attuale: ${value}`,
            coalesceMaxBatchPromptTitle: "Dimensione massima batch",
            coalesceMaxBatchPromptBody:
              "Imposta un limite massimo di messaggi applicati in un singolo flush.",
            streamingPartialOutputTitle: "Mostra output parziale in streaming",
            streamingPartialOutputSubtitle:
              "Se disattivato, i messaggi dell'assistente compaiono solo al completamento.",
            thinkingPulseStaleTitle: "Finestra di scadenza del pensiero",
            thinkingPulseStaleSubtitle: ({ value }: { value: string }) => `Attuale: ${value}ms`,
            thinkingPulseStalePromptTitle: "Finestra di scadenza del pensiero (ms)",
            thinkingPulseStalePromptBody:
              "Nasconde il pensiero attivo dopo questo tempo senza aggiornamenti.",
          toolCallsStrategyTitle: "Strategia raggruppamento chiamate",
          toolCallsStrategy: {
            consecutiveTitle: "Strumenti consecutivi (predefinito)",
            consecutiveSubtitle:
              "Raggruppa solo chiamate strumento consecutive in chiamate strumento.",
            allToolsTitle: "Tutti gli strumenti nel turno",
            allToolsSubtitle:
              "Raggruppa tutte le chiamate strumento del turno in una sola sezione chiamate strumento.",
          },
            toolCallsCollapsedPreviewCountTitle: "Anteprima (compresso)",
            toolCallsCollapsedPreviewCountSubtitle: ({ value }: { value: string }) => `Mostra gli ultimi ${value} strumenti quando Chiamate strumento è compresso.`,
            toolCallsCollapsedPreviewCount: {
              offTitle: "Disattivato",
              offSubtitle: "Mostra solo l'intestazione di chiamate strumento.",
              oneTitle: "1 strumento",
              oneSubtitle: "Mostra lo strumento più recente come riga di anteprima.",
              twoTitle: "2 strumenti",
              twoSubtitle: "Mostra i 2 strumenti più recenti come righe di anteprima.",
              threeTitle: "3 strumenti",
              threeSubtitle: "Mostra i 3 strumenti più recenti come righe di anteprima.",
              countTitle: ({ value }: { value: string }) => `${value} strumenti`,
              countSubtitle: ({ value }: { value: string }) =>
                `Mostra i ${value} strumenti più recenti come righe di anteprima.`,
            },
          motionTitle: "Movimento (avanzato)",
          motionFooter:
            "Le animazioni sono limitate dalla freschezza per mantenere stabile la cronologia.",
          freshnessTitle: "Finestra di freschezza",
          freshnessSubtitle: ({ value }: { value: string }) => `Attuale: ${value}ms`,
          freshnessPromptTitle: "Finestra di freschezza (ms)",
          freshnessPromptBody:
            "Imposta per quanto tempo i nuovi elementi restano “freschi” per le animazioni.",
          animateNewItemsTitle: "Anima nuovi elementi",
          animateNewItemsSubtitle:
            "Anima messaggi e strumenti in arrivo in streaming.",
          animateToolExpandCollapseTitle: "Anima espandi/comprimi strumenti",
          animateToolExpandCollapseSubtitle:
            "Anima le transizioni di espansione/compressione inline.",
          animateToolExpandCollapseFreshOnlyTitle: "Espandi/comprimi solo freschi",
          animateToolExpandCollapseFreshOnlySubtitle:
            "Anima espandi/comprimi solo per strumenti freschi.",
          animateThinkingTitle: "Anima pensiero",
          animateThinkingSubtitle:
            "Anima i messaggi di pensiero in streaming quando visibili.",
          scrollTitle: "Scorrimento (avanzato)",
          scrollFooter: "Regola soglie pin e comportamento salto.",
          pinOffsetTitle: "Soglia offset ancorato",
          pinOffsetSubtitle: ({ value }: { value: string }) => `Attuale: ${value}px`,
          pinOffsetPromptTitle: "Soglia offset ancorato (px)",
          pinOffsetPromptBody:
            "Imposta quanto lontano dal fondo conta come ancorato.",
          autoFollowTitle: "Auto-segui quando ancorato",
          autoFollowSubtitle:
            "Quando ancorato, segui automaticamente la nuova attività.",
          jumpMinNewCountTitle: "Minimo nuovi per il pulsante",
          jumpMinNewCountSubtitle: ({ value }: { value: string }) => `Attuale: ${value}`,
          jumpMinNewCountPromptTitle: "Minimo nuovi (pulsante)",
          jumpMinNewCountPromptBody:
            "Mostra il pulsante vai in fondo solo dopo questo numero di nuovi elementi.",
          jumpAnimateScrollTitle: "Anima salto in fondo",
          jumpAnimateScrollSubtitle:
            "Anima lo scorrimento quando vai in fondo.",
        },
      },
        toolDetailOverrides: {
          title: "Override dettaglio strumenti",
          entrySubtitle: "Override strumenti singoli",
          footer:
            "Sovrascrivi il livello di dettaglio per strumenti specifici. Gli override si applicano al nome canonico dello strumento (V2), dopo la normalizzazione legacy.",
          expandedTitle: "Override dettaglio espanso",
          expandedFooter: "Sovrascrivi il livello di dettaglio espanso per strumenti specifici.",
        },
      permissions: {
        title: "Permessi",
        entrySubtitle: "Apri impostazioni permessi",
        footer:
          "Configura i permessi predefiniti e come i cambiamenti si applicano alle sessioni in esecuzione.",
        promptSurfaceTitle: "Richieste permessi",
        promptSurfaceFooter:
          "Scegli dove appaiono le richieste di approvazione durante una sessione.",
        applyChangesFooter:
          "Scegli quando i cambiamenti dei permessi hanno effetto per le sessioni in esecuzione.",
        backendFooter:
          "Imposta la modalità permessi predefinita usata all'avvio delle sessioni con questo backend.",
        defaultPermissionModeTitle: "Modalità permessi predefinita",
        promptSurface: {
          composerTitle: "Vicino al compositore (consigliato)",
          composerSubtitle: "Mostra schede permessi ricche vicino all’input.",
          transcriptTitle: "Nella trascrizione",
          transcriptSubtitle: "Mostra richieste permessi dentro i messaggi strumento.",
          bothTitle: "Entrambi",
          bothSubtitle: "Mostra sia vicino al compositore che nella trascrizione.",
        },
        applyTiming: {
          immediateTitle: "Applica subito",
          nextPromptTitle: "Applica al prossimo messaggio",
        },
      },
      subAgentGuidanceEntry: {
        openSubtitle: "Apri impostazioni sub-agent",
      },
      handoff: settingsSessionHandoffTranslationExtensions.it,
      sessionCreation: {
        title: "Modale nuova sessione",
        footer: "Scegli come si apre il modale della nuova sessione e come lo preparano le scorciatoie di progetto.",
        modalModeTitle: "Modalita del modale nuova sessione",
        modalModeSimpleTitle: "Semplice",
        modalModeSimpleSubtitle: "Apre il modale compatto centrato sul compositore.",
        modalModeWizardTitle: "Procedura guidata",
        modalModeWizardSubtitle: "Apre la configurazione guidata con selettori separati.",
        wizardModeTitle: "Modalita procedura guidata",
        wizardModeEnabledSubtitle: "Apre la configurazione guidata con selettori separati.",
        wizardModeDisabledSubtitle: "Usa il modale compatto centrato sul compositore.",
        rememberLastProjectSelectionsTitle: "Ricorda le ultime selezioni di sessione del progetto",
        rememberLastProjectSelectionsEnabledSubtitle:
          "Le scorciatoie di progetto riutilizzano macchina, cartella, motore, modello e opzioni della sessione più recente.",
        rememberLastProjectSelectionsDisabledSubtitle:
          "Le scorciatoie di progetto preselezionano solo macchina e cartella del progetto.",
        rememberLastEngineSelectionsTitle: "Ricorda l'ultimo modello e le opzioni per ogni motore",
        rememberLastEngineSelectionsEnabledSubtitle:
          "Le nuove sessioni ripristinano l'ultimo modello, modo e opzioni del motore selezionati in questo account.",
        rememberLastEngineSelectionsDisabledSubtitle:
          "Le nuove sessioni usano i valori predefiniti salvo che una scorciatoia di progetto o una bozza fornisca una configurazione.",
        wizardSettingsTitle: "Procedura guidata nuova sessione",
        wizardSettingsSubtitle: "Scegli se ogni selettore della procedura appare come lista o menu a discesa.",
        wizardDispositionTitle: "Disposizione della procedura",
        wizardDispositionSubtitle: "Scegli quali selettori della procedura appaiono come liste o menu a discesa.",
        wizardLayoutTitle: "Layout della procedura",
        wizardLayoutFooter: "Controlla come sono disposte le sezioni della procedura sugli schermi larghi.",
        wizardColumnsTitle: "Layout a due colonne",
        wizardColumnsEnabledSubtitle: "Affianca i selettori correlati sugli schermi larghi.",
        wizardColumnsDisabledSubtitle: "Impila tutti i selettori della procedura in una colonna.",
        defaultWorktreeTitle: "Crea un worktree per le nuove sessioni",
        defaultWorktreeEnabledSubtitle: "Avvia ogni nuova sessione Git in un nuovo worktree.",
        defaultWorktreeDisabledSubtitle: "Avvia le nuove sessioni Git nella cartella selezionata.",
        wizardPresentationTitle: "Layout dei selettori della procedura",
        wizardPresentationFooter:
          "Auto mantiene le sezioni brevi come liste e passa quelle lunghe a menu a discesa ricercabili.",
        wizardPresentationAutoTitle: "Auto",
        wizardPresentationAutoSubtitle:
          "Lascia che Happier scelga il layout migliore in base alla quantità di contenuto.",
        wizardPresentationListTitle: "Lista",
        wizardPresentationListSubtitle: "Mostra tutte le righe direttamente nella procedura.",
        wizardPresentationDropdownTitle: "Menu a discesa",
        wizardPresentationDropdownSubtitle: "Mostra una riga compatta che apre il selettore completo.",
      },
          promptPersonalization: {
              title: 'Prompt personalization',
              footer: 'Choose which built-in instructions Happier adds to new agent sessions. This does not hide options an agent already sends.',
              askAgentToRenameSessionsTitle: 'Session title updates',
              askAgentToRenameSessionsNeverTitle: 'Never',
              askAgentToRenameSessionsNeverSubtitle: 'Do not prompt agents to set session titles.',
              askAgentToRenameSessionsInitialTitle: 'At session start',
              askAgentToRenameSessionsInitialSubtitle: 'Prompt agents to set a short title from the first user message.',
              askAgentToRenameSessionsOngoingTitle: 'When the task changes',
              askAgentToRenameSessionsOngoingSubtitle: 'Prompt agents to set titles at session start and when the task changes.',
              askAgentToRenameSessionsInitialSelectedSubtitle: 'Agents are prompted to set a title at session start.',
              askAgentToRenameSessionsOngoingSelectedSubtitle: 'Agents are prompted to update titles when the task changes.',
              askAgentToRenameSessionsDisabledSubtitle: 'Agents are not prompted to set titles; manual renaming still works.',
              askAgentToSuggestReplyOptionsTitle: 'Ask the agent to suggest reply options',
              askAgentToSuggestReplyOptionsEnabledSubtitle: 'The prompt asks agents to propose quick reply options when useful.',
              askAgentToSuggestReplyOptionsDisabledSubtitle: 'The prompt does not ask agents to add quick reply options.',
              planStepsGuidanceTitle: 'Chiedi agli agenti di tenere un piano',
              planStepsGuidanceDescription: 'Gli agenti elencano i passaggi dei lavori più lunghi e segnano i progressi, così puoi seguirli.',
              visualSuggestionsTitle: 'Suggerisci elementi visivi',
              visualSuggestionsDescription: 'Gli agenti possono rispondere con un grafico, una tabella o un diagramma quando spiega più del testo. Puoi sempre chiederne uno quando vuoi.',
          },
      defaultPermissions: {
        title: "Permessi predefiniti",
        footer:
          "Si applica quando avvii una nuova sessione. I profili possono sovrascriverlo facoltativamente.",
        applyPermissionChangesTitle: "Applica cambiamenti permessi",
        applyPermissionChangesImmediateSubtitle:
          "Applica subito alle sessioni in esecuzione (aggiorna i metadati della sessione).",
        applyPermissionChangesNextPromptSubtitle: "Applica solo al prossimo messaggio.",
      },
          defaultStorage: {
              title: "Tipo di sessione predefinito",
              footer: "Scegli se le nuove sessioni iniziano come sessioni Happier o come sessioni dirette supportate dal provider.",
              globalTitle: "Predefinito globale",
              persistedSubtitle: "Salva le nuove sessioni in Happier e sincronizzale tra i dispositivi per impostazione predefinita.",
              directSubtitle: "Avvia sessioni dirette legate alla macchina quando il provider lo supporta.",
              globalSubtitle: ({ label }: { label: string }) => `Predefinito globale: ${label}`,
              useGlobalDefault: "Usa predefinito globale",
              currently: ({ label }: { label: string }) => `Attualmente: ${label}`,
          },
      replayResume: {
        title: "Ripresa tramite replay",
        footer:
          "Quando la ripresa del fornitore non è disponibile, riproduci facoltativamente messaggi recenti della trascrizione in una nuova sessione come contesto.",
        enabledTitle: "Abilita ripresa tramite replay",
        enabledSubtitleOn:
          "Offri la ripresa tramite replay quando la ripresa del fornitore non è disponibile.",
        enabledSubtitleOff: "Non offrire la ripresa tramite replay.",
        strategyTitle: "Strategia replay",
        strategy: {
          recentTitle: "Messaggi recenti",
          recentSubtitle: "Usa solo i messaggi più recenti della trascrizione.",
          summaryRecentTitle: "Riepilogo + recenti (sperimentale)",
          summaryRecentSubtitle:
            "Includi un breve riepilogo e messaggi recenti (best-effort).",
        },
        summaryRunner: {
          title: "Generatore di riepiloghi (su richiesta)",
          backendTitle: "Motore",
          backendPlaceholder: "claude (es.)",
          searchBackendsPlaceholder: "Cerca backend…",
          modelTitle: "Modello (LLM)",
          modelPlaceholder: "default (es.)",
          searchModelsPlaceholder: "Cerca modelli…",
          notSet: "Non impostato",
          customTitle: "Personalizzato",
          customBackendIdSubtitle: "Inserisci un id backend (es. claude).",
          customModelIdSubtitle: "Inserisci un id modello (es. default).",
          requiresModelNotice: "Scegli sotto un modello per il riassunto. Senza, il replay ricade solo sui messaggi recenti.",
          requiresExecutionRunsNotice: "I riassunti richiedono le esecuzioni, disattivate su questo account. Il replay userà solo i messaggi recenti.",
        },
        recentMessagesTitle: "Messaggi recenti da includere",
        recentMessagesPlaceholder: "16",
        maxSeedCharsTitle: "Limite seed (caratteri)",
        maxSeedCharsPlaceholder: "50000",
        maxSeedCharsRange: ({ min, max }: { min: number; max: number }) => `Tra ${min} e ${max} caratteri. Un numero fuori da questo intervallo viene salvato al limite più vicino.`,
      },
      toolDetailLevel: {
        titleOnlyTitle: "Solo titolo",
        titleOnlySubtitle:
          "Mostra solo il nome dello strumento nella timeline (senza sottotitolo, senza corpo).",
        compactTitle: "Compatto",
        compactSubtitle: "Mostra il nome dello strumento + un breve sottotitolo sulla stessa riga (senza corpo).",
        summaryTitle: "Riepilogo",
        summarySubtitle: "Mostra un riepilogo compatto e sicuro nella timeline.",
        fullTitle: "Completo",
        fullSubtitle: "Mostra tutti i dettagli in linea nella timeline.",
        defaultTitle: "Predefinito",
        defaultSubtitle: "Usa il predefinito globale.",
          styleDefaultTitle: "Predefinito (consigliato)",
          styleDefaultSubtitle: "Schede: Riepilogo. Feed strumenti: Compatto.",
          expandedStyleDefaultTitle: "Predefinito (consigliato)",
          expandedStyleDefaultSubtitle: "Schede: Completo. Feed strumenti: Riepilogo.",
      },
      terminalConnect: {
        title: "Connessione terminale",
        legacySecretExportTitle: "Esportazione segreto legacy (compatibilità)",
        legacySecretExportEnabledSubtitle:
          "Abilitato: esporta il segreto legacy del tuo account nel terminale così i terminali più vecchi possono connettersi. Non consigliato.",
        legacySecretExportDisabledSubtitle:
          "Disabilitato (consigliato): effettua il provisioning dei terminali solo con la chiave contenuto (Terminal Connect V2).",
      },
  },
  windowsRemoteSessionLaunchMode: {
    hidden: "Nascosta",
    shortHidden: "Nascosta",
    hiddenSubtitle: "Avvia la sessione in background senza aprire una finestra del terminale.",
    windowsTerminal: "Windows Terminal",
    shortWindowsTerminal: "WT",
    windowsTerminalSubtitle: "Apri la sessione come scheda nella finestra condivisa di Windows Terminal.",
    console: "Console",
    shortConsole: "Console",
    consoleSubtitle: "Apri la sessione in una finestra standard della console di Windows.",
  },
  settingsVoice: {
    // Voice settings screen
    modeTitle: "Voce",
    modeDescription:
      "Configura le funzionalità vocali. Puoi disattivare completamente la voce, usare Happier Voice (richiede abbonamento) o usare il tuo account ElevenLabs.",
    mode: {
      off: "Disattivato",
      offSubtitle: "Disattiva tutte le funzionalità vocali",
      happier: "Happier Voice",
      happierSubtitle: "Usa Happier Voice (abbonamento richiesto)",
      local: "Voce OSS locale",
      localSubtitle: "Usa endpoint STT/TTS locali compatibili con OpenAI",
      byo: "Usa il mio ElevenLabs",
      byoSubtitle: "Usa la tua chiave API e il tuo agente ElevenLabs",
    },
    ui: {
      title: "Superficie vocale",
      footer: "Feed opzionale a schermo degli eventi vocali (non scritto nella sessione).",
      activityFeedEnabled: "Abilita feed attività vocale",
      activityFeedEnabledSubtitle: "Mostra eventi vocali recenti a schermo",
      activityFeedAutoExpandOnStart: "Espandi automaticamente all'avvio",
      activityFeedAutoExpandOnStartSubtitle: "Espandi il feed automaticamente quando la voce parte",
      scopeTitle: "Ambito voce predefinito",
      scopeSubtitle: "Scegli se la voce è globale (account) o per sessione di default.",
      scopeGlobal: "Globale (account)",
      scopeGlobalSubtitle: "La voce resta visibile mentre navighi",
      scopeSession: "Sessione",
      scopeSessionSubtitle: "La voce è controllata nella sessione in cui è stata avviata",
      surfaceLocationTitle: "Posizione",
      surfaceLocationSubtitle: "Scegli dove appare la superficie vocale.",
      surfaceLocation: {
        autoTitle: "Automatico",
        autoSubtitle: "Globale in sidebar; sessione nella sessione.",
        sidebarTitle: "Barra laterale",
        sidebarSubtitle: "Mostra nella sidebar.",
        sessionTitle: "Sessione",
        sessionSubtitle: "Mostra sopra l'input nella sessione.",
      },
      updates: {
        title: "Aggiornamenti sessione",
        footer: "Controlla cosa riceve l'assistente vocale come contesto.",
        activeSessionTitle: "Sessione target attiva",
        activeSessionSubtitle: "Cosa inviare automaticamente per la sessione target.",
        otherSessionsTitle: "Altre sessioni",
        otherSessionsSubtitle: "Cosa inviare automaticamente per sessioni non target.",
        level: {
          noneTitle: "Nessuno",
          noneSubtitle: "Non inviare aggiornamenti automatici.",
          activityTitle: "Solo attività",
          activitySubtitle: "Solo conteggi e timestamp.",
          summariesTitle: "Riassunti",
          summariesSubtitle: "Riassunti brevi (senza testo dei messaggi).",
          snippetsTitle: "Snippet",
          snippetsSubtitle: "Snippet brevi di messaggi (rischio privacy).",
        },
        snippetsMaxMessagesTitle: "Max messaggi snippet",
        snippetsMaxMessagesSubtitle: "Limita quanti messaggi includere per aggiornamento.",
        includeUserMessagesInSnippetsTitle: "Includi i tuoi messaggi",
        includeUserMessagesInSnippetsSubtitle: "Se attivo, gli snippet possono includere i tuoi messaggi.",
        otherSessionsSnippetsModeTitle: "Snippet altre sessioni",
        otherSessionsSnippetsModeSubtitle: "Controlla quando sono consentiti snippet per altre sessioni.",
        otherSessionsSnippetsMode: {
          neverTitle: "Mai",
          neverSubtitle: "Disabilita snippet per altre sessioni.",
          onDemandTitle: "Su richiesta",
          onDemandSubtitle: "Consenti solo quando l'utente lo chiede.",
          autoTitle: "Automatico",
          autoSubtitle: "Consenti snippet automatici (rumoroso).",
        },
      },
    },
    byo: {
      title: "Usa il mio ElevenLabs",
	      agentReuseDialog: {
	        title: "L’agente Happier esiste già",
	        messageWithId: ({ name, id }: { name: string; id: string }) =>
	          `Abbiamo trovato un agente ElevenLabs esistente (“${name}”, id: ${id}).\n\nVuoi aggiornarlo o crearne uno nuovo?`,
	        messageNoId: ({ name }: { name: string }) =>
	          `Abbiamo trovato un agente ElevenLabs esistente (“${name}”).\n\nVuoi aggiornarlo o crearne uno nuovo?`,
	        actions: {
	          createNew: "Crea nuovo",
	          updateExisting: "Aggiorna esistente",
	        },
	      },
      configured:
        "Configurato. L’uso della voce verrà addebitato sul tuo account ElevenLabs.",
      notConfigured:
        "Inserisci la tua chiave API ElevenLabs e l’ID agente per usare la voce senza un abbonamento.",
      createAccount: "Crea account ElevenLabs",
      createAccountSubtitle:
        "Registrati (o accedi) prima di creare una chiave API",
      openApiKeys: "Apri chiavi API ElevenLabs",
      openApiKeysSubtitle: "ElevenLabs → Developers → API Keys → Create API key",
      apiKeyHelp: "Come creare una chiave API",
      apiKeyHelpSubtitle:
        "Guida passo passo per creare e copiare la tua chiave API ElevenLabs",
      apiKeyHelpDialogTitle: "Crea una chiave API ElevenLabs",
      apiKeyHelpDialogBody:
        "Apri ElevenLabs → Developers → API Keys → Create API key → copia la chiave.",
      autoprovCreate: "Crea agente Happier",
      autoprovCreateSubtitle:
        "Crea e configura un agente Happier nel tuo account ElevenLabs usando la chiave API",
      autoprovUpdate: "Aggiorna agente",
      autoprovUpdateSubtitle:
        "Aggiorna l’agente al template Happier più recente",
      autoprovCreated: ({ agentId }: { agentId: string }) =>
        `Agente creato: ${agentId}`,
      autoprovUpdated: "Agente aggiornato",
      autoprovFailed: "Impossibile creare/aggiornare l’agente. Riprova.",
      agentId: "ID agente",
      agentIdSet: "Impostato",
      agentIdNotSet: "Non impostato",
      agentIdTitle: "ID agente ElevenLabs",
      agentIdDescription:
        "Inserisci l’ID agente dalla dashboard di ElevenLabs.",
      agentIdPlaceholder: "agent_...",
      apiKey: "Chiave API",
      apiKeySet: "Impostata",
      apiKeyNotSet: "Non impostata",
      apiKeyTitle: "Chiave API di ElevenLabs",
      apiKeyDescription:
        "Inserisci la tua chiave API di ElevenLabs. È salvata in modo crittografato sul dispositivo.",
      apiKeyPlaceholder: "xi-api-key",
      voiceSearchPlaceholder: "Cerca voci",
      speakerBoostTitle: "Boost speaker",
      speakerBoostSubtitle: "Migliora chiarezza e presenza (opzionale).",
      speakerBoostAuto: "Automatico",
      speakerBoostAutoSubtitle: "Usa il valore predefinito di ElevenLabs.",
      speakerBoostOn: "Attivo",
      speakerBoostOnSubtitle: "Forza l’attivazione dello speaker boost.",
      speakerBoostOff: "Disattivo",
      speakerBoostOffSubtitle: "Forza la disattivazione dello speaker boost.",
      voiceGroupTitle: "Voce",
      voiceGroupFooter:
        "Scegli come parla il tuo agente ElevenLabs. Le modifiche si applicano quando aggiorni l’agente.",
      provisioningGroupTitle: "Provisioning agente",
      provisioningGroupFooter:
        "Se cambi voce/impostazioni, tocca Aggiorna agente per applicare in ElevenLabs.",
      realtime: {
        call: {
          title: "Chiamata",
          welcome: {
            title: "Messaggio di benvenuto",
            subtitle: "Saluto opzionale all’inizio della chiamata.",
            detail: {
              off: "Disattivato",
              immediate: "Immediato",
              onFirstTurn: "Al primo turno",
            },
            options: {
              offSubtitle: "Nessun saluto.",
              immediateSubtitle:
                "Saluta non appena la chiamata si connette.",
              onFirstTurnSubtitle:
                "Saluta all’inizio della prima risposta.",
            },
          },
        },
        voicePicker: {
          title: "Voce",
          subtitle: "Scegli la voce ElevenLabs usata per le risposte.",
          missingApiKeyTitle: "Aggiungi la chiave API per caricare le voci",
          loadingTitle: "Caricamento voci…",
          errorTitle: "Impossibile caricare le voci",
          errorSubtitle: "Controlla la chiave API e riprova.",
        },
        modelPicker: {
          title: "Modello",
          subtitle:
            "Opzionale: sovrascrivi l’id del modello TTS di ElevenLabs.",
          detailAuto: "Automatico",
          options: {
            autoTitle: "Automatico",
            autoSubtitle: "Usa il modello predefinito di ElevenLabs.",
            multilingualV2Subtitle: "Predefinito comune (multilingue).",
            turboV2Subtitle:
              "Latenza più bassa (se disponibile nel tuo piano).",
            turboV25Subtitle: "Turbo 2.5 (se disponibile).",
            customTitle: "Personalizzato…",
            customSubtitle: "Inserisci un id modello.",
          },
          prompt: {
            title: "Id modello",
            body: "Inserisci un id modello di ElevenLabs oppure lascia vuoto per usare il predefinito.",
          },
        },
        voiceSettings: {
          default: "Predefinito",
          stability: {
            title: "Stabilità",
            subtitle: "0–1. Lascia vuoto per il predefinito.",
            promptTitle: "Stabilità (0–1)",
            promptBody:
              "Inserisci un numero tra 0 e 1. Lascia vuoto per usare il predefinito.",
            invalid: "Inserisci un numero tra 0 e 1.",
          },
          similarityBoost: {
            title: "Aumento di similarità",
            subtitle: "0–1. Lascia vuoto per il predefinito.",
            promptTitle: "Aumento di similarità (0–1)",
            promptBody:
              "Inserisci un numero tra 0 e 1. Lascia vuoto per usare il predefinito.",
            invalid: "Inserisci un numero tra 0 e 1.",
          },
          style: {
            title: "Stile",
            subtitle: "0–1. Lascia vuoto per il predefinito.",
            promptTitle: "Stile (0–1)",
            promptBody:
              "Inserisci un numero tra 0 e 1. Lascia vuoto per usare il predefinito.",
            invalid: "Inserisci un numero tra 0 e 1.",
          },
          speed: {
            title: "Velocità",
            subtitle: "0.5–2. Lascia vuoto per il predefinito.",
            promptTitle: "Velocità (0.5–2)",
            promptBody:
              "Inserisci un numero tra 0.5 e 2. Lascia vuoto per usare il predefinito.",
            invalid: "Inserisci un numero tra 0.5 e 2.",
          },
        },
        getStartedTitle: "Per iniziare",
      },
      apiKeySaveFailed: "Impossibile salvare la chiave API. Riprova.",
      disconnect: "Disconnetti",
      disconnectSubtitle:
        "Rimuovi le credenziali ElevenLabs salvate da questo dispositivo",
      disconnectTitle: "Disconnetti ElevenLabs",
      disconnectDescription:
        "Questo rimuoverà la chiave API e l’ID agente ElevenLabs salvati da questo dispositivo.",
      disconnectConfirm: "Disconnetti",
    },
    local: {
      title: "Voce OSS locale",
      footer:
        "Configura endpoint compatibili con OpenAI per STT (speech-to-text) e TTS (text-to-speech).",
      localhostWarning:
        'Nota: "localhost" e "127.0.0.1" di solito non funzionano sul telefono. Usa l’IP LAN del computer o un tunnel.',
      notSet: "Non impostato",
      apiKeySet: "Impostata",
      apiKeyNotSet: "Non impostata",
      baseUrlPlaceholder: "http://192.168.1.10:8000/v1",
      apiKeyPlaceholder: "Opzionale",
      apiKeySaveFailed: "Impossibile salvare la chiave API. Riprova.",
      googleCloudTts: {
        provider: {
          title: "Google Cloud: Text-to-Speech",
          subtitle:
            "Usa la tua chiave API di Google Cloud per sintetizzare audio.",
          detail: "Google Cloud (GCP)",
        },
        common: {
          default: "Predefinito",
        },
        apiKey: {
          title: "Chiave API Google Cloud",
          promptTitle: "Chiave API Google Cloud",
          promptBody:
            "Crea una chiave API con Text-to-Speech API abilitata. Opzionale: limita la chiave a questa app (iOS bundle id / Android package+SHA1).",
        },
        androidCertSha1: {
          title: "SHA-1 certificato Android (opzionale)",
          subtitle:
            "Serve solo se limiti la chiave API alla tua app Android.",
          promptTitle: "SHA-1 certificato Android",
          promptBody:
            "Esempio: AA:BB:CC:... (dal certificato di firma).",
        },
        language: {
          title: "Lingua",
          subtitle: "Filtro opzionale per la lista voci.",
          searchPlaceholder: "Cerca lingue",
          allTitle: "Tutte",
          allSubtitle: "Mostra voci per tutte le lingue.",
        },
        speakingRate: {
          title: "Velocità parlato",
          subtitle: "0.25–4.0 (vuoto = predefinito della voce).",
          promptTitle: "Velocità parlato",
          promptBody:
            "Imposta la velocità (0.25–4.0). Lascia vuoto per il predefinito.",
        },
        pitch: {
          title: "Tono",
          subtitle: "-20–20 (vuoto = predefinito della voce).",
          promptTitle: "Tono",
          promptBody:
            "Imposta il tono (-20–20). Lascia vuoto per il predefinito.",
        },
        voice: {
          title: "Voce",
          subtitle: "Seleziona una voce Google Cloud.",
          searchPlaceholder: "Cerca voci",
          selectPrompt: "Seleziona…",
          setApiKeyPrompt: "Imposta chiave API",
          loadingTitle: "Caricamento voci…",
        },
        format: {
          title: "Formato",
          subtitle: "MP3 è più piccolo; WAV non è compresso.",
          mp3Subtitle: "Output più piccolo, ampia compatibilità.",
          wavSubtitle: "Output più grande, non compresso.",
        },
        alerts: {
          missingApiKey: "Manca la chiave API Google Cloud.",
          missingVoice: "Seleziona prima una voce Google Cloud.",
        },
      },
      googleGeminiStt: {
        provider: {
          title: "Gemini di Google (audio)",
          subtitle:
            "Trascrivi audio usando i modelli multimodali di Gemini.",
          detail: "Gemini di Google",
        },
        apiKey: {
          title: "Chiave API di Gemini",
          promptTitle: "Chiave API di Gemini",
          promptBody: "Crea una chiave API in Google AI Studio (Gemini API).",
        },
        model: {
          title: "Modello Gemini",
          subtitle: "Scegli quale modello Gemini usare per la trascrizione.",
          searchPlaceholder: "Cerca modelli",
          customTitle: "ID modello personalizzato…",
          customSubtitle: "Inserisci manualmente un nome modello.",
          loadingModelsTitle: "Caricamento modelli…",
          promptTitle: "Modello Gemini",
          promptBody: "Esempio: gemini-2.5-flash",
        },
        language: {
          title: "Lingua",
          subtitle:
            "Suggerimento opzionale per migliorare la precisione della trascrizione.",
          searchPlaceholder: "Cerca lingue",
          autoTitle: "Automatico",
          autoSubtitle: "Non fornire un suggerimento sulla lingua.",
        },
      },
      kokoro: {
        common: {
          default: "Predefinito",
          none: "N/D",
        },
        runtime: {
          title: "Runtime di Kokoro",
          unsupportedSubtitle: "Kokoro non è supportato su questo dispositivo/runtime.",
          unavailableDetail: "Non disponibile",
        },
        manifest: {
          title: "Manifest del pacchetto modello",
          subtitle:
            "Per impostazione predefinita usa i model pack di Happier (override tramite EXPO_PUBLIC_HAPPIER_MODEL_PACK_MANIFESTS).",
          detailResolved: "Risolto",
          detailMissing: "Mancante",
        },
        assetPack: {
          title: "Pacchetto modello Kokoro",
          subtitleNative: "Seleziona il pacchetto di risorse per Kokoro.",
          subtitleWeb: "Seleziona la configurazione runtime per Kokoro.",
        },
        model: {
          title: "Modello Kokoro",
          subtitleNative:
            "Scarica i file necessari per abilitare la sintesi sul dispositivo.",
          subtitleWeb: "Scarica su richiesta. Usa WebAssembly (beta).",
        },
        modelStatus: {
          downloading: "Download in corso…",
          downloadingPrefix: "Download",
          ready: "Pronto",
          error: "Errore",
          notDownloaded: "Non scaricato",
        },
        removeAssets: {
          title: "Rimuovi risorse Kokoro",
          subtitle: "Libera spazio rimuovendo i file Kokoro scaricati.",
          detailRemove: "Rimuovi",
          confirmTitle: "Rimuovere le risorse Kokoro?",
          confirmBody:
            "Questo rimuove dal dispositivo i file Kokoro scaricati.",
          confirmButton: "Rimuovi",
        },
        updates: {
          title: "Verifica aggiornamenti modello",
          subtitle:
            "Controlla manualmente se è disponibile un model pack più recente.",
          check: "Verifica",
          upToDate: "Aggiornato",
          updateAvailable: "Aggiornamento disponibile",
        },
        alerts: {
          runtimeUnsupported: {
            body: "Kokoro non è supportato su questo dispositivo/runtime.",
          },
          missingManifest: {
            title: "URL del manifest mancante",
            body: "Impossibile risolvere l’URL del manifest del model pack. Controlla EXPO_PUBLIC_HAPPIER_MODEL_PACK_MANIFESTS (o le vecchie variabili d’ambiente Kokoro).",
          },
          notInstalledTitle: "Non installato",
          notInstalledBody:
            "Scarica prima il model pack per abilitare i controlli di aggiornamento.",
          upToDateTitle: "Aggiornato",
          upToDateBody:
            "Nessun aggiornamento disponibile per questo model pack.",
          updateAvailableTitle: "Aggiornamento disponibile",
          updateAvailableBody: ({ remoteBuild }: { remoteBuild: string | null }) =>
            `Scaricare ora l’ultima versione di questo model pack?${remoteBuild ? `\n\nBuild remota: ${remoteBuild}` : ""}`,
          updatedTitle: "Aggiornato",
          updatedBody: "Model pack aggiornato correttamente.",
          updateFailedTitle: "Aggiornamento non riuscito",
          updateFailedBody: ({ message }: { message: string }) =>
            `Impossibile aggiornare questo model pack.\n\n${message}`,
        },
        voice: {
          title: "Voce",
          subtitleNative: "Seleziona la voce Kokoro.",
          searchPlaceholder: "Cerca voci",
          titleWeb: "Voce Kokoro",
          subtitleWeb: "Scegli la voce sul dispositivo usata per le risposte.",
          loadingVoicesTitle: "Caricamento voci…",
        },
        speed: {
          title: "Velocità",
          subtitle: "Regola la velocità di lettura (0,5–2,0).",
        },
        web: {
          warmingUp: "Riscaldamento…",
          clearCache: {
            confirmTitle: "Svuotare la cache di Kokoro?",
            confirmBody:
              "Questo rimuove dal dispositivo i file modello e voce Kokoro scaricati.",
            confirmButton: "Svuota",
          },
          cacheDetail: {
            modelFiles: "File del modello",
            voices: "Voci",
          },
          cache: {
            title: "Cache Kokoro",
            subtitle: "Gestisci i file Kokoro scaricati su questo dispositivo.",
          },
        },
      },
      modelPackDownload: {
        progress: ({ loaded, total }: { loaded: string; total: string }) => `${loaded} di ${total}`,
        progressWithFiles: ({ loaded, total, filesDone, filesTotal }: { loaded: string; total: string; filesDone: number; filesTotal: number }) =>
          `${loaded} di ${total} · ${filesDone} di ${filesTotal} file`,
        progressAccessibilityLabel: "Avanzamento del download",
        verifyingDetail: "Verifica in corso",
        verifyingProgress: ({ verified, total, filesDone, filesTotal }: { verified: string; total: string; filesDone: number; filesTotal: number }) =>
          `Verificati ${verified} di ${total} · ${filesDone} di ${filesTotal} file`,
        verifyingAccessibilityLabel: "Avanzamento della verifica",
        failedDetail: "Non riuscito",
        failedSubtitle: "Impossibile preparare il modello. Tocca per riprovare.",
        failedResumableSubtitle: ({ size }: { size: string }) => `Il download non è stato completato. ${size} sono stati conservati: tocca per riprendere.`,
        incompleteDetail: "Incompleto",
        incompleteSubtitle: ({ size }: { size: string }) => `${size} scaricati finora. Tocca per continuare.`,
        discardSubtitle: "Elimina il download incompleto per liberare spazio.",
        discardConfirmTitle: "Scartare il download incompleto?",
        discardConfirmBody: ({ size }: { size: string }) => `Verranno eliminati i ${size} scaricati finora. Potrai scaricare di nuovo il modello in seguito.`,
        insufficientStorage: ({ required, available }: { required: string; available: string }) =>
            `Spazio libero insufficiente. Questo download richiede ${required}, ma ne sono liberi solo ${available}.`,
      },
      localNeuralStt: {
        modelPack: {
          title: "Pacchetto modello",
          subtitle: "ID del pacchetto modello STT in streaming.",
        },
        modelFiles: {
          title: "File del modello",
          subtitle:
            "Scarica i file necessari per abilitare lo STT in streaming sul dispositivo.",
        },
        removeModelFiles: {
          title: "Rimuovi file del modello",
          subtitle: "Libera spazio rimuovendo i file del modello scaricati.",
          confirmTitle: "Rimuovere i file del modello?",
          confirmBody:
            "Questo rimuoverà dal dispositivo il pacchetto STT scaricato.",
        },
        status: {
          installed: "Installato",
          installedWithBuild: ({ build }: { build: string }) =>
            `Installato • ${build}`,
          notInstalled: "Non installato",
        },
        alerts: {
          downloadFailedTitle: "Download non riuscito",
          downloadFailedBody: ({ message }: { message: string }) =>
            `Impossibile scaricare questo pacchetto modello.\n\n${message}`,
          notInstalledTitle: "Non installato",
          notInstalledBody:
            "Scarica prima il pacchetto modello per abilitare il controllo aggiornamenti.",
          upToDateBody:
            "Nessun aggiornamento disponibile per questo pacchetto modello.",
          updateAvailableBody: ({ remoteBuild }: { remoteBuild: string | null }) =>
            `Scaricare ora l’ultima versione di questo pacchetto modello?${remoteBuild ? `\n\nBuild remota: ${remoteBuild}` : ""}`,
          updatedTitle: "Aggiornato",
          updatedBody: "Pacchetto modello aggiornato con successo.",
          updateFailedTitle: "Aggiornamento non riuscito",
          updateFailedBody: ({ message }: { message: string }) =>
            `Impossibile aggiornare questo pacchetto modello.\n\n${message}`,
        },
      },
      conversationMode: "Modalità conversazione",
      transcriptDelivery: "Quando si ferma il microfono",
      transcriptDeliveryComposer: "Inserisci nel campo del messaggio",
      conversationModeSubtitle:
        "Diretto alla sessione, o mediatore con commit esplicito",
      conversation: {
        mode: {
          voiceAgentSubtitle:
            "Usa l’agente vocale (commit esplicito, controllo strumenti).",
          directTitle: "Sessione diretta",
          directSubtitle: "Parla direttamente nella sessione attiva.",
        },
        handsFree: {
          title: "Mani libere",
          enableTitle: "Abilita mani libere",
          silenceTitle: "Timeout silenzio (ms)",
          minSpeechTitle: "Parlato minimo (ms)",
          pushToTalkTitle: "Premi per parlare",
          pushToTalkSubtitle: "Questo provider trascrive una registrazione completata: tocca di nuovo il microfono per fermare la registrazione. Per il vivavoce scegli il riconoscimento vocale del dispositivo o quello neurale locale.",
        },
        customBackendIdSubtitle: "Inserisci un id backend personalizzato.",
        searchBackendsPlaceholder: "Cerca backend",
        searchModelsPlaceholder: "Cerca modelli",
        machineAutoSubtitle:
          "Seleziona automaticamente una macchina in base all’uso recente.",
        rootSessionPolicy: {
          title: "Politica sessione radice",
          fallbackSubtitle: "Scegli una politica.",
          singleTitle: "Singola",
          singleSubtitle: "Crea una nuova sessione radice ogni volta.",
          keepWarmTitle: "Mantieni calda",
          keepWarmSubtitle:
            "Riutilizza una sessione radice calda quando possibile.",
          maxWarmRootsTitle: "Max radici calde",
          maxWarmRootsSubtitle:
            "Limita quante sessioni radice calde mantenere.",
        },
        persistence: {
          title: "Persistenza trascrizione",
          ephemeralTitle: "Effimera",
          ephemeralSubtitle:
            "Non salvare lo stato dell’agente vocale tra le sessioni.",
          persistentTitle: "Persistente",
          persistentSubtitle:
            "Salva lo stato dell’agente vocale tra le sessioni (riprendibile).",
        },
        resetVoiceAgent: {
          title: "Reimposta stato agente vocale",
          subtitle: "Cancella lo stato persistente dell’agente vocale.",
          confirmBody:
            "Questo cancellerà lo stato salvato dell’agente vocale. Non puoi annullare.",
        },
        agentSettings: {
          title: "Agente vocale",
        },
        backend: {
          daemonSubtitle:
            "Usa il backend Happier e supporta la ripresa del provider.",
          openAiSubtitle:
            "Connetti a endpoint HTTP compatibili con OpenAI.",
        },
        agentMachine: {
          title: "Macchina agente",
          fallbackSubtitle: "Scegli dove eseguire l’agente vocale.",
          stayInVoiceHomeTitle: "Resta in voice home",
          stayInVoiceHomeEnabledSubtitle:
            "Mantieni l’agente sulla macchina voice home.",
          stayInVoiceHomeDisabledSubtitle:
            "Consenti all’agente di seguire la macchina della sessione.",
          allowTeleportTitle: "Consenti teletrasporto",
          teleportEnabledSubtitle:
            "Consenti di spostare l’agente su un’altra macchina quando serve.",
          teleportDisabledSubtitle: "Teletrasporto disabilitato.",
        },
        machineRecovery: {
          switchTitle: "Macchina vocale non disponibile",
          switchBody: ({ currentMachine, nextMachine }: { currentMachine: string; nextMachine: string }) =>
            `La macchina vocale corrente (${currentMachine}) non è disponibile.\n\nSpostare la voce su ${nextMachine}?`,
          switchAction: "Cambia macchina",
          replayTitle: "Portare la conversazione?",
          replayBody: ({ nextMachine }: { nextMachine: string }) =>
            `Puoi ripartire da zero su ${nextMachine}, oppure cambiare macchina e riprodurre il contesto vocale recente dalla macchina precedente.`,
          replayAction: "Cambia e riproduci il contesto vocale recente",
          startFreshAction: "Inizia da zero",
        },
        agentSource: {
          followSessionTitle: "Segui sessione",
          followSessionSubtitle:
            "Usa backend e configurazione della sessione.",
          fixedAgentTitle: "Agente fisso",
          fixedAgentSubtitle:
            "Usa sempre un backend agente specifico.",
        },
        permissionPolicy: {
          readOnlySubtitle:
            "Può vedere il contesto, ma non può eseguire strumenti.",
          noToolsSubtitle:
            "Dovrebbe evitare richieste di strumenti e non eseguirli mai.",
        },
        chatModelSource: {
          sessionSubtitle:
            "Usa la configurazione del modello di sessione per la chat dell’agente.",
          customSubtitle:
            "Sovrascrivi l’id modello chat dell’agente vocale.",
        },
        chatModelId: {
          title: "Id modello chat agente vocale",
          subtitle:
            "Usato quando l’origine del modello chat è impostata su Modello personalizzato.",
        },
        commitModelSource: {
          chatSubtitle: "Usa il modello chat dell’agente per i commit.",
          sessionSubtitle:
            "Usa la configurazione del modello di sessione per i commit.",
          customSubtitle:
            "Sovrascrivi l’id modello commit dell’agente vocale.",
        },
        commitModelId: {
          title: "Id modello commit agente vocale",
          subtitle:
            "Usato quando l’origine del modello commit è impostata su Modello personalizzato.",
        },
        commitIsolation: {
          title: "Isolamento commit",
          subtitle:
            "Usa una sessione del vendor separata per generare i commit (avanzato).",
        },
        resumability: {
          modeTitle: "Ripresa",
          replayTitle: "Riproduzione",
          replaySubtitle: "Riprendi riproducendo i messaggi recenti.",
          providerResumeTitle: "Ripresa provider",
          providerResumeSubtitle:
            "Riprendi usando lo stato della sessione del provider (se supportato).",
          disabledVoiceAgent: "Richiede Happier Voice Agent.",
          disabledDaemonBackend: "Richiede backend Daemon.",
          disabledAgentNoProviderResume:
            "L’agente selezionato non supporta la ripresa del provider.",
        },
        providerResumeFallback: {
          title: "Fallback a replay",
          subtitle:
            "Se la ripresa del provider fallisce, passa al replay.",
        },
        replayRecentMessagesPromptBody:
          "Quanti messaggi recenti includere (1–100).",
        prewarm: {
          title: "Pre-riscalda alla connessione",
          subtitle: "Avvia subito l’agente vocale quando ti connetti.",
        },
        welcome: {
          title: "Messaggio di benvenuto",
          offTitle: "Disattivato",
          offSubtitle: "Non inviare un messaggio di benvenuto.",
          immediateTitle: "Immediato",
          immediateSubtitle:
            "Invia un messaggio di benvenuto appena l’agente parte.",
          onFirstTurnTitle: "Al primo turno",
          onFirstTurnSubtitle:
            "Invia il benvenuto quando parli la prima volta.",
        },
        verbosity: {
          shortSubtitle: "Mantieni le risposte dell’agente brevi.",
          balancedSubtitle:
            "Consenti un po’ più di dettaglio quando serve.",
        },
        streaming: {
          title: "Trasmissione",
          enableTitle: "Abilita streaming",
          enableSubtitle:
            "Trasmetti il testo parziale dell’agente mentre viene generato (usato per l’audio in streaming).",
          enableTtsTitle: "Abilita streaming TTS",
          enableTtsSubtitle:
            "Riproduci la risposta mentre è in streaming (richiede lo streaming).",
          ttsChunkCharsTitle: "Caratteri chunk TTS",
          ttsChunkCharsPromptBody:
            "Quanti caratteri bufferizzare prima di richiedere il chunk TTS successivo (32–2000).",
        },
        network: {
          title: "Rete",
          timeoutTitle: "Timeout rete (ms)",
          timeoutPromptBody:
            "Timeout per le richieste ai tuoi endpoint (1000–60000).",
        },
      },
      mediatorBackend: "Backend mediatore",
      mediatorBackendSubtitle:
        "Daemon (usa il backend Happier) o OpenAI-compatible HTTP",
      mediatorBackendDaemon: "Demone",
      mediatorBackendOpenAi: "HTTP compatibile con OpenAI",
      mediatorAgentSource: "Sorgente agente mediatore",
      mediatorAgentSourceSubtitle:
        "Usa il backend della sessione o forza un agente specifico",
      mediatorAgentSourceSession: "Backend sessione",
      mediatorAgentSourceAgent: "Agente specifico",
      mediatorAgentId: "Agente mediatore",
      mediatorAgentIdSubtitle:
        "Quale backend agente usare per il mediatore (quando non si usa la sessione)",
      mediatorPermissionPolicy: "Permessi del mediatore",
      mediatorPermissionPolicySubtitle:
        "Limita l’uso degli strumenti durante la mediazione",
      mediatorPermissionReadOnly: "Sola lettura",
      mediatorPermissionNoTools: "Nessun tool",
      mediatorVerbosity: "Verbosità mediatore",
      mediatorVerbositySubtitle: "Quanto dettagliato deve essere il mediatore",
      mediatorVerbosityShort: "Breve",
      mediatorVerbosityBalanced: "Bilanciato",
      mediatorIdleTtl: "TTL inattività mediatore",
      mediatorIdleTtlSubtitle: "Arresto automatico dopo inattività (60–3600s)",
      mediatorIdleTtlTitle: "TTL inattività mediatore (secondi)",
      mediatorIdleTtlDescription: "Inserisci un numero tra 60 e 3600.",
      mediatorIdleTtlInvalid: "Inserisci un numero tra 60 e 3600.",
      mediatorChatModelSource: "Origine modello (chat)",
      mediatorChatModelSourceSubtitle:
        "Usa il modello della sessione o un modello veloce personalizzato",
      mediatorChatModelSourceSession: "Modello sessione",
      mediatorChatModelSourceCustom: "Modello personalizzato",
      mediatorCommitModelSource: "Origine modello (commit)",
      mediatorCommitModelSourceSubtitle:
        "Usa modello chat, modello sessione o un modello personalizzato",
      mediatorCommitModelSourceChat: "Modello chat",
      mediatorCommitModelSourceSession: "Modello sessione",
      mediatorCommitModelSourceCustom: "Modello personalizzato",
      chatBaseUrl: "URL base Chat",
      chatBaseUrlTitle: "URL base Chat",
      chatBaseUrlDescription:
        "URL base per l’endpoint chat completion compatibile con OpenAI (di solito termina con /v1).",
      chatApiKey: "Chiave API Chat",
      chatApiKeyTitle: "Chiave API Chat",
      chatApiKeyDescription:
        "Chiave API opzionale per il server chat (salvata crittografata). Lascia vuoto per cancellare.",
      chatModel: "Modello chat",
      chatModelSubtitle: "Modello veloce per la conversazione vocale",
      chatModelTitle: "Modello chat",
      chatModelDescription:
        "Nome modello da inviare al server chat (campo compatibile con OpenAI).",
      modelCustomTitle: "Personalizzato…",
      modelCustomSubtitle: "Inserisci un ID modello",
      commitModel: "Modello commit",
      commitModelSubtitle:
        "Modello per generare il messaggio finale di istruzioni",
      commitModelTitle: "Modello commit",
      commitModelDescription:
        "Nome modello da usare per generare il messaggio finale.",
      chatTemperature: "Temperatura chat",
      chatTemperatureSubtitle: "Controlla la casualità (0–2)",
      chatTemperatureTitle: "Temperatura chat",
      chatTemperatureDescription: "Inserisci un numero tra 0 e 2.",
      chatTemperatureInvalid: "Inserisci un numero tra 0 e 2.",
      chatMaxTokens: "Max token chat",
      chatMaxTokensSubtitle: "Limita la lunghezza (vuoto = default)",
      chatMaxTokensTitle: "Max token chat",
      chatMaxTokensDescription:
        "Inserisci un intero positivo o lascia vuoto per default.",
      chatMaxTokensPlaceholder: "Vuoto = default",
      chatMaxTokensUnlimited: "Predefinito",
      chatMaxTokensInvalid: "Inserisci un numero positivo o lascia vuoto.",
      sttBaseUrl: "URL base STT",
      sttBaseUrlTitle: "URL base STT",
      sttBaseUrlDescription:
        "URL base per l’endpoint di trascrizione compatibile con OpenAI (di solito termina con /v1).",
      sttApiKey: "Chiave API STT",
      sttApiKeyTitle: "Chiave API STT",
      sttApiKeyDescription:
        "Chiave API opzionale per il server STT (salvata crittografata). Lascia vuoto per cancellare.",
      sttModel: "Modello STT",
      sttModelSubtitle: "Nome modello inviato nelle richieste di trascrizione",
      sttModelTitle: "Modello STT",
      sttModelDescription:
        "Nome modello da inviare al server STT (campo compatibile con OpenAI).",
      deviceStt: "STT del dispositivo (sperimentale)",
      deviceSttSubtitle:
        "Usa il riconoscimento vocale sul dispositivo invece di un endpoint compatibile con OpenAI",
      sttProvider: "Provider STT",
      neuralStt: {
        title: "STT sul dispositivo",
        webFallbackSubtitle: "Funziona solo nell’app mobile. Nel browser, la voce usa il riconoscimento vocale del browser.",
      },
      ttsBaseUrl: "URL base TTS",
      ttsBaseUrlTitle: "URL base TTS",
      ttsBaseUrlDescription:
        "URL base per l’endpoint speech compatibile con OpenAI (di solito termina con /v1).",
      ttsApiKey: "Chiave API TTS",
      ttsApiKeyTitle: "Chiave API TTS",
      ttsApiKeyDescription:
        "Chiave API opzionale per il server TTS (salvata crittografata). Lascia vuoto per cancellare.",
      ttsModel: "Modello TTS",
      ttsModelSubtitle: "Nome modello inviato nelle richieste speech",
      ttsModelTitle: "Modello TTS",
      ttsModelDescription:
        "Nome modello da inviare al server TTS (campo compatibile con OpenAI).",
      ttsVoice: "Voce TTS",
      ttsVoiceSubtitle: "Nome/ID voce inviato nelle richieste speech",
      ttsVoiceTitle: "Voce TTS",
      ttsVoiceDescription:
        "Nome/ID voce da inviare al server TTS (campo compatibile con OpenAI).",
      ttsFormat: "Formato TTS",
      ttsFormatSubtitle: "Formato audio restituito dal TTS",
      ttsFormatOptions: {
        mp3Subtitle: "Output più piccolo, ampiamente compatibile.",
        wavSubtitle: "Output più grande, non compresso.",
      },
      testTts: "Prova TTS",
      testTtsSubtitle:
        "Riproduci un breve esempio usando il TTS locale configurato (TTS del dispositivo o endpoint)",
      testTtsSample: "Ciao da Happier. Questo è un test del tuo TTS locale.",
      testTtsMissingBaseUrl: "Imposta prima un URL base TTS.",
      testTtsFailed:
        "Test TTS non riuscito. Controlla URL base, chiave API, modello e voce.",
      deviceTts: "TTS del dispositivo (sperimentale)",
      deviceTtsSubtitle:
        "Usa la sintesi vocale sul dispositivo invece di un endpoint compatibile con OpenAI",
      ttsProvider: "Provider TTS",
      ttsProviderSubtitle:
        "Scegli TTS dispositivo, un endpoint compatibile con OpenAI o Kokoro (web/desktop)",

      autoSpeak: "Auto-leggi le risposte",
      autoSpeakSubtitle:
        "Leggi la prossima risposta dell’assistente dopo aver inviato il messaggio vocale",
      bargeIn: "Interruzione",
      speaking: "Parlando…",
    },
    privacy: {
      title: "Riservatezza",
      footer: "I provider vocali ricevono il contesto di sessione selezionato.",
      shareSessionSummary: "Condividi riepilogo sessione",
      shareSessionSummarySubtitle: "Includi il riepilogo nel contesto vocale",
      shareRecentMessages: "Condividi messaggi recenti",
      shareRecentMessagesSubtitle:
        "Includi i messaggi recenti nel contesto vocale",
      recentMessagesCount: "Numero di messaggi recenti",
      recentMessagesCountSubtitle: "Quanti messaggi recenti includere (0–50)",
      recentMessagesCountTitle: "Numero di messaggi recenti",
      recentMessagesCountDescription: "Inserisci un numero tra 0 e 50.",
      recentMessagesCountInvalid: "Inserisci un numero tra 0 e 50.",
      shareToolNames: "Condividi nomi strumenti",
      shareToolNamesSubtitle: "Includi nomi/descrizioni strumenti nel contesto vocale",
      shareDeviceInventory: "Condividi inventario dispositivo",
      shareDeviceInventorySubtitle:
        "Consenti alla voce di elencare workspace, macchine e server recenti",
      shareToolArgs: "Condividi argomenti strumenti",
      shareToolArgsSubtitle: "Includi argomenti strumenti (puo' includere percorsi o segreti)",
      sharePermissionRequests: "Condividi richieste di permesso",
      sharePermissionRequestsSubtitle: "Inoltra richieste di permesso alla voce",
      shareFilePaths: "Condividi percorsi locali",
      shareFilePathsSubtitle:
        "Includi percorsi locali nel contesto vocale (non consigliato)",
    },
    languageTitle: "Lingua",
    languageDescription:
      "Scegli la tua lingua preferita per le interazioni dell'assistente vocale. Questa impostazione si sincronizza su tutti i tuoi dispositivi.",
    preferredLanguage: "Lingua preferita",
    preferredLanguageSubtitle:
      "Lingua usata per le risposte dell'assistente vocale",
    language: {
      searchPlaceholder: "Cerca lingue...",
      title: "Lingue",
      footer: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "lingua", plural: "lingue" })} disponibili`,
      autoDetect: "Rilevamento automatico",
      autoDetectSubtitle: "Lascia decidere al riconoscitore (consigliato).",
      customTitle: "Personalizzato…",
      customSubtitle: "Inserisci un tag lingua BCP-47.",
      options: {
        english: "Inglese",
        englishUs: "Inglese (USA)",
        french: "Francese",
        spanish: "Spagnolo",
      },
    },
  },

  settingsAccount: {
    // Account settings screen
    accountInformation: "Informazioni account",
    status: "Stato",
    statusActive: "Attivo",
    statusNotAuthenticated: "Non autenticato",
    anonymousId: "ID anonimo",
    publicId: "ID pubblico",
    notAvailable: "Non disponibile",
    linkNewDevice: "Scansiona il QR per collegare un nuovo dispositivo",
    linkNewDeviceSubtitle: "Scansiona il codice QR mostrato sul tuo nuovo dispositivo",
    profile: "Profilo",
    name: "Nome",
    github: "GitHub",
    showGitHubOnProfile: "Mostra nel profilo",
    showProviderOnProfile: ({ provider }: { provider: string }) =>
      `Mostra ${provider} nel profilo`,
    tapToDisconnect: "Tocca per disconnettere",
    server: "Server (connessione)",
    backup: "Copia di backup",
    backupDescription:
      "La tua chiave segreta è l'unico modo per recuperare l'account. Salvala in un posto sicuro come un gestore di password.",
    secretKey: "Chiave segreta",
    tapToReveal: "Tocca per mostrare",
    tapToHide: "Tocca per nascondere",
    secretKeyLabel: "CHIAVE SEGRETA (TOCCA PER COPIARE)",
    secretKeyCopied:
      "Chiave segreta copiata negli appunti. Conservala in un luogo sicuro!",
    secretKeyCopyFailed: "Impossibile copiare la chiave segreta",
    privacy: "Riservatezza",
    privacyDescription:
      "Le analisi e le segnalazioni di crash sono anonime e aiutano a migliorare l'app. Puoi disattivarle qui in qualsiasi momento.",
    analytics: "Analisi",
    analyticsDisabled: "Nessun dato condiviso",
    analyticsEnabled: "I dati di utilizzo anonimi sono condivisi",
    crashReports: "Segnalazioni di crash",
    crashReportsDisabled: "Nessuna segnalazione di crash condivisa",
    crashReportsEnabled: "Le segnalazioni di crash sono condivise",
    dangerZone: "Zona pericolosa",
    logout: "Esci",
    signOutEverywhere: "Esci ovunque",
    signOutEverywhereSubtitle: "Disconnette tutti gli altri dispositivi e computer. Questo dispositivo resta connesso.",
    signOutEverywhereBody: "Tutti gli altri telefoni, browser e computer vengono disconnessi e dovranno accedere di nuovo, compresa la CLI di Happier su questo computer. Questo dispositivo resta connesso.\n\nSe il tuo account ha una chiave segreta, salvala prima: i dispositivi disconnessi la dimenticano. Chi ha la chiave può ancora accedere.",
    signOutEverywhereDone: "Disconnesso ovunque tranne qui",
    signOutEverywhereDoneBody: "Solo questo dispositivo è ancora connesso.",
    signOutEverywhereFailed: "Non siamo riusciti a confermare che gli altri dispositivi siano stati disconnessi. Controlla la connessione e riprova.",
    logoutSubtitle: "Disconnetti e cancella i dati locali",
    logoutConfirm:
      "Sei sicuro di voler uscire? Assicurati di aver fatto il backup della tua chiave segreta!",
    encryptionUpdateFailed: "Impossibile aggiornare l’impostazione di crittografia",
    requireE2ee: "Richiedi la crittografia end-to-end",
    requireE2eeDescription: "Rifiuta impostazioni account e sessioni in chiaro su questo dispositivo e nei daemon sincronizzati.",
    requireE2eeNeedsEncryptionTitle: "Abilita prima la crittografia",
    requireE2eeNeedsEncryptionDescription: "Abilita la crittografia end-to-end per questo account prima di richiederla.",
    secretKeyMissing: "Chiave segreta non disponibile. Ripristina prima il tuo account.",
    restoreRequiredTitle: "Ripristino richiesto",
    restoreRequiredBody:
      "Questo account ha una cronologia cifrata. Per riattivare la crittografia su questo dispositivo, ripristina la tua chiave segreta. Se hai perso la chiave, puoi reimpostare l’account per ricominciare da zero (la cronologia cifrata precedente non può essere recuperata).",
  },

  settingsLanguage: {
    // Language settings screen
    title: "Lingua",
    description:
      "Scegli la tua lingua preferita per l'interfaccia dell'app. Questo si sincronizza su tutti i tuoi dispositivi.",
    currentLanguage: "Lingua attuale",
    automatic: "Automatico",
    automaticSubtitle: "Rileva dalle impostazioni del dispositivo",
    needsRestart: "Lingua cambiata",
    needsRestartMessage:
      "L'app deve riavviarsi per applicare la nuova impostazione della lingua.",
    restartNow: "Riavvia ora",
  },

  updates: {
    title: "Aggiornamenti",
    thisAppTitle: "Happier",
    happierCliTitle: "Happier CLI",
    sections: {
      thisApp: "Questa app",
      thisComputer: "Questo computer",
      machine: "Macchina",
    },
    offline: "Offline",
    pill: {
      updates: ({ count }: { count: number }) => plural({ count, singular: "aggiornamento", plural: "aggiornamenti" }),
      running: "Aggiornamento…",
      ready: "Riavvia per aggiornare",
      failed: "Aggiornamento non completato",
      required: "Aggiornamento necessario",
      completed: "Aggiornato",
    },
    a11y: {
      pillAvailable: ({ count }: { count: number }) => plural({ count, singular: `Aggiornamenti, ${count} disponibile`, plural: `Aggiornamenti, ${count} disponibili` }),
      pillRunning: "Aggiornamenti, aggiornamento in corso",
      pillReady: "Aggiornamenti, riavvia per completare",
      pillFailed: "Aggiornamenti, un aggiornamento non è stato completato",
      pillRequired: "Aggiornamenti, aggiornamento necessario",
      pillCompleted: "Aggiornamenti, completato",
      rowOn: ({ title, where }: { title: string; where: string }) => `${title} su ${where}`,
      actionOn: ({ action, title, where }: { action: string; title: string; where: string }) => `${action} ${title} su ${where}`,
      progress: ({ percent }: { percent: number }) => `${percent} percento`,
    },
    summary: {
      checking: "Ricerca aggiornamenti…",
      available: ({ count }: { count: number }) => plural({ count, singular: "1 aggiornamento disponibile", plural: `${count} aggiornamenti disponibili` }),
      updatingBatch: ({ done, total }: { done: number; total: number }) => `Aggiornamento ${Math.min(done + 1, total)} di ${total}…`,
      updating: "Aggiornamento…",
      keepWorking: "Puoi continuare a lavorare.",
      ready: "Riavvia per completare l’aggiornamento di Happier",
      failedCount: ({ count }: { count: number }) => plural({ count, singular: "1 aggiornamento non è stato completato", plural: `${count} aggiornamenti non sono stati completati` }),
      notCheckedYet: "Non ancora controllato",
      required: "È necessario un aggiornamento",
      upToDate: "È tutto aggiornato",
      unknown: "Non è stato possibile controllare alcune versioni",
      unchecked: "Nessun aggiornamento noto",
      uncheckedMeta: "Alcuni strumenti non sono ancora stati controllati.",
      offline: "Alcune macchine sono offline",
      checkedAt: ({ time }: { time: string }) => `Ultimo controllo: ${time}`,
      upToDateDescription: "Happier, la sua riga di comando e i tuoi agenti sono aggiornati.",
      unknownDescription: "Alcune informazioni sugli aggiornamenti non sono disponibili o sono in cache. Consulta le righe interessate.",
      offlineDescription: "Tutto ciò che è raggiungibile è aggiornato. Le macchine offline verranno controllate quando torneranno disponibili.",
    },
    settingsSubtitle: {
      upToDate: "Aggiornato",
      available: ({ count }: { count: number }) => plural({ count, singular: "1 aggiornamento disponibile", plural: `${count} aggiornamenti disponibili` }),
      running: "Aggiornamento…",
      ready: "Riavvia per completare l’aggiornamento",
      required: "È necessario un aggiornamento",
      failed: "Un aggiornamento non è stato completato",
      unknown: "Non è stato possibile controllare tutti gli aggiornamenti",
      unchecked: "Alcuni strumenti non sono stati controllati",
      offline: "Alcune macchine sono offline",
      checking: "Ricerca aggiornamenti…",
    },
    action: {
      update: "Aggiorna",
      updateAll: "Aggiorna tutto",
      restart: "Riavvia per aggiornare",
      reload: "Ricarica",
      storeIos: "Aggiorna nell’App Store",
      storeAndroid: "Aggiorna su Google Play",
      checkNow: "Cerca aggiornamenti",
      stopAfterThis: "Interrompi dopo questo",
      skipVersion: "Salta questa versione",
      openUpdates: "Apri Aggiornamenti",
      whatsNew: "Novità",
      viewLog: "Visualizza log",
    },
    row: {
      versionChange: ({ from, to }: { from: string; to: string }) => `${from} → ${to}`,
      upToDateVersion: ({ version }: { version: string }) => `Aggiornato · ${version}`,
      available: ({ version }: { version: string }) => `${version} disponibile`,
      downloading: ({ version }: { version: string }) => `Download di ${version}`,
      downloadingUpdate: "Download dell’aggiornamento",
      updatingTo: ({ version }: { version: string }) => `Aggiornamento a ${version}…`,
      updating: "Aggiornamento…",
      restarting: "Riavvio…",
      restartingService: "Riavvio del servizio in background…",
      readyVersion: ({ version }: { version: string }) => `${version} è pronta`,
      cliRestartRequired: ({ version }: { version: string }) => `La versione ${version} è installata. Riavvia il servizio in background su questa macchina per completare l’aggiornamento.`,
      ready: "Aggiornamento pronto",
      webNewBuild: "È pronta una versione più recente di Happier",
      requiredApp: "Questa versione non è più supportata. Aggiorna per continuare a usare Happier.",
      appCheckFailed: "Non è stato possibile cercare una versione più recente.",
      appDownloadFailed: "Il download non è stato completato.",
      appInstallFailed: "Non è stato possibile installare l’aggiornamento.",
      cachedRelease: "Informazioni sulla versione in cache; non aggiornate qui",
      cachedReleaseChannel: ({ channel }: { channel: string }) => `Informazioni sulla versione ${channel} in cache; non aggiornate qui`,
      manualUpdateInterruptsSessions: "Aggiorna su questa macchina. I servizi potrebbero arrestarsi e le sessioni attive potrebbero terminare.",
      latestUnknown: "Non è stato possibile cercare una versione più recente",
      rolledBack: ({ kept, target }: { kept: string; target: string }) => `${target} non si è avviata su questa macchina, quindi resta alla ${kept}.`,
      installedByYou: "Installato da te",
      updateItYourWay: "Aggiornalo nello stesso modo in cui l’hai installato.",
      offline: "Impossibile aggiornare offline",
      skipped: ({ version }: { version: string }) => `${version} saltata`,
      checking: "Controllo…",
      failedGeneric: "L’aggiornamento non è stato completato. Riprova.",
      remoteUnsupported: "Questa macchina non può aggiornare la riga di comando da remoto. Aggiornala direttamente sulla macchina.",
      archiveExpandedByteLimit: "Il runtime scaricato supera il limite di dimensione per l’estrazione.",
      updateNotVerified: "L’aggiornamento è stato eseguito, ma la versione non è cambiata.",
      rolledBackLocal: "L’aggiornamento non è partito, quindi questo computer è tornato alla versione precedente.",
      smokeFailed: "La nuova versione non ha funzionato su questo computer, quindi non è cambiato nulla.",
      waitingReconnect: "Installato, in attesa che questa macchina si riconnetta",
      couldNotStart: ({ message }: { message: string }) => `Non è stato possibile avviare l’aggiornamento: ${message}`,
      restartsService: 'Riavvia il servizio in background; le sessioni si riconnettono.',
      alreadyCurrent: 'Già aggiornato',
      anotherUpdateRunning: 'Su questa macchina è in corso un altro aggiornamento. Riprova quando sarà terminato.',
      outcomeUnknown: 'Non è stato possibile confermare l’avvio dell’aggiornamento. Riprova per verificare.',
      othersUpToDate: ({ count }: { count: number }) => plural({ count, singular: "Altro 1 aggiornato", plural: `Altri ${count} aggiornati` }),
      waitingOffline: ({ count }: { count: number }) => plural({ count, singular: "1 aggiornamento in attesa che torni online", plural: `${count} aggiornamenti in attesa che torni online` }),
    },
    footer: "Gli aggiornamenti si installano su ogni macchina. Dopo un aggiornamento della riga di comando, Happier riavvia il servizio in background di quella macchina.",
    tray: {
      available: ({ count }: { count: number }) => `Aggiornamenti disponibili (${count})…`,
      running: "Aggiornamento…",
      ready: "Riavvia per aggiornare Happier",
      required: "Aggiornamento necessario…",
      failed: "Un aggiornamento non è stato completato…",
    },
  },

  changelog: {
    // Used by the changelog screen
    version: ({ version }: { version: number }) => `Versione ${version}`,
    noEntriesAvailable: "Nessuna voce di changelog disponibile.",
  },

  releaseNotes: {
    viewFullChangelog: "Vedi tutte le note di rilascio",
    mediaUnavailable: "Contenuto multimediale non disponibile",
    storyDeck: {
      dragToDismiss: "Trascina per chiudere",
      letsGo: "Andiamo!",
      slideAnnouncement: ({ title, current, total }: { title: string; current: number; total: number }) => `${title} - ${current} / ${total}`,
    },
    defaultTitle: "Novità",
    onboardingShowcase: {
                "title": "Benvenuto in Happier",
                "subtitle": "I tuoi agenti IA, ovunque lavori.",
                "cards": {
                    "welcome": {
                        "title": "Benvenuto in Happier",
                        "everywhereTitle": "I tuoi agenti IA, ovunque lavori",
                        "everywhereBody": "Claude Code, Codex, OpenCode, Pi e molto altro: su telefono, tablet, browser o desktop.",
                        "cockpitTitle": "Il tuo cockpit mobile",
                        "cockpitBody": "Chat, file, Git, editor, terminale. Tutto ciò che ti serve per costruire e pubblicare il tuo prossimo progetto, a portata di mano.",
                        "existingTitle": "Sessioni esistenti, già disponibili",
                        "existingBody": "Qualsiasi sessione Claude, Codex o OpenCode in esecuzione sulla tua macchina, aprila in Happier in tempo reale.",
                        "voiceTitle": "Un assistente vocale con cui ragionare",
                        "voiceBody": "Chiedi cosa stanno facendo i tuoi agenti, approva richieste di permesso e invia messaggi. A mani libere.",
                        "reviewTitle": "Rivedi diff e lascia commenti",
                        "reviewBody": "Segna righe specifiche in file o diff, scegli quali note inviare e passale direttamente a un agente.",
                        "subagentsTitle": "Subagenti cross-provider",
                        "subagentsBody": "Avvia subagenti Codex da una sessione Claude. Dividi il lavoro tra agenti. Instrada messaggi tra sessioni.",
                        "tuisTitle": "Usa le tue TUI preferite",
                        "tuisBody": "Esegui Claude Code, Codex o OpenCode nella loro interfaccia terminale nativa. Happier la cattura e la sincronizza su ogni dispositivo.",
                        "inboxTitle": "Una inbox. Ogni sessione.",
                        "inboxBody": "Tutte le approvazioni pendenti, richieste di permesso e sessioni pronte per la revisione, da ogni macchina, in un unico posto.",
                        "mcpTitle": "Una configurazione MCP. Ogni provider.",
                        "mcpBody": "Definisci i server MCP una sola volta. Funzionano su tutti i backend, inclusi i provider che non supportano MCP nativamente.",
                        "controlTitle": "Accoda, guida, biforca, ripristina",
                        "controlBody": "Accoda messaggi mentre l’agente è occupato. Guida un turno in corso. Biforca da qualsiasi messaggio. Annulla se serve.",
                        "automationsTitle": "Automazioni",
                        "automationsBody": "Pianifica sessioni ricorrenti per monitorare PR, controllare issue o eseguire qualsiasi attività a intervalli regolari.",
                        "accountsTitle": "Account multipli e monitoraggio quote",
                        "accountsBody": "Collega più account Claude o OpenAI: personale, lavoro, team. Monitora l’uso di ciascuno direttamente nell’app.",
                        "promptsTitle": "Prompt, skill e profili",
                        "promptsBody": "Prompt riutilizzabili, bundle di skill e profili backend, sincronizzati su ogni sessione e dispositivo.",
                        "privacyTitle": "Open-source. Crittografato end-to-end. Self-hostable.",
                        "privacyBody": "Le tue sessioni restano private. Il codice è aperto. Fai self-hosting con un solo comando.",
                        "petsTitle": "Scopri Pets",
                        "petsBody": "Un piccolo compagno per le sessioni lunghe. Utile? Forse. Affascinante? Sicuro."
                    },
                    "anywhere": {
                        "title": "Inizia ovunque. Continua dappertutto.",
                        "wideTitle": "Inizia ovunque.\nContinua dappertutto.",
                        "body": "Avvia una sessione da qualsiasi posto. Seguila in tempo reale, invia messaggi e approva permessi da telefono, browser o desktop.",
                        "alt": "Abstract placeholder image for cross-device agent sessions."
                    },
                    "terminalTuis": {
                        "title": "Ami il terminale? Anche noi!",
                        "wideTitle": "Ami il terminale?\nAnche noi!",
                        "body": "Esegui Claude Code, Codex o OpenCode nella loro interfaccia terminale nativa. Segui, invia messaggi e approva permessi dal telefono.",
                        "alt": "Abstract placeholder image for terminal UI syncing."
                    },
                    "cockpit": {
                        "title": "Tutto ciò che ti serve. A un tap.",
                        "wideTitle": "Tutto ciò che ti serve.\nA un tap",
                        "body": "Chat, file, Git, editor, terminale. Interagisci con l’agente, sfoglia e modifica file, rivedi diff, gestisci branch Git, apri PR e apri un terminale live.",
                        "alt": "Abstract placeholder image for the mobile cockpit."
                    },
                    "existingSessions": {
                        "title": "Sessioni Claude, Codex, OpenCode? Già presenti.",
                        "body": "Sfoglia qualsiasi sessione Claude, Codex o OpenCode, in esecuzione o meno.",
                        "alt": "Abstract placeholder image for existing provider sessions."
                    },
                    "voiceAssistant": {
                        "title": "Un collega con cui parlare",
                        "wideTitle": "Assistente vocale: un collega con cui parlare",
                        "body": "L’assistente vocale monitora tutte le sessioni in esecuzione. Ragiona sui prossimi cambiamenti, approva permessi e molto altro, a mani libere.",
                        "alt": "Abstract placeholder image for the voice assistant."
                    },
                    "reviewComments": {
                        "title": "Rivedi codice e lascia commenti",
                        "body": "Sfoglia modifiche e diff del tuo agente. Segna le righe esatte che vuoi trattare. Inviale a un agente nella sessione corrente o in una nuova.",
                        "alt": "Abstract placeholder image for review comments."
                    },
                    "subagents": {
                        "title": "Una sessione, subagenti multi-provider",
                        "body": "Avvia Codex, Claude o qualsiasi altro subagente in qualunque sessione. Usa la forza di ciascuno e falli lavorare tutti insieme nella stessa sessione.",
                        "alt": "Abstract placeholder image for cross-provider subagents."
                    },
                    "inbox": {
                        "title": "Non perdere più il filo",
                        "body": "Hai 10 sessioni aperte e perdi di vista cosa richiede attenzione? La inbox mostra tutta l’attività, da ogni sessione e macchina.",
                        "alt": "Abstract placeholder image for the global inbox."
                    },
                    "mcp": {
                        "title": "Una configurazione. Ogni provider.",
                        "wideTitle": "Una configurazione.\nOgni provider.",
                        "body": "Definisci gli MCP una sola volta in Happier e funzionano su tutti i backend, anche quelli che non supportano MCP nativamente. Gestisci skill, prompt e altro!",
                        "alt": "Abstract placeholder image for shared MCP configuration."
                    },
                    "queue": {
                        "title": "Accoda, guida, biforca, ripristina",
                        "body": "Accoda messaggi mentre l’agente è occupato. Guida una sessione in corso. Biforca da qualsiasi messaggio. Ripristina se qualcosa va storto.",
                        "alt": "Abstract placeholder image for session control tools."
                    },
                    "automations": {
                        "title": "Il tuo agente, programmato",
                        "body": "Pianifica sessioni ricorrenti per monitorare pull request, controllare issue o eseguire qualsiasi attività a intervalli regolari.",
                        "alt": "Abstract placeholder image for scheduled agent automations."
                    },
                    "accounts": {
                        "title": "Account multipli e monitoraggio quote",
                        "body": "Collega più account OpenAI o Claude. Monitora uso e quote direttamente nell’app.",
                        "alt": "Abstract placeholder image for connected accounts and quotas."
                    },
                    "privacy": {
                        "title": "Open-source. Crittografato end-to-end.",
                        "wideTitle": "Open-source.\nCrittografato end-to-end.",
                        "body": "Codice, prompt e contenuti di sessione vengono crittografati sul dispositivo prima di raggiungere qualsiasi server. Privato per design. Aperto per default.",
                        "alt": "Abstract placeholder image for privacy and self-hosting."
                    },
                    "pets": {
                        "title": "Non sentirti mai solo. Scopri Pets.",
                        "wideTitle": "Non sentirti mai solo.\nScopri Pets.",
                        "body": "Un piccolo compagno che ti aiuta a restare sul pezzo tra le sessioni. Utile? Forse. Affascinante? Sicuro.",
                        "alt": "Abstract placeholder image for Pets."
                    }
                }
            },
  },

  terminal: {
    // Used by terminal connection screens
    webBrowserRequired: "Browser web richiesto",
    webBrowserRequiredDescription:
      "I link di connessione del terminale possono essere aperti solo in un browser web per motivi di sicurezza. Usa lo scanner QR o apri questo link su un computer.",
    processingConnection: "Elaborazione connessione...",
    invalidConnectionLink: "Link di connessione non valido",
    invalidConnectionLinkDescription:
      "Il link di connessione è mancante o non valido. Controlla l'URL e riprova.",
    connectTerminal: "Connetti terminale",
    terminalRequestDescription:
      "Un terminale richiede di connettersi al tuo account Happier Coder. Questo consentirà al terminale di inviare e ricevere messaggi in modo sicuro.",
    connectionDetails: "Dettagli connessione",
    publicKey: "Chiave pubblica",
    encryption: "Cifratura",
    endToEndEncrypted: "Crittografia end-to-end",
    acceptConnection: "Accetta connessione",
    connecting: "Connessione...",
    reject: "Rifiuta",
    security: "Sicurezza",
    securityFooter:
      "Questo link di connessione è stato elaborato in modo sicuro nel tuo browser e non è mai stato inviato a nessun server. I tuoi dati privati rimarranno sicuri e solo tu potrai decifrare i messaggi.",
    securityFooterDevice:
      "Questa connessione è stata elaborata in modo sicuro sul tuo dispositivo e non è mai stata inviata a nessun server. I tuoi dati privati rimarranno sicuri e solo tu potrai decifrare i messaggi.",
    clientSideProcessing: "Elaborazione lato client",
    linkProcessedLocally: "Link elaborato localmente nel browser",
    linkProcessedOnDevice: "Link elaborato localmente sul dispositivo",
    switchServerToConnectTerminal: ({ serverUrl }: { serverUrl: string }) =>
      `Questa connessione è per ${serverUrl}. Vuoi cambiare server e continuare?`,
  },

  terminalEmbedded: {
    dockMenuA11y: "Aggancia terminale",
    settings: {
      locationTitle: "Posizione del terminale incorporato",
    },
    quickKeys: {
      esc: "ESC",
      tab: "TAB",
      ctrlC: "Ctrl + C",
      ctrlD: "Ctrl + D",
      enter: "Invio",
    },
    location: {
      sidebar: "Barra laterale",
      details: "Pannello dettagli",
      bottom: "Pannello inferiore",
    },
    errors: {
      missingMachineTarget: "Questa sessione non ha una macchina di destinazione.",
      rpcTargetUnavailable: "RPC della macchina non disponibile per questa macchina.",
      machineUnreachable: "La macchina non è raggiungibile.",
      disabled: "Il supporto terminale è disabilitato nella configurazione del daemon. Abilitalo e riavvia il daemon.",
      disabledLocally: "Il terminale integrato è disattivato in questa app. Se l’opzione è disponibile, attivalo in Impostazioni → Funzionalità.",
      disabledOnServer: "Il terminale integrato non è disponibile su questo server. Chiedi a chi lo gestisce di verificare che sia supportato e attivo.",
      disabledUnavailable: "Il terminale integrato non è disponibile qui.",
      notFound: "Sessione terminale non trovata. Prova a riavviare.",
      cwdDenied: "Il daemon non ha il permesso di usare questa directory di lavoro.",
      spawnFailed: "Impossibile avviare il processo del terminale.",
      invalidRequest: "Richiesta terminale non valida.",
      busy: "Il terminale è occupato. Riprova.",
    },
  },

  modals: {
    // Used across connect flows and settings
    authenticateTerminal: "Autentica terminale",
    pasteUrlFromTerminal: "Incolla l'URL di autenticazione dal terminale",
    deviceLinkedSuccessfully: "Dispositivo collegato con successo",
    terminalConnectedSuccessfully: "Terminale collegato con successo",
    terminalAlreadyConnected: "Connessione già utilizzata",
    terminalConnectionAlreadyUsedDescription: "Questo collegamento è già stato utilizzato da un altro dispositivo. Per collegare più dispositivi allo stesso terminale, disconnetti e accedi allo stesso account su tutti i dispositivi.",
    authRequestExpired: "Connessione scaduta",
    authRequestExpiredDescription: "Questo collegamento è scaduto. Genera un nuovo collegamento dal tuo terminale.",
    pleaseSignInFirst: "Please sign in (or create an account) first.",
    invalidAuthUrl: "URL di autenticazione non valido",
    microphoneAccessRequiredTitle: "Accesso al microfono richiesto",
    microphoneAccessRequiredRequestPermission:
      "Happier ha bisogno dell’accesso al microfono per la chat vocale. Concedi il permesso quando richiesto.",
    microphoneAccessRequiredEnableInSettings:
      "Happier ha bisogno dell’accesso al microfono per la chat vocale. Abilita l’accesso al microfono nelle impostazioni del dispositivo.",
    microphoneAccessRequiredBrowserInstructions:
      "Consenti l’accesso al microfono nelle impostazioni del browser. Potrebbe essere necessario fare clic sull’icona del lucchetto nella barra degli indirizzi e abilitare il permesso del microfono per questo sito.",
    openSettings: "Apri impostazioni",
    developerMode: "Modalità sviluppatore",
    developerModeEnabled: "Modalità sviluppatore attivata",
    developerModeDisabled: "Modalità sviluppatore disattivata",
    disconnectGithub: "Disconnetti GitHub",
    disconnectGithubConfirm:
      "La disconnessione disattiva Amici e la condivisione tra amici finché non ti ricolleghi.",
    disconnectService: ({ service }: { service: string }) =>
      `Disconnetti ${service}`,
    disconnectServiceConfirm: ({ service }: { service: string }) =>
      `Sei sicuro di voler disconnettere ${service} dal tuo account?`,
    disconnect: "Disconnetti",
    failedToConnectTerminal: "Impossibile connettere il terminale",
    cameraPermissionsRequiredToConnectTerminal:
      "Sono necessarie le autorizzazioni della fotocamera per connettere il terminale",
    failedToLinkDevice: "Impossibile collegare il dispositivo",
    deviceLinkRequestNotFound: "Non è stata trovata alcuna richiesta di collegamento in attesa su questo relay. Verifica che entrambi i dispositivi usino lo stesso relay, poi genera un nuovo codice QR.",
    cameraPermissionsRequiredToScanQr:
      "Sono necessarie le autorizzazioni della fotocamera per scansionare i codici QR",
    qrScannerUnavailable:
      "Impossibile aprire lo scanner QR. Riprova o inserisci l’URL manualmente.",
  },

    navigation: {
        sessionDocumentTitle: ({ name }: { name: string }) => `Happier - ${name}`,
      // Navigation titles and screen headers
      connectTerminal: "Connetti terminale",
      linkNewDevice: "Collega nuovo dispositivo",
      restoreWithSecretKey: "Ripristina con chiave segreta",
      whatsNew: "Novità",
      friends: "Amici",
      automations: "Automazioni",
      automation: "Automazione",
      newAutomation: "Nuova automazione",
      sourceControl: "Controllo di versione",
      developerTools: "Strumenti sviluppatore",
      listComponentsDemo: "Demo componenti lista",
      typography: "Tipografia",
      colors: "Colori",
      toolViewsDemo: "Demo viste strumenti",
      maskedProgress: "Progresso mascherato",
      shimmerViewDemo: "Demo effetto shimmer",
      multiTextInput: "Input testo multiplo",
      connectClaude: "Connetti a Claude",
      zenNewTask: "Nuovo compito",
      zenTaskDetails: "Dettagli compito",
    },

  welcome: {
    // Main welcome screen for unauthenticated users
    title: "Client mobile di Codex e Claude Code",
    subtitle:
      "Crittografia end-to-end predefinita, con ripristino dell'account sugli altri tuoi dispositivi.",
    createAccount: "Crea account",
    chooseEncryptionTitle: "Scegli la crittografia",
    chooseEncryptionBody: "Questo server supporta account crittografati e non crittografati. Scegli come vuoi archiviare i dati del tuo account.",
    chooseEncryptionEncrypted: "Continua con crittografia end‑to‑end",
    chooseEncryptionPlain: "Continua senza crittografia",
    signUpWithProvider: ({ provider }: { provider: string }) =>
      `Continua con ${provider}`,
    signInWithCertificate: "Accedi con certificato",
    linkOrRestoreAccount: "Collega o ripristina account",
    loginWithMobileApp: "Accedi con l'app mobile",
    serverUnavailableTitle: "Impossibile raggiungere il Relay",
    serverUnavailableBody: ({ serverUrl }: { serverUrl: string }) =>
      `Non riusciamo a connetterci a ${serverUrl}. Riprova o scegli un altro Relay per continuare.`,
    serverIncompatibleTitle: "Relay non supportato",
    serverIncompatibleBody: ({ serverUrl }: { serverUrl: string }) =>
      `Il Relay su ${serverUrl} ha restituito una risposta inattesa. Aggiorna quel Relay o scegli un altro Relay per continuare.`,

    // Unified onboarding redesign — BrandPanel (left pane / mobile hero)
    brandTaglineLine1: "Inizia ovunque.",
    brandTaglineLine2: "Continua dappertutto.",
    brandSubTagline: "Un centro di controllo per ogni agente di codifica — su ogni dispositivo che possiedi.",
    brandTrustStrip: "CRITTOGRAFIA END-TO-END · OPEN SOURCE · SELF-HOSTABLE",
    providerMarkRowAccessibilityLabel: "Agenti di codifica IA supportati",

    // Unified onboarding redesign — welcome decision (right pane)
    welcomeQuestionTitle: "Benvenuto.",
    welcomeQuestionSubtitle: "È la prima volta qui?",
    welcomeQuestionBody: "Happier è il centro di controllo dei tuoi agenti di codifica IA. Nessuna email richiesta. Il tuo account è una chiave privata, generata su questo dispositivo.",

    welcomePrimaryButton: "Prima volta qui — iniziamo",
    welcomePrimarySubtitle: "Un tocco. Niente moduli. La tua chiave vive qui.",

    welcomeSecondaryButton: "Accedi — uso già Happier",
    welcomeSecondarySubtitle: "Scansiona un codice QR o inserisci la tua chiave segreta",

    // Unified onboarding redesign — returning-user copy variants.
    // Shown when localSettings.hasCompletedAuthOnce === true, i.e. the
    // user has already created an account or signed in at least once on
    // this device. A returning user gets a warmer, more personal welcome
    // than "First time here?".
    //
    // useReturningGreeting() picks ONE title and ONE subtitle from these
    // pools at random — per-mount, locked via useRef so it doesn't change
    // mid-render. Titles and subtitles are picked independently, so any
    // (4 × 3) = 12 combinations are possible. The intent is to make the
    // returning experience feel alive rather than canned.
    //
    // The title pool is "welcome"-style (greeting). Aim: fits on one
    // line at 44px on a ~370px wide pane. The subtitle pool is
    // "let's go"-style (inviting question or call-to-action). Aim: fits
    // on one or two lines at 44px.
    welcomeReturningTitle1: "Bentornato.",
    welcomeReturningTitle2: "Che bello vederti.",
    welcomeReturningTitle3: "Che bello averti qui.",
    welcomeReturningTitle4: "Bentornato a casa.",
    welcomeReturningSubtitle1: "Riprendiamo da dove eravamo.",
    welcomeReturningSubtitle2: "Pronto a iniziare?",
    welcomeReturningSubtitle3: "Cosa costruiamo oggi?",

    // Returning-user buttons. For returning users we invert the visual
    // hierarchy: Login becomes the filled primary action (probability of
    // intent is high), Start fresh becomes the bordered secondary action.
    // "I already use Happier" is dropped from the login button title for
    // returning users because — they obviously do already use Happier.
    welcomeReturningLoginButton: "Accedi — riprendiamo da dove eravamo",
    welcomeReturningStartFreshButton: "Ricomincia da capo — crea un nuovo account",
    welcomeReturningStartFreshSubtitle: "Genera una nuova chiave su questo dispositivo.",

    // Welcome step footer links
    welcomeFooterRelay: "Self-hosting?",
    welcomeFooterRelayAction: "Usa il tuo Relay",
    // Shown in place of welcomeFooterRelay when the active server is a
    // custom (non-Happier-Cloud) relay. The action below the label is the
    // relay's host (optionally with :port) followed by a small pencil
    // icon so the user can tap to edit. Long hostnames are truncated with
    // a tail-ellipsis to avoid colliding with the right-side Docs group.
    welcomeFooterRelayActiveLabel: "Il tuo relay:",
    welcomeFooterRelayEditAccessibility: "Cambia relay",
    welcomeFooterDocs: "Hai bisogno di aiuto?",
    welcomeFooterDocsAction: "Documentazione",
    welcomeFooterGithubLabel: "Repository GitHub",
    welcomeFooterDiscordLabel: "Community Discord",

    // Mobile brand hero CTA
    brandHeroGetStarted: "Inizia",
  },

      sessionGettingStarted: {

          title: {

              connectMachine: 'Configura questo computer',

              startDaemon: 'Riconnetti questo computer',

              createSession: 'Crea una sessione',

              selectSession: 'Seleziona una sessione',

              loading: 'Caricamento…',

          },
        cliFollowUpTitle: 'Alternativa dal terminale (facoltativa)',
        manualDisclosure: {
            show: 'Mostra i passaggi manuali del terminale',
            hide: 'Nascondi i passaggi manuali del terminale',
        },

          subtitle: {

              connectMachine: ({ targetLabel }: { targetLabel: string }) =>

                  `Usa il flusso di configurazione desktop per connettere questo computer a ${targetLabel}. Apri i passaggi manuali solo se preferisci la via del terminale.`,

              startDaemon: ({ targetLabel }: { targetLabel: string }) =>

                  `Usa il flusso di configurazione desktop per riconnettere il servizio in background di ${targetLabel}. Apri i passaggi manuali solo se sei già su quel computer.`,
              connectMachineElsewhere: ({ targetLabel }: { targetLabel: string }) => `Apri Happier sul computer che vuoi connettere a ${targetLabel}, oppure esegui lì i passaggi da terminale qui sotto.`,
              startDaemonElsewhere: ({ targetLabel }: { targetLabel: string }) => `Apri Happier su quel computer per ricollegare il suo servizio in background a ${targetLabel}, oppure esegui lì i passaggi da terminale qui sotto.`,

              createSession: 'Avvia una nuova sessione con il pulsante + o dal tuo terminale.',

              selectSession: 'Scegli una sessione dalla barra laterale per vederla qui.',

              loading: 'Recupero di macchine e sessioni in corso…',

          },

          steps: {

              openSetup: {

                  title: 'Usa il flusso di configurazione desktop',

                  description: 'È il percorso consigliato. Configura il Relay, installa il servizio in background e mantiene il resto della configurazione nell’app.',

              },

              startDaemonOpenSetup: {

                  description: 'Usa il flusso di configurazione desktop per riconnettere o riparare il servizio in background su questo computer prima di passare ai comandi del terminale.',

              },

              installCli: {

                  title: 'Installa la CLI',

                  description: 'Esegui questo una sola volta sulla macchina che vuoi connettere.',

                  copyLabel: 'Comando di installazione',

              },

              serverSetup: {

                  title: 'Imposta il Relay attivo',

                  description: 'È un’operazione una tantum, così i comandi successivi useranno il Relay corretto.',

                  copyLabel: 'Configurazione Relay',

              },

              authLogin: {

                  title: 'Accedi',

                  description: 'Mostra un QR / link per collegare il tuo terminale al tuo account.',

                  copyLabel: 'Accesso autenticazione',

              },

              daemonInstall: {

                  title: 'Installa il servizio in background (consigliato)',

                  description: 'Mantiene Happier pronto in background per avvii remoti.',

                  copyLabel: 'Installazione daemon',

              },

              startDaemonInstall: {

                  description: 'Installa un servizio utente sempre attivo e lo avvia.',

              },

              daemonStart: {

                  title: 'Avvia il servizio in background una volta',

                  description: 'Usalo se ti serve solo in esecuzione adesso.',

                  copyLabel: 'Avvio daemon',

              },

              createSession: {

                  title: 'Crea una sessione',

                  description: 'Usa il pulsante + nell’app oppure esegui una di queste opzioni dal terminale.',

                  copyLabel: 'Crea sessione',

              },

              startSession: {

                  title: 'Avvia una sessione dal tuo computer',

                  description: 'Oppure usa il pulsante + nell’app.',

                  copyLabel: 'Avvia sessione',

              },

          },

      },


    setupSurface: {
        acquisitionResolvingReleaseStatus: "Ricerca della versione della riga di comando di Happier.",
        acquisitionDownloadingStatus: "Download della riga di comando di Happier.",
        acquisitionVerifyingStatus: "Verifica del download.",
        acquisitionUnpackingStatus: "Decompressione della riga di comando di Happier.",
        acquisitionInstallingStatus: "Installazione della riga di comando di Happier.",
        acquisitionFinalizingStatus: "Completamento dell’installazione della riga di comando.",
        acquisitionCheckingCliStatus: "Controllo della riga di comando di Happier.",
        acquisitionCheckingDaemonStatus: "Controllo del servizio in background.",
        acquisitionReleaseFailed: "Happier non ha trovato la versione della riga di comando. Riprova.",
        acquisitionDownloadFailed: "Il download della riga di comando non è stato completato. Riprova.",
        acquisitionVerificationFailed: "Happier non ha potuto verificare il download. Riprova.",
        acquisitionInstallFailed: "L’installazione della riga di comando non è stata completata. Riprova.",
        acquisitionDownloadBytes: ({ received }: { received: string }) => `${received} scaricati`,
        acquisitionDownloadBytesTotal: ({ received, total }: { received: string; total: string }) => `${received} di ${total} scaricati`,
    checkingTitle: 'Controllo di questo computer',
    checkingStatus: ({ relay }: { relay: string }) => `Stiamo guardando cosa ha già questo computer per ${relay}.`,
    workingTitle: 'Configurazione di questo computer',
    movingTitle: ({ relay }: { relay: string }) => `Spostamento di questo computer su ${relay}`,
    stagePrepareStatus: 'Preparazione della riga di comando di Happier su questo computer.',
    stageConnectStatus: ({ relay }: { relay: string }) => `Connessione di questo computer a ${relay}. Non devi fare nulla.`,
    stageConnectStatusAs: ({ relay, account }: { relay: string; account: string }) => `Connessione di questo computer a ${relay} come ${account}. Non devi fare nulla.`,
    stageServiceStatus: 'Installazione del servizio in background che mantiene raggiungibili le tue sessioni.',
    stageServiceStartStatus: 'Avvio del servizio in background che mantiene raggiungibili le tue sessioni.',
    stageServiceRestartStatus: 'Riavvio del servizio in background con le nuove impostazioni.',
    stageVerifyStatus: ({ relay }: { relay: string }) => `Verifica che questo computer risponda su ${relay}.`,
    blockedTitle: 'Configurazione interrotta',
    blockedStatusFallback: 'La configurazione non è riuscita a completarsi. Il tuo account e le tue sessioni sono intatti.',
    blockedServiceConflictStatus: 'Prima bisogna risolvere un altro servizio in background su questo computer. È rimasto com’era: apri Dettagli per vedere quale.',
    blockedServiceManagerUnavailableStatus: 'Happier non può configurare il servizio in background su questo computer. Apri Dettagli per ricevere aiuto o continua con le altre macchine.',
    blockedConsentDeclinedStatus: 'La configurazione si è fermata. Il servizio in background già presente è rimasto esattamente com’era.',
    blockedAccountKeptStatus: 'La configurazione si è interrotta. Questo computer resta collegato all’account con cui ha effettuato l’accesso.',
    blockedAccountChangedStatus: 'Questo computer ha effettuato l’accesso a un altro account durante la configurazione, che si è quindi interrotta prima dell’abbinamento. Riprova.',
    blockedPairingDeclinedStatus: 'Questo computer non è stato approvato per la connessione. Il tuo account e le tue sessioni sono intatti.',
    blockedPairingIncompleteStatus: 'La connessione di questo computer non è stata completata.',
    blockedCliOutdatedStatus: 'La riga di comando di Happier su questo computer è più vecchia di quanto serva alla configurazione. Aggiorna Happier e riprova.',
    blockedCliChannelOutdatedStatus: ({ channel }: { channel: string }) => `Questo computer usa la CLI ${channel}, più vecchia di quanto serva a questa app.`,
    blockedCliChannelOutdatedVersionStatus: ({ channel, version }: { channel: string; version: string }) => `Questo computer usa la CLI ${channel}. La sua versione più recente, ${version}, è più vecchia di quanto serva a questa app.`,
    blockedCliUnresponsiveStatus: 'La riga di comando di Happier ha smesso di rispondere.',
        blockedCliUnavailableStatus: "Happier non ha potuto avviare la sua riga di comando su questo computer.",
    blockedCliFailedStatus: 'Happier non è riuscito a finire di leggere la configurazione di questo computer.',
    blockedStepStatus: ({ step }: { step: string }) => `Impossibile completare: ${step}`,
    unreachableStatus: ({ relay }: { relay: string }) => `Questo computer non risponde ancora su ${relay}.`,
    notConvergedStatus: ({ relay }: { relay: string }) => `Il servizio in background di questo computer non ha ancora finito di avviarsi per ${relay}.`,
    canceledTitle: 'Configurazione annullata',
    canceledStatus: 'Non è rimasto nulla a metà. Rieseguendo la configurazione si riparte da qui.',
    stepOfTotal: ({ step, total }: { step: number; total: number }) => `Passo ${step} di ${total}`,
    hideDetails: 'Nascondi i dettagli',
    consentTitle: 'Sostituire il servizio in background di questo computer?',
    consentBodyFallback: 'Su questo computer esiste già un servizio in background di Happier non gestito da questa app.',
    consentServicesList: ({ services }: { services: string }) => `Servizi interessati: ${services}`,
    consentConfirm: 'Sostituiscilo',
    consentKeep: 'Mantieni il servizio esistente',
    relayMoveTitle: 'Spostare il servizio in background su questo Relay?',
    relayMoveBody: ({ relay }: { relay: string }) => `Il servizio in background di questo computer \u00e8 su un altro Relay. Spostarlo su ${relay}?`,
    relayMoveConfirm: 'Spostalo',
    relayMoveKeep: 'Lascialo com’è',
    relayMoveAlways: 'Sposta sempre',
    relayConnectToo: ({ relay }: { relay: string }) => `Collega anche a ${relay}`,
    relayMoveBodyFromTo: ({ from, to }: { from: string; to: string }) => `Il servizio in background di questo computer è connesso a ${from}. Spostarlo su ${to}? Smetterà di rispondere su ${from}.`,
    accountMoveTitle: ({ account }: { account: string }) => `Passare questo computer a ${account}?`,
    accountMoveBody: ({ from, to, relay }: { from: string; to: string; relay: string }) => `Questo computer ha effettuato l’accesso a ${relay} come ${from}. Dopo il passaggio a ${to}, ${from} non raggiungerà più questo computer.`,
    accountMoveBodyAcrossRelays: ({ from, fromRelay, to, toRelay }: { from: string; fromRelay: string; to: string; toRelay: string }) => `Questo computer ha effettuato l’accesso a ${fromRelay} come ${from}. Dopo il passaggio a ${to} su ${toRelay}, ${from} non raggiungerà più questo computer.`,
    accountMoveConfirm: 'Passa',
    consentTakeoverTitle: 'Lasciare che Happier gestisca qui il servizio in background?',
    consentTakeoverConfirm: 'Subentra',
    continueWithoutAction: 'Continua senza questo computer',
    updateCliAction: 'Aggiorna',
    cliChoiceTitle: ({ version }: { version: string }) => `La CLI di Happier ${version} è già installata`,
    cliChoiceTitleUnknownVersion: 'La CLI di Happier è già installata',
    cliChoiceBody: ({ path }: { path: string }) => `Si trova in ${path}. Happier può installare una propria copia, tenerla aggiornata e metterla per prima nel PATH, oppure puoi continuare a usare questa.`,
    cliChoiceBodyOutdated: ({ path }: { path: string }) => `Si trova in ${path} ed è troppo vecchia per la configurazione. Happier può installare una propria copia aggiornata e metterla per prima nel PATH, oppure puoi tenere la tua e aggiornarla tu.`,
    cliChoiceTitleMissing: 'La tua CLI di Happier non è più installata',
    cliChoiceBodyMissing: ({ path }: { path: string }) => `Avevi scelto di tenere quella in ${path}, ma non c’è più. Happier può installare una propria copia e tenerla aggiornata, oppure puoi reinstallare la tua e continuare a usarla.`,
    cliChoiceBodyKeepBlocked: ({ path, link }: { path: string; link: string }) => `Si trova in ${path}, ma i nuovi terminali eseguono prima la CLI di Happier tramite ${link}, che Happier non ha aggiunto. Lascia che la gestisca Happier, oppure rimuovi ${link} e riavvia la configurazione per tenere la tua.`,
    cliChoiceNotNow: 'Non ora',
    cliChoiceManage: 'Lascia che la gestisca Happier',
    cliChoiceKeep: 'Tieni la mia',
    blockedCliChoiceStatus: 'La configurazione si è fermata prima di modificare qualcosa. Scegli chi gestisce la riga di comando per continuare.',
    blockedCliOwnOutdatedStatus: ({ command }: { command: string }) => `La tua riga di comando è troppo vecchia per la configurazione. Aggiornala con ${command}`,
    blockedCliOwnOutdatedUnknownStatus: 'La tua riga di comando è troppo vecchia per la configurazione. Aggiornala dove l’hai installata.',
    blockedCliOwnMissingStatus: 'La riga di comando che hai tenuto non è più installata. Reinstallala oppure lascia che sia Happier a gestire la riga di comando.',
    cliTrustTitle: 'Approvare questa riga di comando?',
    cliTrustBody: ({ command }: { command: string }) => `Happier non ha installato la riga di comando in ${command}. Approvarla le consente di leggere e scrivere le sessioni di questo account. Approva solo quella che hai messo tu.`,
    cliTrustBodyUnknownCommand: 'Happier non ha installato questa riga di comando. Approvarla le consente di leggere e scrivere le sessioni di questo account. Approva solo quella che hai messo tu.',
    cliTrustApprove: 'Approva',
  },

  setupOnboarding: {
          screenTitle: 'Configura questo computer',
          webDesktopOnlyTitle: 'È richiesta l’app desktop',
          webDesktopOnlyBody: 'Apri l’app desktop per configurare questo computer. L’app web può mostrare lo stato, ma non può installare o configurare il servizio in background.',
          preAuthTitle: 'Scegli il tuo Relay prima di accedere',
          preAuthBody: 'Scegli il Relay che vuoi usare su questo computer prima di creare, ripristinare o accedere a un account.',
          preAuthContinueHint: 'Quando continui, Happier ti riporterà all’accesso sul Relay selezionato e poi tornerà qui per completare la configurazione.',
    currentRelayTitle: 'Relay selezionato',
    currentRelayDescription: ({ relayUrl }: { relayUrl: string }) => `Relay selezionato: ${relayUrl}`,
    savedRelaysTitle: 'Relay salvati',
    customRelayUrlLabel: 'URL del Relay',
    relayNameLabel: 'Nome del Relay',
    addAndUseRelay: 'Aggiungi Relay',
    changeRelayAction: 'Usa un URL Relay diverso',
          continueToAuth: 'Continua con il Relay selezionato',
          continueWithLocalRelayAction: 'Usa questo Relay locale e continua',
    postAuthTitle: 'Termina la configurazione di questo computer',
    postAuthBody: 'Hai effettuato l’accesso. Continua con il flusso di configurazione locale per rendere questo computer pronto per il Relay selezionato.',
    controlPanelTitle: 'Riepilogo della prontezza',
    activeRelaySummaryTitle: 'Relay attivo',
    resumeIntentTitle: 'Continua la configurazione su questo computer',
          resumeIntentBody: 'Accedi o crea un account per continuare a configurare questo computer per il Relay selezionato.',
    openSetupAction: 'Configura questo computer',
      },

  review: {
    // Used by utils/requestReview.ts
    enjoyingApp: "Ti piace l'app?",
    feedbackPrompt: "Ci piacerebbe ricevere il tuo feedback!",
    yesILoveIt: "Sì, mi piace!",
    notReally: "Non proprio",
  },

	  items: {
	    // Used by Item component for copy toast
	    copiedToClipboard: ({ label }: { label: string }) =>
	      `${label} copiato negli appunti`,
	    failedToCopyToClipboard: "Impossibile copiare negli appunti",
	  },

     machine: {
    launchNewSessionInDirectory: "Avvia nuova sessione nella directory",
    offlineUnableToSpawn: "Avvio disabilitato quando la macchina è offline",
    offlineHelp:
      "• Assicurati che il tuo computer sia online\n• Esegui `happier daemon status` per diagnosticare\n• Stai usando l'ultima versione della CLI? Esegui `happier self update`",
    customPathPlaceholder: "Inserisci un percorso personalizzato",
    tools: {
      title: "Strumenti",
      installablesTitle: "Installabili",
      installablesSubtitle:
        "Gestisci gli strumenti installabili per questa macchina.",
    },
    installables: {
      screenTitle: "Installabili",
      aboutGroupTitle: "Info",
      aboutSubtitle:
        "Gestisci gli strumenti che Happier può installare e mantenere aggiornati su questa macchina.",
      experimentalGroupTitle: ({ title }: { title: string }) =>
        `${title} (sperimentale)`,
      autoInstallTitle: "Auto‑installa quando necessario",
      autoInstallSubtitle:
        "Installa in background quando richiesto per un backend selezionato (best effort).",
      autoUpdateTitle: "Auto‑aggiornamento",
      autoUpdatePromptTitle: "Auto‑aggiornamento",
      autoUpdatePromptBody:
        "Scegli come Happier deve gestire gli aggiornamenti per questo installabile.",
      autoUpdateModes: {
        off: "Disattivato",
        notify: "Notifica",
        auto: "Automatico",
      },
    },
    daemon: "Demone",
    status: "Stato",
    daemonStatus: {
      unknown: "Sconosciuto",
      stopped: "Arrestato",
      likelyAlive: "Probabilmente attivo",
    },
    thisComputer: {
        notSetUp: 'Questo computer non è ancora configurato.',
        connectedAs: ({ relay, account }: { relay: string; account: string }) => `Connesso a ${relay} come ${account}.`,
        cliTitle: 'Riga di comando',
        cliManaged: ({ version }: { version: string }) => `Happier ${version}, installato da questa app`,
        cliManagedOnChannel: ({ channel, version }: { channel: string; version: string }) => `CLI ${channel} ${version}, installato da questa app`,
        cliChoiceManaged: 'Gestita da Happier',
        cliChoiceOwn: ({ path }: { path: string }) => `La tua — ${path}`,
        cliChoiceChange: 'Cambia chi gestisce la riga di comando',
        cliOldCopyTitle: 'Vecchia riga di comando',
        cliOldCopyRemove: ({ path, command }: { path: string; command: string }) => `Ancora installata in ${path}. Rimuovila con ${command}`,
        cliOldCopyPath: ({ path }: { path: string }) => `Ancora installata in ${path}.`,
        cliChannelStable: 'Stabile',
        cliChannelPreview: 'Preview',
        cliChannelDev: 'Dev',
        cliManagedUnknownVersion: 'Installata da questa app',
        cliFromPath: ({ version, path }: { version: string; path: string }) => `${version} da ${path}`,
        updateCliTitle: 'Aggiorna la riga di comando',
        updateCliAvailable: ({ version }: { version: string }) => `Happier ${version} è disponibile.`,
        updateCliKept: ({ version, command }: { version: string; command: string }) => `Happier ${version} è disponibile. Aggiornala con ${command}`,
        relayAccount: ({ account }: { account: string }) => `Accesso effettuato come ${account}`,
        updatingCli: 'Aggiornamento della riga di comando',
        cliNotManaged: 'Happier non ha installato questa riga di comando, quindi non la sostituirà.',
        cliUpdateFailed: 'L’aggiornamento non è terminato. Riprova.',
        cliUpdateRestartNotConverged: 'La riga di comando è stata aggiornata, ma il servizio in background esegue ancora la versione precedente. Riprova.',
    },
    cliPath: {
      title: "Terminale",
      footer: "Happier Desktop modifica solo le voci PATH che ha creato; quelle del programma di installazione shell restano invariate.",
      cleanupTitle: "Rimuovi componenti Desktop",
      cleanupSubtitle: "Rimuovi la riga di comando e i servizi di Desktop, poi esci.",
      cleanupConfirmTitle: "Rimuovere i componenti Desktop e uscire?",
      cleanupConfirmBody: "Questa azione rimuove i file della riga di comando, le voci PATH e i servizi di Desktop quando nessun’altra app Desktop ne ha bisogno. I componenti condivisi o installati da te vengono conservati, così come la cronologia delle sessioni e i dati dell’account. I servizi rimossi vengono arrestati, il che può interrompere le sessioni in corso e l’accesso remoto.\n\nDesktop si chiuderà dopo la pulizia. Rimuovi poi l’app tramite il sistema operativo; su macOS o Linux portatile, rimuovi il pacchetto o il file dell’app. Riaprendo Desktop, i componenti potrebbero essere configurati di nuovo.",
      cleanupConfirmAction: "Rimuovi componenti ed esci",
      cleanupBusy: "Rimozione dei componenti Desktop…",
      cleanupFailed: "La pulizia non è terminata. Riprova.",
      cleanupQuitFailed: "La pulizia è terminata, ma Desktop non è riuscito a chiudersi. Chiudi l’app prima di rimuoverla.",
      addTitle: "Aggiungi happier al PATH",
      addSubtitle: "Rendi disponibile il comando happier nei nuovi terminali.",
      removeTitle: "Rimuovi happier dal PATH",
      removeSubtitle: "Rimuovi solo le voci PATH aggiunte da Happier Desktop.",
      added: "Aggiunto. Apri un nuovo terminale per usare happier.",
      alreadyPresent: "happier è già nel tuo PATH.",
      existingCommand: ({ path }: { path: string }) => `Un altro happier in ${path} risponde già nel tuo terminale, quindi non è stato aggiunto nulla.`,
      removed: "Le voci PATH aggiunte da Happier Desktop sono state rimosse.",
      nothingToRemove: "Happier Desktop non ha aggiunto alcuna voce PATH.",
    },
    stopDaemon: "Arresta daemon",
    stopDaemonConfirmTitle: "Arrestare il daemon?",
    stopDaemonConfirmBody:
      "Non potrai avviare nuove sessioni su questa macchina finché non riavvii il daemon sul computer. Le sessioni correnti resteranno attive.",
    daemonStoppedTitle: "Daemon arrestato",
    stopDaemonFailed:
      "Impossibile arrestare il daemon. Potrebbe non essere in esecuzione.",
    renameTitle: "Rinomina macchina",
    renameDescription:
      "Assegna a questa macchina un nome personalizzato. Lascia vuoto per usare l’hostname predefinito.",
      renamePlaceholder: "Inserisci nome macchina",
      renamedSuccess: "Macchina rinominata correttamente",
      renameFailed: "Impossibile rinominare la macchina",
      actions: {
        removeMachine: "Rimuovi macchina",
        removeMachineSubtitle: "Disconnette questo computer e lo rimuove dal tuo account.",
        removeMachineConfirmBody: "Il computer verrà disconnesso dal tuo account e le sue chiavi di accesso e assegnazioni di automazioni verranno eliminate. Conserva ciò che ha già scaricato. Per usarlo di nuovo, accedi dalla CLI.",
        removeMachineSubtitleStaysSignedIn: "Rimuove questa macchina dal tuo elenco. Resta connessa.",
        removeMachineConfirmBodyStaysSignedIn: "Il computer verrà rimosso dal tuo elenco, insieme alle sue chiavi di accesso e assegnazioni di automazioni. Non verrà disconnesso e può ricomparire qui. Per disconnetterlo, esegui prima \"happier auth logout\" su quel computer.",
        removeMachineStillSignedIn: "Ancora connesso",
        removeMachineReplacedBody: "Questo computer è nel tuo elenco anche come la macchina che ha sostituito questa. Per disconnetterlo, rimuovi anche quella macchina.",
        removeMachineMaybeSignedIn: "Questo computer potrebbe essere ancora connesso",
        removeMachineUnknownBody: "È stato rimosso dal tuo elenco, ma non possiamo sapere quali accessi usa. Per sicurezza, esci ovunque: tutti gli altri telefoni, browser e computer dovranno accedere di nuovo, e questo dispositivo resta connesso.\n\nSe il tuo account ha una chiave segreta, salvala prima.",
        removeMachineAlreadyRemoved:
          "Questa macchina è già stata rimossa dal tuo account.",
      },
      replacementRepair: {
        replaceWithMachine: "Segna come sostituita",
        replaceWithMachineSubtitle: ({ machine }: { machine: string }) =>
          `Usa ${machine} come sostituzione per questa macchina.`,
        chooseReplacementSubtitle: "Scegli quale macchina sostituisce questa.",
        pickerTitle: "Scegli macchina sostitutiva",
        pickerCandidatesTitle: "Macchine idonee",
        confirmTitle: "Segnare la macchina come sostituita?",
        confirmBody: ({ machine }: { machine: string }) =>
          `I lanci futuri e le vecchie sessioni di questa macchina useranno ${machine}.`,
        confirmAction: "Sostituisci",
        undo: "Annulla sostituzione",
        undoSubtitle: ({ machine }: { machine: string }) =>
          `Questa macchina è attualmente sostituita da ${machine}.`,
        undoConfirmTitle: "Annullare la sostituzione della macchina?",
        undoConfirmBody:
          "Questa macchina riapparirà come destinazione di lancio se è disponibile.",
        undoAction: "Annulla",
        error: "Impossibile aggiornare la sostituzione della macchina.",
      },
      lastKnownPid: "Ultimo PID noto",
      lastKnownHttpPort: "Ultima porta HTTP nota",
      startedAt: "Avviato alle",
      cliVersion: "Versione CLI",
    daemonStateVersion: "Versione stato daemon",
    activeSessions: ({ count }: { count: number }) =>
      `Sessioni attive (${count})`,
    machineGroup: "Macchina",
    host: "Host (server)",
    machineId: "ID macchina",
    username: "Nome utente",
    homeDirectory: "Directory home",
    platform: "Piattaforma",
    architecture: "Architettura",
    lastSeen: "Ultimo accesso",
    never: "Mai",
    metadataVersion: "Versione metadati",
    detectedClis: "CLI rilevate",
    detectedCliDetected: "Rilevata",
    detectedCliNotDetected: "Non rilevata",
    detectedCliUnknown: "Sconosciuta",
    detectedCliNotSupported: "Non supportata (aggiorna @happier-dev/cli)",
    untitledSession: "Sessione senza titolo",
    back: "Indietro",
    notFound: "Macchina non trovata",
    unknownMachine: "macchina sconosciuta",
    unknownPath: "percorso sconosciuto",
    previousSessionsTitle: "Sessioni precedenti (fino alle 5 più recenti)",
    tmux: {
      overrideTitle: "Sovrascrivi il valore dell’account",
      overrideEnabledSubtitle: "Questa macchina usa un proprio host del terminale per le nuove sessioni.",
      overrideDisabledSubtitle: "Le nuove sessioni ereditano l’host del terminale dell’account.",
      notDetectedSubtitle: "tmux non è rilevato su questa macchina.",
      notDetectedMessage:
        "tmux non è rilevato su questa macchina. Installa tmux e aggiorna il rilevamento.",
    },
    windows: {
      title: "Windows",
      remoteSessionConsoleTitle: "Mostra la console per sessioni remote",
      remoteSessionConsoleVisibleSubtitle:
        "Le sessioni remote si aprono in una finestra console visibile su questa macchina.",
      remoteSessionConsoleHiddenSubtitle:
        "Le sessioni remote si avviano nascoste per evitare finestre che si aprono/chiudono.",
      remoteSessionConsoleUpdateFailed:
        "Impossibile aggiornare l’impostazione della console per le sessioni Windows.",
      remoteSessionModeTitle: "Modalità sessione remota",
      remoteSessionModeOverrideTitle: "Sostituisci la modalità globale delle sessioni Windows",
      remoteSessionModeOverrideEnabledSubtitle:
        "Questa macchina usa la propria modalità di sessione remota Windows.",
      remoteSessionModeOverrideDisabledSubtitle:
        "Questa macchina segue la tua modalità globale di sessione remota Windows.",
      windowsTerminalUnavailableSuffix: "Windows Terminal non è rilevato su questa macchina.",
    },
  },

  message: {
    provenanceFrom: ({ source }: { source: string }) => `Da ${source}`,
    provenanceSession: 'Sessione',
    sessionReferenceUnavailable: "Sessione non disponibile",
    sessionReferenceOpen: ({ name }: { name: string }) => `Apri la sessione ${name}`,
    switchedToMode: ({ mode }: { mode: string }) =>
      `Passato alla modalità ${mode}`,
    discarded: "Scartato",
    readAloudA11y: "Leggi ad alta voce",
    stopReadAloudA11y: "Interrompi la lettura ad alta voce",
    readAloudFailed: "Impossibile leggere questo messaggio ad alta voce. Controlla le impostazioni vocali.",
    recoveredHistory: "Cronologia recuperata",
    unknownEvent: "Evento sconosciuto",
    contextCompactionStarted: "Compattazione del contesto...",
    contextCompactionCompleted: "Contesto compattato",
    contextCompactionFailed: "Compattazione del contesto non riuscita",
    contextCompactionCancelled: "Compattazione del contesto annullata",
    contextCompactionPaused: "Contesto compattato; invia un messaggio per continuare",
    usageLimitUntil: ({ time }: { time: string }) =>
      `Limite di utilizzo raggiunto fino a ${time}`,
    connectedServiceDirectAccountSwitch: ({ provider, from, to }: { provider: string; from: string; to: string }) =>
      `Account ${provider} cambiato da ${from} a ${to}`,
    connectedServiceGroupAccountSwitch: ({ provider, group, from, to }: { provider: string; group: string; from: string; to: string }) =>
      `Gruppo ${group} di ${provider} cambiato da ${from} a ${to}`,
    providerQuotaWait: ({ time }: { time: string }) =>
      `In attesa del ripristino quota provider alle ${time}`,
    providerQuotaRecovered: "Quota provider recuperata",
    connectedServiceSwitchDeferred: "Cambio account rinviato fino al limite del turno",
    connectedServiceSwitchDeferredIdle: "Cambio account rinviato fino a quando la sessione è inattiva",
    connectedServiceSwitchDeferralCompleted: "Cambio account pronto",
    connectedServiceSwitchDeferralCancelled: "Cambio account annullato",
    connectedServiceSwitchDeferralSuperseded: "Cambio account sostituito da uno più recente",
    providerStateSharingDegraded: "Condivisione stato provider applicata parzialmente",
    connectedServiceRuntimeAuthRecoveryRecovered: "Autenticazione provider recuperata",
    connectedServiceRuntimeAuthRecoveryCancelled: "Recupero autenticazione provider annullato",
        connectedServiceRuntimeAuthRecoveryStopped: "Ripristino del provider interrotto; nessun nuovo tentativo automatico",
        eventActionOpenLink: "Apri link",
        eventActionVerifyAccount: "Verifica account",
        eventActionContinueWithHistory: "Continua con la cronologia",
    runtimeConfigOutcomeAppliesBeforeNextMessage: "Verrà applicato prima del tuo prossimo messaggio",
    runtimeConfigOutcomeQueuedUntilReady: "In coda finché non è pronto",
    runtimeConfigOutcomeAlreadySet: "Già impostato",
    runtimeConfigOutcomeSessionMode: "Modalità sessione",
    runtimeConfigOutcomeKeyModel: "Modello",
    runtimeConfigOutcomeKeyFallbackModel: "Modello di riserva",
    runtimeConfigOutcomeKeyPermissionMode: "Modalità permessi",
    runtimeConfigOutcomeKeyReasoningEffort: "Sforzo di ragionamento",
    runtimeConfigOutcomeKeyMaxThinkingTokens: "Budget di ragionamento",
    runtimeConfigOutcomeKeyLaunchOption: "Opzione di avvio",
    runtimeConfigOutcomeRequiresRestart: "Riavvio necessario",
    runtimeConfigOutcomeRequiresInteractiveControl: "Richiede interazione nel terminale",
    runtimeConfigOutcomeUnsupported: "Non supportato",
    runtimeConfigOutcomeFailed: "Impossibile applicare",
    unknownTime: "ora sconosciuta",
  },

  chatFooter: {
    permissionsTerminalOnly:
      "I permessi vengono mostrati solo nel terminale. Reimposta o invia un messaggio per controllare dall’app.",
    sessionRunningLocally:
      "Questa sessione è in esecuzione localmente su questo computer. Puoi passare a remoto per controllarla dall’app.",
    sessionRunningLocallyAndRemotely:
      "Questa sessione è collegata localmente ed è ancora controllabile dall’app.",
    switchingToRemote: "Passaggio alla modalità remota…",
    switchToRemote: "Passa a remoto",
    detachLocalTerminal: "Scollega terminale",
    directSessionTakeoverAvailable:
      "Questa sessione diretta è disponibile sulla tua macchina. Prendila in carico in Happier per controllarla qui.",
    directSessionMachineOffline:
      "Questa sessione diretta non è attualmente disponibile perché la macchina è offline.",
    switchingToDirectTakeover: "Presa in carico di questa sessione diretta…",
    switchingToPersistedTakeover: "Presa in carico e importazione di questa sessione…",
    takeOverDirect: "Prendi in carico",
    takeOverPersist: "Prendi in carico + importa",
    directImportPreparing: "Preparazione dell’importazione…",
    directImportReading: "Lettura della cronologia…",
    directImportImporting: "Importazione della cronologia…",
    directImportStarting: "Avvio della sessione…",
    directImportConverting: "Completamento della presa in carico…",
    directImportCancelling: "Arresto dell’importazione…",
    directImportCancelled: "Importazione fermata. La cronologia è conservata; puoi riprovare.",
    directImportFailed: "Importazione non riuscita. La cronologia è conservata; puoi riprovare.",
    directImportStatusUnavailable: "Avanzamento non disponibile. Riconnettiti o controlla di nuovo.",
    directImportRequiresDaemonUpgrade: "Aggiorna Happier su questa macchina per importare sessioni con avanzamento e arresto.",
    directImportStop: "Ferma importazione",
    directImportCount: ({ count }: { count: number }) => `${count} messaggi importati`,
    directImportCountWithTotal: ({ count, total }: { count: number; total: number }) => `${count} di ${total} messaggi importati`,
    directTakeoverDialogTitle: "Continuare questa sessione diretta in Happier?",
    directTakeoverDialogBody: "Scegli come vuoi che Happier prenda il controllo. Diretto continua a usare la trascrizione del provider. Importa porta la trascrizione in Happier.",
    directTakeoverDialogDirectTitle: "Prendi in carico",
    directTakeoverDialogDirectBody: "Controlla questa sessione in Happier senza importare la trascrizione in Happier.",
    directTakeoverDialogPersistTitle: "Prendi in carico + importa",
    directTakeoverDialogPersistBody: "Importa la trascrizione in Happier e continua con tutte le funzioni di una sessione Happier.",
    directTakeoverDialogForceStopTitle: "Provare prima a fermare il processo locale",
    directTakeoverDialogForceStopBody: "Happier ha trovato un processo locale attendibile per questa sessione. Attivalo se vuoi che Happier lo fermi prima di prendere il controllo.",
    directTakeoverForceStopConfirmTitle: "Fermare prima il processo locale?",
    directTakeoverForceStopConfirmBody: "Happier ha trovato un processo locale attendibile per questa sessione diretta. Fermarlo prima di prendere il controllo qui?",
    directTakeoverForceStopConfirmAction: "Ferma e prendi in carico",
  },

    codex: {
      // Codex permission dialog buttons
      permissions: {
        yesAlwaysAllowCommand: "Sì, consenti sempre globalmente",
        yesForSession: "Sì, e non chiedere per una sessione",
        stop: "Ferma",
        stopAndExplain: "Fermati e spiega cosa devo fare",
      },
    },

    claude: {
      // Claude permission dialog buttons
      permissions: {
        yesAllowAllEdits:
          "Sì, consenti tutte le modifiche durante questa sessione",
        yesForTool: "Sì, non chiedere più per questo strumento",
        yesForCommandPrefix:
          "Sì, non chiedere più per questo prefisso di comando",
        yesForSubcommand: "Sì, non chiedere più per questo sottocomando",
        yesForCommandName: "Sì, consenti qualsiasi comando corrispondente in questa sessione",
        stop: "Ferma",
        noTellClaude: "No, fornisci feedback",
      },
    },

  textSelection: {
    // Text selection screen
    selectText: "Seleziona intervallo di testo",
    title: "Seleziona testo",
    noTextProvided: "Nessun testo fornito",
    textNotFound: "Testo non trovato o scaduto",
    textCopied: "Testo copiato negli appunti",
    failedToCopy: "Impossibile copiare il testo negli appunti",
    noTextToCopy: "Nessun testo disponibile da copiare",
    failedToOpen: "Impossibile aprire la selezione del testo. Riprova.",
  },

    markdown: {
      // Markdown copy functionality
      codeCopied: "Codice copiato",
      copyFailed: "Copia non riuscita",
      mermaidRenderFailed: "Impossibile renderizzare il diagramma mermaid",
      mermaidViewer: {
          title: "Diagramma Mermaid",
          open: "Espandi diagramma",
          fit: "Adatta il diagramma allo schermo",
          zoomIn: "Ingrandisci",
          zoomOut: "Riduci",
      },
      table: {
          open: "Apri tabella",
          copyCsv: "Copia come CSV",
          copyMarkdown: "Copia come Markdown",
          csvLabel: "CSV",
          viewerTitle: "Tabella",
      },
      diffLabel: "Differenze",
      codeLabel: "Codice",

      // Slash menu commands (Lane G)
      slash: {
          heading1: { label: 'Intestazione 1', description: 'Intestazione grande' },
          heading2: { label: 'Intestazione 2', description: 'Intestazione media' },
          heading3: { label: 'Intestazione 3', description: 'Intestazione piccola' },
          bulletList: { label: 'Elenco puntato', description: 'Elenco non ordinato' },
          orderedList: { label: 'Elenco numerato', description: 'Elenco ordinato' },
          taskList: { label: 'Elenco attività', description: 'Elenco con caselle' },
          blockquote: { label: 'Citazione', description: 'Blocco citazione' },
          codeBlock: { label: 'Blocco codice', description: 'Blocco codice delimitato' },
          horizontalRule: { label: 'Divisore', description: 'Linea orizzontale' },
          groups: { headings: 'Intestazioni', lists: 'Elenchi', blocks: 'Blocchi' },
      },

      // Link bubble (Lane H)
      linkBubble: {
          open: 'Apri',
          edit: 'Modifica',
          unlink: 'Rimuovi link',
          cancel: 'Annulla',
          save: 'Salva',
          inputPlaceholder: 'Incolla o digita un link…',
      },
    },

    // Accessibility labels for the rich markdown editor formatting toolbar.
    markdownEditorToolbar: {
      bold: "Grassetto",
      italic: "Corsivo",
      strikethrough: "Barrato",
      code: "Codice in linea",
      heading1: "Titolo 1",
      heading2: "Titolo 2",
      heading3: "Titolo 3",
      bulletList: "Elenco puntato",
      orderedList: "Elenco numerato",
      taskList: "Elenco attivita",
      blockquote: "Citazione",
      codeBlock: "Blocco di codice",
      horizontalRule: "Separatore",
      openLink: "Apri link",
      unlink: "Rimuovi link",
    },

    artifacts: {
    // Artifacts feature
    title: "Artefatti",
    countSingular: "1 artefatto",
    countPlural: ({ count }: { count: number }) => `${count} artefatti`,
    empty: "Nessun artefatto",
    emptyDescription: "Crea il tuo primo artefatto per iniziare",
    new: "Nuovo artefatto",
    edit: "Modifica artefatto",
    delete: "Elimina",
    updateError: "Impossibile aggiornare l'artefatto. Riprova.",
    deleteError: "Impossibile eliminare l’artefatto. Riprova.",
    notFound: "Artefatto non trovato",
    discardChanges: "Scartare le modifiche?",
    discardChangesDescription:
      "Hai modifiche non salvate. Sei sicuro di volerle scartare?",
    deleteConfirm: "Eliminare artefatto?",
    deleteConfirmDescription: "Questa azione non può essere annullata",
    noContent: "Nessun contenuto",
    untitled: "Senza titolo",
    titleLabel: "TITOLO",
    titlePlaceholder: "Inserisci un titolo per il tuo artefatto",
    bodyLabel: "CONTENUTO",
    bodyPlaceholder: "Scrivi il tuo contenuto qui...",
    emptyFieldsError: "Inserisci un titolo o un contenuto",
    createError: "Impossibile creare l'artefatto. Riprova.",
    save: "Salva",
    saving: "Salvataggio...",
    loading: "Caricamento artefatti...",
    error: "Impossibile caricare l'artefatto",
  },

  friends: {
    // Friends feature
    title: "Amici",
    sharedSessions: "Sessioni condivise",
    noSharedSessions: "Nessuna sessione condivisa",
    manageFriends: "Gestisci i tuoi amici e le connessioni",
    searchTitle: "Trova amici",
    pendingRequests: "Richieste di amicizia",
    myFriends: "I miei amici",
    noFriendsYet: "Non hai ancora amici",
    findFriends: "Trova amici",
    remove: "Rimuovi",
    pendingRequest: "In attesa",
    sentOn: ({ date }: { date: string }) => `Inviata il ${date}`,
    accept: "Accetta",
    reject: "Rifiuta",
    addFriend: "Aggiungi amico",
    alreadyFriends: "Già amici",
    requestPending: "Richiesta in sospeso",
    searchInstructions: "Inserisci un nome utente per cercare amici",
    searchPlaceholder: "Inserisci nome utente...",
    searching: "Ricerca...",
    userNotFound: "Utente non trovato",
    noUserFound: "Nessun utente trovato con quel nome",
    checkUsername: "Controlla il nome utente e riprova",
    howToFind: "Come trovare amici",
    findInstructions:
      "Cerca amici tramite il loro nome utente. A seconda del server, potresti dover collegare un provider o scegliere un nome utente per usare Amici.",
    emptyTitle: "Nessuna attività degli amici",
    emptyDescription: "Aggiungi amici per condividere sessioni e vedere l’attività qui.",
    activity: "Attività",
    requestSent: "Richiesta di amicizia inviata!",
    requestAccepted: "Richiesta di amicizia accettata!",
    requestRejected: "Richiesta di amicizia rifiutata",
    friendRemoved: "Amico rimosso",
    confirmRemove: "Rimuovi amico",
    confirmRemoveMessage: "Sei sicuro di voler rimuovere questo amico?",
    cannotAddYourself: "Non puoi inviare una richiesta di amicizia a te stesso",
    bothMustHaveGithub:
      "Entrambi gli utenti devono avere collegato il provider richiesto per diventare amici",
    status: {
      none: "Non connesso",
      requested: "Richiesta inviata",
      pending: "Richiesta in sospeso",
      friend: "Amici",
      rejected: "Rifiutata",
    },
    acceptRequest: "Accetta richiesta",
    removeFriend: "Rimuovi amico",
    removeFriendConfirm: ({ name }: { name: string }) =>
      `Sei sicuro di voler rimuovere ${name} dagli amici?`,
    requestSentDescription: ({ name }: { name: string }) =>
      `La tua richiesta di amicizia è stata inviata a ${name}`,
    requestFriendship: "Richiedi amicizia",
    cancelRequest: "Annulla richiesta di amicizia",
    cancelRequestConfirm: ({ name }: { name: string }) =>
      `Annullare la tua richiesta di amicizia a ${name}?`,
    denyRequest: "Rifiuta richiesta",
    nowFriendsWith: ({ name }: { name: string }) => `Ora sei amico di ${name}`,
    disabled: "Amici è disattivato su questo server.",
    username: {
      required: "Scegli un nome utente per usare Amici.",
      taken: "Questo nome utente è già in uso.",
      invalid: "Questo nome utente non è consentito.",
      disabled: "Amici con nome utente non è abilitato su questo server.",
      preferredNotAvailable:
        "Il tuo nome utente preferito non è disponibile su questo server. Scegline un altro.",
      preferredNotAvailableWithLogin: ({ login }: { login: string }) =>
        `Il tuo nome utente preferito @${login} non è disponibile su questo server. Scegline un altro.`,
    },
    githubGate: {
      title: "Collega GitHub per usare Amici",
      body: "Amici usa gli username GitHub per trovare e condividere.",
      connect: "Collega GitHub",
      notAvailable: "Non disponibile?",
      notConfigured: "GitHub OAuth non è configurato su questo server.",
    },
    providerGate: {
      title: ({ provider }: { provider: string }) =>
        `Collega ${provider} per usare Amici`,
      body: ({ provider }: { provider: string }) =>
        `Amici usa gli username ${provider} per trovare e condividere.`,
      connect: ({ provider }: { provider: string }) => `Collega ${provider}`,
      notAvailable: "Non disponibile?",
      notConfigured: ({ provider }: { provider: string }) =>
        `OAuth ${provider} non è configurato su questo server.`,
    },
  },

  usage: {
    // Usage panel strings
    today: "Oggi",
    last7Days: "Ultimi 7 giorni",
    last30Days: "Ultimi 30 giorni",
    totalTokens: "Token totali",
    totalCost: "Costo totale",
    tokens: "Token",
    cost: "Costo",
    usageOverTime: "Utilizzo nel tempo",
    byModel: "Per modello",
    noData: "Nessun dato di utilizzo disponibile",
    errors: {
      notAuthenticated: "Accedi per visualizzare l'utilizzo.",
      failedToLoad: "Impossibile caricare l'utilizzo.",
    },
  },

  secrets: {
    addTitle: "Nuovo segreto",
    savedTitle: "Segreti salvati",
    badgeReady: "Segreto",
    badgeRequired: "Segreto richiesto",
    missingForProfile: ({ env }: { env: string | null }) =>
      `Segreto mancante (${env ?? "segreto"}). Configuralo sulla macchina oppure seleziona/inserisci un segreto.`,
    defaultForProfileTitle: "Segreto predefinito",
    defineDefaultForProfileTitle:
      "Definisci segreto predefinito per questo profilo",
    addSubtitle: "Aggiungi un segreto salvato",
    noneTitle: "Nessuna",
    noneSubtitle:
      "Usa l’ambiente della macchina o inserisci un segreto per questa sessione",
    emptyTitle: "Nessun segreto salvato",
    emptySubtitle:
      "Aggiungine uno per usare profili con segreto senza impostare variabili d’ambiente sulla macchina.",
    savedHiddenSubtitle: "Salvata (valore nascosto)",
    defaultLabel: "Predefinita",
    fields: {
      name: "Nome",
      value: "Valore",
    },
    placeholders: {
      nameExample: "es. Work OpenAI",
      valueExample: "sk-...",
    },
    validation: {
      nameRequired: "Il nome è obbligatorio.",
      valueRequired: "Il valore è obbligatorio.",
    },
    actions: {
      replace: "Sostituisci",
      replaceValue: "Sostituisci valore",
      setDefault: "Imposta come predefinita",
      unsetDefault: "Rimuovi predefinita",
    },
    prompts: {
      renameTitle: "Rinomina segreto",
      renameDescription: "Aggiorna il nome descrittivo di questo segreto.",
      replaceValueTitle: "Sostituisci valore del segreto",
      replaceValueDescription:
        "Incolla il nuovo valore del segreto. Questo valore non verrà mostrato di nuovo dopo il salvataggio.",
      deleteTitle: "Elimina segreto",
      deleteConfirm: ({ name }: { name: string }) =>
        `Eliminare “${name}”? Questa azione non può essere annullata.`,
    },
  },

  feed: {
    // Feed notifications for friend requests and acceptances
    friendRequestFrom: ({ name }: { name: string }) =>
      `${name} ti ha inviato una richiesta di amicizia`,
    friendRequestGeneric: "Nuova richiesta di amicizia",
    friendAccepted: ({ name }: { name: string }) => `Ora sei amico di ${name}`,
    friendAcceptedGeneric: "Richiesta di amicizia accettata",
  },
} as const;

export type TranslationsIt = typeof it;
