import type { TranslationStructure } from "../_types";

const mcpServersUxTranslationExtension = {
  mcpServersConfiguredEmptySubtitle:
    "Crie um servidor, importe JSON do host ou instale uma predefinição recomendada.",
  mcpServersHeroSubtitle: ({
    configuredCount,
  }: {
    configuredCount: number;
  }) => `${configuredCount} configurado${configuredCount === 1 ? "" : "s"} no Happier`,
  mcpServersHeroSubtitleEmpty:
    "Crie servidores uma vez, visualize onde se aplicam e importe o que outras ferramentas já usam.",
  mcpServersSegmentConfigured: "Configurados",
  mcpServersSegmentConfiguredSubtitle: "Seu catálogo do Happier",
  mcpServersSegmentDetected: "Detectados",
  mcpServersSegmentDetectedSubtitle:
    "Encontrados nos arquivos de configuração dos provedores",
  mcpServersSegmentPreview: "Pré-visualização",
  mcpServersSegmentPreviewSubtitle: "O que esta sessão vai receber",
  mcpServersAdvancedTitle: "Avançado",
  mcpServersAdvancedSubtitle: "Modo estrito e comportamento de validação",
  mcpServersDetectedDirectoryTitle: "Diretório do projeto",
  mcpServersDetectedDirectorySubtitle:
    "Caminho de workspace opcional para configurações no nível do projeto",
  mcpServersDetectedDirectoryPlaceholder: "/caminho/para/projeto",
  mcpServersPreviewAgentTitle: "Back-end",
  mcpServersPreviewMachineTitle: "Máquina",
  mcpServersPreviewDeliveryTitle: "Entrega de ferramentas",
  mcpServersPreviewDirectoryTitle: "Diretório do workspace",
  mcpServersPreviewDirectorySubtitle:
    "Escolha a pasta em que você pretende iniciar a sessão",
  mcpServersPreviewDirectoryPlaceholder: "/caminho/para/workspace",
  mcpServersPreviewRefreshTitle: "Atualizar pré-visualização",
  mcpServersPreviewRefreshSubtitle:
    "Resolver servidores MCP do Happier e nativos do provedor para este contexto",
  mcpServersPreviewEmptyTitle: "Ainda não há pré-visualização",
  mcpServersPreviewEmptySubtitle:
    "Escolha um backend, uma máquina e um diretório, depois atualize para inspecionar o conjunto MCP efetivo.",
  mcpServersPreviewDirectoryRequired:
    "Escolha um diretório para pré-visualizar esta sessão.",
  mcpServersBuiltInDescription:
    "Sempre disponível nas sessões do Happier.",
  mcpServersSourceHappier: "Happier",
  mcpServersSourceBuiltIn: "Integrado",
  mcpServersSourceDetected: "Detectado",
  mcpServersQuickInstallTitle: "Instalação rápida",
  mcpServersQuickInstallSubtitle:
    "Instale servidores MCP comuns para desenvolvimento em uma etapa.",
  mcpServersQuickInstallAction: "Instalar",
  mcpServersQuickInstallEmptyTitle: "Escolha uma predefinição",
  mcpServersQuickInstallEmptySubtitle:
    "Selecione um dos servidores MCP recomendados para continuar.",
  mcpServersEditAction: "Editar",
  mcpServersDeleteAction: "Remover",
  mcpServersAddServerFlowSubtitle:
    "Configure um servidor manualmente, importe JSON do host ou comece com uma predefinição curada.",
  mcpServersAddFlowConfigureTitle: "Configurar",
  mcpServersAddFlowConfigureSubtitle: "Configuração manual",
  mcpServersAddFlowImportJsonTitle: "Importar JSON",
  mcpServersAddFlowImportJsonSubtitle: "Cole a configuração do host",
  mcpServersAddFlowQuickInstallTitle: "Instalação rápida",
  mcpServersAddFlowQuickInstallSubtitle: "Predefinições curadas",
  mcpServersFieldCommandLine: "Linha de comando",
  mcpServersFieldCommandLinePlaceholder:
    "npx -y @modelcontextprotocol/server-playwright",
  mcpServersTransportLocalTitle: "Comando local",
  mcpServersTransportLocalSubtitle: "Executa na máquina selecionada",
  mcpServersTransportHttpTitle: "HTTP remoto",
  mcpServersTransportHttpSubtitle: "Faz a ponte a partir de um endpoint HTTP",
  mcpServersTransportSseTitle: "SSE remoto",
  mcpServersTransportSseSubtitle:
    "Faz a ponte a partir de eventos enviados pelo servidor",
  mcpServersAdvancedCommandEditorTitle: "Editor avançado de comando",
  mcpServersAdvancedCommandEditorSubtitle:
    "Separe manualmente o comando e os argumentos",
  mcpServersCancelSubtitle: "Sair sem salvar este rascunho",
  mcpServersImportJsonTitle: "Colar JSON do host MCP",
  mcpServersImportJsonSubtitle:
    "Oferecemos suporte a formatos comuns usados em READMEs e hosts desktop.",
  mcpServersImportJsonPlaceholder:
    '{"mcpServers":{"playwright":{"command":"npx","args":["-y","@playwright/mcp@latest"]}}}',
  mcpServersImportJsonErrorTitle: "Erro de importação",
  mcpServersImportJsonWarningsTitle: "Avisos de importação",
  mcpServersImportJsonEmptyTitle: "Ainda não há servidores analisados",
  mcpServersImportJsonEmptySubtitle:
    "Cole o JSON MCP do host para visualizar os servidores antes de importar.",
  mcpServersImportJsonAction: "Importar servidores",
  mcpServersImportMappingSavedSecret: "Usar segredo salvo",
  mcpServersImportMappingMachineEnv:
    "Usar variável de ambiente da máquina",
  mcpServersImportSecretNamePlaceholder: "Nome do segredo salvo",
  mcpServersImportSecretValuePlaceholder: "Valor do segredo salvo",
  mcpServersImportMachineEnvPlaceholder: "NOME_DA_VARIÁVEL_DE_AMBIENTE",
  mcpServersImportMappingMissingSecretName: ({
    input,
  }: {
    input: string;
  }) => `Insira um nome de segredo salvo para ${input}.`,
  mcpServersImportMappingMissingSecretValue: ({
    input,
  }: {
    input: string;
  }) =>
    `Insira um valor de segredo salvo para ${input} ou mude para variável de ambiente da máquina.`,
  mcpServersImportMappingMissingMachineEnvName: ({
    input,
  }: {
    input: string;
  }) => `Insira o nome da variável de ambiente da máquina para ${input}.`,
  mcpServersAuthSavedSecret: "Segredo salvo",
  mcpServersAuthMachineEnv: "Variável de ambiente da máquina",
  mcpServersAuthPlainText: "Texto simples",
  mcpServersAuthUnknown: "Autenticação desconhecida",
  mcpServersAuthNone: "Sem autenticação",
  mcpServersScopeAllMachines: "Todas as máquinas",
  mcpServersScopeMachine: "Máquina",
  mcpServersScopeWorkspace: "Espaço de trabalho",
  mcpServersScopeProviderProject:
    "Configuração de projeto do provedor",
  mcpServersScopeProviderUser: "Configuração de usuário do provedor",
  mcpServersScopeBuiltIn: "Integrado",
  mcpServersStatusActive: "Ativo",
  mcpServersStatusAvailable: "Disponível",
  mcpServersStatusUnavailable: "Indisponível",
  mcpServersStatusDetected: ({
    provider,
  }: {
    provider: string;
  }) => `Ativado em ${provider}`,
  mcpServersStatusDisabledInProvider: ({
    provider,
  }: {
    provider: string;
  }) => `Desativado em ${provider}`,
  mcpServersEditorAppliesTo: "Aplica-se a",
  mcpServersEditorAppliesToSubtitle:
    "Escolha onde o Happier deve adicionar este servidor por padrão.",
  mcpServersAddApplyRule: "Adicionar regra de aplicação",
  mcpServersAddApplyRuleSubtitle:
    "Escolha onde este servidor deve se aplicar por padrão.",
  mcpServersAddApplyRuleHelp:
    "Salve esta regra de aplicação para torná-la parte desta configuração de servidor.",
  mcpServersAddApplyRuleSave: "Salvar regra de aplicação",
  mcpServersDeliveryNativeTitle: "MCP nativo",
  mcpServersDeliveryNativeSubtitle:
    "Este backend recebe ferramentas do Happier como servidores MCP nativos.",
  mcpServersDeliveryShellBridgeTitle: "Bridge de shell do Happier",
  mcpServersDeliveryShellBridgeSubtitle:
    "Este backend chama as ferramentas do Happier pela ponte `happier tools`.",
  mcpServersDeliveryUnsupportedTitle: "Não suportado",
  mcpServersDeliveryUnsupportedSubtitle:
    "Este backend ainda não recebe ferramentas do Happier.",
};

const newSessionMcpTranslationExtension = {
  mcpChipLabel: 'MCP',
  mcpChipLabelWithCount: ({ count }: { count: number }) => `MCP ${count}`,
  mcpModalTitle: 'Servidores MCP',
  mcpModalSubtitle: ({ machineName, directory }: { machineName: string; directory: string }) =>
    `Visualize os servidores MCP disponíveis em ${machineName} para ${directory}.`,
  mcpManagedToggleTitle: 'Servidores MCP gerenciados',
  mcpManagedToggleSubtitle: 'Inclua servidores MCP gerenciados quando estiverem disponíveis para esta sessão.',
  mcpOpenSettingsTitle: 'Abrir configurações de MCP',
  mcpOpenSettingsSubtitle: 'Gerencie servidores configurados, vínculos e opções de importação.',
  mcpUnavailableNoContextTitle: 'Escolha uma máquina e um diretório primeiro',
  mcpUnavailableNoContextSubtitle: 'A visualização do MCP precisa de uma máquina de destino e de um diretório de trabalho.',
  mcpSelectedSectionTitle: 'Selecionados',
  mcpAvailableSectionTitle: 'Disponíveis',
  mcpUnavailableSectionTitle: 'Indisponíveis',
  mcpDetectedSectionTitle: 'Detectados nas configurações do provedor',
  mcpDetectedSectionTitleForAgent: ({ agentName }: { agentName: string }) => `Detectados na configuração de ${agentName}`,
  mcpDetectedEmptyTitle: 'Nenhum servidor MCP detectado',
  mcpDetectedEmptySubtitle: 'Atualize para escanear os arquivos de configuração do provedor nesta máquina.',
  mcpDetectedUnsupportedTitle: 'Os servidores MCP detectados não estão disponíveis',
  mcpDetectedUnsupportedSubtitle: 'Atualize o Happier nesta máquina para habilitar a varredura de configurações do provedor.',
  mcpHappierSectionTitle: 'Servidores MCP do Happier',
  mcpHappierEmptyTitle: 'Nenhum servidor MCP definido no Happier',
  mcpHappierEmptySubtitle: 'Defina servidores MCP nas configurações para usá-los nas sessões.',
  mcpReasonActiveByDefault: 'Incluídos por padrão',
  mcpReasonForcedIncluded: 'Obrigatórios pela configuração',
  mcpReasonForcedExcluded: 'Excluídos pela configuração',
  mcpReasonManagedDisabled: 'Os servidores MCP gerenciados estão desativados',
  mcpReasonBindingDisabled: 'Desativados pelo vínculo do servidor',
  mcpReasonAvailablePortable: 'Compatíveis com esta sessão',
  mcpReasonNotPortable: 'Não compatíveis com esta sessão',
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
    title: 'Densidade da lista de sessões',
    subtitle: 'Escolha como as sessões são exibidas na barra lateral',
    detailed: 'Detalhada',
    detailedDescription: 'Linhas de tamanho completo com avatares e status',
    cozy: 'Intermediário',
    cozyDescription: 'Linhas menores com avatares',
    narrow: 'Estreita',
    narrowDescription: 'Linhas estreitas com microavatares',
  },
} as const;

const ptAcpCatalogSettingsExtension = {
    acpCatalog: 'Backends ACP',
    acpCatalogSubtitle: 'Gerencie backends ACP integrados e personalizados',
    acpCatalogBuiltIn: 'ACP integrado',
    acpCatalogBuiltInFooter:
        'Os agentes ACP genéricos integrados são definidos no catálogo compartilhado e executados pelo ambiente de execução ACP compartilhado.',
    acpCatalogBackends: 'Backends personalizados',
    acpCatalogBackendsFooter:
        'Cada backend personalizado é uma definição CLI compatível com ACP que pode ser selecionada, com seu próprio lançador, padrões e configurações de autenticação.',
    acpCatalogBackendsEmptyTitle: 'Nenhum backend ACP personalizado',
    acpCatalogBackendsEmptySubtitle: 'Adicione um backend para criar uma opção selecionável de backend ACP personalizado.',
    acpCatalogAddBackend: 'Adicionar backend ACP',
    acpCatalogAddBackendSubtitle: 'Criar uma opção de backend ACP personalizado',
    acpCatalogBackendEditorTitle: 'Backend ACP',
    acpCatalogBasics: 'Básico',
    acpCatalogLauncher: 'Lançador',
    acpCatalogEnv: 'Ambiente',
    acpCatalogAddEnv: 'Adicionar variável de ambiente',
    acpCatalogAddEnvSubtitle: 'Armazene valores literais ou vincule Segredos salvos',
    acpCatalogEnvEmptyTitle: 'Sem variáveis de ambiente',
    acpCatalogEnvEmptySubtitle: 'Adicione variáveis de inicialização para este backend.',
    acpCatalogAuth: 'Autenticação',
    acpCatalogAuthSupport: 'Suporte de autenticação',
    acpCatalogAuthParser: 'Analisador de status',
    acpCatalogCapabilities: 'Capacidades',
    acpCatalogTransportProfile: 'Perfil de transporte',
    acpCatalogSupportsLoadSession: 'Suporta a retomada de sessões',
    acpCatalogSupportsInFlightSteer: 'Suporta mensagens durante um turno',
    acpCatalogSupportsModes: 'Suporta modos',
    acpCatalogSupportsModels: 'Suporta modelos',
    acpCatalogSupportsConfigOptions: 'Suporta opções de configuração',
    acpCatalogPromptImageSupport: 'Suporte a imagens em prompts',
    acpCatalogFieldId: 'ID',
    acpCatalogFieldName: 'Nome',
    acpCatalogFieldTitle: 'Título',
    acpCatalogFieldDescription: 'Descrição',
    acpCatalogFieldCommand: 'Comando',
    acpCatalogFieldArgs: 'Argumentos (um por linha)',
    acpCatalogMachineLoginKey: 'Chave de login da máquina',
    acpCatalogDocsUrl: 'URL da documentação',
    acpCatalogLoginCommand: 'Comando de login',
    acpCatalogLoginArgs: 'Argumentos de login (um por linha)',
    acpCatalogStatusCommand: 'Tokens do comando de status (um por linha)',
    acpCatalogDefaultMode: 'Modo padrão',
    acpCatalogDefaultModel: 'Modelo padrão',
    acpCatalogDeleteBackendTitle: 'Excluir backend ACP?',
    acpCatalogDeleteBackendConfirm: ({ name }: { name: string }) => `Excluir "${name}"?`,
    acpCatalogValidationFailed: 'As configurações do catálogo ACP são inválidas.',
} as const;

const acpCatalogTranslationExtension = {
  settings: ptAcpCatalogSettingsExtension,
  newSession: {},
} as const;

const memoryEmbeddingsTranslationExtension = {
  status: {
    embeddingsTitle: 'Tempo de execução de embeddings',
    embeddingsProviderTitle: 'Provedor de embeddings',
    embeddingsModelTitle: 'Modelo de embeddings',
    embeddingsDisabled: 'Os embeddings estão desativados',
    embeddingsReady: 'Os embeddings estão prontos',
    embeddingsDownloading: 'O modelo de embeddings está sendo baixado',
    embeddingsFallback: 'Embeddings indisponíveis, usando fallback apenas de texto',
    embeddingsUnavailable: 'Embeddings indisponíveis',
    embeddingsError: 'Falha ao inicializar embeddings',
    embeddingsProviderLocal: 'Modelo local',
    embeddingsProviderOpenAiCompatible: 'Endpoint compatível com OpenAI',
  },
  embeddings: {
    groupTitle: 'Vetores',
    groupFooter:
      'Opcional: melhore o ranking de busca profunda com um modelo local ou com seu próprio endpoint compatível com OpenAI.',
    mode: {
      title: 'Modo de embeddings',
      options: {
        disabledTitle: 'Desativado',
        disabledSubtitle: 'Usar apenas ranking de texto para busca profunda',
        balancedTitle: 'Equilibrado',
        balancedSubtitle: 'Preset local rápido e validado',
        longContextTitle: 'Contexto longo',
        longContextSubtitle: 'Melhor para blocos de conversa maiores',
        qualityTitle: 'Qualidade',
        qualitySubtitle: 'Preset local de maior custo para avaliação',
        customTitle: 'Personalizado',
        customSubtitle: 'Escolha seu próprio provedor e modelo',
      },
    },
    provider: {
      title: 'Provedor',
      options: {
        localTitle: 'Modelo local',
        localSubtitle: 'Gerenciado pelo Happier e baixado no primeiro uso',
        openAiCompatibleTitle: 'Endpoint compatível com OpenAI',
        openAiCompatibleSubtitle: 'Use seu próprio servidor de embeddings e API key',
      },
    },
    notSet: 'Não definido',
    secretSet: 'Definido',
    secretNotSet: 'Não definido',
    queryPrefixTitle: 'Prefixo da consulta',
    queryPrefixPromptBody: 'Prefixo opcional adicionado às consultas de busca do usuário antes de gerar embeddings.',
    documentPrefixTitle: 'Prefixo do documento',
    documentPrefixPromptBody: 'Prefixo opcional adicionado aos blocos de memória indexados antes de gerar embeddings.',
    openAi: {
      baseUrlTitle: 'URL base',
      baseUrlPromptBody: 'Informe a URL base do seu endpoint de embeddings compatível com OpenAI.',
      modelTitle: 'Modelo remoto',
      modelPromptBody: 'Informe o id do modelo de embeddings a ser solicitado ao endpoint remoto.',
      apiKeyTitle: 'Chave de API',
      apiKeyPromptBody: 'Informe a chave de API usada pelo endpoint remoto de embeddings.',
      dimensionsTitle: 'Dimensões',
      dimensionsPromptBody: 'Substituição opcional da dimensão de saída para endpoints que a suportam.',
    },
    advanced: {
      ftsWeightTitle: 'Peso da classificação textual',
      ftsWeightPromptBody: 'Peso relativo da classificação full-text do SQLite ao combinar resultados.',
      embeddingWeightTitle: 'Peso da classificação por embeddings',
      embeddingWeightPromptBody: 'Peso relativo da similaridade de embeddings ao combinar resultados.',
    },
  },
} as const;

const promptLibraryUxRefinementTranslationExtension = {
  pt: {
    promptsSubtitle: 'Documentos de prompt reutilizáveis',
    skillsSubtitle: 'Pacotes de habilidades reutilizáveis',
    addPrompt: 'Adicionar novo prompt',
    addPromptSubtitle: 'Criar um novo documento de prompt',
    addSkill: 'Adicionar nova habilidade',
    addSkillSubtitle: 'Criar um novo pacote de habilidade',
    newTemplateSubtitle: 'Crie um modelo slash reutilizável',
    noPrompts: 'Ainda não há prompts',
    noPromptsSubtitle: 'Crie um prompt para começar a montar modelos e adições ao prompt do sistema.',
    noSkills: 'Ainda não há habilidades',
    noSkillsSubtitle: 'Crie um pacote de habilidade para reutilizar instruções do SKILL.md.',
    imported: 'Importado',
    builtIn: 'Integrado',
    general: 'Geral',
    promptNameLabel: 'Nome do prompt',
    promptContent: 'Conteúdo do prompt',
    skillNameLabel: 'Nome da habilidade',
    skillContent: 'Conteúdo do SKILL.md',
    supportingFiles: 'Arquivos de apoio',
    supportingFilesEmptyTitle: 'Ainda não há arquivos de apoio',
    supportingFilesEmptySubtitle: 'Adicione arquivos reutilizáveis para exportar junto com esta habilidade.',
    supportingFilesSaveFirstTitle: 'Salve esta habilidade primeiro',
    supportingFilesSaveFirstSubtitle: 'Crie a habilidade antes de adicionar arquivos de apoio.',
    addSupportingFile: 'Adicionar arquivo de apoio',
    addSupportingFileSubtitle: 'Criar outro arquivo dentro deste pacote de habilidade',
    editSupportingFile: 'Editar arquivo de apoio',
    newSupportingFile: 'Novo arquivo de apoio',
    supportingFilePathLabel: 'Caminho do arquivo',
    supportingFilePathPlaceholder: 'templates/review.md',
    supportingFileContent: 'Conteúdo do arquivo',
    supportingFileTextSubtitle: 'Arquivo de texto',
    supportingFileBinarySubtitle: 'Arquivo binário · somente exportação',
    deleteSupportingFileTitle: 'Excluir arquivo de apoio?',
    deleteSupportingFileConfirm: 'Isso remove o arquivo do pacote de habilidade.',
    linkedAssetsCount: ({ count }: { count: number }) => `${count} exportação${count === 1 ? '' : 'ões'}`,
    manageExternalAssets: 'Gerenciar recursos externos',
    deleteLibraryItemTitle: 'Excluir item da biblioteca?',
    deleteLibraryItemBody: 'Isso remove o item da sua biblioteca e desvincula modelos ou adições ao prompt do sistema que o utilizam.',
    folders: 'Pastas',
    foldersSubtitle: 'Organize prompts e habilidades em pastas nomeadas',
    addFolder: 'Adicionar pasta',
    addFolderSubtitle: 'Crie uma pasta reutilizável para itens da biblioteca',
    foldersEmptyTitle: 'Ainda não há pastas',
    foldersEmptySubtitle: 'Crie uma pasta para organizar prompts e habilidades.',
    renameFolder: 'Renomear pasta',
    deleteFolderTitle: 'Excluir pasta?',
    deleteFolderBody: 'Isso removerá a pasta dos prompts e habilidades que a utilizam.',
    folderUsageCount: ({ count }: { count: number }) => `${count} item${count === 1 ? '' : 'ns'}`,
    folderLabel: 'Pasta',
    folderPlaceholder: 'Nome da pasta',
    tagsLabel: 'Etiquetas',
    tagsPlaceholder: 'tag-um, tag-dois',
    addToStackSubtitle: 'Escolha um prompt ou habilidade para adicionar aqui',
    externalAssetsImportAction: 'Importar',
    externalAssetsLinkedTo: ({ title }: { title: string }) => `Vinculado a ${title}`,
    externalAssetsExportTarget: 'Destino',
    externalAssetsInstallMethod: 'Método de instalação',
    externalAssetsInstallMethodCopy: 'Copiar arquivos',
    externalAssetsInstallMethodCopySubtitle: 'Grava uma cópia independente no destino selecionado',
    externalAssetsInstallMethodSymlink: 'Link simbólico (recomendado)',
    externalAssetsInstallMethodSymlinkSubtitle: 'Vincula o destino a uma cópia gerida pelo Happier para atualizações mais simples',
    registriesAddGitSourceSubtitle: 'Adicione um repositório Git ou checkout local como fonte de registro',
    registriesSourceTitleLabel: 'Título da fonte',
    registriesSourceUrlLabel: 'URL do repositório ou caminho local',
    registriesSearchLabel: 'Pesquisar no registro',
    registriesSearchPlaceholder: 'Pesquise habilidades (por exemplo: design)',
    registriesItemSource: 'Repositório de origem',
    registriesItemPath: 'Caminho do registro',
    registriesItemFiles: 'Arquivos de apoio',
    registriesItemPreview: 'Pré-visualização do SKILL.md',
    registriesItemPreviewUnavailable: 'Nenhuma prévia de SKILL.md está disponível para este item do registro.',
    registriesItemImportSubtitle: 'Importe este pacote de habilidade para a biblioteca do Happier',
    registriesItemInstallAction: 'Instalar na máquina',
    registriesItemInstallConfirmTitle: 'Instalar item do registro?',
    registriesItemInstallConfirmBody: 'Isso importa a habilidade para a sua biblioteca e a instala no destino de máquina selecionado.',
    templateTargetPromptLabel: 'Prompt de destino',
    templateTargetPromptPlaceholder: 'Selecione um prompt',
    editSelectedPrompt: 'Editar prompt selecionado',
    editSelectedPromptDisabled: 'Selecione um prompt primeiro',
    templateNameLabel: 'Nome do modelo',
    templateTokenLabel: 'Comando slash',
    templatesEmptyTitle: 'Ainda não há modelos',
    templatesEmptySubtitle: 'Crie um modelo slash para inserir prompts rapidamente.',
    librarySearchPlaceholder: 'Pesquisar na biblioteca',
  },
} as const;

const sessionHandoffTranslationExtensions = {
  pt: {
    transferSessionData: {
      title: "Transferir dados da sessão",
      subtitle: "Copia o histórico de conversa desta sessão para a outra máquina. Desative se já estiver lá.",
      checking: "Verificando o suporte nas duas máquinas…",
      agentRequiresTransfer: "Este Agente requer a transferência dos dados da sessão entre máquinas.",
      updateRequired: "Atualize o Happier nas duas máquinas para desativar esta opção.",
      sessionMissing: "O histórico desta sessão não está na máquina de destino. Ative “Transferir dados da sessão” e tente novamente.",
      workspaceRequiresTransfer: "Ative “Transferir dados da sessão” para copiar ou sincronizar arquivos do espaço de trabalho.",
    },
    activeWarning: {
      title: 'Esta sessão ainda está em execução aqui',
      message: 'A transferência vai parar esta sessão nesta máquina antes de transferi-la para a máquina selecionada.',
      confirm: 'Transferir e parar aqui',
    },
    progress: {
      title: 'Transferindo sessao',
      message: 'Preparando a maquina de destino e movendo o estado da sessao.',
      planned: 'Planejado',
      transferred: 'Transferido',
      remaining: 'Restante',
      timeline: {
        scanSource: 'Escaneando origem',
        plan: 'Planejando mudanças',
        transferBlobs: 'Transferindo arquivos',
        stageTarget: 'Preparando destino',
        apply: 'Aplicando mudanças',
        importSession: 'Importando sessão',
        finalize: 'Finalizando',
      },
    },
    failure: {
      title: 'Falha ao transferir a sessao',
      message: 'Nao foi possivel concluir a transferencia. Voce pode tentar novamente.',
    },
    recovery: {
      title: 'A sessão foi parada aqui antes de a transferência ser concluída',
      messageAfterSourceStop:
        'O Happier já parou esta sessão nesta máquina, mas não conseguiu concluir a inicialização na máquina de destino. Reinicie-a aqui ou mantenha-a parada enquanto recupera a máquina de destino.',
      restartOnSource: 'Reiniciar na origem',
      keepStopped: 'Manter parada',
    },
  },
} as const;

const settingsSessionHandoffTranslationExtensions = {
  pt: {
    title: 'Transferencia de sessao',
    groupTitle: 'Transferencia de sessao',
    groupFooter: 'Escolha as opcoes padrao para mover uma sessao entre maquinas.',
    entrySubtitle: 'Abrir padroes de transferencia',
    workspaceTransfer: {
      groupTitle: 'Transferencia do espaco de trabalho',
      groupFooter: 'Decida se a transferencia deve copiar o espaco de trabalho e como os conflitos devem ser tratados por padrao.',
      title: 'Transferir espaco de trabalho',
      enabledSubtitle: 'Copie o espaco de trabalho para a maquina de destino por padrao.',
      disabledSubtitle: 'Mantenha o espaco de trabalho de destino inalterado por padrao.',
      strategy: {
        title: 'Estrategia de transferencia do espaco de trabalho',
        subtitle: 'Escolha entre transferir um snapshot completo ou sincronizar apenas as alteracoes.',
        transferSnapshotTitle: 'Transferir snapshot',
        transferSnapshotSubtitle: 'Exporte e mova um snapshot completo do espaco de trabalho.',
        syncChangesTitle: 'Sincronizar alteracoes',
        syncChangesSubtitle: 'Compare origem e destino e aplique apenas as alteracoes unidirecionais necessarias.',
      },
    },
    conflictPolicy: {
      title: 'Politica de conflito do espaco de trabalho',
      subtitle: 'Escolha o que acontece quando o caminho de destino ja existe.',
      createSiblingCopyTitle: 'Criar copia adjacente',
      createSiblingCopySubtitle: 'Preserve o caminho de destino existente e crie uma copia adjacente para a transferencia.',
      replaceExistingTitle: 'Substituir caminho existente',
      replaceExistingSubtitle: 'Substitua o caminho de destino existente apos a confirmacao.',
    },
    includeIgnoredMode: {
      title: 'Arquivos ignorados',
      subtitle: 'Escolha como os arquivos ignorados pelo git sao tratados durante a transferencia do espaco de trabalho.',
      excludeTitle: 'Excluir arquivos ignorados',
      excludeSubtitle: 'Ignorar arquivos ignorados por padrao.',
      includeSelectedTitle: 'Incluir arquivos ignorados selecionados',
      includeSelectedSubtitle: 'Copie apenas os caminhos ignorados que correspondem aos globs configurados.',
      globsTitle: 'Globs de inclusao de ignorados',
      globsPlaceholder: 'dist/**, .env.local',
    },
    directTargetMode: {
      title: 'Modo de destino para sessao direta',
      subtitle: 'Escolha o que deve acontecer ao transferir uma sessao direta.',
      groupTitle: 'Transferencia de sessao direta',
      groupFooter: 'Aplica-se apenas quando a sessao de origem esta atualmente em modo direto.',
      keepDirectTitle: 'Manter direta',
      keepDirectSubtitle: 'Retome o destino como uma sessao direta quando o provedor oferecer suporte.',
      convertToPersistedTitle: 'Converter para Happier',
      convertToPersistedSubtitle: 'Importe a transcrição e continue como uma sessão do Happier.',
    },
  },
} as const;

/**
 * Portuguese plural helper function
 * Portuguese (Brazilian) has 2 plural forms: singular, plural
 * @param options - Object containing count, singular, and plural forms
 * @returns The appropriate form based on Portuguese plural rules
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
 * Portuguese (Brazilian) translations for the Happier app
 * Must match the exact structure of the English translations
 */
export const pt: TranslationStructure = {
    keepOrLetGo: {
        cardLeaves: ({ date, tab }: { date: string; tab: string }) => `Sai do Happier Cloud em ${date} e continua na sua lista, em ${tab}.`,
        localLeaving: ({ count }: { count: number }) => `${count} sessões guardadas expiram em breve`,
        localKeepFor: ({ days }: { days: number }) => `Guardar por mais ${days} dias`,
        localLetGoHint: 'O agente pode eliminar este registo na data prevista.',
        localDecisionsSaved: 'As tuas escolhas foram guardadas.',
        localSessionLabel: ({ id }: { id: string }) => `Sessão ${id}`,
        localKeepSession: 'Guardar esta sessão local',
        footLeavingTitle: ({ count }: { count: number }) => (count === 1 ? '1 sessão saindo' : `${count} sessões saindo`),
        footLeavingDetail: ({ date }: { date: string }) => `da nuvem a partir de ${date}`,
        review: 'Revisar',
        dismiss: 'Dispensar',
        learnMore: 'Saiba mais',
        policyFoot: ({ date, days, serverName }: { date: string; days: number; serverName: string }) => `A partir de ${date}, ${serverName} mantém as sessões por ${days} dias após a última atividade. As mais antigas saem da nuvem e continuam na sua lista.`,
        rowLeaves: ({ date }: { date: string }) => `Sai em ${date}`,
        open: 'Abrir',
        openA11y: ({ title }: { title: string }) => `Abrir ${title}`,
        openPreviewNote: 'Abre a sessão real',
        viewCards: 'Cartões',
        viewList: 'Lista',
        kept: 'Mantida',
        letRestGo: ({ count }: { count: number }) => `Deixar ir as outras ${count}`,
        rowLeavingNow: 'Saindo agora',
        sheetTitle: "Saindo do Happier Cloud",
        sheetSubtitle: "Estas sessões vão sair do Happier Cloud em breve. Suas cópias locais ficam na sua máquina — fixe as que você quer manter sincronizadas entre dispositivos.",
        leavesStaysOnMachine: ({ date, machine }: { date: string; machine: string }) => `Sai do Cloud em ${date} · fica em ${machine}`,
        leavesStaysOnYourMachine: ({ date }: { date: string }) => `Sai do Cloud em ${date} · fica na sua máquina`,
        leavesNoLocalCopy: ({ date }: { date: string }) => `Sai do Cloud em ${date} · sem cópia local — fixe para manter`,
        leavesStaysInList: ({ date }: { date: string }) => `Sai do Cloud em ${date} · continua na sua lista`,
        cardLastActive: ({ date }: { date: string }) => `última atividade em ${date}`,
        keep: 'Manter',
        letGo: 'Deixar ir',
        keepInCloud: "Manter no Cloud",
        keptInCloud: "No Cloud",
        localOnly: "Só local",
        restLocalOnly: ({ count }: { count: number }) => `Deixar as outras ${count} só no local`,
        keepHint: 'Fixa esta sessão para que ela fique no Happier Cloud.',
        letGoHint: "Nada muda agora. Ela sai do Happier Cloud na data dela e continua na sua lista.",
        swipeHint: 'Deslize para a direita para manter e para a esquerda para deixar ir.',
        getPlus: 'Obter o Plus',
        loadFailed: 'Não foi possível carregar as sessões que vão sair.',
        allSetTitle: 'Tudo certo.',
        allSetSummary: ({ kept, letGo, date, sameDay }: { kept: number; letGo: number; date: string; sameDay: boolean }) => {
            const keptPart = `${kept} no Cloud`;
            if (letGo === 0) return keptPart;
            const letGoPart = `${letGo} só no local, ${letGo === 1 ? 'sai' : 'saem'} do Happier Cloud ${sameDay ? `em ${date}` : `até ${date}`}.`;
            return kept === 0 ? letGoPart : `${keptPart} · ${letGoPart}`;
        },
    },
    supporterAsk: {
        notNow: "Agora não",
        starTitle: "Você está gostando do Happier?",
        starBody: "Uma estrela no GitHub ajuda outros desenvolvedores a encontrá-lo.",
        supportTitle: "Apoie o desenvolvimento do Happier",
        supportBody: "O Happier tem código aberto e é desenvolvido de forma independente. Se ele é útil para você, torne-se apoiador para ajudar a manter o projeto.",
        supportAction: "Apoiar o Happier",
        star: "Dar uma estrela",
        starring: "Adicionando estrela…",
        thankYou: "Obrigado",
        openGithub: "Abrir o GitHub",
        starringAs: ({ login }: { login: string }) => `como @${login} · GitHub CLI`,
        starWithCount: ({ count }: { count: string }) => `Dar uma estrela · ${count}`,
    },
    planSurface: {
        claimGitHubSponsor: "Patrocinou ou contribuiu no GitHub?",
        restorePurchases: "Restaurar compras",
        titlePlans: 'Planos e Apoiador',
        titleSupport: 'Apoie o Happier',
        rowSubtitlePlans: 'Seu plano, seu histórico e o pacote de Apoiador',
        rowSubtitleSupport: 'Apoie o Happier e ganhe o pacote de Apoiador',
        free: 'Grátis',
        selfHosted: 'Auto-hospedado',
        chipPlanNumber: ({ plan, number }: { plan: string; number: string }) => `${plan} · Nº ${number}`,
        chipSupporterNumber: ({ number }: { number: string }) => `Apoiador · Nº ${number}`,
        noLimit: 'Sem limite',
        days: ({ count }: { count: number }) => (count === 1 ? '1 dia' : `${count} dias`),
        daysShort: ({ count }: { count: number }) => `${count} d`,
        years: ({ count }: { count: number }) => (count === 1 ? '1 ano' : `${count} anos`),
        historyTitle: 'Seu histórico no Happier Cloud',
        selfHistoryTitle: 'Seu histórico neste servidor',
        statSessions: 'sessões no Happier Cloud',
        statPinsOf: ({ limit }: { limit: string }) => `de ${limit} fixados`,
        statPins: 'fixados',
        statFilesOf: ({ limit }: { limit: string }) => `de ${limit}, arquivos`,
        keptFor: ({ period }: { period: string }) => `Mantidas por ${period} após o último uso`,
        leavingOn: ({ count, date }: { count: number; date: string }) =>
            `${count} ${count === 1 ? 'sai' : 'saem'} em ${date}`,
        reviewLeaving: ({ count }: { count: number }) => `Revisar as ${count} que vão sair`,
        ribbonAxisStart: ({ days }: { days: number }) => `${days} dias atrás`,
        ribbonAxisToday: 'Hoje',
        ribbonEdge: ({ days }: { days: number }) => `${days} dias · sai da nuvem`,
        ribbonKeySession: 'uma sessão',
        ribbonKeyPinned: 'fixada, fica',
        ribbonKeyLeaving: 'sai este mês',
        ribbonEmpty: 'Suas sessões vão aparecer aqui',
        ribbonA11y: ({ sessions, pinned, leaving }: { sessions: number; pinned: number; leaving: number }) =>
            `${sessions} sessões nos últimos 90 dias, ${pinned} fixadas, ${leaving} saindo em breve`,
        ribbonUnavailable: 'O gráfico do seu histórico não está disponível agora.',
        exportEverything: 'Exportar tudo',
        keepMoreTitle: 'Guarde mais',
        keepMoreLeadFree: ({ plans }: { plans: string }) =>
            `Todos os recursos já são seus. ${plans} guardam mais do seu histórico nos nossos servidores e incluem o pacote de Apoiador.`,
        keepMoreLeadSupporter: ({ plans }: { plans: string }) =>
            `Todos os recursos já são seus. ${plans} guardam mais do seu histórico nos nossos servidores.`,
        keepMoreLeadMember: ({ plan }: { plan: string }) => `${plan} guarda mais sessões, mais fixados e mais espaço para arquivos.`,
        ladderSessions: 'Sessões',
        ladderSessionsHint: 'após a última atividade',
        ladderSubagents: 'Transcrições de subagentes',
        ladderPins: 'Fixados',
        ladderFiles: 'Arquivos e artefatos',
        ladderPack: 'Pacote de Apoiador',
        included: 'Incluído',
        notIncluded: 'Não incluído',
        yourPlan: 'Seu plano',
        you: 'Você',
        perMonth: 'por mês',
        getPlan: ({ plan }: { plan: string }) => `Assinar ${plan}`,
        switchToPlan: ({ plan }: { plan: string }) => `Mudar para ${plan}`,
        planPricePerMonth: ({ price }: { price: string }) => `${price} por mês`,
        billedMonthly: ({ days }: { days: number }) =>
            `Cobrança mensal, renovada até você cancelar. Se você cancelar, seu histórico fica nos limites do seu plano por ${days} dias e depois valem os limites do Grátis.`,
        termsOfUse: 'Termos de uso',
        termsOfUseEula: 'Termos de uso (EULA)',
        storePurchaseUnavailable: 'Ainda não é possível comprar planos neste app.',
        memberTitle: 'Seu plano',
        thankYouName: ({ name }: { name: string }) => `Obrigado, ${name}.`,
        thankYou: 'Obrigado.',
        memberBody: ({ plan, period }: { plan: string; period: string }) =>
            `${plan} guarda ${period} do seu histórico nos nossos servidores e ajuda a manter o Happier Cloud grátis para todo mundo.`,
        renews: 'Renova em',
        ends: 'Termina em',
        renewsValue: ({ date, price }: { date: string; price: string }) => `${date} · ${price} por mês`,
        billedBy: 'Cobrado por',
        billedByWeb: 'Compra na web',
        billedByAppStore: 'App Store',
        billedByPlay: 'Google Play',
        billedByHappier: 'Happier',
        ifYouCancel: 'Se você cancelar',
        nothingLeavesFor: ({ days }: { days: number }) => `Nada sai por ${days} dias`,
        endsGrace: ({ date, days }: { date: string; days: number }) => `Termina em ${date}. Nada sai nos ${days} dias seguintes.`,
        overdue: 'Não conseguimos confirmar seu último pagamento. Atualize seu cartão ou verifique de novo.',
        manage: 'Gerenciar',
        checkAgain: 'Verificar de novo',
        cancel: 'Cancelar',
        pendingLine: 'Conclua no navegador. Esta página atualiza quando terminar.',
        packTitle: 'Seu pacote de Apoiador',
        perkNumber: 'Um número de apoiador permanente',
        perkNumberBody: 'Seu para sempre, nunca dado a mais ninguém.',
        perkNumberShort: 'Um número de apoiador',
        perkPass: 'Passe e selo de Apoiador',
        perkPassBody: 'No app, no seu perfil e ao redor do seu avatar.',
        perkPassShort: 'Passe e selo',
        perkListed: 'Listado em happier.dev/supporters',
        perkListedBody: ({ number }: { number: string }) => `Com sua própria página em /s/${number}, se você quiser.`,
        perkListedShort: 'Página pública de supporter',
        perkCredits: 'Seu nome nos créditos',
        perkCreditsBody: 'Sobre › Créditos e o mural do README, se você quiser.',
        perkCreditsShort: 'Nome nos créditos',
        supportTitle: 'Apoie o Happier',
        packHeadline: 'Pacote de Apoiador',
        packBody: 'Um pacote digital que é seu, a partir de qualquer servidor, todo mês ou uma vez. Qualquer valor ganha o mesmo pacote:',
        cloudPlanIncludesPack: ({ plan, price }: { plan: string; price: string }) =>
            `No Happier Cloud, o ${plan} inclui este pacote e guarda mais histórico, por ${price}.`,
        supportCta: 'Apoie o Happier',
        fromAmount: ({ amount }: { amount: string }) => `A partir de ${amount}, todo mês ou uma vez`,
        yourHistoryTitle: 'Seu histórico',
        exportFormats: 'Markdown + JSON',
        localHistory: 'Histórico local',
        localHistoryHint: 'Logs de agentes nas suas máquinas',
        discordLinkTitle: 'Vincular o Discord',
        discordLinkFailed: 'Não foi possível abrir o Discord. Tente novamente em instantes.',
        supportAgain: "Apoiar de novo",
        planHeading: ({ plan }: { plan: string }) => `Happier ${plan}`,
        planRenewsLine: ({ date, price }: { date: string; price: string }) => `Renova em ${date} · ${price} por mês`,
        planEndsLine: ({ date }: { date: string }) => `Termina em ${date}`,
        creditsOptInTitle: "Aparecer nos créditos e no mural de apoiadores",
        creditsOptInSubtitle: "Exibido publicamente em happier.dev/supporters e nos créditos do app, com o nome que você escolher.",
        creditsOptInNameLabel: "Nome de exibição",
        creditsOptInNamePlaceholder: "Como você quer ser creditado",
        creditsOptInNameInvalid: "Use um nome de 1 a 48 caracteres.",
        creditsOptInSaved: "Salvo.",
        creditsOptInSaveFailed: "Não foi possível salvar. Tente novamente em instantes.",
        creditsOptInLoadFailed: "Não foi possível carregar esta configuração. Tente mais tarde.",
        ringTitle: 'Anel de Apoiador',
        ringSubtitle: 'Um anel discreto ao redor do seu avatar para as pessoas com quem você trabalha',
        ringFailed: 'Não foi possível mudar o anel. Tente de novo.',
        readFailedTitle: 'Não foi possível carregar seu plano',
        readFailedBody: 'Nada mudou no seu histórico. Tente de novo em instantes.',
        retry: 'Tentar de novo',
        refreshFailedLine: ({ time }: { time: string }) => `Não foi possível atualizar · dados das ${time}`,
        checkoutUnavailable: 'A compra ainda não está disponível. Volte em breve.',
        checkoutOpenFailed: 'Não foi possível abrir a página de compra.',
        manageOpenFailed: 'Não foi possível abrir a página de cobrança.',
        checkFailed: 'Não foi possível verificar agora. Tente de novo em instantes.',
        passA11y: ({ edition, number, name, since }: { edition: string; number: string; name: string; since: string }) =>
            `Passe Happier ${edition}, número ${number}, ${name}, desde ${since}`,
        passBlankA11y: 'Passe Happier de Apoiador, antes de você entrar',
        passSupporterNo: 'Apoiador Nº',
        passContributorNo: 'Contribuidor Nº',
        passName: 'Nome',
        passSince: 'Desde',
        supportingForMonths: ({ count, since }: { count: number; since: string }) => `Apoiando há ${count} ${count === 1 ? 'mês' : 'meses'} · desde ${since}`,
        supporterSinceYear: ({ year }: { year: number }) => `Apoiador desde ${year}`,
        passYou: 'Você',
        passToday: 'Hoje',
        passSupporterEdition: 'Apoiador',
        passContributorEdition: 'Contribuidor',
        passSavePng: "Salvar PNG",
        passSaveSvg: "Salvar SVG",
        passShare: "Compartilhar passe",
        passShareTitle: "Compartilhe seu passe",
        passExportFailed: "Não foi possível salvar seu passe. Tente novamente.",
        walletAddApple: "Adicionar à Apple Wallet",
        walletAddGoogle: "Adicionar à Carteira do Google",
        walletFailed: "Não foi possível adicionar seu passe à carteira. Tente novamente.",
        copySupporterCode: "Copiar código de apoiador",
        supporterCodeCopied: "Copiado",
        supporterCodeCopyFailed: "Não foi possível copiar seu código de apoiador. Tente novamente.",
        passPreviewCaption: "Prévia do seu passe",
        alreadySupporterTitle: "Já é apoiador",
        pasteSupporterCodeRow: "Colar um código de apoiador",
        sheetTitle: 'Apoie o Happier',
        sheetSubtitle: 'Qualquer valor desbloqueia o pacote Supporter completo: seu número permanente, um passe que você pode personalizar, um selo e seu nome nos créditos.',
        monthly: 'Todo mês',
        once: 'Uma vez',
        otherAmount: 'Outro',
        suggested: 'Sugerido',
        amountLabel: 'Valor em dólares',
        minimumAmount: ({ amount }: { amount: string }) => `O mínimo é ${amount}`,
        payMonthly: ({ amount }: { amount: string }) => `Apoiar com ${amount} por mês`,
        payOnce: ({ amount }: { amount: string }) => `Apoiar com ${amount}`,
        alreadySupporter: 'Já é apoiador?',
        pasteCode: 'Cole seu código de apoiador',
        applyCode: 'Aplicar',
        codeInvalid: 'Esse código não parece certo. Ele tem 32 letras e números.',
        codeNotFound: 'Ainda não encontramos esse código. Se você acabou de concluir a compra, tente de novo em um minuto.',
        codeConflict: 'Esta conta já tem outro código de apoiador.',
        thanksTitle: 'Obrigado.',
        thanksAgainTitle: 'Obrigado, mais uma vez.',
        thanksNumberPending: 'Seu número aparecerá no seu passe assim que a loja confirmar sua compra.',
        thanksNumberLine: ({ number }: { number: string }) => `Apoiador Nº ${number}`,
        thanksBody: ({ number }: { number: string }) => `Você é o apoiador Nº ${number}. O pacote é seu para sempre.`,
        contributorHeadline: 'Colaborador do Happier',
        contributorBody: 'Obrigado por construir o Happier com a gente. Seu pull request mesclado garantiu este passe permanente e todos os benefícios de Supporter:',
        contributorPerkNumber: 'Um número de colaborador',
        contributorPerkRing: 'Anel de avatar prateado',
        contributorPerkIcons: 'Ícones alternativos',
        contributorPerkListed: 'Página de colaboradores',
        contributorPerkDiscord: 'Cargo no Discord',
        contributorPerkExport: 'Exportar passe e Wallet',
        contributorRingTitle: 'Anel de colaborador',
        viewContributorsPage: 'Ver a página de colaboradores',
        thanksRingHint: 'As pessoas com quem você trabalha veem um anel discreto ao redor do seu avatar. Você pode desativá-lo quando quiser.',
        done: 'Concluído',
        creditsTitle: 'Créditos',
        creditsSubtitle: 'As pessoas que apoiam o Happier',
        creditsEmpty: 'Seja o primeiro nome aqui.',
        creditsLoadFailed: 'Não foi possível carregar os créditos.',
        creditsSince: ({ year }: { year: string }) => `Desde ${year}`,
        storyNumberInvite: 'Garanta um dos primeiros números de supporter. Ele é seu para sempre.',
        sheetHeadline: 'Apoie o desenvolvimento open source independente',
        passStyleLabel: 'Escolha o estilo do seu passe',
        passStyleGlyphNumber: 'Número de glifos',
        passStyleGlyphSunrise: 'Nascer de glifos',
        passStyleSmilePlanet: 'Planeta sorridente',
        passStyleDawnHalftone: 'Aurora em retícula',
        passStyleHoloFoil: 'Holográfico',
        passStyleStarChart: 'Carta celeste',
        passStyleEmbossedNumber: 'Número em relevo',
        storyLede: 'O Happier é independente e open source, feito para quem desenvolve com ele todos os dias.',
        storyBodySelf: 'Todos os recursos são gratuitos em todos os seus dispositivos e no seu próprio servidor, com licença MIT. Os supporters financiam o trabalho diretamente, para o Happier seguir independente e sempre melhorando.',
        storyBodyCloud: 'Todos os recursos são gratuitos em todos os seus dispositivos e no seu próprio servidor, com licença MIT. Os planos Cloud e os supporters financiam o trabalho diretamente, para o Happier seguir independente e sempre melhorando.',
        storyFactOpenSource: 'Open source MIT',
        storyFactEverywhere: 'Tudo, em todo lugar',
        storyFactSupporters: 'Financiado por supporters',
        statSessionsSelf: 'sessões neste servidor',
        passFinishLabel: 'Acabamento do cartão',
        passFinishDark: 'Escuro',
        passFinishLight: 'Claro',
    },
    transcriptExport: {
        session: "Exportar esta sessão",
        selection: "Exportar seleção",
        localUnavailable: "A transcrição local não está disponível neste dispositivo",
        retry: "Tentar novamente",
        everything: "Exportar tudo",
        prepareConversion: "Preparar conversão para a nuvem",
        directDisabled: "As sessões diretas estão desativadas.",
        scopeLabel: 'O que exportar',
        scopeSession: 'Esta sessão',
        scopeSelection: ({ count }: { count: number }) => `Selecionadas · ${count}`,
        scopeEverything: 'Tudo',
        formatLabel: 'Formato',
        formatMarkdown: 'Markdown',
        formatJson: 'JSON',
        formatMarkdownHint: 'Legível, um título por mensagem.',
        formatJsonHint: 'Cada mensagem, chamada de ferramenta e horário.',
        zippedHint: 'Um arquivo por sessão, compactado.',
        subagents: 'Transcrições de subagentes',
        subagentsHint: 'Dentro da chamada de ferramenta que as iniciou',
        privacyLine: 'Descriptografado e gravado neste dispositivo. O servidor só envia mensagens criptografadas, como quando você rola.',
        export: 'Exportar',
        readingSession: 'Lendo a transcrição…',
        formattingSession: 'Formatando a transcrição…',
        savingSession: 'Salvando o arquivo…',
        stepReadSession: 'Ler a transcrição',
        stepReadEverything: 'Ler suas sessões',
        stepFormat: ({ format }: { format: string }) => `Formatar como ${format}`,
        stepSaveFile: 'Salvar o arquivo',
        stepSaveArchive: 'Compactar e salvar',
        progressOf: ({ done, total }: { done: number; total: number }) => `${done} de ${total} sessões`,
        progressCount: ({ count }: { count: number }) => (count === 1 ? '1 sessão' : `${count} sessões`),
        progressFailed: ({ count }: { count: number }) => `${count} não puderam ser lidas`,
        progressA11y: 'Progresso da exportação',
        readyTitle: 'Sua exportação está pronta',
        readySubtitle: 'Feita neste dispositivo. O servidor nunca a viu sem criptografia.',
        failedSummary: ({ count }: { count: number }) => (count === 1 ? '1 sessão não pôde ser exportada.' : `${count} sessões não puderam ser exportadas.`),
        errorLine: ({ message }: { message: string }) => `A exportação parou: ${message}`,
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
            composerAbortConfirm: 'Confirmar interrupção',
            composerFocus: 'Focar compositor',
            composerSendImmediate: 'Envio alternativo (fila / orientar)',
            composerSendInterrupt: 'Interromper e enviar',
            composerSendAlternateAfterSend: "Enviar e começar outra / abrir",
            composerSendPending: 'Enviar para a fila pendente',
            commandPaletteOpen: 'Abrir paleta de comandos',
            modeCycle: 'Alternar modo',
            shortcutsHelpOpen: 'Abrir ajuda de atalhos',
            sessionNew: 'Criar nova sessão',
            sessionMruNext: 'Próxima sessão recente',
            sessionMruPrevious: 'Sessão recente anterior',
            sessionVisibleNext: 'Próxima sessão visível',
            sessionVisiblePrevious: 'Sessão visível anterior',
            sessionsRowMoveUp: 'Move selected row up',
            sessionsRowMoveDown: 'Move selected row down',
            sessionsRowMoveToFolder: 'Move selected row to folder',
            sessionsRowMoveToWorkspaceRoot: 'Move selected row to workspace root',
            sessionsSelectionToggleFocused: 'Selecionar a sessão em foco',
            sessionsSelectionExtendUp: 'Estender a seleção de sessões para cima',
            sessionsSelectionExtendDown: 'Estender a seleção de sessões para baixo',
            sessionsSelectionSelectAll: 'Selecionar todas as sessões visíveis',
            sessionsSelectionClear: 'Limpar seleção de sessões',
            settingsOpen: 'Abrir configurações',
            transcriptScrollBottom: 'Ir para o fim da transcrição',
            transcriptScrollPageDown: 'Descer uma página na transcrição',
            transcriptScrollPageUp: 'Subir uma página na transcrição',
            transcriptScrollTop: 'Ir para o início da transcrição',
        },
    },

  tabs: {
    // Tab navigation labels
    inbox: "Caixa de entrada",
    friends: "Amigos",
    sessions: "Sessões",
    settings: "Configurações",
  },

  transcript: {

    quote: {

      action: 'Citar',

      actionA11y: 'Citar o texto selecionado na sua mensagem',

    },

    selection: {

      enterA11y: 'Entrar no modo de seleção',

      exitA11y: 'Sair do modo de seleção',

      rowA11y: ({ role, preview }: { role: string; preview: string }) => `${role}: ${preview}`,

      selectedCount: ({ count }: { count: number }) => count === 1 ? '1 mensagem selecionada' : `${count} mensagens selecionadas`,

      selectAll: 'Selecionar tudo',

      deselectAll: 'Desmarcar tudo',

      cancel: 'Cancelar',

      copy: 'Copiar',

      copyA11y: ({ count }: { count: number }) => count === 1 ? 'Copiar 1 mensagem' : `Copiar ${count} mensagens`,

      send: 'Enviar',

      sendA11y: ({ count }: { count: number }) => count === 1 ? 'Enviar 1 mensagem para outra sessão' : `Enviar ${count} mensagens para outra sessão`,

      copySuccess: 'Copiado',

      copyFailed: 'Falha ao copiar',

      sendTo: {

        modalTitle: 'Enviar para sessão',

        modalSubtitle: 'Adicionar as mensagens selecionadas ao rascunho de outra sessão',

        newSession: 'Nova sessão',

        newSessionSubtitle: 'Adicionar ao rascunho da nova sessão',

        searchPlaceholder: 'Pesquisar sessões...',

        noResults: 'Nenhuma sessão correspondente',

        currentExcluded: 'Sessão atual não exibida',

        preview: 'Prévia',

        previewNote: 'Isto aparecerá no compositor de destino',

        addNote: 'Adicionar uma nota (opcional)',

        addNotePlaceholder: 'Digite uma nota para adicionar antes...',

        send: 'Enviar',

        cancel: 'Cancelar',

        sendFailed: 'Falha ao enviar',

        sendSuccessNavigating: 'Enviado — abrindo sessão',

      },

    },

    progress: {

      catchingUp: 'Pondo em dia…',

    },

    unsupportedContent: {
      unparsedUserMessage: 'Mensagem do usuário não analisada',
      unparsedAgentMessage: 'Mensagem do assistente não analisada',
      unsupportedAgentOutput: 'Saída não suportada',
      unsupportedTranscriptRecord: 'Registro não suportado',
    },

  },


  inbox: {
    // Inbox screen
    emptyTitle: "Tudo em dia",
    emptyDescription: "Nenhuma solicitação ou atualização pendente no momento.",
    approvals: "Aprovações",
    permissions: "Permissões",
    errors: "Erros",
    markAllRead: "Marcar tudo como lido",
    openInbox: "Abrir caixa de entrada",
    updates: "Atividade",
    actionOperations: {
      sections: { inProgress: "Em andamento", needsAttention: "Requer atenção", recent: "Recentes" },
      clearRecent: "Limpar recentes",
      status: { accepted: "Aceita", running: "Em andamento", succeeded: "Concluída", failed: "Falhou", cancelled: "Cancelada", reconnecting: "A reconectar", unavailable: "Estado indisponível", setupNeedsAttention: "Sessão criada; a configuração requer atenção" },
      empty: "As ações de longa duração aparecerão aqui.",
      openHint: "Abre os detalhes da ação",
      stop: "Parar",
      dismiss: "Ocultar",
      stopFailed: "Não foi possível parar esta operação. Ela pode ainda estar em execução.",
      detail: { status: "Estado", progress: "Progresso", error: "Erro", warning: "Aviso", result: "Resultado", recoveryReference: "Referência de recuperação" },
    },
  },

  approvals: {
    title: "Aprovação",
    untitled: "Aprovação sem título",
    details: "Detalhes",
    fieldStatus: "Estado",
    fieldAction: "Ação",
    fieldFailureReason: "Motivo da falha",
    approve: "Aprovar",
    reject: "Rejeitar",
    loadError: "Falha ao carregar a aprovação.",
    decisionError: "Falha ao atualizar a aprovação.",
    confirmApproveTitle: "Aprovar solicitação?",
    confirmApproveBody: "Isso executará a ação solicitada.",
    confirmRejectTitle: "Rejeitar solicitação?",
    confirmRejectBody: "Isso rejeitará a solicitação.",
    status: {
      open: "Pendente",
      approved: "Aprovada",
      rejected: "Rejeitada",
      executed: "Executada",
      failed: "Falhou",
      canceled: "Cancelada",
    },
  },

  promptLibrary: {
    sections: "Seções",
    library: "Biblioteca",
    librarySubtitle: "Gerencie prompts e habilidades",
    create: "Criar",
    newPrompt: "Novo prompt",
    newSkill: "Nova habilidade",
    prompts: "Instruções",
    skills: "Habilidades",
    untitledPrompt: "Prompt sem título",
    untitledSkill: "Habilidade sem título",
    origin: "Origem",
    schema: "Esquema",
    editPrompt: "Editar prompt",
    editSkill: "Editar habilidade",
    titlePlaceholder: "Título",
	    saveError: "Falha ao salvar.",
	    templates: "Modelos",
	    templatesSubtitle: "Crie e gerencie modelos /slash",
	    newTemplate: "Novo modelo",
	    stacks: "Pilhas",
	    stacksSubtitle: "Anexe prompts e habilidades a sessões e perfis",
        externalAssets: "Recursos externos",
        externalAssetsSubtitle: "Importe skills e recursos de prompt de máquinas conectadas",
        externalAssetsContext: "Contexto de descoberta",
        externalAssetsMachine: "Máquina",
        externalAssetsScope: "Escopo",
        externalAssetsProjectScope: "Projeto",
        externalAssetsProjectScopeSubtitle: "Descubra recursos dentro do caminho de um workspace",
        externalAssetsUserScope: "Usuário",
        externalAssetsUserScopeSubtitle: "Descubra recursos em pastas no nível do usuário",
        externalAssetsProjectDirectory: "Diretório do projeto",
        externalAssetsProjectDirectoryRequired: "Escolha um diretório do projeto antes de importar ou exportar recursos com escopo de projeto.",
        externalAssetsRefresh: "Atualizar recursos externos",
        externalAssetsRefreshSubtitle: "Descubra recursos de prompt para a máquina e o escopo selecionados",
        externalAssetsTypes: "Tipos de recursos",
        externalAssetsNoMachine: "Selecione uma máquina para continuar.",
        externalAssetsNoTypes: "Nenhum tipo de recurso externo",
        externalAssetsNoTypesSubtitle: "Esta máquina ainda não expõe adaptadores de recursos de prompt.",
        externalAssetsNoItems: "Nenhum recurso externo encontrado",
        externalAssetsNoItemsSubtitle: "Atualize depois de escolher uma máquina, um escopo ou um diretório.",
        externalAssetsUnsupportedImport: "Aqui só é possível importar recursos de prompt baseados em bundle.",
        externalAssetsExportTitle: "Exportar recurso externo",
        externalAssetsExportOptions: "Opções de exportação",
        externalAssetsExportType: "Tipo de recurso",
        externalAssetsExportAction: "Exportar",
        externalAssetsExportConfirmTitle: "Exportar recurso externo?",
        externalAssetsExportConfirmBody: "Isto irá gravar o recurso de prompt selecionado na localização externa.",
        externalAssetsExportTargetPathPlaceholder: "Caminho de destino (ex.: review/code.md)",
        externalAssetsExportTargetNamePlaceholder: "Nome de destino (ex.: reviewer)",
        externalAssetsDeleteConfirmTitle: "Eliminar recurso externo?",
        externalAssetsDeleteConfirmBody: "Isto irá eliminar do disco o recurso externo ligado.",
        externalAssetsLinkedTitle: "Recurso externo ligado",
        registries: "Registros",
        registriesSubtitle: "Navegue pelos registros de skills e importe bundles para a biblioteca",
        registriesContext: "Contexto do registro",
        registriesNoMachine: "Selecione uma máquina para continuar.",
        registriesRefresh: "Atualizar registros",
        registriesRefreshSubtitle: "Carregue as fontes de registro integradas e configuradas para a máquina selecionada",
        registriesAddGitSource: "Adicionar fonte Git",
        registriesAddGitSourceAction: "Salvar fonte Git",
        registriesAddGitSourceActionSubtitle: "Salvar este repositório como fonte de registro",
        registriesAddGitSourceError: "Adicione um título e uma URL do repositório.",
        registriesSourceTitlePlaceholder: "Título da fonte",
        registriesSourceUrlPlaceholder: "URL do repositório ou caminho local",
        registriesSources: "Fontes",
        registriesNoSources: "Nenhuma fonte de registro carregada",
        registriesNoSourcesSubtitle: "Adicione uma fonte Git ou atualize para carregar as fontes integradas.",
        registriesItems: "Itens do registro",
        registriesNoItems: "Nenhum item do registro",
        registriesNoItemsSubtitle: "Selecione uma fonte para escanear as skills disponíveis.",
	    editTemplate: "Editar modelo",
    tokenPlaceholder: "Token (ex.: /daily)",
    codingStack: "Pilha de código",
    codingStackSubtitle: "Aplicado às sessões de código",
    voiceStack: "Pilha de voz",
    voiceStackSubtitle: "Aplicado ao Happier Voice",
    profileStacks: "Pilhas de perfil",
    profileStacksSubtitle: ({ count }: { count: number }) => `${count} perfil${count === 1 ? "" : "s"}`,
    profileStackCount: ({ count }: { count: number }) => `${count} item${count === 1 ? "" : "s"}`,
    noProfilesTitle: "Sem perfis",
    noProfilesSubtitle: "Crie um perfil para usar pilhas de perfil.",
    stackEntries: "Itens da pilha",
    stackPlacementSkill: "Instruções de habilidade",
    stackPlacementComposer: "Inserção no compositor",
    stackPlacementSystem: "Anexar ao sistema",
    stackEmptyTitle: "Nada nesta pilha",
    stackEmptySubtitle: "Adicione prompts ou habilidades para começar.",
    actions: "Ações",
    addToStack: "Adicionar à pilha",
    stackAlreadyContainsPrompt: "Esta pilha já contém esse item.",
    stackPickerNoPrompts: "Ainda não há prompts.",
    stackPickerNoSkills: "Ainda não há habilidades.",
    removeFromStack: "Remover da pilha?",
    removeFromStackConfirm: "Isso removerá o item da pilha.",
    deleteTemplate: "Excluir modelo?",
    deleteTemplateConfirm: "Isso excluirá o modelo.",
    templateTokenReserved: "Esse token é reservado.",
    templateTokenConflictsWithAction: "Esse token entra em conflito com uma ação integrada.",
    templateTokenDuplicate: "Esse token já está em uso.",
    templateTarget: "Prompt alvo",
    templateBehavior: "Comportamento",
    templateBehaviorInsert: "Inserir",
    templateBehaviorInsertOnSend: "Inserir ao enviar",
    templateBehaviorInsertAndSend: "Inserir e enviar",
    templateAllowArgs: "Permitir argumentos",
    templateAllowArgsSubtitle: "Se ativado, o texto após o token é passado como $args.",
        ...promptLibraryUxRefinementTranslationExtension.pt,
  },

  runs: {
    title: "Execuções",
    empty: "Nenhuma execução ainda.",
    showFinished: "Mostrar finalizadas",
    unknownMachine: "Máquina desconhecida",
    failedToLoad: "Falha ao carregar execuções",
    noMachinesAvailable: "Nenhuma máquina disponível.",
    groupLabel: ({ groupId }: { groupId: string }) => `Grupo ${groupId}`,
    serverTitle: ({ serverId }: { serverId: string }) => `Servidor ${serverId}`,
    machinesSubtitle: "Máquinas",
    openMachine: "Abrir máquina",
    a11y: {
      toggleFinished: "Alternar execuções finalizadas",
      refresh: "Atualizar execuções",
    },
    openSession: "Abrir sessão",
    sessionTitle: ({ sessionId }: { sessionId: string }) => `Sessão ${sessionId}`,
    runLabel: ({ runId }: { runId: string }) => `execução ${runId}`,
    detail: {
      pid: ({ pid }: { pid: number }) => `pid ${pid}`,
      cpu: ({ percent }: { percent: string }) => `${percent}% CPU`,
      memory: ({ megabytes }: { megabytes: number }) => `${megabytes} MB`,
    },
    runDetails: {
      failedToLoad: "Falha ao carregar a execução",
      latestToolResultTitle: "Último resultado da ferramenta",
      a11y: {
        refreshRun: "Atualizar execução",
      },
    },
    stop: {
      stopRunA11y: "Parar execução",
      stopLabel: "Parar execução",
      stoppingLabel: "Parando…",
      stopRunFailedTitle: "Falha ao parar a execução",
      stopRunFailedBody:
        "Parar esta execução via RPC da sessão falhou. Quer parar o processo inteiro da sessão? Isso é destrutivo e vai parar todas as execuções dessa sessão.",
      stopSession: "Parar sessão",
      failedToStopRun: "Falha ao parar a execução",
      failedToStopSession: "Falha ao parar a sessão",
    },
    send: {
      placeholder: "Enviar para a execução…",
      a11y: {
        sendToRun: "Enviar para a execução",
      },
      sendLabel: "Enviar",
      sendingLabel: "Enviando…",
      failedToSend: "Falha ao enviar",
    },
    delivery: {
      title: "Entrega",
      cardDelivery: ({ label }: { label: string }) => `Entrega: ${label}`,
      steerLabel: "Orientar",
      steerHelp:
        "Envie uma mensagem de orientação enquanto a execução estiver ocupada (se houver suporte).",
      interruptLabel: "Interromper",
      interruptHelp:
        "Cancele o turno atual e envie sua mensagem como um novo turno.",
      promptLabel: "Comando",
    },
  },

  sessionLog: {
    title: "Log da sessão",
    devModeRequiredTitle: "O modo desenvolvedor é obrigatório",
    devModeRequiredBody:
      "Ative o modo desenvolvedor nas configurações para ver os logs da sessão.",
    logPathTitle: "Caminho do log",
    unavailable: "Indisponível",
    logPathCopyLabel: "Caminho do log da sessão",
    refreshTailTitle: "Atualizar final do log",
    refreshTailSubtitle: ({ maxBytes }: { maxBytes: string }) =>
      `Ler os últimos ${maxBytes} bytes`,
    copyVisibleTitle: "Copiar log visível",
    copyVisibleSubtitleLoaded:
      "Copiar o trecho atual para a área de transferência",
    copyVisibleSubtitleEmpty: "Nenhum conteúdo de log carregado",
    copyLogLabel: "Log da sessão",
    statusTitle: "Status do log",
    readErrorTitle: "Erro de leitura",
    tailTitle: "Final do log",
    tailTitleTruncated: "Final do log (truncado)",
    noOutputYet: "(Ainda não há saída de log)",
    readFailed: "Falha ao ler o log da sessão",
  },

  automations: {
    openA11y: "Abrir automações",
    gate: {
      disabledTitle: "As automações estão desativadas",
      disabledBody:
        "Ative em Configurações e depois habilite Experimentos e Automações.",
    },
    edit: {
      title: "Editar automação",
      saveAutomationLabel: "Salvar automação",
      messageLabel: "MENSAGEM",
      messagePlaceholder: "Mensagem para enviar",
      messageHelpText:
        "Esta mensagem será colocada na fila da sessão como uma mensagem de usuário pendente.",
      updateFailed: "Falha ao atualizar a automação.",
      loadTemplateFailed: "Falha ao carregar o template da automação.",
    },
    form: {
      groupAutomationTitle: "Automação",
      groupScheduleTitle: "Agendamento",
      toggleEnableTitle: "Ativar automação",
      toggleEnableSubtitle:
        "Crie este novo modelo de sessão como uma automação agendada em vez de iniciar imediatamente.",
      toggleEnabledTitle: "Ativada",
      toggleEnabledSubtitle:
        "Quando desativada, nenhuma execução agendada será executada.",
      labels: {
        name: "NOME",
        descriptionOptional: "DESCRIÇÃO (OPCIONAL)",
        everyMinutes: "A CADA (MINUTOS)",
        cronExpression: "EXPRESSÃO CRON",
        timezoneOptional: "FUSO HORÁRIO (OPCIONAL)",
      },
      placeholders: {
        name: "Resumir atividade recente",
        description: "Notas para você",
        everyMinutes: "60",
        cronExpression: "*/5 * * * *",
        timezone: "UTC ou America/New_York",
      },
      schedule: {
        intervalTitle: "Intervalo",
        intervalSubtitle: "Executar a cada N minutos.",
        cronTitle: "Expressão cron",
        cronSubtitle: "Expressão de agendamento avançada.",
        manualTitle: "Manual",
        manualSubtitle: "Executar apenas quando acionada pelo aplicativo, API ou CLI.",
        cronHelpText:
          "Cron padrão de 5 campos: minuto hora dia-do-mês mês dia-da-semana.",
      },
      sentence: {
        run: "Executar",
        every: "a cada",
        onSchedule: "no agendamento",
        runEvery: "Executar a cada",
        minutes: "minutos",
        presets: "Predefinições",
        intervalUnits: {
          minutes: "Minutos",
          hours: "Horas",
          days: "Dias",
        },
        cronFieldGuide: {
          minute: "Minuto",
          hour: "Hora",
          dayOfMonth: "Dia",
          month: "Mês",
          weekday: "Semana",
        },
        useCron: "Usar expressão cron",
        useInterval: "Mudar para intervalo",
        addNotes: "Adicionar notas",
        notes: "NOTAS",
        localTimezone: "hora local",
        scheduleControlA11y: "Editar agendamento da automação",
        intervalValue: ({ minutes }: { minutes: number }) => {
          if (minutes % (24 * 60) === 0) return `${minutes / (24 * 60)} dia${minutes === 24 * 60 ? "" : "s"}`;
          if (minutes === 60) return "1 hora";
          if (minutes % 60 === 0) return `${minutes / 60} horas`;
          return `${minutes} minuto${minutes === 1 ? "" : "s"}`;
        },
        intervalCadence: ({ minutes }: { minutes: number }) => {
          if (minutes % (24 * 60) === 0) return `a cada ${minutes / (24 * 60)} dia${minutes === 24 * 60 ? "" : "s"}`;
          if (minutes === 60) return "a cada hora";
          if (minutes % 60 === 0) return `a cada ${minutes / 60} horas`;
          return `a cada ${minutes} minuto${minutes === 1 ? "" : "s"}`;
        },
        cronPresets: {
          weekdays9am: "Dias úteis às 9h",
          hourly: "A cada hora",
          monday9am: "Segunda às 9h",
          dailyMidnight: "Todo dia à meia-noite",
        },
        cronCadences: {
          weekdays9am: "em dias úteis às 9h",
          hourly: "a cada hora",
          monday9am: "às segundas às 9h",
          dailyMidnight: "todo dia à meia-noite",
        },
        cronCadenceExpression: ({ expression }: { expression: string }) => `no agendamento cron ${expression}`,
        timezone: ({ timezone }: { timezone: string }) => `Fuso horário: ${timezone}`,
      },
    },
    session: {
      emptyTitle: "Sem automações",
      emptyBody:
        "Adicione uma automação para colocar mensagens agendadas na fila desta sessão.",
      addAutomation: "Adicionar automação",
      failedToLoad: "Falha ao carregar automações.",
    },
    screen: {
      emptyTitle: "Ainda não há automações",
      emptyBody:
        "Crie uma no fluxo de Nova sessão para executar sessões agendadas nas suas máquinas.",
      createAutomationA11y: "Criar automação",
    },
    detail: {
      invalidId: "ID de automação inválido.",
      notFound: "Automação não encontrada.",
      unknownDate: "Desconhecido",
      notScheduled: "Não agendada",
      overviewGroupTitle: "Visão geral",
      overview: {
        nameTitle: "Nome",
        scheduleTitle: "Agendamento",
        statusTitle: "Estado",
        nextRunTitle: "Próxima execução",
      },
      status: {
        active: "Ativa",
        paused: "Pausada",
      },
      actionsGroupTitle: "Ações",
      runNowTitle: "Executar agora",
      runNowQueuedBadge: "Na fila",
      runNowQueuedLine: "Na fila.",
      runNowQueuedSubtitle:
        "Na fila. O daemon atribuído irá executá-la quando estiver disponível.",
      pauseAutomation: "Pausar automação",
      resumeAutomation: "Retomar automação",
      editAutomation: "Editar automação",
      deleteAutomation: "Excluir automação",
      deleteConfirmTitle: "Excluir automação",
      deleteConfirmMessage: "Esta automação e seu agendamento serão removidos.",
      deleteConfirmButton: "Excluir",
      machineAssignmentsTitle: "Atribuições de máquina",
      machineAssignmentsFooter:
        "Ative pelo menos uma máquina para que esta automação possa ser executada.",
      refreshFailed: "Falha ao atualizar a automação.",
      runFailed: "Falha ao executar a automação.",
      deleteFailed: "Falha ao excluir a automação.",
      assignmentsUpdateFailed: "Falha ao atualizar as atribuições de máquina.",
      recentRunsTitle: "Execuções recentes",
      runMeta: {
        scheduled: ({ time }: { time: string }) => `Agendada: ${time}`,
        updated: ({ time }: { time: string }) => `Atualizada: ${time}`,
        error: ({ message }: { message: string }) => `Erro: ${message}`,
      },
    },
    create: {
      defaultName: "Mensagem agendada",
      createFailed: "Falha ao criar a automação.",
      unavailableGroupTitle: "Indisponível",
      cannotCreateForSession: "Não é possível criar uma automação para esta sessão",
      sessionNotFound: "Sessão não encontrada.",
      missingMachineId: "Esta sessão não tem um ID de máquina.",
      missingResumeKey:
        "Esta sessão ainda não tem uma chave de criptografia de retomada carregada.",
      createButtonTitle: "Criar automação",
    },
  },

  appCrash: {
      saveDiagnostics: "Salvar diagnósticos",
      diagnosticsSaveFailed: "Não foi possível salvar os diagnósticos. Os detalhes do erro continuam disponíveis. Tente novamente ou copie-os.",
    copyFailed: "Não foi possível copiar os detalhes da falha. Tente novamente.",
    discardFailed: "Não foi possível descartar a falha guardada. Tente novamente.",
    restartWithoutReport: "Reiniciar sem guardar",
    reportSaveFailed: "Não foi possível guardar os detalhes da falha. Copie-os antes de reiniciar ou tente reportar novamente.",
    savedReportNotice: "A falha guardada aparece abaixo. Reveja e edite antes de enviar. Permanece neste dispositivo até ser enviada ou descartada.",
    discardSavedReport: "Descartar falha guardada",
    stackTruncated: "Pilha abreviada para este campo. A falha completa continua guardada neste dispositivo.",
    title: "Algo correu mal",
    subtitle:
      "O Happier encontrou um erro inesperado. Pode reiniciar a interface da app ou copiar os detalhes para suporte.",
    detailsTitle: "Detalhes do erro",
    restart: "Reiniciar app",
    restartAndReportIssue: "Reiniciar e abrir relatório de erro",
    copyDetails: "Copiar detalhes do erro",
  },

  webCryptoGate: {
    title: "É necessária uma ligação segura",
    subtitle:
      "Esta página precisa de WebCrypto para manter os seus dados seguros. O WebCrypto não está disponível nesta origem porque os navegadores exigem um contexto seguro.",
    howToFix: "Como corrigir",
    fixHttps: "Abra a UI em HTTPS (recomendado).",
    fixTunnel: "Se precisar de acesso por LAN, use um túnel HTTPS ou um proxy reverso com TLS.",
    fixLocalhost:
      "Se estiver na mesma máquina, use http://localhost (o loopback é tratado como seguro).",
    currentOrigin: "Origem atual",
    secureContext: "Contexto seguro",
    copyDetails: "Copiar detalhes",
    reload: "Recarregar",
  },

  common: {
    // Simple string constants
    add: "Adicionar",
    edit: "Editar",
    duplicate: "Duplicar",
    actions: "Ações",
    moreActions: "Mais ações",
    moreActionsHint: "Abre um menu com mais ações",
    cancel: "Cancelar",
    primaryModifierBypassWarning: {
        title: 'Aviso',
        body: ({ modifier }: { modifier: string }) => `Manter ${modifier} ao clicar neste controle ignorará a confirmação. Você só precisa confirmar isto uma vez neste dispositivo. Aplica-se a parar sessões, remover mensagens e enviar mensagens agora.`,
        acknowledge: 'Entendi',
    },
    close: "Fechar",
    minimizeWindow: "Minimizar janela",
    maximizeWindow: "Maximizar janela",
    restoreWindow: "Restaurar janela",
    closeWindow: "Fechar janela",
    dismissKeyboard: 'Ocultar teclado',
    open: "Abrir",
    done: "Concluído",
    reorder: "Reordenar",
    moveUp: "Mover para cima",
    moveDown: "Mover para baixo",
    authenticate: "Autenticar",
    save: "Salvar",
    saveAs: "Salvar como",
		    error: "Erro",
		    success: "Sucesso",
		    info: "Informações",
		    comingSoon: "Em breve",
		    ok: "OK",
		    continue: "Continuar",
		    back: "Voltar",
        previous: "Anterior",
        next: "Seguinte",
	    start: "Iniciar",
	    create: "Criar",
    rename: "Renomear",
    remove: "Remover",
    update: "Atualizar",
    commit: "Fazer commit",
    history: "Histórico",
      applied: "Aplicado",
      signOut: "Sair",
      keep: "Manter",
      use: "Usar",
      reset: "Redefinir",
      logout: "Sair",
      yes: "Sim",
      no: "Não",
    on: "Ativado",
    off: "Desativado",
    discard: "Descartar",
    discardChanges: "Descartar alterações",
    unsavedChangesWarning: "Você tem alterações não salvas.",
    keepEditing: "Continuar editando",
    version: "Versão",
    details: "Detalhes",
    copied: "Copiado",
    copy: "Copiar",
    copyWithLabel: ({ label }: { label: string }) => `Copiar ${label}`,
    paste: "Colar",
    pasteImage: "Colar imagem",
    expand: "Expandir",
    collapse: "Recolher",
    command: "Comando",
    scanning: "Escaneando...",
    urlPlaceholder: "https://exemplo.com",
    home: "Início",
    message: "Mensagem",
    send: "Enviar",
    attach: "Anexar",
    addImage: "Adicionar imagem",
    takePhoto: "Tirar foto",
    addFile: "Adicionar arquivo",
    linkFile: "Vincular arquivo",
    files: "Arquivos",
    path: "Caminho",
    fileViewer: "Visualizador de arquivos",
    loading: "Carregando...",
    none: "—",
    unavailable: "Indisponível",
    dialog: "Diálogo",
    retry: "Tentar novamente",
    or: "ou",
    delete: "Excluir",
    deleted: "Excluído",
    optional: "Opcional",
    noMatches: "Nenhuma correspondência",
    all: "Todos",
    machine: "máquina",
    clearSearch: "Limpar pesquisa",
    refresh: "Atualizar",
    default: "Padrão",
    enabled: "Ativado",
    disabled: "Desativado",
    requestFailed: "Falha na solicitação.",
  },

  ui: {
    resizableDockedPane: {
      resizeA11y: "Redimensionar painel",
      resizeHint:
        "Use as setas para esquerda e direita para redimensionar",
    },
  },

  dropdown: {
    category: {
      general: "Geral",
      results: "Resultados",
    },
    createItem: {
      prefix: "Adicionar",
    },
  },

  profile: {
    userProfile: "Perfil do usuário",
    details: "Detalhes",
    firstName: "Nome",
    lastName: "Sobrenome",
    username: "Nome de usuário",
    status: "Estado",
  },

  status: {
    connected: "conectado",
    connecting: "conectando",
    disconnected: "desconectado",
    error: "erro",
    online: "em linha",
    working: "trabalhando...",
    workingRetained: "trabalhando, aguardando atualizações…",
    keptInAttention: "mantida em atenção",
    lastTurnFailed: 'O último turno falhou',
    lastTurnFailedBecause: ({ reason }: { reason: string }) => `O último turno falhou: ${reason}`,
    failureSignInRequired: 'login necessário',
    failureUsageLimit: 'limite de uso atingido',
    archiving: "arquivando…",
    backgroundActive: ({ count }: { count: number }) => `${count} em execução em segundo plano`,
    activityUnknown: "estado da atividade indisponível",
    readyForReview: "pronto para revisão",
    offline: "fora de linha",
    lastSeen: ({ time }: { time: string }) => `visto por último ${time}`,
    actionRequired: "ação necessária",
    waitingForYourResponse: "Aguardando sua resposta",
    permissionRequired: "permissão necessária",
    activeNow: "Ativo agora",
    unknown: "desconhecido",
  },

    connectionStatus: {
      title: "Conexão",
      thisComputerConnectedTo: ({ relay }: { relay: string }) => `Este computador está conectado a ${relay}`,
      thisComputerRelayConnected: 'Conectado',
      thisComputerRelayOffline: 'Desconectado',
      thisComputerRelayNeedsAttention: 'Precisa de atenção',
      thisComputerSetUpFor: ({ relay }: { relay: string }) => `Configurado para ${relay}`,
      labels: {
        server: "Servidor",
        socket: "WebSocket",
        authenticated: "Autenticado",
        lastSync: "Última sincronização",
        nextRetry: "Próxima tentativa",
        lastError: "Último erro",
        thisComputer: 'Este computador',
      },
    },

  time: {
    justNow: "agora mesmo",
    minutesAgo: ({ count }: { count: number }) =>
      `há ${count} minuto${count !== 1 ? "s" : ""}`,
    hoursAgo: ({ count }: { count: number }) =>
      `há ${count} hora${count !== 1 ? "s" : ""}`,
    nowShort: "agora",
    minutesAgoShort: ({ count }: { count: number }) => `há ${count}m`,
    hoursAgoShort: ({ count }: { count: number }) => `há ${count}h`,
    daysAgoShort: ({ count }: { count: number }) => `há ${count}d`,
  },

  commandMenu: {
    empty: 'Sem resultados',
  },

  selectionList: {
    emptyMatch: "Sem correspondências",
    clearInput: "Limpar",
    backTo: ({ label }: { label: string }) => `Voltar a ${label}`,
    dynamicSectionError: "Algo correu mal",
    pathNotFound: "Caminho não encontrado",
    backShortcut: "voltar",
  },

  connect: {
    restoreAccount: "Restaurar conta",
    enterSecretKey: "Por favor, insira uma chave secreta",
    invalidSecretKey: "Chave secreta inválida. Verifique e tente novamente.",
    enterUrlManually: "Inserir URL manualmente",
    scanComputerQrUnavailableTitle: "Escanear QR do computador indisponível",
    scanComputerQrUnavailableBody:
      "Este método de login está desativado neste servidor. Use outra opção abaixo para restaurar sua conta.",
    scanComputerQrInstructions: "Escaneie o código QR exibido no Happier no seu computador (Configurações → Adicionar seu telefone).",
    scanComputerQrButton: "Escanear QR para entrar",
    waitingForApproval: "Aguardando aprovação…",
    showQrInstead: "Mostrar um código QR em vez disso",
    addPhoneQrInstructions: "Escaneie este código QR com o app móvel do Happier para entrar no seu telefone.",
    serverUrlNotEmbeddedTitle: "Configure o servidor no seu telefone",
    serverUrlNotEmbeddedBody:
      "Este QR code não pode incluir o endereço do servidor porque ele está definido como localhost. No seu telefone, vá em Configurações → Servidores e adicione uma URL que o telefone consiga acessar (IP da LAN ou Tailscale) e depois escaneie novamente.",
    pairingRequestTitle: "Solicitação de pareamento",
    pairingRequestBody: "Verifique se este código corresponde ao que aparece no seu telefone e, em seguida, aprove.",
    pairingAlreadyRequestedTitle: "Código já usado",
    pairingAlreadyRequestedBody:
      "Este código QR já foi escaneado em outro telefone. Peça ao computador para gerar um novo.",
    deviceLabel: "Dispositivo",
    confirmCodeLabel: "Código de confirmação",
    approveButton: "Aprovar",
    generateNewQrCode: "Gerar novo código QR",
    pairingQrExpired: "Este código QR expirou. Gere um novo.",
    openMachine: "Abrir máquina",
    terminalUrlPlaceholder: "happier://terminal?...",
    accountUrlPlaceholder: "happier:///account?...",
    restoreQrInstructions:
      "Em um dispositivo onde você já está conectado, vá em Configurações → Conta e escaneie este código QR.",
    externalAuthVerifiedTitle: ({ provider }: { provider: string }) =>
      `${provider} verificado`,
    externalAuthVerifiedBody: ({ provider }: { provider: string }) =>
      `Encontramos uma conta Happier existente vinculada a ${provider}. Para concluir o login neste dispositivo, restaure a chave da sua conta usando o QR code ou sua chave secreta.`,
    restoreWithSecretKeyInstead: "Restaurar com chave secreta",
    restoreWithSecretKeyDescription:
      "Digite sua chave secreta para recuperar o acesso à sua conta.",
    lostAccessLink: "Sem acesso?",
    lostAccessTitle: "Perdeu o acesso à sua conta?",
    lostAccessBody:
      "Se você não tem mais nenhum dispositivo associado a esta conta e perdeu a chave secreta, você pode redefinir sua conta com seu provedor de identidade. Isso cria uma nova conta Happier. O histórico criptografado antigo não pode ser recuperado.",
    lostAccessContinue: ({ provider }: { provider: string }) =>
      `Continuar com ${provider}`,
    lostAccessConfirmTitle: "Redefinir conta?",
    lostAccessConfirmBody:
      "Isso criará uma nova conta e vinculará novamente sua identidade do provedor. O histórico criptografado antigo não pode ser recuperado.",
    lostAccessConfirmButton: "Redefinir e continuar",
    secretKeyPlaceholder: "XXXXX-XXXXX-XXXXX...",
    linkNewDeviceTitle: "Vincular Novo Dispositivo",
    linkNewDeviceSubtitle: "Escaneie o código QR exibido no seu novo dispositivo para vinculá-lo a esta conta",
    pairingConnectionWarningTitle: "Sem ligação ao servidor",
    pairingConnectionWarningBody: "O emparelhamento requer um servidor acessível. Verifique a ligação ou leia um código de outro servidor.",
    linkNewDeviceQrInstructions: "Abra o Happier no seu novo dispositivo e exiba o código QR",
    scanQrCodeOnDevice: "Escanear Código QR",
    unsupported: {
      connectTitle: ({ name }: { name: string }) => `Conectar ${name}`,
      runCommandInTerminal: "Execute o seguinte comando no terminal:",
      runCommandInTerminalWithCommand: ({ command }: { command: string }) =>
        `Execute o seguinte comando no terminal:\n\n${command}`,
      command: ({ name }: { name: string }) => `happier connect ${name}`,
    },
  },

  bugReports: {
    reportSession: "Relatar um problema com esta sessão",
    sessionPickerTitle: "Sessão relacionada",
    sessionPickerSubtitle: "Escolha a sessão à qual este relato se refere.",
    sessionPickerSearchPlaceholder: "Buscar sessões",
    sessionPickerNoResults: "Nenhuma sessão correspondente",
    noRelatedSession: "Nenhuma sessão relacionada",
    composer: {
      scopeChanged: "A conta selecionada mudou. Escolha a sessão novamente antes de anexar os diagnósticos.",
      addMoreDetails: "Adicionar mais detalhes (opcional)",
      technicalInformation: "Informações técnicas",
      relatedSession: "Sessão relacionada (opcional)",
      chooseSession: "Escolher uma sessão",
      changeSession: "Trocar sessão",
      removeSession: "Remover sessão",
      selectedSession: "Sessão selecionada",
      logOptions: {
        daemonTitle: "Logs do app e do daemon",
        daemonDetail: "Atividade do app e logs de conexão do computador e do servidor selecionados.",
        sessionTitle: "Logs da sessão do Happier",
        sessionDetail: "Atividade da sessão que nos ajuda a investigar este problema.",
        providerTitle: "Transcrição do provedor",
        providerDetail: "Transcrição da sessão do provedor, quando necessário.",
        technicalOnly: "Somente informações técnicas",
        technicalOnlyDetail: "Não incluir nenhum log bruto neste relato.",
      },
      collection: {
        collected: "Anexados",
        unavailable: "Indisponíveis",
        disabled: "Não incluídos",
        unsupported: "Atualize a CLI para anexar estes logs",
        skipped: "Ignorados",
        error: "Não foi possível coletar",
      },
      alerts: {
        previewUnavailableTitle: "Prévia indisponível",
        previewUnavailableBody:
          "Não foi possível criar a prévia do diagnóstico.",
        submittedTitle: "Relatório de bug enviado",
        submittedExistingIssueBody: ({
          issueNumber,
          reportId,
        }: {
          issueNumber: number;
          reportId: string;
        }) =>
          `Um comentário foi publicado na issue #${issueNumber}.\n\nID do relatório: ${reportId}`,
        submittedNewIssueBody: ({
          issueNumber,
          reportId,
        }: {
          issueNumber: number;
          reportId: string;
        }) =>
          `A issue #${issueNumber} foi criada.\n\nID do relatório: ${reportId}`,
        submitFailedTitle: "Falha ao enviar",
        submitFailedFallbackMessage:
          "Não foi possível enviar este relatório.",
        submitFailedBody: ({ message }: { message: string }) =>
          `${message}\n\nDeseja abrir uma issue do GitHub pré-preenchida?`,
        openFallbackIssueButton: "Abrir issue alternativa",
      },
      diagnostics: {
        title: "Diagnóstico",
        subtitle: "Escolha o que incluir e faça uma prévia antes de enviar.",
        includeTitle: "Incluir diagnóstico",
        includeSubtitle:
          "Anexe artefatos de depuração sanitizados para acelerar o diagnóstico.",
        disabledByServerSuffix: " (desativado pelo servidor)",
        pasteDoctorJson: {
          title: "CLI doctor JSON (opcional)",
          subtitle:
            "Se sua máquina estiver inacessível pela UI, execute `happier doctor --json` no computador e cole aqui.",
          placeholder: '{ "capturedAt": "...", ... }',
          invalid: ({ error }: { error: string }) => `Doctor JSON inválido: ${error}`,
          valid: "O doctor JSON parece válido e será anexado ao relatório.",
        },
        previewButton: "Pré-visualizar diagnóstico",
        preview: {
          title: "Prévia de diagnósticos",
          helper:
            "Esses artefatos serão enviados junto com o seu relatório (sanitizados e com tamanho limitado). Toque em um item para ver o conteúdo completo.",
          empty: "Nenhum artefato de diagnóstico seria enviado.",
          openArtifactA11y: ({ filename }: { filename: string }) =>
            `Abrir ${filename}`,
        },
        kinds: {
          app: {
            title: "Diagnóstico do app",
            detail:
              "Logs do app, ações recentes do usuário e resumo da sessão.",
          },
          daemon: {
            title: "Diagnóstico do daemon",
            detail:
              "Resumo do daemon e logs recentes do daemon das máquinas selecionadas.",
          },
          stackService: {
            title: "Diagnóstico do serviço Stack",
            detail:
              "Contexto do stack e logs recentes do stack (se disponíveis).",
          },
          server: {
            title: "Diagnóstico do servidor",
            detail: "Snapshot do servidor atualmente ativo.",
          },
        },
      },
      issueDetails: {
        title: "Descreva o problema",
        subtitle: "Um título e uma breve descrição bastam para começar.",
        titleLabel: "Título (obrigatório)",
        titlePlaceholder: "Título curto",
        githubUsernameLabel: "Usuário do GitHub (opcional)",
        githubUsernamePlaceholder:
          "Usado como contato no corpo do issue",
        summaryLabel: "O que aconteceu? (obrigatório)",
        summaryPlaceholder: "Conte o que deu errado.",
        currentBehaviorLabel: "Comportamento atual (opcional)",
        currentBehaviorPlaceholder: "O que acontece de fato?",
        expectedBehaviorLabel: "Comportamento esperado (opcional)",
        expectedBehaviorPlaceholder: "O que deveria acontecer em vez disso?",
        reproductionStepsLabel: "Passos de reprodução (opcional)",
        reproductionStepsPlaceholder:
          "1. Abra o Happier\n2. Inicie uma sessão\n3. ...",
        whatChangedLabel: "O que mudou recentemente (opcional)",
        whatChangedPlaceholder:
          "Atualizações, mudanças de configuração, novos passos de configuração...",
      },
      similarIssues: {
        title: "Possíveis duplicatas",
        subtitle:
          "Se alguma corresponder, você pode publicar seu relatório como comentário em vez de abrir uma nova issue.",
        searching: "Pesquisando issues…",
        selectedTitle: ({ number }: { number: number }) =>
          `Usando a issue #${number}`,
        selectedSubtitle: "Toque para voltar a criar uma nova issue.",
        useIssueA11y: ({ number }: { number: number }) => `Usar issue #${number}`,
        issueState: {
          open: "Issue aberta",
          closed: "Issue fechada",
        },
      },
      frequencySeverity: {
        title: "Frequência e gravidade",
        frequencyLabel: "Frequência",
        severityLabel: "Gravidade",
        frequency: {
          always: "Sempre",
          often: "Frequentemente",
          sometimes: "Às vezes",
          once: "Uma vez",
        },
        severity: {
          blocker: "Bloqueante",
          high: "Alta",
          medium: "Média",
          low: "Baixa",
        },
      },
      environment: {
        title: "Ambiente (editável)",
        appVersionLabel: "Versão do app",
        platformLabel: "Plataforma",
        osVersionLabel: "Versão do SO",
        deviceModelLabel: "Modelo do dispositivo",
        serverUrlLabel: "URL do servidor",
        serverVersionLabel: "Versão do servidor (opcional)",
        deploymentTypeLabel: "Tipo de implantação",
        deploymentType: {
          cloud: "Nuvem",
          selfHosted: "Auto-hospedado",
          enterprise: "Empresarial",
        },
      },
      consent: {
        title: "Antes de enviar",
        understandTitle: "Compartilhar este relato e os diagnósticos selecionados",
        understandSubtitle: "O texto do relato é público. Os anexos de diagnóstico são enviados de forma privada aos mantenedores do Happier. Os logs de sessão podem incluir trechos de conversas.",
      },
      submit: {
        requiredFieldsHint:
          "Preencha os campos obrigatórios para habilitar o envio.",
        submitting: "Enviando relatório…",
        addToIssue: ({ number }: { number: number }) =>
          `Adicionar à issue #${number}`,
        submitNew: "Enviar relatório de bug",
      },
    },
  },

  memorySearchSettings: {
    disabled: {
      footer:
        "Ative a pesquisa de memória em Recursos para configurar a indexação local.",
      title: "A pesquisa de memória está desativada",
      subtitle: "Abra Configurações → Recursos para ativar memory.search",
      openFeatureSettings: "Abrir configurações de recursos",
      alertTitle: "Pesquisa de memória desativada",
      alertBody: "Ative memory.search em Configurações → Recursos.",
    },
    enabled: {
      title: "Ativado",
      subtitle: "Crie e mantenha um índice local nesta máquina",
      footer:
        "Quando ativado, o Happier cria um índice local no dispositivo a partir de transcrições descriptografadas para facilitar lembrança e busca rápidas.",
    },
    budgets: {
      groupTitle: "Orçamento de disco",
      groupFooter:
        "Limita quanto espaço em disco o índice de memória local pode usar (remoção best-effort).",
      mbLabel: ({ mb }: { mb: number }) => `${mb} MB`,
      lightTitle: "Orçamento do índice leve",
      lightPromptTitle: "Orçamento do índice leve",
      lightPromptBody:
        "MB máximos para o índice leve (resumos) nesta máquina.",
      deepTitle: "Orçamento do índice profundo",
      deepPromptTitle: "Orçamento do índice profundo",
      deepPromptBody:
        "MB máximos para o índice profundo (chunks) nesta máquina.",
    },
    privacy: {
      groupTitle: "Privacidade",
      groupFooter:
        "Exclui índices derivados locais e caches do modelo ao desativar a busca de memória.",
      deleteOnDisableTitle: "Excluir ao desativar",
      deleteOnDisableSubtitle:
        "Remove índices e caches locais quando a busca de memória está desativada",
    },
    screen: {
      machineLabel: ({ machine }: { machine: string }) => `Máquina: ${machine}`,
      searchPlaceholder: "Buscar na memória",
      enableLocalSearch: "Ativar busca de memória local",
      emptyResults: "Ainda não há resultados de memória",
    },
        status: {
            title: "Estado do índice local",
            diskUsageTitle: "Uso em disco",
            disabled: "A busca de memória local está desativada nesta máquina",
            empty: "A pesquisa de memória local está ativada, mas nenhum conteúdo pesquisável foi indexado ainda",
            indexing: "A pesquisa de memória local está indexando o conteúdo das transcrições",
            waiting: "A pesquisa de memória local está aguardando antes da próxima indexação",
            error: "A pesquisa de memória local precisa de atenção",
            readyLight: "O índice leve está pronto nesta máquina",
            readyDeep: "O índice profundo está pronto nesta máquina",
            unavailableLight: "O índice leve ainda não está pronto nesta máquina",
            unavailableDeep: "O índice profundo ainda não está pronto nesta máquina",
            diskUsage: ({ lightMb, deepMb }: { lightMb: number; deepMb: number }) => `Light ${lightMb} MB · Deep ${deepMb} MB`,
            diskUsageFormatted: ({ light, deep }: { light: string; deep: string }) => `Light ${light} · Deep ${deep}`,
            diskUsageUnavailable: "Uso em disco indisponível",
            ...memoryEmbeddingsTranslationExtension.status,
            embeddingsTitle: "Runtime de embeddings",
            embeddingsProviderTitle: "Provedor de embeddings",
            embeddingsModelTitle: "Modelo de embeddings",
            embeddingsDisabled: "Os embeddings estão desativados",
            embeddingsReady: "Os embeddings estão prontos",
            embeddingsDownloading: "O modelo de embeddings está sendo baixado",
            embeddingsFallback: "Embeddings indisponíveis; usando fallback somente de texto",
            embeddingsUnavailable: "Embeddings indisponíveis",
            embeddingsError: "Falha ao inicializar os embeddings",
            embeddingsProviderLocal: "Modelo local",
            embeddingsProviderOpenAiCompatible: "Endpoint compatível com OpenAI",
        },
    machine: {
      title: "Máquina",
      changeTitle: "Trocar máquina",
      noMachine: "Sem máquina",
    },
    indexMode: {
      title: "Modo de índice",
      footer:
        "O modo leve armazena pequenos fragmentos de resumo. O modo profundo pode encontrar mais, mas usa mais disco.",
      triggerTitle: "Modo",
      options: {
        lightTitle: "Leve (recomendado)",
        lightSubtitle: "Apenas fragmentos de resumo",
        deepTitle: "Profundo",
        deepSubtitle: "Indexar trechos de mensagens localmente",
      },
    },
    backfill: {
      title: "Preenchimento",
      footer:
        "Controla quanto histórico é indexado ao ativar a memória local.",
      triggerTitle: "Política",
      options: {
        newOnlyTitle: "Somente novo (recomendado)",
        newOnlySubtitle: "Indexar apenas conteúdo criado após ativar",
        last30DaysTitle: "Últimos 30 dias",
        last30DaysSubtitle: "Preencher sessões recentes",
        allHistoryTitle: "Todo o histórico",
        allHistorySubtitle: "Preencher tudo (pode levar tempo)",
      },
    },
    indexContents: {
      groupTitle: "Conteúdo do índice",
      title: "Conteúdo pesquisável",
      subtitle: ({ sessions, lightShards, deepChunks }: { sessions: number; lightShards: number; deepChunks: number }) =>
        `${sessions} sessões · ${lightShards} fragmentos leves · ${deepChunks} fragmentos profundos`,
    },
    queue: {
      groupTitle: "Preenchimento e fila",
      title: "Fila de indexação",
      subtitle: ({ selected, queued, indexing, indexed, empty, failed, waiting }: { selected: number; queued: number; indexing: number; indexed: number; empty: number; failed: number; waiting: number }) =>
        `${selected} selecionadas · ${queued} na fila · ${indexing} indexando · ${indexed} indexadas · ${empty} vazias · ${failed} com falha · ${waiting} aguardando`,
      workerPhase: ({ phase }: { phase: string }) => `Fase atual: ${phase}`,
    },
    lastRun: {
      groupTitle: "Última indexação",
      title: "Última execução",
      subtitle: ({ considered, processed, semanticRows, failures }: { considered: number; processed: number; semanticRows: number; failures: number }) =>
        `${considered} consideradas · ${processed} processadas · ${semanticRows} linhas semânticas · ${failures} falhas`,
    },
    coverage: {
      title: "Cobertura de conteúdo",
      footer: "Controla qual conteúdo semântico das transcrições é indexado nas sessões selecionadas.",
      triggerTitle: "Cobertura",
      options: {
        fullTitle: "Todo o histórico selecionado",
        fullSubtitle: "Indexar todas as mensagens selecionadas do usuário e do assistente",
        latestMessagesTitle: "Mensagens mais recentes",
        latestMessagesSubtitle: "Indexar um número limitado de mensagens semânticas recentes por sessão",
        latestDaysTitle: "Últimos dias",
        latestDaysSubtitle: "Indexar mensagens semânticas de uma janela recente de dias",
        sinceEnabledTitle: "Desde que foi ativado",
        sinceEnabledSubtitle: "Indexar conteúdo criado depois que a memória local foi ativada",
      },
    },
    contentPolicy: {
      title: "Conteúdo indexado",
      footer: "Mensagens do usuário e do assistente são indexadas por padrão. Detalhes sensíveis do provedor permanecem desativados, a menos que sejam ativados explicitamente.",
      userMessagesTitle: "Mensagens do usuário",
      userMessagesSubtitle: "Incluir prompts e respostas escritos por você",
      assistantMessagesTitle: "Mensagens do assistente",
      assistantMessagesSubtitle: "Incluir respostas finais do assistente",
      reasoningTitle: "Raciocínio",
      reasoningSubtitle: "Incluir resumos de raciocínio somente quando o daemon os oferecer suporte",
      toolSummariesTitle: "Resumos de ferramentas",
      toolSummariesSubtitle: "Incluir resumos sanitizados da atividade de ferramentas",
      toolOutputsTitle: "Saídas brutas de ferramentas",
      toolOutputsSubtitle: "Mantenha desativado, a menos que você queira intencionalmente que os índices locais incluam texto bruto de saídas de ferramentas",
    },
    hints: {
      title: "Geração de dicas de memória",
      footer:
        "Controla como os fragmentos de resumo são gerados para a pesquisa de memória leve.",
      backend: {
        title: "Backend do resumidor",
        promptTitle: "Backend do resumidor",
        promptBody:
          "Digite um id de backend de execution-run (ex.: claude, codex).",
      },
      model: {
        title: "Modelo do resumidor",
        promptTitle: "Modelo do resumidor",
        promptBody: "Digite um id de modelo para repassar ao backend.",
      },
      permissions: {
        triggerTitle: "Permissões do resumidor",
        options: {
          noToolsTitle: "Sem ferramentas (recomendado)",
          noToolsSubtitle: "Resumir apenas texto",
          readOnlyTitle: "Somente leitura",
          readOnlySubtitle:
            "Permitir ferramentas não mutantes quando suportadas",
        },
      },
    },
    embeddings: {
      modelTitle: "Modelo de embeddings",
      promptBody: "Insira um id de modelo transformers local.",
      modelPlaceholder: "Xenova/all-MiniLM-L6-v2",
      ...memoryEmbeddingsTranslationExtension.embeddings,
      groupTitle: "Busca vetorial",
      groupFooter:
        "Opcional: melhore o ranqueamento da busca profunda com um modelo local ou seu próprio endpoint compatível com OpenAI.",
      mode: {
        title: "Modo de embeddings",
        options: {
          disabledTitle: "Desativado",
          disabledSubtitle: "Usar ranqueamento somente por texto na busca profunda",
          balancedTitle: "Equilibrado",
          balancedSubtitle: "Predefinição local rápida e validada",
          longContextTitle: "Contexto longo",
          longContextSubtitle: "Melhor para trechos maiores de conversa",
          qualityTitle: "Qualidade",
          qualitySubtitle: "Predefinição local de maior custo para avaliação",
          customTitle: "Personalizado",
          customSubtitle: "Escolha seu próprio provedor e modelo",
        },
      },
      provider: {
        title: "Provedor",
        options: {
          localTitle: "Modelo local",
          localSubtitle: "Gerenciado pelo Happier e baixado no primeiro uso",
          openAiCompatibleTitle: "Endpoint compatível com OpenAI",
          openAiCompatibleSubtitle: "Use seu próprio servidor de embeddings e chave de API",
        },
      },
      notSet: "Não definido",
      secretSet: "Definido",
      secretNotSet: "Não definido",
      queryPrefixTitle: "Prefixo da consulta",
      queryPrefixPromptBody: "Prefixo opcional adicionado às buscas do usuário antes de gerar embeddings.",
      documentPrefixTitle: "Prefixo do documento",
      documentPrefixPromptBody: "Prefixo opcional adicionado aos trechos indexados de memória antes de gerar embeddings.",
      openAi: {
        baseUrlTitle: "URL base",
        baseUrlPromptBody: "Insira a URL base do endpoint de embeddings compatível com OpenAI.",
        modelTitle: "Modelo remoto",
        modelPromptBody: "Insira o id do modelo de embeddings a ser solicitado ao endpoint remoto.",
        apiKeyTitle: "Chave de API",
        apiKeyPromptBody: "Insira a chave de API usada pelo endpoint remoto de embeddings.",
        dimensionsTitle: "Dimensões",
        dimensionsPromptBody: "Substituição opcional da dimensão de saída para endpoints que oferecem suporte a isso.",
      },
      advanced: {
        ftsWeightTitle: "Peso do ranqueamento textual",
        ftsWeightPromptBody: "Peso relativo do ranqueamento full-text do SQLite ao combinar resultados.",
        embeddingWeightTitle: "Peso do ranqueamento por embeddings",
        embeddingWeightPromptBody: "Peso relativo da similaridade de embeddings ao combinar resultados.",
      },
    },
  },

  subAgentGuidance: {
    ruleEditor: {
      header: {
        newRule: "Nova regra",
        editRule: "Editar regra",
      },
      enabled: {
        title: "Ativado",
      },
      enabledState: {
        enabled: "Ativado",
        disabled: "Desativado",
      },
      common: {
        noPreference: "Sem preferência",
      },
      titleField: {
        label: "Título (opcional)",
        placeholder: "ex.: trabalho de UI",
      },
      descriptionField: {
        label: "Quando o agente deve delegar?",
        placeholder: "Descreva quando/como delegar…",
      },
      backendPicker: {
        title: "Backend alvo (opcional)",
        searchPlaceholder: "Pesquisar backends",
        noPreference: {
          subtitle: "Deixe o agente escolher um backend.",
        },
      },
      modelPicker: {
        title: "Modelo alvo (opcional)",
        searchPlaceholder: "Pesquisar modelos",
        noPreference: {
          subtitle: "Deixe o backend escolher um modelo padrão.",
        },
      },
      intent: {
        title: "Intenção sugerida (opcional)",
        noPreference: {
          subtitle: "Deixe o agente decidir a intenção.",
        },
        options: {
          review: {
            title: "Revisão",
            subtitle: "Revisão de código / achados.",
          },
          plan: {
            title: "Plano",
            subtitle: "Planejamento / arquitetura.",
          },
          delegate: {
            title: "Delegar",
            subtitle: "Delegação / execução.",
          },
        },
      },
      exampleToolCalls: {
        label: "Exemplos de chamadas de ferramenta (opcional, uma por linha)",
        placeholder: "ex.: execution.run.start …",
      },
    },
        settings: {
      groupTitle: "Subagentes",
      disabled: {
        footer:
          "Execution runs está desativado. Ative Execution Runs em Configurações → Recursos para usar a orientação de delegação.",
        enableExecutionRuns: {
          title: "Ativar Execution Runs",
          subtitle: "Abrir configurações de Recursos",
        },
      },
      footer:
        "As regras são anexadas ao prompt do sistema para que o agente principal saiba quando e como você prefere iniciar execuções de subagentes.",
      overview: {
        groupTitle: "Visão geral",
        footer:
          "Use esta página para configurar a orientação de subagentes e navegar para configurações relacionadas de provedor, backend e sessão.",
        explainerTitle: "O que esta página controla",
        explainerSubtitle:
          "Orientação de delegação para Subagentes, além de links para configurações específicas de cada provedor.",
        happierStatusTitle: "Subagentes",
        happierStatusEnabledSubtitle:
          "Ativado. Você pode iniciar Subagentes a partir de sessões compatíveis.",
        happierStatusDisabledSubtitle:
          "Desativado. Abra as configurações de Recursos para ativar Subagentes.",
      },
      related: {
        groupTitle: "Configurações relacionadas",
        footer:
          "A inicialização e o controle de subagentes também dependem do comportamento da sessão, dos provedores e dos backends configurados.",
        sessionTitle: "Comportamento da sessão",
        sessionSubtitle:
          "Envio de mensagens, direcionamento quando ocupado e comportamento de replay/retomada.",
        providersTitle: "Provedores",
        providersSubtitle:
          "Configurações específicas de autenticação, runtime e agentes de cada provedor.",
        backendsTitle: "Catálogo ACP",
        backendsSubtitle: "Backends configurados e alvos de inicialização personalizados.",
      },
      enableInjection: {
        title: "Instruções de execuções do Happier",
        subtitle: "Desativar remove o roteamento nativo primeiro e a mecânica de execuções do Happier dos prompts de sistema dos agentes de código.",
      },
      notifyParentOnCompletion: { title: 'Notificar o agente pai ao terminar', subtitle: 'Envia ao agente pai um evento de conclusão estruturado.' },
      characterBudget: {
        title: "Limite de regras personalizadas",
        subtitle: ({ value }: { value: string }) => `${value} caracteres`,
        promptTitle: "Limite de regras personalizadas",
        promptBody: "Máximo de caracteres para regras de execução personalizadas no prompt do sistema.",
      },
      rules: {
        groupTitle: "Regras de orientação",
        footerEnabled:
          "Toque em uma regra para editar. O agente usa isso como dicas de delegação.",
        footerDisabled: "Ative a injeção para ativar as regras.",
        emptyTitle: "Ainda não há regras",
        emptySubtitle: "Adicione uma regra para orientar a delegação.",
        addRuleTitle: "Adicionar regra",
        addRuleSubtitle: "Criar uma nova regra de orientação",
        untitled: "Regra sem título",
        descriptionFallback: "Descreva quando delegar.",
        tapToEdit: "Toque para editar",
        meta: {
          target: ({ value }: { value: string }) => `Alvo: ${value}`,
          model: ({ value }: { value: string }) => `Modelo: ${value}`,
          intent: ({ value }: { value: string }) => `Intenção: ${value}`,
        },
      },
      preview: {
        title: "Pré-visualização",
        footer:
          "Este é o texto (truncado) anexado ao prompt do sistema.",
        systemPromptLabel: "Prompt do sistema (anexado)",
      },
      providers: {
        claude: {
          title: "Agentes em equipe do Claude",
          footer:
            "O comportamento de subagentes específico do provedor continua sendo controlado na tela de configurações do provedor.",
          openTitle: "Opções de subagentes do Claude",
          openSubtitle:
            "Gerencie Agent Teams e outros comportamentos de subagentes específicos do Claude.",
        },
      },
    },
  },

  settings: {
    title: "Configurações",

    // Main settings hub category groups
      profileAndAccount: 'Perfil e conta',
      aiAndAgents: 'IA e agentes',
      sessionsBehavior: 'Sessões e comportamento',
      general: 'Geral',
      filesAndSourceControl: 'Arquivos e controle de código-fonte',
      system: 'Sistema',

    // Renamed / promoted items
      sessions: 'Sessões',
      transcript: 'Transcrição',
      transcriptSubtitle: 'Raciocínio, renderização de ferramentas e exibição de código',
      permissions: 'Permissões',
      permissionsSubtitle: 'Modo de permissões e comportamento de aprovações',
    filesSourceControl: 'Arquivos e controle de código-fonte',
    filesSourceControlSubtitle: 'Editor, diffs e integração com controle de código-fonte',
    workspaces: 'Espaços de trabalho',
    workspacesSubtitle: 'Gerencie workspaces vinculados, locais e checkouts',

    connectedAccounts: "Contas conectadas",
    connectedAccountsDisabled: "Os serviços conectados estão desativados.",
    connectAccount: "Conectar conta",
    github: "GitHub",
    machines: "Máquinas",
    features: "Recursos",
    social: "Rede social",
    account: "Conta",
    accountSubtitle: "Gerencie os detalhes da sua conta",
    addYourPhone: "Adicionar seu telefone",
    addYourPhoneSubtitle: "Mostre um código QR para entrar no seu telefone",
    addMachine: "Adicionar uma máquina",
    machineSetupCurrentMachineTitle: "Este computador",
    machineSetupCurrentMachineSubtitle: "Inicialize o Happier diretamente neste dispositivo",
    machineSetupAdoptExistingTitle: "Adotar instalação existente",
    machineSetupAdoptExistingSubtitle: "Use uma configuração existente do daemon/serviço neste computador",
    machineSetupAdoptExistingProgressTitle: "Verificando instalação existente",
    machineSetupAdoptExistingNotReady: "Nenhuma instalação pronta encontrada. Inicie a configuração neste computador.",
    machineSetupSshMachineTitle: "Máquina remota via SSH",
    machineSetupSshMachineSubtitle: "Conecte uma dev box, VM ou servidor com SSH",
    machineSetupStagesTitle: "O que acontece",
    machineSetupStageConnect: "Conectar e validar o acesso",
    machineSetupStageInstall: "Instalar o Happier e emparelhar a máquina",
    machineSetupStageFinish: "Concluir a configuração no terminal integrado",
    machineSetupComingSoon: "A inicialização de máquinas estará disponível em breve.",
    machineSetupTaskWaitingForInput: "Aguardando entrada",
    machineSetupRemoteSshTargetLabel: "Destino SSH",
    machineSetupRemoteSshAgentAuthLabel: "Usar agente SSH",
    machineSetupRemoteSshKeyFileAuthLabel: "Usar arquivo de identidade",
    machineSetupRemoteSshIdentityFileLabel: "Caminho do arquivo de identidade",
    machineSetupRemoteRelayRuntimeLabel: "Instalar também o runtime do Relay na máquina remota",
    machineSetupRemoteRelayRuntimeTitle: "Runtime remoto do Relay",
    machineSetupRemoteRelayRuntimeReadyTitle: "Pronto na máquina remota",
    machineSetupRemoteRelayRuntimeReadySubtitle: "O runtime do Relay foi instalado durante a configuração por SSH. Use a URL do Relay remoto nas próximas etapas de rede dessa máquina.",
    machineSetupRemoteRelayRuntimeUrlTitle: "URL do Relay remoto",
    machineSetupRemoteRelayKeepCurrentTitle: "Manter o Relay atual",
    machineSetupRemoteRelayKeepCurrentSubtitle: "Salve esta URL do Relay sem alternar.",
    machineSetupRemoteRelaySwitchTitle: "Alternar para este Relay",
    machineSetupRemoteRelaySwitchSubtitle: "Alterne agora e continue a configuração com o novo Relay.",
    machineSetupRemoteRelaySwitchConfirmTitle: "Alternar Relay?",
    machineSetupRemoteRelaySwitchConfirmBody: ({ relayUrl }: { relayUrl: string }) =>
      `Alternar o Happier para ${relayUrl} e continuar a configuração?`,
    machineSetupRemotePromptTrustAction: "Confiar na chave do host",
    machineSetupRemotePromptReplaceAction: "Substituir a chave salva",
    machineSetupRemotePromptApproveAction: "Aprovar pareamento",
    localRelayRuntime: {
      title: 'Runtime local do Relay',
      statusTitle: "Estado",
      statusChecking: 'Verificando o runtime local do Relay',
      statusNotInstalled: 'Ainda não instalado neste computador',
      statusStopped: 'Instalado, mas no momento não está em execução',
      statusRunningHealthy: 'Em execução e respondendo normalmente',
      statusRunningNeedsAttention: 'Em execução, mas as verificações de saúde precisam de atenção',
      versionTitle: 'Versão instalada',
      relayUrlTitle: 'URL local do Relay',
      installOrUpdateAction: 'Instalar ou atualizar o runtime do Relay',
      startAction: 'Iniciar o runtime do Relay',
      stopAction: 'Parar o runtime do Relay',
      refreshAction: 'Atualizar o estado do Relay',
      footer: 'Gerencie o Relay self-hosted que está em execução neste computador antes de conectar outros dispositivos.',
      progressTitle: 'Atualizando o runtime local do Relay',
      progressStepInspect: 'Inspecionar o runtime local do Relay',
      progressStepHealth: 'Verificar a saúde do Relay',
      progressStepInstall: 'Instalar o runtime do Relay',
      progressStepStart: 'Iniciar o runtime do Relay',
      progressStepStop: 'Parar o runtime do Relay',
    },
    localTailscale: {
      title: 'Acesso privado com Tailscale',
      statusTitle: "Estado",
      statusUnavailable: 'Primeiro inicie o runtime local do Relay',
      statusIdle: 'Ainda não ativado',
      statusWorking: 'Configurando acesso privado seguro',
      statusReady: 'Pronto para uso a partir de outros dispositivos do tailnet',
      statusInstallRequired: 'Instale o Tailscale para continuar',
      statusLoginRequired: 'Faça login no Tailscale para continuar',
      statusNeedsApproval: 'Aguardando aprovação do Tailscale',
      shareableUrlTitle: 'URL privada compartilhável',
      approvalTitle: 'Aprovação necessária',
      approvalSubtitle: 'Conclua o fluxo de aprovação do Tailscale e volte aqui.',
      installTitle: 'Instalação necessária',
      installSubtitle: 'Instale o Tailscale e volte aqui.',
      loginTitle: 'Login necessário',
      loginSubtitle: 'Conclua o login no Tailscale e volte aqui.',
      enableAction: 'Ativar acesso privado com Tailscale',
      refreshAction: 'Verificar novamente o acesso privado',
      openApprovalAction: 'Abrir aprovação do Tailscale',
      openInstallAction: 'Abrir download do Tailscale',
      openLoginAction: 'Abrir login do Tailscale',
      footer: 'Isso mantém o acesso privado dentro do tailnet. Seu telefone ou outro computador também precisam entrar no mesmo tailnet.',
      progressTitle: 'Configurando o acesso seguro do Tailscale',
      progressStepDetect: 'Verificar disponibilidade do Tailscale',
      progressStepInstall: 'Instalar Tailscale',
      progressStepLogin: 'Entrar no Tailscale',
      progressStepServeEnable: 'Ativar o acesso privado ao Relay',
      progressStepVerifyUrl: 'Verificar a URL compartilhável',
    },
    systemTaskStepPrepare: "Preparar tarefa",
    systemTaskStepInstallRuntime: "Instalar runtime",
    systemTaskStepFinish: "Concluir configuração",
    systemTaskCurrentStepLabel: "Etapa atual",
    systemTaskLatestUpdateLabel: "Última atualização",
    systemTaskBridgeUnavailable: "As tarefas do sistema ainda não estão disponíveis nesta build.",
    desktopSetupHelperMissing: "O Happier Desktop não encontrou a ferramenta de configuração incluída (hsetup). Abra o aplicativo instalado. Se o problema persistir, execute o instalador oficial novamente.",
    systemTaskStartFailed: "Não foi possível iniciar a tarefa do sistema.",
    appearance: "Aparência",
    appearanceSubtitle: "Personalize a aparência do aplicativo",
    voiceAssistant: "Assistente de voz",
    voiceAssistantSubtitle: "Configure as preferências de interação por voz",
    memorySearch: "Pesquisa de memória local",
    memorySearchSubtitle: "Pesquise em conversas anteriores (no dispositivo)",
    notifications: "Notificações",
    notificationsSubtitle: "Preferências de notificações push",
    attachments: "Anexos",
    attachmentsSubtitle: "Preferências de upload de arquivos",
    sourceControl: "Controle de versão",
    sourceControlSubtitle: "Estratégia de commits e comportamento do backend",
    automations: "Automações",
    automationsSubtitle: "Gerencie sessões agendadas e execuções recorrentes",
    executionRunsSubtitle: "Execuções em várias máquinas",
    connectedServices: "Serviços conectados",
    connectedServicesSubtitle: "Assinaturas Claude/Codex e perfis OAuth",
    channelBridges: "Pontes de canais",
    channelBridgesSubtitle: "Conecte chats externos (Telegram) às sessões",
    featuresTitle: "Recursos",
    featuresSubtitle: "Ativar ou desativar recursos do aplicativo",
    pets: "Mascotes",
    petsSubtitle: "Escolha Blink e mascotes companheiras do dispositivo",
    developer: "Desenvolvedor",
    developerTools: "Ferramentas de desenvolvedor",
    about: "Sobre",
    actionsSettingsAboutSubtitle:
      "Ative ou desative ações globalmente, por superfície (UI/voz/MCP) e por posicionamento (onde aparecem na interface). Ações desativadas são bloqueadas (fail-closed) em tempo de execução.",
    aboutFooter:
      "Happier Coder é um cliente móvel para Codex e Claude Code. Usa criptografia de ponta a ponta por padrão, com restauração da conta nos seus outros dispositivos. Não é afiliado à Anthropic.",
    whatsNew: "Novidades",
    whatsNewSubtitle: "Veja as atualizações e melhorias mais recentes",
    reportIssue: "Relatar um problema",
    privacyPolicy: "Política de privacidade",
    termsOfService: "Termos de serviço",
    rateUs: "Avalie o Happier",
    rateUsSubtitle: "Se você gosta do app, uma avaliação rápida ajuda muito",
    eula: "EULA",
    scanQrCodeToAuthenticate: "Escaneie o QR para conectar o terminal",
    githubConnected: ({ login }: { login: string }) =>
      `Conectado como @${login}`,
    connectGithubAccount: "Conecte sua conta GitHub",
    claudeAuthSuccess: "Conectado ao Claude com sucesso",
    exchangingTokens: "Trocando tokens...",
    usage: "Uso",
    usageSubtitle: "Visualizar uso da API e custos",
    profiles: "Perfis",
    profilesSubtitle: "Gerenciar perfis de ambiente e variáveis",
    secrets: "Segredos",
    secretsSubtitle:
      "Gerencie os segredos salvos (não serão exibidos novamente após o envio)",
    terminal: "Terminal (CLI)",
    session: "Sessão",
    sessionSubtitleTmuxEnabled: "Tmux ativado",
    sessionSubtitleMessageSendingAndTmux: "Envio de mensagens e tmux",
        actionsSubtitle: "Escolha onde cada ação aparece no app, na voz e nas integrações.",
    prompts: "Prompts e habilidades",
    promptsSubtitle: "Biblioteca de prompts, modelos e pilhas",
    servers: "Relés",
    serversSubtitle: "Relays salvos, grupos e padrões",
			    systemStatus: "Status do sistema",
			    systemStatusSubtitle: "Relays, conta, máquinas, daemon",
		    mcpServers: "Servidores MCP",
		    mcpServersSubtitle: "Gerencie servidores MCP e vínculos",
		    mcpServersComingSoon: "As configurações de servidores MCP estarão disponíveis em breve.",
		    mcpServersStrictMode: "Modo estrito",
		    mcpServersStrictModeSubtitle: "Falhar com bloqueio quando as configurações do servidor MCP forem inválidas.",
		    mcpServersCatalogTitle: "Catálogo",
		    mcpServersUnnamed: "Servidor sem nome",
		    mcpServersEmptyTitle: "Ainda não há servidores MCP",
		    mcpServersEmptySubtitle: "Adicione servidores MCP para usá-los nas sessões.",
		    mcpServersAddServer: "Adicionar servidor",
		    mcpServersAddServerSubtitle: "Criar uma nova entrada de servidor MCP",
		    mcpServersEditorTitle: "Servidor MCP",
		    mcpServersPickSecretTitle: "Escolher um segredo",
		    mcpServersPickSecretNoneSubtitle: "Nenhum segredo selecionado",
		    mcpServersEditorBasics: "Básico",
		    mcpServersEditorStdio: "Entrada/saída padrão",
		    mcpServersEditorRemote: "Remoto",
		    mcpServersEditorBindings: "Vínculos",
		    mcpServersFieldName: "Nome",
		    mcpServersFieldTitle: "Título",
		    mcpServersFieldTitlePlaceholder: "Título de exibição opcional",
		    mcpServersFieldTransport: "Transporte",
		    mcpServersFieldCommand: "Comando",
		    mcpServersFieldArgs: "Argumentos",
		    mcpServersFieldUrl: "URL",
		    mcpServersBindingTitle: "Vínculo",
		    mcpServersBindingEnabled: "Ativado",
		    mcpServersBindingEnabledSubtitle: "Ative ou desative este vínculo",
		    mcpServersBindingTarget: "Destino",
		    mcpServersBindingTargetSubtitle: "Onde este servidor fica disponível",
		    mcpServersBindingMachine: "Máquina",
		    mcpServersBindingMachineSubtitle: "Selecione uma máquina",
		    mcpServersBindingDeleteSubtitle: "Remover este vínculo",
		    mcpServersBindingTargetAllMachines: "Todas as máquinas",
		    mcpServersBindingTargetMachine: ({ machine }: { machine: string }) => `Máquina: ${machine}`,
		    mcpServersBindingTargetWorkspace: ({ machine, path }: { machine: string; path: string }) =>
		      `Espaço de trabalho: ${machine} • ${path}`,
		    mcpServersBindingTargetAllMachinesSubtitle: "Ativar em todas as máquinas",
		    mcpServersBindingTargetMachineTitle: "Máquina",
		    mcpServersBindingTargetMachineSubtitle: "Ativar em uma única máquina",
		    mcpServersBindingTargetWorkspaceTitle: "Espaço de trabalho",
		    mcpServersBindingTargetWorkspaceSubtitle: "Ativar apenas para um caminho específico de espaço de trabalho",
		    mcpServersValidationFailed: "As configurações do servidor MCP são inválidas.",
		    mcpServersServerNotFound: "Servidor não encontrado.",
		    mcpServersBindingsEmptyTitle: "Ainda não há vínculos",
		    mcpServersBindingsEmptySubtitle: "Adicione um vínculo para usar este servidor.",
		    mcpServersAddBinding: "Adicionar vínculo",
		    mcpServersAddBindingSubtitle: "Ativar este servidor para máquinas ou workspaces",
		    mcpServersSaveDisabledSubtitle: "Não há alterações para salvar.",
		    mcpServersDeleteTitle: "Excluir servidor MCP?",
		    mcpServersDeleteConfirm: ({ name }: { name: string }) => `Excluir "${name}"?`,
		    mcpServersDeleteSubtitle: "Remover este servidor do seu catálogo",
		    mcpServersNoMachineSelected: "Nenhuma máquina selecionada",
		    mcpServersDetectedTitle: "Detectado nas configurações dos provedores",
		    mcpServersDetectedMachineTitle: "Máquina",
		    mcpServersDetectedRefreshTitle: "Atualizar servidores detectados",
		    mcpServersDetectedRefreshSubtitle: "Examinar os arquivos de configuração dos provedores nesta máquina",
		    mcpServersDetectedWarningsTitle: "Avisos de detecção",
		    mcpServersDetectedEmptyTitle: "Nenhum servidor MCP detectado",
		    mcpServersDetectedEmptySubtitle: "Clique em atualizar para examinar as configurações do Claude/Codex/OpenCode.",
		    mcpServersImportTitle: "Importar servidor MCP?",
		    mcpServersImportConfirm: ({ provider, name }: { provider: string; name: string }) =>
		      `Importar "${name}" de ${provider}?`,
		    mcpServersImportAction: "Importar",
		    mcpServersBindingSummaryAllMachines: "Todas as máquinas",
		    mcpServersBindingSummaryMachines: ({ count }: { count: number }) =>
		      `${count} máquina${count === 1 ? "" : "s"}`,
		    mcpServersBindingSummaryWorkspaces: ({ count }: { count: number }) =>
		      `${count} espaço${count === 1 ? " de trabalho" : "s de trabalho"}`,
		    mcpServersBindingSummaryNone: "Sem vínculo",
		    mcpServersPickWorkspaceTitle: "Escolher uma raiz de espaço de trabalho",
		    mcpServersBindingWorkspaceRootTitle: "Raiz do espaço de trabalho",
		    mcpServersBindingOverridesTitle: "Substituições",
		    mcpServersBindingOverridesNone: "Sem substituições",
		    mcpServersBindingOverridesCount: ({ count }: { count: number }) =>
		      `${count} substituição${count === 1 ? "" : "ões"}`,
		    mcpServersEditorEnv: "Ambiente",
		    mcpServersEnvAdd: "Adicionar variável de ambiente",
		    mcpServersEnvAddSubtitle: "Defina variáveis de ambiente para este servidor",
		    mcpServersEnvEmptyTitle: "Sem variáveis de ambiente",
		    mcpServersEnvEmptySubtitle: "Adicione variáveis de ambiente ou use Segredos salvos.",
		    mcpServersEditorHeaders: "Cabeçalhos",
		    mcpServersHeadersAdd: "Adicionar cabeçalho",
		    mcpServersHeadersAddSubtitle: "Defina cabeçalhos HTTP/SSE para este servidor",
		    mcpServersHeadersEmptyTitle: "Sem cabeçalhos",
		    mcpServersHeadersEmptySubtitle: "Adicione cabeçalhos se o servidor exigir autenticação.",
		    mcpServersEnvEditorTitle: "Editar variável de ambiente",
		    mcpServersHeadersEditorTitle: "Editar cabeçalho",
		    mcpServersEnvKeyLabel: "Nome da variável de ambiente",
		    mcpServersEnvKeyPlaceholder: "API_KEY",
		    mcpServersHeaderKeyLabel: "Nome do cabeçalho",
		    mcpServersHeaderKeyPlaceholder: "Authorization",
		    mcpServersValueSourceTitle: "Origem do valor",
		    mcpServersArgsPlaceholder: "--flag\nvalue",
		    mcpServersValueSourceLiteral: "Valor literal",
		    mcpServersValueSourceLiteralSubtitle: "Armazene um valor (com suporte a templates ${VAR})",
		    mcpServersValueSourceSavedSecret: "Segredo salvo",
		    mcpServersValueSourceSavedSecretNamed: ({ name }: { name: string }) => `Segredo salvo: ${name}`,
		    mcpServersValueSourceSavedSecretSubtitle: "Referencie um Segredo salvo",
		    mcpServersValueLiteralLabel: "Valor",
		    mcpServersValueLiteralPlaceholder: "Valor ou ${ENV_VAR}",
		    mcpServersValueSecretLabel: "Segredo salvo",
		    mcpServersValueSecretSelect: "Selecionar segredo",
		    mcpServersValueSecretSelectSubtitle: "Escolha um Segredo salvo",
		    mcpServersKeyInvalid: "A chave é inválida.",
		    mcpServersKeyAlreadyExists: "A chave já existe.",
		    mcpServersOverridesStdioTitle: "Substituições de Stdio",
		    mcpServersOverridesCommandTitle: "Substituir comando",
		    mcpServersOverridesCommandSubtitle: "Usar um comando diferente para este vínculo",
		    mcpServersOverridesArgsTitle: "Substituir argumentos",
		    mcpServersOverridesArgsSubtitle: "Usar argumentos diferentes para este vínculo (em branco = argumentos vazios)",
		    mcpServersOverridesRemoteTitle: "Substituições remotas",
		    mcpServersOverridesUrlTitle: "Substituir URL",
		    mcpServersOverridesUrlSubtitle: "Usar uma URL diferente para este vínculo",
		    mcpServersOverridesEnvPatchTitle: "Patch de ambiente",
		    mcpServersOverridesEnvPatchEmptyTitle: "Sem substituições de ambiente",
		    mcpServersOverridesEnvPatchEmptySubtitle: "Adicione substituições ou exclusões para variáveis de ambiente.",
		    mcpServersOverridesHeadersPatchTitle: "Patch de cabeçalhos",
		    mcpServersOverridesHeadersPatchEmptyTitle: "Sem substituições de cabeçalhos",
		    mcpServersOverridesHeadersPatchEmptySubtitle: "Adicione substituições ou exclusões para cabeçalhos.",
		    mcpServersOverridesDeleteValue: "Excluir esta chave neste vínculo",
		    mcpServersOverridesEnvPatchAddTitle: "Adicionar substituição de ambiente",
		    mcpServersOverridesEnvPatchAddSubtitle: "Defina ou substitua uma variável de ambiente para este vínculo",
		    mcpServersOverridesEnvPatchDeleteTitle: "Excluir chave de ambiente",
		    mcpServersOverridesEnvPatchDeleteSubtitle: "Remova uma variável de ambiente deste vínculo",
		    mcpServersOverridesHeadersPatchAddTitle: "Adicionar substituição de cabeçalho",
		    mcpServersOverridesHeadersPatchAddSubtitle: "Defina ou substitua um cabeçalho para este vínculo",
		    mcpServersOverridesHeadersPatchDeleteTitle: "Excluir chave de cabeçalho",
		    mcpServersOverridesHeadersPatchDeleteSubtitle: "Remova um cabeçalho deste vínculo",
		    mcpServersOverridesDeleteEnvTitle: "Excluir chave de ambiente",
		    mcpServersOverridesDeleteEnvPrompt: "Insira o nome da variável de ambiente a excluir deste vínculo.",
		    mcpServersOverridesDeleteHeaderTitle: "Excluir chave de cabeçalho",
		    mcpServersOverridesDeleteHeaderPrompt: "Insira o nome do cabeçalho a excluir deste vínculo.",
		    mcpServersOverridesCommandRequired: "A substituição de comando está ativada, mas vazia.",
		    mcpServersOverridesUrlRequired: "A substituição de URL está ativada, mas vazia.",
		    mcpServersTestTitle: "Teste",
		    mcpServersTestFooter: "Executa na máquina selecionada. Nenhum segredo é mostrado nos resultados.",
		    mcpServersTestMachineTitle: "Testar na máquina",
		    mcpServersTestBindingTitle: "Usar vínculo",
		    mcpServersTestNoBinding: "Sem vínculo",
		    mcpServersTestNoBindingSubtitle: "Testar sem substituições do vínculo",
		    mcpServersTestDirectoryTitle: "Diretório de trabalho",
		    mcpServersTestDirectorySubtitle: "Toque para definir um diretório",
		    mcpServersTestDirectoryPrompt: "Insira o diretório de trabalho para o teste.",
		    mcpServersTestRunTitle: "Testar servidor",
		    mcpServersTestRunSubtitle: "Conectar e listar ferramentas",
		    mcpServersTestResultOkTitle: "Teste concluído com sucesso",
		    mcpServersTestResultOkSubtitle: ({
		      toolCount,
		      durationMs,
		    }: {
		      toolCount: number;
		      durationMs: number;
		    }) => `${toolCount} ferramentas · ${durationMs}ms`,
		    mcpServersTestResultErrorTitle: "Teste falhou",
        ...mcpServersUxTranslationExtension,
        ...acpCatalogTranslationExtension.settings,

		    // Dynamic settings messages
		    accountConnected: ({ service }: { service: string }) =>
		      `Conta ${service} conectada`,
    machineStatus: ({
      name,
      status,
    }: {
      name: string;
      status: "online" | "offline";
    }) => `${name} está ${status === "online" ? "online" : "offline"}`,
		  featureToggled: ({
		      feature,
		      enabled,
		    }: {
		      feature: string;
		      enabled: boolean;
		    }) => `${feature} ${enabled ? "ativado" : "desativado"}`,
		  },

	  systemStatus: {
	    sections: {
	      application: "Aplicação",
	      updates: "Atualizações",
	      appHealth: "Saúde do app e sincronização",
	      currentServer: "Relay atual",
      identity: "Identidade conectada",
      configuredServers: "Relays configurados",
      machinesActiveServer: "Máquinas (relay ativo)",
      machinesOtherServer: ({ server }: { server: string }) => `Máquinas (${server})`,
      actions: "Ações",
    },
    application: {
      appVersion: "Versão do app",
      nativeVersion: "Versão nativa",
      buildNumber: "Número da build",
      applicationId: "ID do aplicativo",
      updateChannel: "Canal de atualização",
      updateId: "ID da atualização atual",
      runtimeVersion: "Versão de runtime",
      updateCreatedAt: "Data da atualização atual",
      launchSource: "Origem da inicialização",
      launchSourceEmbedded: "Binário nativo incorporado",
      launchSourceOta: "Atualização OTA baixada",
      launchSourceUnknown: "Desconhecido",
    },
    updates: {
      otaStatus: "Status OTA",
      lastChecked: "Última verificação",
      openStore: "Abrir atualização da loja",
      available: "Disponível",
      checkNow: "Verificar agora",
      checkNowSubtitle: "Verifique manualmente se há uma OTA mais nova no canal atual.",
      applyNow: "Aplicar atualização agora",
      disabled: "Desativado",
      applying: "Aplicando atualização",
      readyToApply: "Pronta para aplicar",
      downloading: "Baixando",
      downloadingProgress: ({ progress }: { progress: string }) => `Baixando (${progress})`,
      checking: "Verificando",
      error: "Erro",
      upToDate: "Atualizado",
      unknown: "Desconhecido",
    },
    ui: {
      dataReady: "Dados prontos",
      realtime: "Tempo real",
      socket: "Socket (WebSocket)",
      socketLastError: ({ error }: { error: string }) => `Último erro: ${error}`,
      lastSync: "Última sincronização",
    },
    server: {
      activeServer: "Relay ativo",
    },
    identity: {
      accountId: "ID da conta",
      username: "Nome de usuário",
    },
    servers: {
      noneConfigured: "Nenhum relay configurado",
      active: "Ativo",
    },
    machines: {
      none: "Nenhuma máquina",
      status: ({ status }: { status: string }) => `Status: ${status}`,
    },
    machine: {
      unknownHost: "Máquina desconhecida",
      online: "Conectada",
      offline: "Desconectada",
      fetchDoctorSnapshot: {
        loading: "Buscando relay/conta do daemon…",
        invalid: "Não foi possível ler o doctor snapshot da máquina",
      },
      daemonAttributionUnknown: "Relay/conta do daemon: desconhecido",
      daemonAttribution: ({ serverUrl, accountId }: { serverUrl: string; accountId: string }) =>
        `Daemon: ${serverUrl} • ${accountId}`,
      daemonAttributionAge: ({ age }: { age: string }) => `Última verificação: ${age}`,
      cliVersionBullet: ({ version }: { version: string }) => ` • v${version}`,
    },
    mismatch: "Incompatível",
    time: {
      secondsAgo: ({ count }: { count: number }) => `há ${count}s`,
      minutesAgo: ({ count }: { count: number }) => `há ${count}m`,
      hoursAgo: ({ count }: { count: number }) => `há ${count}h`,
      daysAgo: ({ count }: { count: number }) => `há ${count}d`,
    },
    actions: {
      runDiagnosis: "Executar diagnóstico",
      runDiagnosisSubtitle: "Detecta incompatibilidades de relay/conta/daemon",
      refreshMachineAttribution: "Atualizar atribuição do daemon",
      refreshMachineAttributionSubtitle: "Busca relay/conta do daemon para algumas máquinas online",
      copyJson: "Copiar JSON de Status do sistema",
      copyJsonSubtitle: "Compartilhe um snapshot redigido para suporte",
    },
  },

  diagnosis: {
    title: "Diagnóstico",
    sections: {
      overview: "Visão geral",
      actions: "Ações",
      pasteDoctorJson: "Colar CLI doctor JSON",
      machineRuns: "Execuções nas máquinas",
      serverProbe: "Teste do servidor",
      findings: "Achados",
    },
    overview: {
      activeServer: "Relay ativo",
      account: "Conta",
      onlineMachines: "Máquinas online (servidor ativo)",
      cachedAttribution: ({ count }: { count: number }) => `${count} doctor snapshot(s) em cache disponível(is)`,
    },
    actions: {
      run: "Executar diagnóstico",
      runSubtitle: "Verifica servidor, conta, máquinas e alvo do daemon",
      copyReport: "Copiar relatório de diagnóstico",
      copyReportSubtitle: "Copie um relatório JSON redigido para suporte",
    },
    pasteDoctorJson: {
      footer: "Dica: execute `happier doctor --json` no seu computador e cole aqui.",
      placeholder: '{ "capturedAt": "...", ... }',
      parse: "Validar JSON colado",
      ok: "O doctor JSON colado parece válido.",
      helper: "Opcional: cole doctor JSON para diagnosticar incompatibilidades quando a máquina não é acessível.",
      error: ({ error }: { error: string }) => `Doctor JSON inválido: ${error}`,
    },
    machine: {
      invalidDoctorSnapshot: "A máquina retornou um doctor snapshot inválido",
    },
    machineRuns: {
      none: "Nenhuma máquina online disponível",
      idle: "Ocioso",
      loading: "Executando…",
      ready: "Pronto",
      error: "Erro",
    },
    serverProbe: {
      title: "Diagnóstico do servidor",
      httpError: ({ status }: { status: string }) => `HTTP ${status}`,
    },
    findings: {
      notRun: "Execute o diagnóstico para ver resultados",
      notRunSubtitle: "Isso executa verificações seguras e redigidas (sem logs, a menos que você inclua diagnósticos em um relatório).",
      none: "Nenhum problema detectado",
      noneSubtitle: "Se o problema persistir, envie um bug report com diagnósticos.",
      code: ({ code }: { code: string }) => `Código: ${code}`,
      generic: {
        subtitle: ({ code }: { code: string }) => `Detalhes para ${code}`,
        steps: {
          reportIssue: "Envie um bug report e inclua este relatório de diagnóstico.",
        },
      },
      serverMismatch: {
        title: "Incompatibilidade de servidor (UI vs daemon)",
        subtitle: ({ ui, machine }: { ui: string; machine: string }) => `UI: ${ui} • Daemon: ${machine}`,
        steps: {
          chooseAccount: "Decida qual servidor/conta você quer usar.",
          switchUiServer: "Alinhe a UI e o daemon para o mesmo servidor.",
          restartDaemon: "Reinicie o daemon apontando para o servidor correto e tente novamente.",
        },
      },
      serverMismatchPasted: {
        title: "Incompatibilidade de servidor (UI vs colado)",
        subtitle: ({ ui, pasted }: { ui: string; pasted: string }) => `UI: ${ui} • Colado: ${pasted}`,
      },
      settingsMismatch: {
        title: "Incompatibilidade entre settings do CLI e servidor resolvido",
        subtitle: ({ settings, resolved }: { settings: string; resolved: string }) => `settings.json: ${settings} • resolvido: ${resolved}`,
      },
      accountMismatch: {
        title: "O aplicativo e a CLI usam contas diferentes",
        subtitle: ({ ui, machine }: { ui: string; machine: string }) => `Aplicativo: ${ui} • CLI: ${machine}`,
        steps: {
          signInSameAccount: "Garanta que UI e CLI estejam na mesma conta no mesmo servidor.",
          cliReauth: "No CLI: saia e autentique novamente no servidor correto.",
        },
      },
      machineMissingAccount: {
        title: "A máquina não possui informações de conta",
      },
      noOnlineMachines: {
        title: "Nenhuma máquina online",
        steps: {
          startDaemon: "Inicie o daemon (e garanta que ele continue rodando).",
          checkNetwork: "Verifique a rede e tente novamente.",
        },
      },
      serverDiagnosticsDisabled: {
        title: "Diagnóstico do servidor desativado",
        steps: {
          ok: "Isso é normal se o servidor tiver diagnósticos desativados.",
        },
      },
      serverAuthError: {
        title: "Erro de autenticação do servidor (401)",
      },
      serverUnreachable: {
        title: "Servidor inacessível",
        steps: {
          checkServerUrl: "Verifique a URL do servidor e a conectividade de rede.",
          tryAgain: "Tente novamente em instantes.",
        },
      },
      serverHttpError: {
        title: "Erro HTTP no diagnóstico do servidor",
        subtitle: ({ status }: { status: string }) => `O servidor respondeu com ${status}`,
      },
      activeServerNotInProfiles: {
        title: "Servidor ativo não encontrado nos perfis salvos",
      },
      multipleServers: {
        title: "Vários servidores detectados entre as máquinas",
      },
    },
  },

  connectedServices: {
    accountStatusConsent: {
      sectionTitle: "Estado da conta",
      toggleTitle: "Ler o uso da conta",
      toggleSubtitle: "Lê os limites de uso e o estado de verificação das contas deste serviço. Os pools ativam isto para os seus membros.",
      toggleSubtitleDefaultOn: "Mostra a cota e os horários de reposição das contas deste serviço.",
      noticeTitle: "Sobre o estado da conta",
      noticeBody: "Lê o uso a partir do serviço de contas do Google. O Google não oferece suporte oficial ao acesso de terceiros a estes serviços; ativar isto fica ao seu critério.",
      devinNoticeBody: "Envia a credencial de início de sessão da CLI do Devin ao serviço de contas do Devin para consultar os limites de utilização.",
      learnMore: "Saiba mais",
    },
    importAccounts: {
        unknownResult: "O resultado da importação é desconhecido. Atualize a lista de contas e confira este perfil antes de tentar novamente.",
        title: "Importar login existente",
        failed: "Não foi possível importar o login. Verifique se você está conectado na máquina selecionada e tente novamente.",
        actionDescription: "Copiar um login de uma das suas máquinas",
        description: "Copie o login para este perfil criptografado. Tokens de renovação compartilhados podem mudar, e o aplicativo local pode pedir um novo login.",
        unsupported: "Importação indisponível. Escolha outra máquina ou atualize sua CLI.",
        credentialsUnavailable: "Nenhum login utilizável. Entre no aplicativo local e tente novamente.",
        profileConflict: "O perfil pertence a outra conta ou mudou durante a importação. Escolha um novo nome.",
        reauthorizationRequired: "Entre novamente no aplicativo local e tente de novo.",
        imported: "Login importado",
        refreshFailed: "O login foi importado, mas a lista de contas não foi atualizada. Reabra os serviços conectados.",
    },
      subscription: {
          title: "Assinatura",
          currentPeriod: "Período atual",
          renewal: "Renovação",
          renewalOn: "Ativada",
          renewalOff: "Desativada",
          active: "Ativa",
          renews: ({ date }: { date: string }) => `Renova em ${date}`,
          ends: ({ date }: { date: string }) => `Termina em ${date}`,
          renewsInDays: ({ days }: { days: number }) => `Renova em ${days} dia${days === 1 ? '' : 's'}`,
          endsInDays: ({ days }: { days: number }) => `Termina em ${days} dia${days === 1 ? '' : 's'}`,
          periodEnds: ({ date }: { date: string }) => `O período atual termina em ${date}`,
          period: ({ start, end }: { start: string; end: string }) => `${start} – ${end}`,
          periodStarted: ({ date }: { date: string }) => `Iniciada em ${date}`,
          accessUntil: ({ date }: { date: string }) => `O acesso continua até ${date}`,
          checked: ({ time }: { time: string }) => `Verificado às ${time}`,
          lastKnown: ({ summary }: { summary: string }) => `Última informação: ${summary}`,
          unavailable: "Detalhes da assinatura indisponíveis",
          refreshFailed: "Não foi possível atualizar os detalhes da assinatura. As últimas informações conhecidas são exibidas.",
          outdated: "Os detalhes da assinatura podem estar desatualizados.",
          none: "Sem assinatura",
      },
    fallbackName: "Serviço conectado",
    serviceNames: {
      claudeSubscription: "Assinatura Claude",
      openaiCodex: "Codex da OpenAI",
      openai: "Chave de API da OpenAI",
      anthropic: "Chave de API da Anthropic",
      gemini: "Gemini do Google",
      antigravity: 'Google Antigravity',
      github: "GitHub",
    },
    title: "Serviços conectados",
    authChip: {
      label: "Autenticação",
      labelWithCount: ({ count }: { count: number }) => `Autenticação: ${count}`,
      nativeLabel: "Auth CLI",
      connectedCountLabel: ({ count }: { count: number }) => `${count} conectados`,
    },
    authSwitch: {
      activeTurnDisabled:
        "Termine ou pare o turno atual antes de mudar a autenticação.",
      readOnlyDisabled: "Você precisa de acesso de edição para mudar a autenticação.",
      switchFailed: "Não foi possível mudar a autenticação desta sessão.",
            errors: {
                groupGenerationConflict: 'O Pool de contas mudou antes de a troca ser concluída. Atualize a lista de contas e tente novamente.',
                providerStateSharingUnavailable: 'Não foi possível verificar as configurações de compartilhamento de estado do provedor nesta máquina. Atualize a conexão do daemon e tente novamente.',
                profileDisconnected: 'A conta conectada selecionada precisa ser autenticada novamente antes de ser usada.',
                profileMissing: 'A conta conectada selecionada não está mais disponível. Atualize a lista de contas e escolha outra.',
                groupMissing: 'O Pool de contas selecionado não está mais disponível. Atualize a lista de contas e escolha outro Pool.',
                metadataUpdateFailed: 'A sessão não conseguiu salvar a nova seleção de autenticação. Tente novamente depois que a sessão terminar a sincronização.',
                restartDisallowedByExecutionPolicy: 'Esta alteração de autenticação exige uma reinicialização que não é permitida enquanto a sessão está em execução. Pare a sessão antes de alterar a autenticação.',
                restartFailed: 'Não foi possível reiniciar a sessão com a nova seleção de autenticação. Pare a sessão e tente novamente.',
                hotApplyFailed: 'A sessão em execução rejeitou a nova seleção de autenticação. Reinicie a sessão e tente novamente.',
                agentMismatch: 'Esta seleção de autenticação não corresponde ao backend da sessão.',
                sessionNotFound: 'Esta sessão não está mais disponível na máquina selecionada.',
                unsupportedService: 'Este backend não oferece suporte ao serviço conectado selecionado.',
                accountSettingsRefreshFailed: 'O daemon não conseguiu atualizar as configurações da conta antes de trocar a autenticação. Reconecte e tente novamente.',
            },
      confirmTitle: "Mudar a autenticação da sessão?",
      confirmBody:
        "A sessão será reiniciada ou atualizará as credenciais do serviço conectado antes do próximo turno.",
      confirmAction: "Mudar autenticação",
      status: {
        liveApplied: "Autenticação alterada na sessão em execução",
        credentialsRefreshed: "Autenticação atualizada",
        restarting: "Reiniciando sessão",
        appliesOnNextResume: "Aplica-se na próxima retomada",
        partialApplication: "Autenticação parcialmente trocada",
        partialApplicationForService: ({ service }: { service: string }) => `Autenticação de ${service} não foi totalmente trocada`,
      },
      partialApply: {
        title: 'Autenticação trocada parcialmente',
        body: 'A nova conta foi salva, mas aplicá-la a esta sessão em execução não foi totalmente concluído. Tente novamente ou reverta para manter esta sessão na conta anterior.',
        retry: 'Tentar aplicar novamente a esta sessão',
        revert: 'Reverter para a conta anterior',
      },
    },
    defaultAuth: {
      title: "Configuração padrão do backend",
      footer:
        "Escolha qual conta conectada cada backend deve usar quando uma nova sessão começar.",
      agentDetailTitle: "Autenticação padrão",
      agentDetailFooter:
        "Isso grava o mesmo padrão usado nas configurações de serviços conectados.",
      rowDetail: "Padrão",
      warning: {
        connected_profile_unavailable:
          "A conta conectada padrão não está disponível; usando autenticação nativa.",
        connected_group_unavailable:
          "O Pool conectado padrão não está disponível; usando autenticação nativa.",
        connected_group_disabled:
          "Os Pools conectados estão desativados aqui; usando autenticação nativa.",
        connected_service_unsupported:
          "Este backend não oferece suporte a esse serviço conectado; usando autenticação nativa.",
      },
      poolSuggestion: {
        body: ({ pool }: { pool: string }) => `Use o grupo ${pool} para que as sessões alternem e evitem os limites de uso.`,
        accept: "Usar grupo",
        dismiss: "Dispensar",
      },
    },
    list: {
      empty: "Ainda não há serviços conectados.",
      connectedCount: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "conectado", plural: "conectados" })}`,
      needsReauth: "precisa de reautenticação",
      notConnected: "não conectado",
      addServiceTitle: "Conectar um serviço",
      addServiceMessage: "Escolha um serviço para conectar uma conta.",
    },
    providerStateSharing: {
      title: "Compartilhamento de estado do provedor",
      footer: "A autenticação de serviços conectados permanece sempre isolada. O estado de sessão é compartilhado entre suas contas conectadas por padrão para que provedores compatíveis retomem as mesmas sessões; desative para manter as sessões separadas.",
      configTitle: "Compartilhar configuração do provedor",
      agentConfigTitle: ({ agent }: { agent: string }) => `Compartilhamento de configuração do ${agent}`,
      configLinkedTitle: "Vincular configuração ativa",
      configLinkedSubtitle: "Use links quando houver suporte para que sessões conectadas leiam a configuração atual do provedor.",
      configCopiedTitle: "Copiar snapshot de configuração",
      configCopiedSubtitle: "Copie a configuração do provedor sempre que a autenticação for materializada.",
      configIsolatedTitle: "Manter configuração isolada",
      configIsolatedSubtitle: "Não compartilhe a configuração nativa do provedor com homes de serviços conectados.",
      stateTitle: "Compartilhar sessões e estado do provedor",
      agentStateTitle: ({ agent }: { agent: string }) => `Compartilhamento de sessões e estado do ${agent}`,
      stateEnabledSubtitle: "Permita que provedores compatíveis retomem as mesmas sessões entre autenticação nativa e conectada.",
      stateDisabledSubtitle: "Mantenha sessões e estado local do provedor separados, salvo quando um fluxo específico ativar o compartilhamento.",
      sharedStatePrivacyTitle: "Compartilhar estado do provedor",
      sharedStatePrivacyBody: ({ agent }: { agent: string }) =>
        `${agent} pode ler arquivos locais de sessão do provedor a partir de homes de serviços conectados. Ative apenas para contas que você aceita vincular.`,
      sharedStateActiveNoteTitle: "As sessões são compartilhadas entre as contas conectadas",
      sharedStateActiveNoteBody: "Provedores compatíveis podem ler seus arquivos locais de sessão do provedor em todas as contas que você conectar. Desative \"Compartilhar sessões e estado do provedor\" para manter separadas as sessões de cada conta.",
      unavailable: {
        notImplemented: "O compartilhamento ainda não está disponível para este provedor.",
        dynamicDiagnosticsRequired: "O compartilhamento precisa de uma verificação de disponibilidade em tempo de execução antes de ser ativado.",
      },
    },
    quota: {
      refreshing: "Atualizando uso…",
      loading: "Carregando…",
      error: ({ message }: { message: string }) => `Erro: ${message}`,
      lastUpdated: ({ time }: { time: string }) => `Última atualização: ${time}`,
      lastUpdatedStale: ({ time }: { time: string }) =>
        `Última atualização: ${time} • desatualizado`,
      noData: "Ainda não há dados de cota",
      planLabel: ({ plan }: { plan: string }) => `Plano: ${plan}`,
      recoveryCreditTitle: ({ count }: { count: number }) => count === 1 ? "1 reset available" : `${count} resets available`,
      recoveryCreditSubtitle: "Aplique um reset de uso para recuperar cota agora.",
      recoveryCreditExpires: ({ time }: { time: string }) => `Expires: ${time}`,
      recoveryCreditApplying: "Aplicando reset…",
      recoveryCreditMachineUnavailable: "Nenhuma máquina ativa está disponível para aplicar este reset.",
      recoveryCreditNothingToReset: "De momento, nenhuma janela de utilização esgotada precisa de ser reposta.",
      recoveryCreditBadge: ({ count }: { count: number }) => count === 1 ? "1 reset" : `${count} resets`,
      remaining: ({ percent }: { percent: string }) => `${percent} restante`,
      remainingWithReset: ({ percent, reset }: { percent: string; reset: string }) =>
        `${percent} restante · reinicia em ${reset}`,
      usageCount: ({ used, limit }: { used: number; limit: number }) =>
        `${used}/${limit} usado`,
      duration: {
        seconds: ({ seconds }: { seconds: number }) => `${seconds} s`,
        now: "agora",
        outdated: "desatualizado",
        daysHours: ({ days, hours }: { days: number; hours: number }) =>
          `${days}d ${hours}h`,
        hoursMinutes: ({ hours, minutes }: { hours: number; minutes: number }) =>
          `${hours}h ${minutes}m`,
        hours: ({ hours }: { hours: number }) => `${hours}h`,
        minutes: ({ minutes }: { minutes: number }) => `${minutes}m`,
      },
    },
    account: {
      refreshA11y: "Atualizar uso e limites",
      usageCaption: "Uso",
      resetsCaption: "Redefinições de cota",
      credits: {
        title: "Créditos",
        balance: ({ balance }: { balance: string }) => `${balance} créditos`,
        spent: "Nenhum restante",
        includedUsed: "Limites incluídos esgotados · créditos disponíveis",
      },
      usedDetail: ({ used, limit }: { used: string; limit: string }) => `${used}/${limit} usado`,
      capacity: ({ percent }: { percent: number }) => `${percent}% de capacidade`,
      memberEnabledLabel: "Habilitado no Pool",
      poolsLabel: "Pools",
      planEmailSubtitle: ({ plan, email }: { plan: string; email: string }) => `${plan} · ${email}`,
      poolsCount: ({ count }: { count: number }) => count === 1 ? "1 pool" : `${count} pools`,
      defaultStarA11y: "Conta padrão",
      setActiveA11y: "Definir como conta ativa",
      activeMemberA11y: "Conta ativa",
      resets: {
        use: "Usar",
        available: "Redefinição disponível",
        remainingCount: ({ count }: { count: number }) => `Redefinições guardadas: ${count}`,
        appliesTo: ({ limits }: { limits: string }) => `Aplica-se a: ${limits}`,
        fiveHourLimit: "Limite de 5 horas",
        weeklyLimit: "Limite semanal",
        unavailableReasons: {
          paused: "Em pausa",
          cooldown: "Aguardando o período de espera",
          ineligible: "Não elegível",
          not_selected: "Não selecionado",
          provider_unavailable: "Provedor indisponível",
          not_started: "Ainda não iniciado",
          expired: "Expirado",
          consumed: "Já usado",
          unknown: "Indisponível agora",
        },
        rowLabel: ({ date, countdown }: { date: string; countdown: string }) => `Expira ${date} · ${countdown}`,
        now: "agora",
        inDays: ({ days }: { days: number }) => `em ${days}d`,
        confirmTitle: "Usar esta redefinição?",
        confirmMessage: "Isso aplica uma redefinição de uso para recuperar cota agora. Não pode ser desfeito.",
        confirmCta: "Usar redefinição",
      },
    },
    requestErrors: {
      unreachable: "Não foi possível conectar ao servidor do Happier. Verifique sua rede ou conexão VPN e tente novamente.",
      timeout: "O servidor do Happier não respondeu a tempo.",
      serverHttp: ({ status }: { status: string }) => `O servidor do Happier retornou um erro (${status}). Tente novamente em instantes.`,
    },
    oauthPaste: {
      invalidConfig: "Configuração de serviço conectado inválida.",
      connectWebGroupTitle: "Conectar (web)",
      connectWebDescription:
        "Abra a URL de autorização, conclua o OAuth no navegador e depois copie/cole a URL final redirecionada de volta no Happier.",
      openAuthorizationUrl: "Abrir URL de autorização",
      opensInNewTab: "Abre em uma nova aba",
      preparing: "Preparando…",
      pasteRedirectUrl: "Colar URL de redirecionamento",
      pasteRedirectUrlPlaceholder: "Colar URL de redirecionamento",
      pasteRedirectUrlPromptBody:
        "Após concluir o OAuth, copie a URL final redirecionada da barra de endereços do navegador e cole aqui.",
      providerOverrides: {
        antigravity: {
          connectWebDescription: "Próximo passo: entre com o Google. O Antigravity mostra um código de autorização para copiar.",
          pasteRedirectUrlPromptBody: "1) Entre com o Google. 2) Copie o código de autorização mostrado em antigravity.google. 3) Cole-o abaixo e mantenha este login aberto.",
          pasteRedirectUrlPlaceholder: "Cole o código de autorização do Antigravity",
          pasteRedirectUrlTitle: "Colar código de autorização",
        },
        claudeSubscription: {
          connectWebDescription:
            "Próximo passo: faça login na página que abrir. O Claude pode mostrar uma sequência de código em vez de redirecionar automaticamente.",
          pasteRedirectUrlPromptBody:
            "1) Faça login na página que abrir. 2) Copie a URL final ou o valor completo \"code#state\" exibido pelo Claude. 3) Cole no campo abaixo.",
          pasteRedirectUrlPlaceholder: "Colar URL de redirecionamento ou code#state",
          errors: {
            missingState:
              "Falta o estado OAuth. Se o Claude mostrar um código, copie o valor completo \"code#state\", não apenas o código.",
          },
        },
      },
      tryDeviceInstead: "Tentar autenticação do dispositivo",
      tryEmbeddedInstead: "Tentar navegador no app",
      working: "Processando…",
      alerts: {
        connectedTitle: "Conectado",
        connectedBody: ({ serviceId, profileId }: { serviceId: string; profileId: string }) =>
          `${serviceId} (${profileId}) está conectado.`,
        failedToOpenUrl: "Não foi possível abrir a URL",
        failedToConnect: "Falha ao conectar",
      },
      errors: {
        missingState: "Falta o estado OAuth na URL de redirecionamento.",
        stateMismatch: "Esta resposta de autorização não corresponde à tentativa atual. Inicie uma nova autorização.",
        rejected: ({ reason }: { reason: string }) => `O provedor rejeitou a autorização: ${reason}`,
        rejectedGeneric: "O provedor rejeitou a autorização.",
        exchangeOutcomeUnknown: "Não foi possível confirmar se o início de sessão foi concluído. Verifique as contas conectadas e, se necessário, inicie sessão novamente com um novo código.",
        responseKept: "O pedido não foi enviado. Verifica a ligação e carrega em Continuar para usar a resposta que já colaste.",
      },
    },
    oauthEmbedded: {
      title: "Conectar (navegador no app)",
      description:
        "Inicie o login em um navegador incorporado. Se não funcionar, use o método de colar a redireção.",
      startButton: "Iniciar login",
    },
    deviceAuth: {
      invalidConfig: "Configuração do serviço conectado inválida.",
      title: "Conectar (dispositivo)",
      description:
        "Abra a página de verificação, insira o código e mantenha esta tela aberta até que a conexão seja concluída.",
      openVerificationUrl: "Abrir página de verificação",
      userCode: "Código do usuário",
      securityHint:
        "Dica: toque em Copiar para copiar o código. Insira-o apenas em auth.openai.com. Nunca compartilhe com ninguém.",
      deviceAuthDisabledHint:
        "Se a página de verificação informar que a autorização por código de dispositivo está desativada, ative “Enable device code authorization for Codex” nas configurações do ChatGPT e tente novamente.",
      preparing: "Preparando…",
      waiting: "Aguardando aprovação…",
      polling: "Verificando aprovação…",
      usePasteInstead: "Usar URL de redirecionamento colada",
      useBrowserInstead: "Usar navegador no app",
      alerts: {
        connectedTitle: "Conectado",
        connectedBody: ({ serviceId, profileId }: { serviceId: string; profileId: string }) =>
          `${serviceId} (${profileId}) está conectado.`,
        failedToConnect: "Falha ao conectar",
        failedToStart: "Falha ao iniciar a autenticação do dispositivo",
      },
    },
    diagnostics: {
      title: {
        provider_session_state_unavailable_for_resume: "Troca indisponível",
        connected_service_materialization_identity_missing: "Identidade do serviço conectado ausente",
        resume_reachability_inputs_missing: "Não é possível verificar a retomada da sessão",
        metadata_update_failed: "A seleção de autenticação não foi salva",
        no_eligible_group_member: "Nenhuma conta de fallback disponível",
        recovery_retry_scheduled: "Recuperação do provedor agendada",
        recovery_dead_lettered: "A recuperação do provedor precisa de atenção",
        runtime_auth_recovery_superseded: "A recuperação do provedor foi substituída",
        runtime_auth_generation_stale: "A recuperação do provedor está desatualizada",
        hot_apply_unavailable: "A troca de conta em tempo real não está disponível",
        app_server_unavailable: "O servidor de app do provedor não está disponível",
        provider_account_adoption_mismatch: "O provedor não trocou de conta",
        provider_account_identity_unverified: "A identidade da conta do provedor não está verificada",
        post_switch_verification_failed: "Não foi possível verificar a conta do provedor",
        quota_snapshot_stale: "Os dados de cota estão desatualizados",
        quota_fetch_disabled: "As verificações de cota estão desativadas",
        quota_fetch_backoff: "As verificações de cota estão em espera",
        auth_surface_weakly_verified: "Regravação da autenticação verificada",
        connected_service_restart_requested: "Reinicialização da sessão solicitada",
        connected_service_credential_reconnect_required: "A conta conectada precisa ser reconectada",
        connected_service_profile_missing: 'A conta conectada já não existe',
        claude_subscription_missing_claude_code_scope: "O acesso ao Claude Code precisa ser reconectado",
        claude_subscription_native_auth_materialization_failed: "Não foi possível preparar as credenciais do Claude Code",
        claude_subscription_setup_token_not_supported_for_unified: "O token de configuração do Claude não pode iniciar o modo Unified",
      },
      status: {
        providerSessionStateUnavailableForResume: "Não foi possível levar o estado da sessão",
        providerAccountAdoptionMismatch: "O provedor permaneceu em outra conta",
        postSwitchVerificationFailed: "Não foi possível verificar a conta do provedor",
        recoveryRetryScheduled: "Nova tentativa de recuperação do provedor agendada",
        metadataUpdateFailed: "Não foi possível salvar a seleção de autenticação",
        noEligibleGroupMember: "Nenhuma conta de fallback está elegível",
        provider_session_state_unavailable_for_resume: "Não foi possível transferir o estado da sessão",
        connected_service_materialization_identity_missing: "Identidade do serviço conectado ausente",
        resume_reachability_inputs_missing: "Não é possível verificar a retomada da sessão",
        metadata_update_failed: "Não foi possível salvar a seleção de autenticação da sessão",
        no_eligible_group_member: "Nenhuma conta de fallback está elegível",
        recovery_retry_scheduled: "Nova tentativa de recuperação do provedor agendada",
        recovery_dead_lettered: "A recuperação do provedor atingiu o limite de tentativas",
        runtime_auth_recovery_superseded: "A recuperação do provedor foi substituída",
        runtime_auth_generation_stale: "A geração de recuperação do provedor está desatualizada",
        hot_apply_unavailable: "Troca de conta em tempo real indisponível",
        app_server_unavailable: "Servidor de app do provedor indisponível",
        provider_account_adoption_mismatch: "O provedor permaneceu em outra conta",
        provider_account_identity_unverified: "Identidade da conta do provedor não verificada",
        post_switch_verification_failed: "Não foi possível verificar a conta do provedor",
        quota_snapshot_stale: "Os dados de cota estão desatualizados",
        quota_fetch_disabled: "Verificações de cota desativadas",
        quota_fetch_backoff: "Verificações de cota temporariamente em espera",
        auth_surface_weakly_verified: "Regravação da autenticação verificada parcialmente",
        connected_service_restart_requested: "Reinicialização da sessão solicitada",
        connected_service_credential_reconnect_required: "A conta conectada precisa ser reconectada",
        connected_service_profile_missing: 'A conta conectada já não existe',
        claude_subscription_missing_claude_code_scope: "Reconecte a assinatura do Claude para o Claude Code",
        claude_subscription_native_auth_materialization_failed: "Não foi possível preparar a autenticação nativa do Claude Code",
        claude_subscription_setup_token_not_supported_for_unified: "Reconecte o Claude com OAuth para o modo Unified",
      },
      body: {
        default: "Revise as contas conectadas e tente novamente.",
        provider_session_state_unavailable_for_resume: ({ reason, agentId }: { reason: string; agentId: string }) =>
            `Review connected accounts, then start fresh under the selected account or continue with the current account. ${agentId} reported: ${reason}.`,
        connected_service_materialization_identity_missing: "Esta sessão não tem a identidade do serviço conectado necessária para reutilizar o estado materializado do provedor. Comece novamente com a conta selecionada ou continue com a conta atual.",
        resume_reachability_inputs_missing: ({ reason, agentId }: { reason: string; agentId: string }) =>
            `The daemon could not verify ${agentId} resume state because required resume inputs were missing. Reported reason: ${reason}. Start fresh under the selected account or continue with the current account.`,
        metadata_update_failed: "A sessão não conseguiu salvar a nova seleção de autenticação. Tente novamente após a sessão terminar a sincronização.",
        no_eligible_group_member: "Nenhuma conta neste Pool está elegível para fallback no momento. Revise as contas conectadas e reconecte um perfil se necessário.",
        recovery_retry_scheduled: "Happier agendou uma nova tentativa de recuperação do provedor. Você pode tentar novamente agora ou revisar as contas conectadas.",
        recovery_dead_lettered: "Happier esgotou as tentativas automáticas de recuperação do provedor. Revise as contas conectadas ou reconecte o perfil selecionado.",
        runtime_auth_recovery_superseded: "Esta tentativa de recuperação do provedor foi substituída por um estado mais recente do serviço conectado. O Happier não continuará tentando a conta desatualizada.",
        runtime_auth_generation_stale: "Esta tentativa de recuperação do provedor pertence a uma geração mais antiga do serviço conectado. Aguarde a troca mais recente ou revise as contas conectadas.",
        hot_apply_unavailable: "Este provedor não pode trocar a autenticação com segurança na sessão em execução. O Happier aguardará uma reinicialização segura ou o próximo caminho de recuperação elegível.",
        app_server_unavailable: "O servidor de app do provedor não estava disponível para verificar ou aplicar a troca de autenticação. Tente novamente quando a sessão estiver pronta.",
        provider_account_adoption_mismatch: "O provedor permaneceu em outra conta após a troca. Revise as contas conectadas ou tente a troca novamente.",
        provider_account_identity_unverified: "O Happier não conseguiu comprovar a identidade da conta ativa do provedor. Ele evitará distribuir para a mesma conta até que haja uma prova mais forte.",
        post_switch_verification_failed: "Happier não conseguiu verificar se o provedor adotou a conta selecionada. Revise as contas conectadas ou tente a troca novamente.",
        quota_snapshot_stale: "O snapshot de cota mais recente é antigo demais para conduzir uma troca proativa. O Happier continuará usando recuperação reativa até haver cota atualizada.",
        quota_fetch_disabled: "As verificações de cota estão desativadas no momento para este provedor. O Happier continuará usando recuperação reativa.",
        quota_fetch_backoff: "As verificações de cota estão temporariamente em espera após uma resposta do provedor ou da rede. O Happier tentará atualizar a cota mais tarde.",
        auth_surface_weakly_verified: "O Happier verificou que os arquivos de autenticação selecionados foram regravados, mas este provedor não expõe a identidade exata da conta ativa.",
        connected_service_restart_requested: "O Happier solicitou uma reinicialização segura da sessão para aplicar a conta conectada selecionada.",
        connected_service_credential_reconnect_required: "A conta conectada selecionada precisa ser reconectada antes que esta sessão possa ser retomada. Reconecte o perfil e tente novamente.",
        connected_service_profile_missing: 'Esta sessão está definida para uma conta conectada que já não existe, por isso não pode iniciar. Escolha outra conta para a sessão no menu de contas e tente novamente.',
        claude_subscription_missing_claude_code_scope: "Este perfil do Claude foi conectado antes de os escopos do Claude Code serem concedidos. Reconecte-o e tente novamente a sessão ou a troca de Pool.",
        claude_subscription_native_auth_materialization_failed: "O Happier não conseguiu criar o arquivo de credenciais nativas do Claude Code para este perfil. Reconecte o perfil ou escolha outro membro do Pool.",
        claude_subscription_setup_token_not_supported_for_unified: "O modo Claude Unified deve iniciar a CLI do Claude com credenciais OAuth nativas. Reconecte este perfil com OAuth em vez de um token de configuração.",
      },
      actions: {
        viewLatestFork: "Ver bifurcação mais recente",
        viewNativeFork: "Ver bifurcação nativa",
      },
    },
    reconnect: {
      identityMismatchTitle: "Substituir conta conectada?",
      identityMismatchBody:
        "As novas credenciais pertencem a outra conta do provedor. Confirme para manter o mesmo ID de perfil e substituir a conta vinculada a ele.",
      identityMismatchConfirm: "Substituir conta",
      targetMismatch: "Esta reconexão retornou credenciais para outro perfil conectado. Inicie a reconexão novamente pelo perfil de destino.",
    },
    detail: {
      unknownService: "Serviço conectado desconhecido.",
      actionsGroupTitle: "Ações",
      actions: {
        setDefault: "Definir como padrão",
        unsetDefault: "Remover padrão",
        editLabel: "Editar rótulo",
        reconnect: "Reconectar",
        replaceToken: "Substituir token",
        openAccount: "Abrir conta",
      },
      segments: {
        accounts: "Contas",
        pools: "Pools",
      },
      setDefaultProfileTitle: "Definir perfil padrão",
      setDefaultProfileSubtitleDefault: ({ profileId }: { profileId: string }) =>
        `Padrão: ${profileId}`,
      setDefaultProfileSubtitleChoose:
        "Escolha qual perfil é selecionado por padrão",
      setProfileLabelTitle: "Definir rótulo do perfil",
      setProfileLabelSubtitle:
        "Rótulo opcional exibido nos seletores de autenticação",
      addOauthProfileTitle: "Adicionar perfil OAuth",
      addOauthProfileSubtitle: "Conectar um novo perfil de conta",
      addOauthProfileDeviceTitle: "Adicionar via autenticação do dispositivo",
      addOauthProfileDeviceSubtitle: "Recomendado para web/ambientes remotos",
      addOauthProfilePasteTitle: "Adicionar via colar redirecionamento",
      signInWithGoogle: 'Entrar com o Google',
      addOauthProfilePasteSubtitle: "Fluxo manual de copiar/colar URL de redirecionamento",
      addOauthProfileBrowserTitle: "Adicionar via navegador no app",
      addOauthProfileBrowserSubtitle: "Use um navegador incorporado quando suportado",
      connectApiKeyTitle: "Conectar com chave de API",
      connectApiKeySubtitle: "Cole uma chave de API da Anthropic",
      connectSetupTokenTitle: "Conectar com setup-token",
      connectSetupTokenSubtitle: "Cole um setup-token do Claude (de claude setup-token)",
      connectAccessTokenTitle: "Conectar com token de acesso",
      connectAccessTokenSubtitle: "Cole um token de acesso pessoal do GitHub",
      openGithubTokenTemplateTitle: "Criar token do GitHub",
      openGithubTokenTemplateSubtitle: "Abra o GitHub com as permissões necessárias ao Happier já preenchidas",
      disconnectConfirmBody: ({ service, profileId }: { service: string; profileId: string }) =>
        `Desconectar ${service} (${profileId})?`,
      disconnectGroupCleanupConfirmBody: ({ service, profileId, groups }: { service: string; profileId: string; groups: string }) =>
        `Desconectar ${service} (${profileId}) e removê-lo de ${groups}?`,
      prompts: {
        profileIdTitle: "ID do perfil",
        profileIdBody: "Use um rótulo curto como work, personal, alt.",
        profileIdPlaceholder: "trabalho",
        apiKeyTitle: "Chave de API",
        apiKeyBody: "Cole sua chave de API da Anthropic.",
        apiKeyPlaceholder: "ex.: sk-ant-…",
        setupTokenTitle: "Token de configuração",
        setupTokenBody: "Cole seu setup-token do Claude (de claude setup-token).",
        setupTokenPlaceholder: "ex.: sk-ant-oat01-…",
        accessTokenTitle: "Token de acesso",
        accessTokenBody: "Cole seu token de acesso pessoal do GitHub. Use um token fine-grained com Conteúdo, Pull requests e Administração em leitura e escrita para que os fluxos de PR e publicação de repositórios funcionem.",
        accessTokenPlaceholder: "github_pat_…",
        profileLabelTitle: "Rótulo do perfil",
        profileLabelBody: "Opcional. Exibido nos seletores de autenticação.",
        profileLabelPlaceholder: "Conta de trabalho",
      },
      alerts: {
        invalidProfileIdTitle: "ID de perfil inválido",
        invalidProfileIdBody:
          "Use letras, números, hífen ou sublinhado (máx. 64).",
        unknownProfileTitle: "Perfil desconhecido",
        unknownProfileBody: ({ profileId, service }: { profileId: string; service: string }) =>
          `Nenhum perfil chamado \"${profileId}\" existe para ${service}.`,
        failedToOpenTokenSetupUrl: "Não foi possível abrir as configurações do token do GitHub.",
      },
      errors: {
        credentialReferencedByGroup: "Esta conta ainda é usada por um Pool de contas. Remova-a do Pool e tente novamente.",
        credentialNotFound: "Esta conta conectada já foi removida.",
        serviceUnsupportedServer: 'Este relay não suporta este serviço conectado. Atualize o relay para conectá-lo.',
        credentialRequestFailed: "A solicitação da conta conectada falhou. Atualize os serviços conectados e tente novamente.",
        groupRequestFailed: "A solicitação do Pool de contas falhou. Atualize os serviços conectados e tente novamente.",
        generationConflict: "Este Pool de contas mudou antes da ação terminar. Atualize os serviços conectados e tente novamente.",
        groupNotFound: "Este Pool de contas não existe mais. Atualize os serviços conectados e tente novamente.",
        memberNotFound: "Esta conta não é mais membro do Pool. Atualize os serviços conectados e tente novamente.",
        profileNotFound: "Esta conta conectada não existe mais. Atualize os serviços conectados e tente novamente.",
        fallbackDisabled: "A troca manual de Pool está desativada por este servidor.",
        requestFailed: "A solicitação do serviço conectado falhou. Atualize os serviços conectados e tente novamente.",
        runtimeCooldown: ({ reset }: { reset: string }) =>
          `Esta conta está em cooldown até ${reset}.`,
        runtimeCooldownWithoutReset: "Esta conta está temporariamente em cooldown.",
        runtimeCooldownOverrideTitle: "Trocar para uma conta em cooldown?",
        runtimeCooldownOverrideBody: ({ reset }: { reset: string }) =>
          `Esta conta está em cooldown até ${reset}. Trocar para ela mesmo assim?`,
        runtimeCooldownOverrideBodyWithoutReset: "Esta conta está temporariamente em cooldown. Trocar para ela mesmo assim?",
        runtimeCooldownOverrideConfirm: "Trocar mesmo assim",
        disconnectGroupCleanupRetryTitle: "Remover dos Pools?",
        disconnectGroupCleanupRetryBody: ({ service, profileId }: { service: string; profileId: string }) =>
          `${service} (${profileId}) ainda é usada por um Pool de contas. Removê-la dos Pools e desconectá-la?`,
        disconnectGroupCleanupRetryConfirm: "Remover e desconectar",
      },
      profiles: {
        empty: "Ainda não há perfis.",
        connected: "Conectado",
        defaultBadge: "Padrão",
        needsReauth: "Precisa reautenticar",
        refreshing: "Atualizando",
        refreshFailedRetryable: "Atualização falhou; tentará novamente",
      },
      groups: {
        title: "Pools",
        empty: "Ainda não há pools.",
        activeMember: ({ member }: { member: string }) => `Ativo ${member}`,
        memberIdentity: ({ label, id }: { label: string; id: string }) => `${label} (${id})`,
        enabledMembers: ({ enabled, total }: { enabled: number; total: number }) => `${enabled}/${total} habilitados`,
        autoFallbackEnabled: "Fallback automático ativado",
        autoFallbackDisabled: "Fallback automático desativado",
        strategyPriority: "Ordem de prioridade",
        strategyLeastLimited: "Menos limitado primeiro",
        strategyExpiryFirst: "Primeiro a quota que expira antes",
        strategyManual: "Troca manual",
        priority: ({ priority }: { priority: string }) => `Prioridade ${priority}`,
        statusReady: "Pronto",
        statusExhausted: "Esgotado",
        statusNeedsMembers: "Precisa de membros habilitados",
        cooldown: ({ time }: { time: string }) => `Cooldown até ${time}`,
        memberActive: "Membro ativo",
        memberEnabled: "Habilitado",
        memberDisabled: "Desabilitado",
        memberPriority: ({ priority }: { priority: number }) => `Prioridade ${priority}`,
        memberExhaustedUntil: ({ time }: { time: string }) => `Esgotado até ${time}`,
        memberQuotaExhaustedUntil: ({ time }: { time: string }) => `Uso limitado até ${time}`,
        memberRateLimitedUntil: ({ time }: { time: string }) => `Taxa limitada até ${time}`,
        memberCapacityLimitedUntil: ({ time }: { time: string }) => `Capacidade limitada até ${time}`,
        memberAuthInvalidUntil: ({ time }: { time: string }) => `Autenticação inválida até ${time}`,
        memberPlanUnavailableUntil: ({ time }: { time: string }) => `Plano indisponível até ${time}`,
        memberValidationBlockedUntil: ({ time }: { time: string }) => `Validação bloqueada até ${time}`,
        memberLastFailure: ({ reason }: { reason: string }) => `Último problema: ${reason}`,
        memberAutoDisabledModelNotEntitled: "Desativada automaticamente: modelo selecionado indisponível",
        warningNoEnabledMembers: "Nenhum membro habilitado está disponível para fallback.",
        warningNoFallbackMember: "Adicione ou habilite outro membro antes que o fallback automático possa trocar contas.",
      },
      groupActions: {
        title: "Ações do Pool",
        createTitle: "Criar Pool",
        createSubtitle: "Adicione um Pool de fallback para este serviço conectado.",
        groupIdTitle: "ID do Pool",
        groupIdBody: "Escolha um ID curto para este Pool de serviço conectado.",
        groupIdPlaceholder: "pool-equipe",
        invalidGroupIdTitle: "ID de Pool inválido",
        invalidGroupIdBody: "Use letras, números, ponto, hífen ou sublinhado (máx. 64).",
        displayNameTitle: "Nome exibido do Pool",
        displayNameBody: "Opcional. Mostrado em seletores de autenticação e configurações.",
        displayNamePlaceholder: "Pool da equipe",
        editTitle: "Editar nome exibido",
        deleteTitle: "Excluir Pool",
        deleteConfirmTitle: "Excluir Pool",
        deleteConfirmBody: ({ group }: { group: string }) => `Excluir "${group}"? Sessões que usam este Pool precisarão de outra seleção de conta.`,
        enableFallback: "Habilitar fallback automático",
        disableFallback: "Desabilitar fallback automático",
        accountFallbackDisabled: "O fallback automático está desabilitado por este servidor.",
        runtimeFallbackUnsupported: "Este serviço não pode ser usado como conta de fallback em tempo de execução.",
        useManualStrategy: "Usar troca manual",
        usePriorityStrategy: "Usar ordem de prioridade",
        addMember: "Adicionar membro",
        addMemberSubtitle: "Adicione um perfil conectado existente a este Pool.",
        noProfilesAvailable: "Todos os perfis conectados já são membros.",
        memberProfileTitle: "Perfil do membro",
        memberProfileBody: "Insira o ID do perfil para adicionar a este Pool.",
        makeActive: "Tornar ativo",
        activeMember: "Membro ativo",
        enableMember: "Habilitar membro",
        disableMember: "Desabilitar membro",
        editPriority: "Editar prioridade",
        priorityTitle: "Prioridade do membro",
        priorityBody: "Números menores são tentados primeiro.",
        invalidPriorityTitle: "Prioridade inválida",
        invalidPriorityBody: "Insira um número inteiro.",
        removeMember: "Remover membro",
        removeMemberConfirmTitle: "Remover membro",
        removeMemberConfirmBody: ({ profileId }: { profileId: string }) => `Remover "${profileId}" deste Pool?`,
        removeMembersConfirmBody: ({ count, members }: { count: number; members: string }) => `Remover ${count === 1 ? "este membro" : `estes ${count} membros`} deste Pool?\n\n${members}`,
        manageMembersTitle: 'Gerir membros',
        manageMembersSubtitle: ({ count, total }: { count: number; total: number }) => `${count} de ${total} contas`,
        searchMembersPlaceholder: "Buscar perfis",
        membersTitle: "Membros",
        membersSubtitle: "Marque os perfis que você quer incluir neste Pool.",
      },
      groupDetail: {
        routeTitle: "Pool",
        nameTitle: "Nome do Pool",
        namePromptBody: "Escolha o nome exibido nas configurações e seletores de autenticação.",
        groupIdTitle: "ID do Pool",
        membersTitle: "Membros",
        membersSubtitle: ({ enabled, total }: { enabled: number; total: number }) => `${enabled}/${total} habilitados`,
        optionsTitle: "Opções",
        autoSwitchTitle: "Fallback automático",
        claudeCodeAutoContinueAtUsageLimitTitle: "Permitir que Claude aguarde nos limites de uso",
        claudeCodeAutoContinueAtUsageLimitSubtitle: "Nas novas sessões, Claude aguarda e continua automaticamente quando o limite é reposto. Desative para que o Happier gerencie a recuperação.",
        autoQuotaResetTitle: "Usar redefinições de quota automaticamente",
        autoQuotaResetSubtitle: "Consome uma redefinição disponível apenas quando nenhuma conta do grupo está pronta e a quota esgotada pode ser redefinida. Desativado por padrão.",
        autoDisablePlanInvalidTitle: "Desativar contas que não podem usar o modelo selecionado",
        autoDisablePlanInvalidSubtitle: "Desativa automaticamente uma conta do grupo quando o seu plano não pode usar o modelo selecionado. Pode reativá-la manualmente. Desativado por padrão.",
        autoSwitchEnabledSubtitle: "Troque para outro membro quando a conta ativa precisar de recuperação.",
        autoSwitchDisabledSubtitle: "Continue usando o membro ativo até trocar manualmente.",
        strategyTitle: "Estratégia de seleção",
        strategyPriorityTitle: "Ordem de prioridade",
        strategyPrioritySubtitle: "Tente primeiro os números de prioridade mais baixos.",
        strategyLeastLimitedTitle: "Menos limitado primeiro",
        strategyLeastLimitedSubtitle: "Prefira o membro com mais cota utilizável.",
        strategyExpiryFirstSubtitle: "Priorize a quota utilizável que reinicia ou expira mais cedo, mantendo margem suficiente.",
        strategyManualTitle: "Troca manual",
        strategyManualSubtitle: "Use apenas o membro ativo até que ele seja alterado manualmente.",
        softSwitchThresholdTitle: "Limite de troca suave",
        softSwitchThresholdSubtitle: ({ percent }: { percent: string }) => `Trocar abaixo de ${percent}% restante quando este Pool tiver outro membro com cota utilizável mais recente.`,
        softSwitchThresholdTurnEndNote: ({ agents }: { agents: string }) => `${agents}: não consegue trocar de conta no meio de um turno, então a troca espera o turno atual terminar.`,
        softSwitchThresholdPromptTitle: "Limite de troca suave",
        softSwitchThresholdPromptBody: "Insira a porcentagem restante em que o Happier deve preferir um membro mais seguro neste Pool de várias contas. Use 0 para desativar a troca preventiva.",
        invalidSoftSwitchThresholdTitle: "Limite inválido",
        invalidSoftSwitchThresholdBody: "Insira um número de 0 a 100.",
        staleProbeTitle: "Verificar cota antiga após",
        staleProbeSubtitle: ({ minutes }: { minutes: string }) => `Verificar novamente quando os dados de cota tiverem mais de ${minutes} min.`,
        staleProbePromptTitle: "Verificar cota antiga após",
        staleProbePromptBody: "Insira por quantos minutos os dados de cota podem ser reutilizados antes que o Happier verifique novamente.",
        invalidStaleProbeTitle: "Intervalo de verificação inválido",
        invalidStaleProbeBody: "Insira pelo menos 1 minuto.",
        switchBudgetTitle: "Limites de troca automática",
        switchBudgetSubtitle: ({ perTurn, perHour }: { perTurn: string; perHour: string }) => `Até ${perTurn} trocas automáticas por turno e ${perHour} por hora de sessão.`,
        recoveryModeTitle: "Modo de recuperação",
        recoveryModeOffSubtitle: "Não recuperar este Pool automaticamente.",
        recoveryModeWaitUntilResetSubtitle: "Aguarde o limite ser redefinido e depois retome.",
        recoveryModeSwitchThenResumeSubtitle: "Troque para outro membro e depois retome.",
        recoveryModeSwitchOrWaitSubtitle: "Troque para outro membro quando possível; caso contrário, aguarde a redefinição.",
        recoveryPromptTitle: "Prompts de recuperação",
        recoveryPromptSubtitle: "Use os prompts padrão de recuperação e retomada para este Pool.",
        missingTitle: "Pool não encontrado",
        missingBody: ({ service, groupId }: { service: string; groupId: string }) =>
          `Nenhum Pool chamado "${groupId}" existe para ${service}.`,
      },
    },
    pools: {
      title: "Pools",
      autoBadge: "Automático",
      manualBadge: "À mão",
      capacity: ({ percent }: { percent: number }) => `${percent}% de capacidade`,
      avatarOverflowA11y: ({ count }: { count: number }) => `mais ${count} membros`,
      memberWarningsA11y: ({ count }: { count: number }) => `${count} membros precisam de atenção`,
      create: {
        title: "Criar Pool",
        subtitle: "Adicione um Pool de fallback para este serviço conectado.",
      },
      empty: {
        title: "Ainda não há pools",
        subtitle: "Crie um Pool para alternar entre contas automaticamente.",
      },
      loadError: {
        title: "Não foi possível carregar os pools",
        subtitle: "Não foi possível carregar os pools de contas. Verifique sua conexão e tente novamente.",
        staleTitle: "Mostrando os últimos pools conhecidos",
        staleSubtitle: "Não foi possível atualizar a lista de pools mais recente. Tente novamente para atualizá-la.",
        retry: "Tentar novamente",
      },
      detail: {
        summaryTitle: "Visão geral",
        serverActiveStatusTitle: "Salvo no servidor",
        serverActiveStatusSubtitle: "Esta é a conta ativa persistente. As máquinas offline a aplicarão quando se reconectarem; esta tela não afirma que todas as máquinas concluíram a convergência.",
        summary: ({ count, strategy }: { count: number; strategy: string }) => `${count} contas · ${strategy}`,
        membersTitle: "Membros",
        moveUp: "Mover para cima",
        moveDown: "Mover para baixo",
        activeBadge: "Ativo",
        noMembersTitle: "Ainda não há membros",
        noMembersSubtitle: "Adicione uma conta conectada a este Pool.",
        behaviorTitle: "Comportamento",
        quotaLimitsTitle: "Limites de uso",
        quotaLimitsAll: "Todos os limites informados",
        quotaLimitsAllDescription: "Usa todos os limites informados pelas contas ativadas do grupo; novos limites são incluídos automaticamente.",
        quotaLimitsRefreshing: ({ count }: { count: number }) => `Atualizando ${count} ${count === 1 ? 'conta ativada' : 'contas ativadas'}; a lista pode estar incompleta.`,
        quotaLimitsSelected: ({ count }: { count: number }) => `${count} ${count === 1 ? 'limite selecionado' : 'limites selecionados'}`,
        quotaLimitsUnavailable: "Os limites aparecem após atualizar as contas.",
        quotaLimitsSearch: "Buscar limites de uso",
        quotaLimitNotReportedWithId: ({ id }: { id: string }) => `Não informado atualmente por uma conta ativada · ID do provedor: ${id}`,
        quotaLimitProviderTitle: "Limite do provedor",
        quotaLimitDetails: ({ windowCount, windowSummary, accountCount, totalAccountCount }: { windowCount: number; windowSummary: string | null; accountCount: number; totalAccountCount: number }) => `${windowSummary ? `${windowSummary} · ` : windowCount > 1 ? `${windowCount} janelas · ` : ''}${accountCount} de ${totalAccountCount} contas ativadas`,
        quotaLimitModelDetails: ({ model, windowCount, windowSummary, accountCount, totalAccountCount }: { model: string; windowCount: number; windowSummary: string | null; accountCount: number; totalAccountCount: number }) => `${model} · ${windowSummary ? `${windowSummary} · ` : windowCount > 1 ? `${windowCount} janelas · ` : ''}${accountCount} de ${totalAccountCount} contas ativadas`,
        quotaLimitProviderDetails: ({ id, windowCount, windowSummary, accountCount, totalAccountCount }: { id: string; windowCount: number; windowSummary: string | null; accountCount: number; totalAccountCount: number }) => `${windowSummary ? `${windowSummary} · ` : windowCount > 1 ? `${windowCount} janelas · ` : ''}${accountCount} de ${totalAccountCount} contas ativadas · ID: ${id}`,
        advancedTitle: "Avançado",
        advancedSubtitle: "Ajuste quando e como este Pool troca de conta.",
                manualApplyDivergenceTitle: "Alterado no servidor, mas não nas sessões ativas",
                manualApplyDivergenceSubtitle: ({ detail }: { detail: string }) => `A conta ativa foi alterada no servidor, mas não foi possível aplicá-la às sessões ativas (${detail}). Tente novamente ou reverta para manter tudo na conta anterior.`,
                manualApplyRetry: "Tentar aplicar novamente às sessões ativas",
                manualApplyRevert: "Reverter para a conta anterior",
                machineTarget: {
                  title: "Não é possível aplicar a uma sessão em execução",
                  noBoundSession: "Nenhuma sessão em execução está usando este pool no momento, então a troca não pode ser aplicada ao vivo. Inicie uma sessão neste pool e tente novamente.",
                  offline: "A máquina que executa a sessão deste pool está offline, então a troca não pode alcançá-la. Coloque a máquina online novamente e tente de novo.",
                },
      },
      behavior: {
        autoRestorePrimaryTitle: "Restaurar a principal ao redefinir",
        autoRestorePrimarySubtitle: "Volte para o membro principal quando a cota dele for redefinida.",
        switchOnGroupSubtitle: "Troque para outro membro quando isso acontecer.",
        switchOn: {
          usageLimit: "Limite de uso atingido",
          authExpired: "Autenticação expirada",
          accountChanged: "Conta alterada",
          refreshFailure: "Falha na atualização",
        },
      },
      delete: {
        title: "Excluir Pool",
        subtitle: "Remova este Pool. As contas membros permanecem conectadas.",
        confirmTitle: "Excluir Pool",
        confirmMessage: ({ name }: { name: string }) => `Excluir "${name}"? Sessões que usam este Pool precisarão de outra seleção de conta.`,
      },
    },
    profile: {
      profileId: "ID do perfil",
      status: "Estado",
      email: "E-mail",
      accountId: "ID da conta",
      quotaTitle: "Cotas",
      defaultSubtitle: "Este perfil está selecionado por padrão",
      setDefaultSubtitle: "Usar este perfil por padrão",
      disconnectSubtitle: "Remover credenciais deste perfil",
      reconnectSubtitle: "Reautenticar este perfil",
      replaceTokenSubtitle: "Substituir credenciais deste perfil",
      connectionGroupTitle: "Conexão",
      connectedVia: "Conectado via",
      connectedViaToken: "Token de acesso",
      connectedViaOauth: "OAuth",
      lastRefreshed: "Última atualização",
      refreshQuotaNow: "Atualizar cota agora",
      refreshQuotaNowSubtitle: "Obtenha o uso mais recente desta conta.",
      poolsGroupTitle: "Pools",
      pools: {
        emptyTitle: "Em nenhum Pool",
        emptySubtitle: "Adicione esta conta a um Pool para fallback automático.",
      },
      addToPool: "Adicionar a um Pool",
      addToPoolSubtitle: "Use esta conta como fallback em um Pool.",
      settingsGroupTitle: "Configurações",
      setDefaultRowTitle: "Definir como padrão",
      removeGroupTitle: "Remover",
    },
    authModal: {
      nativeAuthTitle: "Autenticação nativa do backend",
      nativeAuthSubtitle: "Use seu login local do CLI / chaves de API",
      groupReadySubtitle: "Use o membro ativo, com fallback disponível",
      groupExhaustedSubtitle: "Todos os membros habilitados estão aguardando cota",
      groupNeedsMembersSubtitle: "Adicione ou habilite um membro antes de usar este Pool",
      groupSwitchingSubtitle: "Trocando membro do Pool",
      groupErrorSubtitle: "Este Pool precisa de atenção",
      groupUnknownSubtitle: "A prontidão ainda está sincronizando",
      groupUnsupportedSubtitle: "Este runtime não pode trocar Pools de contas",
      connectedServicesTitle: "Usar serviços conectados",
      connectedServicesSubtitle: "Buscar e materializar da nuvem Happier",
      notConnectedTitle: "Nenhum serviço conectado",
      notConnectedSubtitle: "Toque para abrir configurações",
      profileLabel: "Perfil",
    },
  },

  attachments: {
    alerts: {
      fileTooLargeTitle: "Arquivo muito grande",
      fileTooLargeBody: ({ count }: { count: number }) =>
        `Ignorados ${count} ${plural({ count, singular: "arquivo", plural: "arquivos" })} que excedem o tamanho máximo de anexo.`,
      noClipboardImageTitle: "Nenhuma imagem na área de transferência",
      noClipboardImageBody: "Copie uma imagem e cole-a como anexo.",
      cameraPermissionDeniedTitle: "Acesso à câmera necessário",
      cameraPermissionDeniedBody: "Permita o acesso à câmera nas configurações do dispositivo para tirar uma foto.",
    },
  },

  settingsAttachments: {
    disabled: {
      title: "Anexos",
      footer:
        "Este recurso está desativado pelo seu servidor ou pela política de build.",
    },
    fileUploads: {
      title: "Uploads de arquivos",
    },
    uploadLocation: {
      title: "Local de upload",
      footer:
        "Os uploads no workspace são a opção mais compatível. Uploads para o diretório temporário do sistema podem ser úteis para evitar artefatos no repositório, mas podem não ser legíveis em sandboxes mais rígidos.",
      options: {
        workspace: {
          title: "Diretório do workspace (recomendado)",
          subtitle:
            "Os uploads são gravados em um diretório relativo ao workspace para que o sandbox do agente possa lê-los de forma confiável.",
        },
        osTemp: {
          title: "Diretório temporário do sistema",
          subtitle:
            "Os uploads são gravados no diretório temporário do sistema operacional. Isso pode falhar em sandboxes mais rígidos.",
        },
      },
    },
    workspaceDirectory: {
      title: "Diretório do workspace",
      footer:
        "Usado apenas quando o local de upload está definido como Diretório do workspace.",
      uploadsDirectory: {
        title: "Diretório de uploads",
        promptTitle: "Diretório de uploads",
        promptMessage:
          "Insira um diretório relativo ao workspace (sem caminhos absolutos, sem ..).",
        invalidDirectoryTitle: "Diretório inválido",
        invalidDirectoryMessage: "Use um caminho relativo como `.happier/uploads`.",
      },
    },
    sourceControlIgnore: {
      title: "Ignorar no controle de versão",
      footer:
        "Ignorados apenas locais evitam commits acidentais. Se você escolher .gitignore, isso pode modificar um arquivo rastreado.",
      options: {
        gitInfoExclude: {
          title: "Ignorar localmente (.git/info/exclude) (recomendado)",
          subtitle:
            "Evita commits acidentais sem modificar arquivos do repositório.",
        },
        gitignore: {
          title: "Ignorar via .gitignore",
          subtitle:
            "Escreve uma entrada no arquivo .gitignore do workspace (pode ser commitado).",
        },
        none: {
          title: "Não escrever regras de ignore",
          subtitle:
            "Uploads podem ser capturados pelo controle de versão dependendo da configuração do repositório.",
        },
      },
      writeIgnoreRules: {
        title: "Escrever regras de ignore",
      },
    },
    limits: {
      title: "Limites",
      footer:
        "Esses limites são aplicados pelo manipulador local de upload do CLI (melhor esforço).",
      invalidValueTitle: "Valor inválido",
      maxAttachmentSize: {
        title: "Tamanho máximo do anexo (bytes)",
        promptTitle: "Tamanho máximo do anexo (bytes)",
        promptMessage: "Exemplo: 26214400 para 25MB.",
        invalidValueMessage: "Insira um número entre 1024 e 1073741824.",
      },
    },
  },

  settingsSourceControl: {
    title: 'Arquivos e controle de código-fonte',
    editor: 'Editor de arquivos',
    editorFooter: 'Configure o comportamento do editor de arquivos.',
    editorAutoSave: 'Salvamento automático',
    editorAutoSaveDescription: 'Salva arquivos automaticamente após a edição.',
    markdownEditMode: {
      title: 'Modo de edição Markdown padrão',
      footer: 'Escolha como os arquivos Markdown abrem para edição. O modo rico oferece um editor WYSIWYG; o modo bruto edita o código-fonte Markdown diretamente. Arquivos que não podem ser convertidos com segurança nos dois sentidos sempre abrem como bruto.',
      options: {
        rich: {
          title: 'Rico (WYSIWYG)',
          subtitle: 'Edite Markdown visualmente com formatação ao vivo.',
        },
        raw: {
          title: 'Texto bruto',
          subtitle: 'Edite o código-fonte Markdown diretamente.',
        },
      },
      disabledReason: {
        mdx: 'Editando como texto bruto porque este e um arquivo MDX.',
        tooLarge: 'Editando como texto bruto porque este arquivo e grande demais para o editor rico.',
        referenceLinks: 'Editando como texto bruto porque este arquivo contem links de referencia.',
        footnotes: 'Editando como texto bruto porque este arquivo contem notas de rodape.',
        htmlOrJsx: 'Editando como texto bruto porque este arquivo contem HTML ou JSX.',
      },
    },
    commitStrategy: {
      title: "Estratégia de commit",
      footer:
        "O commit atômico evita interferência entre agentes no índice. O staging do Git habilita fluxos interativos de incluir/excluir.",
      options: {
        atomic: {
          title: "Commit atômico (recomendado)",
          subtitle:
            "Sem staging ao vivo no índice do repositório. Commite todas as mudanças pendentes em uma única operação RPC.",
        },
        gitStaging: {
          title: "Fluxo de staging do Git",
          subtitle:
            "Habilita incluir/excluir e staging parcial por linhas em repositórios Git.",
        },
      },
    },
    gitRoutingPreference: {
      title: "Preferência de roteamento para .git",
      footer:
        "Selecione qual backend preferir quando o modo do repositório é .git.",
      options: {
        git: {
          title: "Repositórios .git usam Git",
          subtitle: "Padrão e recomendado por compatibilidade.",
        },
        sapling: {
          title: "Repositórios .git preferem Sapling",
          subtitle:
            "Use o backend Sapling quando Git e Sapling estiverem disponíveis.",
        },
      },
    },
    remoteConfirmation: {
      title: "Confirmação remota",
      footer: "Controla se operações pull/push exigem confirmação.",
      pull: {
        title: "Perguntar antes de pull",
        subtitle: "Mostra uma confirmação antes de buscar alterações remotas.",
      },
      push: {
        title: "Perguntar antes de push",
        subtitle: "Mostra uma confirmação antes de enviar commits locais.",
      },
    },
    pushRejectionRecovery: {
      title: "Recuperação de rejeição de push",
      footer:
        "Comportamento quando o push é rejeitado porque o branch está atrás do upstream.",
      options: {
        promptFetch: {
          title: "Perguntar para fazer fetch",
          subtitle:
            "Pergunta antes de executar fetch quando o push é rejeitado por não fast-forward.",
        },
        autoFetch: {
          title: "Fetch automático",
          subtitle:
            "Executa fetch automaticamente após rejeição de push não fast-forward.",
        },
        manual: {
          title: "Recuperação manual",
          subtitle: "Não executa fetch automaticamente após rejeição do push.",
        },
      },
    },
    commitMessageGenerator: {
      title: "Gerador de mensagens de commit",
      footer:
        "Opcional: gera sugestões de mensagens de commit usando uma tarefa LLM de uma única execução. Requer suporte de execution runs no daemon.",
      backendItemTitle: ({ backendId }: { backendId: string }) =>
        `Backend do gerador: ${backendId}`,
      backendItemSubtitle:
        "ID do backend usado para geração pontual de mensagens de commit.",
      backendPromptTitle: "Backend de mensagem de commit",
      backendPromptMessage: "Digite o id do backend",
      instructionsPlaceholder: "Instruções de mensagem de commit",
    },
    commitAttribution: {
      title: "Atribuição do commit",
      footer:
        "Quando ativado, mensagens de commit geradas por IA incluirão créditos Co-Authored-By.",
      includeCoAuthoredBy: {
        title: "Incluir Co-Authored-By",
      },
    },
    filesDisplay: {
      title: "Exibição de arquivos",
      footer:
        "O destaque de sintaxe é experimental e pode ser desativado para diffs muito grandes.",
      diffRenderer: {
        options: {
          pierre: {
            title: "Renderizador de diff: Pierre",
            subtitle:
              "Melhor renderização de diff em web/desktop. Usa um pipeline com worker e faz fallback com segurança se indisponível.",
          },
          happier: {
            title: "Renderizador de diff: Happier",
            subtitle:
              "Renderizador de fallback para compatibilidade e depuração.",
          },
        },
      },
      diffPresentation: {
        options: {
          unified: {
            title: "Layout do diff: Unificado",
            subtitle:
              "Vista em linha (uma coluna). Melhor para telas estreitas e leitura rápida.",
          },
          split: {
            title: "Layout do diff: Lado a lado",
            subtitle:
              "Vista dividida (duas colunas). Melhor para telas grandes e comparações precisas.",
          },
        },
      },
      syntaxHighlighting: {
        options: {
          off: {
            title: "Destaque de sintaxe: Desativado",
            subtitle:
              "Renderiza diffs e arquivos como texto monoespaçado simples.",
          },
          simple: {
            title: "Destaque de sintaxe: Simples",
            subtitle:
              "Destaque rápido baseado em tokens para linguagens comuns.",
          },
          advanced: {
            title: "Destaque de sintaxe: Avançado",
            subtitle:
              "Destaque de maior fidelidade em web/desktop; volta para simples no nativo.",
          },
        },
      },
      changedFilesDensity: {
        options: {
          comfortable: {
            title: "Densidade de arquivos alterados: Confortável",
            subtitle:
              "Linhas maiores com subtítulos e status mais claros.",
          },
          compact: {
            title: "Densidade de arquivos alterados: Compacta",
            subtitle:
              "Linhas menores para facilitar a leitura quando muitos arquivos mudaram.",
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
      }) => `Diff padrão de ${backendTitle}: ${diffModeTitle}`,
      defaultDiffItemSubtitle:
        "Modo padrão ao visualizar arquivos com deltas incluídos e pendentes.",
    },
    diffMode: {
      pending: "Pendente",
      combined: "Combinado",
      included: "Incluído",
    },
  },

  settingsDesktop: {
    nativeTitleBarTitle: 'Usar a barra de título do Windows',
    windowControlsLoadFailed: 'Não foi possível carregar as configurações dos controles da janela.',
    nativeTitleBarSubtitle: 'Mostrar a moldura e os controles de janela padrão do Windows.',
    nativeTitleBarChangeFailed: 'Não foi possível alterar a barra de título. Tente novamente.',
    nativeTitleBarPersistenceFailed: 'Não foi possível carregar ou salvar a preferência da barra de título. Altere-a novamente para tentar outra vez.',
    title: 'Área de trabalho',
    footer: 'Controla como o Happier se comporta neste computador.',
    backgroundServiceTitle: 'Continuar acessível em segundo plano',
    backgroundServiceSubtitle: 'Este computador continua respondendo depois de você sair do Happier, em cada relay ao qual está conectado: o Happier inicia quando você entra e fica na barra de menus ou na bandeja do sistema. Com isto desligado, sair do Happier para o serviço em segundo plano, e seu telefone e seu navegador não alcançam este computador até você abrir o app de novo.',
    backgroundServiceUnknown: 'A linha de comando do Happier neste computador não informa se o serviço em segundo plano inicia ao entrar.',
    backgroundServiceNotSetUp: 'Disponível quando este computador estiver configurado.',
    backgroundServiceChangeFailed: 'A alteração não foi aplicada. Tente de novo.',
    trayOpen: 'Abrir o Happier',
    trayQuit: 'Sair do Happier',
    trayQuitKeepServices: 'Sair do Happier (os serviços em segundo plano continuam em execução)',
    trayQuitStopServices: 'Sair do Happier e parar os serviços em segundo plano',
    trayOpenInHappier: 'Abrir no Happier',
    traySettings: 'Ajustes…',
    trayStartAtLogin: 'Iniciar ao entrar',
    trayStopAndQuit: 'Sair do Happier (parar os serviços em segundo plano)',
    trayStart: 'Iniciar',
    trayRestart: 'Reiniciar',
    trayStop: 'Parar',
    trayUserOwned: 'Configurado fora do Happier',
    trayChecking: 'Verificando os serviços em segundo plano…',
    trayReadFailed: 'Não foi possível ler os serviços em segundo plano',
    trayIncomplete: 'Alguns serviços em segundo plano não puderam ser lidos',
    trayNoServices: 'Este computador ainda não está configurado',
    trayWorking: 'Trabalhando…',
    trayStopConfirmTitle: ({ relay }: { relay: string }) => `Parar o serviço em segundo plano do Happier para ${relay}?`,
    trayStopConfirmBody: ({ relay }: { relay: string }) => `As sessões de agentes em execução neste computador para ${relay} serão encerradas, e seu telefone e seu navegador não o alcançam lá até ele iniciar de novo.`,
    trayStopAllConfirmTitle: 'Parar os serviços em segundo plano do Happier e sair?',
    trayStopAllConfirmBody: 'As sessões de agentes em execução neste computador serão encerradas, e seu telefone e seu navegador não o alcançam até você abrir o Happier de novo.',
    trayStopConfirmAction: 'Parar',
    trayActionFailedTitle: 'Não deu certo',
    trayQuitWaitForSystemTasks: "O Happier ainda está configurando ou removendo componentes. Aguarde a conclusão e tente sair novamente.",
    trayLoginItemFailed: 'Não foi possível atualizar o item de início do Happier',
    traySessions: ({ count }: { count: string }) => `Sessões: ${count}`,
    closeStopTitle: 'Ainda há sessões de agente em execução',
    closeStopBody: 'Fechar o Happier para o serviço em segundo plano deste computador e encerra as sessões executadas aqui.',
    closeStopUnknownTitle: 'Parar o serviço em segundo plano?',
    closeStopUnknownBody: 'O Happier não consegue ver quais sessões estão rodando neste computador. Fechá-lo para o serviço em segundo plano e encerra as que estiverem ativas.',
    closeStopConfirm: 'Parar mesmo assim',
    closeStopKeep: 'Deixar em execução',
    closeStopFailedBody: 'O Happier não conseguiu parar os serviços em segundo plano, por isso continua na barra de menus ou na bandeja do sistema, onde pode tentar de novo.',
  },

  settingsPets: {
    title: 'Mascotes',
    previewTitle: 'Companheiro Blink',
    previewSubtitle: 'Um pequeno companheiro para status da sessão e atenção de revisão.',
    disabledTitle: 'Mascotes estão desativadas',
    disabledSubtitle: 'Ative Mascotes em Recursos para usar companheiros neste dispositivo.',
    disabledByServerTitle: 'Este servidor desativou mascotes',
    disabledByServerSubtitle: 'Seu administrador desativou companheiros mascotes para este servidor.',
    accountTitle: 'Padrão da conta',
    enabledTitle: 'Ativar mascotes',
    enabledSubtitle: 'Mostra superfícies de companheiro para esta conta.',
    companionSizeTitle: 'Tamanho da mascote',
    companionSizeSubtitle: 'Ajuste o tamanho do companheiro neste dispositivo.',
    companionSizeValue: ({ percent }: { percent: number }) => `${percent}%`,
    deviceOverrideTitle: 'Usar neste dispositivo',
    deviceOverrideSubtitle: 'Substitui localmente a configuração de mascote da conta.',
    sourceTitle: 'Origem da mascote',
    builtInSubtitle: 'Integrado ao Happier.',
    builtInBlinkSubtitle: 'Transforma sinais de sessão em luzes de status tranquilas.',
    builtInFurySubtitle: 'Testa fluxos difíceis antes que cheguem à produção.',
    builtInMiloSubtitle: 'Mantém a UI organizada e cochila sobre testes falhando.',
    builtInOliSubtitle: 'Envia correções discretas antes que o build perceba.',
    builtInTitiSubtitle: 'Organiza notas de release com foco de staff sênior.',
    localLibraryTitle: 'Este dispositivo',
    localLibraryFooter: 'Mascotes locais ficam neste dispositivo, a menos que você as importe para a conta.',
    helpDocsTitle: 'Ajuda de mascotes',
    helpDocsSubtitle: 'Abra a documentação do Happier para configuração e solução de problemas.',
    detectCodexPetsTitle: 'Detectar mascotes Codex',
    detectCodexPetsSubtitle: 'Procura mascotes compatíveis em Codex homes locais.',
    detectedCodexPetsTileSubtitle: 'Encontrada no Codex e pronta para entrar neste dispositivo.',
    detectedCodexPetsEmptyTitle: 'Nenhuma mascote Codex encontrada',
    detectedCodexPetsEmptySubtitle: 'Crie uma no Codex e execute a detecção novamente.',
    detectedCodexPetsErrorTitle: 'Não foi possível detectar mascotes Codex',
    detectedCodexPetsErrorSubtitle: 'Verifique se o daemon está conectado e tente novamente.',
    detectedCodexPetsNoTargetTitle: 'Nenhum daemon disponível',
    detectedCodexPetsNoTargetSubtitle: 'Inicie o Happier neste computador e detecte mascotes Codex novamente.',
    detectedCodexPetsDaemonMismatchTitle: 'Atualize o daemon para detectar mascotes',
    detectedCodexPetsDaemonMismatchSubtitle: 'Este daemon ainda não expõe a detecção de mascotes. Atualize a stack e tente novamente.',
    useOnThisDeviceTitle: 'Usar neste dispositivo',
    useOnThisDeviceSubtitle: 'Selecione uma mascote local sem alterar o padrão da conta.',
    importedLocalSubtitle: 'Importada a partir do Codex neste dispositivo.',
    removeFromDeviceTitle: 'Remover do dispositivo',
    removeFromDeviceSubtitle: 'Remove esta mascote local deste dispositivo.',
    accountLibraryTitle: 'Biblioteca da conta',
    accountLibraryFooter: 'Mascotes sincronizadas ficam disponíveis nos seus dispositivos conectados.',
    accountPetTileSubtitle: 'Sincronizada da sua conta.',
    removeFromDeviceDaemonErrorTitle: 'Removida localmente; falha na limpeza do daemon',
    removeFromDeviceDaemonErrorSubtitle: ({ code }: { code: string }) => `A mascote foi removida da lista deste dispositivo, mas a limpeza do daemon retornou ${code}.`,
    importToDeviceDaemonErrorTitle: 'Não foi possível importar a mascote',
    importToDeviceDaemonErrorSubtitle: ({ code }: { code: string }) => `O daemon não conseguiu importar esta mascote. Detecte as mascotes Codex novamente e tente outra vez. (${code})`,
    importToAccountTitle: 'Importar para a conta',
    importToAccountSubtitle: 'Envie uma mascote local compatível para uso entre dispositivos.',
    desktopOverlayTitle: 'Sobreposição de desktop',
    overlayTrayTitle: 'Atividade da mascote',
    overlayStatusWaiting: 'Aguardando',
    overlayStatusFailed: 'Falhou',
    overlayStatusReview: 'Revisão',
    overlayStatusRunning: 'Em execução',
    overlayQuickReplyPlaceholder: 'Resposta rápida',
    overlayReplyAction: 'Responder',
    overlayQuickReplyAction: 'Enviar resposta rápida',
    overlayDismissAction: 'Dispensar atividade',
    overlayTuckAction: 'Recolher',
    overlayClosePetAction: 'Fechar mascote',
    desktopOverlayEnabledTitle: 'Ativar sobreposição de desktop',
    desktopOverlayEnabledSubtitle: 'Mostra a mascote em uma janela transparente de companheiro no desktop.',
    desktopOverlayDeviceOverrideTitle: 'Sobreposição de desktop neste dispositivo',
    desktopOverlayVisibilityModeTitle: 'Visibilidade da sobreposição neste dispositivo',
    desktopOverlayVisibilityModeSubtitle: 'Escolha quando a mascote de desktop aparece localmente.',
    desktopOverlayResetPositionTitle: 'Redefinir posição',
    desktopOverlayResetPositionSubtitle: 'Move a sobreposição de volta para o canto inferior direito.',
    overrideInherit: 'Valor da conta',
    overrideEnabled: 'Ativado',
    overrideDisabled: 'Desativado',
    visibilityModeInherit: 'Valor da conta',
    visibilityModeAlwaysWhenEnabled: 'Sempre quando ativada',
    visibilityModeAttentionOrActive: 'Atenção ou ativo',
    visibilityModeAttentionOnly: 'Somente atenção',
  },

  settingsNotifications: {
        mutePhoneWhenComputerFocusedTitle: "Silenciar o telefone ao usar o computador",
        mutePhoneWhenComputerFocusedSubtitle: "Silencia as notificações de pronto e as solicitações enquanto alguma janela do Happier num computador estiver em foco. As notificações são retomadas quando nenhuma janela num computador estiver em foco.",
    badges: {
      title: 'Badges neste dispositivo',
      footer: 'Escolha quais atividades contribuem para o badge do ícone do app neste dispositivo.',
      enabledTitle: 'Ativar badges',
      enabledSubtitle: 'Mostrar um badge no ícone do app quando houver atividade que exija atenção',
      unreadTitle: 'Sessões não lidas',
      unreadSubtitle: 'Contar sessões que têm atividade de transcrição não lida',
      permissionRequestsTitle: 'Solicitações de permissão',
      permissionRequestsSubtitle: 'Contar sessões aguardando aprovação',
      userActionsTitle: 'Solicitações de ação',
      userActionsSubtitle: 'Contar sessões aguardando uma resposta ou confirmação',
      queuedTitle: 'Entrada de usuário em fila',
      queuedSubtitle: 'Contar sessões com trabalho em fila que você ainda precisa enviar',
      friendRequestsTitle: 'Solicitações de amizade',
      friendRequestsSubtitle: 'Adicionar solicitações de amizade recebidas ao badge numérico',
      desktopDotTitle: 'Ponto no dock do desktop',
      desktopDotSubtitle: 'No desktop, mostrar um ponto quando houver apenas atividade da caixa de entrada não numérica',
    },
    local: {
      title: 'Notificações locais neste dispositivo',
      footer: 'Esses controles afetam como as notificações aparecem neste dispositivo específico.',
      enabledSubtitle: 'Permitir que este dispositivo mostre notificações locais',
      readyTitle: 'Pronto',
      readySubtitle: 'Mostrar uma notificação local quando um turno terminar',
      readyPreviewTitle: 'Pré-visualizações de mensagens prontas',
      readyPreviewSubtitle: 'Incluir a mensagem mais recente do assistente nas notificações de pronto deste dispositivo',
      requestPreviewTitle: "Pré-visualizações de pedidos",
      requestPreviewSubtitle: "Incluir comandos que requerem permissão, perguntas e opções de resposta. Podem aparecer no ecrã de bloqueio.",
      permissionRequestsTitle: 'Solicitações de permissão',
      permissionRequestsSubtitle: 'Mostrar uma notificação local quando uma sessão precisar de aprovação',
      userActionsTitle: 'Solicitações de ação',
      userActionsSubtitle: 'Mostrar uma notificação local quando uma sessão precisar da sua resposta',
    },
    desktop: {
      title: 'Notificações de desktop',
      footer: 'Verifica a entrega de notificações locais para este app de desktop.',
      permission: {
        title: 'Permissão do sistema',
        checkingSubtitle: 'Verificando a permissão de notificações do macOS',
        grantedSubtitle: 'O macOS permite que este app envie notificações',
        notGrantedSubtitle: 'Toque para solicitar a permissão de notificações do macOS',
        errorSubtitle: 'Não foi possível ler a permissão de notificações do macOS',
      },
    },
    push: {
      title: "Notificações push",
      footer:
        "Essas notificações são enviadas do seu CLI via Expo quando sua sessão precisa de atenção.",
      enabledSubtitle: "Permitir notificações push nesta conta",
      troubleshootTitle: "Solucionar problemas",
      troubleshootSubtitle: "Ver permissões e dispositivos registrados",
    },
    connectedServices: {
      title: "Recuperação do provedor",
      footer: "Controla notificações de troca de conta e recuperação de quota.",
      accountSwitch: {
        title: "Trocas de conta",
        subtitle: "Notificar quando o Happier trocar automaticamente um provedor para outra conta conectada",
      },
      quotaBlocked: {
        title: "Quota bloqueada",
        subtitle: "Notificar quando um provedor não puder continuar porque a quota acabou",
      },
      quotaRecovered: {
        title: "Quota recuperada",
        subtitle: "Notificar quando um provedor bloqueado puder continuar novamente",
      },
    },
    pushPriming: {
        title: 'Ativar as notificações?',
        body: 'O Happier pode avisar quando um agente termina, precisa de uma decisão de permissão ou está à sua espera. Pode alterar isto a qualquer momento nas Definições.',
        accept: 'Ativar',
        decline: 'Agora não',
        blockedTitle: 'As notificações estão bloqueadas',
        blockedBody: 'As notificações estão desativadas para esta app nas definições do sistema. Abra as definições para as permitir.',
        openSettings: 'Abrir definições',
        openSettingsFailed: 'Não foi possível abrir as definições do sistema.',
    },
    pushTroubleshooting: {
            remoteTest: {
                title: "Enviar teste remoto",
                subtitle: "Envie uma notificação push real para este telefone através de uma máquina conectada a este Home.",
                notRegistered: "Registre o token deste telefone e tente novamente.",
                noMachine: "Conecte uma máquina a este Home para enviar um teste remoto.",
                accepted: "O serviço push aceitou o teste. Isso não confirma que o telefone o recebeu ou exibiu. Confira suas notificações.",
                rejected: "O serviço push não confirmou a aceitação. Confira suas notificações e o registro antes de tentar novamente.",
                invalidCredentials: "O provedor push rejeitou as credenciais deste app. Confira a configuração de APNs ou FCM.",
                unsupported: "Atualize a CLI do Happier da máquina conectada para enviar testes remotos.",
                unconfirmed: "Não foi possível confirmar o resultado. A solicitação ainda pode ser concluída; confira suas notificações antes de tentar novamente.",
            },
      status: {
        title: "Estado",
        footer: "Verifica a configuração da conta, a permissão do sistema e o estado de registro no servidor.",
        accountSettingTitle: "Configuração da conta",
        accountSettingEnabledSubtitle: "As notificações push estão ativadas nesta conta",
        accountSettingDisabledSubtitle: "As notificações push estão desativadas nesta conta",
      },
      permission: {
        title: "Permissão",
        loading: "Carregando…",
        loadingSubtitle: "Verificando permissões de notificações",
        runtimeUnavailable: 'Indisponível',
        runtimeUnavailableSubtitle: 'Não foi possível contactar o serviço de notificações neste dispositivo.',
        runtimeTimeoutSubtitle: 'O serviço de notificações não respondeu. Verifique a ligação ao servidor de desenvolvimento e tente novamente.',
        unsupported: "Não suportado",
        unsupportedSubtitle: "As permissões push não estão disponíveis na web.",
        allowed: "Permitido",
        allowedSubtitle: "As notificações estão permitidas para este app.",
        denied: "Negado",
        notRequested: "Não solicitado",
        canAskAgainSubtitle: "Toque para solicitar permissão.",
        openSettingsSubtitle: "Toque para abrir as configurações do sistema.",
      },
      token: {
        title: "Este dispositivo",
        subtitle: ({ fingerprint }: { fingerprint: string }) =>
          `Token atual: ${fingerprint}`,
        unavailableSubtitle: "Não foi possível obter um token push do Expo.",
        checkingSubtitle: 'A ler o token deste dispositivo…',
        runtimeUnavailableSubtitle: 'Não foi possível contactar o serviço de notificações neste dispositivo.',
        runtimeTimeoutSubtitle: 'O serviço de notificações não respondeu a tempo.',
        deviceUnavailableSubtitle: 'Esta compilação não consegue fornecer um token push. Verifique se as notificações push estão ativadas para esta compilação.',
        registered: "Registrado",
      },
      actions: {
        title: "Ações",
        footer: "Use estas etapas se as notificações push não estiverem chegando.",
        requestPermissionTitle: "Solicitar permissão",
        requestPermissionSubtitle: "Peça ao sistema a permissão de notificações.",
        reregisterTitle: "Registrar o token novamente",
        reregisterSubtitle: "Enviar novamente o token deste dispositivo para o servidor.",
        refreshTitle: "Atualizar",
        refreshSubtitle: "Recarregar permissão, token e dispositivos do servidor.",
      },
      devices: {
        title: "Dispositivos registrados",
        footer: ({ count, serverUrl }: { count: string; serverUrl: string }) =>
          `${count} token${Number(count) === 1 ? "" : "s"} em ${serverUrl}`,
        emptyTitle: "Nenhum dispositivo",
        emptySubtitle: "Nenhum token push está registrado no servidor para esta conta.",
        clientServerUrl: ({ url }: { url: string }) => `Servidor: ${url}`,
        registeredAt: ({ at }: { at: string }) => `Registrado: ${at}`,
        lastSeenAt: ({ at }: { at: string }) => `Visto por último: ${at}`,
        thisDevice: "Este dispositivo",
      },
      loadError: "Falha ao carregar o status das notificações push.",
      authRequired: "Faça login para gerenciar notificações push.",
      remove: {
        confirmTitle: "Remover dispositivo",
        confirmBody: ({ fingerprint }: { fingerprint: string }) =>
          `Remover o token push ${fingerprint}?`,
        error: "Falha ao remover o token push.",
      },
    },
    webhooks: {
      title: 'Notificações por webhook',
      footer: 'Envie notificações de atividade remota para endpoints de webhook adicionais nesta conta.',
      addTitle: 'Adicionar webhook',
      addSubtitle: 'Entregar notificações para outro endpoint',
      emptyTitle: 'Nenhum canal de webhook',
      emptySubtitle: 'Adicione um webhook para entregar eventos de atividade remota fora do Expo push.',
      enabledTitle: 'Ativar webhook',
      enabledSubtitle: 'As notificações por webhook estão ativadas',
      disabledSubtitle: 'As notificações por webhook estão desativadas',
      channelEnabledSubtitle: 'Permitir que este endpoint receba notificações de atividade',
      urlPromptTitle: 'URL do webhook',
      urlPromptSubtitle: 'Insira a URL de destino para este webhook de notificação.',
      urlPromptPlaceholder: 'https://hooks.example.test/notify',
      invalidUrlTitle: 'URL de webhook inválida',
      invalidUrlSubtitle: 'Insira uma URL HTTP ou HTTPS válida.',
      deleteTitle: 'Remover webhook',
      deleteConfirm: ({ url }: { url: string }) => `Parar de enviar notificações para ${url}?`,
      signingSecretTitle: 'Segredo de assinatura',
      signingSecretEmptySubtitle: 'Adicione um segredo compartilhado para assinar as cargas úteis do webhook',
      signingSecretConfiguredSubtitle: 'As cargas úteis do webhook são assinadas com um segredo compartilhado',
      signingSecretPromptTitle: 'Segredo de assinatura do webhook',
      signingSecretPromptSubtitleAdd: 'Insira um segredo compartilhado para assinar a carga útil deste webhook.',
      signingSecretPromptSubtitleReplace: 'Insira um novo segredo compartilhado para substituir o segredo de assinatura existente.',
      signingSecretPromptPlaceholder: 'shared-secret',
      signingSecretClearAction: 'Limpar segredo',
      readyTitle: 'Pronto',
      readySubtitle: 'Enviar quando um turno terminar e o agente estiver aguardando seu comando',
      readyPreviewTitle: 'Pré-visualizações de mensagens prontas',
      readyPreviewSubtitle: 'Incluir o texto da mensagem mais recente do assistente nas notificações de pronto deste webhook',
      requestPreviewTitle: "Pré-visualizações de pedidos",
      requestPreviewSubtitle: "Incluir comandos que requerem permissão, perguntas e opções de resposta nos dados deste webhook.",
      permissionRequestsTitle: 'Solicitações de permissão',
      permissionRequestsSubtitle: 'Enviar quando uma sessão estiver bloqueada aguardando aprovação',
      userActionsTitle: 'Solicitações de ação',
      userActionsSubtitle: 'Enviar quando uma sessão precisar de uma resposta ou confirmação',
    },
    foregroundBehavior: {
      title: "Notificações no app",
      footer:
        "Controla as notificações enquanto você usa o app. Notificações da sessão que você está visualizando são sempre silenciadas.",
      full: "Completas",
      fullDescription: "Mostrar banner e reproduzir som",
      silent: "Silenciosas",
      silentDescription: "Mostrar banner sem som",
      off: "Desativadas",
      offDescription: "Apenas badge, sem banner",
    },
    types: {
      title: "Tipos",
      footer: "Desative tipos individuais se quiser apenas certos alertas.",
      ready: {
        title: "Pronto",
        subtitle:
          "Notificar quando um turno termina e o agente está aguardando seu comando",
      },
      readyPreview: {
        title: 'Pré-visualizações de mensagens prontas',
        subtitle: 'Incluir o texto da mensagem mais recente do assistente nas notificações push de turnos prontos',
      },
      requestPreview: {
          title: "Pré-visualizações de pedidos",
          subtitle: "Incluir comandos que requerem permissão, perguntas e opções de resposta. Podem aparecer no ecrã de bloqueio.",
      },
      permissionRequests: {
        title: "Solicitações de permissão",
        subtitle:
          "Notificar quando uma sessão está bloqueada aguardando uma aprovação",
      },
      userActions: {
        title: "Solicitações de ação",
        subtitle:
          "Notificar quando uma sessão precisa de uma resposta ou confirmação",
      },
    },
  },

    notifications: {
        permissionActionNeedsReview: "Não foi possível confirmar a resposta enviada pela notificação. Revise as solicitações pendentes antes de responder novamente.",
        permissionActionReviewUnavailable: "Não foi possível abrir o Home e a conta desta resposta. Verifique a conexão e o login nas Configurações e, depois, as solicitações pendentes.",
      actions: {
            reviewPendingRequests: "Revisar solicitações pendentes",
            questionReply: "Responder",
            questionPlaceholder: "Sua resposta",
        allow: 'Permitir',
        deny: 'Negar',
        answer: 'Responder',
      },
      activity: {
        defaultSessionTitle: 'Sessão',
        readyFallbackBody: 'O turno terminou. Abra a sessão para continuar.',
        permissionFallbackBody: 'Aprovação necessária.',
        userActionFallbackBody: 'Esta sessão precisa da sua resposta.',
        requestLabels: {
            command: "Comando",
            file: "Ficheiro",
            selectOne: "Selecione uma opção",
            selectMultiple: "Selecione várias opções",
            customAnswer: "Resposta personalizada permitida",
            localMessages: "Mensagens locais",
            remoteMessages: "Mensagens remotas",
        },
      },
      channels: {
        default: 'Padrão',
        permissionRequests: 'Solicitações de permissão',
        userActionRequests: 'Solicitações de ação',
      },
    },

  settingsProviders: {
        sessionRetention: {
            invalidSettings: "Repare o JSON das definições do Claude e volte a ligar esta máquina para tentar novamente.",
            permissionDenied: "Permita o acesso ao ficheiro de definições do Claude e volte a ligar esta máquina.",
            writeFailed: "Não foi possível guardar as definições do Claude. Verifique o acesso ao ficheiro e volte a ligar a máquina.",
            managedUnreadable: "Não foi possível ler as definições da organização. Verifique as permissões no Claude antes de alterar a retenção.",
            group: "Grupo",
            title: "Retenção de sessões",
            footer: "Configure a retenção do Claude ao nível do utilizador nas suas máquinas. As definições do projeto, da organização ou de início explícito podem substituí-la.",
            policy: "Manter histórico local",
            unmanaged: "Manter definições existentes",
            unmanagedHint: "Parar de gerir a retenção; as alterações anteriores permanecem.",
            providerDefault: "Padrão do Claude",
            providerDefaultHint: "Remover o prazo do utilizador e usar o padrão do Claude.",
            year: "1 ano (365 dias)",
            century: "100 anos (36.500 dias)",
            custom: "Dias personalizados",
            customDays: "Número de dias",
            invalidDays: "Introduza um número inteiro positivo de dias.",
            machines: "Estado das máquinas",
            noMachines: "As máquinas emparelhadas aparecem aqui.",
            native: "Claude nativo",
            profile: "Perfil",
            applied: "Configurado",
            unmanagedStatus: "Não gerido",
            pending: "À espera da máquina",
            unknown: "Atualize o daemon para ver o estado",
            error: "Não foi possível aplicar a retenção",
            managed: "A política da organização pode substituir a retenção",
            offline: "Offline · último estado confirmado",
            confirmTitle: "Reduzir a retenção do Claude?",
            confirmBody: "Um prazo mais curto pode permitir ao Claude eliminar o histórico local antigo. O histórico eliminado não pode ser recuperado. As definições do projeto ou da organização podem prevalecer.",
            confirmAction: "Aplicar retenção",
        },
        title: "Configurações do provedor de IA",
        entrySubtitle: "Configure opções específicas do provedor",
        footer:
        "Configure opções específicas do provedor. Essas configurações podem afetar o comportamento da sessão.",
      configuration: 'Configuração',
      cliConnection: 'Conexão CLI',
      capabilities: 'Capacidades',
      models: 'Modelos',
      providerSubtitle: "Configurações específicas do provedor",
      stateEnabled: "Ativado",
      stateDisabled: "Desativado",
      channelStable: "Estável",
      channelExperimental: "Em testes",
      supported: "Suportado",
      notSupported: "Não suportado",
      allowed: "Permitido",
      notAllowed: "Não permitido",
      notAvailable: "Não disponível",
      enabledTitle: "Ativado",
      enabledSubtitle: "Use este backend em seletores, perfis e sessões",
      releaseChannelTitle: "Canal de lançamento",
      capabilitiesTitle: "Capacidades",
      resumeSupportTitle: "Suporte a retomada",
      sessionModeSupportTitle: "Suporte a modo de sessão",
      runtimeModeSwitchingTitle: "Troca de modo em tempo de execução",
      localControlTitle: "Controle local",
      resumeSupportSupported: "Suportado",
      resumeSupportSupportedExperimental: "Suportado (em testes)",
      resumeSupportNotSupported: "Não suportado",
      sessionModeNone: "Sem modos ACP",
      sessionModeAcpPolicyPresets: "Predefinições de políticas ACP",
      sessionModeAcpAgentModes: "Modos de agente ACP",
      sessionModeDynamicPolicyModes: "Modos dinâmicos de política",
      sessionModeDynamicAgentModes: "Modos dinâmicos de agente",
      sessionModeStaticAgentModes: "Modos de agente estáticos",
      runtimeSwitchNone: "Sem troca em tempo de execução",
      runtimeSwitchMetadataGating: "Limitado por metadados",
      runtimeSwitchAcpSetSessionMode: "ACP: setSessionMode",
      runtimeSwitchSessionModeApi: "API de modo de sessão",
      runtimeSwitchProviderNative: "Nativo do provedor",
      modelsTitle: "Modelos",
      modelSelectionTitle: "Seleção de modelo",
      freeformModelIdsTitle: "IDs de modelo livres",
      defaultModelTitle: "Modelo padrão",
      catalogModelListTitle: "Lista de modelos do catálogo",
      catalogModelListEmpty: "Nenhum modelo de catálogo disponível",
      dynamicModelProbeTitle: "Sondagem dinâmica de modelos",
      dynamicModelProbeAuto: "Automático",
      dynamicModelProbeStaticOnly: "Somente estático",
      nonAcpApplyScopeTitle: "Escopo de aplicação do modelo (sem ACP)",
      nonAcpApplyScopeSpawnOnly: "Aplicar ao iniciar a sessão",
      nonAcpApplyScopeNextPrompt: "Aplicar na próxima mensagem",
      acpApplyBehaviorTitle: "Comportamento de aplicação do modelo (ACP)",
      acpApplyBehaviorSetModel: "Definir modelo ao vivo",
      acpApplyBehaviorRestartSession: "Reiniciar sessão",
      acpConfigOptionTitle: "ID de opção de config do modelo ACP",
      cliConnectionTitle: "CLI e conexão",
      targetMachineTitle: "Máquina de destino",
      detectedCliTitle: "CLI detectado",
      installSetupTitle: "Instalação / configuração",
      installInfoSeeSetupGuide: "Ver guia de configuração",
      installInfoUseProviderCliInstaller: "Use o instalador CLI do provedor",
      setup: {
          selectionFooter: "Escolha um ou mais provedores e conclua um de cada vez na máquina selecionada.",
          startTitle: "Configurar provedores",
          startDescription: "Coloque os provedores selecionados na fila e siga a instalação e o login em um único fluxo canônico.",
          queueTitle: "Fila de configuração de provedores",
          queueDescription: ({ provider }: { provider: string }) => `Conclua ${provider} e continue para o próximo provedor na fila.`,
          activeDescription: "Provedor atual na fila",
          activeStatus: "Em andamento",
          completedStatus: "Concluído",
          skippedStatus: "Ignorado",
          skipAction: "Ignorar este provedor",
          completedTitle: "Configuração de provedores concluída",
          completedDescription: "Você chegou ao fim da fila de provedores selecionada.",
      },
      cliSourcePreference: {
        title: "Preferência da origem da CLI",
        subtitle:
          "Escolha se o Happier deve preferir a CLI do sistema ou a instalação gerenciada quando ambas existirem.",
        options: {
          systemFirst: {
            title: "Preferir instalação do sistema",
            subtitle: "Preferir a CLI já instalada nesta máquina.",
          },
          managedFirst: {
            title: "Preferir instalação gerenciada",
            subtitle: "Preferir a CLI instalada pelo Happier para este provedor.",
          },
        },
      },
      cliInstaller: {
        installTitle: ({ provider }: { provider: string }) =>
          `Instalar ${provider} CLI`,
        reinstallTitle: ({ provider }: { provider: string }) =>
          `Reinstalar ${provider} CLI`,
        autoInstallUnavailable:
          "A instalação automática não está disponível para esta máquina.",
        installSubtitle:
          "Instala o CLI do provedor na máquina selecionada (best-effort).",
        reinstallSubtitle:
          "Executa novamente o instalador do provedor mesmo se o CLI já estiver presente.",
        confirmInstallTitle: ({ provider }: { provider: string }) => `Instalar ${provider} CLI?`,
        confirmReinstallTitle: ({ provider }: { provider: string }) => `Reinstalar ${provider} CLI?`,
        confirmBody: ({ provider }: { provider: string }) =>
          `Isto executará os comandos do instalador de ${provider} na máquina selecionada. Continue apenas se confiar no provedor.`,
        confirmInstallConfirm: "Instalar",
        confirmReinstallConfirm: "Reinstalar",
        noMachineSelected: "Nenhuma máquina selecionada.",
        installNotSupported: "Instalação não suportada nesta máquina.",
        installFailed: "Falha na instalação.",
        installed: "Instalado.",
        logPath: ({ logPath }: { logPath: string }) => `Log: ${logPath}`,
      },
      setupGuideUrlTitle: "URL do guia de configuração",
      authentication: {
        title: "Autenticação",
        footer: "Revise o estado de autenticação local da CLI e inicie sessão quando houver suporte.",
        terminalTitle: "Terminal de login do provedor",
        logInTitle: "Iniciar sessão",
        logInSubtitle: "Abra um terminal e execute o fluxo de login do provedor nesta máquina.",
        reauthenticateTitle: "Reautenticar",
        reauthenticateSubtitle: "Abra um terminal e renove o login do provedor nesta máquina.",
        deviceCodeTitle: "Usar código do dispositivo",
        deviceCodeSubtitle: "Autentique-se numa máquina remota ou sem interface com um código do dispositivo.",
        checkNowTitle: "Verificar agora",
        checkNowSubtitle: "Atualize o estado de autenticação local detectado.",
        statusTitle: "Estado",
        loggedInAsTitle: "Sessão iniciada como",
        methodTitle: "Método de autenticação",
        sourceTitle: "Origem das credenciais",
        reasonTitle: "Problema",
        lastCheckedTitle: "Última verificação",
        stateUnknown: "Desconhecido",
        stateLoggedIn: "Sessão iniciada",
        stateLoggedOut: "Sessão encerrada",
        methods: {
          apiKeyEnv: "Variável de ambiente da chave de API",
          authTokenEnv: "Variável de ambiente do token de autenticação",
          credentialsFile: "Arquivo de credenciais",
          oauthCli: "Login OAuth da CLI",
          configFile: "Arquivo de configuração",
          gcloudAdc: "Credenciais padrão do aplicativo Google Cloud",
          unknown: "Desconhecido",
        },
        reasons: {
          missingCredentials: "Credenciais ausentes",
          expired: "Credenciais expiradas",
          cliMissing: "CLI não instalado",
          probeFailed: "Falha na verificação de estado",
          timeout: "A verificação de estado excedeu o tempo limite",
          unsupported: "A autenticação local não é suportada",
          interactiveBlocked: "O login interativo está bloqueado",
          notConfigured: "Não configurado",
        },
        sources: {
          environment: "Ambiente",
          file: "Arquivo",
          command: "Comando",
          mixed: "Misto",
        },
      },
      connectedServiceTitle: "Serviço conectado",
      notFoundTitle: "Provedor não encontrado",
      notFoundSubtitle: "Este provedor não tem tela de configurações.",
      noOptionsAvailable: "Sem opções disponíveis",
      invalidNumber: "Número inválido",
    invalidJson: "JSON inválido",
      plugins: {
            claude: {
                title: "Claude Code",
                responseLocationOptions: {
                    app_and_terminal: { title: "App e terminal", subtitle: "Responda na app Happier ou no terminal do Claude Code." },
                    app_only: { title: "Pedidos na app", subtitle: "Use o fluxo de pedidos existente na app. O Claude pode continuar a aceitar respostas no seu terminal." },
                    terminal_only: { title: "Apenas terminal", subtitle: "Responda no terminal do Claude Code." },
                },
                sections: {
                    claudeModelDiscovery: {
                        title: "Descoberta de modelos",
                        footer: "Controla se o Happier pergunta à Anthropic quais modelos estão disponíveis para a conta Claude selecionada."
                    },
                    claudeUnifiedTerminal: {
                        title: "Runtime de terminal unificado",
                        footer: "Quando ativado, o Happier envia prompts para a mesma sessao de terminal do Claude Code em vez de iniciar um runner Agent SDK separado."
                    },
                    claudeCodeExperiments: {
                        title: "Experimentos do Claude Code",
                        footer: "Estas configuracoes se aplicam tanto as sessoes locais do Claude (terminal) quanto as remotas (Agent SDK) iniciadas pelo Happier."
                    },
                    claudeIdleReclaim: {
                        title: "Sessões inativas",
                        footer: "O próximo prompt retoma a mesma sessão do Claude e pode demorar um pouco mais. O estado em memória é liberado. Tarefas em segundo plano, trabalho agendado e checkpoints de arquivos a mantêm ativa. As sessões de terminal unificado continuam ativas."
                    },
                    claudeRemoteSdk: {
                        title: "Runtime classico (fallback Agent SDK)",
                        footer: "Use o caminho Agent SDK quando o runtime de terminal unificado estiver desativado ou indisponivel."
                    }
                },
                fields: {
                    claudeDynamicModelProbeEnabled: {
                        title: "Descobrir modelos disponíveis",
                        subtitle: "Permite que o Happier consulte a Anthropic com a conta Claude selecionada. Desative para usar o catálogo integrado do Happier sem ler as credenciais nativas do Claude Code."
                    },
                    claudeUnifiedTerminalEnabled: {
                        title: "Usar runtime de terminal unificado",
                        subtitle: "Controle o Claude pela sessao de terminal para que a UI e o terminal compartilhem uma execucao do Claude Code."
                    },
                    claudeUnifiedTerminalHost: {
                        title: "Host do terminal",
                        subtitle: "Escolha como o Happier hospeda a sessao de terminal compartilhada do Claude.",
                        options: {
                            auto: {
                                title: "Automatico",
                                subtitle: "Usa tmux quando disponivel; caso contrario, usa o zellij incluido."
                            },
                            tmux: {
                                title: "tmux",
                                subtitle: "Usa a instalacao do tmux do sistema."
                            },
                            zellij: {
                                title: "zellij",
                                subtitle: "Usa o host zellij incluido no Happier."
                            }
                        }
                    },
                    claudeUnifiedTerminalQuestionResponseLocation: {
                        title: "Responder a perguntas",
                        subtitle: "Escolha onde responder a perguntas durante as sessões de terminal unificado."
                    },
                    claudeUnifiedTerminalPermissionResponseLocation: {
                        title: "Aprovar pedidos de permissão",
                        subtitle: "Escolha onde aprovar pedidos de permissão durante as sessões de terminal unificado."
                    },
                    claudeUnifiedTerminalResumeChoice: {
                        title: "Retomada de sessoes grandes",
                        subtitle: "Escolha como o Happier responde quando o Claude pergunta como retomar uma sessao grande.",
                        options: {
                            ask_every_time: {
                                title: "Perguntar sempre",
                                subtitle: "Mostra uma acao do usuario na sessao sempre que o Claude perguntar."
                            },
                            resume_from_summary: {
                                title: "Retomar do resumo",
                                subtitle: "Usa o resumo do Claude para retomar sessoes grandes mais rapidamente."
                            },
                            resume_full_session: {
                                title: "Retomar sessao completa",
                                subtitle: "Carrega todo o contexto da sessao quando o Claude oferecer essa opcao."
                            }
                        }
                    },
                    claudeUnifiedTerminalWorkspaceTrust: {
                        title: "Confiança no workspace",
                        subtitle: "Escolha como o Happier responde quando o Claude pergunta se deve confiar num workspace.",
                        options: {
                            ask_every_time: {
                                title: "Perguntar sempre",
                                subtitle: "Mostrar na sessão a pergunta exata sobre a confiança no workspace."
                            },
                            always_trust_happier_workspaces: {
                                title: "Confiar sempre nos workspaces do Happier",
                                subtitle: "Confiar no prompt atual do Claude recapturado para workspaces abertos pelo Happier."
                            },
                            always_reject_happier_workspaces: {
                                title: "Rejeitar sempre os workspaces do Happier",
                                subtitle: "Rejeitar o prompt atual do Claude recapturado para workspaces abertos pelo Happier."
                            }
                        }
                    },
                    claudeCodeIncludeInNativeHistory: {
                        title: "Mostrar sessões no Claude Code",
                        subtitle: "Usar a atribuição de Happier para novas sessões Claude, incluindo as do Agent SDK. Desativado mantém os padrões de execução."
                    },
                    claudeCodeExperimentalAgentTeamsEnabled: {
                        title: "Forcar ativacao do Agent Teams",
                        subtitle: "Ativa o Agent Teams experimental do Claude Code (enxame de agentes) em todas as sessoes do Claude iniciadas pelo Happier."
                    },
                    claudeRemoteIdleReclaimEnabled: {
                        title: "Liberar processos inativos do Claude",
                        subtitle: "Libera memória após um período sem atividade. Desativado por padrão."
                    },
                    claudeRemoteIdleReclaimTimeoutMinutes: {
                        title: "Tempo de inatividade (minutos)",
                        subtitle: "Escolha por quanto tempo uma sessão remota do Claude com esta opção ativada permanece pronta."
                    },
                    claudeRemoteAgentSdkEnabled: {
                        title: "Usar fallback Agent SDK",
                        subtitle: "Quando o runtime de terminal unificado esta desativado, encaminha as sessoes Claude controladas pelo Happier pelo Agent SDK."
                    },
                    claudeRemoteDebugEnabled: {
                        title: "Modo debug",
                        subtitle: "Ativa logs de debug do Claude Code (equivalente a --debug)."
                    },
                    claudeRemoteVerboseEnabled: {
                        title: "Detalhado",
                        subtitle: "Ativa logging verboso (equivalente a --verbose)."
                    },
                    claudeRemoteDebugCategories: {
                        title: "Categorias de debug",
                        subtitle: "Filtro opcional de categorias. Quando vazio, o Claude registra todas as categorias de debug.",
                        options: {
                            api: {
                                title: "API",
                                subtitle: "Requisicoes e respostas HTTP/API."
                            },
                            mcp: {
                                title: "MCP",
                                subtitle: "Conexoes de servidores MCP e trafego de ferramentas."
                            },
                            hooks: {
                                title: "Hooks",
                                subtitle: "Ciclo de vida de hooks e execucao de comandos."
                            },
                            file: {
                                title: "Arquivos",
                                subtitle: "Operacoes de sistema de arquivos e helpers."
                            },
                            '1p': {
                                title: "1p",
                                subtitle: "Categoria interna first-party."
                            }
                        }
                    },
                    claudeRemoteSettingSourcesV2: {
                        title: "Fontes de configuracao",
                        subtitle: "Controla quais configuracoes do Claude sao carregadas.",
                        options: {
                            user: {
                                title: "Usuario",
                                subtitle: "Carrega a configuracao global de usuario do Claude."
                            },
                            project: {
                                title: "Projeto",
                                subtitle: "Carrega as configuracoes do repositorio (incluindo CLAUDE.md)."
                            },
                            local: {
                                title: "Local",
                                subtitle: "Carrega substituicoes apenas locais."
                            }
                        }
                    },
                    claudeLocalPermissionBridgeEnabled: {
                        title: "Experimental: ponte local de permissoes",
                        subtitle: "Encaminhe para o Happier os pedidos de permissão das sessões Claude locais clássicas. As sessões de terminal unificado usam as opções de resposta acima."
                    },
                    claudeLocalPermissionBridgeWaitIndefinitely: {
                        title: "Manter pedidos abertos ate responder",
                        subtitle: "Quando ativado, o Happier mantem os pedidos de permissao local do Claude pendentes ate voce aprovar ou negar pela interface."
                    },
                    claudeLocalPermissionBridgeTimeoutSeconds: {
                        title: "Tempo limite opcional de permissao (segundos)",
                        subtitle: "Usado apenas quando a espera indefinida estiver desligada. Depois desse tempo, o Happier volta ao prompt de terminal do Claude."
                    },
                    claudeRemoteEnableFileCheckpointing: {
                        title: "Checkpoints de arquivo + /rewind",
                        subtitle: "Ativa checkpoints de arquivo e /rewind (somente arquivos; nao rebobina a conversa). Use /checkpoints para listar e /rewind --confirm para aplicar (mais sobrecarga)."
                    },
                    claudeRemoteMaxThinkingTokens: {
                        title: "Maximo de tokens de raciocinio",
                        subtitle: "Limita o orcamento interno de raciocinio do Claude (null = padrao)."
                    },
                    claudeRemoteDisableTodos: {
                        title: "Desativar TODOs",
                        subtitle: "Impede que o Claude crie itens TODO no modo remoto."
                    },
                    claudeRemoteStrictMcpServerConfig: {
                        title: "Configuracao estrita de servidor MCP",
                        subtitle: "Falha se qualquer configuracao de servidor MCP for invalida."
                    },
                    claudeRemoteAdvancedOptionsJson: {
                        title: "Opcoes avancadas (JSON)",
                        subtitle: "Substituicoes avancadas do Agent SDK para usuarios experientes (validadas no cliente)."
                    }
                }
            },
            opencode: {
                title: "OpenCode",
                sections: {
                    cliGeneration: {
                        title: "Versão do OpenCode",
                        footer: "Automático prefere opencode, recorre a opencode2 e detecta a API do servidor após a inicialização. Estável sempre seleciona opencode, mas ainda detecta V1 ou V2. V2 prefere opencode2 e, caso contrário, usa opencode com V2 selecionado. As ferramentas MCP do Happier funcionam com V2 no modo ACP; a API de servidor ainda não oferece registro MCP dinâmico."
                    },
                    backendMode: {
                        title: "Modo de backend",
                        footer: "O modo servidor libera perguntas e fork nativo. O modo ACP e um fallback legado."
                    },
                    server: {
                        title: "Conexao do servidor",
                        footer: "Deixe vazio para usar o ciclo de vida do servidor OpenCode gerenciado pelo Happier. Defina uma URL http(s) absoluta para se conectar a um servidor OpenCode existente."
                    }
                },
                fields: {
                    opencodeCliGeneration: {
                        title: "Geração da CLI",
                        subtitle: "Escolha qual comando OpenCode instalado o Happier inicia.",
                        options: {
                            auto: { title: "Automático (recomendado)", subtitle: "Prefere opencode e recorre a opencode2." },
                            stable: { title: "Estável", subtitle: "Sempre inicia opencode e detecta a API após a inicialização." },
                            v2: { title: "V2", subtitle: "Prefere opencode2; caso contrário, inicia opencode com V2 selecionado." }
                        }
                    },
                    opencodeBackendMode: {
                        title: "Modo de backend do OpenCode",
                        subtitle: "Escolha o backend de integracao.",
                        options: {
                            server: {
                                title: "Servidor (recomendado)",
                                subtitle: "Usa as APIs de servidor do OpenCode para mais recursos e confiabilidade."
                            },
                            acp: {
                                title: "ACP (legado)",
                                subtitle: "Roteia o OpenCode via ACP; com menos recursos."
                            }
                        }
                    },
                    opencodeServerBaseUrl: {
                        title: "URL de servidor OpenCode existente",
                        subtitle: "Substituicao opcional para um servidor OpenCode gerenciado pelo usuario."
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
                        title: "CLI do Cursor",
                        footer: "Use um binário específico do Cursor quando a detecção automática não for suficiente. O Happier prefere cursor-agent e pode usar agent como alternativa quando ativado."
                    }
                },
                fields: {
                    cursorBinaryPath: {
                        title: "Caminho do binário do Cursor",
                        subtitle: "Caminho absoluto opcional para cursor-agent ou agent."
                    },
                    cursorApiEndpoint: {
                        title: "Endpoint da API do Cursor",
                        subtitle: "Substituição opcional do endpoint da API do Cursor Agent."
                    },
                    cursorAgentFallbackEnabled: {
                        title: "Permitir alternativa agent",
                        subtitle: "Use o comando agent quando cursor-agent não estiver disponível."
                    }
                }
            },
            customAcp: {
                title: "ACP personalizado"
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
                    title: "Usar o terminal nativo do Pi",
                    subtitle: "Aplica-se a novas sessões do Pi iniciadas no terminal. A leitura automática no modo nativo requer uma versão atualizada do Happier.",
                },
            },
            qwen: {
                title: "Qwen Code"
            },
            codex: {
          title: "Codex",
          sections: {
            backendMode: {
              title: "Modo de roteamento",
              footer:
                "Escolha como o Codex é roteado. App Server é o padrão recomendado. Alternância local/remota e retomada funcionam com App Server; ACP continua disponível como fallback legado.",
            },
            installOverrides: {
              title: "Substituições de origem de instalação",
              footer:
                "Opcional. Deixe vazio para usar as origens de instalação padrão.",
            },
          },
          fields: {
            codexReasoningSummaries: {
                title: "Resumos do raciocínio",
                footer: "Controla se o Codex gera resumos, independentemente da exibição na conversa. Aplica-se ao iniciar ou retomar uma sessão. A disponibilidade depende do modelo.",
                generation: "Geração",
                options: {
                    default: "Use a configuração do Codex ou o padrão do modelo.",
                    enabled: "Solicite resumos quando o modelo oferecer suporte.",
                    disabled: "Não gere resumos do raciocínio.",
                },
            },
            codexBackendMode: {
              title: "Modo de roteamento do Codex",
              subtitle: "Selecione App Server, ACP ou MCP.",
              options: {
                appServer: {
                  title: "Servidor do app",
                  subtitle: "Modo oficial recomendado do Codex app-server",
                },
                acp: {
                  title: "ACP",
                  subtitle: "Roteie o Codex via ACP (codex-acp)",
                },
                mcp: {
                  title: "MCP",
                  subtitle: "Modo MCP padrão do Codex",
                },
              },
            },
          },
        },
      },
  },

  workspaceCockpit: {
    openCockpit: 'Abrir cockpit',
    openClassicView: 'Abrir visualização clássica',
    tabs: 'Abas',
    previousSession: 'Sessão anterior',
    nextSession: 'Próxima sessão',
    sessionPosition: ({ position, total }: { position: number; total: number }) => position + ' de ' + total,
    switchedToSession: ({ name, position, total }: { name: string; position: number; total: number }) => 'Mudaste para ' + name + ', ' + position + ' de ' + total,
  },

  settingsAppearance: {
    appIcon: {
      title: "Ícone do app",
      rowSubtitle: "Escolha o ícone do Happier neste dispositivo",
      chooseTitle: "Escolha um ícone",
      supporterTag: "Supporter",
      introSupporter: "Obrigado por apoiar o Happier. Estes são seus.",
      introLocked: "Seis ícones são um agradecimento a quem apoia o Happier: qualquer pagamento Supporter, de qualquer valor, ou um plano pago libera todos eles.",
      noteIos: "O iPhone e o iPad pedem para confirmar cada mudança.",
      noteAndroid: "O ícone muda quando o launcher atualiza. Alguns launchers removem o Happier da tela inicial; adicione-o de novo pelos seus apps.",
      noteDesktop: "Muda o ícone no Dock e na barra de tarefas enquanto o Happier está aberto.",
      failed: "Não foi possível mudar o ícone. Tente novamente.",
      unsupported: "Esta versão do Happier não consegue mudar o ícone. Atualize o app para escolher um.",
      names: {
        default: "Happier",
        night: "Noite",
        paper: "Papel",
        gold: "Ouro",
        aurora: "Aurora",
        sunrise: "Amanhecer",
        blueprint: "Planta",
        pixel: "Pixel",
      },
    },
    tabBarAppearance: {
      sideRailTitle: "Abas na barra lateral",
      sideRailSubtitle: "Desative para usar a barra de abas do Happier e seus gestos de deslizar.",
      title: 'Barra de abas',
      footer: 'Personalize a barra de abas inferior.',
      showLabels: 'Mostrar rótulos das abas',
      size: 'Tamanho da barra de abas',
      sizeCompact: 'Compacto',
      sizeRegular: 'Normal',
      sizeLarge: 'Grande',
    },
    glass: {
      title: 'Superfícies de vidro',
      footer: 'Use um material de desfoque translúcido para as superfícies de vidro flutuantes: a barra de abas, o botão para ir ao final e mais.',
      enable: 'Desfoque de vidro',
      intensity: 'Intensidade do desfoque',
      intensityLight: 'Leve',
      intensityRegular: 'Normal',
      intensityStrong: 'Forte',
      composer: 'Compositor de vidro',
      composerHint: 'Combine com a barra de abas — use a cor da superfície dela e projete uma sombra no compositor de mensagens.',
    },
    tabBarBadges: {
      title: 'Selos da barra de abas',
      footer: 'Escolha quais selos aparecem na barra de abas inferior.',
      gitTitle: 'Selo da aba Git',
      gitChangedFiles: 'Arquivos modificados',
      gitDiffLines: 'Linhas adicionadas e removidas',
      gitOff: 'Desativado',
    },
    ...settingsAppearanceTranslationExtension,
    // Appearance settings screen
    theme: "Tema",
    themeDescription: "Escolha seu esquema de cores preferido",
    themeOptions: {
      adaptive: "Adaptativo",
      light: "Claro",
      dark: "Escuro",
    },
    themeDescriptions: {
      adaptive: "Usar configurações do sistema",
      light: "Sempre usar tema claro",
      dark: "Sempre usar tema escuro",
    },
    display: "Exibição",
    displayDescription: "Controle layout e espaçamento",
    contentWidth: "Largura do conteúdo",
    contentWidthDescription:
      "Escolha até que largura o conteúdo principal pode crescer",
    contentWidthOptions: {
      compact: "Compacta",
      compactDescription: "Mantenha o conteúdo principal limitado a 850 px",
      medium: "Média",
      mediumDescription: "Permita que o conteúdo principal chegue a 960 px",
      full: "Largura total",
      fullDescription: "Use a largura disponível da janela",
    },
    feedback: "Resposta",
    haptics: "Resposta tátil",
    hapticsDescription: "Use a resposta tátil para ações e reordenação neste dispositivo.",
    backdropBlur: "Desfoque de fundo",
    backdropBlurDescription:
      "Use desfoque de fundo atrás de modais e menus. Desative para melhorar o desempenho do navegador.",
    multiPanePanels: "Painéis à direita",
    multiPanePanelsDescription:
      "Mostre painéis laterais redimensionáveis para arquivos e controle de código fonte (web/tablet)",
    sessionsRightPaneDefaultOpen: "Mostrar sempre a barra lateral direita nas sessões",
    sessionsRightPaneDefaultOpenDescription:
      "Abrir automaticamente a barra lateral direita ao entrar numa sessão (web/tablet)",
    detailsPaneTabsBehavior: "Abas do editor",
    detailsPaneTabsBehaviorDescription:
      "Escolha como as abas de arquivo se comportam no painel do editor",
    detailsPaneTabsBehaviorOptions: {
      preview: "Aba de pré-visualização",
      persistent: "Abas persistentes",
    },
    inlineToolCalls: "Chamadas de ferramentas inline",
    inlineToolCallsDescription:
      "Exibir chamadas de ferramentas diretamente nas mensagens do chat",
    expandTodoLists: "Expandir listas de tarefas",
    expandTodoListsDescription:
      "Mostrar todas as tarefas em vez de apenas as mudanças",
    showLineNumbersInDiffs: "Mostrar números de linha nos diffs",
    showLineNumbersInDiffsDescription:
      "Exibir números de linha nos diffs de código",
    showLineNumbersInToolViews:
      "Mostrar números de linha nas visualizações de ferramentas",
    showLineNumbersInToolViewsDescription:
      "Exibir números de linha nos diffs das visualizações de ferramentas",
    chatCodeBlocks: {
        title: 'Blocos de código do chat',
        showWrapControls: 'Mostrar controles de quebra de linha',
        showWrapControlsDescription: 'Mostrar um botão de quebra de linha em cada bloco de código do chat',
        wrapByDefault: 'Quebrar linhas por padrão',
        wrapByDefaultDescription: 'Quebrar linhas longas nos blocos de código do chat, salvo escolha diferente para um bloco',
    },
    wrapLinesInDiffs: "Quebrar linhas nas visualizações de código",
    wrapLinesInDiffsDescription:
      "Quebrar linhas longas em pré-visualizações de código e editores em vez de rolar horizontalmente",
    alwaysShowContextSize: "Sempre mostrar tamanho do contexto",
    alwaysShowContextSizeDescription:
      "Exibir uso do contexto mesmo quando não estiver próximo do limite",
    agentInputActionBarLayout: "Barra de ações do input",
    agentInputActionBarLayoutDescription:
      "Escolha como os chips de ação são exibidos acima do campo de entrada",
    agentInputActionBarLayoutOptions: {
      auto: "Automático",
      wrap: "Quebrar linha",
      scroll: "Rolável",
      collapsed: "Recolhido",
    },
    agentInputChipDensity: "Densidade dos chips de ação",
    agentInputChipDensityDescription:
      "Escolha se os chips de ação exibem rótulos ou ícones",
    agentInputChipDensityOptions: {
      auto: "Automático",
      labels: "Rótulos",
      icons: "Somente ícones",
    },
    loadingIndicator: "Indicador de carregamento",
    loadingIndicatorStyle: "Estilo",
    loadingIndicatorDescription: "Como os indicadores aparecem enquanto há trabalho em andamento",
    loadingIndicatorFooter: "Com Reduzir movimento ativado, os estilos de pontos ficam parados e esmaecem suavemente, e o Anel clássico para de girar.",
    loadingIndicatorOptions: {
      wave: "Onda",
      handwritten: "Manuscrito",
      buildAndRelease: "Construir e soltar",
      relay: "Revezamento",
      twinStems: "Hastes gêmeas",
      slowBreath: "Respiração lenta",
      starfield: "Campo estelar",
      sweep: "Varredura",
      radar: "Radar",
      ripple: "Ondulação",
      aurora: "Aurora",
      hWave: "H · Onda",
      hHandwritten: "H · Manuscrito",
      hBuildAndRelease: "H · Construir e soltar",
      hRelay: "H · Revezamento",
      hTwinStems: "H · Hastes gêmeas",
      hSlowBreath: "H · Respiração lenta",
      hStarfield: "H · Campo estelar",
      hSweep: "H · Varredura",
      hRadar: "H · Radar",
      hRipple: "H · Ondulação",
      hAurora: "H · Aurora",
      classicRing: "Anel clássico",
    },
    loadingIndicatorSpeed: "Velocidade",
    loadingIndicatorSpeedDescription: "A rapidez com que a luz percorre os pontos",
    loadingIndicatorSpeedOptions: {
      slow: "Lenta",
      normal: "Normal",
      fast: "Rápida",
    },
    loadingIndicatorPause: "Pausa",
    loadingIndicatorPauseDescription: "Quanto tempo os pontos descansam antes de cada ciclo",
    loadingIndicatorPauseOptions: {
      none: "Nenhuma",
      short: "Curta",
      long: "Longa",
    },
    loadingIndicatorPauseUnavailable: "Este estilo repete sem descanso.",
    loadingIndicatorSpeedUnavailable: "O anel clássico gira no seu próprio ritmo fixo.",
    avatarStyle: "Estilo do avatar",
    avatarStyleDescription: "Escolha a aparência do avatar da sessão",
    avatarOptions: {
      pixelated: "Pixelizado",
      gradient: "Gradiente",
      brutalist: "Brutalista",
      meshGradient: "Gradiente em malha",
      meshGradientOrganic: "Gradiente em malha: orgânico",
      meshGradientRows: "Gradiente em malha: linhas",
      meshGradientColumns: "Gradiente em malha: colunas",
      meshGradientDiagonal: "Gradiente em malha: diagonal",
      meshGradientOval: "Gradiente em malha: oval",
      meshGradientWaves: "Gradiente em malha: ondas",
      meshGradientSoftNoise: "Gradiente em malha: ruído suave",
      photoGradient: "Gradiente em camadas",
      photoGradientRows: "Gradiente em camadas: linhas",
      photoGradientColumns: "Gradiente em camadas: colunas",
      photoGradientDiagonal: "Gradiente em camadas: diagonal",
      photoGradientWaves: "Gradiente em camadas: ondas",
      photoGradientOval: "Gradiente em camadas: oval",
      photoGradientValueNoise: "Gradiente em camadas: ruído suave",
      photoGradientVoronoi: "Gradiente em camadas: células",
      photoGradientMeshGrid: "Gradiente em camadas: grade",
    },
    showFlavorIcons: "Mostrar ícones de provedores de IA",
    showFlavorIconsDescription:
      "Exibir ícones do provedor de IA nos avatares de sessão",
    compactSessionView: "Visualização compacta de sessões",
    compactSessionViewDescription:
      "Mostrar sessões ativas em um layout mais compacto",
    compactSessionViewMinimal: "Visualização compacta mínima",
    compactSessionViewMinimalDescription:
      "Usar o layout de linha de sessão mais estreito",
    text: "Texto",
    textDescription: "Ajuste o tamanho do texto no app",
    textSize: "Tamanho do texto",
    textSizeDescription: "Deixe o texto maior ou menor",
    textSizeOptions: {
      xxsmall: "Muito muito pequeno",
      xsmall: "Muito pequeno",
      small: "Pequeno",
      default: "Padrão",
      large: "Grande",
      xlarge: "Muito grande",
      xxlarge: "Muito muito grande",
      huge: "Enorme",
      giant: "Gigante",
    },
    itemDensity: "Densidade dos itens",
    itemDensityDescription: "Escolha o tamanho das linhas de listas e configurações em todo o app",
    itemDensityOptions: {
      comfortable: "Padrão",
      comfortableDescription: "Usa o tamanho e espaçamento padrão das linhas",
      cozy: "Intermediário",
      cozyDescription: "Usa linhas um pouco mais compactas sem chegar ao layout compacto",
      compact: "Compacto",
      compactDescription: "Mostra mais linhas na tela com espaçamento reduzido",
    },
  },

  settingsChannelBridges: {
    unsupported: "As pontes de canais não são suportadas neste ambiente.",
    enableInFeatures: "Ativar pontes de canais",
    enableInFeaturesSubtitle: "As pontes de canais são experimentais e ficam desativadas por padrão.",
    description: "As pontes de canais permitem anexar chats externos (Telegram) às sessões e encaminhar mensagens ao agente.",
    telegramTitle: "Telegram",
    telegramFooter: "Configure o Telegram via CLI e depois gerencie os vínculos no Telegram com /sessions, /attach, /detach, /help.",
  },

  settingsFeatures: {
    // Features settings screen
    experiments: "Experimentos",
    experimentsDescription:
      "Ative recursos experimentais que ainda estão em desenvolvimento. Estes recursos podem ser instáveis ou mudar sem aviso.",
    experimentalFeatures: "Recursos experimentais",
    experimentalFeaturesEnabled: "Recursos experimentais ativados",
    experimentalFeaturesDisabled: "Usando apenas recursos estáveis",
    experimentalOptions: "Opções experimentais",
    experimentalOptionsDescription:
      "Escolha quais recursos experimentais estão ativados.",
    localTogglesTitle: "Recursos",
    localTogglesFooter:
      "Alternâncias locais por recurso (independentes do suporte do servidor).",
    featureDiagnostics: {
      title: "Diagnóstico de recursos",
      footer:
        "Decisões resolvidas de recursos (política de build, política local, sondas do daemon/servidor e escopo).",
      decisionUnknown: "desconhecido",
      decisionEnabled: "ativado",
      decisionBlocked: ({
        state,
        blockedBy,
        code,
      }: {
        state: string;
        blockedBy: string | null;
        code: string;
      }) => `${state} (blockedBy=${blockedBy ?? "null"}, code=${code})`,
    },
      expAutomations: "Automações",
      expAutomationsSubtitle: "Ativar interface e agendamento de automações",
      expExecutionRuns: "Execuções",
      expExecutionRunsSubtitle:
        "Ativar superfícies de controle para execuções (subagentes / revisões)",
      expAttachmentsUploads: "Upload de anexos",
      expAttachmentsUploadsSubtitle:
        "Ativar upload de arquivos/imagens para que o agente possa lê-los do disco",
      expUsageReporting: "Relatórios de uso",
      expUsageReportingSubtitle: "Ativar telas de uso e relatórios de tokens",
    expScmOperations: "Operações de controle de versão",
    expScmOperationsSubtitle:
      "Habilitar operações de escrita experimentais de controle de versão (stage/commit/push/pull)",
      expFilesReviewComments: "Comentários de revisão de arquivos",
      expFilesReviewCommentsSubtitle:
        "Adicionar comentários de revisão por linha a partir das visualizações de arquivo e diff e enviá-los como mensagem estruturada",
      expFilesDiffSyntaxHighlighting: "Realce de sintaxe em diffs",
      expFilesDiffSyntaxHighlightingSubtitle:
        "Ativar realce de sintaxe nas visualizações de diff e código (com limites de desempenho)",
      expFilesAdvancedSyntaxHighlighting: "Realce de sintaxe avançado",
      expFilesAdvancedSyntaxHighlightingSubtitle:
        "Usar realce mais pesado e de maior fidelidade (somente web, pode ser mais lento)",
      expFilesEditor: "Editor de arquivos embutido",
      expFilesEditorSubtitle:
        "Ativar edição de arquivos diretamente no navegador de arquivos (Monaco na web/desktop, CodeMirror no nativo)",
      expMarkdownRichEditor: "Editor Markdown rico",
      expMarkdownRichEditorSubtitle:
        "Ativar um editor rico (WYSIWYG) para arquivos Markdown no editor de arquivos, com retorno ao texto bruto quando necessário",
      expEmbeddedTerminal: "Terminal embutido",
      expEmbeddedTerminalSubtitle:
        "Abra um terminal real dentro das sessões.",
      expSessionType: "Seletor de tipo de sessão",
      expSessionTypeSubtitle:
        "Mostrar o seletor de tipo de sessão (simples vs worktree)",
      expZen: "Modo Zen",
      expZenSubtitle: "Ativar a entrada de navegação Zen",
      expVoiceAuthFlow: "Fluxo de autenticação por voz",
      expVoiceAuthFlowSubtitle:
        "Usar fluxo de token de voz autenticado (com paywall)",
    voice: "Voz",
    voiceSubtitle: "Ativar recursos de voz",
      expVoiceAgent: "Agente de voz",
      expVoiceAgentSubtitle:
        "Ativar superfícies de agente de voz com daemon (requer execuções)",
      expConnectedServices: "Serviços conectados",
      expConnectedServicesSubtitle:
        "Ativar configurações de serviços conectados e vinculações de sessão",
      expConnectedServicesQuotas: "Cotas de serviços conectados",
      expConnectedServicesQuotasSubtitle:
        "Mostrar badges de cota e medidores de uso para serviços conectados",
      expChannelBridges: "Pontes de canal",
      expChannelBridgesSubtitle: "Conecte Telegram e outros canais de chat a sessões do Happier (experimental)",
      expMemorySearch: "Busca de memória",
      expMemorySearchSubtitle:
        "Ativar telas e configurações de busca de memória local",
    expSessionsDirect: "Sessões diretas",
    expSessionsDirectSubtitle: "Liste e abra na barra lateral sessões diretas apoiadas pelo provedor",
    expSessionsFolders: "Pastas de sessões",
    expSessionsFoldersSubtitle: "Organize sessões Happier da barra lateral em pastas de workspace",
    expPetsCompanion: "Mascotes",
    expPetsCompanionSubtitle: "Ativa superfícies de companheiro Blink e seleção local de mascotes",
    expFriends: "Amigos",
    expFriendsSubtitle: "Ative os recursos de amigos (aba Caixa de entrada e compartilhamento de sessões)",
    webFeatures: "Recursos web",
    webFeaturesDescription:
      "Recursos disponíveis apenas na versão web do aplicativo.",
    enterToSend: "Enter para enviar",
    enterToSendEnabled:
      "Pressione Enter para enviar (Shift+Enter para nova linha)",
    enterToSendDisabled: "Enter insere uma nova linha",
      historyScope: "Histórico de mensagens",
      historyScopePerSession: "Percorrer histórico por sessão",
      historyScopeGlobal: "Percorrer histórico em todas as sessões",
      historyScopeModalTitle: "Histórico de mensagens",
      historyScopeModalMessage:
        "Escolha se Seta para cima/Seta para baixo percorre apenas as mensagens enviadas nesta sessão ou em todas as sessões.",
      historyScopePerSessionOption: "Por sessão",
      historyScopeGlobalOption: "Global (todos)",
      commandPalette: "Paleta de comandos",
      commandPaletteEnabled: "Use o atalho para abrir",
      commandPaletteDisabled: "Acesso rápido a comandos desativado",
      hideInactiveSessions: "Ocultar sessões inativas",
      hideInactiveSessionsSubtitle: "Mostre apenas os chats ativos na sua lista",
      hiddenInactiveSessionsEmptyStateTitle: "Nenhuma sessão ativa no momento",
      hiddenInactiveSessionsEmptyStateSubtitle: "As sessões inativas estão ocultas nesta lista",
      hiddenInactiveSessionsSectionTitle: "Sessões inativas",
      hiddenInactiveSessionsSectionSubtitle: "Ocultas na lista principal porque lá só são mostrados os chats ativos",
    sessionListGroupGitWorktrees: "Agrupar worktrees do Git por repositório",
    sessionListGroupGitWorktreesSubtitle: "Mantenha juntas as sessões do mesmo repositório. Desative para agrupar por diretório.",
    sessionListActiveGrouping: "Agrupamento de sessões ativas",
    sessionListActiveGroupingSubtitle:
      "Escolha como as sessões ativas são agrupadas na barra lateral",
    sessionListInactiveGrouping: "Agrupamento de sessões inativas",
    sessionListInactiveGroupingSubtitle:
      "Escolha como as sessões inativas são agrupadas na barra lateral",
    sessionListGrouping: {
      projectTitle: "Projeto",
      projectSubtitle: "Agrupar sessões por máquina + caminho",
      dateTitle: "Data",
      dateSubtitle: "Agrupar sessões pela data da última atividade",
    },
    groupInactiveSessionsByProject: "Agrupar sessões inativas por projeto",
    groupInactiveSessionsByProjectSubtitle:
      "Organize os chats inativos por projeto",
      environmentBadge: "Badge de ambiente",
      environmentBadgeSubtitle:
        "Mostrar um pequeno badge ao lado do título Happier indicando o ambiente atual do app",
    enhancedSessionWizard: "Assistente de sessão aprimorado",
    enhancedSessionWizardEnabled: "Lançador de sessão com perfil ativo",
    enhancedSessionWizardDisabled: "Usando o lançador de sessão padrão",
    profiles: "Perfis de IA",
    profilesEnabled: "Seleção de perfis ativada",
    profilesDisabled: "Seleção de perfis desativada",
    pickerSearch: "Busca nos seletores",
    pickerSearchSubtitle:
      "Mostrar um campo de busca nos seletores de máquina e caminho",
    machinePickerSearch: "Busca de máquinas",
    machinePickerSearchSubtitle:
      "Mostrar um campo de busca nos seletores de máquinas",
    pathPickerSearch: "Busca de caminhos",
    pathPickerSearchSubtitle:
      "Mostrar um campo de busca nos seletores de caminhos",
  },

  errors: {
    quotaRefreshFailed: "Não foi possível atualizar o uso. Tente novamente.",
    quotaRefreshRetryAt: ({ time }: { time: string }) => `Não foi possível atualizar o uso. Tente novamente após ${time}.`,
    machineRpcDecryptionFailed: "Não foi possível descriptografar os dados desta máquina. Entre com a chave de conta correspondente e tente novamente.",
    machineRpcContextUnavailable: "A conexão com esta máquina está indisponível. Atualize suas máquinas e tente novamente.",
    networkError: "Ocorreu um erro de rede",
    serverError: "Ocorreu um erro do servidor",
    unknownError: "Ocorreu um erro desconhecido",
    connectionTimeout: "Tempo limite da conexão esgotado",
    authenticationFailed: "Falha na autenticação",
    permissionDenied: "Permissão negada",
    permissionDeniedReadOnlyMode: "Negado pelo modo Somente leitura (ações de escrita são negadas).",
    permissionCanceled: "Permissão cancelada",
    permissionCanceledSessionInactive: "A sessão está inativa — esta solicitação de permissão não pode ser aprovada.",
      fileNotFound: "Arquivo não encontrado",
      invalidFormat: "Formato inválido",
      operationFailed: "Operação falhou",
      signupDisabled: "Este servidor está com a criação de novas contas desativada. Entre com uma conta existente ou peça ao administrador do servidor para habilitar o cadastro.",
      failedToForkSession: "Falha ao derivar sessão",
      daemonUnavailableTitle: "Daemon indisponível",
      daemonUnavailableBody:
        "O Happier não consegue acessar o daemon nesta máquina. Ele pode estar offline, iniciando ou desconectado do servidor.",
      tryAgain: "Por favor, tente novamente",
      contactSupport: "Entre em contato com o suporte se o problema persistir",
      sessionNotFound: "Sessão não encontrada",
      voiceSessionFailed: "Falha ao iniciar sessão de voz",
      voiceServiceUnavailable: "Serviço de voz temporariamente indisponível",
      voiceSessionLimitStarted: ({ duration }: { duration: string }) =>
      `Limite da sessão de voz: cerca de ${duration}.`,
      voiceSessionLimitExpiring: ({ duration }: { duration: string }) =>
      `A sessão de voz terminará em cerca de ${duration}.`,
      voiceSessionLimitExpired:
      "A sessão de voz atingiu o limite de tempo atual e terminou.",
    voiceAlreadyStarting: "A voz já está iniciando em outra sessão",
    oauthInitializationFailed: "Falha ao inicializar o fluxo OAuth",
    tokenStorageFailed: "Falha ao armazenar tokens de autenticação",
    oauthStateMismatch:
      "Falha na validação de segurança. Por favor, tente novamente",
    providerAlreadyLinked: ({ provider }: { provider: string }) =>
      `${provider} já está vinculado a uma conta Happier existente. Para entrar neste dispositivo, vincule-o a partir de um dispositivo onde já esteja conectado.`,
    tokenExchangeFailed: "Falha ao trocar código de autorização",
    oauthAuthorizationDenied: "A autorização foi negada",
    webViewLoadFailed: "Falha ao carregar a página de autenticação",
    failedToLoadProfile: "Falha ao carregar o perfil do usuário",
    userNotFound: "Usuário não encontrado",
    sessionDeleted: "A sessão não está disponível",
    sessionDeletedDescription:
      "Ela pode ter sido excluída ou você pode não ter mais acesso.",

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
    }) => `${field} deve estar entre ${min} e ${max}`,
    retryIn: ({ seconds }: { seconds: number }) =>
      `Tentar novamente em ${seconds} ${seconds === 1 ? "segundo" : "segundos"}`,
    errorWithCode: ({
      message,
      code,
    }: {
      message: string;
      code: number | string;
    }) => `${message} (Erro ${code})`,
    disconnectServiceFailed: ({ service }: { service: string }) =>
      `Falha ao desconectar ${service}`,
    connectServiceFailed: ({ service }: { service: string }) =>
      `Falha ao conectar ${service}. Por favor, tente novamente.`,
    failedToLoadFriends: "Falha ao carregar lista de amigos",
    failedToAcceptRequest: "Falha ao aceitar solicitação de amizade",
    failedToRejectRequest: "Falha ao rejeitar solicitação de amizade",
    failedToRemoveFriend: "Falha ao remover amigo",
    searchFailed: "A busca falhou. Por favor, tente novamente.",
    failedToSendRequest: "Falha ao enviar solicitação de amizade",
    failedToResumeSession: "Falha ao retomar a sessão",
    failedToSendMessage: "Falha ao enviar a mensagem",
    failedToSwitchControl: "Falha ao alternar o modo de controle",
    cannotShareWithSelf: "Não é possível compartilhar consigo mesmo",
    canOnlyShareWithFriends: "Só é possível compartilhar com amigos",
    shareNotFound: "Compartilhamento não encontrado",
    publicShareNotFound: "Link público não encontrado ou expirado",
    consentRequired: "Consentimento necessário para acesso",
    maxUsesReached: "Máximo de usos atingido",
    invalidShareLink: "Link de compartilhamento inválido ou expirado",
    missingPermissionId: "Falta o id de permissão",
    codexResumeNotInstalledTitle:
      "O servidor de retomada do Codex não está instalado nesta máquina",
    codexResumeNotInstalledMessage:
      "Para retomar uma conversa do Codex, instale o servidor de retomada do Codex na máquina de destino (Detalhes da máquina → Installables).",
    codexAcpNotInstalledTitle: "O Codex ACP não está instalado nesta máquina",
    codexAcpNotInstalledMessage:
      "Para usar o experimento Codex ACP, instale o codex-acp na máquina de destino (Detalhes da máquina → Installables) ou desative o experimento.",
  },

  deps: {
    installNotSupported:
      "Atualize o Happier CLI para instalar esta dependência.",
    installFailed: "Falha na instalação",
    installed: "Instalado",
    installLog: ({ path }: { path: string }) => `Log de instalação: ${path}`,
    installable: {
        downloading: "Baixando… Toque para atualizar.",
        install: "Instalar",
        update: "Atualizar",
        reinstall: "Reinstalar",
        localEmbeddings: {
            title: "Runtime de embeddings locais",
            description: "Instala apenas o runtime. Para pesquisa semântica offline, carregue também o modelo local selecionado enquanto estiver online.",
        },
        difftastic: {
            title: "Difftastic",
            description: "Instale o Difftastic para comparar código com base na sintaxe antes de ficar offline.",
        },
      codexResume: {
        title: "Servidor de retomada do Codex",
      },
      codexAcp: {
        title: "Adaptador Codex ACP",
      },
      githubCli: {
        title: "CLI do GitHub",
      },
    },
    ui: {
      notAvailable: "Indisponível",
      notAvailableUpdateCli: "Indisponível (atualize o CLI)",
      errorRefresh: "Erro (atualizar)",
      installed: "Instalado",
      installedWithVersion: ({ version }: { version: string }) =>
        `Instalado (v${version})`,
      installedUpdateAvailable: ({
        installedVersion,
        latestVersion,
      }: {
        installedVersion: string;
        latestVersion: string;
      }) =>
        `Instalado (v${installedVersion}) — atualização disponível (v${latestVersion})`,
      notInstalled: "Não instalado",
      latest: "Última",
      latestSubtitle: ({ version, tag }: { version: string; tag: string }) =>
        `${version} (tag: ${tag})`,
      registryCheck: "Verificação do registro",
      registryCheckFailed: ({ error }: { error: string }) => `Falhou: ${error}`,
      installSource: "Fonte de instalação",
      installSourceDefault: "(padrão)",
      lastInstallLog: "Último log de instalação",
      installLogTitle: "Log de instalação",
    },
  },

  newSession: {
    modelMissingFromCatalogTitle: "O modelo configurado não aparece na lista do Codex",
    modelMissingFromCatalogMessage: ({ model }: { model: string }) => `A lista de modelos do Codex não inclui ${model}, o modelo definido nas configurações da CLI. Volte para escolher um modelo da lista ou atualize o Codex na máquina selecionada.`,
    terminalHostUnavailableTitle: "Host de terminal indisponível",
    terminalHostUnavailableBody: ({ host }: { host: string }) => `Instale ou atualize ${host} e reinicie seu servidor nesta máquina, ou escolha outro host de terminal. Seu rascunho é mantido.`,
    ...newSessionMcpTranslationExtension,
    ...acpCatalogTranslationExtension.newSession,
    // Used by new-session screen and launch flows
    title: "Iniciar nova sessão",
    selectAiProfileTitle: "Selecionar perfil de IA",
    selectAiProfileDescription:
      "Selecione um perfil de IA para aplicar variáveis de ambiente e padrões à sua sessão.",
    changeProfile: "Trocar perfil",
    aiBackendSelectedByProfile:
      "O backend de IA é selecionado pelo seu perfil. Para alterar, selecione um perfil diferente.",
    selectAiBackendTitle: "Selecionar backend de IA",
    aiBackendLimitedByProfileAndMachineClis:
      "Limitado pelo perfil selecionado e pelos CLIs disponíveis nesta máquina.",
    aiBackendSelectWhichAiRuns: "Selecione qual IA roda sua sessão.",
    aiBackendNotCompatibleWithSelectedProfile:
      "Não compatível com o perfil selecionado.",
    aiBackendCliNotDetectedOnMachine: ({ cli }: { cli: string }) =>
      `CLI do ${cli} não detectado nesta máquina.`,
    selectMachineTitle: "Selecionar máquina",
    selectMachineDescription: "Escolha onde esta sessão será executada.",
    selectPathTitle: "Selecionar caminho",
    selectWorkingDirectoryTitle: "Selecionar diretório de trabalho",
    selectWorkingDirectoryDescription:
      "Escolha a pasta usada para comandos e contexto.",
    selectPermissionModeTitle: "Selecionar modo de permissões",
    selectPermissionModeDescription:
      "Controle o quão estritamente as ações exigem aprovação.",
    selectModelTitle: "Selecionar modelo de IA",
    selectModelDescription: "Escolha o modelo usado por esta sessão.",
    checkout: {
      selectTitle: "Selecionar checkout",
      noWorktree: "Pasta atual",
      noWorktreeSubtitle:
        "Use a pasta já selecionada sem vincular um checkout de workspace.",
      noWorktreeSectionTitle: "Pasta atual",
      existingWorktreesSectionTitle: "Checkouts vinculados",
      actionsSectionTitle: "Ações",
      newWorktree: "Novo worktree",
      newWorktreeSubtitle: "Crie e use um novo worktree Git para esta sessão.",
      pendingWorktreeSubtitle: ({ branch, path }: { branch: string; path: string }) => `De ${branch} · ${path}`,
      existingWorktree: "Worktree existente",
      existingWorktreeSubtitle: "Escolha um worktree Git existente para esta sessão.",
      existingWorktreeEmptyTitle: "Nenhum worktree existente",
      existingWorktreeEmptySubtitle: "Crie um worktree Git primeiro ou escolha Novo worktree.",
      newWorktreeDetailWorkspace:
        "Crie um novo checkout vinculado dentro deste workspace.",
      newWorktreeDetailBranch:
        "Comece do estado atual do repositório e escolha um novo nome de branch/worktree.",
      branchPickerTitle: "Começar de",
      branchPickerCurrentHead: "Branch atual",
      branchPickerCurrentHeadDescription: "Comece da branch atualmente em checkout neste repositório.",
      branchPickerEmpty: "Nenhuma branch disponível para este repositório.",
      branchPickerSearchPlaceholder: "Pesquisar branches…",
      branchPickerRefreshA11y: "Atualizar branches",
      branchPickerLoadingA11y: "Carregando branches",
      branchPickerRefreshingA11y: "Atualizando branches",
      primaryDetailDescription:
        "Use o checkout principal vinculado deste workspace na máquina selecionada.",
      gitWorktreeDetailDescription:
        "Use um checkout Git worktree já vinculado para esta sessão.",
      existingBranchWorktreeDescription:
        "Esta branch já possui um worktree. Você pode reutilizá-lo diretamente ou criar uma nova branch a partir dela.",
      existingBranchDescription:
        "Esta branch pode ser usada diretamente em um novo worktree, ou você pode criar uma nova branch a partir dela.",
      createNewBranchFromBranchHint:
        "Use Aplicar para criar uma nova branch e um worktree a partir desta branch.",
      useExistingBranchAction: "Usar branch existente",
      useExistingWorktreeAction: "Usar worktree existente",
      detailBranch: ({ branch }: { branch: string }) => `Branch: ${branch}`,
      detailPath: ({ path }: { path: string }) => `Caminho: ${path}`,
      detailLinkedWorkspace: "Vinculado ao espaco de trabalho atual.",
    },
    selectSessionTypeTitle: "Selecionar tipo de sessão",
    selectSessionTypeDescription:
      "Escolha uma sessão simples ou uma vinculada a um worktree do Git.",
    searchPathsPlaceholder: "Pesquisar caminhos...",
    noMachinesFound:
      "Nenhuma máquina encontrada. Inicie uma sessão Happier no seu computador primeiro.",
    allMachinesOffline: "Todas as máquinas estão offline",
    machineOfflineInlineTitle: "A máquina está offline",
    machineOfflineInlineBody:
      "Inicie o daemon nesta máquina ou escolha outra antes de criar uma sessão.",
    machineOfflineCannotStartStatus: "offline (não é possível iniciar a sessão)",
    automationChip: {
      default: "Automatizar",
      interval: ({ minutes }: { minutes: number }) => `A cada ${minutes} min`,
      cron: "Agendamento cron",
    },
    machineDetails: "Ver detalhes da máquina →",
    directoryDoesNotExist: "Diretório não encontrado",
    createDirectoryConfirm: ({ directory }: { directory: string }) =>
      `O diretório ${directory} não existe. Deseja criá-lo?`,
    sessionStarted: "Sessão iniciada",
    sessionStartedMessage: "A sessão foi iniciada com sucesso.",
    sessionSpawningFailed:
      "Falha ao criar sessão - nenhum ID de sessão foi retornado.",
    failedToStart:
      "Falha ao iniciar sessão. Certifique-se de que o daemon está rodando na máquina de destino.",
    sessionTimeout:
      "Tempo limite de inicialização da sessão esgotado. A máquina pode estar lenta ou o daemon pode não estar respondendo.",
    notConnectedToServer:
      "Não conectado ao servidor. Verifique sua conexão com a internet.",
    daemonRpcUnavailableTitle: "Daemon indisponível",
    daemonRpcUnavailableBody:
      "O Happier não consegue acessar o daemon nesta máquina. Ele pode estar offline, iniciando ou desconectado do servidor.",
    launchStillPendingTitle: "A inicialização ainda está em andamento",
    createdWithSetupIssueTitle: "Sessão criada",
    createdWithSetupIssueBody: "A sessão foi criada, mas a configuração inicial não foi concluída. Você pode tentar novamente nesta tela sem criar outra sessão.",
    launchStillPendingBody:
      "O Happier ainda não confirmou a nova sessão. A solicitação de inicialização continua salva. Tente novamente para continuar a mesma inicialização sem criar uma sessão duplicada.",
    connectedServiceSwitchUnavailable: {
      title: "Troca indisponível",
      body: ({ reason, agentId }: { reason: string; agentId: string }) =>
        `Esta sessão não pode continuar na nova conta porque a conversa anterior do ${agentId} não pôde ser transferida (${reason}).\n\nVocê pode começar do zero na nova conta — isso inicia uma nova conversa sem o histórico anterior.`,
      startFreshAction: "Começar do zero na nova conta",
    },
    startingSession: "Iniciando sessão...",
    startNewSessionInFolder: "Nova sessão aqui",
    noMachineSelected: "Por favor, selecione uma máquina para iniciar a sessão",
    noPathSelected: "Por favor, selecione um diretório para iniciar a sessão",
    machinePicker: {
      searchPlaceholder: "Pesquisar máquinas...",
      recentTitle: "Recentes",
      favoritesTitle: "Favoritos",
      allTitle: "Todas",
      emptyMessage: "Nenhuma máquina disponível",
    },
    pathPicker: {
      enterPathTitle: "Inserir caminho",
      enterPathPlaceholder: "Insira um caminho...",
      customPathTitle: "Caminho personalizado",
      truncatedDirectoryInfo: ({ count }: { count: number }) => `Mostrando os primeiros ${count} itens`,
      recentTitle: "Recentes",
      favoritesTitle: "Favoritos",
      suggestedTitle: "Sugeridos",
      allTitle: "Todas",
      emptyRecent: "Nenhum caminho recente",
      emptyFavorites: "Nenhum caminho favorito",
      emptySuggested: "Nenhum caminho sugerido",
      emptyAll: "Nenhum caminho",
      inThisFolderTitle: "Nesta pasta",
      openInTreeBrowserLabel: "Abrir no navegador de árvore",
      openFolderLabel: "Mostrar conteúdo da pasta",
      emptyInThisFolder: "Sem correspondências nesta pasta",
      favoriteAdd: "Adicionar aos favoritos",
      favoriteRemove: "Remover dos favoritos",
      hints: {
        navigate: "navegar",
        commit: "confirmar caminho",
        autocomplete: "autocompletar",
        walkUp: "subir um nível",
      },
    },
    sessionType: {
      title: "Tipo de sessão",
      simple: "Simples",
      worktree: "Árvore de trabalho",
      comingSoon: "Em breve",
    },
    profileAvailability: {
      requiresAgent: ({ agent }: { agent: string }) => `Requer ${agent}`,
      cliNotDetected: ({ cli }: { cli: string }) =>
        `CLI do ${cli} não detectado`,
    },
    profileSelection: {
      workspaceDefault: "Padrão do workspace",
    },
    cliBanners: {
      cliNotDetectedTitle: ({ cli }: { cli: string }) =>
        `CLI do ${cli} não detectado`,
      dontShowFor: "Não mostrar este aviso para",
      thisMachine: "esta máquina",
      anyMachine: "qualquer máquina",
      installCommand: ({ command }: { command: string }) =>
        `Instalar: ${command} •`,
      installCliIfAvailable: ({ cli }: { cli: string }) =>
        `Instale o CLI do ${cli} se disponível •`,
      viewInstallationGuide: "Ver guia de instalação →",
      viewGeminiDocs: "Ver docs do Gemini →",
    },
    worktree: {
      creating: ({ name }: { name: string }) => `Criando worktree '${name}'...`,
      notGitRepo: "Worktrees requerem um repositório git",
      failed: ({ error }: { error: string }) =>
        `Falha ao criar worktree: ${error}`,
      success: "Worktree criado com sucesso",
      createTitle: "Novo worktree a partir de uma branch",
      backToRoot: "Worktrees",
      searchPlaceholder: "Procurar worktrees",
      searchBranchPlaceholder: "Procurar branches",
      sections: {
        localBranches: "BRANCHES LOCAIS",
        remoteBranches: "BRANCHES REMOTAS",
      },
      statusPill: {
        clean: "limpo",
        idle: "inativo",
        // FR4-10: StatusPill renders the count separately; suffix-only.
        changesSuffix: ({ count }: { count: number }) =>
          count === 1 ? "alteração" : "alterações",
      },
      branchRow: {
        reuseLabel: "Tem worktree",
        reuseSubtitle: ({ path }: { path: string }) => path,
      },
      nameStep: {
        title: "Nomeie seu worktree",
        backLabel: "Ramos",
        placeholder: "Nomeie este worktree",
        emptyHint: "Este será o nome do novo branch e do worktree.",
        suggestedSectionTitle: "Sugerido",
        suggestedSubtitle: "Usar o nome gerado",
        useSuggested: ({ name }: { name: string }) => `Usar nome sugerido: ${name}`,
        createNamed: ({ name }: { name: string }) => `Criar worktree: ${name}`,
        customHint: "Ou digite um nome acima para um worktree personalizado",
        hints: {
          create: "criar",
          back: "voltar",
        },
      },
      reuseOrCreate: {
        title: "O branch já tem um worktree",
        useExisting: "Usar worktree existente",
        createNew: "Criar novo worktree a partir deste branch",
        createNewSubtitle: "Ramifica num novo worktree nomeado",
      },
      hints: {
        navigate: "navegar",
        select: "selecionar",
        back: "voltar",
      },
    },
    resume: {
      title: "Retomar sessão",
      optional: "Retomar: Opcional",
      chipOptional: ({ agent }: { agent: string }) => `Retomar sessão do ${agent}`,
      pickerTitle: "Retomar sessão",
      subtitle: ({ agent }: { agent: string }) =>
        `Cole um ID de sessão do ${agent} para retomar`,
      placeholder: ({ agent }: { agent: string }) =>
        `Cole o ID de sessão do ${agent}…`,
      browse: "Explorar sessões",
      paste: "Colar",
      save: "Salvar",
      clearAndRemove: "Limpar",
      helpText:
        "Você pode encontrar os IDs de sessão na tela de informações da sessão.",
      cannotApplyBody:
        "Este ID de retomada não pode ser aplicado agora. O Happier iniciará uma nova sessão em vez disso.",
    },
    codexResumeBanner: {
      title: "Servidor de retomada do Codex",
      updateAvailable: "Atualização disponível",
      systemCodexVersion: ({ version }: { version: string }) =>
        `Codex do sistema: ${version}`,
      resumeServerVersion: ({ version }: { version: string }) =>
        `Servidor do Codex resume: ${version}`,
      notInstalled: "não instalado",
      latestVersion: ({ version }: { version: string }) =>
        `(mais recente ${version})`,
      registryCheckFailed: ({ error }: { error: string }) =>
        `Falha na verificação do registro: ${error}`,
      install: "Instalar",
      update: "Atualizar",
      reinstall: "Reinstalar",
    },
    codexResumeInstallModal: {
      installTitle: "Instalar o servidor de retomada do Codex?",
      updateTitle: "Atualizar o servidor de retomada do Codex?",
      reinstallTitle: "Reinstalar o servidor de retomada do Codex?",
      description:
        "Isso instala um wrapper experimental de servidor MCP do Codex usado apenas para operações de retomada.",
    },
    codexAcpBanner: {
      title: "Codex ACP",
      install: "Instalar",
      update: "Atualizar",
      reinstall: "Reinstalar",
    },
    codexAcpInstallModal: {
      installTitle: "Instalar Codex ACP?",
      updateTitle: "Atualizar Codex ACP?",
      reinstallTitle: "Reinstalar Codex ACP?",
      description:
        "Isso instala um adaptador ACP experimental em torno do Codex que oferece suporte a carregar/retomar threads.",
    },
        githubCliBanner: {
            title: 'GitHub CLI',
            install: 'Instalar',
            update: 'Atualizar',
            reinstall: 'Reinstalar',
        },
    githubCliInstallModal: {
      installTitle: "Instalar GitHub CLI?",
      updateTitle: "Atualizar GitHub CLI?",
      reinstallTitle: "Reinstalar GitHub CLI?",
      description:
        "Isso instala o GitHub CLI para que o Happier possa usar sua autenticação local do GitHub em fluxos de pull request.",
    },
  },

  sessionHistory: {
    // Used by session history screen
    title: "Histórico de sessões",
    empty: "Nenhuma sessão encontrada",
    today: "Hoje",
    yesterday: "Ontem",
    daysAgo: ({ count }: { count: number }) =>
      `há ${count} ${count === 1 ? "dia" : "dias"}`,
    viewAll: "Ver todas as sessões",
  },

  sessionHandoff: sessionHandoffTranslationExtensions.pt,

  session: {
    inputPlaceholder: "Digite uma mensagem ...",
    transcriptNavigation: {
      title: "Navegar",
      modeAll: "Tudo",
      modePinned: "Fixados",
      entryCount: ({ count }: { count: number }) => `${count} ${count === 1 ? "entrada" : "entradas"}`,
      pinnedCount: ({ count }: { count: number }) => `${count} fixados`,
      emptyPinnedTitle: "Nenhuma mensagem fixada",
      emptyPinnedBody: "Fixe mensagens para manter turnos importantes aqui.",
      emptyAllTitle: "Nenhuma entrada de navegação",
      emptyAllBody: "Turnos do usuário e mensagens fixadas aparecerão aqui.",
      entryA11y: ({ label }: { label: string }) => `Ir para ${label}`,
      entryPinnedA11y: ({ label }: { label: string }) => `Ir para a mensagem fixada: ${label}`,
      fallbackPinnedAssistant: "Mensagem fixada do assistente",
      fallbackPinnedTool: "Mensagem fixada da ferramenta",
      fallbackPinnedMessage: "Mensagem fixada",
      pinMessageA11y: "Fixar mensagem",
      unpinMessageA11y: "Desafixar mensagem",
      pinToolCallA11y: "Fixar chamada de ferramenta",
      unpinToolCallA11y: "Desafixar chamada de ferramenta",
      jumpFailed: "Não foi possível saltar para esta mensagem.",
      emptyPinnedHint: "Passe o cursor sobre uma mensagem e escolha o ícone de fixar para fixá-la.",
      emptyPinnedPrivacy: "As mensagens fixadas são guardadas apenas neste dispositivo.",
      awaitingReply: "A aguardar a resposta",
      replyNotLoaded: "Resposta ainda não carregada",
      loadingBody: "A criar a cronologia desta sessão",
      railScrollUpA11y: "Deslocar a navegação para cima",
      railScrollDownA11y: "Deslocar a navegação para baixo",
    },
    usageLimitRecovery: {
        overloadTitle: "Modelo sobrecarregado",
        overloadWaiting: "Aguardando para tentar novamente.",
        overloadDispatching: "Tentando novamente agora.",
        overloadAwaiting: "Aguardando uma resposta do modelo.",
        overloadStopped: "Tentativas automáticas interrompidas. Você pode tentar novamente.",
        overloadExhausted: "Tentativas automáticas esgotadas. Você pode tentar novamente.",
        overloadOffline: "Reconecte-se à máquina da sessão para verificar as tentativas.",
        stopRetrying: "Parar tentativas",
        overloadCountdown: ({ seconds, attempt }: { seconds: number; attempt: number }) => `Modelo sobrecarregado — nova tentativa em ${seconds} segundos · tentativa ${attempt}`,
        overloadAttempt: ({ attempt }: { attempt: number }) => `Tentativa ${attempt}`,
      title: "Limite de uso atingido",
      readyTitle: "Limite de uso redefinido",
      resetBody: ({ time, duration }: { time: string; duration?: string }) =>
        `Este provedor pede que a sessão espere até ${time}${duration ? ` (${duration})` : ''} antes de continuar.`,
      genericBody: "Este provedor pede que a sessão espere antes de continuar.",
      stoppedBody: "A recuperação automática parou e não tentará novamente sozinha. Tente novamente abaixo.",
      resetCreditBody: ({ count }: { count: number }) =>
        `${count} ${count === 1 ? "redefinição de uso disponível" : "redefinições de uso disponíveis"}.`,
      resetCreditExpiresBody: ({ count, time }: { count: number; time: string }) =>
        `${count} ${count === 1 ? "redefinição de uso disponível" : "redefinições de uso disponíveis"}; a próxima expira ${time}.`,
      readyBody: "Você já pode retomar esta sessão.",
      enableAction: "Retomar quando o limite for redefinido",
      cancelAction: "Parar de esperar",
      checkNowAction: "Verificar limite agora",
      consumeResetCreditAction: "Aplicar redefinição",
      resumeNowAction: "Retomar agora",
      switchFallbackNowAction: "Trocar para alternativa agora",
      switchAccountNowAction: "Trocar conta agora",
      retryTemporaryThrottleAction: "Tentar novamente agora",
      rememberAction: "Sempre aguardar e retomar",
      forgetAction: "Perguntar sempre",
      hideBannerAction: "Ocultar banner de limite de uso",
      showBannerAction: "Mostrar banner de limite de uso",
      statusLimitReached: "Limite atingido",
      statusTemporaryThrottle: "Temporariamente limitado",
      statusReady: "Pronto para retomar",
      statusWaiting: "Aguardando redefinição do limite",
      statusWaitingUntil: ({ time }: { time: string }) => `Aguardando até ${time}`,
      statusWaitingResetUntil: ({ time }: { time: string }) => `Aguardando redefinição da cota (redefine às ${time})`,
      statusAccountRotationPending: "Rotação de conta pendente",
      statusChecking: "Verificando limite",
      statusPaused: "Espera pausada",
      statusExhausted: "Grupo esgotado",
    },
    workState: {
      commandDescription: "Definir ou consultar o objetivo da sessão",
      unsupportedTitle: "Objetivo indisponível",
      unsupportedMessage:
        "Este backend ainda não oferece suporte a objetivos de sessão editáveis.",
      notReadyTitle: "Os controles do objetivo ainda não estão prontos",
      notReadyMessage:
        "Esta sessão ainda está iniciando. Tente definir o objetivo novamente em instantes.",
      noCurrentGoalTitle: "Nenhum objetivo para atualizar",
      noCurrentGoalMessage:
        "Defina um objetivo antes de pausá-lo ou retomá-lo.",
      dirtyCloseTitle: "Descartar edições do objetivo?",
      dirtyCloseBody: "As alterações não salvas do objetivo serão perdidas.",
      emptyPlaceholder: "Ainda não há nada aqui",
      badge: {
        goal: ({ title }: { title: string }) => `Objetivo: ${title}`,
        goalPaused: "Objetivo pausado",
        goalBlocked: "Objetivo bloqueado",
        goalBudgetLimited: "Objetivo limitado pelo orçamento",
        goalComplete: "Objetivo concluído",
        item: ({ title }: { title: string }) => title,
      },
      group: {
        active: "Ativo",
        pending: "Pendente",
        blockedPaused: "Bloqueado ou pausado",
        done: "Concluído ou cancelado",
      },
    activity: {
        sectionTitle: "Em execução agora",
        openFullRoster: "Abrir todos os agentes",
    },
    workflow: {
        join: ({ left, right }: { left: string; right: string }) => `${left} · ${right}`,
    },
      goal: {
        title: "Objetivo",
        placeholder: "Em que esta sessão deve se concentrar?",
        set: "Definir objetivo",
        setTitle: "Defina um objetivo",
        setSubtitle: "Dê um foco a esta sessão para o agente se manter no rumo.",
        addBudget: "+ Adicionar um limite de orçamento (opcional)",
        removeBudget: "Remover orçamento",
        noUsageYet: "Ainda sem uso",
        tokensSuffix: ({ count }: { count: string }) => `${count} tokens`,
        pause: "Pausar",
        resume: "Retomar",
        clear: "Limpar",
        clearTitle: "Limpar objetivo?",
        clearBody: "Isso remove o objetivo editável desta sessão.",
        statusActive: "Ativo",
        statusPaused: "Pausado",
        statusComplete: "Concluído",
        statusBudgetLimited: "Limitado pelo orçamento",
        budgetReachedBody: "Esta meta atingiu o orçamento de tokens. Remova o orçamento para continuar.",
        removeBudgetAndResume: "Remover orçamento e continuar",
        statusInterrupted: "Interrompido",
        tokenBudget: "Orçamento de tokens",
        budgetProgress: ({ used, budget }: { used: string; budget: string }) => `${used} / ${budget}`,
        budgetCaption: ({ budget }: { budget: string }) => `de ${budget} de orçamento`,
        budgetPlaceholder: "Limite de tokens",
        invalidBudget: "Informe um orçamento de tokens positivo.",
        pending: "Definindo objetivo…",
        stillWaiting: "Ainda aguardando confirmação…",
        accessibilityCurrent: ({ objective }: { objective: string }) => `Objetivo atual: ${objective}`,
        errorUnsupportedResponse: "Resposta incompatível do RPC da sessão",
        errorUnknown: "Erro desconhecido",
        errorCannotResume: "Não é possível retomar a sessão para atualizar o objetivo nativo",
      },
    },
    rightPanel: {
      tabs: {
        git: "Git",
      },
    },
    toolCalls: "Chamadas de ferramenta",
    toolCallsCollapsedPreviewMore: ({ count }: { count: number }) => `+${count} mais…`,
    agentContinuation: {
      currentAgentAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. A executar esta sessão.`,
      currentAgentLastUsedAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Usado pela última vez nesta sessão.`,
      currentAgentLastReportedAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Último reportado para esta sessão.`,
      armedAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Selecionado para a sua próxima mensagem.`,
      detailTitle: ({ agent }: { agent: string }) => `Continuar com ${agent}`,
      sendLabel: ({ agent }: { agent: string }) => `Continuar com ${agent}`,
      detailDescription: 'A sua conversa recente mantém-se como texto; as imagens e os arquivos não. Nada é enviado até à próxima mensagem.',
      detailDescriptionEmpty: 'Ainda não há conversa para manter. Nada é enviado até à próxima mensagem.',
      announcement: ({ agent }: { agent: string }) => `${agent} selecionado para a próxima mensagem. Nada foi enviado.`,
      dividerTitle: ({ from: from_, to }: { from: string; to: string }) => `Esta sessão continuou de ${from_} para ${to}`,
      handedOver: {
          open: "Mostrar o contexto transferido aqui",
          title: "Contexto transferido",
          reconstructed: "Reconstruído agora a partir da transcrição desta sessão, não guardado na altura — por isso pode diferir do que foi enviado. O que o Agente anterior acompanhava, e o registo dele, não podem ser reconstruídos, por isso ficam de fora.",
          loading: "A reconstruir…",
          empty: "Nada foi transferido. Não havia conversa anterior para reproduzir.",
          unavailableOperation: "Atualize ou reconecte a CLI nesta máquina para reconstruir isto.",
          notRebuildable: "Foi transferido contexto aqui, mas a transcrição desta sessão já não o contém, por isso não pode ser reconstruído.",
          unavailableSource: "O Happier não conseguiu ler a transcrição desta sessão, por isso não pode reconstruir isto.",
          unreachable: "O Happier não conseguiu contactar a máquina que aloja esta sessão.",
          retryAction: "Tentar novamente",
          jumpAction: "Ir para a última mensagem incluída",
      },
      checking: "Verificando disponibilidade…",
      unavailable: {
        unsupportedSession: ({ agent }: { agent: string }) => `Esta sessão não pode continuar com ${agent}.`,
        updateCli: "Atualize a CLI nesta máquina para trocar de agente.",
        updateOrReconnect: "Atualize ou volte a ligar a CLI para trocar de agente.",
        targetNotProven: ({ agent }: { agent: string }) => `Ainda não é possível trocar para ${agent}.`,
        targetUnavailable: ({ agent }: { agent: string }) => `${agent} não está disponível nesta máquina.`,
      },
      transition: {
        rejected: {
          unsupportedOperation: 'Esta sessão não suporta a troca de agente. Nada foi enviado.',
          forbidden: 'Você não tem permissão para trocar o agente desta sessão. Nada foi enviado.',
          sameTarget: ({ agent }: { agent: string }) => `Esta sessão já roda com ${agent}. Nada foi enviado.`,
          staleSelection: 'A sessão mudou enquanto você escolhia. Nada foi enviado — tente de novo.',
          targetUnavailable: ({ agent }: { agent: string }) => `${agent} não está disponível nesta máquina. Nada foi enviado.`,
          sourceNotIdle: ({ agent }: { agent: string }) => `${agent} ainda está trabalhando. Nada foi enviado — tente quando terminar.`,
          sourceStopFailed: ({ agent }: { agent: string }) => `Não foi possível parar ${agent}, então nada mudou. Nada foi enviado.`,
          connectedAccountUnsupported: ({ agent }: { agent: string }) => `Essa conta não pode ser usada com ${agent}. Nada foi enviado — escolha outra conta e tente novamente.`,
          connectedAccountMissing: ({ account }: { account: string }) => `A conta selecionada “${account}” não existe mais. A troca não foi iniciada e a sessão atual permanece a mesma. Escolha outra conta e tente novamente.`,
        },
        conflictingDestination: ({ agent }: { agent: string }) => `Nada foi enviado. Esta mensagem já tem outro destino, então não pode também trocar esta sessão para ${agent}. Remova um dos dois e envie de novo.`,
        sourceStopped: ({ source, agent }: { source: string; agent: string }) => `${source} parou, mas a troca para ${agent} não foi concluída. Sua mensagem não foi enviada.`,
        switched: ({ agent }: { agent: string }) => `Esta sessão agora é ${agent}, mas sua mensagem não foi enviada. Envie de novo.`,
        /** Compact status for the collapsed composer banner badge. */
        badgeLabel: 'Troca de Agente',
        /** Delegates to the Session’s existing resume owner; never a second start path. */
        resumeAction: 'Retomar sessão',
        unknown: 'O Happier não conseguiu confirmar o que aconteceu. Verifique esta sessão antes de enviar de novo.',
      },
    },
    sourceContext: {
        chipLabel: ({ session }: { session: string }) => `De ${session}`,
        unknownSession: "outra sessão",
        detailTitle: "Continuando de outra sessão",
        detailBodyLatest: ({ session }: { session: string }) => `A conversa de ${session} será levada como contexto desta nova sessão.`,
        detailBodyAtMessage: ({ session }: { session: string }) => `A conversa de ${session}, até a mensagem escolhida, será levada como contexto desta nova sessão.`,
        carriedOver: "A conversa será levada junto",
        removeAction: "Remover",
        removeA11y: "Remover a conversa de origem",
        keepAction: "Manter",
        serverMismatch: "Essa conversa está em outro servidor Happier. Volte para ele ou remova a conversa de origem para começar do zero.",
    },
    forking: {
      dividerTitle: "Derivado de um contexto anterior",
      dividerTitleWithParent: ({ parent }: { parent: string }) => `Derivado de ${parent}`,
      dividerSubtitle: "Contexto anterior (somente leitura)",
      openParent: "Abrir",
      openParentA11y: "Abrir sessão pai",
      forkFromMessageA11y: "Derivar desta mensagem",
      strategy: {
          title: "Derivar esta sessão",
          subtitleLatest: "Crie uma ramificação a partir de onde esta conversa está agora.",
          subtitleFromMessage: "Crie uma ramificação a partir deste ponto da conversa.",
          recommended: "Recomendado",
          native: {
              title: "Derivação nativa",
              subtitle: "O agente deriva a própria conversa. O mais fiel ao original.",
          },
          replay: {
              title: "Derivação com Replay",
              subtitle: "O Happier reproduz a conversa até aqui como contexto da nova sessão.",
          },
          configure: {
              title: "Configurar uma nova sessão",
              subtitle: "Escolha outro agente, modelo, máquina ou pasta e leve esta conversa junto.",
          },
          unavailable: {
              nativeAgent: "Este agente não pode derivar a própria conversa.",
              nativeFromMessage: "Este agente pode derivar a conversa inteira, mas não a partir de uma mensagem anterior.",
              replayOff: "O Replay está desativado nas Configurações.",
              replaySettingsAction: "Configurações do Replay",
          },
          progress: {
              creatingNative: "Criando a derivação nativa…",
              creatingReplay: "Criando a derivação com Replay…",
              opening: "Abrindo sua derivação…",
              stalledTitle: "Sua derivação foi criada",
              stalledBody: "Ela ainda não apareceu aqui. Tente abri-la de novo.",
              openAction: "Abrir derivação",
          },
          unknown: {
              title: "O Happier não conseguiu confirmar a derivação",
              body: "A solicitação foi enviada, então uma derivação pode já existir. Verifique em vez de derivar de novo, porque uma segunda tentativa pode criar uma duplicata.",
              checkAction: "Procurar derivação",
              checking: "Procurando sua derivação…",
              noneFound: "Nenhuma derivação correspondente ainda. Ela pode estar iniciando, então você pode verificar de novo.",
              ambiguous: "Apareceu mais de uma derivação correspondente. Abra sua lista de sessões para escolher a certa.",
          },
          failure: {
              updateRequired: "Atualize ou reconecte o CLI nesta máquina para derivar esta sessão.",
              generic: "O Happier não conseguiu criar a derivação.",
          },
      },
	    },
	    transcriptGap: {
	      earlierMessages: "Mensagens anteriores",
	      laterMessages: "Mensagens posteriores",
	    },
	    rollback: {
	      latestTurnA11y: 'Reverter o ultimo turno',
	      beforeUserMessageA11y: 'Reverter para antes desta mensagem',
	    },
	    resuming: "Retomando...",
	    resumeFailed: "Falha ao retomar a sessão",
        pendingActivation: {
            waiting_offline: { title: 'Mensagem na fila para esta máquina', body: 'Ela será processada quando esta máquina e o daemon voltarem a ficar online.' },
            waiting: { title: 'Aguardando retomada', body: 'Sua mensagem está segura na fila enquanto o daemon retoma esta sessão.' },
            failed: { title: 'Não foi possível retomar a sessão', body: 'Sua mensagem continua segura na fila. Tente novamente quando quiser.' },
            queued: { title: 'Mensagem na fila', body: 'Esta sessão inativa tem uma mensagem na fila. Retome-a quando quiser.' },
            queued_offline: { title: 'Mensagem aguardando retomada manual', body: 'Ela ficará na fila até você retomar esta sessão.' },
            actions: { retry: 'Tentar novamente', resume: 'Retomar', process_when_online: 'Processar quando online', keepQueued: 'Manter na fila', autoResumeOptions: 'Opções de retomada automática' },
        },
        composerBanners: {
            showBannerAction: 'Mostrar aviso',
            hideBannerAction: 'Ocultar aviso',
	    },
	    runnerRestartBackgroundWork: {
	        title: 'Há trabalho em segundo plano em execução',
	        body: ({ count }: { count: number }) => `Há trabalho em segundo plano em execução (${count}). Reiniciar irá interrompê-lo.`,
	        confirmAction: 'Parar e reiniciar',
	    },
	    staleRunner: {
	      title: "A sessão ainda está em uma CLI antiga",
	      body: "Reinicie o runner desta sessão para continuar na CLI atualizada do daemon. A sessão do Happier permanece a mesma.",
	      busyBody: "O runner da sessão está ocupado. Tente novamente quando a atividade atual terminar.",
	      failureBody: "O Happier não conseguiu reiniciar este runner de sessão. Tente novamente depois que a sessão atualizar.",
	      identityChangedBody: "O runner da sessão mudou enquanto o reinício era solicitado. Atualize a sessão e tente novamente.",
	      ineligibleBody: "Este runner de sessão não está mais qualificado para um reinício planejado.",
	      unsupportedBody: "Este daemon ainda não expõe a operação de reinício do runner de sessão.",
	      versionUnknownBody: "O Happier ainda não consegue confirmar qual versão da CLI este runner está usando.",
	      restartAction: "Reiniciar runner",
	      restartPendingAction: "Reiniciando...",
	      statusBadge: "CLI antiga",
	      showBannerAction: "Mostrar aviso de CLI antiga",
	      hideBannerAction: "Ocultar aviso de CLI antiga",
	      errorTitle: "Reinício do runner indisponível",
	      errorBody: "O daemon não conseguiu reiniciar este runner de sessão. A sessão ainda está disponível.",
	    },
	    mcpRestartRequired: {
	        title: "Reinicie para aplicar as alterações de MCP",
	        body: "Os servidores MCP são aplicados quando uma sessão inicia. Reinicie este runner para usar a seleção atualizada.",
	        failureBody: "O Happier não conseguiu reiniciar este runner. Sua seleção de MCP foi salva e será aplicada na próxima inicialização.",
	        restartAction: "Reiniciar sessão",
	        restartPendingAction: "Reiniciando…",
	        badgeLabel: "Alterações de MCP",
	        showBannerAction: "Mostrar aviso de reinício de MCP",
	        hideBannerAction: "Ocultar aviso de reinício de MCP",
	        errorTitle: "Reinício da sessão indisponível",
	        errorBody: "Não foi possível reiniciar o runner. Sua seleção de MCP foi salva e será aplicada na próxima inicialização da sessão.",
	    },
	    invalidLinkTitle: "Link de sessão inválido",
	    invalidLinkDescription: "O link da sessão está ausente ou é inválido. Verifique a URL e tente novamente.",
	    resumeSupportNoteChecking:
	      "Nota: o Happier ainda está verificando se esta máquina pode retomar a sessão do provedor.",
	    resumeSupportNoteUnverified:
	      "Nota: o Happier não conseguiu verificar o suporte de retomada para esta máquina.",
    resumeSupportDetails: {
      cliNotDetected: "CLI não detectado na máquina.",
      capabilityProbeFailed: "Falha na verificação de capacidades.",
      acpProbeFailed: "Falha na verificação ACP.",
      loadSessionFalse: "O agente não oferece suporte para carregar sessões.",
    },
    inactiveResumable: "Inativa (retomável)",
    inactiveMachineOffline: "Inativa (máquina offline)",
    inactiveNotResumable: "Inativa",
    inactiveNotResumableNoticeTitle: "Esta sessão não pode ser retomada",
    inactiveNotResumableNoticeBody: ({ provider }: { provider: string }) =>
      `Esta sessão terminou e não pode ser retomada porque ${provider} não oferece suporte para restaurar o contexto aqui. Inicie uma nova sessão para continuar.`,
    machineOfflineNoticeTitle: "A máquina está offline",
    machineOfflineNoticeBody: ({ machine }: { machine: string }) =>
      `“${machine}” está offline. Você pode colocar uma mensagem na fila agora; o Happier continuará quando a máquina voltar a ficar online.`,
      machineOfflineCannotResume:
        "A máquina está offline. Traga-a de volta online para retomar esta sessão.",
        openRuns: "Abrir execuções da sessão",
        openAutomations: "Abrir automações da sessão",
        openSubagents: ({ count }: { count: number }) => (count > 0 ? `Abrir agentes (${count})` : 'Abrir agentes'),
        openTranscriptNavigation: "Abrir navegação da transcrição",
        participants: {
          to: 'Para',
          lead: 'Principal',
          sendToTitle: 'Enviar para',
          broadcast: ({ teamId }: { teamId: string }) => `Broadcast: ${teamId}`,
          executionRun: ({ runId }: { runId: string }) => `Execução ${runId}`,
          cardTo: ({ label }: { label: string }) => `Para: ${label}`,
          unsupportedAttachmentsOrReviewComments: 'Enviar para um destinatário ainda não suporta anexos nem comentários de revisão.',
        },
        // Agent-activity row vocabulary. Status is rendered as a translated word, never as a raw
        // enum, so colour is never the only carrier of an abnormal state.
        agentActivity: {
            composer: {
                workflowsWithAgents: ({ workflows, agents }: { workflows: number; agents: number }) =>
                    `${workflows} ${workflows === 1 ? 'fluxo de trabalho' : 'fluxos de trabalho'}, ${agents} ${agents === 1 ? 'agente' : 'agentes'}`,
                workflowsRunning: ({ count }: { count: number }) => (count === 1 ? '1 fluxo de trabalho em execução' : `${count} fluxos de trabalho em execução`),
                subagentsWorking: ({ count }: { count: number }) => (count === 1 ? '1 subagente trabalhando' : `${count} subagentes trabalhando`),
                backgroundTasksRunning: ({ count }: { count: number }) => (count === 1 ? '1 comando em segundo plano em execução' : `${count} comandos em segundo plano em execução`),
            },
          untitled: "Agente sem nome",
          screenTitle: "Agentes",
          transcriptScreenTitle: "Transcrição do agente",
          menuTitle: "Ações do agente",
          row: {
            a11yLabel: ({ title, status }: { title: string; status: string }) => `${title}, ${status}`,
              expand: ({ title }: { title: string }) => `Mostrar a atividade recente de ${title}`,
              collapse: ({ title }: { title: string }) => `Ocultar a atividade recente de ${title}`,
          },
          staleness: {
            quiet: "Sem atualizações recentes",
            stale: ({ minutes }: { minutes: number }) => `Sem atualizações há mais de ${minutes} min`,
          },
          sessionNotice: {
            stopped: "Esta sessão parou — o que continua visível pode já não estar em execução.",
            stoppedAuth: "Esta sessão parou porque a autenticação expirou — o que continua visível pode já não estar em execução.",
            unobserved: "Esta sessão já não está a ser observada — o que continua visível pode já não estar em execução.",
          },
          backgroundTask: {
              title: "Comando em segundo plano",
              statusWithDuration: ({ status, duration }: { status: string; duration: string }) => `${status} · ${duration}`,
              openCommand: "Abrir o comando na transcrição",
          },
          preview: {
              openDetails: 'Abrir detalhes',
              empty: 'Ainda não há nada registado',
          },
          status: {
            queued: "Na fila",
            starting: "Iniciando",
            running: "Em execução",
            waiting: "Aguardando aprovação",
            blocked: "Bloqueado",
            succeeded: "Concluído",
            failed: "Falhou",
            timedOut: "Tempo esgotado",
            cancelled: "Cancelado",
            unknown: "Desconhecido",
          },
          time: {
            staleA11y: ({ duration }: { duration: string }) => `${duration} decorridos, sem atualizações recentes`,
            hoursMinutes: ({ hours, minutes }: { hours: number; minutes: string }) => `${hours} h ${minutes} min`,
            elapsedA11y: ({ duration }: { duration: string }) => `Em execução há ${duration}`,
            totalA11y: ({ duration }: { duration: string }) => `Levou ${duration}`,
          },
          action: {
            openFull: "Abrir visão completa",
            openAdvanced: "Detalhes avançados",
            send: "Enviar mensagem",
            stop: "Parar",
            delete: "Excluir",
            deleteConfirmTitle: "Excluir este agente?",
            deleteConfirmMessage: ({ title }: { title: string }) => `${title} será removido desta sessão.`,
            deleteConfirmAction: "Excluir",
            deleteTeam: "Excluir equipe",
            deleteTeamConfirmTitle: "Excluir esta equipe?",
            deleteTeamConfirmMessage: "Todos os colegas desta equipe serão encerrados. Não é possível desfazer.",
            deleteTeamConfirmAction: "Excluir equipe",
          },
          section: {
            working: "Em andamento",
            finished: "Concluídos",
          },
          list: {
            showAllFinished: ({ count }: { count: number }) => `Ver todos (${count})`,
          },
          empty: {
            firstUseTitle: "Seus agentes vão aparecer aqui",
            firstUseSubtitle: "Inicie um e acompanhe o que ele está fazendo, quanto tempo levou e o momento em que precisa de você.",
          },
        },
        subagents: {
          messages: {
            teamLabel: ({ teamId }: { teamId: string }) => `Team: ${teamId}`,
            memberLabel: ({ memberLabel, teamId }: { memberLabel: string; teamId: string }) =>
              `${memberLabel} · ${teamId}`,
            launch: {
              createTeamTitle: "Criar equipe",
              createMemberTitle: "Iniciar colega de equipe",
            },
            command: {
              deleteTeamTitle: "Excluir equipe",
              deleteMemberTitle: "Desligar colega de equipe",
            },
          },
                    panel: {
            title: "Agentes",
            active: "Ativos",
            recent: "Recentes",
            emptyActive: "Nenhum agente ativo.",
            emptyRecent: "Ainda não há agentes recentes.",
            tabWithRunningCount: ({ count }: { count: number }) => `Agentes, ${count} em execução`,
            openFull: "Abrir visualização completa",
            openAdvancedRun: "Detalhes da execução",
            send: "Enviar mensagem",
            delete: "Excluir",
            launchSectionTitle: "Iniciar",
            launchSectionSubtitle: "Inicie novos agentes e execuções a partir desta sessão.",
            sectionCount: ({ count }: { count: number }) => `${count}`,
            groupCount: ({ count }: { count: number }) => `${count} agentes`,
            launchExecutionRunsTitle: "Iniciar execuções",
            launchExecutionRunsSubtitle: "Abra o iniciador de execuções com predefinições de revisão, plano ou delegação.",
            launchExecutionRunsAdvanced: "Avançado…",
            launchClaudeTeamsTitle: "Iniciar equipes Claude",
            launchClaudeTeamsSubtitle: "Crie uma equipe ou inicie um colega com comandos estruturados de equipes Claude.",
            teamIdLabel: "ID da equipe",
            teamIdPlaceholder: "id-da-equipe",
            teamDescriptionPlaceholder: "Pelo que esta equipe é responsável?",
            launchClaudeTeamA11y: "Criar equipe Claude",
            launchClaudeTeamAction: "Criar equipe",
            teammateTeamIdLabel: "Equipe do colega",
            teammateLabelPlaceholder: "Rótulo do colega",
            teammateInstructionsPlaceholder: "O que este colega deve fazer?",
            launchTeammateA11y: "Iniciar colega",
            launchTeammateAction: "Iniciar colega",
            typeFact: ({ value }: { value: string }) => `Tipo: ${value}`,
            nativeTypeFact: ({ value }: { value: string }) => `Tipo nativo: ${value}`,
            modelFact: ({ value }: { value: string }) => `Modelo: ${value}`,
            agentIdFact: ({ value }: { value: string }) => `ID do agente: ${value}`,
            durationFact: ({ value }: { value: string }) => `Duração: ${value}`,
            providerFact: ({ value }: { value: string }) => `Provedor: ${value}`,
            backendFact: ({ value }: { value: string }) => `Backend: ${value}`,
            intentFact: ({ value }: { value: string }) => `Intenção: ${value}`,
            errors: {
              teamIdRequired: "Informe primeiro um ID de equipe.",
              memberTeamIdRequired: "Informe primeiro o ID da equipe do colega.",
              memberLabelRequired: "Informe primeiro um rótulo para o colega.",
              memberInstructionsRequired: "Informe primeiro as instruções do colega.",
            },
          },
          details: {
            unavailable: "Esta transcrição do agente não está mais disponível.",
          },
          kind: {
            execution_run: "Execução",
            agent_team_member: "Agente de equipe",
            subagent_sidechain: "Subagente",
          },
          intent: {
            review: "Revisão",
            plan: "Plano",
            delegate: "Delegação",
          },
        },
        actionMenu: {
          openA11y: "Abrir ações da sessão",
        },
      detailsPanel: {
        emptyHint: "Abra um arquivo ou diff no painel direito.",
        unsupportedTab: "Aba de detalhes não suportada.",
        transcriptFromOtherSession: "Esta transcrição pertence a outra sessão.",
        closeA11y: "Fechar detalhes",
          openRightSidebarA11y: "Abrir barra lateral direita",
          closeRightSidebarA11y: "Fechar barra lateral direita",
          openTabA11y: ({ title }: { title: string }) => `Abrir aba ${title}`,
          pinTabA11y: "Fixar aba",
          unpinTabA11y: "Desafixar aba",
          pinnedTabA11y: "Aba fixada",
          closeTabA11y: "Fechar aba",
          enterFocusModeA11y: "Entrar no modo de foco do painel",
          exitFocusModeA11y: "Sair do modo de foco do painel",
      },
  
      actionsDraft: {
        noInputHints: "Esta ação não tem dicas de entrada.",
        validation: {
          requiredField: ({ field }: { field: string }) =>
            `${field} é obrigatório.`,
        },
      },

    planOutput: {
      title: "Plano",
      recommendedBackend: "Backend recomendado",
      risks: "Riscos",
      milestones: "Marcos",
      adoptPlan: "Adotar plano",
      sending: "Enviando…",
      failedToAdopt: "Falha ao adotar o plano",
      a11y: {
        adoptPlan: "Adotar plano",
      },
    },

    reviewFindings: {
      title: ({ count }: { count: number }) => `Achados de revisão (${count})`,
      questionsTitle: "Perguntas do revisor",
      assumptionsTitle: "Suposições",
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
        untriaged: "Pendente",
        accept: "Implementar correção",
        reject: "Ignorar",
        defer: "Decidir depois",
        needsRefinement: "Pedir esclarecimento",
      },
      refinementPlaceholder: "O que precisa de esclarecimento?",
      actions: {
        applyTriage: "Aplicar ações da revisão",
        applying: "Aplicando…",
        askReviewer: "Perguntar ao revisor",
        answerQuestion: "Responder ao revisor",
        applyAcceptedFindings: "Implementar correções selecionadas",
        sendFollowUp: "Enviar acompanhamento",
        sending: "Enviando…",
      },
      errors: {
        applyTriageFailed: "Falha ao aplicar as ações da revisão.",
        followUpFailed: "Falha ao enviar o acompanhamento da revisão.",
        applyAcceptedFailed: "Falha ao enviar as correções selecionadas.",
      },
    },

      pendingMessages: {
        title: "Mensagens pendentes",
        indicator: ({ count }: { count: number }) => `Pendentes (${count})`,
        badgeLabel: ({ count }: { count: number }) =>
          count > 0 ? `Pendentes (+${count})` : "Pendentes",
        deliveryStatus: {
          blocked: "Bloqueada",
          deliveryUncertain: 'Estado de entrega incerto',
          delivering: "Entregando",
          queuedInClaude: "Na fila no Claude",
          queued: 'Na fila',
          sending: 'Enviando…',
          sendFailed: 'Não enviado',
          waitingForTurn: 'Aguardando',
        },
        deliveryBlockedReasons: {
          terminalComposerDraft: "Um rascunho no terminal está bloqueando a entrega",
          runtimeConfigBlocked: "As configuracoes de runtime estao bloqueando a entrega",
          unsupportedAction: "Esta mensagem usa uma ação de entrega não compatível",
          providerUnavailableBeforeAcceptance: "O provedor está temporariamente indisponível",
          ambiguousTerminalDelivery: "O estado da entrega é ambíguo",
          terminalHostUnreachable: "O host do terminal está inacessível",
          runtimeDisposedBeforeDelivery: "O runtime foi fechado antes da entrega",
          invalidPromptText: "O texto da mensagem não pode ser entregue",
          manualUserHandled: "Marcada como tratada",
          attemptExpiredBeforeWrite: "A tentativa de entrega expirou antes da escrita",
          providerRejectedBeforeAcceptance: "O provedor rejeitou a mensagem",
          steeringUnavailable: "Não é possível direcionar o turno ativo",
          payloadTooLarge: "A mensagem é grande demais",
          unknown: "O estado da entrega precisa de revisão",
        },
	        empty: "Nenhuma mensagem pendente.",
	        decryptFailed: "Não foi possível descriptografar esta mensagem pendente.",
	        sendFailedNotice: 'Mensagem não enviada. Verifique sua conexão e tente novamente.',
	        waitingForTurnNotice: ({ minutes }: { minutes: number }) =>
	            minutes > 0
	                ? `Aguardando a tarefa atual terminar · em execução há ${minutes} min`
	                : 'Aguardando a tarefa atual terminar',
	        waitingForPredecessorNotice: 'Aguardando uma mensagem pendente anterior',
	        waitingForRuntimeActivityNotice: 'Aguardando o fim da atividade do runtime',
	        runtimeActivityUnknownNotice: 'Aguardando o estado de atividade do runtime',
	        waitingForRuntimeNotice: 'Aguardando o runtime se reconectar',
	        steerUnavailableWaitingForTurnNotice: 'Não é possível inserir neste turno agora · será enviada quando terminar',
	        nonSteerableNotice: "O turno atual não pode aceitar inserção após esta mudança de modo. Ele será executado depois, ou use Enviar agora para interromper.",
	        steerBlockedTerminalDraftNotice: 'Em espera: um rascunho no compositor do terminal está a bloquear a entrega. Apague-o no terminal ou interrompa o turno.',
	        clearTerminalComposer: {
	          action: "Limpar compositor",
	          confirmTitle: "Limpar o compositor do terminal?",
	          confirmBody: "Isto descarta o texto não enviado que está escrito no terminal. As mensagens em fila poderão continuar depois.",
	          confirmButton: "Limpar compositor",
	        },
	        actions: {
          up: "Para cima",
          down: "Para baixo",
          edit: "Editar",
            viewMore: "Ver mais",
            viewLess: "Ver menos",
          steerNow: "Inserir agora",
          sendNow: "Enviar agora",
          sendNowInterrupt: "Enviar agora (interromper)",
          interruptAndRunNow: "Interromper e executar agora",
          continueWaiting: "Continuar aguardando",
          dismiss: "Descartar",
          sendAsNew: "Enviar como nova",
          retryDelivery: "Tentar novamente",
          retrySend: 'Reenviar',
          markHandled: "Marcar como tratada",
          requeue: "Reenfileirar",
        },
        editPrompt: {
          title: "Editar mensagem pendente",
        },
        removeConfirm: {
          title: "Remover mensagem pendente?",
          body: "Isso excluirá a mensagem pendente.",
        },
        discardConfirm: {
          title: "Descartar mensagem pendente?",
          body: "Isso mantém uma cópia descartada e impede que o Happier entregue esta mensagem pendente.",
        },
        markHandledConfirm: {
          title: "Marcar a mensagem pendente como tratada?",
          body: "Use isso apenas se o provedor já tratou a mensagem ou se você não quer mais que o Happier a entregue.",
        },
        dismissDeliveryConfirm: {
          title: "Descartar a entrega incerta?",
          body: "Isso arquiva a mensagem original sem enviá-la novamente. Se o provedor confirmar a entrega depois, o Happier ainda poderá adicionar a mensagem original à transcrição.",
        },
        sendAsNewConfirm: {
          title: "Enviar esta mensagem como nova?",
          body: "Isso arquiva a entrega incerta e coloca uma nova cópia na fila. O provedor pode já ter recebido a mensagem original, então ela poderá ser tratada duas vezes.",
        },
        sendConfirm: {
          title: "Enviar agora?",
          interruptTitle: "Enviar agora (interromper)?",
          body: "Isso interromperá o turno atual e enviará esta mensagem imediatamente.",
          resumeBody: "Isso retomará a sessão e enviará esta mensagem imediatamente.",
          takenTitle: 'A mensagem já está sendo entregue',
          takenBody: 'O agente pegou esta mensagem antes de poder ser interrompido e continua o trabalho atual. Parar esse trabalho agora?',
        },
        discarded: {
          title: "Mensagens descartadas",
          subtitle:
            "Estas mensagens já não estão na fila. A entrega pode ser incerta; verifique a transcrição antes de enviar novamente.",
          label: "Descartada",
          removeConfirm: {
            title: "Remover mensagem descartada?",
            body: "Isso excluirá a mensagem descartada.",
          },
        },
        errors: {
          updateFailed: "Falha ao atualizar a mensagem pendente",
          deleteFailed: "Falha ao excluir a mensagem pendente",
          discardFailed: "Falha ao descartar a mensagem pendente",
          sendFailed: "Falha ao enviar a mensagem pendente",
          restoreFailed: "Falha ao restaurar a mensagem descartada",
          deleteDiscardedFailed: "Falha ao excluir a mensagem descartada",
          sendDiscardedFailed: "Falha ao enviar a mensagem descartada",
          reorderFailed: "Falha ao reordenar mensagens pendentes",
          retryDeliveryFailed: "Falha ao tentar novamente a entrega pendente",
          actionConflict: "Esta mensagem pendente mudou enquanto a ação era aplicada. Reveja o estado atual e tente novamente.",
          retrySendFailed: 'Falha ao reenviar a mensagem',
          markHandledFailed: "Falha ao marcar a entrega pendente como tratada",
          clearTerminalComposerFailed: "Falha ao limpar o compositor do terminal",
          clearTerminalComposerUnsupported: "Esta sessão não permite limpar o compositor do terminal a partir do Happier.",
          clearTerminalComposerUnsafe: "O compositor do terminal não pode ser limpo com segurança agora.",
        },
      },

      sharing: {
        title: "Compartilhamento",
        directSharing: "Compartilhamento direto",
        addShare: "Compartilhar com um amigo",
      accessLevel: "Nível de acesso",
      shareWith: "Compartilhar com",
      sharedWith: "Compartilhado com",
      noShares: "Não compartilhado",
      viewOnly: "Somente visualizar",
      viewOnlyDescription: "Pode ver a sessão, mas não enviar mensagens.",
      viewOnlyMode: "Somente visualização (sessão compartilhada)",
      noEditPermission: "Você tem acesso somente leitura a esta sessão.",
      canEdit: "Pode editar",
      canEditDescription: "Pode enviar mensagens. O agente as executa no seu computador com o seu acesso, então compartilhe isto apenas com pessoas em quem você confia.",
      canManage: "Pode gerenciar",
      canManageDescription: "Pode gerenciar o compartilhamento.",
      manageSharingDenied:
        "Você não tem permissão para gerenciar as configurações de compartilhamento desta sessão.",
      stopSharing: "Parar de compartilhar",
      stopSharingDescription: "Revoga o acesso direto desta pessoa.",
      recipientMissingKeys:
        "Este usuário ainda não registrou chaves de criptografia.",
      permissionApprovals: "Pode aprovar permissões",
      allowPermissionApprovals: "Permitir aprovar permissões",
      allowPermissionApprovalsDescription:
        "Permite que este usuário aprove solicitações de permissão e execute ferramentas na sua máquina.",
      permissionApprovalsDisabledTitle:
        "A aprovação de permissões está desativada",
      permissionApprovalsDisabledPublic:
        "Links públicos são somente leitura. Não é possível aprovar permissões.",
      permissionApprovalsDisabledReadOnly:
        "Você tem acesso somente leitura a esta sessão.",
      permissionApprovalsDisabledInactive:
        "Esta sessão está inativa. Não é possível aprovar permissões.",
      permissionApprovalsDisabledNotGranted:
        "O proprietário não permitiu que você aprovasse permissões para esta sessão.",
      publicReadOnlyTitle: "Link público (somente leitura)",
      publicReadOnlyBody:
        "Esta sessão é compartilhada por link público. Você pode ver mensagens e saídas das ferramentas, mas não pode interagir nem aprovar permissões.",

      publicLink: "Link público",
      publicLinkActive: "Link público ativo",
      publicLinkDescription:
        "Qualquer pessoa com este link pode ver a sessão anonimamente. Exclua ou gere o link novamente para revogar o acesso de todos.",
      createPublicLink: "Criar link público",
      regeneratePublicLink: "Regenerar link público",
      deletePublicLink: "Excluir link público",
      linkToken: "Token do link",
      tokenNotRecoverable: "Token indisponível",
      tokenNotRecoverableDescription:
        "Por segurança, tokens de link público são armazenados como hash e não podem ser recuperados. Regere o link para criar um novo token.",

      expiresIn: "Expira em",
      expiresOn: "Expira em",
      days7: "7 dias",
      days30: "30 dias",
      never: "Nunca",

      maxUsesLabel: "Máximo de usos",
      unlimited: "Ilimitado",
      uses10: "10 usos",
      uses50: "50 usos",
      usageCount: "Contagem de usos",
      usageCountWithMax: ({ used, max }: { used: number; max: number }) =>
        `${used}/${max} usos`,
      usageCountUnlimited: ({ used }: { used: number }) => `${used} usos`,

      requireConsent: "Exigir consentimento",
      requireConsentDescription:
        "Peça consentimento antes de registrar o acesso.",
      consentRequired: "Consentimento exigido",
      consentDescription:
        "Este link exige seu consentimento para registrar seu IP e agente de usuário.",
      acceptAndView: "Aceitar e visualizar",
      sharedBy: ({ name }: { name: string }) => `Compartilhado por ${name}`,

      shareNotFound: "Link de compartilhamento não encontrado ou expirado",
      failedToDecrypt: "Falha ao descriptografar a sessão",
      noMessages: "Ainda não há mensagens",
      session: "Sessão",
    },
  },

  commandPalette: {
    placeholder: "Digite um comando ou pesquise...",
    noCommandsFound: "Nenhum comando encontrado",
        shortcutsHelpTitle: 'Atalhos de teclado',
        shortcutsHelpBody: ({ shortcuts }: { shortcuts: string }) => `Atalhos ativos:\n${shortcuts}`,
        shortcutsHelpEmpty: 'Nenhum atalho ativo neste dispositivo.',
        shortcutsHelpCommandPalette: 'Abrir paleta de comandos',
        shortcutsHelpHelp: 'Abrir atalhos de teclado',
        shortcutsHelpNewSession: 'Nova sessão',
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
      category: "Mascotes",
      wakeTitle: "Acordar mascote",
      wakeSubtitle: "Mostra a companheira nesta superfície.",
      tuckTitle: "Guardar mascote",
      tuckSubtitle: "Oculta a companheira nesta superfície.",
      resetPositionTitle: "Redefinir posição da mascote",
      resetPositionSubtitle: "Move a companheira de volta ao local padrão.",
      chooseTitle: "Escolher mascote",
      chooseSubtitle: "Abre as configurações de mascotes.",
      refreshCodexTitle: "Atualizar mascotes do Codex",
      refreshCodexSubtitle: "Abre as configurações e detecta mascotes locais do Codex.",
    },
  },

  commandView: {
    completedWithNoOutput: "[Comando concluído sem saída]",
  },

  delegation: {
    output: {
      title: "Delegação",
      deliverablesTitle: "Entregáveis",
    },
  },

  modelPickerOverlay: {
    refreshModelsA11y: "Atualizar modelos",
    loadingModelsA11y: "Carregando modelos…",
    refreshingModelsA11y: "Atualizando modelos…",
    searchPlaceholder: "Pesquisar modelos…",
    customTitle: "Personalizado…",
    effectiveLabel: ({ label }: { label: string }) => `Em uso: ${label}`,
  },

  voiceAssistant: {
    connecting: "Conectando...",
    active: "Assistente de voz ativo",
    connectionError: "Erro de conexão",
    label: "Assistente de voz",
    tapToEnd: "Toque para encerrar",
  },

  voiceSurface: {
    start: "Iniciar",
    stop: "Parar",
    selectSessionToStart: "Selecione uma sessão para iniciar a voz",
    targetSession: "Sessão alvo",
    noTarget: "Nenhuma sessão selecionada",
    clearTarget: "Limpar alvo",
    errors: {
        sendFailed: "Não foi possível enviar sua mensagem para a sessão.",
        sttFailed: "Não foi possível transcrever o que você disse. Tente novamente.",
        sttTimeout: "O reconhecimento de voz excedeu o tempo limite. Verifique sua conexão e tente novamente.",
        sttAuthFailed: "O reconhecimento de voz rejeitou a chave de API. Verifique a chave e suas restrições em Configurações → Voz.",
        sttRateLimited: "O reconhecimento de voz atingiu o limite de solicitações. Aguarde um momento e tente novamente.",
        missingSttBaseUrl: "Defina a URL do servidor de reconhecimento de voz em Configurações → Voz.",
        missingSttApiKey: "Adicione uma chave de API de reconhecimento de voz em Configurações → Voz.",
        recordingStartFailed: "Não foi possível iniciar o microfone. Verifique se nenhum outro app está usando.",
        recordingStopFailed: "Não foi possível concluir a gravação. Tente novamente.",
        deviceSttUnavailable: "O reconhecimento de voz não está disponível neste dispositivo. Escolha outro provedor de reconhecimento de voz em Configurações → Voz.",
        speechPermissionDenied: "O acesso ao microfone ou ao reconhecimento de voz foi negado. Permita nas configurações do dispositivo.",
        deviceSttStartFailed: "Não foi possível iniciar o reconhecimento de voz. Tente novamente.",
        localNeuralSttUnavailable: "O reconhecimento de voz no dispositivo não está disponível nesta versão. Escolha outro provedor de reconhecimento de voz em Configurações → Voz.",
        localNeuralPackNotInstalled: "Baixe o modelo de voz em Configurações → Voz.",
        localNeuralSttStartFailed: "Não foi possível iniciar o reconhecimento de voz no dispositivo. Tente novamente.",
        localNeuralAudioCaptureFailed: "O microfone parou inesperadamente. Tente novamente.",
        ttsFailed: "Não foi possível reproduzir a resposta falada. Verifique a síntese de voz em Configurações → Voz.",
        voiceAgentRequiresFeature: ({ feature }: { feature: string }) => `O modo agente precisa que “${feature}” esteja ativado em Configurações → Recursos.`,
        voiceAgentUnavailable: "O agente de voz não está disponível neste servidor.",
        generic: "A voz encontrou um problema.",
    },
    a11y: {
      teleport: "Teletransportar agente de voz",
      toggleActivity: "Alternar atividade de voz",
      clearActivity: "Limpar atividade de voz",
      bargeIn: "Interromper",
      cancelTurn: "Cancelar resposta",
    },
  },

  voiceActivity: {
    title: "Atividade de voz",
    empty: "Nenhuma atividade de voz ainda.",
    clear: "Limpar",
    format: {
      voiceAgent: "Agente de voz",
      you: "Você",
      assistant: "Assistente",
      assistantStreaming: "Assistente…",
      action: "Ação",
      error: "Erro",
      status: "Estado",
      started: "Iniciado",
      stopped: "Parado",
      errorFallback: "erro",
      eventFallback: "evento",
    },
  },

  devVoiceQa: {
    menuTitle: "Painel de QA de voz",
    menuSubtitle: "Controle o agente de voz real com prompts de texto",
    title: "Painel de QA de voz",
    subtitle: "Inicie o runtime de voz configurado e envie prompts sem usar o microfone.",
    instructions: "Use esta tela para testar o agente de voz local real ou uma sessão do ElevenLabs com prompts de texto determinísticos. Deixe o ID da sessão em branco para usar o destino de voz atual ou a sessão global do agente de voz.",
    configurationTitle: "Configuração",
    configuredProvider: "Provedor configurado",
    qaProvider: "Provedor de QA ativo",
    qaStatus: "Status do QA",
    targetSession: "Sessão de destino atual",
    runtimeSession: "Sessão de runtime ativa",
    inputsTitle: "Entradas",
    sessionIdLabel: "Substituição do ID da sessão",
    sessionIdPlaceholder: "Deixe em branco para usar o destino de voz atual",
    initialContextLabel: "Contexto inicial",
    initialContextPlaceholder: "Contexto opcional enviado quando a sessão de QA é iniciada",
    promptLabel: "Comando",
    promptPlaceholder: "Digite o texto que você quer enviar ao agente de voz",
    contextUpdateLabel: "Atualização de contexto",
    contextUpdatePlaceholder: "Atualização de contexto opcional de acompanhamento",
    actionsTitle: "Ações",
    sendContext: "Enviar contexto",
    usesCurrentProvider: "Este painel sempre usa suas configurações atuais de voz e as integrações reais de runtime.",
    localModeHint: "O QA local exige Local voice com o modo de conversa definido como Agent.",
    elevenLabsHint: "O QA do ElevenLabs exige que o provedor ElevenLabs esteja configurado e que a sessão em tempo real se conecte com sucesso.",
    transcriptTitle: "Transcrição QA",
    transcriptEmpty: "Ainda não há transcrição QA.",
    activityTitle: "Atividade de voz",
    activityEmpty: "Ainda não há atividade de voz capturada para a sessão de QA ativa.",
  },

  server: {
    // Used by Server Configuration screen (app/(app)/server.tsx)
    serverConfiguration: "Configurações do Relay",
    enterServerUrl: "Por favor, insira uma URL do Relay",
    notValidHappyServer: "Não é um Relay Happier válido",
    changeServer: "Alterar Relay",
    continueWithServer: "Continuar com este Relay?",
    resetToDefault: "Redefinir para padrão",
    resetServerDefault: "Redefinir Relay para padrão?",
    validating: "Validando...",
    validatingServer: "Validando Relay...",
    serverReturnedError: "O Relay retornou um erro",
    failedToConnectToServer: "Falha ao conectar com o Relay",
    currentlyUsingCustomServer: "Atualmente usando Relay personalizado",
    customServerUrlLabel: "URL do Relay personalizado",
    advancedFeatureFooter:
      "Este é um recurso avançado. Altere o Relay apenas se souber o que está fazendo. Você precisará sair e entrar novamente após alterar Relays.",
    useThisServer: "Usar este Relay",
    autoConfigHint:
      "Se você está hospedando: configure o Relay primeiro, depois entre (ou crie uma conta) e, por fim, conecte seu terminal.",
    renameServer: "Renomear Relay",
    renameServerPrompt: "Digite um novo nome para este Relay.",
    renameServerGroup: "Renomear grupo de Relays",
    renameServerGroupPrompt: "Digite um novo nome para este grupo de Relays.",
    serverNamePlaceholder: "Nome do Relay",
    cannotRenameCloud: "Você não pode renomear o Relay na nuvem.",
    removeServer: "Remover Relay",
    removeServerConfirm: ({ name }: { name: string }) =>
      `Remover "${name}" dos Relays salvos?`,
    removeServerDisconnectsThisComputer: ({ name }: { name: string }) => `Este computador também vai se desconectar de "${name}", e as sessões de agente rodando aqui para ele vão parar.`,
    removeServerMayDisconnectThisComputer: ({ name }: { name: string }) => `Se este computador estiver conectado a "${name}", ele também vai se desconectar, e as sessões de agente rodando aqui para ele vão parar.`,
    removeServerEndsSessions: ({ count }: { count: number }) => count === 1 ? '1 sessão de agente está rodando aqui agora.' : `${count} sessões de agente estão rodando aqui agora.`,
    removeServerKeepsUserService: ({ name }: { name: string }) => `O serviço em segundo plano deste computador para "${name}" foi configurado fora do Happier, então fica como está.`,
    removeServerDisconnectFailed: 'Este computador não conseguiu se desconectar deste relay, então o relay foi mantido. Tente de novo.',
    removeServerAnywayTitle: 'Remover mesmo assim?',
    removeServerAnywayBody: ({ name }: { name: string }) => `Não foi possível verificar os serviços em segundo plano deste computador, então um serviço para "${name}" pode continuar rodando aqui depois de você removê-lo. Você pode removê-lo depois com a CLI do Happier.`,
    removeServerAnywayConfirm: 'Remover mesmo assim',
    removeServerGroup: "Remover grupo de Relays",
    removeServerGroupConfirm: ({ name }: { name: string }) =>
      `Remover "${name}" dos grupos de Relays salvos?`,
    cannotRemoveCloud: "Você não pode remover o Relay na nuvem.",
    signOutThisServer: "Sair também deste Relay?",
    signOutThisServerPrompt:
      "Foram encontradas credenciais salvas para este Relay neste dispositivo.",
    savedServersTitle: "Relays salvos",
    signedIn: "Conectado",
    signedOut: "Desconectado",
    authStatusUnknown: "Status de autenticação desconhecido",
    switchToServer: "Trocar para este Relay",
    active: "Ativo",
    default: "Padrão",
    addServerTitle: "Adicionar Relay",
    switchForThisTab: "Trocar para esta aba",
    makeDefaultOnDevice: "Definir como padrão neste dispositivo",
    serverNameLabel: "Nome do Relay",
      addAndUse: "Adicionar e usar",
      addTargetsTitle: "Adicionar",
      addServerSubtitle: "Adicionar um novo Relay e trocar para ele",
      notificationAddServerHint: "Este Relay ainda não está salvo neste dispositivo. Adicione-o abaixo para continuar.",
      serverCount: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "Relay", plural: "Relays" })}`,
      useCanonicalServerUrlTitle: "Usar a URL canônica do Relay?",
    useCanonicalServerUrlBody:
      "Este Relay anuncia uma URL canônica que deve funcionar em outros dispositivos. Usar essa URL em vez da que você inseriu?",
    insecureHttpUrlTitle: "URL do Relay insegura",
    insecureHttpUrlBody:
      "Esta URL usa http:// e pode não funcionar no seu telefone ou fora da sua LAN. Use HTTPS se possível. Continuar mesmo assim?",
    signedOutSwitchConfirmTitle: "Você não está conectado",
    signedOutSwitchConfirmBody:
      "Trocar para este Relay e continuar para a tela inicial para que você possa entrar ou criar uma conta?",
    addServerGroupTitle: "Adicionar grupo de Relays",
    addServerGroupSubtitle: "Criar um grupo reutilizável de Relays",
    serverGroupNameLabel: "Nome do grupo",
    serverGroupNamePlaceholder: "Meu grupo de Relays",
    serverGroupServersLabel: "Relés",
    saveServerGroup: "Salvar grupo",
    serverGroupMustHaveServer:
      "Um grupo de Relays deve incluir pelo menos um Relay.",
    relayDrift: {
        bannerDifferentRelayTitle: 'Seu serviço em segundo plano está conectado a outro Relay',
        bannerNeedsAuthTitle: 'Seu serviço em segundo plano precisa entrar neste Relay',
        bannerNeedsAuthDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) =>
            `O app está usando ${activeRelayUrl}, mas o serviço em segundo plano ainda precisa de aprovação ou login.`,
        bannerAccountMismatchTitle: 'Seu serviço em segundo plano está conectado com outra conta',
        bannerAccountMismatchDescription: ({ relay, account, appAccount }: { relay: string; account: string; appAccount: string }) => `Este computador está conectado a ${relay} como ${account}, não como ${appAccount}.`,
        bannerNotConfiguredTitle: 'Seu serviço em segundo plano ainda não está conectado a este Relay',
        bannerNotConfiguredDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) =>
            `O app está usando ${activeRelayUrl}, mas este computador ainda não terminou de conectar o serviço em segundo plano.`,
        bannerNotInstalledTitle: 'Seu serviço em segundo plano não está instalado para este Relay',
        bannerNotInstalledDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) =>
            `O app está usando ${activeRelayUrl}, mas este computador ainda precisa instalar o serviço em segundo plano para isso.`,
        bannerNotRunningTitle: 'Seu serviço em segundo plano está instalado, mas não está em execução',
        bannerNotRunningDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) =>
            `O app está usando ${activeRelayUrl}, mas o serviço em segundo plano está parado e precisa ser iniciado novamente.`,
        repairAction: 'Conectar o serviço em segundo plano a este Relay',
        connectHereAction: 'Conectar este computador aqui',
        connectedElsewhere: ({ relay }: { relay: string }) => `Este computador está conectado a ${relay}.`,
        connectedElsewhereAs: ({ relay, account }: { relay: string; account: string }) => `Este computador está conectado a ${relay} como ${account}.`,
        serviceConnectedElsewhere: ({ relay }: { relay: string }) => `O serviço em segundo plano está conectado a ${relay}.`,
        progressTitle: 'Conectando o serviço em segundo plano a este Relay',
        progressStepPrepare: 'Preparar o serviço em segundo plano',
        progressStepAuthenticate: 'Concluir o login e a aprovação',
        statusUnknown: 'Desconhecido',
    },
    retention: {
      title: "Politica de retencao",
      summary: "Resumo",
      keepForever: "Sem exclusao automatica",
      automaticDeletionEnabled: "A exclusão automática está ativada",
      detailsUnavailable: "A exclusão automática está ativada, mas este cliente não pode mostrar todas as políticas ativas",
      singlePolicySummary: ({ domain, policy }: { domain: string; policy: string }) => `${domain}: ${policy}`,
      relayCleanupSummary: ({ policies }: { policies: string }) => `Este relay limpa ${policies}.`,
      relayCleanupAfterDays: ({ domain, count }: { domain: string; count: number }) => `${domain} após ${count} ${plural({ count, singular: 'dia', plural: 'dias' })}`,
      relayCleanupInactiveSessionsAfterDays: ({ count }: { count: number }) => `sessões inativas após ${count} ${plural({ count, singular: 'dia', plural: 'dias' })}`,
      deleteInactiveSessionsDays: ({ count }: { count: number }) => `Exclui sessoes inativas apos ${count} ${plural({ count, singular: 'dia', plural: 'dias' })}.`,
      deleteOlderThanDays: ({ count }: { count: number }) => `Exclui dados apos ${count} ${plural({ count, singular: 'dia', plural: 'dias' })}.`,
      sessionNotice: ({ count }: { count: number }) => `Este servidor exclui sessoes inativas apos ${count} ${plural({ count, singular: 'dia', plural: 'dias' })} de inatividade.`,
      sessions: "Sessoes",
      sessionMessages: "Transcrições de sessão",
      sidechainMessages: "Transcrições de subagentes",
      accountChanges: "Alteracoes da conta",
      voiceSessionLeases: "Concessoes de sessao de voz",
      feedItems: "Itens do feed",
      sessionShareAccessLogs: "Logs de acesso a compartilhamentos de sessao",
      publicShareAccessLogs: "Logs de acesso a compartilhamentos publicos",
      terminalAuthRequests: "Solicitacoes de autenticacao do terminal",
      accountAuthRequests: "Solicitacoes de autenticacao da conta",
      authPairingSessions: "Sessoes de pareamento de autenticacao",
      repeatKeys: "Chaves de repeticao",
      globalLocks: "Bloqueios globais",
      automationRuns: "Execucoes de automacao",
      automationRunEvents: "Eventos de execucao de automacao",
    },
    multiServerView: {
      title: "Visualização simultânea de vários Relays",
      footer:
        "Escolha se deseja combinar vários Relays em uma única lista de sessões.",
      enableTitle: "Ativar visualização simultânea",
      enableSubtitle: "Mostrar juntas as sessões dos Relays selecionados",
      presentationTitle: "Modo de apresentação",
      presentation: {
        flatWithBadges: "Lista plana com badges de Relay",
        groupedByServer: "Agrupado por Relay",
      },
    },
  },

  sessionTags: {
    searchOrAddPlaceholder: "Pesquisar ou adicionar etiquetas",
    editTagsLabel: "Editar etiquetas",
    noTagsFound: "Nenhuma tag encontrada",
    newTagItem: "Nova tag…",
    newTagTitle: "Nova tag",
    newTagMessage: "Digite um nome para a nova tag.",
    newTagConfirm: "Adicionar",
  },

  sessionDrafts: {
    sectionTitle: 'Rascunhos', badge: 'Rascunho', untitled: 'Rascunho sem título', continueEditing: 'Continuar a editar', startAnother: 'Começar outro', startedOpen: "Sessão iniciada · Abrir",
    status: { offline: 'Sem ligação', syncing: 'A sincronizar', conflict: 'Conflito', machineUnavailable: 'Máquina indisponível', attachmentNeedsAttention: 'O anexo requer atenção', starting: 'A iniciar', startFailed: 'Não foi possível iniciar' },
    error: { title: 'Erro do rascunho', storageDescription: 'Não foi possível guardar este rascunho neste dispositivo. Copie o texto para um local seguro antes de sair; a gravação será tentada novamente na próxima edição.', encryptionDescription: "Este dispositivo não conseguiu sincronizar o rascunho.", showDetailsHint: 'Mostra porque é que este rascunho tem um erro' },
    new: { action: 'Novo rascunho' }, delete: { action: 'Eliminar rascunho', confirmTitle: 'Eliminar rascunho?', confirmDescription: 'Este rascunho será removido dos teus dispositivos.' },
    conflict: { title: 'Conflito de rascunho', description: 'Este campo mudou noutro dispositivo.', mine: 'Neste dispositivo', synced: 'Sincronizado', useSynced: 'Usar sincronizado', keepDevice: 'Manter do dispositivo', copyMine: 'Copiar o meu', copied: 'Copiado', copyFailed: 'Não foi possível copiar', field: { text: 'Texto', mentions: 'Menções', attachments: 'Anexos', recipient: 'Destinatário', agentContinuation: 'Continuação do agente', executionRunDelivery: 'Entrega da execução' } },
  },
  sessionsList: {
    serverHeader: ({ server }: { server: string }) => `Servidor: ${server}`,
    storagePersistedTab: "Happier",
    storageDirectTab: "Diretas",
    renameWorkspace: 'Renomear área de trabalho',
    renameWorkspacePromptTitle: 'Renomear área de trabalho',
    renameWorkspacePromptPlaceholder: 'Digite um nome...',
    resetWorkspaceName: 'Redefinir nome',
    viewOptions: 'Opções de visualização',
    searchSessions: 'Buscar sessões',
    searchSessionsPlaceholder: 'Buscar sessões...',
    filterByTags: 'Filtrar por tags',
    folders: 'Pastas',
    addFolder: 'Adicionar pasta',
    addFolderPromptTitle: 'Adicionar pasta',
    addSubfolder: 'Adicionar subpasta',
    addSubfolderPromptTitle: 'Adicionar subpasta',
    folderNamePlaceholder: 'Nome da pasta',
    renameFolder: 'Renomear pasta',
    renameFolderPromptTitle: 'Renomear pasta',
    moveFolder: 'Mover pasta',
    deleteFolder: 'Excluir pasta',
    deleteFolderPromptTitle: 'Excluir pasta',
    deleteFolderPromptDescription: 'As sessões nesta pasta permanecerão no workspace.',
    newSessionInFolder: 'Nova sessão na pasta',
    clearFolderFocus: 'Limpar foco da pasta',
    folderVisibility: 'Visibilidade de pastas',
    folderViewTree: 'Visualização de pastas',
    folderViewOff: 'Ocultar pastas',
    folderSortMode: 'Ordem das pastas',
    folderSortFoldersFirst: 'Pastas primeiro',
    folderSortFoldersFirstDescription: 'Mostre pastas antes das sessões em cada grupo.',
    folderSortMixed: 'Misturadas com sessões',
    folderSortMixedDescription: 'Mantenha pastas e sessões na ordem personalizada.',
    folderSortMixedDisabledInDateMode: 'A ordem mista de pastas está disponível na ordem personalizada.',
    filters: 'Filtros',
    moveToFolder: 'Mover para pasta',
    moveToWorkspaceRoot: 'Raiz da área de trabalho',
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
        dragA11yBlockedDateOrderingMode: 'A ordem das sessões é controlada pela ordenação de data atual.',
        selectionSelectedCount: ({ count }: { count: number }) => count === 1 ? '1 session selected' : `${count} sessions selected`,
        selectionA11ySelectedCount: ({ count }: { count: number }) => count === 1 ? '1 session selected' : `${count} sessions selected`,
        selectionCheckboxA11yLabel: 'Selecionar sessão',
        selectionSelectAction: 'Selecionar',
        selectionSelectAllVisible: 'Selecionar tudo',
        selectionSelectAllVisibleA11yLabel: 'Selecionar todas as sessões visíveis',
        selectionAddTags: 'Adicionar tags',
        selectionRemoveTags: 'Remover tags',
        selectionSetTags: 'Definir tags',
        selectionKeepInAttention: 'Manter em Precisa de atenção',
        selectionRemoveFromAttention: 'Remover de Precisa de atenção',
        selectionAddTagsPromptTitle: 'Adicionar tags',
        selectionRemoveTagsPromptTitle: 'Remover tags',
        selectionSetTagsPromptTitle: 'Definir tags',
        selectionTagsPromptMessage: 'Separe as tags com vírgulas.',
        selectionTagsPlaceholder: 'tag-um, tag-dois',
        selectionCancelA11yLabel: 'Cancelar seleção de sessões',
        selectionProgress: ({ action, completed, total }: { action: string; completed: number; total: number }) => `${action} · ${completed} de ${total}`,
        selectionCancelRunningA11yLabel: 'Cancelar ação nas sessões selecionadas',
        selectionResult: ({ action, succeeded, failed, skipped, cancelled }: { action: string; succeeded: number; failed: number; skipped: number; cancelled: number }) => [action, ...[succeeded > 0 ? `${succeeded} concluídas` : null, failed > 0 ? `${failed} com falha` : null, skipped > 0 ? `${skipped} ignoradas` : null, cancelled > 0 ? `${cancelled} canceladas` : null].filter(Boolean)].join(' · '),
        selectionStop: 'Parar',
        selectionSelectFailed: 'Selecionar com falha',
        selectionConfirm: ({ action, count }: { action: string; count: number }) => `${action} ${count} selected ${count === 1 ? 'session' : 'sessions'}?`,
        selectionConfirmA11yLabel: ({ action }: { action: string }) => `Confirm ${action}`,
        selectionMoveSheetSourceLabel: ({ count }: { count: number }) => `${count} selected ${count === 1 ? 'session' : 'sessions'}`,
        orderingMode: {
            title: 'Ordem das sessões',
            description: 'Escolha a ordem manual ou uma ordenação estável baseada em data.',
            custom: 'Custom order',
            created: 'Sort by created date',
            updated: 'Sort by last activity',
        },
    attentionSectionTitle: 'Precisa de atenção',
    reminders: {
      due: 'Lembrete pendente',
      title: 'Lembrar-me', inOneHour: 'Daqui a 1 hora', inThreeHours: 'Daqui a 3 horas',
      tomorrowMorning: 'Amanhã de manhã', nextWeek: 'Na próxima semana', custom: 'Escolher data e hora…',
      customTitle: 'Escolher data e hora', customMessage: 'Introduz uma data e hora locais',
      customPlaceholder: '2026-09-08 09:00', futureTimeRequired: 'Escolhe uma hora futura.',
      dateLabel: 'Data', timeLabel: 'Hora', addToPresets: 'Adicionar às predefinições',
      datePlaceholder: 'AAAA-MM-DD', hourLabel: 'h', minuteLabel: 'min',
      setReminder: 'Definir lembrete',
      remove: 'Remover lembrete',
      presetPreviewUnavailable: 'Escolhe uma hora futura válida para pré-visualizar.',
      managePresets: 'Gerir predefinições', managePresetsMessage: 'Muda o nome, a ordem ou remove lembretes guardados.',
      presetName: 'Nome da predefinição', movePresetUp: 'Mover para cima', movePresetDown: 'Mover para baixo',
      noPresets: 'Sem predefinições guardadas', noPresetsMessage: 'Guarda uma ao escolheres um lembrete personalizado.',
    },
    appearance: {
      setColor: 'Definir cor',
      customColor: 'Cor personalizada…',
      customColorTitle: 'Cor personalizada',
      customColorMessage: 'Escolha um tom ou introduza um valor hexadecimal.',
      invalidColor: 'Use um valor hexadecimal como #3A7BD5.',
      resetColor: 'Redefinir cor',
      inheritedFromProject: 'Do projeto',
      customColorLabel: ({ hex }: { hex: string }) => `Cor personalizada ${hex}`,
      colors: { blue: 'Azul', green: 'Verde', orange: 'Laranja', yellow: 'Amarelo', red: 'Vermelho', indigo: 'Índigo', purple: 'Roxo' },
    },
    workingSectionTitle: 'Trabalhando',
    hideInactiveSessions: 'Ocultar sessões inativas',
    showInactiveSessions: 'Mostrar sessões inativas',
  },

  directSessions: {
    browseTitle: "Navegar pelas sessões do provedor",
    browseOpenExisting: "Navegar pelas sessões do provedor",
    browseActionSubtitle: "Escolha uma máquina, um provedor e uma sessão para abri-la aqui.",
    browseFiltersTitle: "Selecionar origem",
    browseMachines: "Máquinas",
    browseProviders: "Provedores",
    browseSources: "Fontes",
    browseSourceCodexUserHome: "Meu diretório Codex",
    browseSourceCodexConnectedServices: ({ service }: { service: string }) => `${service} connected services`,
    browseSourceClaudeDefault: "Configuração padrão do Claude",
    browseSourceOpenCodeDefault: "Servidor padrão do OpenCode",
    browseSourceAcpAgentSessions: 'Sessões do agente',
    browseSourcePiDefault: "Diretório padrão do agente Pi",
    browseCandidates: "Sessões disponíveis",
    browseNoMachines: "Ainda não há máquinas disponíveis para sessões diretas.",
    browseNoCandidates: "Nenhuma sessão do provedor foi encontrada para esta máquina e este provedor.",
    browseActivityRunning: "Em execução",
        browseActivityRunningNow: "Em execução",
    browseActivityRecent: "Recente",
    browseActivityIdle: "Inativa",
    browseActivityUnknown: "Desconhecida",
        browseSearchPlaceholder: "Pesquisar sessões…",
        browseNoSearchResults: "Nenhuma sessão corresponde ainda a esta pesquisa.",
    browseLoadMore: "Carregar mais sessões",
    browseFailedToLoad: "Falha ao carregar sessões do provedor.",
    browseRequiresDaemonUpgrade: "Atualize o Happier nesta máquina para navegar pelas sessões do provedor.",
    browseLinkFailed: "Falha ao vincular a sessão do provedor selecionada.",
    deleteCandidateActionsAccessibilityLabel: ({ title }: { title: string }) => `Mais ações para ${title}`,
    deleteCandidateConfirmTitle: "Excluir sessão do provedor?",
    deleteCandidateConfirmMessage: ({ title, provider }: { title: string; provider: string }) => `Excluir “${title}” de ${provider}? Esta ação não pode ser desfeita.`,
    deleteCandidateFailed: "Não foi possível excluir a sessão do provedor.",
  },

    workspacePresentation: {
        checkoutKinds: {
            primary: 'Checkout principal',
            git_worktree: 'worktree Git',
        },
    },
    sourceControlWorkspace: {
        createTitle: 'Criar workspace vinculado',
        createSubtitle: 'Adicione este checkout a um espaco de trabalho vinculado e abra suas configuracoes.',
        otherCheckoutsTitle: 'Outros checkouts',
        unlinkedWorktreesTitle: 'Worktrees desvinculados',
        createSessionInWorktreeTitle: 'Criar sessão aqui',
        adoptWorktreeTitle: 'Adicionar worktree ao workspace',
    },

	  sessionInfo: {
	    // Used by Session Info screen (app/(app)/session/[id]/info.tsx)
	    title: "Informações da sessão",
	    killSession: "Encerrar sessão",
    killSessionConfirm: "Tem certeza de que deseja encerrar esta sessão?",
    stopSession: "Parar sessão",
    stopSessionConfirm: "Tem certeza de que deseja parar esta sessão?",
    stopSessionControlUnavailable: "O Happier não conseguiu acessar os controles da sessão. Verifique se a máquina da sessão e o daemon estão online e tente novamente.",
    archiveSession: "Arquivar sessão",
    archiveSessionConfirm: "Tem certeza de que deseja arquivar esta sessão?",
    workspaceTitle: "Espaço de trabalho",
    workspaceLabel: "Espaço de trabalho",
    linkWorkspaceTitle: "Vincular este workspace",
    linkWorkspaceSubtitle: "Crie um workspace vinculado a partir deste caminho de sessão e abra as respetivas definições.",
    openWorkspaceTitle: "Abrir workspace",
    openWorkspaceSubtitle: "Abra os detalhes e as definições do workspace vinculado.",
    createWorktreeTitle: "Criar worktree",
    createWorktreeSubtitle: "Inicie uma nova sessão que irá criar um Git worktree neste workspace vinculado.",
    locationLabel: "Local",
    checkoutLabel: "Check-out",
    happySessionIdCopied:
      "ID da sessão Happier copiado para a área de transferência",
    failedToCopySessionId: "Falha ao copiar ID da sessão Happier",
    happySessionId: "ID da sessão Happier",
    claudeCodeSessionId: "ID da sessão Claude Code",
    claudeCodeSessionIdCopied:
      "ID da sessão Claude Code copiado para a área de transferência",
    aiProfile: "Perfil de IA",
    aiProvider: "Provedor de IA",
    failedToCopyClaudeCodeSessionId: "Falha ao copiar ID da sessão Claude Code",
    codexSessionId: "ID da sessão Codex",
    codexSessionIdCopied:
      "ID da sessão Codex copiado para a área de transferência",
    failedToCopyCodexSessionId: "Falha ao copiar ID da sessão Codex",
    opencodeSessionId: "ID da sessão OpenCode",
    opencodeSessionIdCopied:
      "ID da sessão OpenCode copiado para a área de transferência",
    auggieSessionId: "ID da sessão Auggie",
    auggieSessionIdCopied:
      "ID da sessão Auggie copiado para a área de transferência",
    geminiSessionId: "ID da sessão Gemini",
    geminiSessionIdCopied:
      "ID da sessão Gemini copiado para a área de transferência",
    qwenSessionId: "ID da sessão Qwen Code",
    qwenSessionIdCopied:
      "ID da sessão Qwen Code copiado para a área de transferência",
    kimiSessionId: "ID da sessão Kimi",
    kimiSessionIdCopied:
      "ID da sessão Kimi copiado para a área de transferência",
    kiloSessionId: "ID da sessão Kilo",
    kiloSessionIdCopied:
      "ID da sessão Kilo copiado para a área de transferência",
    kiroSessionId: "ID da sessão Kiro",
    kiroSessionIdCopied:
      "ID da sessão Kiro copiado para a área de transferência",
    devinSessionId: "ID da sessão Devin",
    devinSessionIdCopied: "ID da sessão Devin copiado para a área de transferência",
    agySessionId: "ID da sessão Agy",
    agySessionIdCopied: "ID da sessão Agy copiado para a área de transferência",
    fxSessionId: "ID da sessão FX",
    fxSessionIdCopied: "ID da sessão FX copiado para a área de transferência",
    droidSessionId: "ID da sessão Factory Droid",
    codebuddySessionId: "ID da sessão CodeBuddy",
    gooseSessionId: "ID da sessão goose",
    droidSessionIdCopied: "ID da sessão Factory Droid copiado para a área de transferência",
    codebuddySessionIdCopied: "ID da sessão CodeBuddy copiado para a área de transferência",
    gooseSessionIdCopied: "ID da sessão goose copiado para a área de transferência",
    customAcpSessionId: "ID da sessão ACP personalizada",
    grokSessionId: "ID da sessão Grok",
    grokSessionIdCopied: "ID da sessão Grok copiado para a área de transferência",
    customAcpSessionIdCopied:
      "ID da sessão ACP personalizada copiado para a área de transferência",
    piSessionId: "ID da sessão Pi",
    piSessionIdCopied: "ID da sessão Pi copiado para a área de transferência",
    copilotSessionId: "ID da sessão do Copilot",
    copilotSessionIdCopied:
      "ID da sessão do Copilot copiado para a área de transferência",
    cursorSessionId: "ID da sessão do Cursor",
    cursorSessionIdCopied:
      "ID da sessão do Cursor copiado para a área de transferência",
    metadataCopied: "Metadados copiados para a área de transferência",
    failedToCopyMetadata: "Falha ao copiar metadados",
    failedToKillSession: "Falha ao encerrar sessão",
    failedToStopSession: "Falha ao parar sessão",
    failedToArchiveSession: "Falha ao arquivar sessão",
    connectionStatus: "Status da conexão",
    created: "Criado",
    lastUpdated: "Última atualização",
    sequence: "Sequência",
    quickActions: "Ações rápidas",
    markSessionRead: "Marcar como lida",
    markSessionReadSubtitle: "Limpar a atenção não lida desta sessão",
    markSessionUnread: "Marcar como não lida",
    markSessionUnreadSubtitle: "Manter esta sessão na lista de não lidas",
    keepInAttention: "Manter em Precisa de atenção",
    keepInAttentionSubtitle: "Mantém aqui mesmo depois de você ler",
    removeFromAttention: "Remover de Precisa de atenção",
    removeFromAttentionSubtitle: "Deixa voltar para baixo na lista quando lida",
    executionRunsSubtitle: "Ver execuções desta sessão",
    automationsTitle: "Automações",
    automationsSubtitle: "Gerencie mensagens agendadas para esta sessão",
    viewSessionLogTitle: "Ver log da sessão",
    viewSessionLogSubtitle: "Abrir a cauda do log ao vivo para esta sessão",
    pinSession: "Fixar sessão",
        unpinSession: "Desafixar sessão",
        pinLimitExceeded: ({ count }: { count: number }) => `Pode fixar até ${count.toLocaleString()} sessões. Desafixe outra sessão e tente novamente.`,
    copyResumeCommand: "Copiar comando de retomada",
    resumeCommand: ({ sessionId }: { sessionId: string }) =>
      `happier resume ${sessionId}`,
    viewMachine: "Ver máquina",
    viewMachineSubtitle: "Ver detalhes da máquina e sessões",
    killSessionSubtitle: "Encerrar imediatamente a sessão",
    stopSessionSubtitle: "Parar o processo da sessão",
    archiveSessionSubtitle: "Mover esta sessão para Arquivadas",
    archivedSessions: "Sessões arquivadas",
    inactiveAndArchivedSessions: "Sessões inativas e arquivadas",
    unarchiveSession: "Desarquivar sessão",
    unarchiveSessionConfirm: "Tem certeza de que deseja desarquivar esta sessão?",
    unarchiveSessionSubtitle: "Mover esta sessão de volta para Inativas",
    failedToUnarchiveSession: "Falha ao desarquivar sessão",
    metadata: "Metadados",
    host: "Host (servidor)",
    path: "Caminho",
    operatingSystem: "Sistema operacional",
    processId: "ID do processo",
    happyHome: "Diretório Happier",
    attachFromTerminal: "Anexar pelo terminal",
    tmuxTarget: "Alvo do tmux",
    tmuxFallback: "Fallback do tmux",
    copyMetadata: "Copiar metadados",
    copyDebugInformation: "Copiar informações",
    sessionInformation: "Informações da sessão",
    happierSessionId: "ID da sessão Happier",
    providerSessionId: ({ provider }: { provider: string }) => `ID da sessão ${provider}`,
    debugInformationCopyLabel: "Informações",
    providerSessionLogs: ({ provider }: { provider: string }) => `Logs da sessão ${provider}`,
    agentState: "Estado do agente",
    rawJsonDevMode: "JSON bruto (modo dev)",
    sessionStatus: "Status da sessão",
    fullSessionObject: "Objeto completo da sessão",
    controlledByUser: "Controlado pelo usuário",
    pendingRequests: "Solicitações pendentes",
    activity: "Atividade",
    thinking: "Pensando",
    thinkingGroupCount: ({ count }: { count: number }) => `Pensando ×${count}`,
    thinkingSince: "Pensando desde",
    thinkingLevel: "Nível de pensamento",
    peerReportFrom: ({ name }: { name: string }) => `Relatório de ${name}`,
    peerMessageFrom: ({ name }: { name: string }) => `Mensagem de ${name}`,
    peerUnnamedSender: "outro agente",
    cliVersion: "Versão do CLI",
    cliVersionOutdated: "Atualização do CLI necessária",
    cliVersionOutdatedMessage: ({
      currentVersion,
      requiredVersion,
    }: {
      currentVersion: string;
      requiredVersion: string;
    }) =>
      `Versão ${currentVersion} instalada. Atualize para ${requiredVersion} ou posterior`,
    updateCliInstructions:
      "Por favor execute happier self update",
    deleteSession: "Excluir sessão",
    deleteSessionSubtitle: "Remover permanentemente esta sessão",
    deleteSessionConfirm: "Excluir sessão permanentemente?",
    deleteSessionWarning:
      "Esta ação não pode ser desfeita. Todas as mensagens e dados associados a esta sessão serão excluídos permanentemente.",
    stopAndDeleteSession: "Parar e excluir",
    stopAndDeleteSessionWarning: "Isso interromperá a sessão e excluirá permanentemente todas as suas mensagens e dados. Esta ação não pode ser desfeita.",
    failedToDeleteSession: "Falha ao excluir sessão",
    sessionDeleted: "Sessão excluída com sucesso",
    manageSharing: "Gerenciar compartilhamento",
    manageSharingSubtitle:
      "Compartilhe esta sessão com amigos ou crie um link público",
    renameSession: "Renomear Sessão",
    renameSessionSubtitle: "Alterar o nome de exibição desta sessão",
    renameSessionPlaceholder: "Digite o nome da sessão...",
    forkSession: "Derivar sessão",
    forkSessionSubtitle: "Criar uma nova sessão a partir do contexto mais recente",
    newSessionSameSetup: "Nova sessão com a mesma configuração",
    newSessionSameSetupSubtitle: "Reutiliza a máquina, pasta, motor, modelo e opções desta sessão.",
    failedToRenameSession: "Falha ao renomear sessão",
    failedToMarkSessionRead: "Falha ao marcar sessão como lida",
    failedToMarkSessionUnread: "Falha ao marcar sessão como não lida",
    sessionRenamed: "Sessão renomeada com sucesso",
  },

  components: {
    emptyMainScreen: {
      // Used by SessionGettingStartedGuidance component
      readyToCode: "Pronto para programar?",
      installCli: "Instale o Happier CLI",
      runIt: "Execute",
      scanQrCode: "Escaneie o código QR",
      openCamera: "Abrir câmera",
      runCommand: "$ happier",
    },
    emptyMessages: {
      noMessagesYet: "Nenhuma mensagem ainda",
      created: ({ time }: { time: string }) => `Criado ${time}`,
    },
    emptySessionsTablet: {
      noActiveSessions: "Nenhuma sessão ativa",
      startNewSessionDescription:
        "Inicie uma nova sessão em qualquer uma das suas máquinas conectadas.",
      startNewSessionButton: "Iniciar nova sessão",
      openTerminalToStart:
        "Abra um novo terminal no computador para iniciar uma sessão.",
    },
  },

  zen: {
    title: "Zen",
    add: {
      placeholder: "O que precisa ser feito?",
    },
    home: {
      noTasksYet: "Ainda não há tarefas. Toque em + para adicionar.",
    },
    view: {
      workOnTask: "Trabalhar na tarefa",
      clarify: "Esclarecer",
      delete: "Excluir",
      linkedSessions: "Sessões vinculadas",
      tapTaskTextToEdit: "Toque no texto da tarefa para editar",
    },
  },

  agentInput: {
      keepKeyboard: { label: "Manter o teclado aberto ao enviar" },
      historyPosition: ({ index, total }: { index: number; total: number }) => `${index} de ${total}`,
      sendOptions: {
          title: "Opções de envio",
          sendAndStartAnother: "Enviar e começar outra",
          sendAndOpen: "Enviar e abrir sessão",
          queue: "Enfileirar",
          hint: "Mantenha pressionado para escolher como enviar",
      },
      chipPicker: {
          selectedOptionAccessibilityLabel: ({ option }: { option: string }) => `${option}. Selecionado.`,
      },
    suggestionGroups: {
      files: 'Arquivos',
      plugins: 'Plugins',
      sessions: 'Sessões',
      skills: 'Habilidades',
      commands: 'Comandos',
    },
    nonSteerableSend: {
      title: 'O agente está ocupado',
      modeChangeMessage: 'A mudança do modo de permissões não pode ser aplicada ao turno em andamento.',
      providerConfigMessage: 'A mudança desta definição do provedor não pode ser aplicada ao turno em andamento.',
      specialCommandMessage: 'Este comando não pode ser executado durante o turno ativo.',
      interruptAndSend: 'Interromper e enviar agora',
      applySettingAndSteer: 'Aplicar a definição e direcionar agora',
      applyNamedSettingAndSteer: ({ setting, value }: { setting: string; value: string }) => `Aplicar ${setting} → ${value} e direcionar agora`,
      steerWithoutApplying: 'Direcionar agora sem aplicar (aplica-se na próxima mensagem)',
      queueForAfterTurn: 'Colocar na fila para depois do turno',
    },
    dropToAttach: "Solte para anexar arquivos",
    providerUsage: {
      title: "Uso do provedor",
      titleForProvider: ({ provider }: { provider: string }) => `Uso de ${provider}`,
      activeAccount: ({ account }: { account: string }) => `Conta: ${account}`,
      accessibilityLabel: ({ value }: { value: string }) =>
        `Uso do provedor: ${value}`,
      remaining: ({ percent }: { percent: string }) => `${percent} restante`,
      remainingWithReset: ({ percent, reset }: { percent: string; reset: string }) =>
        `${percent} restante · redefine em ${reset}`,
      usedCount: ({ used, limit }: { used: string; limit: string }) =>
        `${used}/${limit} usado`,
      duration: {
        now: "agora",
        outdated: "desatualizado",
        daysHours: ({ days, hours }: { days: number; hours: number }) =>
          `${days}d ${hours}h`,
        hoursMinutes: ({ hours, minutes }: { hours: number; minutes: number }) =>
          `${hours}h ${minutes}m`,
        hours: ({ hours }: { hours: number }) => `${hours}h`,
        minutes: ({ minutes }: { minutes: number }) => `${minutes}m`,
      },
    },
    usageOverflow: {
      accessibilityLabel: "Mostrar detalhes de uso ocultos",
    },
    envVars: {
      title: "Vars env",
      titleWithCount: ({ count }: { count: number }) => `Vars env (${count})`,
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
      title: "MODO DE PERMISSÃO",
      approvalPresets: {
        manualApproval: {
          label: "Pedir aprovação",
          description: "O agente pergunta antes de usar ferramentas que precisam de aprovação. As regras do próprio agente continuam a aplicar-se.",
        },
        smartApproval: {
          label: "Aprovação inteligente",
          description: "O agente avalia que usos de ferramentas precisam de aprovação. As regras do próprio agente continuam a aplicar-se.",
        },
      },
      effectiveLabel: ({ label }: { label: string }) => `Efetivo: ${label}`,
      nativeModeOverrides: ({ mode }: { mode: string }) => `O modo do agente ${mode} tem prioridade sobre esta permissão. Limpe a seleção de Modo para usar a permissão.`,
      planModeGuidance: "Use o controle separado «Modo» para mudar para Plan quando o provedor oferecer essa opção.",
      agentDefaultPermissions: ({ agent }: { agent: string }) => `O modo padrão usa as configurações de aprovação de ${agent}.`,
      default: "Padrão",
      readOnly: "Somente leitura",
      acceptEdits: "Aceitar edições",
      safeYolo: "Auto",
      yolo: "YOLO",
      plan: "Modo de planejamento",
      bypassPermissions: "Modo Yolo",
      badgeAccept: "Aceitar",
      badgePlan: "Plano",
      badgeReadOnly: "Somente leitura",
      badgeSafeYolo: "Auto",
      badgeYolo: "YOLO",
      badgeAcceptAllEdits: "Aceitar todas as edições",
      badgeBypassAllPermissions: "Ignorar todas as permissões",
      badgePlanMode: "Modo de planejamento",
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
      customAcp: "Custom ACP",
      pi: "Pi",
      copilot: "Copilot",
      cursor: "Cursor",
      grok: "Grok",
    },
    auggieIndexingChip: {
      on: "Indexação ativada",
      off: "Indexação desativada",
    },
      model: {
        title: "MODELO",
        useCliSettings: "Usar configurações do CLI",
        configureInCli: "Configurar modelos nas configurações do CLI",
        running: ({ model }: { model: string }) => `Em execução: ${model}`,
        lastUsed: ({ model }: { model: string }) => `Usado por último: ${model}`,
        lastReported: ({ model }: { model: string }) => `Último informado: ${model}`,
        applyTimingNextMessage: "Aplica-se a partir da próxima mensagem",
        applyTimingNewSession: "Aplica-se ao iniciar uma nova sessão",
        selectedForResume: "O modelo selecionado será usado quando esta sessão for retomada.",
        extendedContextToggleLabel: 'Contexto de 1M',
        extendedContextToggleDescription: 'Use a janela de contexto estendida de 1M de tokens para este modelo.',
        extendedContextLabel: ({ model }: { model: string }) => `${model} (1M)`,
        customDescription: "Use um id de modelo que não está na lista.",
        customPromptBody: "Digite um id de modelo",
        customPlaceholder: "ex.: claude-3.5-sonnet",
      },
    codexPermissionMode: {
      title: "MODO DE PERMISSÃO",
      default: "Configurações do CLI",
      plan: "Modo de planejamento",
      readOnly: "Modo somente leitura",
      safeYolo: "Auto",
      yolo: "YOLO",
      badgePlan: "Plano",
      badgeReadOnly: "Somente leitura",
      badgeSafeYolo: "Auto",
      badgeYolo: "YOLO",
    },
    codexModel: {
      title: "MODELO CODEX",
      gpt5CodexLow: "gpt-5-codex baixo",
      gpt5CodexMedium: "gpt-5-codex médio",
      gpt5CodexHigh: "gpt-5-codex alto",
      gpt5Minimal: "GPT-5 Mínimo",
      gpt5Low: "GPT-5 Baixo",
      gpt5Medium: "GPT-5 Médio",
      gpt5High: "GPT-5 Alto",
    },
    geminiPermissionMode: {
      title: "MODO DE PERMISSÃO GEMINI",
      default: "Padrão",
      readOnly: "Somente leitura",
      safeYolo: "YOLO seguro",
      yolo: "YOLO",
      badgeReadOnly: "Somente leitura",
      badgeSafeYolo: "YOLO seguro",
      badgeYolo: "YOLO",
    },
    geminiModel: {
      title: "MODELO GEMINI",
      gemini25Pro: {
        label: "Gemini 2.5 Pro",
        description: "Mais capaz",
      },
      gemini25Flash: {
        label: "Gemini 2.5 Flash",
        description: "Rápido e eficiente",
      },
      gemini25FlashLite: {
        label: "Gemini 2.5 Flash Lite",
        description: "Mais rápido",
      },
    },
    context: {
      remaining: ({ percent }: { percent: number }) => `${percent}% restante`,
      badgeLabel: "Contexto",
      windowTitle: "Janela de contexto",
      usedDetail: ({
        percent,
        used,
        total,
      }: {
        percent: string;
        used: string;
        total: string;
      }) => `${percent} • ${used}/${total} de contexto usado`,
      description: "Compacta automaticamente o contexto quando necessário.",
    },
    suggestion: {
      fileLabel: "ARQUIVO",
      folderLabel: "PASTA",
    },
    mode: {
      sectionTitle: "Modo",
      badge: ({ name }: { name: string }) => `Modo: ${name}`,
      badgePending: ({ name }: { name: string }) => `Modo: ${name} (pendente)`,
      refreshModesA11y: "Atualizar modos",
      pendingSwitching: ({ from, to }: { from: string; to: string }) =>
        `Pendente: mudando de ${from} para ${to}`,
      currentMode: ({ name }: { name: string }) => `Atual: ${name}`,
      loadingModes: "Carregando modos…",
      refreshingModes: "Atualizando modos…",
      useDefaultModeHint: "Use o modo padrão para este agente.",
      startIn: ({ name }: { name: string }) => `Iniciar em: ${name}`,
      build: "Construir",
      buildDescription: "Comportamento padrão",
      plan: "Plano",
      planDescription: "Pensar primeiro",
    },
    acp: {
      modeSectionTitle: "Modo",
      refreshModesA11y: "Atualizar modos",
      pendingSwitching: ({ from, to }: { from: string; to: string }) =>
        `Pendente: mudando de ${from} para ${to}`,
      currentMode: ({ name }: { name: string }) => `Atual: ${name}`,
      loadingModes: "Carregando modos…",
      refreshingModes: "Atualizando modos…",
      useDefaultModeHint: "Use o modo padrão para este agente.",
      startIn: ({ name }: { name: string }) => `Iniciar em: ${name}`,
      optionsSectionTitle: "Opções",
      currentValue: ({ value }: { value: string }) => `Atual: ${value}`,
      optionOverriddenBy: ({ name }: { name: string }) => `Substituído por ${name}`,
      pendingValue: ({
        current,
        requested,
      }: {
        current: string;
        requested: string;
      }) => `Pendente: ${current} → ${requested}`,
    },
    actionMenu: {
      title: "AÇÕES",
      files: "Arquivos",
      stop: "Parar",
    },
    noMachinesAvailable: "Sem máquinas",
  },

  machineLauncher: {
    showLess: "Mostrar menos",
    showAll: ({ count }: { count: number }) =>
      `Mostrar todos (${count} caminhos)`,
    enterCustomPath: "Inserir caminho personalizado",
    offlineUnableToSpawn: "Não é possível criar nova sessão, você está offline",
  },

  sidebar: {
    sessionsTitle: "Happier",
  },

  toolView: {
    open: "Abrir detalhes",
    expand: "Expandir/recolher",
    input: "Entrada",
    output: "Saída",
    payloadTruncated: "Payload grande truncado para preservar o desempenho.",
    showFullPayload: "Mostrar payload completo",
    showLessPayload: "Mostrar menos",
  },

  tools: {
    common: {
      more: ({ count }: { count: number }) => `+${count} mais`,
      elapsedSeconds: ({ seconds }: { seconds: string }) => `${seconds}s`,
      unknownToolTitle: "Ferramenta",
      autoApproved: "aprovado automaticamente",
      autoReviewAsked: "a revisão automática perguntou",
      autoReviewAskedNoRule: "perguntado: nenhuma regra de revisão automática correspondeu",
    },
    taskOutputView: {
      waitingForTask: "Aguardando a tarefa em segundo plano terminar.",
    },
    taskStopView: {
      stoppedCommandLabel: "Comando interrompido",
    },
    bashView: {
      cwd: ({ cwd }: { cwd: string }) => `📁 ${cwd}`,
      backgroundNotice: "Enviado para segundo plano — esta etapa não espera a conclusão.",
      commandDiffTitle: "Comando bruto",
      commandDiffHint:
        "A pré-visualização do comando oculta um curto prefixo de limpeza de ambiente para manter a legibilidade. O comando bruto completo é mostrado abaixo.",
    },
    webFetch: {
      httpStatus: ({ status }: { status: number }) => `HTTP ${status}`,
    },
    codeSearch: {
      aggregateMatchUnavailable: '1 correspondência; os detalhes não foram fornecidos.',
      aggregateMatchesUnavailable: ({ count }: { count: number }) => `${count} correspondências; os detalhes não foram fornecidos.`,
      aggregateFilesUnavailable: ({ count }: { count: number }) => `${count} arquivos; os detalhes não foram fornecidos.`,
      detailsUnavailable: "A pesquisa terminou; os detalhes não foram fornecidos.",
      truncated: "Os resultados podem estar truncados.",
    },
    fullView: {
      description: "Descrição",
      inputParams: "Parâmetros de entrada",
      output: "Saída",
      error: "Erro",
      completed: "Ferramenta concluída com sucesso",
      noOutput: "Nenhuma saída foi produzida",
      running: "Ferramenta está executando...",
      debug: "Depuração",
      show: "Mostrar",
      hide: "Ocultar",
      rawJsonDevMode: "JSON bruto (modo desenvolvedor)",
    },
    agentTeamView: {
      team: "Equipe",
      member: "Membro",
      type: "Tipo",
      content: "Conteúdo",
      status: "Estado",
      description: "Descrição",
    },
    subAgentRunView: {
      planTitle: "Plano",
      delegateTitle: "Delegação",
      reviewDigestTitle: "Resumo da revisão",
    },
  workflowActivityView: {
      untitled: "Fluxo de trabalho",
      loading: "Carregando…",
      unavailable: "Detalhes indisponíveis",
      noDetail: "Sem mais detalhes",
      statusActive: "Em execução",
      statusComplete: "Concluído",
      statusFailed: "Falhou",
      statusStopped: "Parado",
      statusInterrupted: "Interrompido",
      statusBlocked: "Bloqueado",
      statusCancelled: "Cancelado",
      statusUnknown: "Desconhecido",
      phaseUntitled: "Fase",
      phaseActivity: "Atividade",
      phaseComplete: ({ complete, total }: { complete: number; total: number }) => `${complete}/${total} concluídos`,
      phaseActive: ({ count }: { count: number }) => `${count} ativos`,
      phaseFailed: ({ count }: { count: number }) => `${count} com falha`,
      phaseBlocked: ({ count }: { count: number }) => `${count} bloqueados`,
      phasePending: ({ count }: { count: number }) => `${count} pendentes`,
      phaseSummary: ({ index, total, complete, agents }: { index: number; total: number; complete: number; agents: number }) => `Fase ${index} de ${total} · ${complete}/${agents} agentes`,
      agentFraction: ({ complete, total }: { complete: number; total: number }) => `${complete}/${total} agentes`,
      agentsCount: ({ count }: { count: number }) => `${count} agentes`,
      tokens: ({ tokens }: { tokens: string }) => `${tokens} tokens`,
      toolCalls: ({ count }: { count: number }) => `${count} ferramentas`,
      showMore: ({ count }: { count: number }) => `Mostrar ${count}`,
      detailShowMore: 'Mostrar mais',
      detailShowLess: 'Mostrar menos',
  },
    changeTitleView: {
      titleLabel: "Título",
    },
    enterPlanMode: {
      title: "Entrou no modo de planejamento",
      body:
        "Agora o agente vai fornecer um plano estruturado antes de tomar ação. Quando estiver pronto, você pode sair do modo de planejamento ou solicitar alterações.",
    },
    structuredResult: {
      exit: "Código de saída",
      stdout: "Saída padrão",
      stderr: "Erro padrão",
      diff: "Diferenças",
      result: "Resultado",
      items: "Itens",
      more: ({ count }: { count: number }) => `+${count} a mais`,
    },
    taskLikeSummary: {
        submitted: 'Enviado',
      createTaskWithSubject: ({ subject }: { subject: string }) => `Criar subagente: ${subject}`,
      createTask: "Criar subagente",
      listTasks: "Listar subagentes",
      updateTaskWithIdStatus: ({ id, status }: { id: string; status: string }) => `Atualizar subagente ${id} → ${status}`,
      updateTaskWithId: ({ id }: { id: string }) => `Atualizar subagente ${id}`,
      updateTask: "Atualizar subagente",
    },
    taskView: {
      moreTools: ({ count }: { count: number }) => `+${count} ferramentas`,
    },
    workspaceIndexingPermission: {
      defaultTitle: "Indexação do workspace",
      description:
        "A indexação ajuda o agente a pesquisar sua base de código mais rápido e fornecer respostas mais precisas. Isso pode escanear arquivos no seu workspace.",
      optionFallback: "Opção",
      chooseOptionHint: "Escolha uma opção abaixo para continuar.",
    },
    acpHistoryImport: {
      title: "Importar histórico da sessão?",
      defaultNote:
        "Este histórico da sessão difere do que já está no Happier. Importar pode criar duplicatas.",
      counts: {
        local: ({ count }: { count: number }) => `Local: ${count}`,
        remote: ({ count }: { count: number }) => `Remoto: ${count}`,
      },
      preview: {
        localTail: "Local (final)",
        remoteTail: "Remoto (final)",
        unknownRole: "desconhecido",
      },
      actions: {
        import: "Importar",
        skip: "Pular",
      },
    },
    multiEdit: {
      editNumber: ({ index, total }: { index: number; total: number }) =>
        `Edição ${index} de ${total}`,
      replaceAll: "Substituir tudo",
      summaryEdits: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "edição", plural: "edições" })}`,
    },
    subAgentTitle: ({ label }: { label: string }) => `${label} Agente`,
    names: {
      task: "Tarefa",
      subAgent: "Subagente",
      terminal: "Console",
      searchFiles: "Buscar arquivos",
      search: "Buscar",
      searchContent: "Buscar conteúdo",
      listFiles: "Listar arquivos",
      planProposal: "Proposta de plano",
      readFile: "Ler arquivo",
      editFile: "Editar arquivo",
      writeFile: "Escrever arquivo",
      fetchUrl: "Buscar URL",
      readNotebook: "Ler notebook",
      editNotebook: "Editar notebook",
      todoList: "Lista de tarefas",
      webSearch: "Busca web",
      reasoning: "Raciocínio",
      applyChanges: "Atualizar arquivo",
      viewDiff: "Diferenças",
      turnDiff: "Diferenças do turno",
      question: "Pergunta",
      changeTitle: "Alterar título",
      switchMode: "Alterar modo",
      taskOutput: "Saída da tarefa",
      taskStop: "Parar tarefa",
    },
    desc: {
      terminalCmd: ({ cmd }: { cmd: string }) => `Terminal(cmd: ${cmd})`,
      searchPattern: ({ pattern }: { pattern: string }) =>
        `Buscar(padrão: ${pattern})`,
      searchPath: ({ basename }: { basename: string }) =>
        `Buscar(caminho: ${basename})`,
      fetchUrlHost: ({ host }: { host: string }) => `Buscar URL(url: ${host})`,
      editNotebookMode: ({ path, mode }: { path: string; mode: string }) =>
        `Editar notebook(arquivo: ${path}, modo: ${mode})`,
      todoListCount: ({ count }: { count: number }) =>
        `Lista de tarefas(quantidade: ${count})`,
      webSearchQuery: ({ query }: { query: string }) =>
        `Busca web(consulta: ${query})`,
      grepPattern: ({ pattern }: { pattern: string }) =>
        `grep(padrão: ${pattern})`,
      multiEditEdits: ({ path, count }: { path: string; count: number }) =>
        `${path} (${count} edições)`,
      readingFile: ({ file }: { file: string }) => `Lendo ${file}`,
      writingFile: ({ file }: { file: string }) => `Escrevendo ${file}`,
      modifyingFile: ({ file }: { file: string }) => `Modificando ${file}`,
      modifyingFiles: ({ count }: { count: number }) =>
        `Modificando ${count} arquivos`,
      modifyingMultipleFiles: ({
        file,
        count,
      }: {
        file: string;
        count: number;
      }) => `${file} e ${count} mais`,
      showingDiff: "Mostrando alterações",
      turnDiffRecap: "Resumo das alterações deste turno",
    },
    askUserQuestion: {
        submit: "Enviar resposta",
        dismiss: 'Descartar pergunta',
        dismissed: 'Pergunta descartada',
        submissionFailures: {
            unconfirmed: "O Happier não conseguiu confirmar sua resposta. Tente novamente ou abra o terminal do Claude para revisá-la.",
            update: "Atualize o Happier CLI e tente novamente.",
            reconnect: "Reconecte esta sessão e tente novamente.",
            retry: "Não foi possível aceitar a resposta. Revise-a e tente novamente.",
        },
      claudeDialogNotice: {
        header: "Diálogo do Claude",
        question: "O Claude está mostrando um diálogo. Abra o terminal para revisá-lo e escolher como continuar.",
        openTerminal: "Abrir terminal",
        description: "Revise e responda ao diálogo no terminal do Claude.",
        closedInTerminal: "Fechado no terminal do Claude",
      },
      multipleQuestions: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "pergunta", plural: "perguntas" })}`,
      other: "Outro",
      otherDescription: "Digite sua própria resposta",
      otherPlaceholder: "Digite sua resposta...",
    },
    exitPlanMode: {
    selectionLimit: ({ count }: { count: number }) => `Selecione até ${count} respostas. Desmarque uma para escolher outra.`,
      approve: "Aprovar plano",
      reject: "Rejeitar",
      requestChanges: "Solicitar alterações",
      planMissing:
        "O texto do plano não foi fornecido. Veja o plano na mensagem acima ou peça ao agente para incluí-lo na solicitação de aprovação.",
      requestChangesPlaceholder:
        "Diga ao Claude o que você quer mudar neste plano…",
      requestChangesSend: "Enviar feedback",
      requestChangesEmpty: "Escreva o que você quer mudar.",
      requestChangesFailed: "Falha ao solicitar alterações. Tente novamente.",
      responded: "Resposta enviada",
      approvalMessage:
        "Aprovo este plano. Por favor, prossiga com a implementação.",
      rejectionMessage:
        "Não aprovo este plano. Por favor, revise-o ou pergunte quais alterações eu gostaria.",
    },
  },

  files: {
            revealInFiles: "Mostrar em Arquivos",
            openChanges: "Abrir alterações",
    searchPlaceholder: "Buscar arquivos...",
    clearSearchA11y: "Limpar pesquisa",
    createFileA11y: "Criar arquivo",
    createFolderA11y: "Criar pasta",
    createFilePromptTitle: "Criar arquivo",
    createFilePromptBody: "Digite um caminho relativo à raiz do projeto.",
    createFileInvalidPath:
      "Caminho de arquivo inválido. Use um caminho relativo ao workspace como src/new-file.ts.",
    createFileFailed: "Falha ao criar o arquivo.",
	    createFolderPromptTitle: "Criar pasta",
	    createFolderPromptBody: "Digite um caminho de pasta relativo à raiz do projeto.",
	    createFolderInvalidPath:
	      "Caminho de pasta inválido. Use um caminho relativo ao workspace como src/new-folder.",
	    createFolderFailed: "Falha ao criar a pasta.",
	    repositoryTree: {
	      actions: {
	        copyPath: "Copiar caminho",
	        download: "Baixar",
	        downloadAsZip: "Baixar como ZIP",
	        openWith: 'Abrir com',
	        share: 'Compartilhar',
	      },
	      dropToUpload: "Solte arquivos para enviar",
	      rename: {
	        title: "Renomear",
	        body: "Digite um novo caminho relativo à raiz do projeto.",
	        invalidPath:
	          "Caminho inválido. Use um caminho relativo ao workspace como src/new-file.ts.",
	        failed: "Falha ao renomear.",
	        conflicts: {
	          title: "O destino já existe",
	          body: ({ path }: { path: string }) => `"${path}" já existe. O que você quer fazer?`,
	        },
	      },
	      deleteFolder: {
	        title: "Excluir pasta?",
	        body: ({ path }: { path: string }) =>
	          `Excluir a pasta ${path} e todo o seu conteúdo?`,
	        confirm: "Excluir pasta",
	      },
	      deleteFile: {
	        title: "Excluir arquivo?",
	        body: ({ path }: { path: string }) => `Excluir o arquivo ${path}?`,
	      },
	      delete: {
	        failed: "Falha ao excluir.",
	      },
	      download: {
	        notReady: "O download ainda não está disponível.",
	      },
	    },
	    changeRow: {
	      viewDiffA11y: ({ file }: { file: string }) => `Ver diff de ${file}`,
	      status: {
	        untracked: "Arquivo não rastreado",
        added: "Novo arquivo",
        deleted: "Arquivo excluído",
        renamed: "Arquivo renomeado",
        copied: "Arquivo copiado",
        conflicted: "Arquivo em conflito",
        modified: "Arquivo modificado",
      },
    },
    projectLinkPicker: {
      title: "Vincular arquivo do projeto",
      searchFailed: "A busca falhou. Tente novamente.",
    },
    detachedHead: "HEAD desanexado",
    branchSwitchDialog: {
      title: "Trocar de ramo",
      body: "Você tem alterações não confirmadas. Como deseja lidar com elas?",
      leaveTitle: ({ branch }: { branch: string }) => `Deixar minhas alterações em ${branch}`,
      leaveSubtitle: "Cria um stash no ramo atual e troca.",
      bringTitle: ({ branch }: { branch: string }) => `Levar minhas alterações para ${branch}`,
      bringSubtitle: "Tenta trocar e manter suas alterações no novo ramo.",
    },
    branchMenu: {
      openA11y: "Abrir menu de ramos",
      failedToLoad: "Falha ao carregar ramos.",
      unavailable: "Lista de ramos indisponível",
      empty: "Nenhum ramo encontrado",
      searchPlaceholder: "Pesquisar ramos...",
      category: {
        actions: "Ações",
        branches: "Ramos",
        worktrees: "Árvores de trabalho",
        remote: "Remotos",
        local: "Locais",
        options: "Opções",
      },
      publish: {
        title: "Publicar ramo",
        subtitle: "Envie o ramo atual para um ramo remoto upstream",
        short: "Publicar",
        failed: "Falha ao publicar ramo.",
      },
      create: {
        title: "Criar ramo",
        subtitle: ({ name }: { name: string }) => `Criar \"${name}\"`,
        failed: "Falha ao criar ramo.",
      },
      switch: {
        failed: "Falha ao alternar ramo.",
      },
      branch: {
        upstream: ({ upstream }: { upstream: string }) => `Upstream: ${upstream}`,
      },
      remotes: {
        show: "Mostrar ramos remotos",
        hide: "Ocultar ramos remotos",
        subtitle: "Incluir ramos remotos na lista",
      },
      worktrees: {
        createFromCurrentBranchTitle: "Novo worktree a partir da branch atual",
        createFromCurrentBranchSubtitle: ({ branch }: { branch: string }) =>
          `Crie um novo worktree a partir de ${branch} e inicie uma sessão nele.`,
        createFromCurrentBranchDetachedSubtitle:
          "Mude para uma branch antes de criar um worktree a partir da branch atual.",
        createFromAnotherBranchTitle: "Novo worktree a partir de outra branch",
        createFromAnotherBranchSubtitle:
          "Abra o fluxo de nova sessão para escolher outra branch ou reutilizar um worktree existente.",
        removeTitle: "Remover worktree",
        removeSubtitle: ({ target }: { target: string }) =>
          `Remove ${target} from this repository.`,
        removeConfirmTitle: "Remover worktree?",
        removeConfirmBody: ({ path }: { path: string }) =>
          `Remover o worktree em ${path}? Isso não pode ser desfeito.`,
        removeConfirmButton: "Remover worktree",
        pruneTitle: "Limpar worktrees obsoletos",
        pruneSubtitle: "Limpe os metadados de worktrees obsoletos deste repositório.",
        createFailed: "Falha ao criar worktree.",
        removeFailed: "Falha ao remover worktree.",
        pruneFailed: "Falha ao limpar worktrees.",
      },
      pullRequests: {
        checkoutLocalTitle: "Fazer checkout do pull request",
        checkoutLocalSubtitle: "Cole uma URL de PR ou merge request, um número ou um comando de checkout.",
        openWorktreeTitle: "Abrir pull request em um worktree",
        openWorktreeSubtitle: "Prepare o pull request em um worktree separado e inicie uma sessão lá.",
        promptTitle: "Referência de pull request",
        promptBody: "Cole uma URL de pull request ou merge request, um número ou um comando de checkout.",
        promptPlaceholder: "https://github.com/owner/repo/pull/123",
        invalidReferenceBody: "Informe uma referência válida de pull request ou merge request.",
        checkoutFailed: "Falha ao fazer checkout do pull request.",
        worktreeFailed: "Falha ao preparar o worktree do pull request.",
      },
      indexLock: {
        title: "Remover bloqueio obsoleto do Git?",
        body: "O Git informou um bloqueio do índice. Se nenhum outro comando Git estiver em execução, o Happier pode remover o bloqueio obsoleto e tentar novamente.",
        confirm: "Remover bloqueio e tentar novamente",
        recoveryFailed: "Falha ao remover o bloqueio do índice do Git.",
      },
      stashOverwrite: {
        title: "Sobrescrever o stash do ramo?",
        body: ({ branch }: { branch: string }) =>
          `Já existe um stash para ${branch}. Sobrescrever?`,
        confirm: "Sobrescrever stash",
      },
    },
    stash: {
      summaryA11y: "Abrir detalhes do stash",
      summaryTitle: "Stashes gerenciados",
      detailsTitle: "Stashes gerenciados",
      empty: "Nenhum stash gerenciado.",
      failedToLoad: "Falha ao carregar stashes.",
      failedToLoadDiff: "Falha ao carregar o diff do stash.",
      diffTruncated: "Diff truncado (limite de saída).",
      writeDisabled: "As operações de escrita do controle de código-fonte estão desativadas.",
      noSelection: "Selecione um stash para continuar.",
      selectA11y: ({ stash }: { stash: string }) => `Selecionar stash ${stash}`,
      restore: "Restaurar",
      discard: "Descartar",
      restoreFailed: "Falha ao restaurar o stash.",
      discardFailed: "Falha ao descartar o stash.",
      restoreConfirm: {
        title: "Restaurar alterações do stash?",
        body: "Aplicará as alterações em stash na sua árvore de trabalho. Conflitos podem exigir resolução manual.",
        confirm: "Restaurar",
      },
      discardConfirm: {
        title: "Descartar alterações do stash?",
        body: "Isso excluirá permanentemente este stash.",
        confirm: "Descartar",
      },
    },
    summary: ({ staged, unstaged }: { staged: number; unstaged: number }) =>
      `${staged} preparados • ${unstaged} não preparados`,
    branchSummary: {
      ahead: "À frente",
      behind: "Atrás",
      included: "Incluído",
      staged: "Preparado",
      pending: "Pendente",
      unstaged: "Não preparado",
      upstreamLabel: ({ upstream }: { upstream: string }) => `Upstream ${upstream}`,
      noUpstream: "Sem upstream",
    },
    stageActions: {
      selectPendingDiffMode:
        "Selecione o modo de diff Pendente para escolher linhas para o commit.",
      unableToBuildPatchFromSelection:
        "Não foi possível gerar o patch a partir das linhas selecionadas.",
      diffChangedRefreshAndReselect:
        "O diff mudou — atualize e selecione as linhas novamente.",
    },
    discardChangesFor: ({ path }: { path: string }) =>
      `Descartar alterações para ${path}`,
    commitSelection: {
      addToCommit: "Adicionar ao commit",
      removeFromCommit: "Remover do commit",
    },
    sourceControlStatus: {
      changedFilesLabel: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "arquivo", plural: "arquivos" })}`,
    },
    repositoryChangedFiles: ({ count }: { count: number }) =>
      `Arquivos alterados no repositório (${count})`,
    sessionAttributedChanges: ({ count }: { count: number }) =>
      `Alterações atribuídas à sessão (${count})`,
    latestTurnChanges: ({ count }: { count: number }) =>
      `Alterações do último turno (${count})`,
    selectedForCommitChanges: ({ count }: { count: number }) =>
      `Selecionados para commit (${count})`,
    latestTurnDescription:
      'Alterações fornecidas pelo provedor do turno concluído mais recente.',
    otherRepositoryChanges: ({ count }: { count: number }) =>
      `Outras alterações do repositório (${count})`,
    attributionReliabilityHigh:
      "Atribuição por melhor esforço. A visão do repositório continua sendo a fonte de verdade.",
    attributionReliabilityLimited:
      "Confiabilidade limitada: várias sessões estão ativas para este repositório. Mostrando apenas atribuição direta.",
    attributionLegendFull:
      "direct = das operações desta sessão, inferred = atribuição baseada em snapshot",
    attributionLegendDirectOnly: "direct = das operações desta sessão",
    inferredSuppressed: ({ count }: { count: number }) =>
      `${count} arquivo${count === 1 ? "" : "s"} inferido${count === 1 ? "" : "s"} mantido${count === 1 ? "" : "s"} nas alterações apenas do repositório.`,
    noSessionAttributedChanges:
      "Nenhuma alteração atribuída à sessão foi detectada no momento.",
    noLatestTurnChanges:
      "Nenhuma alteração do último turno foi detectada no momento.",
    notRepo: "Não é um repositório de controle de versão",
    notUnderSourceControl: "Este diretório não está sob controle de versão",
    repositoryInit: {
      initialize: "Inicializar repositório",
      initializing: "Inicializando…",
      confirmTitle: "Inicializar repositório?",
      confirmBody: "Cria um repositório Git nesta pasta. Arquivos existentes não serão preparados nem commitados.",
      errors: {
        failed: "Não foi possível inicializar o repositório.",
      },
    },
    searching: "Buscando arquivos...",
      noFilesFound: "Nenhum arquivo encontrado",
      noFilesInProject: "Nenhum arquivo no projeto",
      repositoryFolderLoadFailed: "Não foi possível carregar a pasta",
      repositoryCollapseAll: "Recolher tudo",
    commitCreated: "Commit criado",
    commitRefreshFailed: ({ sha }: { sha: string }) => `O commit ${sha} foi criado, mas a atualização do repositório falhou. Tente atualizar o estado do controle de versão novamente.`,
    refreshingRepository: "Atualizando o repositório…",
    retryRefresh: "Tentar atualizar novamente",
    sourceControlOperationsLog: {
      title: "Operações recentes de controle de versão",
      allSessions: "Todas as sessões",
      thisSession: "Esta sessão",
      emptyThisSession: "Nenhuma operação recente para esta sessão.",
    },
    operationsHistory: {
      recentCommits: "Commits recentes",
      noCommitsAvailable: "Nenhum commit disponível.",
      loadMore: "Carregar mais commits",
    },
      reviewFilterPlaceholder: "Filtrar arquivos...",
      reviewNoMatches: "Sem correspondências",
      reviewLargeDiffOneAtATime: "Diff grande detectado; os diffs serão carregados conforme você rola.",
      reviewDiffRequestFailed: "Não foi possível carregar o diff",
      reviewPreviousHunk: "Trecho anterior",
      reviewNextHunk: "Próximo trecho",
      reviewUnableToLoadDiff: "Não foi possível carregar o diff",
      tryDifferentTerm: "Tente um termo de busca diferente",
      previousSearchResults: "Resultados da pesquisa anterior",
      searchResults: ({ count }: { count: number }) =>
        `Resultados da busca (${count})`,
    projectRoot: "Raiz do projeto",
    stagedChanges: ({ count }: { count: number }) =>
      `Alterações preparadas (${count})`,
      unstagedChanges: ({ count }: { count: number }) =>
        `Alterações não preparadas (${count})`,
      // File viewer strings
      fileReadFailed: "Falha ao ler o arquivo",
      androidFileActionsUnavailable: "As ações de arquivos do Android não estão disponíveis nesta versão do app. Atualize o Happier e tente novamente.",
      fileSharingUnavailable: "O compartilhamento de arquivos não está disponível neste dispositivo.",
      fileCleanupFailed: "Não foi possível remover o arquivo temporário",
      fileTooLargeToPreview: "O arquivo é grande demais para pré-visualizar",
      fileWriteFailed: "Falha ao escrever o arquivo",
      fileEditor: {
        experimentalHint:
          "A edição é experimental. Salve para gravar as alterações de volta no worktree da sessão.",
        frontmatterReadOnly: "Frontmatter (somente leitura)",
      },
      fileEditingUnsupported:
        "A edição de arquivos não é suportada pelo daemon conectado. Atualize o Happier na máquina para habilitar operações de escrita.",
      fileChangedExternally:
        "Este arquivo mudou no disco enquanto você o editava. Seu rascunho foi mantido sem alterações; revise o arquivo mais recente antes de salvar.",
      selectionFailed: "Falha ao atualizar a seleção",
      openReviewCommentsFailed: "Falha ao abrir comentários de revisão",
        reviewPreviousFile: "Arquivo anterior",
                  reviewNextFile: "Próximo arquivo",
                  reviewComments: {
          title: ({ count }: { count: number }) =>
            `Comentários de revisão (${count})`,
          placeholder: "Adicionar um comentário de revisão…",
          jump: "Ir",
          addCommentA11y: "Adicionar comentário",
          closeCommentA11y: "Fechar comentário",
          draftsChipLabel: ({ count }: { count: number }) =>
            `Revisão (${count})`,
          modalSubtitle: "Revise quais comentários serão enviados com a próxima mensagem.",
          modalSummary: ({ included, count }: { included: number; count: number }) =>
            `${included} de ${count} selecionados para o próximo prompt`,
          goToComposer: 'Ir para a mensagem',
          detachOrDiscardTitle: "Remover comentários de revisão?",
          detachOrDiscardBody:
            "Desanexar mantém os comentários salvos, mas os exclui do próximo prompt. Descartar os remove.",
          detachFromPrompt: "Desanexar do prompt",
          errors: {
            empty: "O comentário não pode estar vazio",
            couldNotMapSelection: "Não foi possível mapear a seleção para uma linha do diff",
          },
        },
        commitDetails: {
          missingContext: "Falta o contexto do commit",
          failedToLoadDiff: "Falha ao carregar o diff do commit",
          diffUnavailableTitle: "Diff do commit indisponível",
          diffUnavailableHint:
            "Tente abrir o commit novamente na tela Arquivos.",
          commitLabel: "Commit (Git)",
          running: ({ operation }: { operation: string }) =>
            `Em execução: ${operation}`,
          revert: {
            title: "Reverter commit",
            button: "Reverter commit",
            confirm: "Reverter",
            success: "Commit revertido com sucesso",
            failed: "Falha ao reverter o commit",
          },
        },
        commitRevertUnavailable: "Reverter não está disponível para este commit.",
	        commitMessageEditor: {
	          placeholder: "Mensagem de commit",
	          generate: "Gerar",
	          generating: "Gerando…",
	          applySuggestion: "Aplicar sugestão",
	          suggestionReady: "Uma sugestão está pronta. Aplicar?",
	          commit: "Fazer commit",
	          generateFailed: "Falha ao gerar mensagem de commit",
	          generatorDisabled: "O gerador de mensagens de commit está desativado",
	        },
      commitAdjacentPush: {
        accessibilityLabel: ({ target }: { target: string }) => `Push para ${target}`,
        confirm: {
          title: "Enviar commits locais?",
          body: ({ target }: { target: string }) =>
            `Envia seus commits locais para ${target}.`,
          push: "Sim",
          notNow: "Não",
          pushAndDontAskAgain: "Push e não perguntar novamente",
        },
      },
      loadingFile: ({ fileName }: { fileName: string }) =>
        `Carregando ${fileName}...`,
        binaryFile: "Arquivo binário",
        videoPreview: 'Prévia do vídeo',
        imagePreviewTooLarge: "A pré-visualização da imagem é grande demais para ser exibida",
        sessionMedia: {
          generatedImageA11y: ({ name }: { name: string }) => `Abrir imagem gerada ${name}`,
          attachmentImageA11y: ({ name }: { name: string }) => `Abrir imagem anexada ${name}`,
          toolArtifactImageA11y: ({ name }: { name: string }) => `Abrir imagem de artefato da ferramenta ${name}`,
          imageUnavailable: 'A imagem não está disponível',
        },
        cannotDisplayBinary: "Não é possível exibir o conteúdo do arquivo binário",
        diff: "Diferenças",
      file: "Arquivo",
      markdown: "Markdown",
    diffModes: {
      pending: "Pendente",
      included: "Incluído",
      combined: "Combinado",
    },
    fileActions: {
      selectEntireFileForCommit: 'Selecionar o arquivo inteiro para o commit',
      selectLines: 'Selecionar linhas',
      selectForCommit: "Selecionar para commit",
      selectFilesToCommit: "Selecionar arquivos para commit",
      stageFile: "Preparar arquivo",
      removeFromSelection: "Remover da seleção",
      removeFromCommitSelection: "Remover da seleção do commit",
      unstageFile: "Remover do stage",
      selectionHint:
        "Selecione Incluído ou Pendente para habilitar a seleção de linhas.",
      selectedLines: {
        selectLinesForCommit: "Selecionar linhas para commit",
        stageSelectedLines: "Preparar linhas selecionadas",
        unstageSelectedLines: "Remover do stage as linhas selecionadas",
      },
      clearSelection: "Limpar seleção",
    },
	    toolbar: {
	      changedFiles: "Arquivos alterados",
	      projectFiles: "Projeto",
	      allFiles: "Todos os arquivos",
	      projectFilesUnavailable: "O filtro do projeto não está disponível aqui. Todos os arquivos são exibidos.",
	      hiddenFiles: "Mostrar arquivos ocultos",
	      details: "Detalhes",
	      upload: "Enviar",
	      uploadFiles: "Enviar arquivos",
	      uploadFolder: "Enviar pasta",
      allRepositoryFiles: "Todos os arquivos do repositório",
      repositoryView: "Visão do repositório",
      selectedForCommitView: "Selecionados para commit",
      turnView: "Visão do turno",
      sessionView: "Visão da sessão",
      view: "Ver",
      review: "Revisão",
      list: "Lista",
      scm: "Git",
    },
    transfers: {
      preparingUpload: ({ count }: { count: number }) =>
        `Preparando envio (${count} arquivos)…`,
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
      }) => `Enviando ${completed}/${total} · ${uploaded} / ${totalBytes}`,
      downloading: ({
        name,
        downloaded,
        totalBytes,
      }: {
        name: string;
        downloaded: string;
        totalBytes: string;
      }) => `Baixando ${name} · ${downloaded} / ${totalBytes}`,
    },
    upload: {
      conflicts: {
        title: "Conflitos de envio",
        body: ({
          conflictCount,
          totalCount,
        }: {
          conflictCount: number;
          totalCount: number;
        }) =>
          `${conflictCount} de ${totalCount} arquivos já existem. O que você quer fazer?`,
        keepBoth: {
          title: "Manter ambos",
          subtitle:
            "Adiciona “ (1)”, “ (2)”, … aos nomes em conflito.",
        },
        replace: {
          title: "Substituir",
          subtitle: "Sobrescrever arquivos existentes.",
        },
        skip: {
          title: "Ignorar",
          subtitle: "Enviar apenas arquivos que ainda não existam.",
        },
      },
    },
    fileEmpty: "Arquivo está vazio",
    noChanges: "Nenhuma alteração para exibir",
    sourceControlOperations: {
      title: "Controle de versão",
      actorThisSession: "esta sessão",
      actorSession: ({ sessionIdPrefix }: { sessionIdPrefix: string }) =>
        `sessão ${sessionIdPrefix}`,
      running: ({ operation, actor }: { operation: string; actor: string }) =>
        `Em execução: ${operation} · ${actor}`,
      lockedBy: ({ actor }: { actor: string }) =>
        `As operações de controle de versão estão bloqueadas por ${actor}.`,
      globalLock:
        "As operações estão temporariamente bloqueadas porque outra sessão está executando um comando de controle de versão.",
      selection: ({ count }: { count: number }) =>
        count === 1
          ? "1 arquivo selecionado para o próximo commit."
          : `${count} arquivos selecionados para o próximo commit.`,
      clear: "Limpar",
      conflictsDetected:
        "Conflitos detectados. Commit, pull e push estão bloqueados até que os conflitos sejam resolvidos.",
      actions: {
        fetch: "Buscar",
        pull: "Puxar",
        push: "Enviar",
      },
      blockedHints: {
        lock: "Bloqueio",
        commitBlocked: "Commit bloqueado",
        pullBlocked: "Pull bloqueado",
        pushBlocked: "Push bloqueado",
      },
      update: {
        remotes: {
          title: "Remotos",
          empty: "Nenhum remoto está configurado para este repositório.",
          addTitle: "Adicionar remoto",
          editTitle: ({ name }: { name: string }) => `Editar ${name}`,
          add: "Adicionar remoto",
          remove: "Remover",
          nameLabel: "Nome do remoto",
          fetchUrlLabel: "URL de fetch",
          pushUrlLabel: "URL de push",
          namePlaceholder: "origin",
          fetchUrlPlaceholder: "URL de fetch",
          pushUrlPlaceholder: "URL de push (opcional)",
          noFetchUrl: "Sem URL de fetch",
          removeConfirmTitle: "Remover remoto?",
          removeConfirmBody: ({ name }: { name: string }) =>
            `Remover ${name} deste repositório?`,
          errors: {
            nameRequired: "Insira um nome de remoto.",
            fetchUrlRequired: "Insira uma URL de fetch.",
            addFailed: "Falha ao adicionar remoto.",
            saveFailed: "Falha ao atualizar remoto.",
            removeFailed: "Falha ao remover remoto.",
          },
        },
        publishRepository: {
          title: "Publicar no GitHub",
          body: "Cria um repositório GitHub e o adiciona como origin.",
          ownerLabel: "Proprietário",
          repositoryNameLabel: "Nome do repositório",
          repositoryNamePlaceholder: "nome-do-repositorio",
          visibilityLabel: "Visibilidade",
          private: "Privado",
          public: "Público",
          internal: "Interno",
          remoteKindLabel: "URL remoto",
          httpsRemote: "Remoto HTTPS",
          sshRemote: "Remoto SSH",
          originConflictLabel: "Origin existente",
          keepOrigin: "Não substituir",
          setOriginUrl: "Definir URL do origin",
          pushCurrentBranch: "Enviar branch atual",
          publish: "Publicar repositório",
          publishing: "Publicando…",
          noTargets: "Conecte o GitHub ou entre com gh CLI para publicar este repositório.",
          errors: {
            targetRequired: "Escolha uma conta ou organização GitHub.",
            nameRequired: "Insira um nome de repositório.",
            loadTargetsFailed: "Não foi possível carregar os destinos de publicação do GitHub.",
            publishFailed: "Não foi possível publicar o repositório.",
          },
        },
        branchIntegration: {
          title: "Merge e rebase",
          sourceLabel: "Branch de origem",
          sourcePlaceholder: "Branch ou referência remota",
          merge: "Mesclar",
          rebase: "Rebasear",
          continue: "Continuar",
          abort: "Abortar",
          operationInProgress: ({ operation, source }: { operation: string; source: string }) =>
            `${operation} em andamento a partir de ${source}`,
          errors: {
            sourceRequired: "Insira uma branch ou referência de origem.",
            mergeFailed: "Falha ao fazer merge da branch.",
            rebaseFailed: "Falha ao fazer rebase da branch.",
            continueFailed: "Falha ao continuar a operação.",
            abortFailed: "Falha ao abortar a operação.",
          },
        },
        pullRequests: {
          title: "Solicitação de pull",
          readyTitle: "Pronto para abrir uma pull request",
          view: "Ver PR",
          openOrReuse: "Abrir ou reutilizar PR",
          pushAndOpen: "Enviar e abrir PR",
          createFeatureBranch: "Criar branch de funcionalidade",
          createFeatureBranchAndOpen: "Criar branch e abrir PR",
          featureBranchPromptTitle: "Nome da branch de funcionalidade",
          featureBranchPromptBody: "O Happier fará checkout desta branch antes de continuar.",
          defaultBranchRequiresFeature: "Crie uma branch de funcionalidade antes de abrir uma pull request a partir da branch padrão.",
          defaultBranchDenied: "Não é possível abrir pull requests diretamente a partir da branch padrão.",
          states: {
            ready: "Pronto",
            open: "Aberta",
            closed: "Fechada",
            merged: "Mesclada",
          },
          status: {
            creating: "Abrindo pull request…",
            creatingFeatureBranch: "Criando branch de funcionalidade…",
            creatingFeatureBranchPullRequest: "Criando branch de funcionalidade e abrindo pull request…",
            pushingAndCreating: "Enviando branch e abrindo pull request…",
          },
          unavailable: {
            notRepositoryTitle: "Nenhum repositório detectado",
            notRepositoryBody: "As ações de pull request aparecem quando esta sessão está vinculada a um repositório de controle de versão.",
            unknownProviderTitle: "Nenhum provedor de hospedagem detectado",
            unknownProviderBody: "Adicione um remoto do GitHub, GitLab ou Bitbucket para habilitar ações de pull request.",
            noBranchTitle: "Nenhuma branch selecionada",
            noBranchBody: "Faça checkout de uma branch antes de abrir uma pull request.",
            detachedHeadTitle: "HEAD destacado",
            detachedHeadBody: "Faça checkout de uma branch antes de abrir uma pull request.",
          },
          errors: {
            featureBranchRequired: "Crie uma branch de funcionalidade antes de abrir uma pull request.",
            openFailed: "Falha ao abrir pull request.",
            branchNameRequired: "Informe um nome de branch de funcionalidade.",
            createBranchFailed: "Falha ao criar branch de funcionalidade.",
            stackedFailed: "Falha ao concluir o fluxo de pull request.",
          },
        },
      },
    },
  },

  executionRuns: {
    newRun: {
      headerTitle: "Iniciar execução",
      sections: {
        intent: "Intenção",
        permissions: "Permissões",
        backends: "Motores",
        instructions: "Instruções",
      },
      intents: {
        review: "Revisão",
        plan: "Plano",
        delegate: "Delegar",
      },
      permissionModes: {
        readOnly: "Somente leitura",
        default: "Padrão",
      },
      instructionsPlaceholder: "O que o subagente deve fazer?",
      actions: {
        start: "Iniciar",
      },
      guidancePreview: "Prévia da orientação",
      a11y: {
        startRun: "Iniciar execução",
        cancel: "Cancelar",
        selectIntent: ({ intent }: { intent: string }) =>
          `Selecionar intenção ${intent}`,
        selectPermissionMode: ({ mode }: { mode: string }) =>
          `Selecionar permissões ${mode}`,
        toggleBackend: ({ backendId }: { backendId: string }) =>
          `Alternar backend ${backendId}`,
      },
    },
    details: {
      titles: {
        executionRun: "Execução",
        executionRunWithIntent: ({ intent }: { intent: string }) => `${intent} · execução`,
      },
      labels: {
        status: "Estado",
        statusValue: ({ value }: { value: string }) => `Status: ${value}`,
        runId: ({ value }: { value: string }) => `Run ID: ${value}`,
        backend: ({ value }: { value: string }) => `Backend: ${value}`,
        permissions: ({ value }: { value: string }) => `Permissions: ${value}`,
        mode: ({ value }: { value: string }) => `Mode: ${value}`,
        intent: "Intenção",
        backendId: "ID do backend",
        permissionMode: "Modo de permissões",
        retentionPolicy: "Política de retenção",
        runClass: "Classe de execução",
        ioMode: "Modo de E/S",
      },
      launchOrigin: {
        crossSession: ({ sessionId }: { sessionId: string }) => `Iniciado da sessão ${sessionId}`,
        externalCli: "Iniciado externamente pela CLI",
        externalMcp: "Iniciado externamente via MCP",
        externalAction: "Iniciado externamente por uma ação do Happier",
        externalUnknown: "Iniciado externamente (origem desconhecida)",
        legacyUnknown: "Origem de início desconhecida",
      },
      timestamps: {
        started: "Iniciado",
        finished: "Finalizado",
      },
    },
  },

        settingsActions: {
        aboutSubtitle: 'Escolha onde cada ação é exibida no app, na voz e nas integrações. Itens indisponíveis permanecem visíveis para que você entenda o que está bloqueado por recursos, privacidade ou suporte de runtime.',
        aboutFooter: 'Essas configurações se aplicam globalmente aos padrões da sua conta. Itens indisponíveis explicam por que um destino está bloqueado no momento.',
        searchPlaceholder: 'Pesquisar ações',
        detailSearchPlaceholder: 'Pesquisar superfícies',
        noResults: 'Nenhuma ação corresponde à sua pesquisa atual.',
        noTargetsMatch: 'Nenhuma superfície corresponde à sua pesquisa atual.',
        noDescription: 'Ainda não há descrição disponível.',
        requireApproval: 'Exigir aprovação',
        invalidActionTitle: 'Ação não encontrada',
        invalidActionSubtitle: 'Esta ação não está mais disponível nesta versão.',
        configureActionAccessibilityLabel: 'Configurar ação',
        approvalHelpTitle: 'Modos de aprovação',
        approvalHelpBody: "“Perguntar primeiro” exige aprovação antes de executar esta ação nessa superfície. Os controles do aplicativo podem mostrar uma caixa de confirmação. Para sessões de IA, a solicitação fica na superfície de aprovações existente e não aguarda em um modal. “Permitido” deixa a ação executar sem uma solicitação de aprovação.",
        toolExposure: {
            title: 'Exposição da ferramenta',
            footer: 'Controla se ações elegíveis aparecem como ferramentas diretas ou ficam disponíveis apenas pela descoberta de ações.',
            subtitle: 'Controla o registro de ferramenta direta para esta superfície.',
            disabledSubtitle: 'Ative esta superfície antes de alterar a exposição da ferramenta.',
            options: {
                default: {
                    subtitle: 'Siga o padrão do produto para esta superfície.',
                },
                defaultDiscoverableOnly: {
                    title: 'Usar padrão (somente descoberta)',
                },
                defaultDirect: {
                    title: 'Usar padrão (ferramenta direta)',
                },
                discoverableOnly: {
                    title: 'Somente descoberta',
                    subtitle: 'Disponível pela descoberta de ações sem adicionar uma ferramenta direta.',
                },
                direct: {
                    title: 'Ferramenta direta',
                    subtitle: 'Registra esta ação como uma ferramenta chamável diretamente.',
                },
            },
        },
        spawnPolicy: {
            title: 'Política de criação de sessões de IA',
            footer: 'Estes controles só se aplicam quando um assistente dentro de uma sessão do Happier cria outra sessão. As configurações herdadas da sessão pai continuam permitidas; itens negados rejeitam substituições explícitas com um erro claro.',
            toggles: {
                allowCustomDirectory: { title: 'Diretório personalizado', subtitle: 'Permite que o assistente escolha outro diretório de trabalho.' },
                allowCrossMachine: { title: 'Destinos entre máquinas', subtitle: 'Permite criar a sessão em outra máquina disponível.' },
                allowBackendTargetOverride: { title: 'Destino de backend', subtitle: 'Permite escolher outro agente ou destino de backend.' },
                allowModelOverride: { title: 'Modelo', subtitle: 'Permite escolher um modelo em vez de herdar o modelo pai.' },
                allowPermissionModeOverride: { title: 'Modo de permissão', subtitle: 'Permite substituições iguais ou inferiores. Escalações ainda são rejeitadas.' },
                allowAgentModeOverride: { title: 'Modo do agente', subtitle: 'Permite escolher um modo de agente ou sessão.' },
                allowConfigOptionOverrides: { title: 'Opções de configuração', subtitle: 'Permite opções do provedor, como esforço de raciocínio e fluxos de trabalho.' },
                allowProfileOverride: { title: 'Perfil', subtitle: 'Permite selecionar um perfil por id sem expor segredos.' },
                allowEnvironmentVariables: { title: 'Variáveis de ambiente', subtitle: 'Permite variáveis de ambiente explícitas em novas sessões.' },
                allowConnectedServicesOverride: { title: 'Serviços conectados', subtitle: 'Permite selecionar vínculos de serviços conectados por referência.' },
                allowMcpSelectionOverride: { title: 'Seleção MCP', subtitle: 'Permite substituir a seleção herdada de servidores MCP.' },
                allowTranscriptStorageOverride: { title: 'Armazenamento de transcrição', subtitle: 'Permite escolher um modo de armazenamento compatível.' },
            },
            permissionCeiling: {
                title: 'Teto de permissão',
                subtitle: 'Teto adicional opcional abaixo da permissão do chamador.',
                options: {
                    inherit: { title: 'Sem teto adicional', subtitle: 'Usa a permissão do chamador como único teto.' },
                    default: { title: 'Padrão', subtitle: 'Exige o comportamento normal de aprovação ou inferior.' },
                    acceptEdits: { title: 'Aceitar edições', subtitle: 'Permite edições automáticas, mas não bypass completo.' },
                    bypassPermissions: { title: 'Ignorar permissões', subtitle: 'Permite até bypass completo somente se o chamador também tiver.' },
                    plan: { title: 'Plano', subtitle: 'Limita sessões criadas a planejamento ou somente leitura.' },
                    'read-only': { title: 'Somente leitura', subtitle: 'Limita sessões criadas ao comportamento somente leitura.' },
                    'safe-yolo': { title: 'Yolo seguro', subtitle: 'Permite escritas automáticas seguras no espaço de trabalho.' },
                    yolo: { title: 'Modo yolo', subtitle: 'Permite até yolo somente se o chamador também tiver.' },
                },
            },
        },
        status: {
            allowed: ({ count }: { count: number }) => `${count} permitidas`,
            askFirst: ({ count }: { count: number }) => `${count} perguntar primeiro`,
            off: ({ count }: { count: number }) => `${count} desativadas`,
            unavailable: ({ count }: { count: number }) => `${count} indisponíveis`,
        },
        modes: {
            off: 'Desativado',
            askFirst: 'Perguntar primeiro',
            allowed: 'Permitido',
        },
        sections: {
            app: 'No app',
            voice: 'Voz',
            integrations: 'Integrações',
        },
        badges: {
            unavailable: 'Indisponível',
        },
        reasons: {
            voiceFeature: 'Ative as configurações do Assistente de voz para usar este destino.',
            voiceInventoryPrivacy: 'Ative Compartilhar inventário do dispositivo nas configurações de privacidade do Assistente de voz para usar este destino.',
            mcpFeature: 'Ative os servidores MCP para expor esta ação via MCP.',
            executionRunsFeature: 'Ative execution runs para usar esta ação ou destino.',
            memorySearchFeature: 'Ative a Pesquisa de memória local para usar esta ação.',
            sessionHandoffFeature: 'Ative o suporte a handoff de sessão para usar esta ação.',
            notAvailableInThisApp: 'Este destino ainda não é exibido neste cliente.',
        },
        targets: {
            session_header: {
                title: 'Cabeçalho da sessão',
                subtitle: 'Visível na barra de ferramentas do cabeçalho da sessão.',
            },
            session_action_menu: {
                title: 'Menu da sessão',
                subtitle: 'Visível no menu de ações da sessão.',
            },
            session_info: {
                title: 'Detalhes da sessão',
                subtitle: 'Visível na tela de informações da sessão.',
            },
            command_palette: {
                title: 'Paleta de comandos',
                subtitle: 'Visível na paleta global de comandos.',
            },
            slash_command: {
                title: 'Comando slash',
                subtitle: 'Disponível nos seletores de ação no estilo slash-command.',
            },
            agent_input_chips: {
                title: 'Chips do compositor',
                subtitle: 'Mostrados como chips rápidos perto da entrada do agente.',
            },
            voice_panel: {
                title: 'Painel de voz',
                subtitle: 'Mostrado no painel do assistente de voz.',
            },
            run_list: {
                title: 'Lista de execuções',
                subtitle: 'Visível nas listas de execution runs.',
            },
            run_card: {
                title: 'Cartões de execução',
                subtitle: 'Visível nos cartões de execution runs.',
            },
            voice_tool: {
                title: 'Ferramenta de voz',
                subtitle: 'Disponível para o agente de voz como ferramenta chamável.',
            },
            voice_action_block: {
                title: 'Bloco de ação de voz',
                subtitle: 'Mostrado dentro de blocos e affordances de ação de voz.',
            },
            session_agent: {
                title: 'Sessão de IA',
                subtitle: 'Controla as ferramentas disponíveis para o assistente em execução dentro de uma sessão do Happier.',
            },
            mcp: {
                title: 'MCP',
                subtitle: 'Controla clientes MCP externos que usam o catálogo de ações MCP do Happier.',
            },
            cli: {
                title: 'CLI de controle de sessão',
                subtitle: 'Disponível por meio da superfície CLI de controle de sessão.',
            },
            contextual_ui: {
                title: 'UI contextual',
                subtitle: 'Mostrado em superfícies contextuais da UI que não têm um posicionamento dedicado.',
            },
        },
    },

settingsSession: {
    localHistory: {
        title: "Histórico local",
        openHint: "Gerencie por quanto tempo os agentes guardam as transcrições em uma máquina.",
        never: "Nunca",
        neverHint: "O Claude Code não permite desativar a limpeza. Esta opção define um prazo de 100 anos e pode usar mais espaço em disco.",
        period: ({ days }: { days: number }) => `${days.toLocaleString()} dias`,
        accountPolicy: "A retenção da conta está ativa. Abra as configurações do Claude e selecione Manter configurações existentes.",
        unavailable: "Atualize o daemon para gerenciar o histórico local.",
    },
    terminalHostTitle: 'Host de terminal para novas sessões',
    terminalHostNone: 'Sem host de terminal',
    newSessionAfterSend: { title: "Depois de enviar", footer: "Escolha o que acontece ao enviar pelo editor de nova sessão. Mantenha Enviar pressionado para escolher a outra opção em uma única mensagem.", openTitle: "Abrir a sessão", openSubtitle: "Ir para a sessão assim que ela começar.", startAnotherTitle: "Ficar e começar outra", startAnotherSubtitle: "Continuar iniciando em segundo plano e abrir um novo rascunho." },
    newSessionDraftEntry: {
        title: 'Rascunhos de nova sessão',
        footer: 'Escolha se Nova sessão continua o rascunho deste dispositivo ou abre um novo.',
        resumeTitle: 'Retomar o rascunho anterior',
        resumeSubtitle: 'Continue o rascunho iniciado em Nova sessão neste dispositivo.',
        freshTitle: 'Começar sempre do zero',
        freshSubtitle: 'Abra um novo rascunho sempre que escolher Nova sessão.',
    },
	      sessionList: {
	          title: 'Lista de sessões',
	          footer: 'Personalize o que aparece em cada linha de sessão.',
	          tagsTitle: 'Tags da sessão',
	          tagsEnabledSubtitle: 'Controles de tags visíveis na lista de sessões',
	          tagsDisabledSubtitle: 'Controles de tags ocultos',
           agentActivityCountTitle: 'Contagem de agentes nas linhas',
           agentActivityCountEnabledSubtitle: 'Mostrar quantos agentes estão trabalhando em cada sessão',
           agentActivityCountDisabledSubtitle: 'Manter as linhas sem contagens de agentes',
	          workingStatusAnimatedTextTitle: 'Texto de trabalho animado',
	          workingStatusAnimatedTextEnabledSubtitle: 'Alterne verbos de trabalho enquanto uma sessão está em execução',
	          workingStatusAnimatedTextDisabledSubtitle: 'Mostre um rótulo fixo trabalhando... enquanto uma sessão está em execução',
	          backgroundWorkAttentionModeTitle: "Respostas não lidas durante o trabalho em segundo plano",
	          backgroundWorkAttentionModeSubtitle: "Escolha onde mostrar as respostas não lidas enquanto o trabalho continua em segundo plano. As solicitações dirigidas a você continuam precisando de atenção.",
	          backgroundWorkAttentionKeepWorkingTitle: "Manter o status de trabalho",
	          backgroundWorkAttentionKeepWorkingSubtitle: "Manter o status de trabalho e mostrar um ponto central azul para respostas não lidas",
	          backgroundWorkAttentionKeepWorkingUnreadTitle: "Mostrar o status não lido em Trabalhando",
	          backgroundWorkAttentionKeepWorkingUnreadSubtitle: "Manter as sessões em Trabalhando e mostrar o status não lido até você ler a resposta",
	          backgroundWorkAttentionShowUnreadTitle: "Mover sessões não lidas para Precisa de atenção",
	          backgroundWorkAttentionShowUnreadSubtitle: "Mover as sessões com respostas não lidas para Precisa de atenção enquanto o trabalho continua em segundo plano",
	          attentionPromotionModeTitle: 'Sessões que precisam de atenção',
	          attentionPromotionModeSubtitle: 'Escolha onde aparecem as sessões aguardando você ou prontas para revisão',
	          attentionPromotionModeOffTitle: 'Deixar na posição normal',
	          attentionPromotionModeOffSubtitle: 'Mantenha a lista exatamente como está agrupada e ordenada',
	          attentionPromotionModeGlobalTitle: 'Agrupar no topo',
	          attentionPromotionModeGlobalSubtitle: 'Mostra uma seção de atenção acima das demais',
	          attentionPromotionModeWithinGroupsTitle: 'Mover para o topo do grupo atual',
	          attentionPromotionModeWithinGroupsSubtitle: 'Mantenha as sessões na pasta ou workspace delas',
	          reminderAutoClearOnOpenTitle: "Limpar lembretes ao abrir",
	          reminderAutoClearOnOpenSubtitle: "Desative para remover manualmente os lembretes vencidos. Os futuros continuam agendados.",
	          attentionStandingDefaultTitle: 'Manter sessões em Precisa de atenção',
	          attentionStandingDefaultEnabledSubtitle: 'Cada sessão fica até você remover',
	          attentionStandingDefaultDisabledSubtitle: 'Mantenha as sessões uma de cada vez',
	          attentionStandingDefaultUnavailableSubtitle: 'Escolha primeiro um posicionamento em Sessões que precisam de atenção',
	          workingPlacementModeTitle: 'Sessões trabalhando',
	          workingPlacementModeSubtitle: 'Escolha onde aparecem as sessões que estão trabalhando agora',
	          workingPlacementModeOffTitle: 'Deixar na posição normal',
	          workingPlacementModeOffSubtitle: 'Mantenha as sessões trabalhando exatamente como estão agrupadas e ordenadas',
	          workingPlacementModeGlobalTitle: 'Agrupar no topo',
	          workingPlacementModeGlobalSubtitle: 'Mostra uma seção de trabalho abaixo das sessões que precisam de atenção',
	          workingPlacementModeWithinGroupsTitle: 'Mover para o topo do grupo atual',
	          workingPlacementModeWithinGroupsSubtitle: 'Mantenha as sessões trabalhando na pasta ou workspace delas',
	          narrowWorkingIndicatorTitle: 'Indicador de trabalho estreito',
	          narrowWorkingIndicatorSpinnerSelectedSubtitle: 'Mostre um indicador giratório pequeno e neutro nas linhas estreitas',
	          narrowWorkingIndicatorPulseSelectedSubtitle: 'Mostre um ponto pulsante nas linhas estreitas',
	          narrowWorkingIndicatorSpinnerTitle: 'Indicador giratório',
	          narrowWorkingIndicatorSpinnerSubtitle: 'Um indicador giratório compacto e neutro enquanto a sessão trabalha.',
	          narrowWorkingIndicatorPulseTitle: 'Ponto pulsante',
	          narrowWorkingIndicatorPulseSubtitle: 'Um ponto animado compacto enquanto a sessão trabalha.',
	          workingIndicatorTitle: 'Indicador de trabalho',
	          workingIndicatorSpinnerSelectedSubtitle: 'Mostrar um indicador giratório neutro pequeno enquanto as sessões trabalham',
	          workingIndicatorPulseSelectedSubtitle: 'Mostrar um ponto pulsante enquanto as sessões trabalham',
	          workingIndicatorSpinnerTitle: 'Indicador giratório',
	          workingIndicatorSpinnerSubtitle: 'Um indicador giratório compacto e neutro enquanto a sessão trabalha.',
	          workingIndicatorPulseTitle: 'Ponto pulsante',
	          workingIndicatorPulseSubtitle: 'Um ponto animado compacto enquanto a sessão trabalha.',
	          identityDisplayTitle: 'Identidade da sessão',
	          identityDisplaySubtitle: 'Escolha o que aparece antes dos nomes das sessões na lista.',
	          identityDisplayAvatarTitle: 'Avatar',
	          identityDisplayAvatarSubtitle: 'Mostra o avatar gerado de cada sessão.',
	          identityDisplayAgentLogoTitle: 'Logotipo do agente',
	          identityDisplayAgentLogoSubtitle: 'Mostra o logotipo do agente de cada sessão.',
	          identityDisplayNoneTitle: 'Nenhum',
	          identityDisplayNoneSubtitle: 'Oculta o marcador de identidade nas linhas de sessão.',
	          headerIdentityDisplayTitle: 'Identidade do cabeçalho',
	          headerIdentityDisplaySubtitle: 'Escolha o que aparece antes do título dentro de uma sessão.',
	          headerIdentityDisplayAvatarTitle: 'Avatar',
	          headerIdentityDisplayAvatarSubtitle: 'Mostrar o avatar gerado da sessão.',
	          headerIdentityDisplayAgentLogoTitle: 'Logótipo do agente',
	          headerIdentityDisplayAgentLogoSubtitle: 'Mostrar o logótipo do agente que executa a sessão.',
	          headerIdentityDisplayNoneTitle: 'Nenhum',
	          headerIdentityDisplayNoneSubtitle: 'Começar o cabeçalho pelo título da sessão.',
	          activeColorTitle: 'Cor ativa do título',
	          activeColorSubtitle: 'Escolha quais sessões usam a cor ativa do título.',
	          activeColorActivityAndAttentionTitle: 'Atividade e atenção',
	          activeColorActivityAndAttentionSubtitle: 'Use a cor ativa para sessões em andamento e sessões que precisam de atenção.',
	          activeColorAttentionOnlyTitle: 'Apenas atenção',
	          activeColorAttentionOnlySubtitle: 'Use a cor ativa apenas para sessões que precisam da sua atenção.',
	          activeColorAllActiveTitle: 'Todas as sessões ativas',
	          activeColorAllActiveSubtitle: 'Use a cor ativa para cada sessão ativa e conectada.',
	          folderSortModeTitle: 'Ordem das pastas',
	          folderSortModeSubtitle: 'Escolha como pastas e sessões compartilham a lista.',
	          folderSortModeFoldersFirstTitle: 'Pastas primeiro',
	          folderSortModeFoldersFirstSubtitle: 'Agrupe pastas acima das sessões em cada workspace ou pasta.',
	          folderSortModeMixedTitle: 'Misturado com sessões',
	          folderSortModeMixedSubtitle: 'Permita que pastas e sessões mantenham uma ordem compartilhada exata.',
	          sectionModeTitle: 'Seções de sessões',
	          sectionModeActivitySelectedSubtitle: 'Separe sessões ativas e inativas',
	          sectionModeSingleSelectedSubtitle: 'Mostre uma única seção de sessões agrupada por workspace',
	          sectionModeActivityTitle: 'Ativas e inativas',
	          sectionModeActivitySubtitle: 'Separe sessões por atividade antes de agrupá-las por workspace.',
	          sectionModeSingleTitle: 'Todas as sessões juntas',
	          sectionModeSingleSubtitle: 'Use uma única seção de sessões e mantenha o agrupamento por workspace para cada sessão.',
	          workspacePathDisplayTitle: 'Nomes dos workspaces',
	          workspacePathDisplayNameSelectedSubtitle: 'Mostrar o nome da última pasta por padrão',
	          workspacePathDisplayPathSelectedSubtitle: 'Mostrar o caminho completo do workspace',
	          workspacePathDisplayName: 'Nome da pasta',
	          workspacePathDisplayNameDescription: 'Use o último segmento do caminho, a menos que o workspace tenha sido renomeado.',
	          workspacePathDisplayPath: 'Caminho completo',
	          workspacePathDisplayPathDescription: 'Use o caminho formatado do workspace, a menos que ele tenha sido renomeado.',
	          workspaceFaviconsTitle: 'Favicons dos workspaces',
	          workspaceFaviconsEnabledSubtitle: 'Mostrar favicons detectados do projeto ao lado dos nomes dos workspaces',
	          workspaceFaviconsDisabledSubtitle: 'Ocultar favicons do projeto nos cabeçalhos dos workspaces',
	          workspaceMachineSubtitlesTitle: 'Nomes de máquina',
	          workspaceMachineSubtitlesEnabledSubtitle: 'Mostrar o nome da máquina abaixo dos workspaces quando necessário',
	          workspaceMachineSubtitlesDisabledSubtitle: 'Ocultar nomes de máquina dos cabeçalhos dos workspaces',
	      },
	      mobileWorkspaceExperience: {
	          groupTitle: 'Área de trabalho móvel',
	          groupFooter: 'Controla como as telas de sessão são organizadas em celulares.',
	          title: 'Modo cockpit',
	          subtitle: 'Escolha o layout de telefone usado dentro das sessões.',
	          options: {
	              cockpitTitle: 'Painel de controle',
	              cockpitSubtitle: 'Use abas inferiores para chat, arquivos, Git, abas e terminal.',
	              classicTitle: 'Clássico',
	              classicSubtitle: 'Use o layout de sessão anterior.',
	          },
	      },
	      cockpitSwipeNavigation: {
	          title: 'Deslizar entre sessões',
	          enabledSubtitle: 'Deslize sobre a barra inferior para trocar de sessão',
	          disabledSubtitle: 'Deslizes na barra inferior não trocam de sessão',
	      },
	      input: {
	          title: 'Aparência da entrada',
	          footer: 'Configure a aparência da barra de entrada do agente.',
	      },
          detailedBehavior: {
              title: 'Comportamento detalhado da sessão',
              footer: 'Abra páginas focadas para compositor, limites do provedor, retomada e terminal.',
          },
          rootGroups: {
              launchDefaults: { title: 'Padrões de nova sessão', footer: 'Escolha como novas sessões começam e quais escolhas são lembradas.' },
              listOrganization: { title: 'Organização da lista de sessões', footer: 'Controle ordenação, agrupamento, seções, sessões inativas e padrões do painel no desktop.' },
              rowDetails: { title: 'Detalhes das linhas de sessão', footer: 'Escolha quais rótulos e detalhes visuais aparecem em cada linha de sessão.' },
              activitySignals: { title: 'Sinais de atividade e status', footer: 'Controle como sessões ativas, em execução e que precisam de atenção são destacadas.' },
              mobileLayout: { title: 'Layout móvel da sessão', footer: 'Escolha o layout de telefone usado dentro das sessões. No modo cockpit, deslizar para a esquerda ou para a direita sobre a barra inferior vai para a próxima sessão ou a anterior, na ordem da lista que você viu por último.' },
              agentPersonalization: { title: 'Instruções de prompt do agente', footer: 'Controle instruções que pedem aos agentes para nomear sessões e sugerir respostas.' },
          },
          composer: {
              title: 'Compositor e envio',
              entrySubtitle: 'Enter para enviar, histórico, aparência do compositor e envio com agente ocupado.',
          },
          providerLimits: {
              title: 'Limites e uso do provedor',
              entrySubtitle: 'Recuperação de limite de uso e medidor de uso ao lado do compositor.',
          },
          resume: {
              title: 'Retomada e transferência',
              entrySubtitle: 'Retomada por replay do transcript e padrões para mover sessões entre máquinas.',
          },
          runtime: {
              title: 'Runtime e terminal',
              entrySubtitle: 'Tmux, janelas do Windows Terminal e compatibilidade do Terminal Connect.',
          },
      banners: {
          title: 'Avisos',
          footer: 'Os avisos acima do campo de mensagem podem ser recolhidos num emblema de estado. Escolha se isso fica memorizado.',
          rememberVisibilityTitle: 'Memorizar a visibilidade dos avisos',
          rememberVisibilitySubtitle: 'Os avisos que fechar continuam ocultos em todas as sessões neste dispositivo.',
          resetHiddenTitle: 'Mostrar todos os avisos ocultos',
          resetHiddenSubtitle: 'Limpe os avisos ocultos neste dispositivo.',
      },
      inputBehavior: {
          keepFocusTitle: "Manter o editor em foco ao enviar",
          keepFocusSubtitle: "Permaneça no campo de mensagem para escrever a próxima em seguida.",
          typeToFocusTitle: "Escrever de qualquer lugar",
          typeToFocusSubtitle: "Comece a digitar fora de um campo de texto para ir ao campo de mensagem.",
          title: 'Comportamento da entrada',
          footer: 'Configure enviar com Enter e o comportamento do histórico de mensagens.',
          enterToSendEnabledNativeSubtitle: 'Pressione Enter para enviar',
      },
      windows: {
          title: 'Windows',
          defaultModeTitle: 'Modo remoto padrão do Windows',
          windowNameTitle: 'Nome da janela do Windows Terminal',
          windowNamePlaceholder: 'happier',
          windowNameHint: 'Sessões abertas no Windows Terminal usam esta janela nomeada para que novas sessões possam aparecer como abas.',
      },
      advanced: {
          title: 'Avançado',
      },
      messageSending: {
        inactiveResumePolicyTitle: "Retomada automática após o envio",
        inactiveResumePolicySubtitle: "Escolha o que o Happier deve fazer após enviar para uma sessão inativa.",
        inactiveResumePolicy: {
          whenAvailableTitle: "Agora ou quando a máquina voltar",
          whenAvailableSubtitle: "Retomar imediatamente se estiver acessível; caso contrário, processar quando o daemon se reconectar.",
          onlineOnlyTitle: "Somente se a máquina estiver online",
          onlineOnlySubtitle: "Tentar uma vez ao enviar. Se indisponível, manter a mensagem na fila.",
          manualTitle: "Nunca automaticamente",
          manualSubtitle: "Sempre manter as mensagens na fila até você retomar a sessão.",
        },
        title: "Envio de mensagens",
        footer: 'Escolha o que acontece quando você envia uma mensagem enquanto o agente trabalha.',
        busySend: {
          addToTurnTitle: 'Inserir no turno atual',
          addToTurnSubtitle: 'O agente lê na hora e continua trabalhando, como digitar no próprio terminal dele. Se não puder aceitar no meio do turno, a mensagem espera em Pendentes até o turno terminar.',
          waitForTurnTitle: 'Enfileirar até o turno terminar',
          waitForTurnSubtitle: 'Mantém a mensagem em Pendentes, onde você pode editá-la ou reordená-la, e envia quando o turno terminar.',
          interruptTitle: 'Interromper e enviar',
          interruptSubtitle: 'Para o que o agente está fazendo e envia a mensagem na hora.',
        },
        inactiveSessionsTitle: 'Sessões inativas',
        inactiveSessionsFooter: 'Vale quando você envia para uma sessão cujo agente parou ou cuja máquina está offline.',
        pendingDeliveryTimingTitle: "Tempo da fila pendente",
        pendingDeliveryTimingFooter:
          "Escolha se as mensagens pendentes são enviadas quando a resposta principal estiver pronta ou aguardam até toda atividade de runtime acompanhada ficar inativa.",
        pendingDeliveryTiming: {
          afterForegroundReadyTitle: "Depois da resposta principal",
          afterForegroundReadySubtitle:
            "Envia mensagens pendentes assim que o agente puder aceitar o próximo turno.",
          afterRuntimeIdleTitle: "Quando o runtime estiver inativo",
          afterRuntimeIdleSubtitle:
            "Mantém mensagens pendentes aguardando enquanto ainda houver atividade de runtime acompanhada.",
        },
        nonSteerablePromptTitle: 'Quando uma mensagem não pode direcionar o turno ativo',
        nonSteerablePromptFooter: 'Mudanças do modo de permissões e /clear ou /compact não podem ser aplicadas no meio do turno. Escolha o que o Happier faz com essas mensagens enquanto o agente está ocupado.',
        nonSteerablePrompt: {
          askTitle: 'Perguntar sempre',
          askSubtitle: 'Oferecer “Interromper e enviar agora” ou “Colocar na fila para depois do turno”.',
          queueSilentlyTitle: 'Enfileirar silenciosamente',
          queueSilentlySubtitle: 'Colocar a mensagem em Pendentes sem perguntar.',
          offTitle: 'Desativado (legado)',
          offSubtitle: 'Enviar como antes mesmo que a mudança não possa ser aplicada no meio do turno.',
        },
      },
      usageLimitRecovery: {
        title: "Recuperação de limite de uso",
        footer:
          "Escolha o que o Happier faz quando um provedor pede para esperar antes de continuar.",
        modeTitle: "Quando um limite de uso é atingido",
        askTitle: "Perguntar sempre",
        askSubtitle: "Mostra ações da sessão antes de esperar ou tentar novamente.",
        askSelectedSubtitle: "Perguntar antes de esperar ou tentar novamente.",
        autoWaitTitle: "Continuar automaticamente",
        autoWaitSubtitle:
          "Esperar e retomar quando o provedor informar que o uso está disponível novamente.",
        autoWaitSelectedSubtitle: "Esperar e retomar automaticamente.",
        resumePromptTitle: "Prompt de continuação",
        resumePromptStandardTitle: "Enviar prompt de continuação",
        resumePromptStandardSubtitle:
          "Após a recuperação, pedir ao provedor que continue a partir do contexto interrompido.",
        resumePromptStandardSelectedSubtitle:
          "Enviar um prompt de continuação após a recuperação.",
        resumePromptOffTitle: "Não enviar automaticamente",
        resumePromptOffSubtitle:
          "Deixar a sessão aguardando entrada manual após a recuperação.",
        resumePromptOffSelectedSubtitle:
          "Aguardar entrada manual após a recuperação.",
        resumePromptCustomTitle: "Enviar prompt personalizado",
        resumePromptCustomSubtitle:
          "Após a recuperação, enviar seu próprio prompt de continuação.",
        resumePromptCustomSelectedSubtitle:
          "Enviar um prompt de continuação personalizado após a recuperação.",
        customResumePromptTitle: "Prompt de continuação personalizado",
        customResumePromptPlaceholder: "Continue de onde parou.",
      },
      providerUsageGauge: {
          numberTitle: "Número no centro dos anéis",
          numberSubtitle: "Escolha o limite para o número nos anéis. Se indisponível, será usado o limite mais restritivo.",
        title: "Uso do provedor",
        footer:
          "Escolha os indicadores do editor para todas as contas. Eles respeitam os limites selecionados em cada pool. Os favoritos adicionam indicadores para a conta ativa.",
        visibilityTitle: "Mostrar medidor de uso do provedor",
        visibilityEnabledSubtitle:
          "Mostra a cota restante do provedor ao lado do compositor quando disponível.",
        visibilityHiddenSubtitle: "Oculta a cota do provedor no compositor.",
        windowTitle: "Janelas dos indicadores",
        labelsTitle: 'Mostrar etiquetas de uso',
        labelsSubtitle: 'Identificar os indicadores de contexto e do provedor.',
        windowMostConstrainedTitle: "Mais limitada",
        windowMostConstrainedSubtitle:
          "Mostra a janela de cota confiável com menos cota restante.",
        windowDailyTitle: "Diária",
        windowDailySubtitle: "Prefere a janela de cota diária.",
        windowWeeklyTitle: "Semanal",
        windowWeeklySubtitle: "Prefere a janela de cota semanal.",
        windowSessionTitle: "Janela curta",
        windowSessionSubtitle: "Mostrar janelas curtas de cota, como um limite de cinco horas.",
        windowPrimaryTitle: "Primária",
        windowPrimarySubtitle: "Prefere a janela de cota primária do provedor.",
        windowSecondaryTitle: "Secundária",
        windowSecondarySubtitle: "Prefere a janela de cota secundária do provedor.",
      },
      thinking: {
        title: "Pensamento",
        footer:
          "Controla como as mensagens de pensamento do agente aparecem na transcrição da sessão.",
          displayModeTitle: "Exibição do pensamento",
          displayMode: {
            inlineSummaryTitle: "Em linha (resumo)",
            inlineSummarySubtitle: "Mostra um resumo de uma linha; toque para expandir.",
            inlineTitle: "Em linha (completo)",
            inlineSubtitle: "Mostra a mensagem de pensamento completa diretamente na transcrição.",
            toolTitle: "Cartão de ferramenta",
            toolSubtitle:
              "Mostrar mensagens de pensamento como um cartão de ferramenta de Raciocínio.",
            hiddenTitle: "Oculto",
            hiddenSubtitle: "Ocultar mensagens de pensamento da transcrição.",
          },
              inlineChromeTitle: "Cartões de pensamento",
              inlineChromeSubtitle: "Mostra o pensamento em linha com um fundo de cartão sutil.",
        },
      toolRendering: {
        title: "Renderização de ferramentas",
          footer:
            "Controla quanto detalhe de ferramenta é mostrado na linha do tempo da sessão. É uma preferência de UI; não altera o comportamento do agente.",
          defaultToolDetailLevelTitle: "Nível de detalhe padrão",
          expandedToolDetailLevelTitle: "Nível de detalhe ao expandir",
          cardTapActionTitle: "Ação ao tocar",
          timelineChrome: {
            title: "Estilo de ferramentas na linha do tempo",
            cardsTitle: "Cartões",
          cardsSubtitle:
            "Cartões de ferramentas com conteúdo inline (com base no nível de detalhe).",
          activityFeedTitle: "Feed de ferramentas",
          activityFeedSubtitle:
            "Linhas compactas otimizadas para alta densidade de ferramentas.",
        },
        cardDensity: {
          title: "Densidade dos cartões",
          comfortableTitle: "Confortável",
          comfortableSubtitle: "Mais espaçamento e separação mais clara.",
          compactTitle: "Compacto",
          compactSubtitle: "Cabeçalhos mais enxutos e menos padding.",
        },
        activityFeed: {
          defaultDetailTitle: "Detalhe padrão (feed de ferramentas)",
          expandedDetailTitle: "Detalhe expandido (feed de ferramentas)",
          tapActionTitle: "Ação ao tocar (feed de ferramentas)",
          tapAction: {
            expandTitle: "Expandir",
            expandSubtitle: "Toque expande ou recolhe detalhes inline.",
            openTitle: "Abrir",
            openSubtitle: "Toque abre a tela de visão completa da ferramenta.",
          },
          defaultExpandedTitle: "Expandido por padrão",
          defaultExpandedSubtitle:
            "Expandir linhas de ferramentas por padrão no feed de ferramentas.",
        },
        localControlDefaultTitle: "Padrão (controle local)",
        showDebugByDefaultTitle: "Mostrar debug por padrão",
        showDebugByDefaultSubtitle:
          "Expandir automaticamente payloads brutos na visão completa da ferramenta.",
      },
      transcript: {
        title: "Transcrição",
        entrySubtitle: "Abrir configurações da transcrição",
        footer:
          "Personalize como os chats são exibidos e como a transcrição se comporta.",
        codeDiffs: 'Código e diffs',
        codeDiffsFooter: 'Configure como o código e o conteúdo de diff são exibidos na transcrição.',
        layoutTitle: "Disposição",
        layoutFooter:
          "Escolha entre uma transcrição linear e o agrupamento por turnos.",
        layoutPickerTitle: "Layout da transcrição",
        messageTimestampsTitle: "Mostrar hora e data abaixo das mensagens",
        messageTimestampsSubtitle:
          "Exibe o carimbo de data e hora de cada mensagem do usuário e do assistente abaixo da mensagem.",
        messageTimestamps: {
          hoverWebHiddenMobileTitle: "Ao passar o mouse na web, oculto no celular",
          hoverWebHiddenMobileSubtitle:
            "Mostrar carimbos de data e hora com as ações da mensagem na web e ocultá-los no celular.",
          hoverWebAlwaysMobileTitle: "Ao passar o mouse na web, sempre no celular",
          hoverWebAlwaysMobileSubtitle:
            "Mostrar carimbos de data e hora com as ações da mensagem na web e mantê-los visíveis no celular.",
          alwaysTitle: "Sempre visível",
          alwaysSubtitle: "Sempre mostrar carimbos de data e hora abaixo das mensagens da transcrição.",
          neverTitle: "Nunca",
          neverSubtitle: "Ocultar carimbos de data e hora abaixo das mensagens da transcrição.",
        },
        hideSuggestedRepliesTitle: "Ocultar respostas sugeridas após responder",
        hideSuggestedRepliesSubtitle: "Remove os botões de resposta de um agente quando você envia uma mensagem depois. Desative para manter todos visíveis.",
        messageActions: {
          groupTitle: 'Ações de mensagem',
          groupFooter: 'Configure a seleção de mensagens e as ações de encaminhamento na transcrição.',
          selectionEnabled: {
            title: 'Ativar seleção de mensagens',
            subtitle: 'Mostrar um ícone de seleção sob as mensagens para copiar ou encaminhar em lote',
          },
          sendToSessionEnabled: {
            title: 'Ativar Enviar para sessão',
            subtitle: 'Mostrar uma ação de envio em lote que adiciona as mensagens selecionadas ao rascunho de outra sessão',
          },
          template: {
            title: 'Modelo para enviar à sessão',
            subtitle: 'Use {{MESSAGES}}, {{SELECTED_COUNT}} e {{SOURCE_SESSION_NAME}} como placeholders',
            placeholder: '{{MESSAGES}}',
            warningMissingPlaceholder: 'Dica: adicione {{MESSAGES}} para controlar onde as mensagens selecionadas aparecem',
          },
          bulkCopyFormat: {
            title: 'Formato de cópia',
            subtitle: 'Como formatar mensagens copiadas',
            markdownLabeled: 'Markdown com rótulos de função (recomendado)',
            plain: 'Texto simples',
          },
        },
        layout: {
          linearTitle: "Lista",
          linearSubtitle: "Mostrar mensagens como uma lista plana.",
          turnsTitle: "Turnos",
          turnsSubtitle: "Agrupar mensagens em turnos usuário/assistente.",
        },
        toolCallsGroupTitle: "Agrupar chamadas de ferramenta",
        toolCallsGroupSubtitle:
          "Compactar chamadas de ferramenta em uma seção de chamadas de ferramenta dentro de cada turno.",
        toolCallsGroupBackgroundTitle: "Fundo do grupo de chamadas",
        toolCallsGroupBackgroundSubtitle:
          "Mostrar um fundo atrás de grupos de chamadas no modo de feed de ferramentas.",
        toolAppearanceTitle: "Aparência das ferramentas",
        toolAppearanceSubtitle:
          "Personalize como as ferramentas aparecem na transcrição.",
        motionTitle: "Movimento",
        motionFooter: "Controle animações na transcrição.",
        motionPickerTitle: "Animações",
        motion: {
          offTitle: "Desativado",
          offSubtitle: "Desativar animações da transcrição.",
          subtleTitle: "Sutil (padrão)",
          subtleSubtitle: "Movimento mínimo e rápido para novas atividades.",
          fullTitle: "Completo",
          fullSubtitle: "Movimento e transições mais expressivos.",
        },
        advancedMotionTitle: "Movimento avançado…",
        advancedMotionSubtitle:
          "Ajuste janela de frescor e alternâncias de animação.",
        scrollTitle: "Rolagem",
        scrollFooter:
          "Controle o fixar no final e o comportamento de pular para o final.",
          scrollPinTitle: "Fixar no final",
          scrollPinSubtitle: "Seguir novas mensagens enquanto você estiver no final.",
          jumpToBottomTitle: "Pular para o final",
          jumpToBottomButtonLabel: "Pular para o final",
          jumpToBottomButtonNewActivityLabel: ({ count }: { count: number }) => `${count} ${count === 1 ? "novo item de atividade" : "novos itens de atividade"}, pular para o final`,
          jumpToBottomSubtitle:
            "Mostrar um botão quando você rolar para cima e novas atividades chegarem.",
            advancedScrollTitle: "Rolagem avançada…",
          advancedScrollSubtitle: "Ajuste limites e contadores.",
          advancedTitle: "Avançado…",
          advancedSubtitle: "Controles de desempenho e depuração.",
          advanced: {
            turnGroupingTitle: "Agrupamento por turnos",
            turnGroupingFooter:
            "Controla como os grupos de chamadas de ferramenta são formados dentro dos turnos.",
            performanceTitle: "Desempenho",
            performanceFooter: "Controles de desempenho para streaming e listas.",
            coalesceEnabledTitle: "Agrupar atualizações em streaming",
            coalesceEnabledSubtitle:
              "Agrupa atualizações de socket para manter a rolagem fluida.",
            coalesceWindowTitle: "Janela de agrupamento",
            coalesceWindowSubtitle: ({ value }: { value: string }) => `Atual: ${value}ms`,
            coalesceWindowPromptTitle: "Janela de agrupamento (ms)",
            coalesceWindowPromptBody:
              "Defina com que frequência as atualizações agrupadas são aplicadas ao store.",
            coalesceMaxBatchTitle: "Tamanho máximo do lote",
            coalesceMaxBatchSubtitle: ({ value }: { value: string }) => `Atual: ${value}`,
            coalesceMaxBatchPromptTitle: "Tamanho máximo do lote",
            coalesceMaxBatchPromptBody:
              "Defina um limite superior de mensagens aplicadas em um único flush.",
            streamingPartialOutputTitle: "Mostrar saída parcial em streaming",
            streamingPartialOutputSubtitle:
              "Quando desativado, as mensagens do assistente só aparecem após a conclusão.",
            thinkingPulseStaleTitle: "Janela de expiração do pensamento",
            thinkingPulseStaleSubtitle: ({ value }: { value: string }) => `Atual: ${value}ms`,
            thinkingPulseStalePromptTitle: "Janela de expiração do pensamento (ms)",
            thinkingPulseStalePromptBody:
              "Oculta o pensamento ativo após este tempo sem atualizações.",
          toolCallsStrategyTitle: "Estratégia de agrupamento de chamadas",
          toolCallsStrategy: {
            consecutiveTitle: "Ferramentas consecutivas (padrão)",
            consecutiveSubtitle:
              "Agrupar apenas chamadas consecutivas em chamadas de ferramenta.",
            allToolsTitle: "Todas as ferramentas no turno",
            allToolsSubtitle:
              "Agrupar todas as ferramentas de um turno em uma única seção de chamadas de ferramenta.",
          },
            toolCallsCollapsedPreviewCountTitle: "Prévia (recolhido)",
            toolCallsCollapsedPreviewCountSubtitle: ({ value }: { value: string }) => `Mostrar as últimas ${value} ferramentas quando Chamadas de ferramenta estiver recolhida.`,
            toolCallsCollapsedPreviewCount: {
              offTitle: "Desativado",
              offSubtitle: "Mostrar apenas o cabeçalho de chamadas de ferramenta.",
              oneTitle: "1 ferramenta",
              oneSubtitle: "Mostrar a ferramenta mais recente como linha de prévia.",
              twoTitle: "2 ferramentas",
              twoSubtitle: "Mostrar as 2 ferramentas mais recentes como linhas de prévia.",
              threeTitle: "3 ferramentas",
              threeSubtitle: "Mostrar as 3 ferramentas mais recentes como linhas de prévia.",
              countTitle: ({ value }: { value: string }) => `${value} ferramentas`,
              countSubtitle: ({ value }: { value: string }) =>
                `Mostrar as ${value} ferramentas mais recentes como linhas de prévia.`,
            },
          motionTitle: "Movimento (avançado)",
          motionFooter:
            "As animações são limitadas pelo frescor para manter o histórico estável.",
          freshnessTitle: "Janela de frescor",
          freshnessSubtitle: ({ value }: { value: string }) => `Atual: ${value}ms`,
          freshnessPromptTitle: "Janela de frescor (ms)",
          freshnessPromptBody:
            "Defina por quanto tempo novos itens ficam “frescos” para animações.",
          animateNewItemsTitle: "Animar novos itens",
          animateNewItemsSubtitle:
            "Animar novas mensagens e ferramentas recebidas por streaming.",
          animateToolExpandCollapseTitle:
            "Animar expandir/recolher ferramentas",
          animateToolExpandCollapseSubtitle:
            "Animar transições inline de expandir/recolher.",
          animateToolExpandCollapseFreshOnlyTitle:
            "Expandir/recolher apenas frescos",
          animateToolExpandCollapseFreshOnlySubtitle:
            "Animar expandir/recolher apenas para ferramentas frescas.",
          animateThinkingTitle: "Animar pensamento",
          animateThinkingSubtitle:
            "Animar mensagens de pensamento em streaming quando visíveis.",
          scrollTitle: "Rolagem (avançado)",
          scrollFooter:
            "Ajuste limites de fixação e comportamento de pulo.",
          pinOffsetTitle: "Limite de offset fixado",
          pinOffsetSubtitle: ({ value }: { value: string }) => `Atual: ${value}px`,
          pinOffsetPromptTitle: "Limite de offset fixado (px)",
          pinOffsetPromptBody:
            "Defina a distância do final que ainda conta como fixado.",
          autoFollowTitle: "Acompanhar automaticamente quando fixado",
          autoFollowSubtitle:
            "Quando fixado, acompanhar automaticamente novas atividades.",
          jumpMinNewCountTitle: "Mínimo de novos para o botão",
          jumpMinNewCountSubtitle: ({ value }: { value: string }) => `Atual: ${value}`,
          jumpMinNewCountPromptTitle: "Mínimo de novos (botão)",
          jumpMinNewCountPromptBody:
            "Mostrar o botão de pular para o final somente após este número de novos itens.",
          jumpAnimateScrollTitle: "Animar pulo para o final",
          jumpAnimateScrollSubtitle:
            "Animar a rolagem ao pular para o final.",
        },
      },
        toolDetailOverrides: {
          title: "Substituições de detalhe de ferramenta",
          entrySubtitle: "Substituir ferramentas individuais",
          footer:
            "Substitua o nível de detalhe para ferramentas específicas. As substituições se aplicam ao nome canônico da ferramenta (V2) após a normalização legada.",
          expandedTitle: "Substituições de detalhe expandido",
          expandedFooter: "Substitua o nível de detalhe expandido para ferramentas específicas.",
        },
      permissions: {
        title: "Permissões",
        entrySubtitle: "Abrir configurações de permissões",
        footer:
          "Configure permissões padrão e como as mudanças se aplicam às sessões em execução.",
        promptSurfaceTitle: "Solicitações de permissão",
        promptSurfaceFooter:
          "Escolha onde os pedidos de aprovação aparecem durante uma sessão.",
        applyChangesFooter:
          "Escolha quando as mudanças de permissão entram em vigor para sessões em execução.",
        backendFooter:
          "Defina o modo de permissão padrão usado ao iniciar sessões com este backend.",
        defaultPermissionModeTitle: "Modo de permissão padrão",
        promptSurface: {
          composerTitle: "Perto do compositor (recomendado)",
          composerSubtitle: "Mostrar cartões ricos perto do input.",
          transcriptTitle: "Na transcrição",
          transcriptSubtitle:
            "Mostrar prompts de permissão dentro das mensagens de ferramenta.",
          bothTitle: "Ambos",
          bothSubtitle:
            "Mostrar perto do compositor e dentro da transcrição.",
        },
        applyTiming: {
          immediateTitle: "Aplicar imediatamente",
          nextPromptTitle: "Aplicar na próxima mensagem",
        },
      },
      subAgentGuidanceEntry: {
        openSubtitle: "Abrir configurações de sub-agente",
      },
      handoff: settingsSessionHandoffTranslationExtensions.pt,
      sessionCreation: {
        title: "Modal de nova sessão",
        footer: "Escolha como o modal de nova sessão abre e como os atalhos do projeto o preparam.",
        modalModeTitle: "Modo do modal de nova sessão",
        modalModeSimpleTitle: "Simples",
        modalModeSimpleSubtitle: "Abre o modal compacto centrado no compositor.",
        modalModeWizardTitle: "Assistente",
        modalModeWizardSubtitle: "Abre a configuração guiada com seletores separados.",
        wizardModeTitle: "Modo assistente",
        wizardModeEnabledSubtitle: "Abre a configuração guiada com seletores separados.",
        wizardModeDisabledSubtitle: "Usa o modal compacto centrado no compositor.",
        rememberLastProjectSelectionsTitle: "Lembrar as últimas seleções de sessão do projeto",
        rememberLastProjectSelectionsEnabledSubtitle:
          "Os atalhos do projeto reutilizam a máquina, pasta, motor, modelo e opções da sessão mais recente.",
        rememberLastProjectSelectionsDisabledSubtitle:
          "Os atalhos do projeto só preselecionam a máquina e a pasta do projeto.",
        rememberLastEngineSelectionsTitle: "Lembrar o último modelo e opções de cada motor",
        rememberLastEngineSelectionsEnabledSubtitle:
          "Novas sessões restauram o último modelo, modo e opções de motor selecionados nesta conta.",
        rememberLastEngineSelectionsDisabledSubtitle:
          "Novas sessões usam os padrões, a menos que um atalho de projeto ou rascunho forneça uma configuração.",
        wizardSettingsTitle: "Assistente de nova sessão",
        wizardSettingsSubtitle: "Escolha se cada seletor do assistente aparece como lista ou menu suspenso.",
        wizardDispositionTitle: "Disposição do assistente",
        wizardDispositionSubtitle: "Escolha quais seletores do assistente aparecem como listas ou menus suspensos.",
        wizardLayoutTitle: "Layout do assistente",
        wizardLayoutFooter: "Controla como as seções do assistente são organizadas em telas largas.",
        wizardColumnsTitle: "Layout em duas colunas",
        wizardColumnsEnabledSubtitle: "Coloca seletores relacionados lado a lado em telas largas.",
        wizardColumnsDisabledSubtitle: "Empilha todos os seletores do assistente em uma coluna.",
        defaultWorktreeTitle: "Criar um worktree para novas sessões",
        defaultWorktreeEnabledSubtitle: "Inicie cada nova sessão Git em um novo worktree.",
        defaultWorktreeDisabledSubtitle: "Inicie novas sessões Git na pasta selecionada.",
        wizardPresentationTitle: "Layout dos seletores do assistente",
        wizardPresentationFooter:
          "Auto mantém seções curtas como listas e muda seções longas para menus suspensos pesquisáveis.",
        wizardPresentationAutoTitle: "Auto",
        wizardPresentationAutoSubtitle:
          "Deixe o Happier escolher o melhor layout para a quantidade de conteúdo.",
        wizardPresentationListTitle: "Lista",
        wizardPresentationListSubtitle: "Mostre todas as linhas diretamente no assistente.",
        wizardPresentationDropdownTitle: "Menu suspenso",
        wizardPresentationDropdownSubtitle: "Mostre uma linha compacta que abre o seletor completo.",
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
              planStepsGuidanceTitle: 'Pedir aos agentes que mantenham um plano',
              planStepsGuidanceDescription: 'Os agentes listam as etapas de trabalhos mais longos e marcam o progresso, para que você possa acompanhar.',
              visualSuggestionsTitle: 'Sugerir recursos visuais',
              visualSuggestionsDescription: 'Os agentes podem responder com um gráfico, uma tabela ou um diagrama quando isso explicar mais do que texto. Você ainda pode pedir um a qualquer momento.',
          },
      defaultPermissions: {
        title: "Permissões padrão",
        footer:
          "Aplica-se ao iniciar uma nova sessão. Perfis podem sobrescrever opcionalmente.",
        applyPermissionChangesTitle: "Aplicar mudanças de permissão",
        applyPermissionChangesImmediateSubtitle:
          "Aplicar imediatamente para sessões em execução (atualiza metadados da sessão).",
        applyPermissionChangesNextPromptSubtitle: "Aplicar somente na próxima mensagem.",
      },
          defaultStorage: {
              title: 'Tipo de sessão padrão',
              footer: 'Escolha se novas sessões começam como sessões do Happier ou sessões diretas apoiadas pelo provedor.',
              globalTitle: 'Padrão global',
              persistedSubtitle: 'Armazene novas sessões no Happier e sincronize-as entre dispositivos por padrão.',
              directSubtitle: 'Inicie sessões diretas vinculadas à máquina quando o provedor oferecer suporte.',
              globalSubtitle: ({ label }: { label: string }) => `Padrão global: ${label}`,
              useGlobalDefault: 'Usar padrão global',
              currently: ({ label }: { label: string }) => `Atual: ${label}`,
          },
      replayResume: {
        title: "Retomada por replay",
        footer:
          "Quando a retomada do fornecedor não estiver disponível, opcionalmente repita mensagens recentes da transcrição em uma nova sessão como contexto.",
        enabledTitle: "Ativar retomada por replay",
        enabledSubtitleOn:
          "Oferecer retomada por replay quando a retomada do fornecedor não estiver disponível.",
        enabledSubtitleOff: "Não oferecer retomada por replay.",
        strategyTitle: "Estratégia de replay",
        strategy: {
          recentTitle: "Mensagens recentes",
          recentSubtitle: "Usar apenas as mensagens mais recentes da transcrição.",
          summaryRecentTitle: "Resumo + recentes (experimental)",
          summaryRecentSubtitle:
            "Incluir um resumo curto e mensagens recentes (melhor esforço).",
        },
        summaryRunner: {
          title: "Gerador de resumos (sob demanda)",
          backendTitle: "Motor",
          backendPlaceholder: "claude (ex.)",
          searchBackendsPlaceholder: "Buscar backends…",
          modelTitle: "Modelo (LLM)",
          modelPlaceholder: "default (ex.)",
          searchModelsPlaceholder: "Buscar modelos…",
          notSet: "Não definido",
          customTitle: "Personalizado",
          customBackendIdSubtitle: "Informe um id de backend (ex.: claude).",
          customModelIdSubtitle: "Informe um id de modelo (ex.: default).",
          requiresModelNotice: "Escolha abaixo um modelo de resumo. Sem ele, o replay usa apenas as mensagens recentes.",
          requiresExecutionRunsNotice: "Resumos precisam de execuções, que estão desativadas nesta conta. O replay usará apenas as mensagens recentes.",
        },
        recentMessagesTitle: "Mensagens recentes a incluir",
        recentMessagesPlaceholder: "16",
        maxSeedCharsTitle: "Limite de seed (caracteres)",
        maxSeedCharsPlaceholder: "50000",
        maxSeedCharsRange: ({ min, max }: { min: number; max: number }) => `Entre ${min} e ${max} caracteres. Um número fora deste intervalo é guardado como o limite mais próximo.`,
      },
      toolDetailLevel: {
        titleOnlyTitle: "Somente título",
        titleOnlySubtitle:
          "Mostrar apenas o nome da ferramenta na linha do tempo (sem subtítulo, sem corpo).",
        compactTitle: "Compacto",
        compactSubtitle: "Mostrar o nome da ferramenta + um subtítulo curto na mesma linha (sem corpo).",
        summaryTitle: "Resumo",
        summarySubtitle: "Mostrar um resumo compacto e seguro na linha do tempo.",
        fullTitle: "Completo",
        fullSubtitle: "Mostrar detalhes completos em linha na linha do tempo.",
        defaultTitle: "Padrão",
        defaultSubtitle: "Usar o padrão global.",
          styleDefaultTitle: "Padrão (recomendado)",
          styleDefaultSubtitle: "Cartões: Resumo. Feed de ferramentas: Compacto.",
          expandedStyleDefaultTitle: "Padrão (recomendado)",
          expandedStyleDefaultSubtitle: "Cartões: Completo. Feed de ferramentas: Resumo.",
      },
      terminalConnect: {
        title: "Conexão do terminal",
        legacySecretExportTitle: "Exportação de segredo legado (compatibilidade)",
        legacySecretExportEnabledSubtitle:
          "Ativado: exporta seu segredo legado de conta para o terminal para que terminais antigos possam conectar. Não recomendado.",
        legacySecretExportDisabledSubtitle:
          "Desativado (recomendado): provisione terminais apenas com a chave de conteúdo (Terminal Connect V2).",
      },
  },
  windowsRemoteSessionLaunchMode: {
    hidden: "Oculto",
    shortHidden: "Oculto",
    hiddenSubtitle: "Inicia a sessão em segundo plano sem abrir uma janela de terminal.",
    windowsTerminal: "Windows Terminal",
    shortWindowsTerminal: "WT",
    windowsTerminalSubtitle: "Abre a sessão como uma aba na janela compartilhada do Windows Terminal.",
    console: "Console",
    shortConsole: "Console",
    consoleSubtitle: "Abre a sessão em uma janela padrão do console do Windows.",
  },
  settingsVoice: {
    // Voice settings screen
    modeTitle: "Voz",
    modeDescription:
      "Configure os recursos de voz. Você pode desativar a voz por completo, usar Happier Voice (requer assinatura) ou usar sua própria conta ElevenLabs.",
    mode: {
      off: "Desativado",
      offSubtitle: "Desativar todas as funcionalidades de voz",
      happier: "Happier Voice",
      happierSubtitle: "Usar Happier Voice (assinatura necessária)",
      local: "Voz OSS local",
      localSubtitle: "Usar endpoints STT/TTS locais compatíveis com OpenAI",
      byo: "Usar meu ElevenLabs",
      byoSubtitle: "Usar sua chave API e agente do ElevenLabs",
    },
    ui: {
      title: "Superficie de voz",
      footer: "Feed opcional na tela com eventos de voz (nao e escrito na sessao).",
      activityFeedEnabled: "Ativar feed de atividade de voz",
      activityFeedEnabledSubtitle: "Mostrar eventos recentes de voz na tela",
      activityFeedAutoExpandOnStart: "Expandir automaticamente ao iniciar",
      activityFeedAutoExpandOnStartSubtitle: "Expandir o feed automaticamente quando a voz iniciar",
      scopeTitle: "Escopo padrao da voz",
      scopeSubtitle: "Escolha se a voz e global (conta) ou por sessao por padrao.",
      scopeGlobal: "Global (conta)",
      scopeGlobalSubtitle: "A voz continua ativa enquanto voce navega",
      scopeSession: "Sessao",
      scopeSessionSubtitle: "A voz e controlada dentro da sessao onde foi iniciada",
      surfaceLocationTitle: "Local",
      surfaceLocationSubtitle: "Escolha onde a superfície de voz aparece.",
      surfaceLocation: {
        autoTitle: "Automático",
        autoSubtitle: "Escopo global no sidebar; escopo de sessão na sessão.",
        sidebarTitle: "Barra lateral",
        sidebarSubtitle: "Mostrar no sidebar.",
        sessionTitle: "Sessão",
        sessionSubtitle: "Mostrar acima do input na sessão.",
      },
      updates: {
        title: "Atualizações de sessão",
        footer: "Controle o que o assistente de voz recebe como contexto.",
        activeSessionTitle: "Sessão alvo ativa",
        activeSessionSubtitle: "O que enviar automaticamente para a sessão alvo.",
        otherSessionsTitle: "Outras sessões",
        otherSessionsSubtitle: "O que enviar automaticamente para sessões não alvo.",
        level: {
          noneTitle: "Nenhuma",
          noneSubtitle: "Não enviar atualizações automáticas.",
          activityTitle: "Apenas atividade",
          activitySubtitle: "Apenas contadores e timestamps.",
          summariesTitle: "Resumos",
          summariesSubtitle: "Resumos curtos (sem texto de mensagens).",
          snippetsTitle: "Trechos",
          snippetsSubtitle: "Trechos curtos de mensagens (risco de privacidade).",
        },
        snippetsMaxMessagesTitle: "Máx. mensagens",
        snippetsMaxMessagesSubtitle: "Limita quantas mensagens são incluídas por atualização.",
        includeUserMessagesInSnippetsTitle: "Incluir suas mensagens",
        includeUserMessagesInSnippetsSubtitle: "Se ativado, trechos podem incluir suas mensagens.",
        otherSessionsSnippetsModeTitle: "Trechos de outras sessões",
        otherSessionsSnippetsModeSubtitle: "Controla quando trechos de outras sessões são permitidos.",
        otherSessionsSnippetsMode: {
          neverTitle: "Nunca",
          neverSubtitle: "Desativar trechos para outras sessões.",
          onDemandTitle: "Sob demanda",
          onDemandSubtitle: "Permitir apenas quando o usuário pedir.",
          autoTitle: "Automático",
          autoSubtitle: "Permitir trechos automáticos (barulhento).",
        },
      },
    },
    byo: {
      title: "Usar meu ElevenLabs",
	      agentReuseDialog: {
	        title: "O agente do Happier já existe",
	        messageWithId: ({ name, id }: { name: string; id: string }) =>
	          `Encontramos um agente existente do ElevenLabs (“${name}”, id: ${id}).\n\nVocê quer atualizá-lo ou criar um novo?`,
	        messageNoId: ({ name }: { name: string }) =>
	          `Encontramos um agente existente do ElevenLabs (“${name}”).\n\nVocê quer atualizá-lo ou criar um novo?`,
	        actions: {
	          createNew: "Criar novo",
	          updateExisting: "Atualizar existente",
	        },
	      },
      configured:
        "Configurado. A utilização de voz será cobrada na sua conta ElevenLabs.",
      notConfigured:
        "Digite sua chave API e o ID do agente do ElevenLabs para usar voz sem assinatura.",
      createAccount: "Criar conta na ElevenLabs",
      createAccountSubtitle:
        "Cadastre-se (ou entre) antes de criar uma chave de API",
      openApiKeys: "Abrir chaves API do ElevenLabs",
      openApiKeysSubtitle: "ElevenLabs → Developers → API Keys → Create API key",
      apiKeyHelp: "Como criar uma chave API",
      apiKeyHelpSubtitle:
        "Ajuda passo a passo para criar e copiar sua chave API do ElevenLabs",
      apiKeyHelpDialogTitle: "Criar uma chave API do ElevenLabs",
      apiKeyHelpDialogBody:
        "Open ElevenLabs → Developers → API Keys → Create API key → Copy the key.",
      autoprovCreate: "Criar agente Happier",
      autoprovCreateSubtitle:
        "Crie e configure um agente Happier na sua conta ElevenLabs usando sua chave API",
      autoprovUpdate: "Atualizar agente",
      autoprovUpdateSubtitle:
        "Atualize seu agente para o template mais recente do Happier",
      autoprovCreated: ({ agentId }: { agentId: string }) =>
        `Agente criado: ${agentId}`,
      autoprovUpdated: "Agente atualizado",
      autoprovFailed: "Falha ao criar/atualizar agente. Tente novamente.",
      agentId: "ID do agente",
      agentIdSet: "Definido",
      agentIdNotSet: "Não definido",
      agentIdTitle: "ID do agente do ElevenLabs",
      agentIdDescription: "Digite o ID do agente no seu painel do ElevenLabs.",
      agentIdPlaceholder: "agent_...",
      apiKey: "Chave API",
      apiKeySet: "Definida",
      apiKeyNotSet: "Não definida",
      apiKeyTitle: "Chave API do ElevenLabs",
      apiKeyDescription:
        "Digite sua chave API do ElevenLabs. Ela é armazenada criptografada no dispositivo.",
      apiKeyPlaceholder: "xi-api-key",
      voiceSearchPlaceholder: "Pesquisar vozes",
      speakerBoostTitle: "Reforço do locutor",
      speakerBoostSubtitle: "Melhora a clareza e a presença (opcional).",
      speakerBoostAuto: "Automático",
      speakerBoostAutoSubtitle: "Usar o padrão do ElevenLabs.",
      speakerBoostOn: "Ativado",
      speakerBoostOnSubtitle: "Forçar ativar o reforço do locutor.",
      speakerBoostOff: "Desativado",
      speakerBoostOffSubtitle: "Forçar desativar o reforço do locutor.",
      voiceGroupTitle: "Voz",
      voiceGroupFooter:
        "Escolha como seu agente do ElevenLabs fala. As mudanças se aplicam quando você atualiza o agente.",
      provisioningGroupTitle: "Provisionamento do agente",
      provisioningGroupFooter:
        "Se você mudar voz/ajustes, toque em Atualizar agente para aplicar no ElevenLabs.",
      realtime: {
        call: {
          title: "Chamada",
          welcome: {
            title: "Mensagem de boas-vindas",
            subtitle: "Saudação opcional no início da chamada.",
            detail: {
              off: "Desativado",
              immediate: "Imediato",
              onFirstTurn: "No primeiro turno",
            },
            options: {
              offSubtitle: "Sem saudação.",
              immediateSubtitle:
                "Cumprimente assim que a chamada conectar.",
              onFirstTurnSubtitle:
                "Cumprimente no início da primeira resposta.",
            },
          },
        },
        voicePicker: {
          title: "Voz",
          subtitle: "Escolha a voz do ElevenLabs usada nas respostas.",
          missingApiKeyTitle: "Adicione a chave API para carregar vozes",
          loadingTitle: "Carregando vozes…",
          errorTitle: "Falha ao carregar vozes",
          errorSubtitle: "Verifique sua chave API e tente novamente.",
        },
        modelPicker: {
          title: "Modelo",
          subtitle:
            "Opcional: substituir o id do modelo TTS do ElevenLabs.",
          detailAuto: "Automático",
          options: {
            autoTitle: "Automático",
            autoSubtitle: "Use o modelo padrão do ElevenLabs.",
            multilingualV2Subtitle: "Padrão comum (multilíngue).",
            turboV2Subtitle:
              "Menor latência (se disponível no seu plano).",
            turboV25Subtitle: "Turbo 2.5 (se disponível).",
            customTitle: "Personalizado…",
            customSubtitle: "Digite um id de modelo.",
          },
          prompt: {
            title: "Id do modelo",
            body: "Digite um id de modelo do ElevenLabs ou deixe em branco para usar o padrão.",
          },
        },
        voiceSettings: {
          default: "Padrão",
          stability: {
            title: "Estabilidade",
            subtitle: "0–1. Deixe em branco para o padrão.",
            promptTitle: "Estabilidade (0–1)",
            promptBody:
              "Digite um número entre 0 e 1. Deixe em branco para usar o padrão.",
            invalid: "Digite um número entre 0 e 1.",
          },
          similarityBoost: {
            title: "Aumento de similaridade",
            subtitle: "0–1. Deixe em branco para o padrão.",
            promptTitle: "Aumento de similaridade (0–1)",
            promptBody:
              "Digite um número entre 0 e 1. Deixe em branco para usar o padrão.",
            invalid: "Digite um número entre 0 e 1.",
          },
          style: {
            title: "Estilo",
            subtitle: "0–1. Deixe em branco para o padrão.",
            promptTitle: "Estilo (0–1)",
            promptBody:
              "Digite um número entre 0 e 1. Deixe em branco para usar o padrão.",
            invalid: "Digite um número entre 0 e 1.",
          },
          speed: {
            title: "Velocidade",
            subtitle: "0.5–2. Deixe em branco para o padrão.",
            promptTitle: "Velocidade (0.5–2)",
            promptBody:
              "Digite um número entre 0.5 e 2. Deixe em branco para usar o padrão.",
            invalid: "Digite um número entre 0.5 e 2.",
          },
        },
        getStartedTitle: "Começar",
      },
      apiKeySaveFailed: "Falha ao salvar a chave API. Tente novamente.",
      disconnect: "Desconectar",
      disconnectSubtitle:
        "Remover as credenciais do ElevenLabs salvas neste dispositivo",
      disconnectTitle: "Desconectar ElevenLabs",
      disconnectDescription:
        "Isso removerá sua chave API e o ID do agente do ElevenLabs salvos neste dispositivo.",
      disconnectConfirm: "Desconectar",
    },
    local: {
      title: "Voz OSS local",
      footer:
        "Configure endpoints compatíveis com OpenAI para STT (speech-to-text) e TTS (text-to-speech).",
      localhostWarning:
        'Nota: "localhost" e "127.0.0.1" normalmente não funcionam em celulares. Use o IP LAN do computador ou um túnel.',
      notSet: "Não definido",
      apiKeySet: "Definida",
      apiKeyNotSet: "Não definida",
      baseUrlPlaceholder: "http://192.168.1.10:8000/v1",
      apiKeyPlaceholder: "Opcional",
      apiKeySaveFailed: "Falha ao salvar a chave API. Tente novamente.",
      googleCloudTts: {
        provider: {
          title: "Google Cloud: Text-to-Speech",
          subtitle:
            "Use sua chave API do Google Cloud para sintetizar áudio.",
          detail: "Google Cloud (GCP)",
        },
        common: {
          default: "Padrão",
        },
        apiKey: {
          title: "Chave API do Google Cloud",
          promptTitle: "Chave API do Google Cloud",
          promptBody:
            "Crie uma chave API com a Text-to-Speech API habilitada. Opcional: restrinja a chave a este app (iOS bundle id / Android package+SHA1).",
        },
        androidCertSha1: {
          title: "SHA-1 do certificado Android (opcional)",
          subtitle:
            "Só é necessário se você restringir a chave API ao seu app Android.",
          promptTitle: "SHA-1 do certificado Android",
          promptBody:
            "Exemplo: AA:BB:CC:... (do seu certificado de assinatura).",
        },
        language: {
          title: "Idioma",
          subtitle: "Filtro opcional para a lista de vozes.",
          searchPlaceholder: "Buscar idiomas",
          allTitle: "Todos",
          allSubtitle: "Mostrar vozes para todos os idiomas.",
        },
        speakingRate: {
          title: "Taxa de fala",
          subtitle: "0.25–4.0 (em branco = padrão da voz).",
          promptTitle: "Taxa de fala",
          promptBody:
            "Defina a taxa de fala (0.25–4.0). Deixe em branco para usar o padrão.",
        },
        pitch: {
          title: "Tom",
          subtitle: "-20–20 (em branco = padrão da voz).",
          promptTitle: "Tom",
          promptBody:
            "Defina o tom (-20–20). Deixe em branco para usar o padrão.",
        },
        voice: {
          title: "Voz",
          subtitle: "Selecione uma voz do Google Cloud.",
          searchPlaceholder: "Buscar vozes",
          selectPrompt: "Selecionar…",
          setApiKeyPrompt: "Definir chave API",
          loadingTitle: "Carregando vozes…",
        },
        format: {
          title: "Formato",
          subtitle: "MP3 é menor; WAV não é comprimido.",
          mp3Subtitle: "Saída menor, ampla compatibilidade.",
          wavSubtitle: "Saída maior, sem compressão.",
        },
        alerts: {
          missingApiKey: "Falta a chave API do Google Cloud.",
          missingVoice: "Selecione primeiro uma voz do Google Cloud.",
        },
      },
      googleGeminiStt: {
        provider: {
          title: "Google Gemini (áudio)",
          subtitle: "Transcreva áudio usando modelos multimodais do Gemini.",
          detail: "Gemini do Google",
        },
        apiKey: {
          title: "Chave de API do Gemini",
          promptTitle: "Chave de API do Gemini",
          promptBody: "Crie uma chave de API no Google AI Studio (Gemini API).",
        },
        model: {
          title: "Modelo do Gemini",
          subtitle: "Escolha qual modelo do Gemini usar para transcrição.",
          searchPlaceholder: "Buscar modelos",
          customTitle: "ID de modelo personalizado…",
          customSubtitle: "Digite um nome de modelo manualmente.",
          loadingModelsTitle: "Carregando modelos…",
          promptTitle: "Modelo do Gemini",
          promptBody: "Exemplo: gemini-2.5-flash",
        },
        language: {
          title: "Idioma",
          subtitle: "Dica opcional para melhorar a precisão da transcrição.",
          searchPlaceholder: "Buscar idiomas",
          autoTitle: "Automático",
          autoSubtitle: "Não fornecer uma dica de idioma.",
        },
      },
      kokoro: {
        common: {
          default: "Padrão",
          none: "N/D",
        },
        runtime: {
          title: "Runtime do Kokoro",
          unsupportedSubtitle: "Kokoro não é compatível com este dispositivo/runtime.",
          unavailableDetail: "Indisponível",
        },
        manifest: {
          title: "Manifesto do pacote de modelo",
          subtitle:
            "Por padrão usa pacotes de modelo do Happier (substitua via EXPO_PUBLIC_HAPPIER_MODEL_PACK_MANIFESTS).",
          detailResolved: "Resolvido",
          detailMissing: "Ausente",
        },
        assetPack: {
          title: "Pacote de modelo Kokoro",
          subtitleNative: "Selecione o pacote de recursos para o Kokoro.",
          subtitleWeb: "Selecione a configuração de runtime para o Kokoro.",
        },
        model: {
          title: "Modelo Kokoro",
          subtitleNative:
            "Baixe os arquivos necessários para habilitar a síntese no dispositivo.",
          subtitleWeb: "Baixa sob demanda. Usa WebAssembly (beta).",
        },
        modelStatus: {
          downloading: "Baixando…",
          downloadingPrefix: "Baixando",
          ready: "Pronto",
          error: "Erro",
          notDownloaded: "Não baixado",
        },
        removeAssets: {
          title: "Remover recursos do Kokoro",
          subtitle: "Libere armazenamento removendo os arquivos do Kokoro baixados.",
          detailRemove: "Remover",
          confirmTitle: "Remover recursos do Kokoro?",
          confirmBody: "Isso remove os arquivos do Kokoro baixados deste dispositivo.",
          confirmButton: "Remover",
        },
        updates: {
          title: "Verificar atualizações do modelo",
          subtitle: "Verifique manualmente se há um pacote de modelo mais novo.",
          check: "Verificar",
          upToDate: "Atualizado",
          updateAvailable: "Atualização disponível",
        },
        alerts: {
          runtimeUnsupported: {
            body: "Kokoro não é compatível com este dispositivo/runtime.",
          },
          missingManifest: {
            title: "URL do manifesto ausente",
            body: "Não foi possível resolver a URL do manifesto do pacote de modelo. Verifique EXPO_PUBLIC_HAPPIER_MODEL_PACK_MANIFESTS (ou variáveis de ambiente antigas do Kokoro).",
          },
          notInstalledTitle: "Não instalado",
          notInstalledBody:
            "Baixe o pacote de modelo primeiro para habilitar verificações de atualização.",
          upToDateTitle: "Atualizado",
          upToDateBody:
            "Nenhuma atualização está disponível para este pacote de modelo.",
          updateAvailableTitle: "Atualização disponível",
          updateAvailableBody: ({ remoteBuild }: { remoteBuild: string | null }) =>
            `Baixar a versão mais recente deste pacote de modelo agora?${remoteBuild ? `\n\nBuild remoto: ${remoteBuild}` : ""}`,
          updatedTitle: "Atualizado",
          updatedBody: "Pacote de modelo atualizado com sucesso.",
          updateFailedTitle: "Falha na atualização",
          updateFailedBody: ({ message }: { message: string }) =>
            `Não foi possível atualizar este pacote de modelo.\n\n${message}`,
        },
        voice: {
          title: "Voz",
          subtitleNative: "Selecione a voz do Kokoro.",
          searchPlaceholder: "Pesquisar vozes",
          titleWeb: "Voz do Kokoro",
          subtitleWeb: "Escolha a voz no dispositivo usada nas respostas.",
          loadingVoicesTitle: "Carregando vozes…",
        },
        speed: {
          title: "Velocidade",
          subtitle: "Ajuste a velocidade de fala (0,5–2,0).",
        },
        web: {
          warmingUp: "Preparando…",
          clearCache: {
            confirmTitle: "Limpar cache do Kokoro?",
            confirmBody:
              "Isso remove do dispositivo os arquivos baixados do modelo e das vozes do Kokoro.",
            confirmButton: "Limpar",
          },
          cacheDetail: {
            modelFiles: "Arquivos do modelo",
            voices: "Vozes",
          },
          cache: {
            title: "Cache do Kokoro",
            subtitle: "Gerencie os arquivos do Kokoro baixados neste dispositivo.",
          },
        },
      },
      modelPackDownload: {
        progress: ({ loaded, total }: { loaded: string; total: string }) => `${loaded} de ${total}`,
        progressWithFiles: ({ loaded, total, filesDone, filesTotal }: { loaded: string; total: string; filesDone: number; filesTotal: number }) =>
          `${loaded} de ${total} · ${filesDone} de ${filesTotal} ${filesTotal === 1 ? 'arquivo' : 'arquivos'}`,
        progressAccessibilityLabel: "Progresso do download",
        verifyingDetail: "Verificando",
        verifyingProgress: ({ verified, total, filesDone, filesTotal }: { verified: string; total: string; filesDone: number; filesTotal: number }) =>
          `Verificado ${verified} de ${total} · ${filesDone} de ${filesTotal} ${filesTotal === 1 ? 'arquivo' : 'arquivos'}`,
        verifyingAccessibilityLabel: "Progresso da verificação",
        failedDetail: "Falhou",
        failedSubtitle: "Não foi possível preparar o modelo. Toque para tentar novamente.",
        failedResumableSubtitle: ({ size }: { size: string }) => `O download não terminou. ${size} foram mantidos; toque para retomar.`,
        incompleteDetail: "Incompleto",
        incompleteSubtitle: ({ size }: { size: string }) => `${size} baixados até agora. Toque para continuar.`,
        discardSubtitle: "Exclua o download incompleto para liberar espaço.",
        discardConfirmTitle: "Descartar o download incompleto?",
        discardConfirmBody: ({ size }: { size: string }) => `Isso exclui os ${size} baixados até agora. Você pode baixar o modelo novamente mais tarde.`,
        insufficientStorage: ({ required, available }: { required: string; available: string }) =>
            `Não há espaço livre suficiente. Este download precisa de ${required}, mas só há ${available} livres.`,
      },
      localNeuralStt: {
        modelPack: {
          title: "Pacote de modelo",
          subtitle: "Id do pacote de modelo STT em streaming.",
        },
        modelFiles: {
          title: "Arquivos do modelo",
          subtitle:
            "Baixe os arquivos necessários para habilitar STT em streaming no dispositivo.",
        },
        removeModelFiles: {
          title: "Remover arquivos do modelo",
          subtitle: "Libere espaço removendo os arquivos do modelo baixados.",
          confirmTitle: "Remover arquivos do modelo?",
          confirmBody:
            "Isso removerá o pacote de modelo STT baixado deste dispositivo.",
        },
        status: {
          installed: "Instalado",
          installedWithBuild: ({ build }: { build: string }) =>
            `Instalado • ${build}`,
          notInstalled: "Não instalado",
        },
        alerts: {
          downloadFailedTitle: "Falha no download",
          downloadFailedBody: ({ message }: { message: string }) =>
            `Não foi possível baixar este pacote de modelo.\n\n${message}`,
          notInstalledTitle: "Não instalado",
          notInstalledBody:
            "Baixe primeiro o pacote de modelo para habilitar a verificação de atualizações.",
          upToDateBody:
            "Não há atualizações disponíveis para este pacote de modelo.",
          updateAvailableBody: ({ remoteBuild }: { remoteBuild: string | null }) =>
            `Baixar agora a versão mais recente deste pacote de modelo?${remoteBuild ? `\n\nBuild remota: ${remoteBuild}` : ""}`,
          updatedTitle: "Atualizado",
          updatedBody: "Pacote de modelo atualizado com sucesso.",
          updateFailedTitle: "Falha ao atualizar",
          updateFailedBody: ({ message }: { message: string }) =>
            `Não foi possível atualizar este pacote de modelo.\n\n${message}`,
        },
      },
      conversationMode: "Modo de conversa",
      transcriptDelivery: "Ao parar o microfone",
      transcriptDeliveryComposer: "Inserir no campo de mensagem",
      conversationModeSubtitle:
        "Direto para a sessão ou mediador com commit explícito",
      conversation: {
        mode: {
          voiceAgentSubtitle:
            "Use o agente de voz (commit explícito, controle de ferramentas).",
          directTitle: "Sessão direta",
          directSubtitle: "Fale diretamente na sessão ativa.",
        },
        handsFree: {
          title: "Mãos livres",
          enableTitle: "Ativar mãos livres",
          silenceTitle: "Tempo de silêncio (ms)",
          minSpeechTitle: "Fala mínima (ms)",
          pushToTalkTitle: "Pressione para falar",
          pushToTalkSubtitle: "Este provedor transcreve uma gravação concluída; toque no microfone novamente para parar a gravação. Para mãos livres, escolha o reconhecimento de voz do dispositivo ou o neural local.",
        },
        customBackendIdSubtitle: "Digite um id de backend personalizado.",
        searchBackendsPlaceholder: "Buscar backends",
        searchModelsPlaceholder: "Buscar modelos",
        machineAutoSubtitle:
          "Seleciona automaticamente uma máquina com base no uso recente.",
        rootSessionPolicy: {
          title: "Política da sessão raiz",
          fallbackSubtitle: "Escolha uma política.",
          singleTitle: "Única",
          singleSubtitle: "Criar uma nova sessão raiz a cada vez.",
          keepWarmTitle: "Manter aquecida",
          keepWarmSubtitle:
            "Reutilizar uma sessão raiz aquecida quando possível.",
          maxWarmRootsTitle: "Máx. raízes aquecidas",
          maxWarmRootsSubtitle:
            "Limita quantas sessões raiz aquecidas podem ser mantidas.",
        },
        persistence: {
          title: "Persistência da transcrição",
          ephemeralTitle: "Efêmera",
          ephemeralSubtitle:
            "Não salvar o estado do agente de voz entre sessões.",
          persistentTitle: "Persistente",
          persistentSubtitle:
            "Salvar o estado do agente de voz entre sessões (reutilizável).",
        },
        resetVoiceAgent: {
          title: "Redefinir estado do agente de voz",
          subtitle: "Limpa o estado persistente do agente de voz.",
          confirmBody:
            "Isso limpará o estado salvo do agente de voz. Não é possível desfazer.",
        },
        agentSettings: {
          title: "Agente de voz",
        },
        backend: {
          daemonSubtitle:
            "Usa o backend do Happier e suporta retomada do provedor.",
          openAiSubtitle:
            "Conectar a endpoints HTTP compatíveis com OpenAI.",
        },
        agentMachine: {
          title: "Máquina do agente",
          fallbackSubtitle: "Escolha onde executar o agente de voz.",
          stayInVoiceHomeTitle: "Ficar no voice home",
          stayInVoiceHomeEnabledSubtitle:
            "Manter o agente na máquina de voice home.",
          stayInVoiceHomeDisabledSubtitle:
            "Permitir que o agente siga a máquina da sessão.",
          allowTeleportTitle: "Permitir teleporte",
          teleportEnabledSubtitle:
            "Permite mover o agente para outra máquina quando necessário.",
          teleportDisabledSubtitle: "Teleporte desativado.",
        },
        machineRecovery: {
          switchTitle: "Máquina de voz indisponível",
          switchBody: ({ currentMachine, nextMachine }: { currentMachine: string; nextMachine: string }) =>
            `A máquina de voz atual (${currentMachine}) está indisponível.\n\nMudar a voz para ${nextMachine}?`,
          switchAction: "Mudar máquina",
          replayTitle: "Trazer a conversa?",
          replayBody: ({ nextMachine }: { nextMachine: string }) =>
            `Você pode começar do zero em ${nextMachine} ou mudar e reproduzir o contexto de voz recente da máquina anterior.`,
          replayAction: "Mudar e reproduzir o contexto de voz recente",
          startFreshAction: "Começar do zero",
        },
        agentSource: {
          followSessionTitle: "Seguir sessão",
          followSessionSubtitle:
            "Usar o backend e a configuração da sessão.",
          fixedAgentTitle: "Agente fixo",
          fixedAgentSubtitle:
            "Sempre usar um backend de agente específico.",
        },
        permissionPolicy: {
          readOnlySubtitle:
            "Pode ver o contexto, mas não pode executar ferramentas.",
          noToolsSubtitle:
            "Deve evitar pedidos de ferramentas e nunca executá-las.",
        },
        chatModelSource: {
          sessionSubtitle:
            "Usar a configuração do modelo da sessão para o chat do agente.",
          customSubtitle:
            "Substituir o id do modelo de chat do agente de voz.",
        },
        chatModelId: {
          title: "Id do modelo de chat do agente de voz",
          subtitle:
            "Usado quando a origem do modelo de chat está definida como Modelo personalizado.",
        },
        commitModelSource: {
          chatSubtitle: "Usar o modelo de chat do agente para commits.",
          sessionSubtitle:
            "Usar a configuração do modelo da sessão para commits.",
          customSubtitle:
            "Substituir o id do modelo de commit do agente de voz.",
        },
        commitModelId: {
          title: "Id do modelo de commit do agente de voz",
          subtitle:
            "Usado quando a origem do modelo de commit está definida como Modelo personalizado.",
        },
        commitIsolation: {
          title: "Isolamento de commits",
          subtitle:
            "Use uma sessão do provedor separada para gerar commits (avançado).",
        },
        resumability: {
          modeTitle: "Retomada",
          replayTitle: "Reprodução",
          replaySubtitle: "Retome reproduzindo mensagens recentes.",
          providerResumeTitle: "Retomada do provedor",
          providerResumeSubtitle:
            "Retome usando o estado da sessão do provedor (quando suportado).",
          disabledVoiceAgent: "Requer Happier Voice Agent.",
          disabledDaemonBackend: "Requer backend Daemon.",
          disabledAgentNoProviderResume:
            "O agente selecionado não suporta retomada do provedor.",
        },
        providerResumeFallback: {
          title: "Fallback para reprodução",
          subtitle:
            "Se a retomada do provedor falhar, volte para reprodução.",
        },
        replayRecentMessagesPromptBody:
          "Quantas mensagens recentes incluir (1–100).",
        prewarm: {
          title: "Pré-aquecer ao conectar",
          subtitle: "Iniciar o agente de voz imediatamente ao conectar.",
        },
        welcome: {
          title: "Mensagem de boas-vindas",
          offTitle: "Desativado",
          offSubtitle: "Não enviar mensagem de boas-vindas.",
          immediateTitle: "Imediato",
          immediateSubtitle:
            "Enviar boas-vindas assim que o agente iniciar.",
          onFirstTurnTitle: "No primeiro turno",
          onFirstTurnSubtitle:
            "Enviar boas-vindas quando você falar pela primeira vez.",
        },
        verbosity: {
          shortSubtitle: "Mantenha as respostas do agente curtas.",
          balancedSubtitle:
            "Permita um pouco mais de detalhe quando necessário.",
        },
        streaming: {
          title: "Transmissão",
          enableTitle: "Ativar streaming",
          enableSubtitle:
            "Transmita texto parcial do agente conforme é gerado (usado para fala em streaming).",
          enableTtsTitle: "Ativar streaming de TTS",
          enableTtsSubtitle:
            "Fale a resposta enquanto ela está em streaming (requer streaming).",
          ttsChunkCharsTitle: "Caracteres do chunk de TTS",
          ttsChunkCharsPromptBody:
            "Quantos caracteres armazenar antes de solicitar o próximo chunk de TTS (32–2000).",
        },
        network: {
          title: "Rede",
          timeoutTitle: "Tempo limite de rede (ms)",
          timeoutPromptBody:
            "Tempo limite para requisições aos seus endpoints (1000–60000).",
        },
      },
      mediatorBackend: "Backend do mediador",
      mediatorBackendSubtitle:
        "Daemon (usa o backend do Happier) ou OpenAI-compatible HTTP",
      mediatorBackendDaemon: "Daemon (serviço)",
      mediatorBackendOpenAi: "HTTP compatível com OpenAI",
      mediatorAgentSource: "Fonte do agente do mediador",
      mediatorAgentSourceSubtitle:
        "Usar o backend da sessão ou forçar um agente específico",
      mediatorAgentSourceSession: "Backend da sessão",
      mediatorAgentSourceAgent: "Agente específico",
      mediatorAgentId: "Agente do mediador",
      mediatorAgentIdSubtitle:
        "Qual backend de agente usar no mediador (quando não usa a sessão)",
      mediatorPermissionPolicy: "Permissões do mediador",
      mediatorPermissionPolicySubtitle:
        "Restringe o uso de ferramentas durante a mediação",
      mediatorPermissionReadOnly: "Somente leitura",
      mediatorPermissionNoTools: "Sem ferramentas",
      mediatorVerbosity: "Verbosidade do mediador",
      mediatorVerbositySubtitle: "Quão detalhado o mediador deve ser",
      mediatorVerbosityShort: "Curto",
      mediatorVerbosityBalanced: "Equilibrado",
      mediatorIdleTtl: "TTL de inatividade do mediador",
      mediatorIdleTtlSubtitle:
        "Parar automaticamente após inatividade (60–3600s)",
      mediatorIdleTtlTitle: "TTL de inatividade do mediador (segundos)",
      mediatorIdleTtlDescription: "Digite um número entre 60 e 3600.",
      mediatorIdleTtlInvalid: "Digite um número entre 60 e 3600.",
      mediatorChatModelSource: "Origem do modelo (chat)",
      mediatorChatModelSourceSubtitle:
        "Usar o modelo da sessão ou um modelo rápido personalizado",
      mediatorChatModelSourceSession: "Modelo da sessão",
      mediatorChatModelSourceCustom: "Modelo personalizado",
      mediatorCommitModelSource: "Origem do modelo (commit)",
      mediatorCommitModelSourceSubtitle:
        "Usar o modelo do chat, da sessão ou um modelo personalizado",
      mediatorCommitModelSourceChat: "Modelo do chat",
      mediatorCommitModelSourceSession: "Modelo da sessão",
      mediatorCommitModelSourceCustom: "Modelo personalizado",
      chatBaseUrl: "Base URL Chat",
      chatBaseUrlTitle: "Base URL Chat",
      chatBaseUrlDescription:
        "Base URL para o endpoint de chat completion compatível com OpenAI (normalmente termina com /v1).",
      chatApiKey: "Chave API Chat",
      chatApiKeyTitle: "Chave API Chat",
      chatApiKeyDescription:
        "Chave API opcional para o servidor de chat (armazenada criptografada). Deixe em branco para limpar.",
      chatModel: "Modelo de chat",
      chatModelSubtitle: "Modelo rápido usado na conversa de voz",
      chatModelTitle: "Modelo de chat",
      chatModelDescription:
        "Nome do modelo a enviar para o servidor de chat (campo compatível com OpenAI).",
      modelCustomTitle: "Personalizado…",
      modelCustomSubtitle: "Digite um ID de modelo",
      commitModel: "Modelo de commit",
      commitModelSubtitle: "Modelo usado para gerar a instrução final",
      commitModelTitle: "Modelo de commit",
      commitModelDescription: "Nome do modelo ao gerar a mensagem final.",
      chatTemperature: "Temperatura do chat",
      chatTemperatureSubtitle: "Controla aleatoriedade (0–2)",
      chatTemperatureTitle: "Temperatura do chat",
      chatTemperatureDescription: "Digite um número entre 0 e 2.",
      chatTemperatureInvalid: "Digite um número entre 0 e 2.",
      chatMaxTokens: "Máx. tokens (chat)",
      chatMaxTokensSubtitle: "Limita o tamanho da resposta (vazio = padrão)",
      chatMaxTokensTitle: "Máx. tokens (chat)",
      chatMaxTokensDescription:
        "Digite um inteiro positivo ou deixe em branco para o padrão.",
      chatMaxTokensPlaceholder: "Vazio = padrão",
      chatMaxTokensUnlimited: "Padrão",
      chatMaxTokensInvalid: "Digite um número positivo ou deixe em branco.",
      sttBaseUrl: "Base URL STT",
      sttBaseUrlTitle: "Base URL STT",
      sttBaseUrlDescription:
        "Base URL para o endpoint de transcrição compatível com OpenAI (normalmente termina com /v1).",
      sttApiKey: "Chave API STT",
      sttApiKeyTitle: "Chave API STT",
      sttApiKeyDescription:
        "Chave API opcional para o servidor STT (armazenada criptografada). Deixe em branco para limpar.",
      sttModel: "Modelo STT",
      sttModelSubtitle:
        "Nome do modelo enviado nas solicitações de transcrição",
      sttModelTitle: "Modelo STT",
      sttModelDescription:
        "Nome do modelo a enviar para o servidor STT (campo compatível com OpenAI).",
      deviceStt: "STT do dispositivo (experimental)",
      deviceSttSubtitle:
        "Usar reconhecimento de fala no dispositivo em vez de um endpoint compatível com OpenAI",
      sttProvider: "Provedor STT",
      neuralStt: {
        title: "STT no dispositivo",
        webFallbackSubtitle: "Funciona apenas no app móvel. No navegador, a voz usa o reconhecimento de fala do navegador.",
      },
      ttsBaseUrl: "Base URL TTS",
      ttsBaseUrlTitle: "Base URL TTS",
      ttsBaseUrlDescription:
        "Base URL para o endpoint de fala compatível com OpenAI (normalmente termina com /v1).",
      ttsApiKey: "Chave API TTS",
      ttsApiKeyTitle: "Chave API TTS",
      ttsApiKeyDescription:
        "Chave API opcional para o servidor TTS (armazenada criptografada). Deixe em branco para limpar.",
      ttsModel: "Modelo TTS",
      ttsModelSubtitle: "Nome do modelo enviado nas solicitações de fala",
      ttsModelTitle: "Modelo TTS",
      ttsModelDescription:
        "Nome do modelo a enviar para o servidor TTS (campo compatível com OpenAI).",
      ttsVoice: "Voz TTS",
      ttsVoiceSubtitle: "Nome/ID da voz enviado nas solicitações de fala",
      ttsVoiceTitle: "Voz TTS",
      ttsVoiceDescription:
        "Nome/ID da voz a enviar para o servidor TTS (campo compatível com OpenAI).",
      ttsFormat: "Formato TTS",
      ttsFormatSubtitle: "Formato de áudio retornado pelo TTS",
      ttsFormatOptions: {
        mp3Subtitle: "Saída menor, amplamente compatível.",
        wavSubtitle: "Saída maior, sem compressão.",
      },
      testTts: "Testar TTS",
      testTtsSubtitle:
        "Reproduza uma amostra curta usando o TTS local configurado (TTS do dispositivo ou endpoint)",
      testTtsSample: "Olá do Happier. Este é um teste do seu TTS local.",
      testTtsMissingBaseUrl: "Defina uma URL base de TTS primeiro.",
      testTtsFailed:
        "TTS test failed. Check your base URL, API key, model, and voice.",
      deviceTts: "TTS do dispositivo (experimental)",
      deviceTtsSubtitle:
        "Usar síntese de fala no dispositivo em vez de um endpoint compatível com OpenAI",
      ttsProvider: "Provedor de TTS",
      ttsProviderSubtitle:
        "Escolha TTS do dispositivo, um endpoint compatível com OpenAI ou Kokoro (web/desktop)",

      autoSpeak: "Auto-reproduzir respostas",
      autoSpeakSubtitle:
        "Reproduz a próxima resposta do assistente após enviar a mensagem de voz",
      bargeIn: "Interrupção",
      speaking: "Falando…",
    },
    privacy: {
      title: "Privacidade",
      footer: "Os provedores de voz recebem o contexto de sessão selecionado.",
      shareSessionSummary: "Compartilhar resumo da sessão",
      shareSessionSummarySubtitle:
        "Inclui o resumo da sessão no contexto de voz",
      shareRecentMessages: "Compartilhar mensagens recentes",
      shareRecentMessagesSubtitle:
        "Inclui mensagens recentes no contexto de voz",
      recentMessagesCount: "Quantidade de mensagens recentes",
      recentMessagesCountSubtitle: "Quantas mensagens recentes incluir (0–50)",
      recentMessagesCountTitle: "Quantidade de mensagens recentes",
      recentMessagesCountDescription: "Digite um número entre 0 e 50.",
      recentMessagesCountInvalid: "Digite um número entre 0 e 50.",
      shareToolNames: "Compartilhar nomes de ferramentas",
      shareToolNamesSubtitle: "Inclui nomes/descrições de ferramentas no contexto de voz",
      shareDeviceInventory: "Compartilhar inventário do dispositivo",
      shareDeviceInventorySubtitle:
        "Permitir que a voz liste workspaces, máquinas e servidores recentes",
      shareToolArgs: "Compartilhar argumentos de ferramentas",
      shareToolArgsSubtitle: "Inclui argumentos de ferramentas (pode incluir caminhos ou segredos)",
      sharePermissionRequests: "Compartilhar solicitações de permissão",
      sharePermissionRequestsSubtitle: "Encaminha solicitações de permissão para a voz",
      shareFilePaths: "Compartilhar caminhos locais",
      shareFilePathsSubtitle:
        "Inclui caminhos locais no contexto de voz (não recomendado)",
    },
    languageTitle: "Idioma",
    languageDescription:
      "Escolha seu idioma preferido para interações com o assistente de voz. Esta configuração sincroniza em todos os seus dispositivos.",
    preferredLanguage: "Idioma preferido",
    preferredLanguageSubtitle:
      "Idioma usado para respostas do assistente de voz",
    language: {
      searchPlaceholder: "Buscar idiomas...",
      title: "Idiomas",
      footer: ({ count }: { count: number }) =>
        `${count} ${plural({ count, singular: "idioma", plural: "idiomas" })} disponíveis`,
      autoDetect: "Detectar automaticamente",
      autoDetectSubtitle: "Deixe o reconhecedor decidir (recomendado).",
      customTitle: "Personalizado…",
      customSubtitle: "Digite uma tag de idioma BCP-47.",
      options: {
        english: "Inglês",
        englishUs: "Inglês (EUA)",
        french: "Francês",
        spanish: "Espanhol",
      },
    },
  },

  settingsAccount: {
    // Account settings screen
    accountInformation: "Informações da conta",
    status: "Estado",
    statusActive: "Ativo",
    statusNotAuthenticated: "Não autenticado",
    anonymousId: "ID anônimo",
    publicId: "ID público",
    notAvailable: "Não disponível",
    linkNewDevice: "Escanear QR para vincular novo dispositivo",
    linkNewDeviceSubtitle: "Escaneie o código QR exibido no seu novo dispositivo",
    profile: "Perfil",
    name: "Nome",
    github: "GitHub",
    showGitHubOnProfile: "Mostrar no perfil",
    showProviderOnProfile: ({ provider }: { provider: string }) =>
      `Mostrar ${provider} no perfil`,
    tapToDisconnect: "Toque para desconectar",
    server: "Servidor",
    backup: "Cópia de segurança",
    backupDescription:
      "Sua chave secreta é a única forma de recuperar sua conta. Salve-a em um local seguro como um gerenciador de senhas.",
    secretKey: "Chave secreta",
    tapToReveal: "Toque para revelar",
    tapToHide: "Toque para ocultar",
    secretKeyLabel: "CHAVE SECRETA (TOQUE PARA COPIAR)",
    secretKeyCopied:
      "Chave secreta copiada para a área de transferência. Guarde-a em um local seguro!",
    secretKeyCopyFailed: "Falha ao copiar chave secreta",
    privacy: "Privacidade",
    privacyDescription:
      "As análises e os relatórios de falhas são anônimos e ajudam a melhorar o aplicativo. Você pode desativá-los aqui a qualquer momento.",
    analytics: "Análises",
    analyticsDisabled: "Nenhum dado é compartilhado",
    analyticsEnabled: "Dados de uso anônimos são compartilhados",
    crashReports: "Relatórios de falhas",
    crashReportsDisabled: "Nenhum relatório de falhas é compartilhado",
    crashReportsEnabled: "Relatórios de falhas são compartilhados",
    dangerZone: "Zona perigosa",
    logout: "Sair",
    signOutEverywhere: "Sair em todos os lugares",
    signOutEverywhereSubtitle: "Encerra a sessão em todos os outros dispositivos e computadores. Este dispositivo continua conectado.",
    signOutEverywhereBody: "Todos os outros telefones, navegadores e computadores serão desconectados e terão que entrar novamente, incluindo o CLI do Happier neste computador. Este dispositivo continua conectado.\n\nSe a sua conta tem uma chave secreta, salve-a antes: os dispositivos desconectados a esquecem. Quem tiver a chave ainda pode entrar.",
    signOutEverywhereDone: "Sessão encerrada nos outros lugares",
    signOutEverywhereDoneBody: "Somente este dispositivo continua conectado.",
    signOutEverywhereFailed: "Não foi possível confirmar que seus outros dispositivos foram desconectados. Verifique sua conexão e tente novamente.",
    logoutSubtitle: "Sair e limpar dados locais",
    logoutConfirm:
      "Tem certeza de que quer sair? Certifique-se de ter feito backup da sua chave secreta!",
    encryptionUpdateFailed: "Falha ao atualizar a configuração de criptografia",
    requireE2ee: "Exigir criptografia de ponta a ponta",
    requireE2eeDescription: "Recusa configurações de conta e sessões em texto simples neste dispositivo e nos daemons sincronizados.",
    requireE2eeNeedsEncryptionTitle: "Ative primeiro a criptografia",
    requireE2eeNeedsEncryptionDescription: "Ative a criptografia de ponta a ponta para esta conta antes de exigi-la.",
    secretKeyMissing: "Chave secreta indisponível. Restaure sua conta primeiro.",
    restoreRequiredTitle: "Restauração necessária",
    restoreRequiredBody:
      "Esta conta tem histórico criptografado. Para reativar a criptografia neste dispositivo, restaure sua chave secreta. Se você perdeu a chave, pode redefinir a conta para começar do zero (o histórico criptografado antigo não pode ser recuperado).",
  },

  settingsLanguage: {
    // Language settings screen
    title: "Idioma",
    description:
      "Escolher o idioma preferido para a interface do aplicativo. Isso vai ser sincronizado em todos os seus dispositivos.",
    currentLanguage: "Idioma atual",
    automatic: "Automático",
    automaticSubtitle: "Detectar das configurações do dispositivo",
    needsRestart: "Idioma alterado",
    needsRestartMessage:
      "O aplicativo precisa ser reiniciado para aplicar a nova configuração de idioma.",
    restartNow: "Reiniciar agora",
  },

  updates: {
    title: "Atualizações",
    thisAppTitle: "Happier",
    happierCliTitle: "Happier CLI",
    sections: {
      thisApp: "Este app",
      thisComputer: "Este computador",
      machine: "Máquina",
    },
    offline: "Offline",
    pill: {
      updates: ({ count }: { count: number }) => plural({ count, singular: "atualização", plural: "atualizações" }),
      running: "Atualizando…",
      ready: "Reinicie para atualizar",
      failed: "A atualização não terminou",
      required: "Atualização necessária",
      completed: "Atualizado",
    },
    a11y: {
      pillAvailable: ({ count }: { count: number }) => plural({ count, singular: `Atualizações, ${count} disponível`, plural: `Atualizações, ${count} disponíveis` }),
      pillRunning: "Atualizações, atualizando",
      pillReady: "Atualizações, reinicie para concluir",
      pillFailed: "Atualizações, uma atualização não terminou",
      pillRequired: "Atualizações, atualização necessária",
      pillCompleted: "Atualizações, concluído",
      rowOn: ({ title, where }: { title: string; where: string }) => `${title} em ${where}`,
      actionOn: ({ action, title, where }: { action: string; title: string; where: string }) => `${action} ${title} em ${where}`,
      progress: ({ percent }: { percent: number }) => `${percent} por cento`,
    },
    summary: {
      checking: "Procurando atualizações…",
      available: ({ count }: { count: number }) => plural({ count, singular: "1 atualização disponível", plural: `${count} atualizações disponíveis` }),
      updatingBatch: ({ done, total }: { done: number; total: number }) => `Atualizando ${Math.min(done + 1, total)} de ${total}…`,
      updating: "Atualizando…",
      keepWorking: "Você pode continuar trabalhando.",
      ready: "Reinicie para concluir a atualização do Happier",
      failedCount: ({ count }: { count: number }) => plural({ count, singular: "1 atualização não terminou", plural: `${count} atualizações não terminaram` }),
      notCheckedYet: "Ainda não verificado",
      required: "Uma atualização é necessária",
      upToDate: "Tudo está atualizado",
      unknown: "Não foi possível verificar algumas versões",
      unchecked: "Nenhuma atualização conhecida",
      uncheckedMeta: "Algumas ferramentas ainda não foram verificadas.",
      offline: "Algumas máquinas estão offline",
      checkedAt: ({ time }: { time: string }) => `Última verificação: ${time}`,
      upToDateDescription: "O Happier, a linha de comando dele e seus agentes estão atualizados.",
      unknownDescription: "Algumas informações de atualização estão indisponíveis ou em cache. Veja as linhas afetadas para mais detalhes.",
      offlineDescription: "Tudo o que está acessível está atualizado. As máquinas offline serão verificadas quando voltarem.",
    },
    settingsSubtitle: {
      upToDate: "Atualizado",
      available: ({ count }: { count: number }) => plural({ count, singular: "1 atualização disponível", plural: `${count} atualizações disponíveis` }),
      running: "Atualizando…",
      ready: "Reinicie para concluir a atualização",
      required: "Uma atualização é necessária",
      failed: "Uma atualização não terminou",
      unknown: "Não foi possível verificar todas as atualizações",
      unchecked: "Algumas ferramentas não foram verificadas",
      offline: "Algumas máquinas estão offline",
      checking: "Procurando atualizações…",
    },
    action: {
      update: "Atualizar",
      updateAll: "Atualizar tudo",
      restart: "Reiniciar para atualizar",
      reload: "Recarregar",
      storeIos: "Atualizar na App Store",
      storeAndroid: "Atualizar no Google Play",
      checkNow: "Procurar atualizações",
      stopAfterThis: "Parar depois desta",
      skipVersion: "Pular esta versão",
      openUpdates: "Abrir Atualizações",
      whatsNew: "Novidades",
      viewLog: "Ver registro",
    },
    row: {
      versionChange: ({ from, to }: { from: string; to: string }) => `${from} → ${to}`,
      upToDateVersion: ({ version }: { version: string }) => `Atualizado · ${version}`,
      available: ({ version }: { version: string }) => `${version} disponível`,
      downloading: ({ version }: { version: string }) => `Baixando ${version}`,
      downloadingUpdate: "Baixando atualização",
      updatingTo: ({ version }: { version: string }) => `Atualizando para ${version}…`,
      updating: "Atualizando…",
      restarting: "Reiniciando…",
      restartingService: "Reiniciando o serviço em segundo plano…",
      readyVersion: ({ version }: { version: string }) => `${version} está pronta`,
      cliRestartRequired: ({ version }: { version: string }) => `A versão ${version} está instalada. Reinicie o serviço em segundo plano nesta máquina para concluir a atualização.`,
      ready: "Atualização pronta",
      webNewBuild: "Uma versão mais recente do Happier está pronta",
      requiredApp: "Esta versão não é mais compatível. Atualize para continuar usando o Happier.",
      appCheckFailed: "Não foi possível verificar se há uma versão mais recente.",
      appDownloadFailed: "O download não terminou.",
      appInstallFailed: "Não foi possível instalar a atualização.",
      cachedRelease: "Informações de versão em cache; não são atualizadas aqui",
      cachedReleaseChannel: ({ channel }: { channel: string }) => `Informações de versão ${channel} em cache; não são atualizadas aqui`,
      manualUpdateInterruptsSessions: "Atualize nesta máquina. Os serviços podem parar e as sessões em execução podem terminar.",
      latestUnknown: "Não foi possível verificar se há uma versão mais recente",
      rolledBack: ({ kept, target }: { kept: string; target: string }) => `${target} não iniciou nesta máquina, então ela continua na ${kept}.`,
      installedByYou: "Instalado por você",
      updateItYourWay: "Atualize do mesmo jeito que você instalou.",
      offline: "Não é possível atualizar offline",
      skipped: ({ version }: { version: string }) => `${version} ignorada`,
      checking: "Verificando…",
      failedGeneric: "A atualização não terminou. Tente novamente.",
      remoteUnsupported: "Esta máquina não pode atualizar a linha de comando remotamente. Atualize diretamente na máquina.",
      archiveExpandedByteLimit: "O runtime transferido excede o limite de tamanho de extração.",
      updateNotVerified: "A atualização foi executada, mas a versão não mudou.",
      rolledBackLocal: "A atualização não iniciou, então este computador voltou para a versão anterior.",
      smokeFailed: "A nova versão não funcionou neste computador, então nada mudou.",
      waitingReconnect: "Instalada, aguardando esta máquina se reconectar",
      couldNotStart: ({ message }: { message: string }) => `Não foi possível iniciar a atualização: ${message}`,
      restartsService: 'Reinicia o serviço em segundo plano; as sessões se reconectam.',
      alreadyCurrent: 'Já está atualizado',
      anotherUpdateRunning: 'Outra atualização está em andamento nesta máquina. Tente novamente quando ela terminar.',
      outcomeUnknown: 'Não foi possível confirmar que a atualização começou. Tente novamente para verificar.',
      othersUpToDate: ({ count }: { count: number }) => plural({ count, singular: "Mais 1 atualizado", plural: `Mais ${count} atualizados` }),
      waitingOffline: ({ count }: { count: number }) => plural({ count, singular: "1 atualização aguardando a máquina voltar a ficar online", plural: `${count} atualizações aguardando a máquina voltar a ficar online` }),
    },
    footer: "As atualizações são instaladas em cada máquina. Depois de uma atualização da linha de comando, o Happier reinicia o serviço em segundo plano daquela máquina.",
    tray: {
      available: ({ count }: { count: number }) => `Atualizações disponíveis (${count})…`,
      running: "Atualizando…",
      ready: "Reiniciar para atualizar o Happier",
      required: "Atualização necessária…",
      failed: "Uma atualização não terminou…",
    },
  },

  changelog: {
    // Used by the changelog screen
    version: ({ version }: { version: number }) => `Versão ${version}`,
    noEntriesAvailable: "Nenhuma entrada de changelog disponível.",
  },

  releaseNotes: {
    viewFullChangelog: "Ver notas de versão completas",
    mediaUnavailable: "Multimédia indisponível",
    storyDeck: {
      dragToDismiss: "Arrasta para fechar",
      letsGo: "Vamos lá!",
      slideAnnouncement: ({ title, current, total }: { title: string; current: number; total: number }) => `${title} - ${current} / ${total}`,
    },
    defaultTitle: "Novidades",
    onboardingShowcase: {
                "title": "Bem-vindo ao Happier",
                "subtitle": "Seus agentes de IA, em todos os lugares onde você trabalha.",
                "cards": {
                    "welcome": {
                        "title": "Bem-vindo ao Happier",
                        "everywhereTitle": "Seus agentes de IA, em todos os lugares onde você trabalha",
                        "everywhereBody": "Claude Code, Codex, OpenCode, Pi e muito mais: no celular, tablet, navegador ou desktop.",
                        "cockpitTitle": "Seu cockpit móvel",
                        "cockpitBody": "Chat, arquivos, Git, editor, terminal. Tudo o que você precisa para criar e lançar seu próximo projeto, na ponta dos dedos.",
                        "existingTitle": "Sessões existentes, já disponíveis",
                        "existingBody": "Qualquer sessão Claude, Codex ou OpenCode rodando na sua máquina, abra ao vivo no Happier.",
                        "voiceTitle": "Um assistente de voz para pensar junto",
                        "voiceBody": "Pergunte o que seus agentes estão fazendo, aprove solicitações de permissão e envie mensagens. Sem usar as mãos.",
                        "reviewTitle": "Revise diffs e deixe comentários",
                        "reviewBody": "Marque linhas específicas em arquivos ou diffs, escolha quais notas enviar e entregue-as diretamente a um agente.",
                        "subagentsTitle": "Subagentes entre provedores",
                        "subagentsBody": "Inicie subagentes Codex a partir de uma sessão Claude. Divida o trabalho entre agentes. Encaminhe mensagens entre sessões.",
                        "tuisTitle": "Use suas TUIs favoritas",
                        "tuisBody": "Execute Claude Code, Codex ou OpenCode na interface de terminal nativa. O Happier captura e sincroniza tudo em cada dispositivo.",
                        "inboxTitle": "Uma caixa de entrada. Todas as sessões.",
                        "inboxBody": "Todas as aprovações pendentes, solicitações de permissão e sessões prontas para revisão, de cada máquina, em um só lugar.",
                        "mcpTitle": "Uma configuração MCP. Todos os provedores.",
                        "mcpBody": "Defina servidores MCP uma única vez. Eles funcionam em todos os backends, inclusive provedores que não oferecem suporte nativo a MCP.",
                        "controlTitle": "Enfileire, guie, bifurque, reverta",
                        "controlBody": "Enfileire mensagens enquanto o agente está ocupado. Guie uma execução em andamento. Bifurque a partir de qualquer mensagem. Desfaça quando necessário.",
                        "automationsTitle": "Automações",
                        "automationsBody": "Agende sessões recorrentes de agentes para monitorar PRs, verificar issues ou executar qualquer tarefa regularmente.",
                        "accountsTitle": "Várias contas e acompanhamento de cota",
                        "accountsBody": "Conecte várias contas Claude ou OpenAI: pessoal, trabalho, equipe. Monitore o uso de cada uma diretamente no app.",
                        "promptsTitle": "Prompts, skills e perfis",
                        "promptsBody": "Prompts reutilizáveis, pacotes de skills e perfis de backend, sincronizados em todas as sessões e dispositivos.",
                        "privacyTitle": "Código aberto. Criptografado de ponta a ponta. Auto-hospedável.",
                        "privacyBody": "Suas sessões ficam privadas. O código é aberto. Hospede você mesmo com um único comando.",
                        "petsTitle": "Conheça Pets",
                        "petsBody": "Um pequeno companheiro para as sessões longas. Útil? Talvez. Charmoso? Com certeza."
                    },
                    "anywhere": {
                        "title": "Comece em qualquer lugar. Continue em todos.",
                        "wideTitle": "Comece em qualquer lugar.\nContinue em todo lugar.",
                        "body": "Inicie uma sessão de qualquer lugar. Acompanhe ao vivo, envie mensagens e aprove permissões pelo celular, navegador ou desktop.",
                        "alt": "Imagem abstrata de espaço reservado para sessões de agentes entre dispositivos."
                    },
                    "terminalTuis": {
                        "title": "Você ama o terminal? Nós também!",
                        "wideTitle": "Você ama o terminal?\nNós também!",
                        "body": "Execute Claude Code, Codex ou OpenCode na interface de terminal nativa. Acompanhe, envie mensagens e aprove permissões pelo celular.",
                        "alt": "Imagem abstrata de espaço reservado para sincronização de TUI de terminal."
                    },
                    "cockpit": {
                        "title": "Tudo o que você precisa. A um toque.",
                        "wideTitle": "Tudo o que você precisa.\nA um toque",
                        "body": "Chat, arquivos, Git, editor, terminal. Interaja com seu agente, navegue e edite arquivos, revise diffs, gerencie branches Git, abra PRs e abra um terminal ao vivo.",
                        "alt": "Imagem abstrata de espaço reservado para o cockpit móvel."
                    },
                    "existingSessions": {
                        "title": "Sessões Claude, Codex, OpenCode existentes? Já estão lá.",
                        "body": "Navegue por qualquer sessão Claude, Codex ou OpenCode, em execução ou não.",
                        "alt": "Imagem abstrata de espaço reservado para sessões de provedores existentes."
                    },
                    "voiceAssistant": {
                        "title": "Um colega com quem você pode conversar",
                        "wideTitle": "Assistente de voz: um colega com quem você pode conversar",
                        "body": "O assistente de voz monitora todas as suas sessões em execução. Pense nas próximas mudanças, aprove permissões e muito mais, sem usar as mãos.",
                        "alt": "Imagem abstrata de espaço reservado para o assistente de voz."
                    },
                    "reviewComments": {
                        "title": "Revise código e deixe comentários",
                        "body": "Navegue pelas mudanças e diffs do seu agente. Marque as linhas exatas que você quer abordar. Envie-as a um agente na sessão atual ou em uma nova.",
                        "alt": "Imagem abstrata de espaço reservado para comentários de revisão."
                    },
                    "subagents": {
                        "title": "Uma sessão, subagentes multiprovedor",
                        "body": "Inicie Codex, Claude ou qualquer outro subagente em qualquer sessão. Use a força de cada um e faça todos trabalharem juntos na mesma sessão.",
                        "alt": "Imagem abstrata de espaço reservado para subagentes entre provedores."
                    },
                    "inbox": {
                        "title": "Nunca mais perca o fio da conversa",
                        "body": "Rodando 10 sessões ao mesmo tempo e perdendo o que precisa da sua atenção? Sua caixa de entrada mostra toda a atividade, de cada sessão e máquina.",
                        "alt": "Imagem abstrata de espaço reservado para a caixa de entrada global."
                    },
                    "mcp": {
                        "title": "Uma configuração. Todos os provedores.",
                        "wideTitle": "Uma configuração.\nTodos os provedores.",
                        "body": "Defina MCPs uma vez no Happier e eles funcionam em todos os backends, até mesmo os que não oferecem suporte nativo a MCP. Gerencie skills, prompts e mais!",
                        "alt": "Imagem abstrata de espaço reservado para configuração MCP compartilhada."
                    },
                    "queue": {
                        "title": "Enfileire, guie, bifurque, reverta",
                        "body": "Enfileire mensagens enquanto o agente está ocupado. Guie uma sessão em execução. Bifurque a partir de qualquer mensagem. Reverta se algo sair do controle.",
                        "alt": "Imagem abstrata de espaço reservado para ferramentas de controle de sessão."
                    },
                    "automations": {
                        "title": "Seu agente, agendado",
                        "body": "Agende sessões recorrentes para monitorar pull requests, verificar issues ou executar qualquer tarefa regularmente.",
                        "alt": "Imagem abstrata de espaço reservado para automações agendadas de agentes."
                    },
                    "accounts": {
                        "title": "Várias contas e acompanhamento de cota",
                        "body": "Conecte várias contas OpenAI ou Claude. Monitore uso e cotas de cada uma diretamente no app.",
                        "alt": "Imagem abstrata de espaço reservado para contas conectadas e cotas."
                    },
                    "privacy": {
                        "title": "Código aberto. Criptografado de ponta a ponta.",
                        "wideTitle": "Código aberto.\nCriptografado de ponta a ponta.",
                        "body": "Seu código, prompts e conteúdo de sessão são criptografados no seu dispositivo antes de chegar a qualquer servidor. Privado por design. Aberto por padrão.",
                        "alt": "Imagem abstrata de espaço reservado para privacidade e auto-hospedagem."
                    },
                    "pets": {
                        "title": "Nunca se sinta sozinho. Conheça Pets.",
                        "wideTitle": "Nunca se sinta sozinho.\nConheça Pets.",
                        "body": "Um pequeno companheiro que ajuda você a manter o ritmo entre sessões. Útil? Talvez. Charmoso? Com certeza.",
                        "alt": "Imagem abstrata de espaço reservado para Pets."
                    }
                }
            },
  },

  terminal: {
    // Used by terminal connection screens
    webBrowserRequired: "Navegador web necessário",
    webBrowserRequiredDescription:
      "Links de conexão de terminal só podem ser abertos em um navegador web por questões de segurança. Use o leitor de código QR ou abra este link num computador.",
    processingConnection: "Processando conexão...",
    invalidConnectionLink: "Link de conexão inválido",
    invalidConnectionLinkDescription:
      "O link de conexão está ausente ou inválido. Verifique a URL e tente novamente.",
    connectTerminal: "Conectar terminal",
    terminalRequestDescription:
      "Um terminal está solicitando conexão à sua conta Happier Coder. Isso permitirá que o terminal envie e receba mensagens com segurança.",
    connectionDetails: "Detalhes da conexão",
    publicKey: "Chave pública",
    encryption: "Criptografia",
    endToEndEncrypted: "Criptografia ponta a ponta",
    acceptConnection: "Aceitar conexão",
    connecting: "Conectando...",
    reject: "Rejeitar",
    security: "Segurança",
    securityFooter:
      "Este link de conexão foi processado com segurança no seu navegador e nunca foi enviado para nenhum servidor. Seus dados privados permanecerão seguros e apenas você pode descriptografar as mensagens.",
    securityFooterDevice:
      "Esta conexão foi processada com segurança no seu dispositivo e nunca foi enviada para nenhum servidor. Seus dados privados permanecerão seguros e apenas você pode descriptografar as mensagens.",
    clientSideProcessing: "Processamento do lado cliente",
    linkProcessedLocally: "Link processado localmente no navegador",
    linkProcessedOnDevice: "Link processado localmente no dispositivo",
    switchServerToConnectTerminal: ({ serverUrl }: { serverUrl: string }) =>
      `Esta conexão é para ${serverUrl}. Trocar de servidor e continuar?`,
  },

  terminalEmbedded: {
    dockMenuA11y: "Ancorar terminal",
    settings: {
      locationTitle: "Local do terminal incorporado",
    },
    quickKeys: {
      esc: "ESC",
      tab: "TAB",
      ctrlC: "Ctrl + C",
      ctrlD: "Ctrl + D",
      enter: "Enter ↵",
    },
    location: {
      sidebar: "Barra lateral",
      details: "Painel de detalhes",
      bottom: "Painel inferior",
    },
    errors: {
      missingMachineTarget: "Esta sessão está sem um destino de máquina.",
      rpcTargetUnavailable: "O RPC da máquina não está disponível para esta máquina.",
      machineUnreachable: "A máquina não está acessível.",
      disabled: "O suporte a terminal está desativado na configuração do daemon. Ative-o e reinicie o daemon.",
      disabledLocally: "O terminal integrado está desativado neste aplicativo. Se a opção estiver disponível, ative-o em Configurações → Recursos.",
      disabledOnServer: "O terminal integrado não está disponível neste servidor. Peça a quem administra o servidor para verificar se ele é compatível e está ativado.",
      disabledUnavailable: "O terminal integrado não está disponível aqui.",
      notFound: "Sessão de terminal não encontrada. Tente reiniciar.",
      cwdDenied: "O daemon não tem permissão para usar este diretório de trabalho.",
      spawnFailed: "Falha ao iniciar o processo do terminal.",
      invalidRequest: "Solicitação de terminal inválida.",
      busy: "O terminal está ocupado. Tente novamente.",
    },
  },

  modals: {
    // Used across connect flows and settings
    authenticateTerminal: "Autenticar terminal",
    pasteUrlFromTerminal: "Cole a URL de autenticação do seu terminal",
    deviceLinkedSuccessfully: "Dispositivo vinculado com sucesso",
    terminalConnectedSuccessfully: "Terminal conectado com sucesso",
    terminalAlreadyConnected: "Conexão Já Utilizada",
    terminalConnectionAlreadyUsedDescription: "Este link de conexão já foi usado por outro dispositivo. Para conectar vários dispositivos ao mesmo terminal, saia e faça login na mesma conta em todos os dispositivos.",
    authRequestExpired: "Conexão Expirada",
    authRequestExpiredDescription: "Este link de conexão expirou. Por favor, gere um novo link a partir do seu terminal.",
    pleaseSignInFirst: "Por favor, faça login (ou crie uma conta) primeiro.",
    invalidAuthUrl: "URL de autenticação inválida",
    microphoneAccessRequiredTitle: "É necessário acesso ao microfone",
    microphoneAccessRequiredRequestPermission:
      "O Happier precisa de acesso ao seu microfone para o chat por voz. Conceda a permissão quando solicitado.",
    microphoneAccessRequiredEnableInSettings:
      "O Happier precisa de acesso ao seu microfone para o chat por voz. Ative o acesso ao microfone nas configurações do seu dispositivo.",
    microphoneAccessRequiredBrowserInstructions:
      "Permita o acesso ao microfone nas configurações do navegador. Talvez seja necessário clicar no ícone de cadeado na barra de endereços e habilitar a permissão do microfone para este site.",
    openSettings: "Abrir configurações",
    developerMode: "Modo desenvolvedor",
    developerModeEnabled: "Modo desenvolvedor ativado",
    developerModeDisabled: "Modo desenvolvedor desativado",
    disconnectGithub: "Desconectar GitHub",
    disconnectGithubConfirm:
      "Ao desconectar, Amigos e o compartilhamento entre amigos ficam desativados até você reconectar.",
    disconnectService: ({ service }: { service: string }) =>
      `Desconectar ${service}`,
    disconnectServiceConfirm: ({ service }: { service: string }) =>
      `Tem certeza de que deseja desconectar ${service} da sua conta?`,
    disconnect: "Desconectar",
    failedToConnectTerminal: "Falha ao conectar terminal",
    cameraPermissionsRequiredToConnectTerminal:
      "Permissões de câmera são necessárias para conectar terminal",
    failedToLinkDevice: "Falha ao vincular dispositivo",
    deviceLinkRequestNotFound: "Não foi encontrado nenhum pedido de vinculação pendente neste relay. Verifique se ambos os dispositivos usam o mesmo relay e gere um novo código QR.",
    cameraPermissionsRequiredToScanQr:
      "Permissões de câmera são necessárias para escanear códigos QR",
    qrScannerUnavailable:
      "Não foi possível abrir o leitor de QR. Tente novamente ou insira a URL manualmente.",
  },

  navigation: {
      sessionDocumentTitle: ({ name }: { name: string }) => `Happier - ${name}`,
    // Navigation titles and screen headers
    connectTerminal: "Conectar terminal",
    linkNewDevice: "Vincular novo dispositivo",
    restoreWithSecretKey: "Restaurar com chave secreta",
    whatsNew: "Novidades",
    friends: "Amigos",
    automations: "Automações",
    automation: "Automação",
    newAutomation: "Nova automação",
    sourceControl: "Controle de versão",
    developerTools: "Ferramentas de desenvolvedor",
    listComponentsDemo: "Demo de componentes de lista",
    typography: "Tipografia",
    colors: "Cores",
    toolViewsDemo: "Demo de visualizações de ferramentas",
    maskedProgress: "Progresso mascarado",
    shimmerViewDemo: "Demo de efeito de brilho",
    multiTextInput: "Entrada de texto múltipla",
    connectClaude: "Conectar ao Claude",
    zenNewTask: "Nova tarefa",
    zenTaskDetails: "Detalhes da tarefa",
  },

  welcome: {
    // Main welcome screen for unauthenticated users
    title: "Cliente móvel Codex e Claude Code",
    subtitle:
      "Criptografia de ponta a ponta por padrão, com restauração da conta nos seus outros dispositivos.",
    createAccount: "Criar conta",
    chooseEncryptionTitle: "Escolha a criptografia",
    chooseEncryptionBody: "Este servidor oferece suporte a contas criptografadas e não criptografadas. Escolha como você quer armazenar os dados da sua conta.",
    chooseEncryptionEncrypted: "Continuar com criptografia de ponta a ponta",
    chooseEncryptionPlain: "Continuar sem criptografia",
    signUpWithProvider: ({ provider }: { provider: string }) =>
      `Continuar com ${provider}`,
    signInWithCertificate: "Entrar com certificado",
    linkOrRestoreAccount: "Vincular ou restaurar conta",
    loginWithMobileApp: "Fazer login com aplicativo móvel",
    serverUnavailableTitle: "Não é possível conectar ao Relay",
    serverUnavailableBody: ({ serverUrl }: { serverUrl: string }) =>
      `Não conseguimos conectar a ${serverUrl}. Tente novamente ou escolha outro Relay para continuar.`,
    serverIncompatibleTitle: "Relay não suportado",
    serverIncompatibleBody: ({ serverUrl }: { serverUrl: string }) =>
      `O Relay em ${serverUrl} retornou uma resposta inesperada. Atualize esse Relay ou escolha outro Relay para continuar.`,

    // Unified onboarding redesign — BrandPanel (left pane / mobile hero)
    brandTaglineLine1: "Comece em qualquer lugar.",
    brandTaglineLine2: "Continue em todo lugar.",
    brandSubTagline: "Um centro de controle para cada agente de programação — em todos os dispositivos que você tem.",
    brandTrustStrip: "CRIPTOGRAFIA DE PONTA A PONTA · CÓDIGO ABERTO · AUTO-HOSPEDÁVEL",
    providerMarkRowAccessibilityLabel: "Agentes de programação com IA compatíveis",

    // Unified onboarding redesign — welcome decision (right pane)
    welcomeQuestionTitle: "Bem-vindo.",
    welcomeQuestionSubtitle: "É a sua primeira vez aqui?",
    welcomeQuestionBody: "Happier é o centro de controle dos seus agentes de programação com IA. Sem precisar de e-mail. Sua conta é uma chave privada, gerada neste dispositivo.",

    welcomePrimaryButton: "Primeira vez aqui — vamos começar",
    welcomePrimarySubtitle: "Um toque. Sem formulário. Sua chave vive aqui.",

    welcomeSecondaryButton: "Entrar — já uso o Happier",
    welcomeSecondarySubtitle: "Escaneie um código QR ou insira sua chave secreta",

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
    welcomeReturningTitle1: "Bem-vindo de volta.",
    welcomeReturningTitle2: "Que bom te ver.",
    welcomeReturningTitle3: "Que bom que você veio.",
    welcomeReturningTitle4: "Sinta-se em casa.",
    welcomeReturningSubtitle1: "Vamos retomar de onde paramos.",
    welcomeReturningSubtitle2: "Pronto para começar?",
    welcomeReturningSubtitle3: "O que vamos construir hoje?",

    // Returning-user buttons. For returning users we invert the visual
    // hierarchy: Login becomes the filled primary action (probability of
    // intent is high), Start fresh becomes the bordered secondary action.
    // "I already use Happier" is dropped from the login button title for
    // returning users because — they obviously do already use Happier.
    welcomeReturningLoginButton: "Entrar — vamos retomar de onde paramos",
    welcomeReturningStartFreshButton: "Comece do zero — crie uma nova conta",
    welcomeReturningStartFreshSubtitle: "Gere uma nova chave neste dispositivo.",

    // Welcome step footer links
    welcomeFooterRelay: "Auto-hospedagem?",
    welcomeFooterRelayAction: "Use seu próprio Relay",
    // Shown in place of welcomeFooterRelay when the active server is a
    // custom (non-Happier-Cloud) relay. The action below the label is the
    // relay's host (optionally with :port) followed by a small pencil
    // icon so the user can tap to edit. Long hostnames are truncated with
    // a tail-ellipsis to avoid colliding with the right-side Docs group.
    welcomeFooterRelayActiveLabel: "Seu relay:",
    welcomeFooterRelayEditAccessibility: "Alterar relay",
    welcomeFooterDocs: "Precisa de ajuda?",
    welcomeFooterDocsAction: "Documentação",
    welcomeFooterGithubLabel: "Repositório do GitHub",
    welcomeFooterDiscordLabel: "Comunidade do Discord",

    // Mobile brand hero CTA
    brandHeroGetStarted: "Começar",
  },

      sessionGettingStarted: {

          title: {

              connectMachine: 'Configura este computador',

              startDaemon: 'Reconecta este computador',

              createSession: 'Cria uma sessão',

              selectSession: 'Seleciona uma sessão',

              loading: 'Carregando…',

          },
        cliFollowUpTitle: 'Alternativa pelo terminal (opcional)',
        manualDisclosure: {
            show: 'Mostrar os passos manuais do terminal',
            hide: 'Ocultar os passos manuais do terminal',
        },

          subtitle: {

              connectMachine: ({ targetLabel }: { targetLabel: string }) =>

                  `Use o fluxo de configuração da área de trabalho para conectar este computador a ${targetLabel}. Abra os passos manuais apenas se preferir o caminho do terminal.`,

              startDaemon: ({ targetLabel }: { targetLabel: string }) =>

                  `Use o fluxo de configuração da área de trabalho para reconectar o serviço em segundo plano de ${targetLabel}. Abra os passos manuais apenas se você já estiver nesse computador.`,
              connectMachineElsewhere: ({ targetLabel }: { targetLabel: string }) => `Abra o Happier no computador que você quer conectar a ${targetLabel}, ou execute nele os passos de terminal abaixo.`,
              startDaemonElsewhere: ({ targetLabel }: { targetLabel: string }) => `Abra o Happier nesse computador para reconectar o serviço em segundo plano a ${targetLabel}, ou execute nele os passos de terminal abaixo.`,

              createSession: 'Comece uma sessão nova com o botão + ou a partir do terminal.',

              selectSession: 'Escolha uma sessão na barra lateral para vê-la aqui.',

              loading: 'Buscando suas máquinas e sessões…',

          },

          steps: {

              openSetup: {

                  title: 'Use o fluxo de configuração da área de trabalho',

                  description: 'Este é o caminho recomendado. Ele configura o Relay, instala o serviço em segundo plano e mantém o restante da configuração no app.',

              },

              startDaemonOpenSetup: {

                  description: 'Use o fluxo de configuração da área de trabalho para reconectar ou reparar o serviço em segundo plano neste computador antes de recorrer aos comandos do terminal.',

              },

              installCli: {

                  title: 'Instale a CLI',

                  description: 'Execute isto uma vez na máquina que você quer conectar.',

                  copyLabel: 'Comando de instalação',

              },

              serverSetup: {

                  title: 'Defina o Relay ativo',

                  description: 'É uma configuração única para que os próximos comandos apontem para o Relay correto.',

                  copyLabel: 'Configuração do Relay',

              },

              authLogin: {

                  title: 'Entrar',

                  description: 'Isso mostra um QR / link para conectar seu terminal à sua conta.',

                  copyLabel: 'Login de autenticação',

              },

              daemonInstall: {

                  title: 'Instale o serviço em segundo plano (recomendado)',

                  description: 'Mantém o Happier pronto em segundo plano para inicializações remotas.',

                  copyLabel: 'Instalação do daemon',

              },

              startDaemonInstall: {

                  description: 'Instala um serviço de usuário sempre ativo e o inicia.',

              },

              daemonStart: {

                  title: 'Inicie o serviço em segundo plano uma vez',

                  description: 'Use isto se você só precisa que ele esteja em execução agora.',

                  copyLabel: 'Inicialização do daemon',

              },

              createSession: {

                  title: 'Crie uma sessão',

                  description: 'Use o botão + no app ou execute uma destas opções no terminal.',

                  copyLabel: 'Criar sessão',

              },

              startSession: {

                  title: 'Inicie uma sessão a partir do seu computador',

                  description: 'Ou use o botão + no app.',

                  copyLabel: 'Iniciar sessão',

              },

          },

      },


    setupSurface: {
        acquisitionResolvingReleaseStatus: "Buscando a versão da linha de comando do Happier.",
        acquisitionDownloadingStatus: "Baixando a linha de comando do Happier.",
        acquisitionVerifyingStatus: "Verificando o download.",
        acquisitionUnpackingStatus: "Descompactando a linha de comando do Happier.",
        acquisitionInstallingStatus: "Instalando a linha de comando do Happier.",
        acquisitionFinalizingStatus: "Finalizando a instalação da linha de comando.",
        acquisitionCheckingCliStatus: "Verificando a linha de comando do Happier.",
        acquisitionCheckingDaemonStatus: "Verificando o serviço em segundo plano.",
        acquisitionReleaseFailed: "O Happier não encontrou a versão da linha de comando. Tente novamente.",
        acquisitionDownloadFailed: "O download da linha de comando não foi concluído. Tente novamente.",
        acquisitionVerificationFailed: "O Happier não conseguiu verificar o download. Tente novamente.",
        acquisitionInstallFailed: "A instalação da linha de comando não foi concluída. Tente novamente.",
        acquisitionDownloadBytes: ({ received }: { received: string }) => `${received} baixados`,
        acquisitionDownloadBytesTotal: ({ received, total }: { received: string; total: string }) => `${received} de ${total} baixados`,
    checkingTitle: 'Verificando este computador',
    checkingStatus: ({ relay }: { relay: string }) => `Estamos vendo o que este computador já tem para ${relay}.`,
    workingTitle: 'Configurando este computador',
    movingTitle: ({ relay }: { relay: string }) => `Movendo este computador para ${relay}`,
    stagePrepareStatus: 'Preparando a linha de comando do Happier neste computador.',
    stageConnectStatus: ({ relay }: { relay: string }) => `Conectando este computador a ${relay}. Você não precisa fazer nada.`,
    stageConnectStatusAs: ({ relay, account }: { relay: string; account: string }) => `Conectando este computador a ${relay} como ${account}. Você não precisa fazer nada.`,
    stageServiceStatus: 'Instalando o serviço em segundo plano que mantém suas sessões acessíveis.',
    stageServiceStartStatus: 'Iniciando o serviço em segundo plano que mantém suas sessões acessíveis.',
    stageServiceRestartStatus: 'Reiniciando o serviço em segundo plano com as novas configurações.',
    stageVerifyStatus: ({ relay }: { relay: string }) => `Verificando se este computador responde em ${relay}.`,
    blockedTitle: 'Configuração interrompida',
    blockedStatusFallback: 'A configuração não pôde terminar. Sua conta e suas sessões continuam intactas.',
    blockedServiceConflictStatus: 'Primeiro é preciso resolver outro serviço em segundo plano deste computador. Ele ficou como estava — abra Detalhes para ver qual.',
    blockedServiceManagerUnavailableStatus: 'O Happier não pode configurar o serviço em segundo plano neste computador. Abra Detalhes para obter ajuda ou continue com suas outras máquinas.',
    blockedConsentDeclinedStatus: 'A configuração parou. O serviço em segundo plano que já existia ficou exatamente como estava.',
    blockedAccountKeptStatus: 'A configuração parou. Este computador continua conectado à conta em que está com sessão iniciada.',
    blockedAccountChangedStatus: 'Este computador entrou em outra conta enquanto a configuração decorria, por isso ela parou antes do emparelhamento. Tente de novo.',
    blockedPairingDeclinedStatus: 'Este computador não foi aprovado para se conectar. Sua conta e suas sessões continuam intactas.',
    blockedPairingIncompleteStatus: 'A conexão deste computador não terminou.',
    blockedCliOutdatedStatus: 'A linha de comando do Happier neste computador é mais antiga do que a configuração precisa. Atualize o Happier e tente de novo.',
    blockedCliChannelOutdatedStatus: ({ channel }: { channel: string }) => `Este computador usa a CLI ${channel}, que é mais antiga do que este app precisa.`,
    blockedCliChannelOutdatedVersionStatus: ({ channel, version }: { channel: string; version: string }) => `Este computador usa a CLI ${channel}. A versão mais recente, ${version}, é mais antiga do que este app precisa.`,
    blockedCliUnresponsiveStatus: 'A linha de comando do Happier parou de responder.',
        blockedCliUnavailableStatus: "O Happier não conseguiu iniciar sua linha de comando neste computador.",
    blockedCliFailedStatus: 'O Happier não conseguiu terminar de ler a configuração deste computador.',
    blockedStepStatus: ({ step }: { step: string }) => `Não foi possível concluir: ${step}`,
    unreachableStatus: ({ relay }: { relay: string }) => `Este computador ainda não responde em ${relay}.`,
    notConvergedStatus: ({ relay }: { relay: string }) => `O serviço em segundo plano deste computador ainda não terminou de iniciar para ${relay}.`,
    canceledTitle: 'Configuração cancelada',
    canceledStatus: 'Nada ficou pela metade. Executar a configuração de novo continua daqui.',
    stepOfTotal: ({ step, total }: { step: number; total: number }) => `Etapa ${step} de ${total}`,
    hideDetails: 'Ocultar detalhes',
    consentTitle: 'Substituir o serviço em segundo plano deste computador?',
    consentBodyFallback: 'Já existe um serviço em segundo plano do Happier neste computador que não é gerenciado por este app.',
    consentServicesList: ({ services }: { services: string }) => `Serviços afetados: ${services}`,
    consentConfirm: 'Substituir',
    consentKeep: 'Manter o serviço atual',
    relayMoveTitle: 'Mover o serviço em segundo plano para este Relay?',
    relayMoveBody: ({ relay }: { relay: string }) => `O servi\u00e7o em segundo plano deste computador est\u00e1 noutro Relay. Mov\u00ea-lo para ${relay}?`,
    relayMoveConfirm: 'Mover',
    relayMoveKeep: 'Deixar como está',
    relayMoveAlways: 'Mover sempre',
    relayConnectToo: ({ relay }: { relay: string }) => `Conectar também a ${relay}`,
    relayMoveBodyFromTo: ({ from, to }: { from: string; to: string }) => `O serviço em segundo plano deste computador está conectado a ${from}. Movê-lo para ${to}? Ele deixará de responder em ${from}.`,
    accountMoveTitle: ({ account }: { account: string }) => `Mudar este computador para ${account}?`,
    accountMoveBody: ({ from, to, relay }: { from: string; to: string; relay: string }) => `Este computador está conectado a ${relay} como ${from}. Depois de mudar para ${to}, ${from} não alcançará mais este computador.`,
    accountMoveBodyAcrossRelays: ({ from, fromRelay, to, toRelay }: { from: string; fromRelay: string; to: string; toRelay: string }) => `Este computador está conectado a ${fromRelay} como ${from}. Depois de mudar para ${to} em ${toRelay}, ${from} não alcançará mais este computador.`,
    accountMoveConfirm: 'Mudar',
    consentTakeoverTitle: 'Deixar o Happier gerenciar o serviço em segundo plano aqui?',
    consentTakeoverConfirm: 'Assumir',
    continueWithoutAction: 'Continuar sem este computador',
    updateCliAction: 'Atualizar',
    cliChoiceTitle: ({ version }: { version: string }) => `A CLI do Happier ${version} já está instalada`,
    cliChoiceTitleUnknownVersion: 'A CLI do Happier já está instalada',
    cliChoiceBody: ({ path }: { path: string }) => `Ela está em ${path}. O Happier pode instalar a própria cópia, mantê-la atualizada e colocá-la primeiro no seu PATH, ou você pode continuar usando esta.`,
    cliChoiceBodyOutdated: ({ path }: { path: string }) => `Ela está em ${path} e é antiga demais para a configuração. O Happier pode instalar a própria cópia atualizada e colocá-la primeiro no seu PATH, ou você pode manter a sua e atualizá-la você mesmo.`,
    cliChoiceTitleMissing: 'Sua CLI do Happier não está mais instalada',
    cliChoiceBodyMissing: ({ path }: { path: string }) => `Você escolheu manter a que estava em ${path}, e ela não está mais lá. O Happier pode instalar a própria cópia e mantê-la atualizada, ou você pode reinstalar a sua e continuar usando-a.`,
    cliChoiceBodyKeepBlocked: ({ path, link }: { path: string; link: string }) => `Ela está em ${path}, mas novos terminais executam primeiro a CLI do Happier por meio de ${link}, que o Happier não adicionou. Deixe o Happier gerenciar a linha de comando, ou remova ${link} e execute a configuração de novo para manter a sua.`,
    cliChoiceNotNow: 'Agora não',
    cliChoiceManage: 'Deixar o Happier gerenciar',
    cliChoiceKeep: 'Manter a minha',
    blockedCliChoiceStatus: 'A configuração parou antes de alterar qualquer coisa. Escolha quem gerencia a linha de comando para continuar.',
    blockedCliOwnOutdatedStatus: ({ command }: { command: string }) => `Sua linha de comando é antiga demais para a configuração. Atualize-a com ${command}`,
    blockedCliOwnOutdatedUnknownStatus: 'Sua linha de comando é antiga demais para a configuração. Atualize-a onde você a instalou.',
    blockedCliOwnMissingStatus: 'A linha de comando que você manteve não está mais instalada. Reinstale-a ou deixe o Happier gerenciar a linha de comando.',
    cliTrustTitle: 'Aprovar esta linha de comandos?',
    cliTrustBody: ({ command }: { command: string }) => `O Happier não instalou a linha de comandos em ${command}. Aprová-la permite-lhe ler e escrever as sessões desta conta. Aprove apenas a que colocou você mesmo.`,
    cliTrustBodyUnknownCommand: 'O Happier não instalou esta linha de comandos. Aprová-la permite-lhe ler e escrever as sessões desta conta. Aprove apenas a que colocou você mesmo.',
    cliTrustApprove: 'Aprovar',
  },

  setupOnboarding: {
          screenTitle: 'Configura este computador',
          webDesktopOnlyTitle: 'É necessário o app de desktop',
          webDesktopOnlyBody: 'Abra o app de desktop para configurar este computador. O app web pode mostrar o status, mas não pode instalar ou configurar o serviço em segundo plano.',
          preAuthTitle: 'Escolha o seu Relay antes de entrar',
          preAuthBody: 'Escolha o Relay que você quer usar neste computador antes de criar, restaurar ou entrar em uma conta.',
          preAuthContinueHint: 'Quando você continuar, o Happier o levará de volta para entrar no Relay selecionado e depois retornará aqui para concluir a configuração.',
    currentRelayTitle: 'Relay selecionado',
    currentRelayDescription: ({ relayUrl }: { relayUrl: string }) => `Relay selecionado: ${relayUrl}`,
    savedRelaysTitle: 'Relays salvos',
    customRelayUrlLabel: 'URL do Relay',
    relayNameLabel: 'Nome do Relay',
    addAndUseRelay: 'Adicionar Relay',
    changeRelayAction: 'Usar uma URL de Relay diferente',
          continueToAuth: 'Continuar com o Relay selecionado',
          continueWithLocalRelayAction: 'Continuar com este Relay local',
    postAuthTitle: 'Concluir a configuração deste computador',
    postAuthBody: 'Você entrou. Continue com o fluxo de configuração local para deixar este computador pronto para o Relay selecionado.',
    controlPanelTitle: 'Resumo de prontidão',
    activeRelaySummaryTitle: 'Relay ativo',
    resumeIntentTitle: 'Continuar a configuração neste computador',
          resumeIntentBody: 'Entre ou crie uma conta para continuar configurando este computador para o Relay selecionado.',
          openSetupAction: 'Configurar este computador',
      },

  review: {
    // Used by utils/requestReview.ts
    enjoyingApp: "Curtindo o aplicativo?",
    feedbackPrompt: "Adoraríamos ouvir seu feedback!",
    yesILoveIt: "Sim, eu amo!",
    notReally: "Não muito",
  },

	  items: {
	    // Used by Item component for copy toast
	    copiedToClipboard: ({ label }: { label: string }) =>
	      `${label} copiado para a área de transferência`,
	    failedToCopyToClipboard: "Falha ao copiar para a área de transferência",
	  },

    machine: {
    offlineUnableToSpawn:
      "Inicializador desativado enquanto a máquina está offline",
    offlineHelp:
      "• Verifique se seu computador está online\n• Execute `happier daemon status` para diagnosticar\n• Você está usando a versão mais recente do CLI? Execute `happier self update`",
    launchNewSessionInDirectory: "Iniciar nova sessão no diretório",
    customPathPlaceholder: "Digite um caminho personalizado",
    tools: {
      title: "Ferramentas",
      installablesTitle: "Instaláveis",
      installablesSubtitle:
        "Gerencie ferramentas instaláveis para esta máquina.",
    },
    installables: {
      screenTitle: "Instaláveis",
      aboutGroupTitle: "Sobre",
      aboutSubtitle:
        "Gerencie ferramentas que o Happier pode instalar e manter atualizadas nesta máquina.",
      experimentalGroupTitle: ({ title }: { title: string }) =>
        `${title} (experimental)`,
      autoInstallTitle: "Auto-instalar quando necessário",
      autoInstallSubtitle:
        "Instala em segundo plano quando necessário para um backend selecionado (best-effort).",
      autoUpdateTitle: "Auto-atualizar",
      autoUpdatePromptTitle: "Auto-atualizar",
      autoUpdatePromptBody:
        "Escolha como o Happier deve lidar com atualizações para este instalável.",
      autoUpdateModes: {
        off: "Desativado",
        notify: "Notificar",
        auto: "Automático",
      },
    },
    daemon: "Daemon (serviço)",
    status: "Estado",
    daemonStatus: {
      unknown: "Desconhecido",
      stopped: "Parado",
      likelyAlive: "Provavelmente ativo",
    },
    thisComputer: {
        notSetUp: 'Este computador ainda não está configurado.',
        connectedAs: ({ relay, account }: { relay: string; account: string }) => `Conectado a ${relay} como ${account}.`,
        cliTitle: 'Linha de comando',
        cliManaged: ({ version }: { version: string }) => `Happier ${version}, instalado por este app`,
        cliManagedOnChannel: ({ channel, version }: { channel: string; version: string }) => `CLI ${channel} ${version}, instalado por este app`,
        cliChoiceManaged: 'Gerenciada pelo Happier',
        cliChoiceOwn: ({ path }: { path: string }) => `A sua — ${path}`,
        cliChoiceChange: 'Mudar quem gerencia a linha de comando',
        cliOldCopyTitle: 'Linha de comando antiga',
        cliOldCopyRemove: ({ path, command }: { path: string; command: string }) => `Ainda instalada em ${path}. Remova-a com ${command}`,
        cliOldCopyPath: ({ path }: { path: string }) => `Ainda instalada em ${path}.`,
        cliChannelStable: 'Estável',
        cliChannelPreview: 'Preview',
        cliChannelDev: 'Dev',
        cliManagedUnknownVersion: 'Instalada por este app',
        cliFromPath: ({ version, path }: { version: string; path: string }) => `${version} de ${path}`,
        updateCliTitle: 'Atualizar a linha de comando',
        updateCliAvailable: ({ version }: { version: string }) => `Happier ${version} está disponível.`,
        updateCliKept: ({ version, command }: { version: string; command: string }) => `Happier ${version} está disponível. Atualize-a com ${command}`,
        relayAccount: ({ account }: { account: string }) => `Sessão iniciada como ${account}`,
        updatingCli: 'Atualizando a linha de comando',
        cliNotManaged: 'O Happier não instalou esta linha de comando, então não vai substituí-la.',
        cliUpdateFailed: 'A atualização não terminou. Tente de novo.',
        cliUpdateRestartNotConverged: 'A linha de comando foi atualizada, mas o serviço em segundo plano ainda executa a versão anterior. Tente de novo.',
    },
    cliPath: {
      title: "Terminal",
      footer: "O Happier Desktop só altera as entradas PATH que criou; as do instalador de shell são mantidas.",
      cleanupTitle: "Remover componentes do Desktop",
      cleanupSubtitle: "Remover a linha de comandos e os serviços do Desktop e sair.",
      cleanupConfirmTitle: "Remover os componentes do Desktop e sair?",
      cleanupConfirmBody: "Isto remove os ficheiros da linha de comandos, as entradas PATH e os serviços do Desktop quando nenhuma outra aplicação Desktop precisa deles. Os componentes partilhados ou instalados por si são mantidos, assim como o histórico de sessões e os dados da conta. Os serviços removidos são parados, o que pode interromper as sessões em curso e o acesso remoto.\n\nO Desktop será encerrado após a limpeza. Depois remova a aplicação pelo sistema operativo; no macOS ou Linux portátil, remova o pacote ou ficheiro da aplicação. Abrir o Desktop novamente pode configurar os componentes de novo.",
      cleanupConfirmAction: "Remover componentes e sair",
      cleanupBusy: "A remover componentes do Desktop…",
      cleanupFailed: "A limpeza não terminou. Tente novamente.",
      cleanupQuitFailed: "A limpeza terminou, mas o Desktop não conseguiu sair. Encerre a aplicação antes de a remover.",
      addTitle: "Adicionar happier ao PATH",
      addSubtitle: "Disponibiliza o comando happier em novos terminais.",
      removeTitle: "Remover happier do PATH",
      removeSubtitle: "Remove apenas as entradas do PATH adicionadas pelo Happier Desktop.",
      added: "Adicionado. Abra um novo terminal para usar o happier.",
      alreadyPresent: "O happier já está no seu PATH.",
      existingCommand: ({ path }: { path: string }) => `Outro happier em ${path} já responde no seu terminal, então nada foi adicionado.`,
      removed: "As entradas do PATH adicionadas pelo Happier Desktop foram removidas.",
      nothingToRemove: "O Happier Desktop não adicionou nenhuma entrada ao PATH.",
    },
    stopDaemon: "Parar daemon",
    stopDaemonConfirmTitle: "Parar daemon?",
    stopDaemonConfirmBody:
      "Você não poderá iniciar novas sessões nesta máquina até reiniciar o daemon no seu computador. Suas sessões atuais continuarão ativas.",
    daemonStoppedTitle: "Daemon parado",
    stopDaemonFailed:
      "Falha ao parar o daemon. Talvez ele não esteja em execução.",
    renameTitle: "Renomear máquina",
    renameDescription:
      "Dê a esta máquina um nome personalizado. Deixe em branco para usar o hostname padrão.",
      renamePlaceholder: "Digite o nome da máquina",
      renamedSuccess: "Máquina renomeada com sucesso",
      renameFailed: "Falha ao renomear a máquina",
      actions: {
        removeMachine: "Remover máquina",
        removeMachineSubtitle: "Desconecta este computador e o remove da sua conta.",
        removeMachineConfirmBody: "O computador será desconectado da sua conta, e suas chaves de acesso e atribuições de automação serão excluídas. Ele mantém o que já baixou. Para usá-lo novamente, entre pelo CLI.",
        removeMachineSubtitleStaysSignedIn: "Remove esta máquina da sua lista. Ela continua conectada.",
        removeMachineConfirmBodyStaysSignedIn: "O computador será removido da sua lista, e suas chaves de acesso e atribuições de automação serão excluídas. Ele não será desconectado e pode reaparecer aqui. Para desconectá-lo, execute antes \"happier auth logout\" nesse computador.",
        removeMachineStillSignedIn: "Ainda conectado",
        removeMachineReplacedBody: "Este computador também está na sua lista como a máquina que substituiu esta. Para desconectá-lo, remova também essa máquina.",
        removeMachineMaybeSignedIn: "Este computador ainda pode estar conectado",
        removeMachineUnknownBody: "Ele foi removido da sua lista, mas não conseguimos saber quais acessos ele usa. Para ter certeza, saia em todos os lugares: todos os outros telefones, navegadores e computadores terão que entrar novamente, e este dispositivo continua conectado.\n\nSe a sua conta tem uma chave secreta, salve-a antes.",
        removeMachineAlreadyRemoved:
          "Esta máquina já foi removida da sua conta.",
      },
      replacementRepair: {
        replaceWithMachine: "Marcar como substituída",
        replaceWithMachineSubtitle: ({ machine }: { machine: string }) =>
          `Usar ${machine} como substituição desta máquina.`,
        chooseReplacementSubtitle: "Escolha qual máquina substitui esta.",
        pickerTitle: "Escolher máquina substituta",
        pickerCandidatesTitle: "Máquinas qualificadas",
        confirmTitle: "Marcar máquina como substituída?",
        confirmBody: ({ machine }: { machine: string }) =>
          `Sessões antigas e novos lançamentos desta máquina usarão ${machine}.`,
        confirmAction: "Substituir",
        undo: "Desfazer substituição",
        undoSubtitle: ({ machine }: { machine: string }) =>
          `Esta máquina está substituída atualmente por ${machine}.`,
        undoConfirmTitle: "Desfazer substituição da máquina?",
        undoConfirmBody:
          "Esta máquina voltará a aparecer como destino de lançamento se estiver disponível.",
        undoAction: "Desfazer",
        error: "Falha ao atualizar a substituição da máquina.",
      },
      lastKnownPid: "Último PID conhecido",
      lastKnownHttpPort: "Última porta HTTP conhecida",
      startedAt: "Iniciado em",
      cliVersion: "Versão do CLI",
    daemonStateVersion: "Versão do estado do daemon",
    activeSessions: ({ count }: { count: number }) =>
      `Sessões ativas (${count})`,
    machineGroup: "Máquina",
    host: "Host (servidor)",
    machineId: "ID da máquina",
    username: "Nome de usuário",
    homeDirectory: "Diretório home",
    platform: "Plataforma",
    architecture: "Arquitetura",
    lastSeen: "Visto pela última vez",
    never: "Nunca",
    metadataVersion: "Versão dos metadados",
    detectedClis: "CLIs detectados",
    detectedCliDetected: "Detectado",
    detectedCliNotDetected: "Não detectado",
    detectedCliUnknown: "Desconhecido",
    detectedCliNotSupported: "Não suportado (atualize o @happier-dev/cli)",
    untitledSession: "Sessão sem título",
    back: "Voltar",
    notFound: "Máquina não encontrada",
    unknownMachine: "máquina desconhecida",
    unknownPath: "caminho desconhecido",
    previousSessionsTitle: "Sessões anteriores (até as 5 mais recentes)",
    tmux: {
      overrideTitle: "Substituir o padrão da conta",
      overrideEnabledSubtitle: "Esta máquina usa seu próprio host de terminal para novas sessões.",
      overrideDisabledSubtitle: "Novas sessões herdam o host de terminal da sua conta.",
      notDetectedSubtitle: "tmux não foi detectado nesta máquina.",
      notDetectedMessage:
        "tmux não foi detectado nesta máquina. Instale o tmux e atualize a detecção.",
    },
    windows: {
      title: "Windows",
      remoteSessionConsoleTitle: "Mostrar console para sessões remotas",
      remoteSessionConsoleVisibleSubtitle:
        "Sessões remotas abrem em uma janela de console visível nesta máquina.",
      remoteSessionConsoleHiddenSubtitle:
        "Sessões remotas iniciam ocultas para evitar janelas abrindo/fechando.",
      remoteSessionConsoleUpdateFailed:
        "Falha ao atualizar a configuração do console de sessão no Windows.",
      remoteSessionModeTitle: "Modo de sessão remota",
      remoteSessionModeOverrideTitle: "Substituir o modo global de sessão do Windows",
      remoteSessionModeOverrideEnabledSubtitle:
        "Esta máquina usa seu próprio modo de sessão remota do Windows.",
      remoteSessionModeOverrideDisabledSubtitle:
        "Esta máquina segue o seu modo global de sessão remota do Windows.",
      windowsTerminalUnavailableSuffix: "Windows Terminal não foi detectado nesta máquina.",
    },
  },

  message: {
    provenanceFrom: ({ source }: { source: string }) => `De ${source}`,
    provenanceSession: 'Sessão',
    sessionReferenceUnavailable: "Sessão indisponível",
    sessionReferenceOpen: ({ name }: { name: string }) => `Abrir a sessão ${name}`,
    switchedToMode: ({ mode }: { mode: string }) => `Mudou para o modo ${mode}`,
    discarded: "Descartado",
    readAloudA11y: "Ler em voz alta",
    stopReadAloudA11y: "Parar leitura em voz alta",
    readAloudFailed: "Não foi possível ler esta mensagem em voz alta. Verifique as configurações de voz.",
    recoveredHistory: "Histórico recuperado",
    unknownEvent: "Evento desconhecido",
    contextCompactionStarted: "Compactando contexto...",
    contextCompactionCompleted: "Contexto compactado",
    contextCompactionFailed: "Falha ao compactar contexto",
    contextCompactionCancelled: "Compactação de contexto cancelada",
    contextCompactionPaused: "Contexto compactado; envie uma mensagem para continuar",
    usageLimitUntil: ({ time }: { time: string }) =>
      `Limite de uso atingido até ${time}`,
    connectedServiceDirectAccountSwitch: ({ provider, from, to }: { provider: string; from: string; to: string }) =>
      `Conta de ${provider} trocada de ${from} para ${to}`,
    connectedServiceGroupAccountSwitch: ({ provider, group, from, to }: { provider: string; group: string; from: string; to: string }) =>
      `Grupo ${group} de ${provider} trocado de ${from} para ${to}`,
    providerQuotaWait: ({ time }: { time: string }) =>
      `Aguardando a quota do provedor redefinir às ${time}`,
    providerQuotaRecovered: "Quota do provedor recuperada",
    connectedServiceSwitchDeferred: "Troca de conta adiada até o limite do turno",
    connectedServiceSwitchDeferredIdle: "Troca de conta adiada até a sessão ficar inativa",
    connectedServiceSwitchDeferralCompleted: "Troca de conta pronta",
    connectedServiceSwitchDeferralCancelled: "Troca de conta cancelada",
    connectedServiceSwitchDeferralSuperseded: "Troca de conta substituída por uma mais recente",
    providerStateSharingDegraded: "Compartilhamento de estado do provedor aplicado parcialmente",
    connectedServiceRuntimeAuthRecoveryRecovered: "Autenticação do provedor recuperada",
    connectedServiceRuntimeAuthRecoveryCancelled: "Recuperação de autenticação do provedor cancelada",
        connectedServiceRuntimeAuthRecoveryStopped: "Recuperação do provedor interrompida; não haverá nova tentativa automática",
        eventActionOpenLink: "Abrir link",
        eventActionVerifyAccount: "Verificar conta",
        eventActionContinueWithHistory: "Continuar com o histórico",
    runtimeConfigOutcomeAppliesBeforeNextMessage: "Será aplicado antes da sua próxima mensagem",
    runtimeConfigOutcomeQueuedUntilReady: "Na fila até estar pronto",
    runtimeConfigOutcomeAlreadySet: "Já configurado",
    runtimeConfigOutcomeSessionMode: "Modo de sessão",
    runtimeConfigOutcomeKeyModel: "Modelo",
    runtimeConfigOutcomeKeyFallbackModel: "Modelo alternativo",
    runtimeConfigOutcomeKeyPermissionMode: "Modo de permissões",
    runtimeConfigOutcomeKeyReasoningEffort: "Esforço de raciocínio",
    runtimeConfigOutcomeKeyMaxThinkingTokens: "Orçamento de raciocínio",
    runtimeConfigOutcomeKeyLaunchOption: "Opção de inicialização",
    runtimeConfigOutcomeRequiresRestart: "Reinício necessário",
    runtimeConfigOutcomeRequiresInteractiveControl: "Requer interação no terminal",
    runtimeConfigOutcomeUnsupported: "Não suportado",
    runtimeConfigOutcomeFailed: "Não foi possível aplicar",
    unknownTime: "horário desconhecido",
  },

  chatFooter: {
    permissionsTerminalOnly:
      "As permissões são mostradas apenas no terminal. Redefina ou envie uma mensagem para controlar pelo app.",
    sessionRunningLocally:
      "Esta sessão está sendo executada localmente neste computador. Você pode alternar para remoto para controlar pelo app.",
    sessionRunningLocallyAndRemotely:
      "Esta sessão está conectada localmente e ainda pode ser controlada pelo app.",
    switchingToRemote: "Alternando para o modo remoto…",
    switchToRemote: "Alternar para remoto",
    detachLocalTerminal: "Desconectar terminal",
    directSessionTakeoverAvailable:
      "Esta sessão direta está disponível na sua máquina. Assuma o controle no Happier para controlá-la aqui.",
    directSessionMachineOffline:
      "Esta sessão direta está indisponível no momento porque a máquina está offline.",
    switchingToDirectTakeover: "Assumindo o controle desta sessão direta…",
    switchingToPersistedTakeover: "Assumindo o controle e importando esta sessão…",
    takeOverDirect: "Assumir controle",
    takeOverPersist: "Assumir controle + importar",
    directImportPreparing: "Preparando importação…",
    directImportReading: "Lendo histórico…",
    directImportImporting: "Importando histórico…",
    directImportStarting: "Iniciando sessão…",
    directImportConverting: "Concluindo tomada de controle…",
    directImportCancelling: "Parando importação…",
    directImportCancelled: "Importação interrompida. Seu histórico foi preservado; você pode tentar novamente.",
    directImportFailed: "Falha na importação. Seu histórico foi preservado; você pode tentar novamente.",
    directImportStatusUnavailable: "Progresso indisponível. Reconecte ou verifique novamente.",
    directImportRequiresDaemonUpgrade: "Atualize o Happier nesta máquina para importar sessões com progresso e opção de parar.",
    directImportStop: "Parar importação",
    directImportCount: ({ count }: { count: number }) => `${count} mensagens importadas`,
    directImportCountWithTotal: ({ count, total }: { count: number; total: number }) => `${count} de ${total} mensagens importadas`,
    directTakeoverDialogTitle: "Continuar esta sessão direta no Happier?",
    directTakeoverDialogBody: "Escolha como o Happier deve assumir o controle. Direto continua usando a transcrição do provedor. Importar leva a transcrição para o Happier.",
    directTakeoverDialogDirectTitle: "Assumir controle",
    directTakeoverDialogDirectBody: "Controle esta sessão no Happier sem importar a transcrição para o Happier.",
    directTakeoverDialogPersistTitle: "Assumir controle + importar",
    directTakeoverDialogPersistBody: "Importe a transcrição para o Happier e continue com todos os recursos de sessão Happier.",
    directTakeoverDialogForceStopTitle: "Tentar parar primeiro o processo local",
    directTakeoverDialogForceStopBody: "O Happier encontrou um processo local confiável para esta sessão. Ative isto se quiser que o Happier o pare antes de assumir o controle.",
    directTakeoverForceStopConfirmTitle: "Parar primeiro o processo local?",
    directTakeoverForceStopConfirmBody: "O Happier encontrou um processo local confiável para esta sessão direta. Pará-lo antes de assumir o controle aqui?",
    directTakeoverForceStopConfirmAction: "Parar e assumir o controle",
  },

    codex: {
      // Codex permission dialog buttons
      permissions: {
        yesAlwaysAllowCommand: "Sim, permitir globalmente",
        yesForSession: "Sim, e não perguntar para esta sessão",
        stop: "Parar",
        stopAndExplain: "Parar, e explicar o que fazer",
      },
    },

    claude: {
      // Claude permission dialog buttons
      permissions: {
        yesAllowAllEdits: "Sim, permitir todas as edições durante esta sessão",
        yesForTool: "Sim, não perguntar novamente para esta ferramenta",
        yesForCommandPrefix:
          "Sim, não perguntar novamente para este prefixo de comando",
        yesForSubcommand: "Sim, não perguntar novamente para este subcomando",
        yesForCommandName: "Sim, permitir qualquer comando correspondente nesta sessão",
        stop: "Parar",
        noTellClaude: "Não, fornecer feedback",
      },
    },

  textSelection: {
    // Text selection screen
    selectText: "Selecionar intervalo de texto",
    title: "Selecionar texto",
    noTextProvided: "Nenhum texto fornecido",
    textNotFound: "Texto não encontrado ou expirado",
    textCopied: "Texto copiado para a área de transferência",
    failedToCopy: "Falha ao copiar o texto para a área de transferência",
    noTextToCopy: "Nenhum texto disponível para copiar",
    failedToOpen: "Falha ao abrir a seleção de texto. Tente novamente.",
  },

    markdown: {
      // Markdown copy functionality
      codeCopied: "Código copiado",
      copyFailed: "Falha ao copiar",
      mermaidRenderFailed: "Falha ao renderizar diagrama mermaid",
      mermaidViewer: {
          title: "Diagrama Mermaid",
          open: "Expandir diagrama",
          fit: "Ajustar diagrama à tela",
          zoomIn: "Ampliar",
          zoomOut: "Reduzir",
      },
      table: {
          open: "Abrir tabela",
          copyCsv: "Copiar como CSV",
          copyMarkdown: "Copiar como Markdown",
          csvLabel: "CSV",
          viewerTitle: "Tabela",
      },
      diffLabel: "Diferenças",
      codeLabel: "Código",

      // Slash menu commands (Lane G)
      slash: {
          heading1: { label: 'Cabeçalho 1', description: 'Cabeçalho grande' },
          heading2: { label: 'Cabeçalho 2', description: 'Cabeçalho médio' },
          heading3: { label: 'Cabeçalho 3', description: 'Cabeçalho pequeno' },
          bulletList: { label: 'Lista com marcadores', description: 'Lista não ordenada' },
          orderedList: { label: 'Lista numerada', description: 'Lista ordenada' },
          taskList: { label: 'Lista de tarefas', description: 'Lista com caixas de seleção' },
          blockquote: { label: 'Citação', description: 'Bloco de citação' },
          codeBlock: { label: 'Bloco de código', description: 'Bloco de código delimitado' },
          horizontalRule: { label: 'Divisor', description: 'Linha horizontal' },
          groups: { headings: 'Cabeçalhos', lists: 'Listas', blocks: 'Blocos' },
      },

      // Link bubble (Lane H)
      linkBubble: {
          open: 'Abrir',
          edit: 'Editar',
          unlink: 'Desvincular',
          cancel: 'Cancelar',
          save: 'Salvar',
          inputPlaceholder: 'Colar ou digitar um link…',
      },
    },

    // Accessibility labels for the rich markdown editor formatting toolbar.
    markdownEditorToolbar: {
      bold: "Negrito",
      italic: "Italico",
      strikethrough: "Tachado",
      code: "Codigo em linha",
      heading1: "Titulo 1",
      heading2: "Titulo 2",
      heading3: "Titulo 3",
      bulletList: "Lista com marcadores",
      orderedList: "Lista numerada",
      taskList: "Lista de tarefas",
      blockquote: "Citacao",
      codeBlock: "Bloco de codigo",
      horizontalRule: "Separador",
      openLink: "Abrir link",
      unlink: "Remover link",
    },

    artifacts: {
    title: "Artefatos",
    countSingular: "1 artefato",
    countPlural: ({ count }: { count: number }) => `${count} artefatos`,
    empty: "Ainda não há artefatos",
    emptyDescription:
      "Crie seu primeiro artefato para salvar e organizar conteúdo",
    new: "Novo artefato",
    edit: "Editar artefato",
    delete: "Excluir",
    updateError: "Falha ao atualizar artefato. Por favor, tente novamente.",
    deleteError: "Falha ao excluir o artefato. Tente novamente.",
    notFound: "Artefato não encontrado",
    discardChanges: "Descartar alterações?",
    discardChangesDescription:
      "Você tem alterações não salvas. Tem certeza de que deseja descartá-las?",
    deleteConfirm: "Excluir artefato?",
    deleteConfirmDescription: "Este artefato será excluído permanentemente.",
    noContent: "Sem conteúdo",
    untitled: "Sem título",
    titlePlaceholder: "Título do artefato",
    bodyPlaceholder: "Digite o conteúdo aqui...",
    save: "Salvar",
    saving: "Salvando...",
    loading: "Carregando...",
    error: "Falha ao carregar artefatos",
    titleLabel: "TÍTULO",
    bodyLabel: "CONTEÚDO",
    emptyFieldsError: "Por favor, insira um título ou conteúdo",
    createError: "Falha ao criar artefato. Por favor, tente novamente.",
  },

  friends: {
    // Friends feature
    title: "Amigos",
    sharedSessions: "Sessões compartilhadas",
    noSharedSessions: "Ainda não há sessões compartilhadas",
    manageFriends: "Gerencie seus amigos e conexões",
    searchTitle: "Buscar amigos",
    pendingRequests: "Solicitações de amizade",
    myFriends: "Meus amigos",
    noFriendsYet: "Você ainda não tem amigos",
    findFriends: "Buscar amigos",
    remove: "Remover",
    pendingRequest: "Pendente",
    sentOn: ({ date }: { date: string }) => `Enviado em ${date}`,
    accept: "Aceitar",
    reject: "Rejeitar",
    addFriend: "Adicionar amigo",
    alreadyFriends: "Já são amigos",
    requestPending: "Solicitação pendente",
    searchInstructions: "Digite um nome de usuário para buscar amigos",
    searchPlaceholder: "Digite o nome de usuário...",
    searching: "Buscando...",
    userNotFound: "Usuário não encontrado",
    noUserFound: "Nenhum usuário encontrado com esse nome",
    checkUsername: "Por favor, verifique o nome de usuário e tente novamente",
    howToFind: "Como encontrar amigos",
    findInstructions:
      "Procure amigos pelo nome de usuário. Dependendo do seu servidor, talvez seja necessário conectar um provedor ou escolher um nome de usuário para usar Amigos.",
    emptyTitle: "Sem atividade de amigos",
    emptyDescription: "Adicione amigos para compartilhar sessões e ver atividade aqui.",
    activity: "Atividade",
    requestSent: "Solicitação de amizade enviada!",
    requestAccepted: "Solicitação de amizade aceita!",
    requestRejected: "Solicitação de amizade rejeitada",
    friendRemoved: "Amigo removido",
    confirmRemove: "Remover amigo",
    confirmRemoveMessage: "Tem certeza de que deseja remover este amigo?",
    cannotAddYourself:
      "Você não pode enviar uma solicitação de amizade para si mesmo",
    bothMustHaveGithub:
      "Ambos os usuários devem ter o provedor necessário conectado para serem amigos",
    status: {
      none: "Não conectado",
      requested: "Solicitação enviada",
      pending: "Solicitação pendente",
      friend: "Amigos",
      rejected: "Rejeitada",
    },
    acceptRequest: "Aceitar solicitação",
    removeFriend: "Remover dos amigos",
    removeFriendConfirm: ({ name }: { name: string }) =>
      `Tem certeza de que deseja remover ${name} dos seus amigos?`,
    requestSentDescription: ({ name }: { name: string }) =>
      `Sua solicitação de amizade foi enviada para ${name}`,
    requestFriendship: "Solicitar amizade",
    cancelRequest: "Cancelar solicitação de amizade",
    cancelRequestConfirm: ({ name }: { name: string }) =>
      `Cancelar sua solicitação de amizade para ${name}?`,
    denyRequest: "Recusar solicitação",
    nowFriendsWith: ({ name }: { name: string }) =>
      `Agora você é amigo de ${name}`,
    disabled: "O recurso Amigos está desativado neste servidor.",
    username: {
      required: "Escolha um nome de usuário para usar Amigos.",
      taken: "Esse nome de usuário já está em uso.",
      invalid: "Esse nome de usuário não é permitido.",
      disabled:
        "O recurso Amigos com nome de usuário não está habilitado neste servidor.",
      preferredNotAvailable:
        "Seu nome de usuário preferido não está disponível neste servidor. Escolha outro.",
      preferredNotAvailableWithLogin: ({ login }: { login: string }) =>
        `Seu nome de usuário preferido @${login} não está disponível neste servidor. Escolha outro.`,
    },
    githubGate: {
      title: "Conecte o GitHub para usar Amigos",
      body: "Amigos usa nomes de usuário do GitHub para descoberta e compartilhamento.",
      connect: "Conectar GitHub",
      notAvailable: "Não disponível?",
      notConfigured: "GitHub OAuth não está configurado neste servidor.",
    },
    providerGate: {
      title: ({ provider }: { provider: string }) =>
        `Conecte ${provider} para usar Amigos`,
      body: ({ provider }: { provider: string }) =>
        `Amigos usa nomes de usuário do ${provider} para descoberta e compartilhamento.`,
      connect: ({ provider }: { provider: string }) => `Conectar ${provider}`,
      notAvailable: "Não disponível?",
      notConfigured: ({ provider }: { provider: string }) =>
        `${provider} OAuth não está configurado neste servidor.`,
    },
  },

  usage: {
    // Usage panel strings
    today: "Hoje",
    last7Days: "Últimos 7 dias",
    last30Days: "Últimos 30 dias",
    totalTokens: "Tokens totais",
    totalCost: "Custo total",
    tokens: "Tokens (IA)",
    cost: "Custo",
    usageOverTime: "Uso ao longo do tempo",
    byModel: "Por modelo",
    noData: "Nenhum dado de uso disponível",
    errors: {
      notAuthenticated: "Inicie sessão para ver o uso.",
      failedToLoad: "Não foi possível carregar o uso.",
    },
  },

  profiles: {
    title: "Perfis",
    subtitle: "Gerencie seus perfis de configuração",
    sessionUses: ({ profile }: { profile: string }) =>
      `Esta sessão usa: ${profile}`,
    profilesFixedPerSession:
      "Os perfis são fixos por sessão. Para usar um perfil diferente, inicie uma nova sessão.",
    noProfile: "Nenhum perfil",
    noProfileDescription:
      "Crie um perfil para gerenciar sua configuração de ambiente",
    addProfile: "Adicionar perfil",
    addProfileTitle: "Título do perfil de adição",
    editProfile: "Editar perfil",
    profileName: "Nome do perfil",
    enterName: "Digite o nome do perfil",
    baseURL: "URL base",
    authToken: "Token de autenticação",
    enterToken: "Digite o token de autenticação",
    model: "Modelo",
    defaultModel: "Modelo padrão",
    tmuxSession: "Sessão tmux",
    enterTmuxSession: "Digite o nome da sessão tmux",
    tmuxTempDir: "Diretório temporário tmux",
    enterTmuxTempDir: "Digite o diretório temporário tmux",
    tmuxUpdateEnvironment: "Atualizar ambiente tmux",
    deleteConfirm: ({ name }: { name: string }) =>
      `Tem certeza de que deseja excluir o perfil "${name}"?`,
    nameRequired: "O nome do perfil é obrigatório",
    invalidProfile: 'Confira o nome do perfil, as variáveis de ambiente e os valores padrão antes de salvar.',
    builtIn: "Integrado",
    custom: "Personalizado",
    builtInSaveAsHint:
      "Salvar um perfil integrado cria um novo perfil personalizado.",
    builtInNames: {
      anthropic: "Anthropic (Padrão)",
      deepseek: "DeepSeek (Raciocínio)",
      zai: "Z.AI (GLM-4.6)",
      minimax: "MiniMax (M3.1 Flash)",
      minimaxCn: "MiniMax (M3.1 Flash, CN)",
      codex: "Codex (Padrão)",
      openai: "OpenAI (GPT-5)",
      azureOpenai: "Azure OpenAI",
      gemini: "Gemini (Padrão)",
      geminiApiKey: "Gemini (Chave de API)",
      geminiVertex: "Gemini (Vertex AI)",
    },
    groups: {
      favorites: "Favoritos",
      custom: "Seus perfis",
      builtIn: "Perfis integrados",
    },
    actions: {
      viewEnvironmentVariables: "Variáveis de ambiente",
      addToFavorites: "Adicionar aos favoritos",
      removeFromFavorites: "Remover dos favoritos",
      editProfile: "Editar perfil",
      duplicateProfile: "Duplicar perfil",
      deleteProfile: "Excluir perfil",
    },
    copySuffix: "(Cópia)",
    duplicateName: "Já existe um perfil com este nome",
    setupInstructions: {
      title: "Instruções de configuração",
      viewCloudGuide: "Ver guia oficial de configuração",
    },
    machineLogin: {
      title: "Login necessário na máquina",
      subtitle:
        "Este perfil depende do cache de login do CLI na máquina selecionada.",
      status: {
        loggedIn: "Logado",
        notLoggedIn: "Não logado",
      },
      claudeCode: {
        title: "Claude Code",
        instructions: "Execute `claude` e depois digite `/login` para entrar.",
        warning:
          "Obs.: definir `ANTHROPIC_AUTH_TOKEN` substitui o login do CLI.",
      },
      codex: {
        title: "Codex",
        instructions: "Execute `codex login` para entrar.",
      },
      geminiCli: {
        title: "Gemini CLI",
        instructions: "Execute `gemini auth` para entrar.",
      },
    },
    requirements: {
      secretRequired: "Segredo",
      configured: "Configurada na máquina",
      notConfigured: "Não configurada",
      checking: "Verificando…",
      missingConfigForProfile: ({ env }: { env: string }) =>
        `Este perfil requer que ${env} esteja configurado na máquina.`,
      modalTitle: "Segredo necessário",
      modalBody:
        "Este perfil requer um segredo.\n\nOpções disponíveis:\n• Usar ambiente da máquina (recomendado)\n• Usar um segredo salvo nas configurações do app\n• Inserir um segredo apenas para esta sessão",
      sectionTitle: "Requisitos",
      sectionSubtitle:
        "Estes campos são usados para checar a prontidão e evitar falhas inesperadas.",
      secretEnvVarPromptDescription:
        "Digite o nome da variável de ambiente secreta necessária (ex.: OPENAI_API_KEY).",
      modalHelpWithEnv: ({ env }: { env: string }) =>
        `Este perfil precisa de ${env}. Escolha uma opção abaixo.`,
      modalHelpGeneric:
        "Este perfil precisa de um segredo. Escolha uma opção abaixo.",
      chooseOptionTitle: "Escolha uma opção",
      machineEnvStatus: {
        theMachine: "a máquina",
        checkFor: ({ env }: { env: string }) => `Verificar ${env}`,
        checking: ({ env }: { env: string }) => `Verificando ${env}…`,
        found: ({ env, machine }: { env: string; machine: string }) =>
          `${env} encontrado em ${machine}`,
        notFound: ({ env, machine }: { env: string; machine: string }) =>
          `${env} não encontrado em ${machine}`,
      },
      machineEnvSubtitle: {
        checking: "Verificando ambiente do daemon…",
        found: "Encontrado no ambiente do daemon na máquina.",
        notFound:
          "Defina no ambiente do daemon na máquina e reinicie o daemon.",
      },
      options: {
        none: {
          title: "Nenhum",
          subtitle: "Não requer segredo nem login via CLI.",
        },
        machineLogin: {
          subtitle: "Requer estar logado via um CLI na máquina de destino.",
          longSubtitle:
            "Requer estar logado via o CLI do backend de IA escolhido na máquina de destino.",
        },
        useMachineEnvironment: {
          title: "Usar ambiente da máquina",
          subtitleWithEnv: ({ env }: { env: string }) =>
            `Usar ${env} do ambiente do daemon.`,
          subtitleGeneric: "Usar o segredo do ambiente do daemon.",
        },
        useSavedSecret: {
          title: "Usar um segredo salvo",
          subtitle: "Selecione (ou adicione) um segredo salvo no app.",
        },
        enterOnce: {
          title: "Inserir um segredo",
          subtitle: "Cole um segredo apenas para esta sessão (não será salvo).",
        },
      },
      secretEnvVar: {
        title: "Variável de ambiente do segredo",
        subtitle:
          "Digite o nome da variável de ambiente que este provedor espera para o segredo (ex.: OPENAI_API_KEY).",
        label: "Nome da variável de ambiente",
      },
      sections: {
        machineEnvironment: "Ambiente da máquina",
        useOnceTitle: "Usar uma vez",
        useOnceLabel: "Insira um segredo",
        useOnceFooter:
          "Cole um segredo apenas para esta sessão. Ele não será salvo.",
      },
      actions: {
        useMachineEnvironment: {
          subtitle: "Começar com a chave já presente na máquina.",
        },
        useOnceButton: "Usar uma vez (apenas sessão)",
      },
    },
    defaultPermissionMode: {
      title: "Modo de permissão padrão",
      descriptions: {
        default: "Solicitar permissões",
        acceptEdits: "Aprovar edições automaticamente",
        plan: "Planejar antes de executar",
        bypassPermissions: "Ignorar todas as permissões",
      },
    },
    defaultBackend: {
        title: 'Backend de IA padrão',
        footer: 'Inicia novas sessões neste backend quando o perfil está selecionado e nenhum outro backend é escolhido.',
        noneTitle: 'Sem padrão',
        noneSubtitle: 'O Happier escolhe o backend como de costume.',
        selectedSubtitle: 'Usado ao iniciar uma sessão com este perfil.',
    },
    defaultPermissions: {
      title: "Permissões padrão",
      footer:
        "Substitui as permissões padrão no nível da conta para novas sessões quando este perfil estiver selecionado.",
      accountDefaultSubtitle: ({ label }: { label: string }) =>
        `Padrão da conta: ${label}`,
      useAccountDefault: "Usar padrão da conta",
      currently: ({ label }: { label: string }) => `Atual: ${label}`,
    },
    defaultStorage: {
      title: 'Tipo de sessão padrão',
      footer: 'Substitui o tipo de sessão padrão Happier/direto no nível da conta para novas sessões quando este perfil estiver selecionado.',
      accountDefaultSubtitle: ({ label }: { label: string }) => `Padrão da conta: ${label}`,
      useAccountDefault: 'Usar padrão da conta',
      currently: ({ label }: { label: string }) => `Atual: ${label}`,
    },
    aiBackend: {
      title: "Backend de IA",
      selectAtLeastOneError: "Selecione pelo menos um backend de IA.",
      claudeSubtitle: "CLI do Claude",
      codexSubtitle: "CLI do Codex",
      opencodeSubtitle: "CLI do OpenCode",
      geminiSubtitleExperimental: "CLI do Gemini (experimental)",
      auggieSubtitle: "CLI do Auggie",
      qwenSubtitleExperimental: "CLI do Qwen Code (experimental)",
      kimiSubtitleExperimental: "CLI do Kimi Code (experimental)",
      kiloSubtitleExperimental: "CLI do Kilo (experimental)",
      kiroSubtitleExperimental: "CLI do Kiro (experimental)",
      devinSubtitleExperimental: "CLI do Devin (experimental)",
      agySubtitleExperimental: "CLI do Antigravity (experimental)",
      fxSubtitleExperimental: "CLI do FX (experimental)",
      droidSubtitleExperimental: "CLI do Factory Droid (experimental)",
      codebuddySubtitleExperimental: "CLI do CodeBuddy Code (experimental)",
      gooseSubtitleExperimental: "CLI do goose (experimental)",
      customAcpSubtitleExperimental: "CLI de ACP personalizada (experimental)",
      grokSubtitleExperimental: "CLI do Grok Build (experimental)",
      piSubtitleExperimental: "CLI do Pi (experimental)",
      copilotSubtitleExperimental: "GitHub Copilot CLI (em testes)",
      cursorSubtitleExperimental: "Cursor Agent CLI (em testes)",
    },
    tmux: {
      title: "Tmux",
      spawnSessionsTitle: "Iniciar sessões no Tmux",
      spawnSessionsEnabledSubtitle:
        "As sessões são iniciadas em novas janelas do tmux.",
      spawnSessionsDisabledSubtitle:
        "As sessões são iniciadas no shell comum (sem integração com tmux)",
      isolatedServerTitle: "Servidor tmux isolado",
      isolatedServerEnabledSubtitle:
        "Inicie sessões em um servidor tmux isolado (recomendado).",
      isolatedServerDisabledSubtitle:
        "Inicie sessões no seu servidor tmux padrão.",
      sessionNamePlaceholder: "Vazio = sessão atual/mais recente",
      tempDirPlaceholder: "Deixe em branco para gerar automaticamente",
    },
    previewMachine: {
      title: "Pré-visualizar máquina",
      itemTitle: "Máquina de pré-visualização para variáveis de ambiente",
      selectMachine: "Selecionar máquina",
      resolveSubtitle:
        "Usada apenas para pré-visualizar os valores resolvidos abaixo (não altera o que é salvo).",
      selectSubtitle:
        "Selecione uma máquina para pré-visualizar os valores resolvidos abaixo.",
    },
    environmentVariables: {
      title: "Variáveis de ambiente",
      addVariable: "Adicionar variável",
      namePlaceholder: "Nome da variável (e.g., MY_CUSTOM_VAR)",
      valuePlaceholder: "Valor (e.g., my-value ou ${MY_VAR})",
      validation: {
        nameRequired: "Digite um nome de variável.",
        invalidNameFormat:
          "Os nomes das variáveis devem conter letras maiúsculas, números e sublinhados, e não podem começar com um número.",
        duplicateName: "Essa variável já existe.",
      },
      card: {
        valueLabel: "Valor:",
        fallbackValueLabel: "Valor de fallback:",
        valueInputPlaceholder: "Valor",
        defaultValueInputPlaceholder: "Valor padrão",
        fallbackDisabledForVault:
          "Fallbacks ficam desativados ao usar o cofre de segredos.",
        secretNotRetrieved: "Valor secreto - não é recuperado por segurança",
        secretToggleLabel: "Ocultar valor na UI",
        secretToggleSubtitle:
          "Oculta o valor na interface e evita buscá-lo da máquina para pré-visualização.",
        secretToggleEnforcedByDaemon: "Imposto pelo daemon",
        secretToggleEnforcedByVault: "Imposto pelo cofre de segredos",
        secretToggleResetToAuto: "Redefinir para automático",
        requirementRequiredLabel: "Obrigatório",
        requirementRequiredSubtitle:
          "Bloqueia a criação da sessão quando a variável está ausente.",
        requirementUseVaultLabel: "Usar cofre de segredos",
        requirementUseVaultSubtitle:
          "Usar um segredo salvo (sem valores de fallback).",
        defaultSecretLabel: "Segredo padrão",
        overridingDefault: ({ expectedValue }: { expectedValue: string }) =>
          `Substituindo o valor padrão documentado: ${expectedValue}`,
        useMachineEnvToggle: "Usar valor do ambiente da máquina",
        resolvedOnSessionStart:
          "Resolvido quando a sessão começa na máquina selecionada.",
        sourceVariableLabel: "Variável de origem",
        sourceVariablePlaceholder:
          "Nome da variável de origem (e.g., Z_AI_MODEL)",
        checkingMachine: ({ machine }: { machine: string }) =>
          `Verificando ${machine}...`,
        emptyOnMachine: ({ machine }: { machine: string }) =>
          `Vazio em ${machine}`,
        emptyOnMachineUsingFallback: ({ machine }: { machine: string }) =>
          `Vazio em ${machine} (usando fallback)`,
        notFoundOnMachine: ({ machine }: { machine: string }) =>
          `Não encontrado em ${machine}`,
        notFoundOnMachineUsingFallback: ({ machine }: { machine: string }) =>
          `Não encontrado em ${machine} (usando fallback)`,
        valueFoundOnMachine: ({ machine }: { machine: string }) =>
          `Valor encontrado em ${machine}`,
        differsFromDocumented: ({ expectedValue }: { expectedValue: string }) =>
          `Diferente do valor documentado: ${expectedValue}`,
      },
      preview: {
        secretValueHidden: ({ value }: { value: string }) =>
          `${value} - oculto por segurança`,
        hiddenValue: "***oculto***",
        emptyValue: "(vazio)",
        sessionWillReceive: ({
          name,
          value,
        }: {
          name: string;
          value: string;
        }) => `A sessão receberá: ${name} = ${value}`,
      },
      previewModal: {
        titleWithProfile: ({ profileName }: { profileName: string }) =>
          `Vars de ambiente · ${profileName}`,
        descriptionPrefix:
          "Estas variáveis de ambiente são enviadas ao iniciar a sessão. Os valores são resolvidos usando o daemon em",
        descriptionFallbackMachine: "a máquina selecionada",
        descriptionSuffix: ".",
        emptyMessage:
          "Nenhuma variável de ambiente está definida para este perfil.",
        checkingSuffix: "(verificando…)",
        detail: {
          fixed: "Fixo",
          machine: "Máquina",
          checking: "Verificando",
          fallback: "Alternativa",
          missing: "Ausente",
        },
      },
    },
    delete: {
      title: "Excluir Perfil",
      message: ({ name }: { name: string }) =>
        `Tem certeza de que deseja excluir "${name}"? Esta ação não pode ser desfeita.`,
      confirm: "Excluir",
      cancel: "Cancelar",
    },
  },

  secrets: {
    addTitle: "Novo segredo",
    savedTitle: "Segredos salvos",
    badgeReady: "Segredo",
    badgeRequired: "Segredo necessário",
    missingForProfile: ({ env }: { env: string | null }) =>
      `Falta o segredo (${env ?? "segredo"}). Configure na máquina ou selecione/insira um segredo.`,
    defaultForProfileTitle: "Segredo padrão",
    defineDefaultForProfileTitle: "Definir segredo padrão para este perfil",
    addSubtitle: "Adicionar um segredo salvo",
    noneTitle: "Nenhuma",
    noneSubtitle:
      "Use o ambiente da máquina ou insira um segredo para esta sessão",
    emptyTitle: "Nenhum segredo salvo",
    emptySubtitle:
      "Adicione um para usar perfis com segredo sem configurar variáveis de ambiente na máquina.",
    savedHiddenSubtitle: "Salva (valor oculto)",
    defaultLabel: "Padrão",
    fields: {
      name: "Nome",
      value: "Valor",
    },
    placeholders: {
      nameExample: "ex.: Work OpenAI",
      valueExample: "sk-...",
    },
    validation: {
      nameRequired: "Nome é obrigatório.",
      valueRequired: "Valor é obrigatório.",
    },
    actions: {
      replace: "Substituir",
      replaceValue: "Substituir valor",
      setDefault: "Definir como padrão",
      unsetDefault: "Remover padrão",
    },
    prompts: {
      renameTitle: "Renomear segredo",
      renameDescription: "Atualize o nome amigável deste segredo.",
      replaceValueTitle: "Substituir valor do segredo",
      replaceValueDescription:
        "Cole o novo valor do segredo. Este valor não será mostrado novamente após salvar.",
      deleteTitle: "Excluir segredo",
      deleteConfirm: ({ name }: { name: string }) =>
        `Excluir “${name}”? Esta ação não pode ser desfeita.`,
    },
  },

  feed: {
    // Feed notifications for friend requests and acceptances
    friendRequestFrom: ({ name }: { name: string }) =>
      `${name} enviou-lhe um pedido de amizade`,
    friendRequestGeneric: "Novo pedido de amizade",
    friendAccepted: ({ name }: { name: string }) =>
      `Agora você é amigo de ${name}`,
    friendAcceptedGeneric: "Pedido de amizade aceito",
  },
} as const;

export type TranslationsPt = typeof pt;
