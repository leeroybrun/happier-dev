import type { TranslationStructure } from "../_types";

const mcpServersUxTranslationExtension = {
  mcpServersConfiguredEmptySubtitle: 'Utwórz serwer, zaimportuj JSON hosta albo zainstaluj zalecany preset.',
  mcpServersHeroSubtitle: ({ configuredCount }: { configuredCount: number }) => `${configuredCount} skonfigurowano w Happier`,
  mcpServersHeroSubtitleEmpty: 'Utwórz serwery raz, sprawdź, gdzie mają zastosowanie, i zaimportuj to, czego już używają inne narzędzia.',
  mcpServersSegmentConfigured: 'Skonfigurowane',
  mcpServersSegmentConfiguredSubtitle: 'Twój katalog Happier',
  mcpServersSegmentDetected: 'Wykryte',
  mcpServersSegmentDetectedSubtitle: 'Znalezione w plikach konfiguracyjnych dostawcy',
  mcpServersSegmentPreview: 'Podgląd',
  mcpServersSegmentPreviewSubtitle: 'To otrzyma ta sesja',
  mcpServersAdvancedTitle: 'Zaawansowane',
  mcpServersAdvancedSubtitle: 'Tryb ścisły i zachowanie walidacji',
  mcpServersDetectedDirectoryTitle: 'Katalog projektu',
  mcpServersDetectedDirectorySubtitle: 'Opcjonalna ścieżka workspace dla konfiguracji na poziomie projektu',
  mcpServersDetectedDirectoryPlaceholder: '/ścieżka/do/projektu',
  mcpServersPreviewAgentTitle: 'Zaplecze',
  mcpServersPreviewMachineTitle: 'Maszyna',
  mcpServersPreviewDeliveryTitle: 'Dostarczanie narzędzi',
  mcpServersPreviewDirectoryTitle: 'Katalog workspace',
  mcpServersPreviewDirectorySubtitle: 'Wybierz folder, w którym planujesz rozpocząć sesję',
  mcpServersPreviewDirectoryPlaceholder: '/ścieżka/do/workspace',
  mcpServersPreviewRefreshTitle: 'Odśwież podgląd',
  mcpServersPreviewRefreshSubtitle: 'Rozwiąż serwery MCP Happier i natywne serwery MCP dostawcy dla tego kontekstu',
  mcpServersPreviewEmptyTitle: 'Brak podglądu',
  mcpServersPreviewEmptySubtitle: 'Wybierz backend, maszynę i katalog, a potem odśwież, aby sprawdzić rzeczywisty zestaw MCP.',
  mcpServersPreviewDirectoryRequired: 'Wybierz katalog, aby wyświetlić podgląd tej sesji.',
  mcpServersBuiltInDescription: 'Zawsze dostępne w sesjach Happier.',
  mcpServersSourceHappier: 'Happier',
  mcpServersSourceBuiltIn: 'Wbudowane',
  mcpServersSourceDetected: 'Wykryte',
  mcpServersQuickInstallTitle: 'Szybka instalacja',
  mcpServersQuickInstallSubtitle: 'Zainstaluj popularne serwery MCP dla deweloperów jednym krokiem.',
  mcpServersQuickInstallAction: 'Zainstaluj',
  mcpServersQuickInstallEmptyTitle: 'Wybierz preset',
  mcpServersQuickInstallEmptySubtitle: 'Wybierz jeden z zalecanych serwerów MCP, aby kontynuować.',
  mcpServersEditAction: 'Edytuj',
  mcpServersDeleteAction: 'Usuń',
  mcpServersAddServerFlowSubtitle: 'Skonfiguruj serwer ręcznie, zaimportuj JSON hosta albo zacznij od wybranego presetu.',
  mcpServersAddFlowConfigureTitle: 'Konfiguruj',
  mcpServersAddFlowConfigureSubtitle: 'Ręczna konfiguracja',
  mcpServersAddFlowImportJsonTitle: 'Importuj JSON',
  mcpServersAddFlowImportJsonSubtitle: 'Wklej konfigurację hosta',
  mcpServersAddFlowQuickInstallTitle: 'Szybka instalacja',
  mcpServersAddFlowQuickInstallSubtitle: 'Wybrane presety',
  mcpServersFieldCommandLine: 'Wiersz polecenia',
  mcpServersFieldCommandLinePlaceholder: 'npx -y @modelcontextprotocol/server-playwright',
  mcpServersTransportLocalTitle: 'Polecenie lokalne',
  mcpServersTransportLocalSubtitle: 'Uruchamia się na wybranej maszynie',
  mcpServersTransportHttpTitle: 'Zdalny HTTP',
  mcpServersTransportHttpSubtitle: 'Most z punktu końcowego HTTP',
  mcpServersTransportSseTitle: 'Zdalny SSE',
  mcpServersTransportSseSubtitle: 'Most ze zdarzeń wysyłanych przez serwer',
  mcpServersAdvancedCommandEditorTitle: 'Zaawansowany edytor poleceń',
  mcpServersAdvancedCommandEditorSubtitle: 'Podziel polecenie i argumenty ręcznie',
  mcpServersCancelSubtitle: 'Wyjdź bez zapisywania tego szkicu',
  mcpServersImportJsonTitle: 'Wklej JSON hosta MCP',
  mcpServersImportJsonSubtitle: 'Obsługujemy popularne formaty używane w README i hostach desktopowych.',
  mcpServersImportJsonPlaceholder: '{"mcpServers":{"podglad":{"command":"npx","args":["-y","@playwright/mcp@latest"]}}}',
  mcpServersImportJsonErrorTitle: 'Błąd importu',
  mcpServersImportJsonWarningsTitle: 'Ostrzeżenia importu',
  mcpServersImportJsonEmptyTitle: 'Nie przeanalizowano jeszcze serwerów',
  mcpServersImportJsonEmptySubtitle: 'Wklej JSON MCP hosta, aby podejrzeć serwery przed importem.',
  mcpServersImportJsonAction: 'Importuj serwery',
  mcpServersImportMappingSavedSecret: 'Użyj zapisanego sekretu',
  mcpServersImportMappingMachineEnv: 'Użyj zmiennych środowiskowych maszyny',
  mcpServersImportSecretNamePlaceholder: 'Nazwa zapisanego sekretu',
  mcpServersImportSecretValuePlaceholder: 'Wartość zapisanego sekretu',
  mcpServersImportMachineEnvPlaceholder: 'ENV_VAR_NAME',
  mcpServersImportMappingMissingSecretName: ({ input }: { input: string }) => `Podaj nazwę zapisanego sekretu dla ${input}.`,
  mcpServersImportMappingMissingSecretValue: ({ input }: { input: string }) => `Podaj wartość zapisanego sekretu dla ${input} albo przełącz na zmienne środowiskowe maszyny.`,
  mcpServersImportMappingMissingMachineEnvName: ({ input }: { input: string }) => `Podaj nazwę zmiennej środowiskowej maszyny dla ${input}.`,
  mcpServersAuthSavedSecret: 'Zapisany sekret',
  mcpServersAuthMachineEnv: 'Zmienne środowiskowe maszyny',
  mcpServersAuthPlainText: 'Zwykły tekst',
  mcpServersAuthUnknown: 'Nieznane uwierzytelnianie',
  mcpServersAuthNone: 'Brak uwierzytelniania',
  mcpServersScopeAllMachines: 'Wszystkie maszyny',
  mcpServersScopeMachine: 'Maszyna',
  mcpServersScopeWorkspace: 'Przestrzeń robocza',
  mcpServersScopeProviderProject: 'Konfiguracja projektu dostawcy',
  mcpServersScopeProviderUser: 'Konfiguracja użytkownika dostawcy',
  mcpServersScopeBuiltIn: 'Wbudowane',
  mcpServersStatusActive: 'Aktywny',
  mcpServersStatusAvailable: 'Dostępny',
  mcpServersStatusUnavailable: 'Niedostępny',
  mcpServersStatusDetected: ({ provider }: { provider: string }) => `Włączone w ${provider}`,
  mcpServersStatusDisabledInProvider: ({ provider }: { provider: string }) => `Wyłączone w ${provider}`,
  mcpServersEditorAppliesTo: 'Dotyczy',
  mcpServersEditorAppliesToSubtitle: 'Wybierz, gdzie Happier ma domyślnie dodawać ten serwer.',
  mcpServersAddApplyRule: 'Dodaj regułę dotyczy',
  mcpServersAddApplyRuleSubtitle: 'Wybierz, gdzie ten serwer ma być domyślnie stosowany.',
  mcpServersAddApplyRuleHelp: 'Zapisz tę regułę dotyczy, aby stała się częścią tej konfiguracji serwera.',
  mcpServersAddApplyRuleSave: 'Zapisz regułę dotyczy',
  mcpServersDeliveryNativeTitle: 'Natywny MCP',
  mcpServersDeliveryNativeSubtitle: 'Ten backend otrzymuje narzędzia Happier jako natywne serwery MCP.',
  mcpServersDeliveryShellBridgeTitle: 'Most powłoki Happier',
  mcpServersDeliveryShellBridgeSubtitle: 'Ten backend wywołuje narzędzia Happier przez most `happier tools`.',
  mcpServersDeliveryUnsupportedTitle: 'Nieobsługiwane',
  mcpServersDeliveryUnsupportedSubtitle: 'Ten backend obecnie nie otrzymuje narzędzi Happier.',
} as const;

const newSessionMcpTranslationExtension = {
  mcpChipLabel: 'MCP',
  mcpChipLabelWithCount: ({ count }: { count: number }) => `MCP ${count}`,
  mcpModalTitle: 'Serwery MCP',
  mcpModalSubtitle: ({ machineName, directory }: { machineName: string; directory: string }) =>
    `Podgląd serwerów MCP dostępnych na ${machineName} dla ${directory}.`,
  mcpManagedToggleTitle: 'Zarządzane serwery MCP',
  mcpManagedToggleSubtitle: 'Uwzględnij zarządzane serwery MCP, gdy są dostępne dla tej sesji.',
  mcpOpenSettingsTitle: 'Otwórz ustawienia MCP',
  mcpOpenSettingsSubtitle: 'Zarządzaj skonfigurowanymi serwerami, powiązaniami i opcjami importu.',
  mcpUnavailableNoContextTitle: 'Najpierw wybierz maszynę i katalog',
  mcpUnavailableNoContextSubtitle: 'Podgląd MCP wymaga zarówno maszyny docelowej, jak i katalogu roboczego.',
  mcpSelectedSectionTitle: 'Wybrane',
  mcpAvailableSectionTitle: 'Dostępne',
  mcpUnavailableSectionTitle: 'Niedostępne',
  mcpDetectedSectionTitle: 'Wykryte w konfiguracjach dostawców',
  mcpDetectedSectionTitleForAgent: ({ agentName }: { agentName: string }) => `Wykryte w konfiguracji ${agentName}`,
  mcpDetectedEmptyTitle: 'Brak wykrytych serwerów MCP',
  mcpDetectedEmptySubtitle: 'Odśwież, aby przeskanować pliki konfiguracyjne dostawcy na tej maszynie.',
  mcpDetectedUnsupportedTitle: 'Wykryte serwery MCP są niedostępne',
  mcpDetectedUnsupportedSubtitle: 'Zaktualizuj Happier na tej maszynie, aby włączyć skanowanie konfiguracji dostawcy.',
  mcpHappierSectionTitle: 'Serwery MCP Happier',
  mcpHappierEmptyTitle: 'Brak serwerów MCP zdefiniowanych w Happier',
  mcpHappierEmptySubtitle: 'Zdefiniuj serwery MCP w ustawieniach, aby używać ich w sesjach.',
  mcpReasonActiveByDefault: 'Dołączone domyślnie',
  mcpReasonForcedIncluded: 'Wymagane przez konfigurację',
  mcpReasonForcedExcluded: 'Wykluczone przez konfigurację',
  mcpReasonManagedDisabled: 'Zarządzane serwery MCP są wyłączone',
  mcpReasonBindingDisabled: 'Wyłączone przez powiązanie serwera',
  mcpReasonAvailablePortable: 'Zgodne z tą sesją',
  mcpReasonNotPortable: 'Niezgodne z tą sesją',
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
    title: 'Gęstość listy sesji',
    subtitle: 'Wybierz, jak sesje są wyświetlane na pasku bocznym',
    detailed: 'Szczegółowa',
    detailedDescription: 'Pełnowymiarowe wiersze z awatarami i statusem',
    cozy: 'Pośrednia',
    cozyDescription: 'Mniejsze wiersze z awatarami',
    narrow: 'Wąska',
    narrowDescription: 'Wąskie wiersze z mikroawatarami',
  },
} as const;

const plAcpCatalogSettingsExtension = {
    acpCatalog: 'Backendy ACP',
    acpCatalogSubtitle: 'Zarządzaj wbudowanymi i własnymi backendami ACP',
    acpCatalogBuiltIn: 'Wbudowany ACP',
    acpCatalogBuiltInFooter:
        'Wbudowane ogólne agenty ACP są zdefiniowane we wspólnym katalogu i uruchamiane przez wspólne środowisko uruchomieniowe ACP.',
    acpCatalogBackends: 'Własne backendy',
    acpCatalogBackendsFooter:
        'Każdy własny backend to wybieralna definicja CLI zgodna z ACP, z własnym uruchamianiem, ustawieniami domyślnymi i konfiguracją uwierzytelniania.',
    acpCatalogBackendsEmptyTitle: 'Brak własnych backendów ACP',
    acpCatalogBackendsEmptySubtitle: 'Dodaj backend, aby utworzyć wybieralny własny backend ACP.',
    acpCatalogAddBackend: 'Dodaj backend ACP',
    acpCatalogAddBackendSubtitle: 'Utwórz własny backend ACP',
    acpCatalogBackendEditorTitle: 'Backend ACP',
    acpCatalogBasics: 'Podstawy',
    acpCatalogLauncher: 'Uruchamianie',
    acpCatalogEnv: 'Środowisko',
    acpCatalogAddEnv: 'Dodaj zmienną środowiskową',
    acpCatalogAddEnvSubtitle: 'Zapisuj wartości dosłowne lub podpinaj Zapisane Sekrety',
    acpCatalogEnvEmptyTitle: 'Brak zmiennych środowiskowych',
    acpCatalogEnvEmptySubtitle: 'Dodaj zmienne uruchomieniowe dla tego backendu.',
    acpCatalogAuth: 'Uwierzytelnianie',
    acpCatalogAuthSupport: 'Obsługa uwierzytelniania',
    acpCatalogAuthParser: 'Parser statusu',
    acpCatalogCapabilities: 'Możliwości',
    acpCatalogTransportProfile: 'Profil transportu',
    acpCatalogSupportsLoadSession: 'Obsługuje wznawianie sesji',
    acpCatalogSupportsInFlightSteer: 'Obsługuje wiadomości w trakcie tury',
    acpCatalogSupportsModes: 'Obsługuje tryby',
    acpCatalogSupportsModels: 'Obsługuje modele',
    acpCatalogSupportsConfigOptions: 'Obsługuje opcje konfiguracji',
    acpCatalogPromptImageSupport: 'Obsługa obrazów w promptach',
    acpCatalogFieldId: 'ID',
    acpCatalogFieldName: 'Nazwa',
    acpCatalogFieldTitle: 'Tytuł',
    acpCatalogFieldDescription: 'Opis',
    acpCatalogFieldCommand: 'Polecenie',
    acpCatalogFieldArgs: 'Argumenty (po jednym w wierszu)',
    acpCatalogMachineLoginKey: 'Klucz logowania maszyny',
    acpCatalogDocsUrl: 'Adres URL dokumentacji',
    acpCatalogLoginCommand: 'Polecenie logowania',
    acpCatalogLoginArgs: 'Argumenty logowania (po jednym w wierszu)',
    acpCatalogStatusCommand: 'Tokeny polecenia statusu (po jednym w wierszu)',
    acpCatalogDefaultMode: 'Tryb domyślny',
    acpCatalogDefaultModel: 'Model domyślny',
    acpCatalogDeleteBackendTitle: 'Usunąć backend ACP?',
    acpCatalogDeleteBackendConfirm: ({ name }: { name: string }) => `Usunąć "${name}"?`,
    acpCatalogValidationFailed: 'Ustawienia katalogu ACP są nieprawidłowe.',
} as const;

const acpCatalogTranslationExtension = {
  settings: plAcpCatalogSettingsExtension,
  newSession: {},
} as const;

const memoryEmbeddingsTranslationExtension = {
  status: {
    embeddingsTitle: 'Środowisko osadzeń',
    embeddingsProviderTitle: 'Dostawca osadzeń',
    embeddingsModelTitle: 'Model osadzeń',
    embeddingsDisabled: 'Osadzenia są wyłączone',
    embeddingsReady: 'Osadzenia są gotowe',
    embeddingsDownloading: 'Model osadzeń jest pobierany',
    embeddingsFallback: 'Osadzenia niedostępne, używany jest tryb tylko tekstowy',
    embeddingsUnavailable: 'Osadzenia niedostępne',
    embeddingsError: 'Nie udało się zainicjować osadzeń',
    embeddingsProviderLocal: 'Model lokalny',
    embeddingsProviderOpenAiCompatible: 'Punkt końcowy zgodny z OpenAI',
  },
  embeddings: {
    groupTitle: 'Osadzenia',
    groupFooter:
      'Opcjonalnie: popraw ranking głębokiego wyszukiwania za pomocą lokalnego modelu lub własnego punktu końcowego zgodnego z OpenAI.',
    mode: {
      title: 'Tryb osadzeń',
      options: {
        disabledTitle: 'Wyłączone',
        disabledSubtitle: 'Używaj tylko tekstowego rankingu dla głębokiego wyszukiwania',
        balancedTitle: 'Zrównoważony',
        balancedSubtitle: 'Szybki sprawdzony lokalny preset',
        longContextTitle: 'Długi kontekst',
        longContextSubtitle: 'Lepszy dla większych fragmentów rozmów',
        qualityTitle: 'Jakość',
        qualitySubtitle: 'Droższy lokalny preset do oceny',
        customTitle: 'Niestandardowy',
        customSubtitle: 'Wybierz własnego dostawcę i model',
      },
    },
    provider: {
      title: 'Dostawca',
      options: {
        localTitle: 'Model lokalny',
        localSubtitle: 'Zarządzany przez Happier i pobierany przy pierwszym użyciu',
        openAiCompatibleTitle: 'Punkt końcowy zgodny z OpenAI',
        openAiCompatibleSubtitle: 'Użyj własnego serwera osadzeń i klucza API',
      },
    },
    notSet: 'Nie ustawiono',
    secretSet: 'Ustawiono',
    secretNotSet: 'Nie ustawiono',
    queryPrefixTitle: 'Prefiks zapytania',
    queryPrefixPromptBody: 'Opcjonalny prefiks dodawany do zapytań użytkownika przed osadzeniem.',
    documentPrefixTitle: 'Prefiks dokumentu',
    documentPrefixPromptBody: 'Opcjonalny prefiks dodawany do indeksowanych fragmentów pamięci przed osadzeniem.',
    openAi: {
      baseUrlTitle: 'Bazowy URL',
      baseUrlPromptBody: 'Wprowadź bazowy URL dla zgodnego z OpenAI endpoint osadzeń.',
      modelTitle: 'Model zdalny',
      modelPromptBody: 'Wprowadź identyfikator modelu osadzeń, który ma zostać wysłany do zdalnego endpointu.',
      apiKeyTitle: 'Klucz API',
      apiKeyPromptBody: 'Wprowadź klucz API używany przez zdalny endpoint osadzeń.',
      dimensionsTitle: 'Wymiary',
      dimensionsPromptBody: 'Opcjonalne nadpisanie wymiaru wyjściowego dla wspieranych endpointów.',
    },
    advanced: {
      ftsWeightTitle: 'Waga rankingu tekstowego',
      ftsWeightPromptBody: 'Względna waga rankingu pełnotekstowego SQLite przy łączeniu wyników.',
      embeddingWeightTitle: 'Waga rankingu osadzeń',
      embeddingWeightPromptBody: 'Względna waga podobieństwa osadzeń przy łączeniu wyników.',
    },
  },
} as const;

const promptLibraryUxRefinementTranslationExtension = {
  pl: {
    promptsSubtitle: 'Wielokrotnego użytku dokumenty promptów',
    skillsSubtitle: 'Wielokrotnego użytku pakiety umiejętności',
    addPrompt: 'Dodaj nowy prompt',
    addPromptSubtitle: 'Utwórz nowy dokument promptu',
    addSkill: 'Dodaj nową umiejętność',
    addSkillSubtitle: 'Utwórz nowy pakiet umiejętności',
    newTemplateSubtitle: 'Utwórz wielokrotnego użytku szablon slash',
    noPrompts: 'Brak promptów',
    noPromptsSubtitle: 'Utwórz prompt, aby zacząć budować szablony i dodatki do promptu systemowego.',
    noSkills: 'Brak umiejętności',
    noSkillsSubtitle: 'Utwórz pakiet umiejętności, aby ponownie używać instrukcji SKILL.md.',
    imported: 'Zaimportowane',
    builtIn: 'Wbudowane',
    general: 'Ogólne',
    promptNameLabel: 'Nazwa promptu',
    promptContent: 'Treść promptu',
    skillNameLabel: 'Nazwa umiejętności',
    skillContent: 'Treść SKILL.md',
    supportingFiles: 'Pliki pomocnicze',
    supportingFilesEmptyTitle: 'Brak plików pomocniczych',
    supportingFilesEmptySubtitle: 'Dodaj pliki wielokrotnego użytku, aby eksportować je razem z tą umiejętnością.',
    supportingFilesSaveFirstTitle: 'Najpierw zapisz tę umiejętność',
    supportingFilesSaveFirstSubtitle: 'Utwórz umiejętność, zanim dodasz pliki pomocnicze.',
    addSupportingFile: 'Dodaj plik pomocniczy',
    addSupportingFileSubtitle: 'Utwórz kolejny plik w tym pakiecie umiejętności',
    editSupportingFile: 'Edytuj plik pomocniczy',
    newSupportingFile: 'Nowy plik pomocniczy',
    supportingFilePathLabel: 'Ścieżka pliku',
    supportingFilePathPlaceholder: 'templates/review.md',
    supportingFileContent: 'Zawartość pliku',
    supportingFileTextSubtitle: 'Plik tekstowy',
    supportingFileBinarySubtitle: 'Plik binarny · tylko eksport',
    deleteSupportingFileTitle: 'Usunąć plik pomocniczy?',
    deleteSupportingFileConfirm: 'To usunie plik z pakietu umiejętności.',
    linkedAssetsCount: ({ count }: { count: number }) => `${count} eksport${count === 1 ? '' : 'y'}`,
    manageExternalAssets: 'Zarządzaj zasobami zewnętrznymi',
    deleteLibraryItemTitle: 'Usunąć element biblioteki?',
    deleteLibraryItemBody: 'To usunie element z biblioteki i odłączy szablony lub dodatki do promptu systemowego, które go używają.',
    folders: 'Foldery',
    foldersSubtitle: 'Porządkuj prompty i umiejętności w nazwanych folderach',
    addFolder: 'Dodaj folder',
    addFolderSubtitle: 'Utwórz folder wielokrotnego użytku dla elementów biblioteki',
    foldersEmptyTitle: 'Brak folderów',
    foldersEmptySubtitle: 'Utwórz folder, aby porządkować prompty i umiejętności.',
    renameFolder: 'Zmień nazwę folderu',
    deleteFolderTitle: 'Usunąć folder?',
    deleteFolderBody: 'To usunie przypisanie folderu z promptów i umiejętności, które go używają.',
    folderUsageCount: ({ count }: { count: number }) => `${count} element${count === 1 ? '' : 'ów'}`,
    folderLabel: 'Folder biblioteki',
    folderPlaceholder: 'Nazwa folderu',
    tagsLabel: 'Tagi',
    tagsPlaceholder: 'tag-jeden, tag-dwa',
    addToStackSubtitle: 'Wybierz prompt lub umiejętność do dodania tutaj',
    externalAssetsImportAction: 'Importuj',
    externalAssetsLinkedTo: ({ title }: { title: string }) => `Połączono z ${title}`,
    externalAssetsExportTarget: 'Cel',
    externalAssetsInstallMethod: 'Sposób instalacji',
    externalAssetsInstallMethodCopy: 'Kopiuj pliki',
    externalAssetsInstallMethodCopySubtitle: 'Zapisuje samodzielną kopię w wybranym miejscu docelowym',
    externalAssetsInstallMethodSymlink: 'Dowiązanie symboliczne (zalecane)',
    externalAssetsInstallMethodSymlinkSubtitle: 'Łączy miejsce docelowe z kopią zarządzaną przez Happier, aby łatwiej aktualizować',
    registriesAddGitSourceSubtitle: 'Dodaj repozytorium Git lub lokalny checkout jako źródło rejestru',
    registriesSourceTitleLabel: 'Tytuł źródła',
    registriesSourceUrlLabel: 'URL repozytorium lub ścieżka lokalna',
    registriesSearchLabel: 'Szukaj w rejestrze',
    registriesSearchPlaceholder: 'Szukaj umiejętności (np. design)',
    registriesItemSource: 'Repozytorium źródłowe',
    registriesItemPath: 'Ścieżka rejestru',
    registriesItemFiles: 'Pliki pomocnicze',
    registriesItemPreview: 'Podgląd SKILL.md',
    registriesItemPreviewUnavailable: 'Brak podglądu SKILL.md dla tego elementu rejestru.',
    registriesItemImportSubtitle: 'Importuj ten pakiet umiejętności do biblioteki Happier',
    registriesItemInstallAction: 'Zainstaluj na maszynie',
    registriesItemInstallConfirmTitle: 'Zainstalować element rejestru?',
    registriesItemInstallConfirmBody: 'To importuje umiejętność do biblioteki i instaluje ją w wybranym miejscu na maszynie.',
    templateTargetPromptLabel: 'Prompt docelowy',
    templateTargetPromptPlaceholder: 'Wybierz prompt',
    editSelectedPrompt: 'Edytuj wybrany prompt',
    editSelectedPromptDisabled: 'Najpierw wybierz prompt',
    templateNameLabel: 'Nazwa szablonu',
    templateTokenLabel: 'Komenda slash',
    templatesEmptyTitle: 'Brak szablonów',
    templatesEmptySubtitle: 'Utwórz szablon slash, aby szybko wstawiać prompty.',
    librarySearchPlaceholder: 'Przeszukaj bibliotekę',
  },
} as const;

const sessionHandoffTranslationExtensions = {
  pl: {
    transferSessionData: {
      title: "Przenieś dane sesji",
      subtitle: "Kopiuje historię rozmowy tej sesji na drugi komputer. Wyłącz, jeśli już tam jest.",
      checking: "Sprawdzanie obsługi na obu komputerach…",
      agentRequiresTransfer: "Ten Agent wymaga przeniesienia danych sesji między komputerami.",
      updateRequired: "Zaktualizuj Happier na obu komputerach, aby wyłączyć tę opcję.",
      sessionMissing: "Na komputerze docelowym nie ma historii tej sesji. Włącz „Przenieś dane sesji” i spróbuj ponownie.",
      workspaceRequiresTransfer: "Włącz „Przenieś dane sesji”, aby kopiować lub synchronizować pliki obszaru roboczego.",
    },
    activeWarning: {
      title: 'Ta sesja nadal działa na tym urządzeniu',
      message: 'Przekazanie zatrzyma tę sesję na tym urządzeniu przed przeniesieniem jej na wybrane urządzenie.',
      confirm: 'Przekaż i zatrzymaj tutaj',
    },
    progress: {
      title: 'Przekazywanie sesji',
      message: 'Przygotowujemy maszynę docelową i przenosimy stan sesji.',
      planned: 'Zaplanowane',
      transferred: 'Przesłane',
      remaining: 'Pozostało',
      timeline: {
        scanSource: 'Skanowanie źródła',
        plan: 'Planowanie zmian',
        transferBlobs: 'Przesyłanie plików',
        stageTarget: 'Przygotowywanie celu',
        apply: 'Zastosowanie zmian',
        importSession: 'Importowanie sesji',
        finalize: 'Finalizowanie',
      },
    },
    failure: {
      title: 'Przekazanie sesji nie powiodło się',
      message: 'Nie udało się ukończyć przekazania. Możesz spróbować ponownie.',
    },
    recovery: {
      title: 'Sesja została zatrzymana tutaj przed ukończeniem przekazania',
      messageAfterSourceStop:
        'Happier już zatrzymał tę sesję na tym urządzeniu, ale nie mógł dokończyć jej uruchamiania na urządzeniu docelowym. Uruchom ją ponownie tutaj albo pozostaw zatrzymaną, dopóki nie przywrócisz urządzenia docelowego.',
      restartOnSource: 'Uruchom ponownie na źródle',
      keepStopped: 'Pozostaw zatrzymaną',
    },
  },
} as const;

const settingsSessionHandoffTranslationExtensions = {
  pl: {
    title: 'Przekazanie sesji',
    groupTitle: 'Przekazanie sesji',
    groupFooter: 'Wybierz domyslne opcje przenoszenia sesji miedzy maszynami.',
    entrySubtitle: 'Otworz ustawienia przekazania',
    workspaceTransfer: {
      groupTitle: 'Przenoszenie obszaru roboczego',
      groupFooter: 'Zdecyduj, czy przekazanie ma kopiowac obszar roboczy i jak domyslnie obslugiwac konflikty.',
      title: 'Przenos obszar roboczy',
      enabledSubtitle: 'Domyslnie kopiuj obszar roboczy na maszyne docelowa.',
      disabledSubtitle: 'Domyslnie pozostaw obszar roboczy na maszynie docelowej bez zmian.',
      strategy: {
        title: 'Strategia przenoszenia obszaru roboczego',
        subtitle: 'Wybierz pelny zrzut obszaru roboczego albo synchronizacje tylko zmian.',
        transferSnapshotTitle: 'Przenies zrzut',
        transferSnapshotSubtitle: 'Wyeksportuj i przenies pelny zrzut obszaru roboczego.',
        syncChangesTitle: 'Synchronizuj zmiany',
        syncChangesSubtitle: 'Porownaj zrodlo z celem i zastosuj tylko potrzebne jednostronne zmiany.',
      },
    },
    conflictPolicy: {
      title: 'Polityka konfliktow obszaru roboczego',
      subtitle: 'Wybierz, co ma sie stac, gdy sciezka docelowa juz istnieje.',
      createSiblingCopyTitle: 'Utworz kopie obok',
      createSiblingCopySubtitle: 'Zachowaj istniejaca sciezke docelowa i utworz kopie obok na potrzeby przekazania.',
      replaceExistingTitle: 'Zastap istniejaca sciezke',
      replaceExistingSubtitle: 'Zastap istniejaca sciezke docelowa po potwierdzeniu.',
    },
    includeIgnoredMode: {
      title: 'Ignorowane pliki',
      subtitle: 'Wybierz, jak traktowac pliki ignorowane przez gita podczas przenoszenia obszaru roboczego.',
      excludeTitle: 'Pomin ignorowane pliki',
      excludeSubtitle: 'Domyslnie pomijaj ignorowane pliki.',
      includeSelectedTitle: 'Dolacz wybrane ignorowane pliki',
      includeSelectedSubtitle: 'Kopiuj tylko ignorowane sciezki pasujace do skonfigurowanych globow.',
      globsTitle: 'Globy dolaczania ignorowanych plikow',
      globsPlaceholder: 'dist/**, .env.local',
    },
    directTargetMode: {
      title: 'Tryb celu dla sesji direct',
      subtitle: 'Wybierz, co ma sie stac podczas przekazywania sesji direct.',
      groupTitle: 'Przekazanie sesji direct',
      groupFooter: 'Dotyczy tylko sytuacji, gdy sesja zrodlowa jest obecnie direct.',
      keepDirectTitle: 'Pozostaw direct',
      keepDirectSubtitle: 'Wznow sesje docelowa jako direct, jesli dostawca to obsluguje.',
      convertToPersistedTitle: 'Przekształć w Happier',
      convertToPersistedSubtitle: 'Zaimportuj transkrypt i kontynuuj jako sesję Happier.',
    },
  },
} as const;

/**
 * Polish plural helper function
 * Polish has 3 plural forms: one, few, many
 * @param options - Object containing count and the three plural forms
 * @returns The appropriate form based on Polish plural rules
 */
function plural({
  count,
  one,
  few,
  many,
}: {
  count: number;
  one: string;
  few: string;
  many: string;
}): string {
  const n = Math.abs(count);
  const n10 = n % 10;
  const n100 = n % 100;

  // Rule: 1 (but not 11)
  if (n === 1) return one;

  // Rule: 2-4 but not 12-14
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;

  // Rule: everything else (0, 5-19, 11, 12-14, etc.)
  return many;
}

/**
 * Polish translations for the Happier app
 * Must match the exact structure of the English translations
 */
export const pl: TranslationStructure = {
    keepOrLetGo: {
        cardLeaves: ({ date, tab }: { date: string; tab: string }) => `Opuści Happier Cloud ${date} i zostanie na Twojej liście w karcie „${tab}”.`,
        localLeaving: ({ count }: { count: number }) => `Zbliża się termin usunięcia zachowanych sesji (${count})`,
        localKeepFor: ({ days }: { days: number }) => `Zachowaj na kolejne ${days} dni`,
        localLetGoHint: 'Agent może usunąć ten zapis w wyznaczonym dniu.',
        localDecisionsSaved: 'Zapisano Twoje decyzje.',
        localSessionLabel: ({ id }: { id: string }) => `Sesja ${id}`,
        localKeepSession: 'Zachowaj tę sesję lokalną',
        footLeavingTitle: ({ count }: { count: number }) => `${count} ${plural({ count, one: 'sesja opuszcza', few: 'sesje opuszczają', many: 'sesji opuszcza' })}`,
        footLeavingDetail: ({ date }: { date: string }) => `chmurę od ${date}`,
        review: 'Przejrzyj',
        dismiss: 'Ukryj',
        learnMore: 'Dowiedz się więcej',
        policyFoot: ({ date, days, serverName }: { date: string; days: number; serverName: string }) => `Od ${date} ${serverName} przechowuje sesje przez ${days} ${plural({ count: days, one: 'dzień', few: 'dni', many: 'dni' })} od ostatniej aktywności. Starsze opuszczają chmurę i zostają na Twojej liście.`,
        rowLeaves: ({ date }: { date: string }) => `Opuszcza ${date}`,
        open: 'Otwórz',
        openA11y: ({ title }: { title: string }) => `Otwórz ${title}`,
        openPreviewNote: 'Otwiera prawdziwą sesję',
        viewCards: 'Karty',
        viewList: 'Lista',
        kept: 'Zachowana',
        letRestGo: ({ count }: { count: number }) => `Odpuść pozostałe (${count})`,
        rowLeavingNow: 'Opuszcza teraz',
        sheetTitle: "Przenosiny z Happier Cloud",
        sheetSubtitle: "Te sesje wkrótce opuszczą Happier Cloud. Twoje lokalne kopie zostają na Twoim komputerze — przypnij te, które chcesz synchronizować między urządzeniami.",
        leavesStaysOnMachine: ({ date, machine }: { date: string; machine: string }) => `Opuszcza chmurę ${date} · zostaje na ${machine}`,
        leavesStaysOnYourMachine: ({ date }: { date: string }) => `Opuszcza chmurę ${date} · zostaje na Twoim komputerze`,
        leavesNoLocalCopy: ({ date }: { date: string }) => `Opuszcza chmurę ${date} · brak kopii lokalnej — przypnij, aby zachować`,
        leavesStaysInList: ({ date }: { date: string }) => `Opuszcza chmurę ${date} · zostaje na Twojej liście`,
        cardLastActive: ({ date }: { date: string }) => `ostatnia aktywność ${date}`,
        keep: 'Zachowaj',
        letGo: 'Odpuść',
        keepInCloud: "Zachowaj w chmurze",
        keptInCloud: "W chmurze",
        localOnly: "Tylko lokalnie",
        restLocalOnly: ({ count }: { count: number }) => `Pozostałe (${count}) tylko lokalnie`,
        keepHint: 'Przypina tę sesję, żeby została w Happier Cloud.',
        letGoHint: "Teraz nic się nie zmienia. W swoim terminie opuści Happier Cloud i zostanie na Twojej liście.",
        swipeHint: 'Przesuń w prawo, aby zachować, w lewo, aby odpuścić.',
        getPlus: 'Przejdź na Plus',
        loadFailed: 'Nie udało się wczytać sesji, które opuszczają chmurę.',
        allSetTitle: 'Gotowe.',
        allSetSummary: ({ kept, letGo, date, sameDay }: { kept: number; letGo: number; date: string; sameDay: boolean }) => {
            const keptPart = `W chmurze: ${kept}`;
            if (letGo === 0) return keptPart;
            const letGoPart = `Tylko lokalnie: ${letGo}, ${plural({ count: letGo, one: 'opuści', few: 'opuszczą', many: 'opuści' })} Happier Cloud ${sameDay ? date : `do ${date}`}.`;
            return kept === 0 ? letGoPart : `${keptPart} · ${letGoPart}`;
        },
    },
    supporterAsk: {
        notNow: "Nie teraz",
        starTitle: "Podoba Ci się Happier?",
        starBody: "Gwiazdka na GitHubie pomaga innym programistom znaleźć Happier.",
        supportTitle: "Wesprzyj rozwój Happier",
        supportBody: "Happier ma otwarty kod źródłowy i jest rozwijany niezależnie. Jeśli Ci się przydaje, możesz wesprzeć jego dalszy rozwój.",
        supportAction: "Wesprzyj Happier",
        star: "Dodaj gwiazdkę",
        starring: "Dodawanie gwiazdki…",
        thankYou: "Dziękujemy",
        openGithub: "Otwórz GitHub",
        starringAs: ({ login }: { login: string }) => `jako @${login} · GitHub CLI`,
        starWithCount: ({ count }: { count: string }) => `Dodaj gwiazdkę · ${count}`,
    },
    planSurface: {
        claimGitHubSponsor: "Sponsorujesz lub współtworzysz na GitHubie?",
        restorePurchases: "Przywróć zakupy",
        titlePlans: 'Plany i wsparcie',
        titleSupport: 'Wesprzyj Happier',
        rowSubtitlePlans: 'Twój plan, Twoja historia i pakiet wspierającego',
        rowSubtitleSupport: 'Wesprzyj Happier i odbierz pakiet wspierającego',
        free: 'Darmowy',
        selfHosted: 'Własny serwer',
        chipPlanNumber: ({ plan, number }: { plan: string; number: string }) => `${plan} · Nr ${number}`,
        chipSupporterNumber: ({ number }: { number: string }) => `Wspierający · Nr ${number}`,
        noLimit: 'Bez limitu',
        days: ({ count }: { count: number }) => `${count} ${plural({ count, one: 'dzień', few: 'dni', many: 'dni' })}`,
        daysShort: ({ count }: { count: number }) => `${count} d`,
        years: ({ count }: { count: number }) => `${count} ${plural({ count, one: 'rok', few: 'lata', many: 'lat' })}`,
        historyTitle: 'Twoja historia w Happier Cloud',
        selfHistoryTitle: 'Twoja historia na tym serwerze',
        statSessions: 'sesje w Happier Cloud',
        statPinsOf: ({ limit }: { limit: string }) => `z ${limit} przypiętych`,
        statPins: 'przypięte',
        statFilesOf: ({ limit }: { limit: string }) => `z ${limit}, pliki`,
        keptFor: ({ period }: { period: string }) => `Przechowywane przez ${period} od ostatniego użycia`,
        leavingOn: ({ count, date }: { count: number; date: string }) =>
            `${count} ${plural({ count, one: 'sesja opuści', few: 'sesje opuszczą', many: 'sesji opuści' })} chmurę ${date}`,
        reviewLeaving: ({ count }: { count: number }) => `Przejrzyj wychodzące (${count})`,
        ribbonAxisStart: ({ days }: { days: number }) =>
            `${days} ${plural({ count: days, one: 'dzień', few: 'dni', many: 'dni' })} temu`,
        ribbonAxisToday: 'Dziś',
        ribbonEdge: ({ days }: { days: number }) =>
            `${days} ${plural({ count: days, one: 'dzień', few: 'dni', many: 'dni' })} · opuszcza chmurę`,
        ribbonKeySession: 'sesja',
        ribbonKeyPinned: 'przypięta, zostaje',
        ribbonKeyLeaving: 'wychodzi w tym miesiącu',
        ribbonEmpty: 'Tutaj pojawią się Twoje sesje',
        ribbonA11y: ({ sessions, pinned, leaving }: { sessions: number; pinned: number; leaving: number }) =>
            `${sessions} ${plural({ count: sessions, one: 'sesja', few: 'sesje', many: 'sesji' })} w ostatnich 90 dniach, przypięte: ${pinned}, wkrótce wychodzą: ${leaving}`,
        ribbonUnavailable: 'Wykres Twojej historii jest teraz niedostępny.',
        exportEverything: 'Eksportuj wszystko',
        keepMoreTitle: 'Zachowaj więcej',
        keepMoreLeadFree: ({ plans }: { plans: string }) =>
            `Wszystkie funkcje już są Twoje. ${plans} zachowują więcej Twojej historii na naszych serwerach i zawierają pakiet wspierającego.`,
        keepMoreLeadSupporter: ({ plans }: { plans: string }) =>
            `Wszystkie funkcje już są Twoje. ${plans} zachowują więcej Twojej historii na naszych serwerach.`,
        keepMoreLeadMember: ({ plan }: { plan: string }) => `${plan} zachowuje więcej sesji, więcej przypiętych i daje więcej miejsca na pliki.`,
        ladderSessions: 'Sesje',
        ladderSessionsHint: 'od ostatniej aktywności',
        ladderSubagents: 'Zapisy subagentów',
        ladderPins: 'Przypięte',
        ladderFiles: 'Pliki i artefakty',
        ladderPack: 'Pakiet wspierającego',
        included: 'W zestawie',
        notIncluded: 'Poza zestawem',
        yourPlan: 'Twój plan',
        you: 'Ty',
        perMonth: 'miesięcznie',
        getPlan: ({ plan }: { plan: string }) => `Wybierz ${plan}`,
        switchToPlan: ({ plan }: { plan: string }) => `Przejdź na ${plan}`,
        planPricePerMonth: ({ price }: { price: string }) => `${price} miesięcznie`,
        billedMonthly: ({ days }: { days: number }) =>
            `Rozliczane co miesiąc, odnawiane do czasu rezygnacji. Jeśli zrezygnujesz, Twoja historia przez ${days} ${plural({ count: days, one: 'dzień', few: 'dni', many: 'dni' })} pozostaje w limitach Twojego planu, potem obowiązują limity planu Darmowy.`,
        termsOfUse: 'Warunki korzystania',
        termsOfUseEula: 'Warunki korzystania (EULA)',
        storePurchaseUnavailable: 'W tej aplikacji nie można jeszcze kupić planów.',
        memberTitle: 'Twój plan',
        thankYouName: ({ name }: { name: string }) => `Dziękujemy, ${name}.`,
        thankYou: 'Dziękujemy.',
        memberBody: ({ plan, period }: { plan: string; period: string }) =>
            `${plan} przechowuje ${period} Twojej historii na naszych serwerach i pomaga utrzymać Happier Cloud za darmo dla wszystkich innych.`,
        renews: 'Odnawia się',
        ends: 'Kończy się',
        renewsValue: ({ date, price }: { date: string; price: string }) => `${date} · ${price} miesięcznie`,
        billedBy: 'Rozliczane przez',
        billedByWeb: 'Zakup w przeglądarce',
        billedByAppStore: 'App Store',
        billedByPlay: 'Google Play',
        billedByHappier: 'Happier',
        ifYouCancel: 'Jeśli zrezygnujesz',
        nothingLeavesFor: ({ days }: { days: number }) =>
            `Przez ${days} ${plural({ count: days, one: 'dzień', few: 'dni', many: 'dni' })} nic nie zniknie`,
        endsGrace: ({ date, days }: { date: string; days: number }) =>
            `Kończy się ${date}. Potem przez ${days} ${plural({ count: days, one: 'dzień', few: 'dni', many: 'dni' })} nic nie zniknie.`,
        overdue: 'Nie udało się potwierdzić Twojej ostatniej płatności. Zaktualizuj kartę lub sprawdź ponownie.',
        manage: 'Zarządzaj',
        checkAgain: 'Sprawdź ponownie',
        cancel: 'Anuluj',
        pendingLine: 'Dokończ w przeglądarce. Ta strona zaktualizuje się, gdy skończysz.',
        packTitle: 'Twój pakiet wspierającego',
        perkNumber: 'Stały numer wspierającego',
        perkNumberBody: 'Twój na zawsze, nigdy nie trafi do nikogo innego.',
        perkNumberShort: 'Numer wspierającego',
        perkPass: 'Przepustka i odznaka wspierającego',
        perkPassBody: 'W aplikacji, na Twoim profilu i wokół Twojego awatara.',
        perkPassShort: 'Przepustka i odznaka',
        perkListed: 'Na liście happier.dev/supporters',
        perkListedBody: ({ number }: { number: string }) => `Z własną stroną pod /s/${number}, jeśli się zgodzisz.`,
        perkListedShort: 'Publiczna strona supportera',
        perkCredits: 'Twoje imię w podziękowaniach',
        perkCreditsBody: 'O aplikacji › Podziękowania i ściana w README, jeśli się zgodzisz.',
        perkCreditsShort: 'Imię w podziękowaniach',
        supportTitle: 'Wesprzyj Happier',
        packHeadline: 'Pakiet wspierającego',
        packBody: 'Cyfrowy pakiet, który zostaje z Tobą, z dowolnego serwera, co miesiąc lub jednorazowo. Każda kwota daje ten sam pakiet:',
        cloudPlanIncludesPack: ({ plan, price }: { plan: string; price: string }) =>
            `W Happier Cloud ${plan} zawiera ten pakiet i przechowuje więcej historii, za ${price}.`,
        supportCta: 'Wesprzyj Happier',
        fromAmount: ({ amount }: { amount: string }) => `Od ${amount}, co miesiąc lub jednorazowo`,
        yourHistoryTitle: 'Twoja historia',
        exportFormats: 'Markdown + JSON',
        localHistory: 'Historia lokalna',
        localHistoryHint: 'Logi agentów na Twoich komputerach',
        discordLinkTitle: 'Połącz z Discordem',
        discordLinkFailed: 'Nie udało się otworzyć Discorda. Spróbuj ponownie za chwilę.',
        supportAgain: "Wesprzyj ponownie",
        planHeading: ({ plan }: { plan: string }) => `Happier ${plan}`,
        planRenewsLine: ({ date, price }: { date: string; price: string }) => `Odnawia się ${date} · ${price} miesięcznie`,
        planEndsLine: ({ date }: { date: string }) => `Kończy się ${date}`,
        creditsOptInTitle: "Pokaż mnie w podziękowaniach i na ścianie wspierających",
        creditsOptInSubtitle: "Widoczne publicznie na happier.dev/supporters i w podziękowaniach w aplikacji, pod wybraną przez Ciebie nazwą.",
        creditsOptInNameLabel: "Nazwa wyświetlana",
        creditsOptInNamePlaceholder: "Jak chcesz być wymieniony",
        creditsOptInNameInvalid: "Użyj nazwy od 1 do 48 znaków.",
        creditsOptInSaved: "Zapisano.",
        creditsOptInSaveFailed: "Nie udało się zapisać. Spróbuj ponownie za chwilę.",
        creditsOptInLoadFailed: "Nie udało się wczytać tego ustawienia. Spróbuj później.",
        ringTitle: 'Pierścień wspierającego',
        ringSubtitle: 'Dyskretny pierścień wokół awatara dla osób, z którymi pracujesz',
        ringFailed: 'Nie udało się zmienić pierścienia. Spróbuj ponownie.',
        readFailedTitle: 'Nie udało się wczytać Twojego planu',
        readFailedBody: 'W Twojej historii nic się nie zmieniło. Spróbuj ponownie za chwilę.',
        retry: 'Spróbuj ponownie',
        refreshFailedLine: ({ time }: { time: string }) => `Nie udało się odświeżyć · stan z ${time}`,
        checkoutUnavailable: 'Zakup nie jest jeszcze dostępny. Zajrzyj wkrótce.',
        checkoutOpenFailed: 'Nie udało się otworzyć strony zakupu.',
        manageOpenFailed: 'Nie udało się otworzyć strony rozliczeń.',
        checkFailed: 'Nie udało się teraz sprawdzić. Spróbuj ponownie za chwilę.',
        passA11y: ({ edition, number, name, since }: { edition: string; number: string; name: string; since: string }) =>
            `Przepustka Happier ${edition}, numer ${number}, ${name}, od ${since}`,
        passBlankA11y: 'Przepustka wspierającego Happier, zanim dołączysz',
        passSupporterNo: 'Wspierający nr',
        passContributorNo: 'Współtwórca nr',
        passName: 'Imię',
        passSince: 'Od',
        supportingForMonths: ({ count, since }: { count: number; since: string }) => `Wspierasz od ${count} ${plural({ count, one: 'miesiąca', few: 'miesięcy', many: 'miesięcy' })} · od ${since}`,
        supporterSinceYear: ({ year }: { year: number }) => `Wspierasz od ${year} r.`,
        passYou: 'Ty',
        passToday: 'Dziś',
        passSupporterEdition: 'Wspierający',
        passContributorEdition: 'Współtwórca',
        passSavePng: "Zapisz PNG",
        passSaveSvg: "Zapisz SVG",
        passShare: "Udostępnij karnet",
        passShareTitle: "Udostępnij swój karnet",
        passExportFailed: "Nie udało się zapisać karnetu. Spróbuj ponownie.",
        walletAddApple: "Dodaj do Apple Wallet",
        walletAddGoogle: "Dodaj do Portfela Google",
        walletFailed: "Nie udało się dodać karnetu do portfela. Spróbuj ponownie.",
        copySupporterCode: "Kopiuj kod wspierającego",
        supporterCodeCopied: "Skopiowano",
        supporterCodeCopyFailed: "Nie udało się skopiować kodu wspierającego. Spróbuj ponownie.",
        passPreviewCaption: "Podgląd Twojego karnetu",
        alreadySupporterTitle: "Już wspierasz",
        pasteSupporterCodeRow: "Wklej kod wspierającego",
        sheetTitle: 'Wesprzyj Happier',
        sheetSubtitle: 'Każda kwota odblokowuje cały pakiet Supporter: Twój stały numer, przepustkę do personalizacji, odznakę i Twoje imię w podziękowaniach.',
        monthly: 'Co miesiąc',
        once: 'Jednorazowo',
        otherAmount: 'Inna',
        suggested: 'Sugerowana',
        amountLabel: 'Kwota w dolarach',
        minimumAmount: ({ amount }: { amount: string }) => `Minimum to ${amount}`,
        payMonthly: ({ amount }: { amount: string }) => `Wesprzyj kwotą ${amount} miesięcznie`,
        payOnce: ({ amount }: { amount: string }) => `Wesprzyj kwotą ${amount}`,
        alreadySupporter: 'Już nas wspierasz?',
        pasteCode: 'Wklej swój kod wspierającego',
        applyCode: 'Zastosuj',
        codeInvalid: 'Ten kod nie wygląda poprawnie. Ma 32 litery i cyfry.',
        codeNotFound: 'Nie możemy jeszcze znaleźć tego kodu. Jeśli właśnie zakończono zakup, spróbuj ponownie za minutę.',
        codeConflict: 'To konto ma już inny kod wspierającego.',
        thanksTitle: 'Dziękujemy.',
        thanksAgainTitle: 'Dziękujemy, ponownie.',
        thanksNumberPending: 'Twój numer pojawi się na karcie, gdy tylko sklep potwierdzi zakup.',
        thanksNumberLine: ({ number }: { number: string }) => `Wspierający nr ${number}`,
        thanksBody: ({ number }: { number: string }) => `Twój numer wspierającego to ${number}. Pakiet zostaje z Tobą.`,
        contributorHeadline: 'Współtwórca Happier',
        contributorBody: 'Dziękujemy, że budujesz Happier razem z nami. Twój scalony pull request dał Ci tę stałą przepustkę i wszystkie korzyści Supportera:',
        contributorPerkNumber: 'Numer współtwórcy',
        contributorPerkRing: 'Srebrny pierścień awatara',
        contributorPerkIcons: 'Alternatywne ikony',
        contributorPerkListed: 'Strona współtwórców',
        contributorPerkDiscord: 'Rola na Discordzie',
        contributorPerkExport: 'Eksport i Wallet',
        contributorRingTitle: 'Pierścień współtwórcy',
        viewContributorsPage: 'Zobacz stronę współtwórców',
        thanksRingHint: 'Osoby, z którymi pracujesz, widzą dyskretny pierścień wokół Twojego awatara. Możesz go wyłączyć w każdej chwili.',
        done: 'Gotowe',
        creditsTitle: 'Podziękowania',
        creditsSubtitle: 'Ludzie, którzy wspierają Happier',
        creditsEmpty: 'Bądź pierwszym imieniem na tej liście.',
        creditsLoadFailed: 'Nie udało się wczytać podziękowań.',
        creditsSince: ({ year }: { year: string }) => `Od ${year}`,
        storyNumberInvite: 'Zdobądź jeden z pierwszych numerów supportera. Zostaje Twój na zawsze.',
        sheetHeadline: 'Wesprzyj niezależny rozwój open source',
        passStyleLabel: 'Wybierz styl przepustki',
        passStyleGlyphNumber: 'Numer z glifów',
        passStyleGlyphSunrise: 'Wschód z glifów',
        passStyleSmilePlanet: 'Uśmiechnięta planeta',
        passStyleDawnHalftone: 'Świt w rastrze',
        passStyleHoloFoil: 'Hologram',
        passStyleStarChart: 'Mapa nieba',
        passStyleEmbossedNumber: 'Tłoczony numer',
        storyLede: 'Happier jest niezależny i open source, stworzony dla programistów, którzy pracują z nim codziennie.',
        storyBodySelf: 'Każda funkcja jest darmowa na każdym urządzeniu i na Twoim własnym serwerze, na licencji MIT. Supporterzy bezpośrednio finansują pracę, dzięki czemu Happier pozostaje niezależny i stale się rozwija.',
        storyBodyCloud: 'Każda funkcja jest darmowa na każdym urządzeniu i na Twoim własnym serwerze, na licencji MIT. Plany Cloud i supporterzy bezpośrednio finansują pracę, dzięki czemu Happier pozostaje niezależny i stale się rozwija.',
        storyFactOpenSource: 'Open source MIT',
        storyFactEverywhere: 'Wszystko, wszędzie',
        storyFactSupporters: 'Finansowany przez supporterów',
        statSessionsSelf: 'sesje na tym serwerze',
        passFinishLabel: 'Wykończenie karty',
        passFinishDark: 'Ciemne',
        passFinishLight: 'Jasne',
    },
    transcriptExport: {
        session: "Eksportuj tę sesję",
        selection: "Eksportuj zaznaczenie",
        localUnavailable: "Lokalny zapis rozmowy jest niedostępny na tym urządzeniu",
        retry: "Spróbuj ponownie",
        everything: "Eksportuj wszystko",
        prepareConversion: "Przygotuj konwersję do chmury",
        directDisabled: "Sesje bezpośrednie są wyłączone.",
        scopeLabel: 'Co wyeksportować',
        scopeSession: 'Ta sesja',
        scopeSelection: ({ count }: { count: number }) => `Zaznaczone · ${count}`,
        scopeEverything: 'Wszystko',
        formatLabel: 'Format',
        formatMarkdown: 'Markdown',
        formatJson: 'JSON',
        formatMarkdownHint: 'Czytelny, jeden nagłówek na wiadomość.',
        formatJsonHint: 'Każda wiadomość, wywołanie narzędzia i znacznik czasu.',
        zippedHint: 'Jeden plik na sesję, spakowane.',
        subagents: 'Transkrypcje subagentów',
        subagentsHint: 'Pod wywołaniem narzędzia, które je uruchomiło',
        privacyLine: 'Odszyfrowane i zapisane na tym urządzeniu. Serwer wysyła tylko zaszyfrowane wiadomości, jak przy przewijaniu.',
        export: 'Eksportuj',
        readingSession: 'Odczytywanie transkrypcji…',
        formattingSession: 'Formatowanie transkrypcji…',
        savingSession: 'Zapisywanie pliku…',
        stepReadSession: 'Odczytaj transkrypcję',
        stepReadEverything: 'Odczytaj swoje sesje',
        stepFormat: ({ format }: { format: string }) => `Sformatuj jako ${format}`,
        stepSaveFile: 'Zapisz plik',
        stepSaveArchive: 'Spakuj i zapisz',
        progressOf: ({ done, total }: { done: number; total: number }) => `${done} z ${total} sesji`,
        progressCount: ({ count }: { count: number }) => (count === 1 ? '1 sesja' : `Sesje: ${count}`),
        progressFailed: ({ count }: { count: number }) => `Nieodczytane: ${count}`,
        progressA11y: 'Postęp eksportu',
        readyTitle: 'Eksport jest gotowy',
        readySubtitle: 'Utworzony na tym urządzeniu. Serwer nigdy nie widział go w postaci niezaszyfrowanej.',
        failedSummary: ({ count }: { count: number }) => (count === 1 ? 'Nie udało się wyeksportować 1 sesji.' : `Nie udało się wyeksportować sesji: ${count}.`),
        errorLine: ({ message }: { message: string }) => `Eksport został przerwany: ${message}`,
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
            composerAbortConfirm: 'Potwierdź przerwanie',
            composerFocus: 'Ustaw fokus na edytorze',
            composerSendImmediate: 'Alternatywne wysyłanie (kolejka / sterowanie)',
            composerSendInterrupt: 'Przerwij i wyślij',
            composerSendAlternateAfterSend: "Wyślij i rozpocznij kolejną / otwórz",
            composerSendPending: 'Wyślij do kolejki oczekujących',
            commandPaletteOpen: 'Otwórz paletę poleceń',
            modeCycle: 'Przełącz tryb',
            shortcutsHelpOpen: 'Otwórz pomoc skrótów',
            sessionNew: 'Utwórz nową sesję',
            sessionMruNext: 'Następna ostatnia sesja',
            sessionMruPrevious: 'Poprzednia ostatnia sesja',
            sessionVisibleNext: 'Następna widoczna sesja',
            sessionVisiblePrevious: 'Poprzednia widoczna sesja',
            sessionsRowMoveUp: 'Move selected row up',
            sessionsRowMoveDown: 'Move selected row down',
            sessionsRowMoveToFolder: 'Move selected row to folder',
            sessionsRowMoveToWorkspaceRoot: 'Move selected row to workspace root',
            sessionsSelectionToggleFocused: 'Wybierz sesję w fokusie',
            sessionsSelectionExtendUp: 'Rozszerz zaznaczenie sesji w górę',
            sessionsSelectionExtendDown: 'Rozszerz zaznaczenie sesji w dół',
            sessionsSelectionSelectAll: 'Wybierz wszystkie widoczne sesje',
            sessionsSelectionClear: 'Wyczyść zaznaczenie sesji',
            settingsOpen: 'Otwórz ustawienia',
            transcriptScrollBottom: 'Przewiń transkrypcję na dół',
            transcriptScrollPageDown: 'Przewiń transkrypcję stronę w dół',
            transcriptScrollPageUp: 'Przewiń transkrypcję stronę w górę',
            transcriptScrollTop: 'Przewiń transkrypcję na górę',
        },
    },

  tabs: {
    // Tab navigation labels
    inbox: "Skrzynka",
    friends: "Przyjaciele",
    sessions: "Sesje",
    settings: "Ustawienia",
  },

  transcript: {

    quote: {

      action: 'Cytuj',

      actionA11y: 'Zacytuj zaznaczony tekst w wiadomości',

    },

    selection: {

      enterA11y: 'Włącz tryb zaznaczania',

      exitA11y: 'Wyłącz tryb zaznaczania',

      rowA11y: ({ role, preview }: { role: string; preview: string }) => `${role}: ${preview}`,

      selectedCount: ({ count }: { count: number }) => count === 1 ? '1 wiadomość zaznaczona' : `${count} wiadomości zaznaczono`,

      selectAll: 'Zaznacz wszystko',

      deselectAll: 'Odznacz wszystko',

      cancel: 'Anuluj',

      copy: 'Kopiuj',

      copyA11y: ({ count }: { count: number }) => count === 1 ? 'Skopiuj 1 wiadomość' : `Skopiuj ${count} wiadomości`,

      send: 'Wyślij',

      sendA11y: ({ count }: { count: number }) => count === 1 ? 'Wyślij 1 wiadomość do innej sesji' : `Wyślij ${count} wiadomości do innej sesji`,

      copySuccess: 'Skopiowano',

      copyFailed: 'Kopiowanie nie powiodło się',

      sendTo: {

        modalTitle: 'Wyślij do sesji',

        modalSubtitle: 'Dodaj wybrane wiadomości do szkicu innej sesji',

        newSession: 'Nowa sesja',

        newSessionSubtitle: 'Dodaj do szkicu nowej sesji',

        searchPlaceholder: 'Szukaj sesji...',

        noResults: 'Brak pasujących sesji',

        currentExcluded: 'Bieżąca sesja nie jest pokazana',

        preview: 'Podgląd',

        previewNote: 'To pojawi się w polu tworzenia wiadomości sesji docelowej',

        addNote: 'Dodaj notatkę (opcjonalnie)',

        addNotePlaceholder: 'Wpisz notatkę do dodania na początku...',

        send: 'Wyślij',

        cancel: 'Anuluj',

        sendFailed: 'Nie udało się wysłać',

        sendSuccessNavigating: 'Wysłano — otwieranie sesji',

      },

    },

    progress: {

      catchingUp: 'Nadrabianie zaległości…',

    },

    unsupportedContent: {
      unparsedUserMessage: 'Nieprzeanalizowana wiadomość użytkownika',
      unparsedAgentMessage: 'Nieprzeanalizowana wiadomość asystenta',
      unsupportedAgentOutput: 'Nieobsługiwane wyjście',
      unsupportedTranscriptRecord: 'Nieobsługiwany rekord',
    },

  },


  inbox: {
    // Inbox screen
    emptyTitle: "Wszystko jest na bieżąco",
    emptyDescription: "Nie ma teraz oczekujących próśb ani aktualizacji.",
    approvals: "Zatwierdzenia",
    permissions: "Uprawnienia",
    errors: "Błędy",
    markAllRead: "Oznacz wszystkie jako przeczytane",
    openInbox: "Otwórz skrzynkę odbiorczą",
    updates: "Aktywność",
    actionOperations: {
      sections: { inProgress: "W toku", needsAttention: "Wymaga uwagi", recent: "Ostatnie" },
      clearRecent: "Wyczyść ostatnie",
      status: { accepted: "Przyjęto", running: "W toku", succeeded: "Zakończono", failed: "Niepowodzenie", cancelled: "Anulowano", reconnecting: "Ponowne łączenie", unavailable: "Status niedostępny", setupNeedsAttention: "Sesja utworzona; konfiguracja wymaga uwagi" },
      empty: "Długotrwałe działania pojawią się tutaj.",
      openHint: "Otwiera szczegóły działania",
      stop: "Zatrzymaj",
      dismiss: "Ukryj",
      stopFailed: "Nie udało się zatrzymać tej operacji. Może nadal trwać.",
      detail: { status: "Stan", progress: "Postęp", error: "Błąd", warning: "Ostrzeżenie", result: "Wynik", recoveryReference: "Identyfikator odzyskiwania" },
    },
  },

  approvals: {
    title: "Zatwierdzenie",
    untitled: "Zatwierdzenie bez tytułu",
    details: "Szczegóły",
    fieldStatus: "Stan",
    fieldAction: "Akcja",
    fieldFailureReason: "Przyczyna niepowodzenia",
    approve: "Zatwierdź",
    reject: "Odrzuć",
    loadError: "Nie udało się wczytać zatwierdzenia.",
    decisionError: "Nie udało się zaktualizować zatwierdzenia.",
    confirmApproveTitle: "Zatwierdzić prośbę?",
    confirmApproveBody: "Spowoduje to wykonanie żądanej akcji.",
    confirmRejectTitle: "Odrzucić prośbę?",
    confirmRejectBody: "Spowoduje to odrzucenie prośby.",
    status: {
      open: "Oczekuje",
      approved: "Zatwierdzone",
      rejected: "Odrzucone",
      executed: "Wykonane",
      failed: "Nieudane",
      canceled: "Anulowane",
    },
  },

  promptLibrary: {
    sections: "Sekcje",
    library: "Biblioteka",
    librarySubtitle: "Zarządzaj promptami i umiejętnościami",
    create: "Utwórz",
    newPrompt: "Nowy prompt",
    newSkill: "Nowa umiejętność",
    prompts: "Prompty",
    skills: "Umiejętności",
    untitledPrompt: "Prompt bez tytułu",
    untitledSkill: "Umiejętność bez tytułu",
    origin: "Pochodzenie",
    schema: "Schemat",
    editPrompt: "Edytuj prompt",
    editSkill: "Edytuj umiejętność",
    titlePlaceholder: "Tytuł",
	    saveError: "Nie udało się zapisać.",
	    templates: "Szablony",
	    templatesSubtitle: "Twórz i zarządzaj szablonami /slash",
	    newTemplate: "Nowy szablon",
	    stacks: "Stosy",
	    stacksSubtitle: "Dołączaj prompty i umiejętności do sesji i profili",
        externalAssets: "Zasoby zewnętrzne",
        externalAssetsSubtitle: "Importuj umiejętności i zasoby promptów z podłączonych maszyn",
        externalAssetsContext: "Kontekst odkrywania",
        externalAssetsMachine: "Maszyna",
        externalAssetsScope: "Zakres",
        externalAssetsProjectScope: "Projekt",
        externalAssetsProjectScopeSubtitle: "Odkrywaj zasoby w ścieżce obszaru roboczego",
        externalAssetsUserScope: "Użytkownik",
        externalAssetsUserScopeSubtitle: "Odkrywaj zasoby w folderach użytkownika",
        externalAssetsProjectDirectory: "Katalog projektu",
        externalAssetsProjectDirectoryRequired: "Wybierz katalog projektu przed importem lub eksportem zasobów o zakresie projektu.",
        externalAssetsRefresh: "Odśwież zasoby zewnętrzne",
        externalAssetsRefreshSubtitle: "Odkrywaj zasoby promptów dla wybranej maszyny i zakresu",
        externalAssetsTypes: "Typy zasobów",
        externalAssetsNoMachine: "Wybierz maszynę, aby kontynuować.",
        externalAssetsNoTypes: "Brak typów zasobów zewnętrznych",
        externalAssetsNoTypesSubtitle: "Ta maszyna nie udostępnia jeszcze adapterów zasobów promptów.",
        externalAssetsNoItems: "Nie znaleziono zasobów zewnętrznych",
        externalAssetsNoItemsSubtitle: "Odśwież po wybraniu maszyny, zakresu lub katalogu.",
        externalAssetsUnsupportedImport: "Tutaj można importować tylko zasoby promptów oparte na bundle.",
        externalAssetsExportTitle: "Eksportuj zasób zewnętrzny",
        externalAssetsExportOptions: "Opcje eksportu",
        externalAssetsExportType: "Typ zasobu",
        externalAssetsExportAction: "Eksportuj",
        externalAssetsExportConfirmTitle: "Wyeksportować zasób zewnętrzny?",
        externalAssetsExportConfirmBody: "Spowoduje to zapisanie wybranego zasobu promptu w lokalizacji zewnętrznej.",
        externalAssetsExportTargetPathPlaceholder: "Ścieżka docelowa (np. review/code.md)",
        externalAssetsExportTargetNamePlaceholder: "Nazwa docelowa (np. reviewer)",
        externalAssetsDeleteConfirmTitle: "Usunąć zasób zewnętrzny?",
        externalAssetsDeleteConfirmBody: "Spowoduje to usunięcie połączonego zasobu zewnętrznego z dysku.",
        externalAssetsLinkedTitle: "Połączony zasób zewnętrzny",
        registries: "Rejestry",
        registriesSubtitle: "Przeglądaj rejestry umiejętności i importuj bundlowane pakiety do biblioteki",
        registriesContext: "Kontekst rejestru",
        registriesNoMachine: "Wybierz maszynę, aby kontynuować.",
        registriesRefresh: "Odśwież rejestry",
        registriesRefreshSubtitle: "Wczytaj wbudowane i skonfigurowane źródła rejestrów dla wybranej maszyny",
        registriesAddGitSource: "Dodaj źródło Git",
        registriesAddGitSourceAction: "Zapisz źródło Git",
        registriesAddGitSourceActionSubtitle: "Zapisz to repozytorium jako źródło rejestru",
        registriesAddGitSourceError: "Dodaj zarówno tytuł, jak i adres URL repozytorium.",
        registriesSourceTitlePlaceholder: "Tytuł źródła",
        registriesSourceUrlPlaceholder: "Adres URL repozytorium lub ścieżka lokalna",
        registriesSources: "Źródła",
        registriesNoSources: "Nie wczytano źródeł rejestru",
        registriesNoSourcesSubtitle: "Dodaj źródło Git lub odśwież, aby wczytać wbudowane źródła.",
        registriesItems: "Elementy rejestru",
        registriesNoItems: "Brak elementów rejestru",
        registriesNoItemsSubtitle: "Wybierz źródło, aby przeskanować dostępne umiejętności.",
	    editTemplate: "Edytuj szablon",
    tokenPlaceholder: "Token (np. /daily)",
    codingStack: "Stos kodowania",
    codingStackSubtitle: "Stosowany w sesjach kodowania",
    voiceStack: "Stos głosu",
    voiceStackSubtitle: "Stosowany w Happier Voice",
    profileStacks: "Stosy profili",
    profileStacksSubtitle: ({ count }: { count: number }) => {
      if (count === 1) return "1 profil";
      const mod10 = count % 10;
      const mod100 = count % 100;
      if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return `${count} profile`;
      return `${count} profili`;
    },
    profileStackCount: ({ count }: { count: number }) => {
      if (count === 1) return "1 element";
      const mod10 = count % 10;
      const mod100 = count % 100;
      if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return `${count} elementy`;
      return `${count} elementów`;
    },
    noProfilesTitle: "Brak profili",
    noProfilesSubtitle: "Utwórz profil, aby używać stosów profili.",
    stackEntries: "Pozycje stosu",
    stackPlacementSkill: "Instrukcje umiejętności",
    stackPlacementComposer: "Wstaw do kompozytora",
    stackPlacementSystem: "Dodaj do systemu",
    stackEmptyTitle: "Ten stos jest pusty",
    stackEmptySubtitle: "Dodaj prompty lub umiejętności, aby zacząć.",
    actions: "Akcje",
    addToStack: "Dodaj do stosu",
    stackAlreadyContainsPrompt: "Ten stos już zawiera ten element.",
    stackPickerNoPrompts: "Brak promptów.",
    stackPickerNoSkills: "Brak umiejętności.",
    removeFromStack: "Usunąć ze stosu?",
    removeFromStackConfirm: "To usunie element ze stosu.",
    deleteTemplate: "Usunąć szablon?",
    deleteTemplateConfirm: "To usunie szablon.",
    templateTokenReserved: "Ten token jest zarezerwowany.",
    templateTokenConflictsWithAction: "Ten token koliduje z wbudowaną akcją.",
    templateTokenDuplicate: "Ten token jest już używany.",
    templateTarget: "Docelowy prompt",
    templateBehavior: "Zachowanie",
    templateBehaviorInsert: "Wstaw",
    templateBehaviorInsertOnSend: "Wstaw przy wysyłaniu",
    templateBehaviorInsertAndSend: "Wstaw i wyślij",
    templateAllowArgs: "Zezwól na argumenty",
    templateAllowArgsSubtitle: "Jeśli włączone, tekst po tokenie jest przekazywany jako $args.",
        ...promptLibraryUxRefinementTranslationExtension.pl,
  },

    runs: {
      title: "Uruchomienia",
      empty: "Brak uruchomień.",
        showFinished: "Pokaż zakończone",
        unknownMachine: "Nieznana maszyna",
        failedToLoad: "Nie udało się wczytać uruchomień",
        noMachinesAvailable: "Brak dostępnych maszyn.",
        groupLabel: ({ groupId }: { groupId: string }) => `Grupa ${groupId}`,
        serverTitle: ({ serverId }: { serverId: string }) => `Serwer ${serverId}`,
        machinesSubtitle: "Maszyny",
        openMachine: "Otwórz maszynę",
        a11y: {
          toggleFinished: "Przełącz zakończone uruchomienia",
          refresh: "Odśwież uruchomienia",
        },
        openSession: "Otwórz sesję",
        sessionTitle: ({ sessionId }: { sessionId: string }) => `Sesja ${sessionId}`,
        runLabel: ({ runId }: { runId: string }) => `uruchomienie ${runId}`,
        detail: {
          pid: ({ pid }: { pid: number }) => `PID ${pid}`,
          cpu: ({ percent }: { percent: string }) => `${percent}% CPU`,
          memory: ({ megabytes }: { megabytes: number }) => `${megabytes} MB`,
        },
        runDetails: {
          failedToLoad: "Nie udało się wczytać uruchomienia",
          latestToolResultTitle: "Ostatni wynik narzędzia",
          a11y: {
            refreshRun: "Odśwież uruchomienie",
          },
        },
        stop: {
          stopRunA11y: "Zatrzymaj uruchomienie",
          stopLabel: "Zatrzymaj uruchomienie",
          stoppingLabel: "Zatrzymywanie…",
          stopRunFailedTitle: "Nie udało się zatrzymać uruchomienia",
          stopRunFailedBody:
            "Zatrzymanie tego uruchomienia przez RPC sesji nie powiodło się. Czy chcesz zatrzymać cały proces sesji? To jest destrukcyjne i zatrzyma wszystkie uruchomienia w tej sesji.",
          stopSession: "Zatrzymaj sesję",
          failedToStopRun: "Nie udało się zatrzymać uruchomienia",
          failedToStopSession: "Nie udało się zatrzymać sesji",
        },
        send: {
          placeholder: "Wyślij do uruchomienia…",
          a11y: {
            sendToRun: "Wyślij do uruchomienia",
          },
          sendLabel: "Wyślij",
          sendingLabel: "Wysyłanie…",
          failedToSend: "Nie udało się wysłać",
        },
        delivery: {
          title: "Sposób wysyłki",
          cardDelivery: ({ label }: { label: string }) => `Sposób wysyłki: ${label}`,
          steerLabel: "Steruj",
          steerHelp: "Wyślij wiadomość sterującą, gdy uruchomienie jest zajęte (jeśli obsługiwane).",
          interruptLabel: "Przerwij",
          interruptHelp: "Anuluj bieżącą turę, a następnie wyślij wiadomość jako nową turę.",
          promptLabel: "Polecenie",
        },
    },

    sessionLog: {
      title: "Dziennik sesji",
      devModeRequiredTitle: "Wymagany jest tryb deweloperski",
      devModeRequiredBody:
        "Włącz tryb deweloperski w ustawieniach, aby zobaczyć logi sesji.",
      logPathTitle: "Ścieżka logu",
      unavailable: "Niedostępne",
      logPathCopyLabel: "Ścieżka dziennika sesji",
      refreshTailTitle: "Odśwież koniec logu",
      refreshTailSubtitle: ({ maxBytes }: { maxBytes: string }) =>
        `Odczytaj ostatnie ${maxBytes} bajtów`,
      copyVisibleTitle: "Skopiuj widoczny log",
      copyVisibleSubtitleLoaded:
        "Skopiuj bieżący fragment do schowka",
      copyVisibleSubtitleEmpty: "Nie wczytano treści logu",
      copyLogLabel: "Dziennik sesji",
      statusTitle: "Status logu",
      readErrorTitle: "Błąd odczytu",
      tailTitle: "Koniec logu",
      tailTitleTruncated: "Koniec logu (ucięty)",
      noOutputYet: "(Brak wyjścia logu)",
      readFailed: "Nie udało się odczytać dziennika sesji",
    },

  automations: {
    openA11y: "Otwórz automatyzacje",
    gate: {
      disabledTitle: "Automatyzacje są wyłączone",
      disabledBody:
        "Włącz je w Ustawieniach, a następnie włącz Eksperymenty i Automatyzacje.",
    },
    edit: {
      title: "Edytuj automatyzację",
      saveAutomationLabel: "Zapisz automatyzację",
      messageLabel: "WIADOMOŚĆ",
      messagePlaceholder: "Wiadomość do wysłania",
      messageHelpText:
        "Ta wiadomość zostanie dodana do kolejki w sesji jako oczekująca wiadomość użytkownika.",
      updateFailed: "Nie udało się zaktualizować automatyzacji.",
      loadTemplateFailed: "Nie udało się wczytać szablonu automatyzacji.",
    },
    form: {
      groupAutomationTitle: "Automatyzacja",
      groupScheduleTitle: "Harmonogram",
      toggleEnableTitle: "Włącz automatyzację",
      toggleEnableSubtitle:
        "Utwórz ten nowy szablon sesji jako zaplanowaną automatyzację zamiast uruchamiać od razu.",
      toggleEnabledTitle: "Włączone",
      toggleEnabledSubtitle:
        "Gdy wyłączone, żadne zaplanowane uruchomienia nie zostaną wykonane.",
      labels: {
        name: "NAZWA",
        descriptionOptional: "OPIS (OPCJONALNIE)",
        everyMinutes: "CO ILE (MINUT)",
        cronExpression: "WYRAŻENIE CRON",
        timezoneOptional: "STREFA CZASOWA (OPCJONALNIE)",
      },
      placeholders: {
        name: "Podsumuj ostatnią aktywność",
        description: "Notatki dla siebie",
        everyMinutes: "60",
        cronExpression: "*/5 * * * *",
        timezone: "UTC lub America/New_York",
      },
      schedule: {
        intervalTitle: "Interwał",
        intervalSubtitle: "Uruchamiaj co N minut.",
        cronTitle: "Wyrażenie cron",
        cronSubtitle: "Zaawansowane wyrażenie harmonogramu.",
        manualTitle: "Ręcznie",
        manualSubtitle: "Uruchamiaj tylko po wyzwoleniu z aplikacji, API lub CLI.",
        cronHelpText:
          "Standardowy cron 5‑polowy: minuta godzina dzień-miesiąca miesiąc dzień-tygodnia.",
      },
      sentence: {
        run: "Uruchom",
        every: "co",
        onSchedule: "według harmonogramu",
        runEvery: "Uruchamiaj co",
        minutes: "minut",
        presets: "Presety",
        intervalUnits: {
          minutes: "Minuty",
          hours: "Godziny",
          days: "Dni",
        },
        cronFieldGuide: {
          minute: "Minuta",
          hour: "Godzina",
          dayOfMonth: "Dzień",
          month: "Miesiąc",
          weekday: "Dzień tyg.",
        },
        useCron: "Użyj wyrażenia cron",
        useInterval: "Przełącz na interwał",
        addNotes: "Dodaj notatki",
        notes: "NOTATKI",
        localTimezone: "czas lokalny",
        scheduleControlA11y: "Edytuj harmonogram automatyzacji",
        intervalValue: ({ minutes }: { minutes: number }) => {
          if (minutes % (24 * 60) === 0) return `${minutes / (24 * 60)} dni`;
          if (minutes === 60) return "1 godzina";
          if (minutes % 60 === 0) return `${minutes / 60} godz.`;
          return `${minutes} min`;
        },
        intervalCadence: ({ minutes }: { minutes: number }) => {
          if (minutes % (24 * 60) === 0) return `co ${minutes / (24 * 60)} dni`;
          if (minutes === 60) return "co godzinę";
          if (minutes % 60 === 0) return `co ${minutes / 60} godz.`;
          return `co ${minutes} min`;
        },
        cronPresets: {
          weekdays9am: "Dni robocze o 9:00",
          hourly: "Co godzinę",
          monday9am: "Poniedziałek o 9:00",
          dailyMidnight: "Codziennie o północy",
        },
        cronCadences: {
          weekdays9am: "w dni robocze o 9:00",
          hourly: "co godzinę",
          monday9am: "w poniedziałki o 9:00",
          dailyMidnight: "codziennie o północy",
        },
        cronCadenceExpression: ({ expression }: { expression: string }) => `według harmonogramu cron ${expression}`,
        timezone: ({ timezone }: { timezone: string }) => `Strefa czasowa: ${timezone}`,
      },
    },
    session: {
      emptyTitle: "Brak automatyzacji",
      emptyBody:
        "Dodaj automatyzację, aby dodawać do kolejki zaplanowane wiadomości w tej sesji.",
      addAutomation: "Dodaj automatyzację",
      failedToLoad: "Nie udało się wczytać automatyzacji.",
    },
    screen: {
      emptyTitle: "Brak automatyzacji",
      emptyBody:
        "Utwórz ją z poziomu nowej sesji, aby uruchamiać zaplanowane sesje na swoich maszynach.",
      createAutomationA11y: "Utwórz automatyzację",
    },
    detail: {
      invalidId: "Nieprawidłowy identyfikator automatyzacji.",
      notFound: "Nie znaleziono automatyzacji.",
      unknownDate: "Nieznane",
      notScheduled: "Nie zaplanowano",
      overviewGroupTitle: "Przegląd",
      overview: {
        nameTitle: "Nazwa",
        scheduleTitle: "Harmonogram",
        statusTitle: "Stan",
        nextRunTitle: "Następne uruchomienie",
      },
      status: {
        active: "Aktywna",
        paused: "Wstrzymana",
      },
      actionsGroupTitle: "Akcje",
      runNowTitle: "Uruchom teraz",
      runNowQueuedBadge: "W kolejce",
      runNowQueuedLine: "W kolejce.",
      runNowQueuedSubtitle:
        "W kolejce. Przypisany demon uruchomi ją, gdy będzie dostępny.",
      pauseAutomation: "Wstrzymaj automatyzację",
      resumeAutomation: "Wznów automatyzację",
      editAutomation: "Edytuj automatyzację",
      deleteAutomation: "Usuń automatyzację",
      deleteConfirmTitle: "Usuń automatyzację",
      deleteConfirmMessage: "Ta automatyzacja i jej harmonogram zostaną usunięte.",
      deleteConfirmButton: "Usuń",
      machineAssignmentsTitle: "Przypisania maszyn",
      machineAssignmentsFooter:
        "Włącz co najmniej jedną maszynę, aby automatyzacja mogła się uruchamiać.",
      refreshFailed: "Nie udało się odświeżyć automatyzacji.",
      runFailed: "Nie udało się uruchomić automatyzacji.",
      deleteFailed: "Nie udało się usunąć automatyzacji.",
      assignmentsUpdateFailed: "Nie udało się zaktualizować przypisań maszyn.",
      recentRunsTitle: "Ostatnie uruchomienia",
      runMeta: {
        scheduled: ({ time }: { time: string }) => `Zaplanowano: ${time}`,
        updated: ({ time }: { time: string }) => `Zaktualizowano: ${time}`,
        error: ({ message }: { message: string }) => `Błąd: ${message}`,
      },
    },
    create: {
      defaultName: "Zaplanowana wiadomość",
      createFailed: "Nie udało się utworzyć automatyzacji.",
      unavailableGroupTitle: "Niedostępne",
      cannotCreateForSession: "Nie można utworzyć automatyzacji dla tej sesji",
      sessionNotFound: "Nie znaleziono sesji.",
      missingMachineId: "Ta sesja nie ma identyfikatora maszyny.",
      missingResumeKey:
        "Ta sesja nie ma jeszcze wczytanego klucza szyfrowania do wznawiania.",
      createButtonTitle: "Utwórz automatyzację",
    },
  },

  appCrash: {
      saveDiagnostics: "Zapisz diagnostykę",
      diagnosticsSaveFailed: "Nie udało się zapisać diagnostyki. Szczegóły awarii są nadal dostępne. Spróbuj ponownie lub je skopiuj.",
    copyFailed: "Nie udało się skopiować szczegółów awarii. Spróbuj ponownie.",
    discardFailed: "Nie udało się odrzucić zapisanej awarii. Spróbuj ponownie.",
    restartWithoutReport: "Uruchom ponownie bez zapisywania",
    reportSaveFailed: "Nie udało się zapisać szczegółów awarii. Skopiuj je przed ponownym uruchomieniem lub spróbuj zgłosić awarię ponownie.",
    savedReportNotice: "Zapisana awaria jest pokazana poniżej. Sprawdź i edytuj ją przed wysłaniem. Pozostanie na tym urządzeniu do wysłania lub odrzucenia.",
    discardSavedReport: "Odrzuć zapisaną awarię",
    stackTruncated: "Stos skrócony dla tego pola. Pełna awaria pozostaje zapisana na tym urządzeniu.",
    title: "Coś poszło nie tak",
    subtitle:
      "W Happier wystąpił nieoczekiwany błąd. Możesz ponownie uruchomić interfejs aplikacji lub skopiować szczegóły dla pomocy.",
    detailsTitle: "Szczegóły błędu",
    restart: "Uruchom ponownie",
    restartAndReportIssue: "Uruchom ponownie i zgłoś błąd",
    copyDetails: "Kopiuj szczegóły błędu",
  },

  webCryptoGate: {
    title: "Wymagane jest bezpieczne połączenie",
    subtitle:
      "Ta strona wymaga WebCrypto, aby chronić Twoje dane. WebCrypto nie jest dostępne dla tego źródła, ponieważ przeglądarki wymagają bezpiecznego kontekstu.",
    howToFix: "Jak naprawić",
    fixHttps: "Otwórz UI przez HTTPS (zalecane).",
    fixTunnel:
      "Jeśli potrzebujesz dostępu z LAN, użyj tunelu HTTPS lub reverse proxy z TLS.",
    fixLocalhost:
      "Jeśli jesteś na tej samej maszynie, użyj http://localhost (loopback jest traktowany jako bezpieczny).",
    currentOrigin: "Bieżące źródło",
    secureContext: "Bezpieczny kontekst",
    copyDetails: "Kopiuj szczegóły",
    reload: "Odśwież",
  },

  common: {
    // Simple string constants
    add: "Dodaj",
    edit: "Edytuj",
    duplicate: "Duplikuj",
    actions: "Akcje",
    moreActions: "Więcej działań",
    moreActionsHint: "Otwiera menu z dodatkowymi działaniami",
    cancel: "Anuluj",
    primaryModifierBypassWarning: {
        title: 'Ostrzeżenie',
        body: ({ modifier }: { modifier: string }) => `Przytrzymanie ${modifier} podczas klikania tego elementu spowoduje pominięcie potwierdzenia. Wystarczy potwierdzić to raz na tym urządzeniu. Dotyczy to zatrzymywania sesji, usuwania wiadomości oraz natychmiastowego wysyłania wiadomości.`,
        acknowledge: 'Rozumiem',
    },
    close: "Zamknij",
    minimizeWindow: "Minimalizuj okno",
    maximizeWindow: "Maksymalizuj okno",
    restoreWindow: "Przywróć okno",
    closeWindow: "Zamknij okno",
    dismissKeyboard: 'Ukryj klawiaturę',
      open: "Otwórz",
      done: "Gotowe",
      reorder: "Zmień kolejność",
      moveUp: "Przenieś w górę",
      moveDown: "Przenieś w dół",
      authenticate: "Uwierzytelnij",
      save: "Zapisz",
    saveAs: "Zapisz jako",
		    error: "Błąd",
		    success: "Sukces",
		    info: "Informacje",
		    comingSoon: "Wkrótce",
		    ok: "OK",
		    continue: "Kontynuuj",
		    back: "Wstecz",
        previous: "Poprzedni",
        next: "Następny",
	    start: "Rozpocznij",
	    create: "Utwórz",
      rename: "Zmień nazwę",
      remove: "Usuń",
      update: "Aktualizuj",
      commit: "Zatwierdź",
      history: "Historia",
      applied: "Zastosowano",
      signOut: "Wyloguj się",
      keep: "Zachowaj",
      use: "Użyj",
      reset: "Resetuj",
    logout: "Wyloguj",
    yes: "Tak",
    no: "Nie",
    on: "Włączone",
    off: "Wyłączone",
    discard: "Odrzuć",
    discardChanges: "Odrzuć zmiany",
    unsavedChangesWarning: "Masz niezapisane zmiany.",
    keepEditing: "Kontynuuj edycję",
    version: "Wersja",
    details: "Szczegóły",
    copied: "Skopiowano",
    copy: "Kopiuj",
    copyWithLabel: ({ label }: { label: string }) => `Kopiuj ${label}`,
    paste: "Wklej",
    pasteImage: "Wklej obraz",
    expand: "Rozwiń",
    collapse: "Zwiń",
    command: "Polecenie",
    scanning: "Skanowanie...",
    urlPlaceholder: "https://example.com",
    home: "Główna",
    message: "Wiadomość",
    send: "Wyślij",
    attach: "Dołącz",
    addImage: "Dodaj obraz",
    takePhoto: "Zrób zdjęcie",
    addFile: "Dodaj plik",
    linkFile: "Połącz plik",
    files: "Pliki",
    path: "Ścieżka",
    fileViewer: "Przeglądarka plików",
    loading: "Ładowanie...",
    none: "—",
    unavailable: "Niedostępne",
    dialog: "Okno dialogowe",
    retry: "Ponów",
    or: "lub",
    delete: "Usuń",
    deleted: "Usunięto",
    optional: "opcjonalnie",
    noMatches: "Brak dopasowań",
    all: "Wszystko",
    machine: "maszyna",
    clearSearch: "Wyczyść wyszukiwanie",
    refresh: "Odśwież",
    default: "Domyślne",
    enabled: "Włączone",
    disabled: "Wyłączone",
    requestFailed: "Żądanie nie powiodło się.",
  },

  ui: {
    resizableDockedPane: {
      resizeA11y: "Zmień rozmiar panelu",
      resizeHint:
        "Użyj strzałek w lewo i w prawo, aby zmienić rozmiar",
    },
  },

  dropdown: {
    category: {
      general: "Ogólne",
      results: "Wyniki",
    },
    createItem: {
      prefix: "Dodaj",
    },
  },

  profile: {
    userProfile: "Profil użytkownika",
    details: "Szczegóły",
    firstName: "Imię",
      lastName: "Nazwisko",
      username: "Nazwa użytkownika",
      status: "Stan",
    },

  status: {
    connected: "połączono",
    connecting: "łączenie",
    disconnected: "rozłączono",
    error: "błąd",
    online: "w sieci",
    working: "pracuje...",
    workingRetained: "pracuje, oczekiwanie na aktualizacje…",
    keptInAttention: "zatrzymana w sekcji uwagi",
    lastTurnFailed: 'Ostatnia tura nie powiodła się',
    lastTurnFailedBecause: ({ reason }: { reason: string }) => `Ostatnia tura nie powiodła się: ${reason}`,
    failureSignInRequired: 'wymagane logowanie',
    failureUsageLimit: 'osiągnięto limit użycia',
    archiving: "archiwizowanie…",
    backgroundActive: ({ count }: { count: number }) => `${count} działa w tle`,
    activityUnknown: "stan aktywności jest niedostępny",
    readyForReview: "gotowe do przeglądu",
    offline: "poza siecią",
    lastSeen: ({ time }: { time: string }) => `ostatnio widziano ${time}`,
    actionRequired: "wymagana akcja",
    waitingForYourResponse: "Oczekiwanie na odpowiedź",
    permissionRequired: "wymagane uprawnienie",
    activeNow: "Aktywny teraz",
    unknown: "nieznane",
  },

	  connectionStatus: {
	    title: "Połączenie",
	    thisComputerConnectedTo: ({ relay }: { relay: string }) => `Ten komputer jest połączony z ${relay}`,
	    thisComputerRelayConnected: 'Połączono',
	    thisComputerRelayOffline: 'Niedostępny',
	    thisComputerRelayNeedsAttention: 'Wymaga uwagi',
	    thisComputerSetUpFor: ({ relay }: { relay: string }) => `Skonfigurowano dla ${relay}`,
	    labels: {
	      server: "Serwer",
	      socket: "Gniazdo",
	      authenticated: "Uwierzytelniono",
	      lastSync: "Ostatnia synchronizacja",
	      nextRetry: "Następna próba",
	      lastError: "Ostatni błąd",
	      thisComputer: 'Ten komputer',
	    },
	  },

  time: {
    justNow: "teraz",
    minutesAgo: ({ count }: { count: number }) =>
      `${count} ${plural({ count, one: "minuta", few: "minuty", many: "minut" })} temu`,
    hoursAgo: ({ count }: { count: number }) =>
      `${count} ${plural({ count, one: "godzina", few: "godziny", many: "godzin" })} temu`,
    nowShort: "teraz",
    minutesAgoShort: ({ count }: { count: number }) => `${count}m temu`,
    hoursAgoShort: ({ count }: { count: number }) => `${count}g temu`,
    daysAgoShort: ({ count }: { count: number }) => `${count}d temu`,
  },

  commandMenu: {
    empty: 'Brak wyników',
  },

  selectionList: {
    emptyMatch: "Brak dopasowań",
    clearInput: "Wyczyść",
    backTo: ({ label }: { label: string }) => `Powrót do ${label}`,
    dynamicSectionError: "Coś poszło nie tak",
    pathNotFound: "Nie znaleziono ścieżki",
    backShortcut: "wstecz",
  },

  connect: {
    restoreAccount: "Przywróć konto",
    enterSecretKey: "Proszę wprowadzić klucz tajny",
    invalidSecretKey: "Nieprawidłowy klucz tajny. Sprawdź i spróbuj ponownie.",
    enterUrlManually: "Wprowadź URL ręcznie",
    scanComputerQrUnavailableTitle: "Skanowanie QR z komputera niedostępne",
    scanComputerQrUnavailableBody:
      "Ta metoda logowania jest wyłączona na tym serwerze. Użyj poniżej innej opcji, aby odzyskać konto.",
    scanComputerQrInstructions: "Zeskanuj kod QR wyświetlony w Happier na komputerze (Ustawienia → Dodaj telefon).",
    scanComputerQrButton: "Zeskanuj QR, aby się zalogować",
    waitingForApproval: "Oczekiwanie na zatwierdzenie…",
    showQrInstead: "Zamiast tego pokaż kod QR",
    addPhoneQrInstructions: "Zeskanuj ten kod QR w aplikacji mobilnej Happier, aby zalogować się na telefonie.",
    serverUrlNotEmbeddedTitle: "Skonfiguruj serwer na telefonie",
    serverUrlNotEmbeddedBody:
      "Ten kod QR nie może zawierać adresu serwera, ponieważ jest ustawiony na localhost. Na telefonie przejdź do Ustawienia → Serwery i dodaj URL, do którego telefon ma dostęp (LAN IP lub Tailscale), a następnie zeskanuj ponownie.",
    pairingRequestTitle: "Prośba o sparowanie",
    pairingRequestBody: "Sprawdź, czy ten kod zgadza się z tym na telefonie, a następnie zatwierdź.",
    pairingAlreadyRequestedTitle: "Kod już użyty",
    pairingAlreadyRequestedBody:
      "Ten kod QR został już zeskanowany na innym telefonie. Poproś komputer o wygenerowanie nowego.",
    deviceLabel: "Urządzenie",
    confirmCodeLabel: "Kod potwierdzenia",
    approveButton: "Zatwierdź",
    generateNewQrCode: "Wygeneruj nowy kod QR",
    pairingQrExpired: "Ten kod QR wygasł. Wygeneruj nowy.",
    openMachine: "Otwórz maszynę",
    terminalUrlPlaceholder: "happier://terminal?...",
    accountUrlPlaceholder: "happier:///account?...",
    restoreQrInstructions:
      "Na urządzeniu, na którym jesteś już zalogowany(-a), przejdź do Ustawienia → Konto i zeskanuj ten kod QR.",
    externalAuthVerifiedTitle: ({ provider }: { provider: string }) =>
      `${provider} zweryfikowano`,
    externalAuthVerifiedBody: ({ provider }: { provider: string }) =>
      `Znaleźliśmy istniejące konto Happier powiązane z ${provider}. Aby dokończyć logowanie na tym urządzeniu, przywróć klucz konta za pomocą kodu QR lub klucza tajnego.`,
    restoreWithSecretKeyInstead: "Przywróć za pomocą klucza tajnego",
    restoreWithSecretKeyDescription:
      "Wpisz swój klucz tajny, aby odzyskać dostęp do konta.",
    lostAccessLink: "Brak dostępu?",
    lostAccessTitle: "Straciłeś dostęp do konta?",
    lostAccessBody:
      "Jeśli nie masz już żadnego urządzenia połączonego z tym kontem i zgubiłeś klucz tajny, możesz zresetować konto przez dostawcę tożsamości. Utworzy to nowe konto Happier. Nie da się odzyskać starej zaszyfrowanej historii.",
    lostAccessContinue: ({ provider }: { provider: string }) =>
      `Kontynuuj z ${provider}`,
    lostAccessConfirmTitle: "Zresetować konto?",
    lostAccessConfirmBody:
      "Zostanie utworzone nowe konto i ponownie powiązana tożsamość. Nie da się odzyskać starej zaszyfrowanej historii.",
    lostAccessConfirmButton: "Zresetuj i kontynuuj",
    secretKeyPlaceholder: "XXXXX-XXXXX-XXXXX...",
    linkNewDeviceTitle: "Połącz nowe urządzenie",
    linkNewDeviceSubtitle: "Zeskanuj kod QR wyświetlony na nowym urządzeniu, aby połączyć go z tym kontem",
    pairingConnectionWarningTitle: "Brak połączenia z serwerem",
    pairingConnectionWarningBody: "Parowanie wymaga dostępnego serwera. Sprawdź połączenie lub zeskanuj kod innego serwera.",
    linkNewDeviceQrInstructions: "Otwórz Happier na nowym urządzeniu i wyświetl kod QR",
    scanQrCodeOnDevice: "Zeskanuj kod QR",
    unsupported: {
      connectTitle: ({ name }: { name: string }) => `Połącz ${name}`,
      runCommandInTerminal: "Uruchom poniższe polecenie w terminalu:",
      runCommandInTerminalWithCommand: ({ command }: { command: string }) =>
        `Uruchom poniższe polecenie w terminalu:\n\n${command}`,
      command: ({ name }: { name: string }) => `happier connect ${name}`,
    },
  },

  bugReports: {
    reportSession: "Zgłoś problem z tą sesją",
    sessionPickerTitle: "Powiązana sesja",
    sessionPickerSubtitle: "Wybierz sesję, której dotyczy to zgłoszenie.",
    sessionPickerSearchPlaceholder: "Szukaj sesji",
    sessionPickerNoResults: "Brak pasujących sesji",
    noRelatedSession: "Brak powiązanej sesji",
    composer: {
      scopeChanged: "Wybrane konto się zmieniło. Wybierz sesję ponownie przed dołączeniem danych diagnostycznych.",
      addMoreDetails: "Dodaj więcej szczegółów (opcjonalnie)",
      technicalInformation: "Informacje techniczne",
      relatedSession: "Powiązana sesja (opcjonalnie)",
      chooseSession: "Wybierz sesję",
      changeSession: "Zmień sesję",
      removeSession: "Usuń sesję",
      selectedSession: "Wybrano sesję",
      logOptions: {
        daemonTitle: "Logi aplikacji i demona",
        daemonDetail: "Aktywność aplikacji i logi połączenia z wybranego komputera i serwera.",
        sessionTitle: "Logi sesji Happier",
        sessionDetail: "Aktywność sesji, która pomaga nam zbadać ten problem.",
        providerTitle: "Transkrypcja dostawcy",
        providerDetail: "Transkrypcja sesji dostawcy, gdy jest potrzebna.",
        technicalOnly: "Tylko informacje techniczne",
        technicalOnlyDetail: "Nie dołączaj żadnych surowych logów do tego zgłoszenia.",
      },
      collection: {
        collected: "Dołączono",
        unavailable: "Niedostępne",
        disabled: "Nie dołączono",
        unsupported: "Zaktualizuj CLI, aby dołączyć te logi",
        skipped: "Pominięto",
        error: "Nie udało się zebrać",
      },
      alerts: {
        previewUnavailableTitle: "Podgląd niedostępny",
        previewUnavailableBody:
          "Nie udało się zbudować podglądu diagnostyki.",
        submittedTitle: "Zgłoszenie błędu wysłane",
        submittedExistingIssueBody: ({
          issueNumber,
          reportId,
        }: {
          issueNumber: number;
          reportId: string;
        }) =>
          `Dodano komentarz do issue #${issueNumber}.\n\nID raportu: ${reportId}`,
        submittedNewIssueBody: ({
          issueNumber,
          reportId,
        }: {
          issueNumber: number;
          reportId: string;
        }) => `Utworzono issue #${issueNumber}.\n\nID raportu: ${reportId}`,
        submitFailedTitle: "Wysłanie nie powiodło się",
        submitFailedFallbackMessage: "Nie udało się wysłać tego zgłoszenia.",
        submitFailedBody: ({ message }: { message: string }) =>
          `${message}\n\nCzy chcesz zamiast tego otworzyć wstępnie wypełnione issue na GitHubie?`,
        openFallbackIssueButton: "Otwórz zapasowe issue",
      },
      diagnostics: {
        title: "Diagnostyka",
        subtitle: "Wybierz, co dołączyć, i podejrzyj przed wysłaniem.",
        includeTitle: "Dołącz diagnostykę",
        includeSubtitle:
          "Dołącz zanonimizowane artefakty debugowania, aby przyspieszyć diagnozę.",
        disabledByServerSuffix: " (wyłączone przez serwer)",
        pasteDoctorJson: {
          title: "CLI doctor JSON (opcjonalnie)",
          subtitle:
            "Jeśli Twoja maszyna jest nieosiągalna z UI, uruchom `happier doctor --json` na komputerze i wklej tutaj.",
          placeholder: '{ "capturedAt": "...", ... }',
          invalid: ({ error }: { error: string }) => `Nieprawidłowy doctor JSON: ${error}`,
          valid: "Doctor JSON wygląda poprawnie i zostanie dołączony do zgłoszenia.",
        },
        previewButton: "Podgląd diagnostyki",
        preview: {
          title: "Podgląd diagnostyki",
          helper:
            "Te artefakty zostaną przesłane wraz ze zgłoszeniem (zsanityzowane i z limitem rozmiaru). Stuknij element, aby wyświetlić pełną zawartość.",
          empty: "Żadne artefakty diagnostyczne nie zostaną wysłane.",
          openArtifactA11y: ({ filename }: { filename: string }) =>
            `Otwórz ${filename}`,
        },
        kinds: {
          app: {
            title: "Diagnostyka aplikacji",
            detail:
              "Logi konsoli aplikacji, ostatnie działania użytkownika i podsumowanie sesji.",
          },
          daemon: {
            title: "Diagnostyka demona",
            detail:
              "Podsumowanie demona i ostatnie logi demona z wybranych maszyn.",
          },
          stackService: {
            title: "Diagnostyka usługi Stack",
            detail:
              "Kontekst stacka i ostatnie logi stacka (jeśli dostępne).",
          },
          server: {
            title: "Diagnostyka serwera",
            detail: "Zrzut serwera dla aktualnie aktywnego serwera.",
          },
        },
      },
      issueDetails: {
        title: "Opisz problem",
        subtitle: "Na początek wystarczą tytuł i krótki opis.",
        titleLabel: "Tytuł (wymagane)",
        titlePlaceholder: "Krótki tytuł",
        githubUsernameLabel: "Nazwa użytkownika GitHub (opcjonalnie)",
        githubUsernamePlaceholder:
          "Używana jako kontakt w treści zgłoszenia",
        summaryLabel: "Co się stało? (wymagane)",
        summaryPlaceholder: "Opowiedz nam, co poszło nie tak.",
        currentBehaviorLabel: "Aktualne zachowanie (opcjonalnie)",
        currentBehaviorPlaceholder: "Co faktycznie się dzieje?",
        expectedBehaviorLabel: "Oczekiwane zachowanie (opcjonalnie)",
        expectedBehaviorPlaceholder: "Co powinno się dziać zamiast tego?",
        reproductionStepsLabel: "Kroki odtworzenia (opcjonalnie)",
        reproductionStepsPlaceholder:
          "1. Otwórz Happier\n2. Uruchom sesję\n3. ...",
        whatChangedLabel: "Co ostatnio się zmieniło (opcjonalnie)",
        whatChangedPlaceholder:
          "Aktualizacje, zmiany konfiguracji, nowe kroki konfiguracji...",
      },
      similarIssues: {
        title: "Możliwe duplikaty",
        subtitle:
          "Jeśli jedna z tych pozycji pasuje, możesz dodać swój raport jako komentarz zamiast otwierać nowy issue.",
        searching: "Wyszukiwanie issue…",
        selectedTitle: ({ number }: { number: number }) => `Używasz issue #${number}`,
        selectedSubtitle: "Dotknij, aby wrócić do tworzenia nowego issue.",
        useIssueA11y: ({ number }: { number: number }) => `Użyj issue #${number}`,
        issueState: {
          open: "Otwarte issue",
          closed: "Zamknięte issue",
        },
      },
      frequencySeverity: {
        title: "Częstotliwość i ważność",
        frequencyLabel: "Częstotliwość",
        severityLabel: "Ważność",
        frequency: {
          always: "Zawsze",
          often: "Często",
          sometimes: "Czasami",
          once: "Raz",
        },
        severity: {
          blocker: "Blokujące",
          high: "Wysoka",
          medium: "Średnia",
          low: "Niska",
        },
      },
      environment: {
        title: "Środowisko (edytowalne)",
        appVersionLabel: "Wersja aplikacji",
        platformLabel: "Platforma",
        osVersionLabel: "Wersja systemu",
        deviceModelLabel: "Model urządzenia",
        serverUrlLabel: "URL serwera",
        serverVersionLabel: "Wersja serwera (opcjonalnie)",
        deploymentTypeLabel: "Typ wdrożenia",
        deploymentType: {
          cloud: "Chmura",
          selfHosted: "Własny hosting",
          enterprise: "Korporacyjne",
        },
      },
      consent: {
        title: "Przed wysłaniem",
        understandTitle: "Udostępnij to zgłoszenie i wybrane dane diagnostyczne",
        understandSubtitle: "Treść zgłoszenia jest publiczna. Załączniki diagnostyczne są wysyłane prywatnie do opiekunów Happier. Logi sesji mogą zawierać fragmenty rozmów.",
      },
      submit: {
        requiredFieldsHint:
          "Uzupełnij wymagane pola, aby włączyć wysyłanie.",
        submitting: "Wysyłanie zgłoszenia…",
        addToIssue: ({ number }: { number: number }) =>
          `Dodaj do issue #${number}`,
        submitNew: "Wyślij zgłoszenie błędu",
      },
    },
  },

  memorySearchSettings: {
    disabled: {
      footer:
        "Włącz wyszukiwanie pamięci w Funkcjach, aby skonfigurować lokalne indeksowanie.",
      title: "Wyszukiwanie pamięci jest wyłączone",
      subtitle: "Otwórz Ustawienia → Funkcje, aby włączyć memory.search",
      openFeatureSettings: "Otwórz ustawienia funkcji",
      alertTitle: "Wyszukiwanie pamięci jest wyłączone",
      alertBody: "Włącz memory.search w Ustawienia → Funkcje.",
    },
    enabled: {
      title: "Włączone",
      subtitle: "Buduj i utrzymuj lokalny indeks na tej maszynie",
      footer:
        "Gdy włączone, Happier buduje lokalny indeks na urządzeniu na podstawie odszyfrowanych transkryptów, aby wspierać szybkie wyszukiwanie i przypominanie.",
    },
    budgets: {
      groupTitle: "Limit dysku",
      groupFooter:
        "Ogranicza ilość miejsca na dysku, jaką może użyć lokalny indeks pamięci (usuwanie w trybie best-effort).",
      mbLabel: ({ mb }: { mb: number }) => `${mb} MB`,
      lightTitle: "Limit indeksu Light",
      lightPromptTitle: "Limit indeksu Light",
      lightPromptBody:
        "Maks. MB dla indeksu Light (shardy podsumowań) na maszynie.",
      deepTitle: "Limit indeksu Deep",
      deepPromptTitle: "Limit indeksu Deep",
      deepPromptBody: "Maks. MB dla indeksu Deep (chunków) na maszynie.",
    },
    privacy: {
      groupTitle: "Prywatność",
      groupFooter:
        "Usuwa lokalne indeksy pochodne i cache modeli po wyłączeniu wyszukiwania w pamięci.",
      deleteOnDisableTitle: "Usuń przy wyłączeniu",
      deleteOnDisableSubtitle:
        "Usuwa lokalne indeksy i cache, gdy wyszukiwanie w pamięci jest wyłączone",
    },
    screen: {
      machineLabel: ({ machine }: { machine: string }) => `Maszyna: ${machine}`,
      searchPlaceholder: "Wyszukaj w pamięci",
      enableLocalSearch: "Włącz lokalne wyszukiwanie pamięci",
      emptyResults: "Brak jeszcze wyników pamięci",
    },
        status: {
            title: "Stan lokalnego indeksu",
            diskUsageTitle: "Użycie dysku",
            disabled: "Lokalne wyszukiwanie pamięci jest wyłączone na tej maszynie",
            empty: "Lokalne wyszukiwanie pamięci jest włączone, ale nie zaindeksowano jeszcze treści do wyszukiwania",
            indexing: "Lokalne wyszukiwanie pamięci indeksuje treść transkrypcji",
            waiting: "Lokalne wyszukiwanie pamięci czeka na następne uruchomienie indeksowania",
            error: "Lokalne wyszukiwanie pamięci wymaga uwagi",
            readyLight: "Lekki indeks gotowy na tej maszynie",
            readyDeep: "Głęboki indeks gotowy na tej maszynie",
            unavailableLight: "Lekki indeks nie jest jeszcze gotowy na tej maszynie",
            unavailableDeep: "Głęboki indeks nie jest jeszcze gotowy na tej maszynie",
            diskUsage: ({ lightMb, deepMb }: { lightMb: number; deepMb: number }) => `Light ${lightMb} MB · Deep ${deepMb} MB`,
            diskUsageFormatted: ({ light, deep }: { light: string; deep: string }) => `Light ${light} · Deep ${deep}`,
            diskUsageUnavailable: "Użycie dysku niedostępne",
            ...memoryEmbeddingsTranslationExtension.status,
        },
    machine: {
      title: "Maszyna",
      changeTitle: "Zmień maszynę",
      noMachine: "Brak maszyny",
    },
    indexMode: {
      title: "Tryb indeksu",
      footer:
        "Tryb lekki przechowuje małe fragmenty podsumowań. Tryb głęboki może znaleźć więcej, ale zużywa więcej dysku.",
      triggerTitle: "Tryb",
      options: {
        lightTitle: "Lekki (zalecane)",
        lightSubtitle: "Tylko fragmenty podsumowań",
        deepTitle: "Głęboki",
        deepSubtitle: "Indeksuj fragmenty wiadomości lokalnie",
      },
    },
    backfill: {
      title: "Uzupełnianie",
      footer:
        "Określa, ile historii jest indeksowane przy włączaniu lokalnej pamięci.",
      triggerTitle: "Polityka",
      options: {
        newOnlyTitle: "Tylko nowe (zalecane)",
        newOnlySubtitle: "Indeksuj tylko treści utworzone po włączeniu",
        last30DaysTitle: "Ostatnie 30 dni",
        last30DaysSubtitle: "Uzupełnij ostatnie sesje",
        allHistoryTitle: "Cała historia",
        allHistorySubtitle: "Uzupełnij wszystko (może potrwać)",
      },
    },
    indexContents: {
      groupTitle: "Zawartość indeksu",
      title: "Treści do wyszukiwania",
      subtitle: ({ sessions, lightShards, deepChunks }: { sessions: number; lightShards: number; deepChunks: number }) =>
        `${sessions} sesje · ${lightShards} lekkie fragmenty · ${deepChunks} głębokie fragmenty`,
    },
    queue: {
      groupTitle: "Uzupełnianie i kolejka",
      title: "Kolejka indeksowania",
      subtitle: ({ selected, queued, indexing, indexed, empty, failed, waiting }: { selected: number; queued: number; indexing: number; indexed: number; empty: number; failed: number; waiting: number }) =>
        `${selected} wybrano · ${queued} w kolejce · ${indexing} indeksowanie · ${indexed} zindeksowano · ${empty} puste · ${failed} nieudane · ${waiting} oczekujące`,
      workerPhase: ({ phase }: { phase: string }) => `Bieżąca faza: ${phase}`,
    },
    lastRun: {
      groupTitle: "Ostatnie indeksowanie",
      title: "Ostatnie uruchomienie",
      subtitle: ({ considered, processed, semanticRows, failures }: { considered: number; processed: number; semanticRows: number; failures: number }) =>
        `${considered} rozważono · ${processed} przetworzono · ${semanticRows} wiersze semantyczne · ${failures} niepowodzenia`,
    },
    coverage: {
      title: "Zakres treści",
      footer: "Określa, która semantyczna treść transkrypcji jest indeksowana w wybranych sesjach.",
      triggerTitle: "Zakres",
      options: {
        fullTitle: "Cała wybrana historia",
        fullSubtitle: "Indeksuj każdą wybraną wiadomość użytkownika i asystenta",
        latestMessagesTitle: "Najnowsze wiadomości",
        latestMessagesSubtitle: "Indeksuj ograniczoną liczbę ostatnich wiadomości semantycznych na sesję",
        latestDaysTitle: "Ostatnie dni",
        latestDaysSubtitle: "Indeksuj wiadomości semantyczne z ostatniego zakresu dni",
        sinceEnabledTitle: "Od włączenia",
        sinceEnabledSubtitle: "Indeksuj treści utworzone po włączeniu lokalnej pamięci",
      },
    },
    contentPolicy: {
      title: "Indeksowana treść",
      footer: "Wiadomości użytkownika i asystenta są domyślnie indeksowane. Wrażliwe szczegóły dostawcy pozostają wyłączone, chyba że je wyraźnie włączysz.",
      userMessagesTitle: "Wiadomości użytkownika",
      userMessagesSubtitle: "Uwzględniaj prompty i odpowiedzi napisane przez Ciebie",
      assistantMessagesTitle: "Wiadomości asystenta",
      assistantMessagesSubtitle: "Uwzględniaj końcowe odpowiedzi asystenta",
      reasoningTitle: "Rozumowanie",
      reasoningSubtitle: "Uwzględniaj podsumowania rozumowania tylko wtedy, gdy daemon je obsługuje",
      toolSummariesTitle: "Podsumowania narzędzi",
      toolSummariesSubtitle: "Uwzględniaj oczyszczone podsumowania aktywności narzędzi",
      toolOutputsTitle: "Surowe wyjścia narzędzi",
      toolOutputsSubtitle: "Pozostaw wyłączone, chyba że celowo chcesz, aby lokalne indeksy zawierały surowy tekst wyjścia narzędzi",
    },
    hints: {
      title: "Generowanie wskazówek pamięci",
      footer:
        "Kontroluje, jak generowane są fragmenty podsumowań dla lekkiego wyszukiwania pamięci.",
      backend: {
        title: "Backend streszczacza",
        promptTitle: "Backend streszczacza",
        promptBody:
          "Wpisz id backendu dla execution-run (np. claude, codex).",
      },
      model: {
        title: "Model streszczacza",
        promptTitle: "Model streszczacza",
        promptBody: "Wpisz id modelu przekazywane do backendu.",
      },
      permissions: {
        triggerTitle: "Uprawnienia streszczacza",
        options: {
          noToolsTitle: "Brak narzędzi (zalecane)",
          noToolsSubtitle: "Tylko streszczanie tekstu",
          readOnlyTitle: "Tylko odczyt",
          readOnlySubtitle:
            "Zezwól na narzędzia niemodyfikujące, jeśli są obsługiwane",
        },
      },
    },
    embeddings: {
      modelTitle: "Model embeddings",
      promptBody: "Wpisz identyfikator lokalnego modelu transformers.",
      modelPlaceholder: "Xenova/all-MiniLM-L6-v2",
      ...memoryEmbeddingsTranslationExtension.embeddings,
    },
    },

      subAgentGuidance: {
        ruleEditor: {
        header: {
          newRule: "Nowa reguła",
          editRule: "Edytuj regułę",
        },
        enabled: {
          title: "Włączone",
        },
        enabledState: {
          enabled: "Włączone",
          disabled: "Wyłączone",
        },
        common: {
          noPreference: "Bez preferencji",
        },
        titleField: {
          label: "Tytuł (opcjonalnie)",
          placeholder: "np. prace nad UI",
        },
        descriptionField: {
          label: "Kiedy agent powinien delegować?",
          placeholder: "Opisz, kiedy/jak delegować…",
        },
        backendPicker: {
          title: "Preferowany backend (opcjonalnie)",
          searchPlaceholder: "Szukaj backendów",
          noPreference: {
            subtitle: "Pozwól agentowi wybrać backend.",
          },
        },
        modelPicker: {
          title: "Preferowany model (opcjonalnie)",
          searchPlaceholder: "Szukaj modeli",
          noPreference: {
            subtitle: "Pozwól backendowi wybrać domyślny model.",
          },
        },
        intent: {
          title: "Sugerowana intencja (opcjonalnie)",
          noPreference: {
            subtitle: "Pozwól agentowi zdecydować o intencji.",
          },
          options: {
            review: {
              title: "Przegląd",
              subtitle: "Przegląd kodu / ustalenia.",
            },
            plan: {
              title: "Planowanie",
              subtitle: "Planowanie / architektura.",
            },
            delegate: {
              title: "Deleguj",
              subtitle: "Delegowanie / wykonanie.",
            },
          },
        },
          exampleToolCalls: {
            label: "Przykładowe wywołania narzędzi (opcjonalnie, po jednym na linię)",
            placeholder: "np. execution.run.start …",
          },
        },
        settings: {
          groupTitle: "Subagenci",
          disabled: {
            footer:
              "Execution runs są wyłączone. Włącz Execution Runs w Ustawienia → Funkcje, aby używać wskazówek delegowania.",
            enableExecutionRuns: {
              title: "Włącz Execution Runs",
              subtitle: "Otwórz ustawienia Funkcji",
            },
          },
          footer:
            "Reguły są dopisywane do promptu systemowego, aby główny agent wiedział, kiedy i jak wolisz uruchamiać runy subagenta.",
          overview: {
            groupTitle: "Przegląd",
            footer:
              "Użyj tej strony, aby skonfigurować wskazówki dla subagentów i przejść do powiązanych ustawień dostawcy, backendu i sesji.",
            explainerTitle: "Co kontroluje ta strona",
            explainerSubtitle:
              "Wskazówki delegowania dla subagentów oraz linki do ustawień subagentów specyficznych dla dostawców.",
            happierStatusTitle: "Subagenci",
            happierStatusEnabledSubtitle:
              "Włączone. Możesz uruchamiać subagentów z obsługiwanych sesji.",
            happierStatusDisabledSubtitle:
              "Wyłączone. Otwórz ustawienia Funkcje, aby włączyć subagentów.",
          },
          related: {
            groupTitle: "Powiązane ustawienia",
            footer:
              "Uruchamianie i kontrola subagentów zależą także od zachowania sesji, dostawców i skonfigurowanych backendów.",
            sessionTitle: "Zachowanie sesji",
            sessionSubtitle:
              "Wysyłanie wiadomości, sterowanie zajętością i zachowanie odtwarzania/wznawiania.",
            providersTitle: "Dostawcy",
            providersSubtitle:
              "Uwierzytelnianie, środowisko uruchomieniowe i ustawienia agentów specyficzne dla dostawcy.",
            backendsTitle: "Katalog ACP",
            backendsSubtitle: "Skonfigurowane backendy i niestandardowe cele uruchamiania.",
          },
          enableInjection: {
            title: "Instrukcje uruchomień Happier",
            subtitle: "Wyłączenie usuwa routing z priorytetem natywnym i mechanikę uruchomień Happier z promptów systemowych agentów kodujących.",
          },
          notifyParentOnCompletion: { title: 'Powiadom agenta nadrzędnego po zakończeniu', subtitle: 'Wysyła do agenta nadrzędnego ustrukturyzowane zdarzenie zakończenia.' },
          characterBudget: {
            title: "Limit reguł niestandardowych",
            subtitle: ({ value }: { value: string }) => `${value} znaków`,
            promptTitle: "Limit reguł niestandardowych",
            promptBody:
              "Maksymalna liczba znaków dla niestandardowych reguł uruchamiania w prompcie systemowym.",
          },
          rules: {
            groupTitle: "Reguły wskazówek",
            footerEnabled:
              "Stuknij regułę, aby edytować. Agent używa ich jako wskazówek delegowania.",
            footerDisabled: "Włącz wstrzykiwanie, aby aktywować reguły.",
            emptyTitle: "Brak reguł",
            emptySubtitle: "Dodaj regułę, aby ukierunkować delegowanie.",
            addRuleTitle: "Dodaj regułę",
            addRuleSubtitle: "Utwórz nową regułę wskazówek",
            untitled: "Bez tytułu",
            descriptionFallback: "Opisz, kiedy delegować.",
            tapToEdit: "Stuknij, aby edytować",
            meta: {
              target: ({ value }: { value: string }) => `Cel: ${value}`,
              model: ({ value }: { value: string }) => `Model: ${value}`,
              intent: ({ value }: { value: string }) => `Intencja: ${value}`,
            },
          },
          preview: {
            title: "Podgląd",
            footer:
              "To jest (skrócony) tekst dopisywany do promptu systemowego.",
            systemPromptLabel: "Prompt systemowy (dodane)",
          },
          providers: {
            claude: {
              title: "Agenci zespołu Claude",
              footer: "Zachowanie subagentów specyficzne dla dostawcy pozostaje własnością ekranu ustawień dostawcy.",
              openTitle: "Opcje subagentów Claude",
              openSubtitle: "Zarządzaj Agent Teams i innymi zachowaniami subagentów specyficznymi dla Claude.",
            },
          },
        },
      },

        settings: {
          title: "Ustawienia",

          // Main settings hub category groups
      profileAndAccount: 'Profil i konto',
      aiAndAgents: 'AI i agenci',
      sessionsBehavior: 'Sesje i zachowanie',
      general: 'Ogólne',
      filesAndSourceControl: 'Pliki i kontrola źródeł',
      system: 'Systemowe',

          // Renamed / promoted items
      sessions: 'Sesje',
      transcript: 'Transkrypt',
      transcriptSubtitle: 'Myślenie, renderowanie narzędzi i wyświetlanie kodu',
      permissions: 'Uprawnienia',
      permissionsSubtitle: 'Tryb uprawnień i zachowanie zatwierdzeń',
      filesSourceControl: 'Pliki i kontrola źródeł',
      filesSourceControlSubtitle: 'Edytor, diffy i integracja z kontrolą źródeł',
      workspaces: 'Obszary robocze',
      workspacesSubtitle: 'Zarządzaj powiązanymi obszarami roboczymi, lokalizacjami i checkoutami',

          connectedAccounts: "Połączone konta",
        connectedAccountsDisabled: "Połączone usługi są wyłączone.",
    connectAccount: "Połącz konto",
    github: "GitHub",
    machines: "Maszyny",
    features: "Funkcje",
    social: "Społeczność",
    account: "Konto",
    accountSubtitle: "Zarządzaj szczegółami konta",
    addYourPhone: "Dodaj telefon",
    addYourPhoneSubtitle: "Pokaż kod QR, aby zalogować się na telefonie",
    addMachine: "Dodaj maszynę",
    machineSetupCurrentMachineTitle: "Ten komputer",
    machineSetupCurrentMachineSubtitle: "Uruchom Happier bezpośrednio na tym urządzeniu",
    machineSetupAdoptExistingTitle: "Użyj istniejącej instalacji",
    machineSetupAdoptExistingSubtitle: "Wykorzystaj istniejącą konfigurację demona/usługi na tym komputerze",
    machineSetupAdoptExistingProgressTitle: "Sprawdzanie istniejącej instalacji",
    machineSetupAdoptExistingNotReady: "Nie znaleziono gotowej instalacji. Uruchom konfigurację na tym komputerze.",
    machineSetupSshMachineTitle: "Zdalna maszyna przez SSH",
    machineSetupSshMachineSubtitle: "Połącz przez SSH komputer deweloperski, VM lub serwer",
    machineSetupStagesTitle: "Co się stanie",
    machineSetupStageConnect: "Połącz i zweryfikuj dostęp",
    machineSetupStageInstall: "Zainstaluj Happier i sparuj maszynę",
    machineSetupStageFinish: "Dokończ konfigurację we wbudowanym terminalu",
    machineSetupComingSoon: "Konfiguracja maszyny już wkrótce.",
    machineSetupTaskWaitingForInput: "Oczekiwanie na dane wejściowe",
    machineSetupRemoteSshTargetLabel: "Cel SSH",
    machineSetupRemoteSshAgentAuthLabel: "Użyj agenta SSH",
    machineSetupRemoteSshKeyFileAuthLabel: "Użyj pliku tożsamości",
    machineSetupRemoteSshIdentityFileLabel: "Ścieżka pliku tożsamości",
    machineSetupRemoteRelayRuntimeLabel: "Zainstaluj też Relay Runtime na zdalnej maszynie",
    machineSetupRemoteRelayRuntimeTitle: "Zdalny Relay Runtime",
    machineSetupRemoteRelayRuntimeReadyTitle: "Gotowe na zdalnej maszynie",
    machineSetupRemoteRelayRuntimeReadySubtitle: "Relay Runtime został zainstalowany podczas konfiguracji SSH. W kolejnych krokach sieciowych na tej maszynie użyj zdalnego adresu URL Relay.",
    machineSetupRemoteRelayRuntimeUrlTitle: "Zdalny adres URL Relay",
    machineSetupRemoteRelayKeepCurrentTitle: "Zachowaj bieżący Relay",
    machineSetupRemoteRelayKeepCurrentSubtitle: "Zapisz ten adres URL Relay bez przełączania.",
    machineSetupRemoteRelaySwitchTitle: "Przełącz na ten Relay",
    machineSetupRemoteRelaySwitchSubtitle: "Przełącz teraz i kontynuuj konfigurację z nowym Relay.",
    machineSetupRemoteRelaySwitchConfirmTitle: "Przełączyć Relay?",
    machineSetupRemoteRelaySwitchConfirmBody: ({ relayUrl }: { relayUrl: string }) =>
      `Przełączyć Happier na ${relayUrl} i kontynuować konfigurację?`,
    machineSetupRemotePromptTrustAction: "Zaufaj kluczowi hosta",
    machineSetupRemotePromptReplaceAction: "Zastąp zapisany klucz",
    machineSetupRemotePromptApproveAction: "Zatwierdź parowanie",
    localRelayRuntime: {
      title: 'Lokalny Relay Runtime',
      statusTitle: 'Stan',
      statusChecking: 'Sprawdzanie lokalnego Relay Runtime',
      statusNotInstalled: 'Jeszcze nie zainstalowano na tym komputerze',
      statusStopped: 'Zainstalowany, ale obecnie nie działa',
      statusRunningHealthy: 'Działa i odpowiada normalnie',
      statusRunningNeedsAttention: 'Działa, ale kontrola stanu wymaga uwagi',
      versionTitle: 'Zainstalowana wersja',
      relayUrlTitle: 'Lokalny adres URL Relay',
      installOrUpdateAction: 'Zainstaluj lub zaktualizuj Relay Runtime',
      startAction: 'Uruchom Relay Runtime',
      stopAction: 'Zatrzymaj Relay Runtime',
      refreshAction: 'Odśwież stan Relay',
      footer: 'Zarządzaj samodzielnie hostowanym Relay działającym na tym komputerze, zanim połączysz inne urządzenia.',
      progressTitle: 'Aktualizowanie lokalnego Relay Runtime',
      progressStepInspect: 'Sprawdź lokalny Relay Runtime',
      progressStepHealth: 'Sprawdź stan Relay',
      progressStepInstall: 'Zainstaluj Relay Runtime',
      progressStepStart: 'Uruchom Relay Runtime',
      progressStepStop: 'Zatrzymaj Relay Runtime',
    },
    localTailscale: {
      title: 'Prywatny dostęp z Tailscale',
      statusTitle: 'Stan',
      statusUnavailable: 'Najpierw uruchom lokalny Relay Runtime',
      statusIdle: 'Jeszcze nie włączono',
      statusWorking: 'Konfigurowanie bezpiecznego prywatnego dostępu',
      statusReady: 'Gotowe do użycia z innych urządzeń tailnet',
      statusInstallRequired: 'Zainstaluj Tailscale, aby kontynuować',
      statusLoginRequired: 'Zaloguj się do Tailscale, aby kontynuować',
      statusNeedsApproval: 'Oczekiwanie na zatwierdzenie Tailscale',
      shareableUrlTitle: 'Udostępnialny prywatny adres URL',
      approvalTitle: 'Wymagane zatwierdzenie',
      approvalSubtitle: 'Dokończ proces zatwierdzania w Tailscale i wróć tutaj.',
      installTitle: 'Wymagana instalacja',
      installSubtitle: 'Zainstaluj Tailscale, a potem wróć tutaj.',
      loginTitle: 'Wymagane logowanie',
      loginSubtitle: 'Dokończ logowanie do Tailscale, a potem wróć tutaj.',
      enableAction: 'Włącz prywatny dostęp z Tailscale',
      refreshAction: 'Sprawdź ponownie prywatny dostęp',
      openApprovalAction: 'Otwórz zatwierdzanie Tailscale',
      openInstallAction: 'Otwórz pobieranie Tailscale',
      openLoginAction: 'Otwórz logowanie Tailscale',
      footer: 'To utrzymuje dostęp wyłącznie w tailnecie. Twój telefon lub inny komputer również muszą dołączyć do tego samego tailnetu.',
      progressTitle: 'Konfigurowanie bezpiecznego dostępu Tailscale',
      progressStepDetect: 'Sprawdź dostępność Tailscale',
      progressStepInstall: 'Zainstaluj Tailscale',
      progressStepLogin: 'Zaloguj się do Tailscale',
      progressStepServeEnable: 'Włącz prywatny dostęp do Relay',
      progressStepVerifyUrl: 'Sprawdź udostępnialny adres URL',
    },
    systemTaskStepPrepare: "Przygotuj zadanie",
    systemTaskStepInstallRuntime: "Zainstaluj środowisko uruchomieniowe",
    systemTaskStepFinish: "Zakończ konfigurację",
    systemTaskCurrentStepLabel: "Bieżący krok",
    systemTaskLatestUpdateLabel: "Najnowsza aktualizacja",
    systemTaskBridgeUnavailable: "Zadania systemowe nie są jeszcze dostępne w tej kompilacji.",
    desktopSetupHelperMissing: "Happier Desktop nie może znaleźć dołączonego narzędzia konfiguracji (hsetup). Otwórz zainstalowaną aplikację. Jeśli problem nie ustąpi, uruchom ponownie oficjalny instalator.",
    systemTaskStartFailed: "Nie udało się uruchomić zadania systemowego.",
    appearance: "Wygląd",
    appearanceSubtitle: "Dostosuj wygląd aplikacji",
      voiceAssistant: "Asystent głosowy",
      voiceAssistantSubtitle: "Konfiguruj preferencje interakcji głosowej",
      memorySearch: "Lokalne wyszukiwanie pamięci",
      memorySearchSubtitle: "Szukaj w poprzednich rozmowach (lokalnie na urządzeniu)",
      notifications: "Powiadomienia",
      notificationsSubtitle: "Preferencje powiadomień push",
      attachments: "Załączniki",
      attachmentsSubtitle: "Ustawienia przesyłania plików",
      sourceControl: "Kontrola wersji",
      sourceControlSubtitle: "Strategia commitów i zachowanie backendu",
      automations: "Automatyzacje",
      automationsSubtitle: "Zarządzaj zaplanowanymi sesjami i cyklicznymi uruchomieniami",
      executionRunsSubtitle: "Execution runs na wielu maszynach",
      connectedServices: "Połączone usługi",
      connectedServicesSubtitle: "Subskrypcje Claude/Codex i profile OAuth",
      channelBridges: "Mosty kanałów",
      channelBridgesSubtitle: "Łącz zewnętrzne czaty (Telegram) z sesjami",
      featuresTitle: "Funkcje",
      featuresSubtitle: "Włącz lub wyłącz funkcje aplikacji",
      pets: "Zwierzaki",
      petsSubtitle: "Wybierz Blink i zwierzaki towarzyszące na urządzeniu",
    developer: "Deweloper",
    developerTools: "Narzędzia deweloperskie",
    about: "O aplikacji",
    actionsSettingsAboutSubtitle:
      "Włączaj lub wyłączaj akcje globalnie, dla powierzchni (UI/głos/MCP) oraz dla miejsc umieszczenia (gdzie pojawiają się w interfejsie). Wyłączone akcje są blokowane w trybie fail-closed w czasie działania.",
    aboutFooter:
      "Happier Coder to mobilny klient Codex i Claude Code. Domyślnie używa szyfrowania end-to-end, z przywracaniem konta na innych Twoich urządzeniach. Nie jest powiązany z Anthropic.",
    whatsNew: "Co nowego",
    whatsNewSubtitle: "Zobacz najnowsze aktualizacje i ulepszenia",
    reportIssue: "Zgłoś problem",
    privacyPolicy: "Polityka prywatności",
    termsOfService: "Warunki użytkowania",
    rateUs: "Oceń Happier",
    rateUsSubtitle: "Jeśli podoba Ci się aplikacja, krótka ocena bardzo nam pomaga",
    eula: "EULA",
    scanQrCodeToAuthenticate: "Zeskanuj kod QR, aby połączyć terminal",
    githubConnected: ({ login }: { login: string }) =>
      `Połączono jako @${login}`,
    connectGithubAccount: "Połącz konto GitHub",
    claudeAuthSuccess: "Pomyślnie połączono z Claude",
    exchangingTokens: "Wymiana tokenów...",
    usage: "Użycie",
    usageSubtitle: "Zobacz użycie API i koszty",
    profiles: "Profile",
    profilesSubtitle: "Zarządzaj profilami zmiennych środowiskowych dla sesji",
    secrets: "Sekrety",
    secretsSubtitle:
      "Zarządzaj zapisanymi sekretami (po wpisaniu nie będą ponownie pokazywane)",
      terminal: "Terminał",
    session: "Sesja",
    sessionSubtitleTmuxEnabled: "Tmux włączony",
    sessionSubtitleMessageSendingAndTmux: "Wysyłanie wiadomości i tmux",
        actionsSubtitle: 'Wybierz, gdzie każda akcja ma się pojawiać w aplikacji, w głosie i w integracjach.',
    prompts: "Prompty i umiejętności",
    promptsSubtitle: "Biblioteka promptów, szablony i stosy",
    servers: "Relaye",
    serversSubtitle: "Zapisane Relaye, grupy i ustawienia domyślne",
			    systemStatus: "Stan systemu",
			    systemStatusSubtitle: "Relaye, konto, maszyny, daemon",
		    mcpServers: "Serwery MCP",
		    mcpServersSubtitle: "Zarządzaj serwerami MCP i powiązaniami",
		    mcpServersComingSoon: "Ustawienia serwerów MCP będą wkrótce dostępne.",
		    mcpServersStrictMode: "Tryb ścisły",
		    mcpServersStrictModeSubtitle: "Zamykaj działanie, gdy ustawienia serwera MCP są nieprawidłowe.",
		    mcpServersCatalogTitle: "Katalog",
		    mcpServersUnnamed: "Nienazwany serwer",
		    mcpServersEmptyTitle: "Brak jeszcze serwerów MCP",
		    mcpServersEmptySubtitle: "Dodaj serwery MCP, aby używać ich w sesjach.",
		    mcpServersAddServer: "Dodaj serwer",
		    mcpServersAddServerSubtitle: "Utwórz nowy wpis serwera MCP",
		    mcpServersEditorTitle: "Serwer MCP",
		    mcpServersPickSecretTitle: "Wybierz sekret",
		    mcpServersPickSecretNoneSubtitle: "Nie wybrano sekretu",
		    mcpServersEditorBasics: "Podstawy",
		    mcpServersEditorStdio: "Wejście/wyjście standardowe",
		    mcpServersEditorRemote: "Zdalny",
		    mcpServersEditorBindings: "Powiązania",
		    mcpServersFieldName: "Nazwa",
		    mcpServersFieldTitle: "Tytuł",
		    mcpServersFieldTitlePlaceholder: "Opcjonalny tytuł wyświetlany",
		    mcpServersFieldTransport: "Rodzaj transportu",
		    mcpServersFieldCommand: "Polecenie",
		    mcpServersFieldArgs: "Argumenty",
		    mcpServersFieldUrl: "URL",
		    mcpServersBindingTitle: "Powiązanie",
		    mcpServersBindingEnabled: "Włączone",
		    mcpServersBindingEnabledSubtitle: "Włącz lub wyłącz to powiązanie",
		    mcpServersBindingTarget: "Cel",
		    mcpServersBindingTargetSubtitle: "Gdzie ten serwer jest dostępny",
		    mcpServersBindingMachine: "Maszyna",
		    mcpServersBindingMachineSubtitle: "Wybierz maszynę",
		    mcpServersBindingDeleteSubtitle: "Usuń to powiązanie",
		    mcpServersBindingTargetAllMachines: "Wszystkie maszyny",
		    mcpServersBindingTargetMachine: ({ machine }: { machine: string }) => `Maszyna: ${machine}`,
		    mcpServersBindingTargetWorkspace: ({ machine, path }: { machine: string; path: string }) =>
		      `Workspace: ${machine} • ${path}`,
		    mcpServersBindingTargetAllMachinesSubtitle: "Włącz na każdej maszynie",
		    mcpServersBindingTargetMachineTitle: "Maszyna",
		    mcpServersBindingTargetMachineSubtitle: "Włącz na jednej maszynie",
		    mcpServersBindingTargetWorkspaceTitle: "Obszar roboczy",
		    mcpServersBindingTargetWorkspaceSubtitle: "Włącz tylko dla konkretnej ścieżki obszaru roboczego",
		    mcpServersValidationFailed: "Ustawienia serwera MCP są nieprawidłowe.",
		    mcpServersServerNotFound: "Nie znaleziono serwera.",
		    mcpServersBindingsEmptyTitle: "Brak jeszcze powiązań",
		    mcpServersBindingsEmptySubtitle: "Dodaj powiązanie, aby używać tego serwera.",
		    mcpServersAddBinding: "Dodaj powiązanie",
		    mcpServersAddBindingSubtitle: "Włącz ten serwer dla maszyn lub obszarów roboczych",
		    mcpServersSaveDisabledSubtitle: "Brak zmian do zapisania.",
			    mcpServersDeleteTitle: "Usunąć serwer MCP?",
			    mcpServersDeleteConfirm: ({ name }: { name: string }) => `Usunąć „${name}”?`,
			    mcpServersDeleteSubtitle: "Usuń ten serwer z katalogu",
			    mcpServersNoMachineSelected: "Nie wybrano maszyny",
			    mcpServersDetectedTitle: "Wykryte z konfiguracji dostawców",
			    mcpServersDetectedMachineTitle: "Maszyna",
			    mcpServersDetectedRefreshTitle: "Odśwież wykryte serwery",
			    mcpServersDetectedRefreshSubtitle: "Przeskanuj pliki konfiguracyjne dostawców na tej maszynie",
			    mcpServersDetectedWarningsTitle: "Ostrzeżenia o wykrywaniu",
			    mcpServersDetectedEmptyTitle: "Brak wykrytych serwerów MCP",
			    mcpServersDetectedEmptySubtitle: "Kliknij odśwież, aby przeskanować konfiguracje Claude/Codex/OpenCode.",
			    mcpServersImportTitle: "Zaimportować serwer MCP?",
			    mcpServersImportConfirm: ({ provider, name }: { provider: string; name: string }) =>
			      `Zaimportować „${name}” z ${provider}?`,
			    mcpServersImportAction: "Importuj",
			    mcpServersBindingSummaryAllMachines: "Wszystkie maszyny",
			    mcpServersBindingSummaryMachines: ({ count }: { count: number }) =>
			      count === 1 ? "1 maszyna" : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? `${count} maszyny` : `${count} maszyn`,
			    mcpServersBindingSummaryWorkspaces: ({ count }: { count: number }) =>
			      count === 1 ? "1 obszar roboczy" : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? `${count} obszary robocze` : `${count} obszarów roboczych`,
			    mcpServersBindingSummaryNone: "Niepowiązany",
			    mcpServersPickWorkspaceTitle: "Wybierz główny katalog obszaru roboczego",
			    mcpServersBindingWorkspaceRootTitle: "Główny katalog obszaru roboczego",
			    mcpServersBindingOverridesTitle: "Nadpisania",
			    mcpServersBindingOverridesNone: "Brak nadpisań",
			    mcpServersBindingOverridesCount: ({ count }: { count: number }) =>
			      count === 1 ? "1 nadpisanie" : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? `${count} nadpisania` : `${count} nadpisań`,
			    mcpServersEditorEnv: "Środowisko",
			    mcpServersEnvAdd: "Dodaj zmienną środowiskową",
			    mcpServersEnvAddSubtitle: "Ustaw zmienne środowiskowe dla tego serwera",
			    mcpServersEnvEmptyTitle: "Brak zmiennych środowiskowych",
			    mcpServersEnvEmptySubtitle: "Dodaj zmienne środowiskowe albo użyj zapisanych sekretów.",
			    mcpServersEditorHeaders: "Nagłówki",
			    mcpServersHeadersAdd: "Dodaj nagłówek",
			    mcpServersHeadersAddSubtitle: "Ustaw nagłówki HTTP/SSE dla tego serwera",
			    mcpServersHeadersEmptyTitle: "Brak nagłówków",
			    mcpServersHeadersEmptySubtitle: "Dodaj nagłówki, jeśli twój serwer wymaga uwierzytelniania.",
			    mcpServersEnvEditorTitle: "Edytuj zmienną środowiskową",
			    mcpServersHeadersEditorTitle: "Edytuj nagłówek",
			    mcpServersEnvKeyLabel: "Nazwa zmiennej środowiskowej",
			    mcpServersEnvKeyPlaceholder: "API_KEY",
			    mcpServersHeaderKeyLabel: "Nazwa nagłówka",
			    mcpServersHeaderKeyPlaceholder: "Authorization",
			    mcpServersValueSourceTitle: "Źródło wartości",
			    mcpServersArgsPlaceholder: "--flag\nwartość",
			    mcpServersValueSourceLiteral: "Literał",
			    mcpServersValueSourceLiteralSubtitle: "Przechowuj wartość (obsługuje szablony ${VAR})",
			    mcpServersValueSourceSavedSecret: "Zapisany sekret",
			    mcpServersValueSourceSavedSecretNamed: ({ name }: { name: string }) => `Zapisany sekret: ${name}`,
			    mcpServersValueSourceSavedSecretSubtitle: "Odwołaj się do zapisanego sekretu",
			    mcpServersValueLiteralLabel: "Wartość",
			    mcpServersValueLiteralPlaceholder: "Wartość lub ${ENV_VAR}",
			    mcpServersValueSecretLabel: "Zapisany sekret",
			    mcpServersValueSecretSelect: "Wybierz sekret",
			    mcpServersValueSecretSelectSubtitle: "Wybierz zapisany sekret",
			    mcpServersKeyInvalid: "Klucz jest nieprawidłowy.",
			    mcpServersKeyAlreadyExists: "Klucz już istnieje.",
			    mcpServersOverridesStdioTitle: "Nadpisania stdio",
			    mcpServersOverridesCommandTitle: "Nadpisz polecenie",
			    mcpServersOverridesCommandSubtitle: "Użyj innego polecenia dla tego powiązania",
			    mcpServersOverridesArgsTitle: "Nadpisz argumenty",
			    mcpServersOverridesArgsSubtitle: "Użyj innych argumentów dla tego powiązania (puste = brak argumentów)",
			    mcpServersOverridesRemoteTitle: "Zdalne nadpisania",
			    mcpServersOverridesUrlTitle: "Nadpisz URL",
			    mcpServersOverridesUrlSubtitle: "Użyj innego URL-a dla tego powiązania",
			    mcpServersOverridesEnvPatchTitle: "Zmiany środowiska",
			    mcpServersOverridesEnvPatchEmptyTitle: "Brak nadpisań środowiska",
			    mcpServersOverridesEnvPatchEmptySubtitle: "Dodaj nadpisania lub usunięcia dla zmiennych środowiskowych.",
			    mcpServersOverridesHeadersPatchTitle: "Zmiany nagłówków",
			    mcpServersOverridesHeadersPatchEmptyTitle: "Brak nadpisań nagłówków",
			    mcpServersOverridesHeadersPatchEmptySubtitle: "Dodaj nadpisania lub usunięcia dla nagłówków.",
			    mcpServersOverridesDeleteValue: "Usuń ten klucz dla tego powiązania",
			    mcpServersOverridesEnvPatchAddTitle: "Dodaj nadpisanie środowiska",
			    mcpServersOverridesEnvPatchAddSubtitle: "Ustaw lub nadpisz zmienną środowiskową dla tego powiązania",
			    mcpServersOverridesEnvPatchDeleteTitle: "Usuń klucz środowiska",
			    mcpServersOverridesEnvPatchDeleteSubtitle: "Usuń zmienną środowiskową dla tego powiązania",
			    mcpServersOverridesHeadersPatchAddTitle: "Dodaj nadpisanie nagłówka",
			    mcpServersOverridesHeadersPatchAddSubtitle: "Ustaw lub nadpisz nagłówek dla tego powiązania",
			    mcpServersOverridesHeadersPatchDeleteTitle: "Usuń klucz nagłówka",
			    mcpServersOverridesHeadersPatchDeleteSubtitle: "Usuń nagłówek dla tego powiązania",
			    mcpServersOverridesDeleteEnvTitle: "Usuń klucz środowiska",
			    mcpServersOverridesDeleteEnvPrompt: "Wpisz nazwę zmiennej środowiskowej do usunięcia dla tego powiązania.",
			    mcpServersOverridesDeleteHeaderTitle: "Usuń klucz nagłówka",
			    mcpServersOverridesDeleteHeaderPrompt: "Wpisz nazwę nagłówka do usunięcia dla tego powiązania.",
			    mcpServersOverridesCommandRequired: "Nadpisanie polecenia jest włączone, ale puste.",
			    mcpServersOverridesUrlRequired: "Nadpisanie URL-a jest włączone, ale puste.",
		    mcpServersTestTitle: "Test serwera",
			    mcpServersTestFooter: "Działa na wybranej maszynie. Żadne sekrety nie są pokazywane w wynikach.",
			    mcpServersTestMachineTitle: "Test na maszynie",
			    mcpServersTestBindingTitle: "Użyj powiązania",
			    mcpServersTestNoBinding: "Brak powiązania",
			    mcpServersTestNoBindingSubtitle: "Testuj bez nadpisań powiązania",
			    mcpServersTestDirectoryTitle: "Katalog roboczy",
			    mcpServersTestDirectorySubtitle: "Stuknij, aby ustawić katalog",
			    mcpServersTestDirectoryPrompt: "Wpisz katalog roboczy dla testu.",
			    mcpServersTestRunTitle: "Testuj serwer",
			    mcpServersTestRunSubtitle: "Połącz i wyświetl narzędzia",
			    mcpServersTestResultOkTitle: "Test zakończony powodzeniem",
			    mcpServersTestResultOkSubtitle: ({
			      toolCount,
			      durationMs,
			    }: {
			      toolCount: number;
			      durationMs: number;
			    }) => `${toolCount} narzędzi · ${durationMs} ms`,
			    mcpServersTestResultErrorTitle: "Test nie powiódł się",
        ...mcpServersUxTranslationExtension,
        ...acpCatalogTranslationExtension.settings,

			    // Dynamic settings messages
			    accountConnected: ({ service }: { service: string }) =>
		      `Konto ${service} połączone`,
    machineStatus: ({
      name,
      status,
    }: {
      name: string;
      status: "online" | "offline";
    }) => `${name} jest ${status === "online" ? "w sieci" : "poza siecią"}`,
		  featureToggled: ({
		      feature,
		      enabled,
		    }: {
		      feature: string;
		      enabled: boolean;
		    }) => `${feature} ${enabled ? "włączona" : "wyłączona"}`,
		  },

		  systemStatus: {
		    sections: {
		      application: "Aplikacja",
		      updates: "Aktualizacje",
		      appHealth: "Stan aplikacji i synchronizacji",
		      currentServer: "Bieżący Relay",
      identity: "Zalogowana tożsamość",
      configuredServers: "Skonfigurowane Relaye",
      machinesActiveServer: "Maszyny (aktywny Relay)",
      machinesOtherServer: ({ server }: { server: string }) => `Maszyny (${server})`,
      actions: "Akcje",
    },
    application: {
      appVersion: "Wersja aplikacji",
      nativeVersion: "Wersja natywna",
      buildNumber: "Numer kompilacji",
      applicationId: "ID aplikacji",
      updateChannel: "Kanał aktualizacji",
      updateId: "ID bieżącej aktualizacji",
      runtimeVersion: "Wersja runtime",
      updateCreatedAt: "Data bieżącej aktualizacji",
      launchSource: "Źródło uruchomienia",
      launchSourceEmbedded: "Osadzony binarny natywny",
      launchSourceOta: "Pobrana aktualizacja OTA",
      launchSourceUnknown: "Nieznane",
    },
    updates: {
      otaStatus: "Status OTA",
      lastChecked: "Ostatnie sprawdzenie",
      openStore: "Otwórz aktualizację sklepu",
      available: "Dostępne",
      checkNow: "Sprawdź teraz",
      checkNowSubtitle: "Ręcznie sprawdź, czy na bieżącym kanale jest nowsza aktualizacja OTA.",
      applyNow: "Zastosuj aktualizację teraz",
      disabled: "Wyłączone",
      applying: "Trwa stosowanie aktualizacji",
      readyToApply: "Gotowe do zastosowania",
      downloading: "Pobieranie",
      downloadingProgress: ({ progress }: { progress: string }) => `Pobieranie (${progress})`,
      checking: "Sprawdzanie",
      error: "Błąd",
      upToDate: "Aktualne",
      unknown: "Nieznane",
    },
    ui: {
      dataReady: "Dane gotowe",
      realtime: "Czas rzeczywisty",
      socket: "Socket (WebSocket)",
      socketLastError: ({ error }: { error: string }) => `Ostatni błąd: ${error}`,
      lastSync: "Ostatnia synchronizacja",
    },
    server: {
      activeServer: "Aktywny Relay",
    },
    identity: {
      accountId: "Id konta",
      username: "Nazwa użytkownika",
    },
    servers: {
      noneConfigured: "Brak skonfigurowanych Relayów",
      active: "Aktywny",
    },
    machines: {
      none: "Brak maszyn",
      status: ({ status }: { status: string }) => `Status: ${status}`,
    },
    machine: {
      unknownHost: "Nieznana maszyna",
      online: "W sieci",
      offline: "Poza siecią",
      fetchDoctorSnapshot: {
        loading: "Pobieranie relaya/konta daemona…",
        invalid: "Nie udało się odczytać doctor snapshot z maszyny",
      },
      daemonAttributionUnknown: "Relay/konto daemona: nieznane",
      daemonAttribution: ({ serverUrl, accountId }: { serverUrl: string; accountId: string }) =>
        `Daemon: ${serverUrl} • ${accountId}`,
      daemonAttributionAge: ({ age }: { age: string }) => `Ostatnio sprawdzono: ${age}`,
      cliVersionBullet: ({ version }: { version: string }) => ` • v${version}`,
    },
    mismatch: "Niezgodność",
    time: {
      secondsAgo: ({ count }: { count: number }) => `${count}s temu`,
      minutesAgo: ({ count }: { count: number }) => `${count}m temu`,
      hoursAgo: ({ count }: { count: number }) => `${count}h temu`,
      daysAgo: ({ count }: { count: number }) => `${count}d temu`,
    },
    actions: {
      runDiagnosis: "Uruchom diagnostykę",
      runDiagnosisSubtitle: "Wykrywa niezgodności relaya/konta/daemona",
      refreshMachineAttribution: "Odśwież atrybucję daemona",
      refreshMachineAttributionSubtitle: "Pobierz relay/konto daemona dla kilku maszyn online",
      copyJson: "Kopiuj JSON stanu systemu",
      copyJsonSubtitle: "Udostępnij zredagowany snapshot dla wsparcia",
    },
  },

  diagnosis: {
    title: "Diagnostyka",
    sections: {
      overview: "Podsumowanie",
      actions: "Akcje",
      pasteDoctorJson: "Wklej CLI doctor JSON",
      machineRuns: "Maszyny",
      serverProbe: "Sprawdzenie serwera",
      findings: "Wyniki",
    },
    overview: {
      activeServer: "Aktywny Relay",
      account: "Konto",
      onlineMachines: "Maszyny online (aktywny serwer)",
      cachedAttribution: ({ count }: { count: number }) => `Dostępne snapshoty doctor w cache: ${count}`,
    },
    actions: {
      run: "Uruchom diagnostykę",
      runSubtitle: "Sprawdza serwer, konto, maszyny i cel daemona",
      copyReport: "Kopiuj raport diagnostyki",
      copyReportSubtitle: "Kopiuj zredagowany raport JSON dla wsparcia",
    },
    pasteDoctorJson: {
      footer: "Wskazówka: uruchom `happier doctor --json` na komputerze i wklej tutaj.",
      placeholder: '{ "capturedAt": "...", ... }',
      parse: "Zweryfikuj wklejony JSON",
      ok: "Wklejony doctor JSON wygląda poprawnie.",
      helper: "Opcjonalnie: wklej doctor JSON, aby zdiagnozować niezgodności, gdy maszyna jest nieosiągalna.",
      error: ({ error }: { error: string }) => `Nieprawidłowy doctor JSON: ${error}`,
    },
    machine: {
      invalidDoctorSnapshot: "Maszyna zwróciła nieprawidłowy doctor snapshot",
    },
    machineRuns: {
      none: "Brak dostępnych maszyn online",
      idle: "Bezczynne",
      loading: "Uruchamianie…",
      ready: "Gotowe",
      error: "Błąd",
    },
    serverProbe: {
      title: "Diagnostyka serwera",
      httpError: ({ status }: { status: string }) => `HTTP ${status}`,
    },
    findings: {
      notRun: "Uruchom diagnostykę, aby zobaczyć wyniki",
      notRunSubtitle: "To uruchamia bezpieczne, zredagowane sprawdzenia (bez logów, chyba że dołączysz diagnostykę w zgłoszeniu).",
      none: "Nie wykryto problemów",
      noneSubtitle: "Jeśli problem nadal występuje, wyślij zgłoszenie z diagnostyką.",
      code: ({ code }: { code: string }) => `Kod: ${code}`,
      generic: {
        subtitle: ({ code }: { code: string }) => `Szczegóły dla ${code}`,
        steps: {
          reportIssue: "Wyślij zgłoszenie i dołącz ten raport diagnostyki.",
        },
      },
      serverMismatch: {
        title: "Niezgodność serwera (UI vs daemon)",
        subtitle: ({ ui, machine }: { ui: string; machine: string }) => `UI: ${ui} • Daemon: ${machine}`,
        steps: {
          chooseAccount: "Zdecyduj, którego serwera/konta chcesz używać.",
          switchUiServer: "Ustaw UI i daemona na ten sam serwer.",
          restartDaemon: "Zrestartuj daemona dla właściwego serwera i spróbuj ponownie.",
        },
      },
      serverMismatchPasted: {
        title: "Niezgodność serwera (UI vs wklejone)",
        subtitle: ({ ui, pasted }: { ui: string; pasted: string }) => `UI: ${ui} • Wklejone: ${pasted}`,
      },
      settingsMismatch: {
        title: "Niezgodność między ustawieniami CLI a serwerem docelowym",
        subtitle: ({ settings, resolved }: { settings: string; resolved: string }) => `settings.json: ${settings} • resolved: ${resolved}`,
      },
      accountMismatch: {
        title: "Aplikacja i CLI używają różnych kont",
        subtitle: ({ ui, machine }: { ui: string; machine: string }) => `Aplikacja: ${ui} • CLI: ${machine}`,
        steps: {
          signInSameAccount: "Upewnij się, że UI i CLI są zalogowane na to samo konto na tym samym serwerze.",
          cliReauth: "W CLI: wyloguj się i ponownie autoryzuj na właściwym serwerze.",
        },
      },
      machineMissingAccount: {
        title: "Maszyna nie ma informacji o koncie",
      },
      noOnlineMachines: {
        title: "Brak maszyn online",
        steps: {
          startDaemon: "Uruchom daemona (i upewnij się, że działa).",
          checkNetwork: "Sprawdź sieć i spróbuj ponownie.",
        },
      },
      serverDiagnosticsDisabled: {
        title: "Diagnostyka serwera wyłączona",
        steps: {
          ok: "To normalne, jeśli Twój serwer ma wyłączoną diagnostykę.",
        },
      },
      serverAuthError: {
        title: "Błąd autoryzacji serwera (401)",
      },
      serverUnreachable: {
        title: "Serwer nieosiągalny",
        steps: {
          checkServerUrl: "Sprawdź URL serwera i połączenie sieciowe.",
          tryAgain: "Spróbuj ponownie za chwilę.",
        },
      },
      serverHttpError: {
        title: "Błąd HTTP diagnostyki serwera",
        subtitle: ({ status }: { status: string }) => `Serwer odpowiedział: ${status}`,
      },
      activeServerNotInProfiles: {
        title: "Aktywny serwer nie znajduje się w zapisanych profilach",
      },
      multipleServers: {
        title: "Wykryto wiele serwerów na różnych maszynach",
      },
    },
  },

  connectedServices: {
    accountStatusConsent: {
      sectionTitle: "Stan konta",
      toggleTitle: "Odczytuj użycie konta",
      toggleSubtitle: "Odczytuje limity użycia i stan weryfikacji kont tej usługi. Pule włączają to dla swoich członków.",
      toggleSubtitleDefaultOn: "Pokazuje limit i godziny odnowienia kont tej usługi.",
      noticeTitle: "O stanie konta",
      noticeBody: "Odczytuje użycie z usługi kont Google. Google oficjalnie nie wspiera dostępu stron trzecich do tych usług; włączenie tego zależy od Ciebie.",
      devinNoticeBody: "Wysyła dane logowania Devin CLI do usługi kont Devin, aby odczytać limity użycia.",
      learnMore: "Dowiedz się więcej",
    },
    importAccounts: {
        unknownResult: "Wynik importu jest nieznany. Odśwież listę kont i sprawdź ten profil przed ponowną próbą.",
        title: "Importuj istniejące logowanie",
        failed: "Nie udało się zaimportować logowania. Sprawdź logowanie na wybranym komputerze i spróbuj ponownie.",
        actionDescription: "Skopiuj logowanie z jednego ze swoich komputerów",
        description: "Skopiuj logowanie do zaszyfrowanego profilu. Wspólne tokeny odświeżania mogą się zmieniać, a lokalna aplikacja może poprosić o ponowne logowanie.",
        unsupported: "Import niedostępny. Wybierz inny komputer lub zaktualizuj jego CLI.",
        credentialsUnavailable: "Brak działającego logowania. Zaloguj się w lokalnej aplikacji i spróbuj ponownie.",
        profileConflict: "Profil należy do innego konta lub zmienił się podczas importu. Wybierz nową nazwę.",
        reauthorizationRequired: "Zaloguj się ponownie w lokalnej aplikacji i spróbuj jeszcze raz.",
        imported: "Logowanie zaimportowane",
        refreshFailed: "Logowanie zostało zaimportowane, ale lista kont się nie odświeżyła. Otwórz ponownie połączone usługi.",
    },
      subscription: {
          title: "Subskrypcja",
          currentPeriod: "Bieżący okres",
          renewal: "Odnowienie",
          renewalOn: "Włączone",
          renewalOff: "Wyłączone",
          active: "Aktywna",
          renews: ({ date }: { date: string }) => `Odnowienie: ${date}`,
          ends: ({ date }: { date: string }) => `Koniec: ${date}`,
          renewsInDays: ({ days }: { days: number }) => `Odnowienie za ${days} dni`,
          endsInDays: ({ days }: { days: number }) => `Koniec za ${days} dni`,
          periodEnds: ({ date }: { date: string }) => `Bieżący okres kończy się ${date}`,
          period: ({ start, end }: { start: string; end: string }) => `${start} – ${end}`,
          periodStarted: ({ date }: { date: string }) => `Początek: ${date}`,
          accessUntil: ({ date }: { date: string }) => `Dostęp pozostaje aktywny do ${date}`,
          checked: ({ time }: { time: string }) => `Sprawdzono: ${time}`,
          lastKnown: ({ summary }: { summary: string }) => `Ostatnie znane dane: ${summary}`,
          unavailable: "Szczegóły subskrypcji niedostępne",
          refreshFailed: "Nie udało się odświeżyć szczegółów subskrypcji. Wyświetlane są ostatnie znane informacje.",
          outdated: "Szczegóły subskrypcji mogą być nieaktualne.",
          none: "Brak subskrypcji",
      },
    fallbackName: "Połączona usługa",
    serviceNames: {
      claudeSubscription: "Subskrypcja Claude",
      openaiCodex: "Codex od OpenAI",
      openai: "Klucz API OpenAI",
      anthropic: "Klucz API Anthropic",
      gemini: "Gemini od Google",
      antigravity: 'Google Antigravity',
      github: "GitHub",
    },
    title: "Połączone usługi",
    authChip: {
      label: "Autoryzacja",
      labelWithCount: ({ count }: { count: number }) => `Autoryzacja: ${count}`,
      nativeLabel: "Auth CLI",
      connectedCountLabel: ({ count }: { count: number }) => `${count} połączone`,
    },
    authSwitch: {
      activeTurnDisabled:
        "Zakończ lub zatrzymaj bieżącą turę przed zmianą autoryzacji.",
      readOnlyDisabled: "Do zmiany autoryzacji potrzebujesz uprawnień do edycji.",
      switchFailed: "Nie udało się zmienić autoryzacji dla tej sesji.",
            errors: {
                groupGenerationConflict: 'Pula kont zmieniła się przed zakończeniem przełączania. Odśwież listę kont i spróbuj ponownie.',
                providerStateSharingUnavailable: 'Nie można sprawdzić ustawień udostępniania stanu dostawcy na tej maszynie. Odśwież połączenie z demonem i spróbuj ponownie.',
                profileDisconnected: 'Wybrane połączone konto wymaga ponownego uwierzytelnienia przed użyciem.',
                profileMissing: 'Wybrane połączone konto nie jest już dostępne. Odśwież listę kont i wybierz inne konto.',
                groupMissing: 'Wybrana pula kont nie jest już dostępna. Odśwież listę kont i wybierz inną pulę.',
                metadataUpdateFailed: 'Sesja nie mogła zapisać nowego wyboru uwierzytelnienia. Spróbuj ponownie po zakończeniu synchronizacji sesji.',
                restartDisallowedByExecutionPolicy: 'Ta zmiana uwierzytelniania wymaga ponownego uruchomienia, które nie jest dozwolone podczas działania sesji. Zatrzymaj sesję przed zmianą jej uwierzytelniania.',
                restartFailed: 'Nie można ponownie uruchomić sesji z nowym wyborem uwierzytelnienia. Zatrzymaj sesję i spróbuj ponownie.',
                hotApplyFailed: 'Działająca sesja odrzuciła nowy wybór uwierzytelnienia. Uruchom sesję ponownie i spróbuj jeszcze raz.',
                agentMismatch: 'Ten wybór uwierzytelnienia nie pasuje do backendu sesji.',
                sessionNotFound: 'Ta sesja nie jest już dostępna na wybranej maszynie.',
                unsupportedService: 'Ten backend nie obsługuje wybranej połączonej usługi.',
                accountSettingsRefreshFailed: 'Demon nie mógł odświeżyć ustawień konta przed przełączeniem uwierzytelnienia. Połącz ponownie i spróbuj jeszcze raz.',
            },
      confirmTitle: "Zmienić autoryzację sesji?",
      confirmBody:
        "Sesja uruchomi się ponownie albo zaktualizuje dane logowania połączonej usługi przed następną turą.",
      confirmAction: "Zmień autoryzację",
      status: {
        liveApplied: "Uwierzytelnianie przełączone w działającej sesji",
        credentialsRefreshed: "Uwierzytelnianie odświeżone",
        restarting: "Ponowne uruchamianie sesji",
        appliesOnNextResume: "Zastosuje się przy następnym wznowieniu",
        partialApplication: "Uwierzytelnianie częściowo przełączone",
        partialApplicationForService: ({ service }: { service: string }) => `Uwierzytelnianie ${service} nie zostało w pełni przełączone`,
      },
      partialApply: {
        title: 'Uwierzytelnianie przełączone częściowo',
        body: 'Nowe konto zostało zapisane, ale zastosowanie go do tej działającej sesji nie powiodło się w pełni. Ponów próbę lub przywróć, aby zachować tę sesję na poprzednim koncie.',
        retry: 'Ponów zastosowanie do tej sesji',
        revert: 'Przywróć poprzednie konto',
      },
    },
    defaultAuth: {
      title: "Domyślna konfiguracja backendu",
      footer:
        "Wybierz, którego połączonego konta ma używać każdy backend przy uruchamianiu nowej sesji.",
      agentDetailTitle: "Domyślne uwierzytelnianie",
      agentDetailFooter:
        "Zapisuje tę samą wartość domyślną, której używają ustawienia połączonych usług.",
      rowDetail: "Domyślne",
      warning: {
        connected_profile_unavailable:
          "Domyślne połączone konto jest niedostępne; używane jest uwierzytelnianie natywne.",
        connected_group_unavailable:
          "Domyślna połączona pula jest niedostępna; używane jest uwierzytelnianie natywne.",
        connected_group_disabled:
          "Połączone pule są tutaj wyłączone; używane jest uwierzytelnianie natywne.",
        connected_service_unsupported:
          "Ten backend nie obsługuje tej połączonej usługi; używane jest uwierzytelnianie natywne.",
      },
      poolSuggestion: {
        body: ({ pool }: { pool: string }) => `Użyj puli ${pool}, aby sesje rotowały i omijały limity szybkości.`,
        accept: "Użyj puli",
        dismiss: "Odrzuć",
      },
    },
    list: {
      empty: "Brak połączonych usług.",
      connectedCount: ({ count }: { count: number }) =>
        `${count} ${plural({ count, one: "połączona usługa", few: "połączone usługi", many: "połączonych usług" })}`,
      needsReauth: "wymaga ponownej autoryzacji",
      notConnected: "niepołączone",
      addServiceTitle: "Połącz usługę",
      addServiceMessage: "Wybierz usługę, aby połączyć konto.",
    },
    providerStateSharing: {
      title: "Udostępnianie stanu dostawcy",
      footer: "Uwierzytelnianie usług połączonych zawsze pozostaje odizolowane. Stan sesji jest domyślnie udostępniany między połączonymi kontami, aby obsługiwani dostawcy mogli wznawiać te same sesje; wyłącz, aby trzymać sesje oddzielnie.",
      configTitle: "Udostępniaj konfigurację dostawcy",
      agentConfigTitle: ({ agent }: { agent: string }) => `Udostępnianie konfiguracji: ${agent}`,
      configLinkedTitle: "Linkuj aktywną konfigurację",
      configLinkedSubtitle: "Używaj linków tam, gdzie są obsługiwane, aby sesje usług połączonych czytały bieżącą konfigurację dostawcy.",
      configCopiedTitle: "Kopiuj migawkę konfiguracji",
      configCopiedSubtitle: "Kopiuj konfigurację dostawcy za każdym razem, gdy materializowane jest uwierzytelnianie.",
      configIsolatedTitle: "Izoluj konfigurację",
      configIsolatedSubtitle: "Nie udostępniaj natywnej konfiguracji dostawcy katalogom domowym usług połączonych.",
      stateTitle: "Udostępniaj sesje i stan dostawcy",
      agentStateTitle: ({ agent }: { agent: string }) => `Udostępnianie sesji i stanu: ${agent}`,
      stateEnabledSubtitle: "Pozwól obsługiwanym dostawcom wznawiać te same sesje między uwierzytelnianiem natywnym i połączonym.",
      stateDisabledSubtitle: "Trzymaj sesje i lokalny stan dostawcy oddzielnie, chyba że włączy je przepływ specyficzny dla dostawcy.",
      sharedStatePrivacyTitle: "Udostępnij stan dostawcy",
      sharedStatePrivacyBody: ({ agent }: { agent: string }) =>
        `${agent} może odczytywać lokalne pliki sesji dostawcy z katalogów usług połączonych. Włączaj to tylko dla kont, które możesz bezpiecznie powiązać.`,
      sharedStateActiveNoteTitle: "Sesje są udostępniane między połączonymi kontami",
      sharedStateActiveNoteBody: "Obsługiwani dostawcy mogą odczytywać Twoje lokalne pliki sesji dostawcy na wszystkich połączonych kontach. Wyłącz „Udostępniaj sesje i stan dostawcy”, aby trzymać sesje każdego konta oddzielnie.",
      unavailable: {
        notImplemented: "Udostępnianie nie jest jeszcze dostępne dla tego dostawcy.",
        dynamicDiagnosticsRequired: "Przed włączeniem udostępnianie wymaga sprawdzenia dostępności w czasie działania.",
      },
    },
    quota: {
      refreshing: "Odświeżanie użycia…",
      loading: "Ładowanie…",
      error: ({ message }: { message: string }) => `Błąd: ${message}`,
      lastUpdated: ({ time }: { time: string }) => `Ostatnia aktualizacja: ${time}`,
      lastUpdatedStale: ({ time }: { time: string }) =>
        `Ostatnia aktualizacja: ${time} • nieaktualne`,
      noData: "Brak danych limitu",
      planLabel: ({ plan }: { plan: string }) => `Plan: ${plan}`,
      recoveryCreditTitle: ({ count }: { count: number }) => count === 1 ? "1 reset available" : `${count} resets available`,
      recoveryCreditSubtitle: "Zastosuj reset użycia, aby teraz odzyskać limit.",
      recoveryCreditExpires: ({ time }: { time: string }) => `Expires: ${time}`,
      recoveryCreditApplying: "Stosowanie resetu…",
      recoveryCreditMachineUnavailable: "Brak aktywnej maszyny, na której można zastosować ten reset.",
      recoveryCreditNothingToReset: "Żadne wyczerpane okno użycia nie wymaga obecnie resetu.",
      recoveryCreditBadge: ({ count }: { count: number }) => count === 1 ? "1 reset" : `${count} resets`,
      remaining: ({ percent }: { percent: string }) => `Pozostało ${percent}`,
      remainingWithReset: ({ percent, reset }: { percent: string; reset: string }) =>
        `Pozostało ${percent} · reset za ${reset}`,
      usageCount: ({ used, limit }: { used: number; limit: number }) =>
        `${used}/${limit} użyto`,
      duration: {
        seconds: ({ seconds }: { seconds: number }) => `${seconds} s`,
        now: "teraz",
        outdated: "nieaktualne",
        daysHours: ({ days, hours }: { days: number; hours: number }) =>
          `${days}d ${hours}g`,
        hoursMinutes: ({ hours, minutes }: { hours: number; minutes: number }) =>
          `${hours}g ${minutes}m`,
        hours: ({ hours }: { hours: number }) => `${hours}g`,
        minutes: ({ minutes }: { minutes: number }) => `${minutes}m`,
      },
    },
    account: {
      refreshA11y: "Odśwież użycie i limity",
      usageCaption: "Użycie",
      resetsCaption: "Resety limitu",
      credits: {
        title: "Kredyty",
        balance: ({ balance }: { balance: string }) => `${balance} kredytów`,
        spent: "Brak",
        includedUsed: "Limity w planie wykorzystane · kredyty dostępne",
      },
      usedDetail: ({ used, limit }: { used: string; limit: string }) => `${used}/${limit} użyte`,
      capacity: ({ percent }: { percent: number }) => `${percent}% pojemności`,
      memberEnabledLabel: "Włączone w puli",
      poolsLabel: "Pule",
      planEmailSubtitle: ({ plan, email }: { plan: string; email: string }) => `${plan} · ${email}`,
      poolsCount: ({ count }: { count: number }) => count === 1 ? "1 pula" : `${count} pul`,
      defaultStarA11y: "Konto domyślne",
      setActiveA11y: "Ustaw jako aktywne konto",
      activeMemberA11y: "Aktywne konto",
      resets: {
        use: "Użyj",
        available: "Reset dostępny",
        remainingCount: ({ count }: { count: number }) => `Zapisane resetowania: ${count}`,
        appliesTo: ({ limits }: { limits: string }) => `Dotyczy: ${limits}`,
        fiveHourLimit: "Limit 5-godzinny",
        weeklyLimit: "Limit tygodniowy",
        unavailableReasons: {
          paused: "Wstrzymano",
          cooldown: "Oczekiwanie na koniec przerwy",
          ineligible: "Nie kwalifikuje się",
          not_selected: "Nie wybrano",
          provider_unavailable: "Dostawca niedostępny",
          not_started: "Jeszcze nie rozpoczęto",
          expired: "Wygasło",
          consumed: "Już użyto",
          unknown: "Obecnie niedostępne",
        },
        rowLabel: ({ date, countdown }: { date: string; countdown: string }) => `Wygasa ${date} · ${countdown}`,
        now: "teraz",
        inDays: ({ days }: { days: number }) => `za ${days}d`,
        confirmTitle: "Użyć tego resetu?",
        confirmMessage: "Zastosuje reset użycia, aby od razu odzyskać limit. Nie można tego cofnąć.",
        confirmCta: "Użyj resetu",
      },
    },
    requestErrors: {
      unreachable: "Nie można połączyć się z serwerem Happier. Sprawdź sieć lub połączenie VPN i spróbuj ponownie.",
      timeout: "Serwer Happier nie odpowiedział w odpowiednim czasie.",
      serverHttp: ({ status }: { status: string }) => `Serwer Happier zwrócił błąd (${status}). Spróbuj ponownie za chwilę.`,
    },
    oauthPaste: {
      invalidConfig: "Nieprawidłowa konfiguracja połączonej usługi.",
      connectWebGroupTitle: "Połącz (web)",
      connectWebDescription:
        "Otwórz URL autoryzacji, dokończ OAuth w przeglądarce, a następnie skopiuj i wklej końcowy przekierowany URL z powrotem do Happier.",
      openAuthorizationUrl: "Otwórz URL autoryzacji",
      opensInNewTab: "Otwiera się w nowej karcie",
      preparing: "Przygotowywanie…",
      pasteRedirectUrl: "Wklej URL przekierowania",
      pasteRedirectUrlPlaceholder: "Wklej URL przekierowania",
      pasteRedirectUrlPromptBody:
        "Po ukończeniu OAuth skopiuj końcowy przekierowany URL z paska adresu przeglądarki i wklej go tutaj.",
      providerOverrides: {
        antigravity: {
          connectWebDescription: "Następny krok: zaloguj się przez Google. Antigravity wyświetli kod autoryzacji do skopiowania.",
          pasteRedirectUrlPromptBody: "1) Zaloguj się przez Google. 2) Skopiuj kod autoryzacji wyświetlony na antigravity.google. 3) Wklej go poniżej i pozostaw to logowanie otwarte.",
          pasteRedirectUrlPlaceholder: "Wklej kod autoryzacji Antigravity",
          pasteRedirectUrlTitle: "Wklej kod autoryzacji",
        },
        claudeSubscription: {
          connectWebDescription:
            "Następny krok: zaloguj się na otwartej stronie. Claude może pokazać ciąg kodu zamiast automatycznego przekierowania.",
          pasteRedirectUrlPromptBody:
            "1) Zaloguj się na otwartej stronie. 2) Skopiuj końcowy URL albo pełną wartość \"code#state\" pokazaną przez Claude. 3) Wklej ją w polu poniżej.",
          pasteRedirectUrlPlaceholder: "Wklej URL przekierowania lub code#state",
          errors: {
            missingState:
              "Brakuje stanu OAuth. Jeśli Claude pokazuje kod, skopiuj pełną wartość \"code#state\", a nie sam kod.",
          },
        },
      },
      tryDeviceInstead: "Spróbuj uwierzytelniania urządzenia",
      tryEmbeddedInstead: "Spróbuj przeglądarki w aplikacji",
      working: "Przetwarzanie…",
      alerts: {
        connectedTitle: "Połączono",
        connectedBody: ({ serviceId, profileId }: { serviceId: string; profileId: string }) =>
          `${serviceId} (${profileId}) jest połączone.`,
        failedToOpenUrl: "Nie udało się otworzyć URL",
        failedToConnect: "Nie udało się połączyć",
      },
      errors: {
        missingState: "Brak stanu OAuth w URL przekierowania.",
        stateMismatch: "Ta odpowiedź autoryzacji nie pasuje do bieżącej próby. Rozpocznij nową autoryzację.",
        rejected: ({ reason }: { reason: string }) => `Dostawca odrzucił autoryzację: ${reason}`,
        rejectedGeneric: "Dostawca odrzucił autoryzację.",
        exchangeOutcomeUnknown: "Nie udało się potwierdzić, czy logowanie się zakończyło. Sprawdź połączone konta i w razie potrzeby zaloguj się ponownie przy użyciu nowego kodu.",
        responseKept: "Żądanie nie zostało wysłane. Sprawdź połączenie i naciśnij Kontynuuj, aby użyć wklejonej odpowiedzi.",
      },
    },
    oauthEmbedded: {
      title: "Połącz (przeglądarka w aplikacji)",
      description:
        "Rozpocznij logowanie w osadzonej przeglądarce. Jeśli to nie zadziała, użyj metody wklejania przekierowania.",
      startButton: "Rozpocznij logowanie",
    },
    deviceAuth: {
      invalidConfig: "Nieprawidłowa konfiguracja połączonej usługi.",
      title: "Połącz (urządzenie)",
      description:
        "Otwórz stronę weryfikacji, wpisz kod i pozostaw ten ekran otwarty, aż połączenie zostanie zakończone.",
      openVerificationUrl: "Otwórz stronę weryfikacji",
      userCode: "Kod użytkownika",
      securityHint:
        "Wskazówka: stuknij Kopiuj, aby skopiować kod. Wpisuj go tylko na auth.openai.com. Nigdy nikomu go nie udostępniaj.",
      deviceAuthDisabledHint:
        "Jeśli strona weryfikacji informuje, że autoryzacja kodem urządzenia jest wyłączona, włącz „Enable device code authorization for Codex” w ustawieniach ChatGPT i spróbuj ponownie.",
      preparing: "Przygotowywanie…",
      waiting: "Oczekiwanie na zatwierdzenie…",
      polling: "Sprawdzanie zatwierdzenia…",
      usePasteInstead: "Użyj zamiast tego wklejonego URL przekierowania",
      useBrowserInstead: "Użyj zamiast tego przeglądarki w aplikacji",
      alerts: {
        connectedTitle: "Połączono",
        connectedBody: ({ serviceId, profileId }: { serviceId: string; profileId: string }) =>
          `${serviceId} (${profileId}) jest połączone.`,
        failedToConnect: "Nie udało się połączyć",
        failedToStart: "Nie udało się rozpocząć uwierzytelniania urządzenia",
      },
    },
    diagnostics: {
      title: {
        provider_session_state_unavailable_for_resume: "Przełączenie niedostępne",
        connected_service_materialization_identity_missing: "Brakuje tożsamości usługi połączonej",
        resume_reachability_inputs_missing: "Nie można zweryfikować wznowienia sesji",
        metadata_update_failed: "Nie zapisano wyboru uwierzytelniania",
        no_eligible_group_member: "Brak dostępnego konta zapasowego",
        recovery_retry_scheduled: "Zaplanowano odzyskiwanie dostawcy",
        recovery_dead_lettered: "Odzyskiwanie dostawcy wymaga uwagi",
        runtime_auth_recovery_superseded: "Przywracanie dostawcy zostało zastąpione",
        runtime_auth_generation_stale: "Przywracanie dostawcy jest nieaktualne",
        hot_apply_unavailable: "Przełączenie konta na żywo jest niedostępne",
        app_server_unavailable: "Serwer aplikacji dostawcy jest niedostępny",
        provider_account_adoption_mismatch: "Dostawca nie przełączył konta",
        provider_account_identity_unverified: "Tożsamość konta dostawcy nie jest zweryfikowana",
        post_switch_verification_failed: "Nie udało się zweryfikować konta dostawcy",
        quota_snapshot_stale: "Dane limitu są nieaktualne",
        quota_fetch_disabled: "Sprawdzanie limitów jest wyłączone",
        quota_fetch_backoff: "Sprawdzanie limitów jest wstrzymane",
        auth_surface_weakly_verified: "Przepisanie uwierzytelniania zweryfikowane",
        connected_service_restart_requested: "Zażądano ponownego uruchomienia sesji",
        connected_service_credential_reconnect_required: "Połączone konto wymaga ponownego połączenia",
        connected_service_profile_missing: 'Połączone konto już nie istnieje',
        claude_subscription_missing_claude_code_scope: "Dostęp Claude Code wymaga ponownego połączenia",
        claude_subscription_native_auth_materialization_failed: "Nie można było przygotować poświadczeń Claude Code",
        claude_subscription_setup_token_not_supported_for_unified: "Token konfiguracyjny Claude nie może uruchomić trybu Unified",
      },
      status: {
        providerSessionStateUnavailableForResume: "Nie można było przenieść stanu sesji",
        providerAccountAdoptionMismatch: "Dostawca pozostał na innym koncie",
        postSwitchVerificationFailed: "Nie można było zweryfikować konta dostawcy",
        recoveryRetryScheduled: "Zaplanowano ponowną próbę odzyskiwania dostawcy",
        metadataUpdateFailed: "Nie można było zapisać wyboru uwierzytelniania",
        noEligibleGroupMember: "Brak kwalifikującego się konta zapasowego",
        provider_session_state_unavailable_for_resume: "Nie udało się przenieść stanu sesji",
        connected_service_materialization_identity_missing: "Brakuje tożsamości usługi połączonej",
        resume_reachability_inputs_missing: "Nie można zweryfikować wznowienia sesji",
        metadata_update_failed: "Nie udało się zapisać wyboru uwierzytelniania sesji",
        no_eligible_group_member: "Żadne konto zapasowe nie jest dostępne",
        recovery_retry_scheduled: "Zaplanowano ponowienie odzyskiwania dostawcy",
        recovery_dead_lettered: "Odzyskiwanie dostawcy osiągnęło limit ponowień",
        runtime_auth_recovery_superseded: "Przywracanie dostawcy zostało zastąpione",
        runtime_auth_generation_stale: "Generacja przywracania dostawcy jest nieaktualna",
        hot_apply_unavailable: "Przełączenie konta na żywo niedostępne",
        app_server_unavailable: "Serwer aplikacji dostawcy niedostępny",
        provider_account_adoption_mismatch: "Dostawca pozostał na innym koncie",
        provider_account_identity_unverified: "Tożsamość konta dostawcy niezweryfikowana",
        post_switch_verification_failed: "Nie udało się zweryfikować konta dostawcy",
        quota_snapshot_stale: "Dane limitu są nieaktualne",
        quota_fetch_disabled: "Sprawdzanie limitów wyłączone",
        quota_fetch_backoff: "Sprawdzanie limitów tymczasowo wstrzymane",
        auth_surface_weakly_verified: "Przepisanie uwierzytelniania słabo zweryfikowane",
        connected_service_restart_requested: "Zażądano ponownego uruchomienia sesji",
        connected_service_credential_reconnect_required: "Połączone konto wymaga ponownego połączenia",
        connected_service_profile_missing: 'Połączone konto już nie istnieje',
        claude_subscription_missing_claude_code_scope: "Połącz ponownie subskrypcję Claude dla Claude Code",
        claude_subscription_native_auth_materialization_failed: "Nie można było przygotować natywnego uwierzytelniania Claude Code",
        claude_subscription_setup_token_not_supported_for_unified: "Połącz ponownie Claude przez OAuth dla trybu Unified",
      },
      body: {
        default: "Sprawdź połączone konta i spróbuj ponownie.",
        provider_session_state_unavailable_for_resume: ({ reason, agentId }: { reason: string; agentId: string }) =>
            `Review connected accounts, then start fresh under the selected account or continue with the current account. ${agentId} reported: ${reason}.`,
        connected_service_materialization_identity_missing: "W tej sesji brakuje tożsamości usługi połączonej potrzebnej do ponownego użycia zmaterializowanego stanu dostawcy. Zacznij od nowa na wybranym koncie albo kontynuuj z bieżącym kontem.",
        resume_reachability_inputs_missing: ({ reason, agentId }: { reason: string; agentId: string }) =>
            `The daemon could not verify ${agentId} resume state because required resume inputs were missing. Reported reason: ${reason}. Start fresh under the selected account or continue with the current account.`,
        metadata_update_failed: "Sesja nie mogła zapisać nowego wyboru uwierzytelniania. Spróbuj ponownie po zakończeniu synchronizacji sesji.",
        no_eligible_group_member: "Żadne konto w tej puli nie kwalifikuje się obecnie jako zapasowe. Sprawdź połączone konta i w razie potrzeby połącz profil ponownie.",
        recovery_retry_scheduled: "Happier zaplanował ponowienie odzyskiwania dostawcy. Możesz ponowić teraz albo sprawdzić połączone konta.",
        recovery_dead_lettered: "Happier wyczerpał automatyczne ponowienia odzyskiwania dostawcy. Sprawdź połączone konta albo połącz ponownie wybrany profil.",
        runtime_auth_recovery_superseded: "Ta próba przywracania dostawcy została zastąpiona nowszym stanem połączonej usługi. Happier nie będzie ponawiać nieaktualnego konta.",
        runtime_auth_generation_stale: "Ta próba przywracania dostawcy należy do starszej generacji połączonej usługi. Poczekaj na najnowsze przełączenie albo sprawdź połączone konta.",
        hot_apply_unavailable: "Ten dostawca nie może bezpiecznie przełączyć uwierzytelniania w działającej sesji. Happier poczeka na bezpieczny restart albo następną odpowiednią ścieżkę odzyskiwania.",
        app_server_unavailable: "Serwer aplikacji dostawcy nie był dostępny, aby zweryfikować lub zastosować przełączenie uwierzytelniania. Spróbuj ponownie, gdy sesja będzie gotowa.",
        provider_account_adoption_mismatch: "Dostawca pozostał na innym koncie po przełączeniu. Sprawdź połączone konta albo ponów przełączenie.",
        provider_account_identity_unverified: "Happier nie mógł potwierdzić tożsamości aktywnego konta dostawcy. Będzie unikać rozgałęziania na to samo konto, dopóki nie będzie silniejszego potwierdzenia.",
        post_switch_verification_failed: "Happier nie mógł zweryfikować, czy dostawca przyjął wybrane konto. Sprawdź połączone konta albo ponów przełączenie.",
        quota_snapshot_stale: "Najnowszy zrzut limitu jest zbyt stary, aby wykonać proaktywne przełączenie. Happier będzie używać reaktywnego odzyskiwania, aż pojawią się świeże dane limitu.",
        quota_fetch_disabled: "Sprawdzanie limitów jest obecnie wyłączone dla tego dostawcy. Happier będzie nadal używać reaktywnego odzyskiwania.",
        quota_fetch_backoff: "Sprawdzanie limitów jest tymczasowo wstrzymane po odpowiedzi dostawcy lub sieci. Happier ponowi odświeżanie limitów później.",
        auth_surface_weakly_verified: "Happier zweryfikował, że wybrane pliki uwierzytelniania zostały przepisane, ale ten dostawca nie ujawnia dokładnej tożsamości aktywnego konta.",
        connected_service_restart_requested: "Happier zażądał bezpiecznego ponownego uruchomienia sesji, aby zastosować wybrane połączone konto.",
        connected_service_credential_reconnect_required: "Wybrane połączone konto musi zostać połączone ponownie, zanim będzie można wznowić tę sesję. Połącz profil ponownie, a potem spróbuj jeszcze raz.",
        connected_service_profile_missing: 'Ta sesja jest ustawiona na połączone konto, które już nie istnieje, więc nie może się uruchomić. Wybierz inne konto dla sesji w menu kont i spróbuj ponownie.',
        claude_subscription_missing_claude_code_scope: "Ten profil Claude został połączony przed nadaniem zakresów Claude Code. Połącz go ponownie, a potem ponów sesję lub przełączenie puli.",
        claude_subscription_native_auth_materialization_failed: "Happier nie mógł utworzyć natywnego pliku poświadczeń Claude Code dla tego profilu. Połącz profil ponownie albo wybierz innego członka puli.",
        claude_subscription_setup_token_not_supported_for_unified: "Tryb Claude Unified musi uruchamiać CLI Claude z natywnymi poświadczeniami OAuth. Połącz ten profil ponownie przez OAuth zamiast tokenu konfiguracyjnego.",
      },
      actions: {
        viewLatestFork: "Zobacz najnowszy fork",
        viewNativeFork: "Zobacz natywny fork",
      },
    },
    reconnect: {
      identityMismatchTitle: "Zastąpić połączone konto?",
      identityMismatchBody:
        "Nowe dane uwierzytelniające należą do innego konta dostawcy. Potwierdź, aby zachować ten sam ID profilu i zastąpić powiązane konto.",
      identityMismatchConfirm: "Zastąp konto",
      targetMismatch: "To ponowne połączenie zwróciło dane logowania dla innego połączonego profilu. Rozpocznij ponowne połączenie jeszcze raz z profilu docelowego.",
    },
    detail: {
      unknownService: "Nieznana połączona usługa.",
      actionsGroupTitle: "Akcje",
      actions: {
        setDefault: "Ustaw jako domyślny",
        unsetDefault: "Usuń domyślny",
        editLabel: "Edytuj etykietę",
        reconnect: "Połącz ponownie",
        replaceToken: "Zastąp token",
        openAccount: "Otwórz konto",
      },
      segments: {
        accounts: "Konta",
        pools: "Pule",
      },
      setDefaultProfileTitle: "Ustaw domyślny profil",
      setDefaultProfileSubtitleDefault: ({ profileId }: { profileId: string }) =>
        `Domyślny: ${profileId}`,
      setDefaultProfileSubtitleChoose:
        "Wybierz, który profil ma być domyślnie zaznaczony",
      setProfileLabelTitle: "Ustaw etykietę profilu",
      setProfileLabelSubtitle:
        "Opcjonalna etykieta widoczna w selektorach logowania",
      addOauthProfileTitle: "Dodaj profil OAuth",
      addOauthProfileSubtitle: "Połącz nowy profil konta",
      addOauthProfileDeviceTitle: "Dodaj przez uwierzytelnianie urządzenia",
      addOauthProfileDeviceSubtitle: "Zalecane dla web/środowisk zdalnych",
      addOauthProfilePasteTitle: "Dodaj przez wklejenie przekierowania",
      signInWithGoogle: 'Zaloguj się przez Google',
      addOauthProfilePasteSubtitle: "Ręczny przepływ kopiuj/wklej URL przekierowania",
      addOauthProfileBrowserTitle: "Dodaj przez przeglądarkę w aplikacji",
      addOauthProfileBrowserSubtitle: "Użyj wbudowanej przeglądarki tam, gdzie to wspierane",
      connectApiKeyTitle: "Połącz kluczem API",
      connectApiKeySubtitle: "Wklej klucz API Anthropic",
      connectSetupTokenTitle: "Połącz setup-token",
      connectSetupTokenSubtitle: "Wklej setup-token Claude (z claude setup-token)",
      connectAccessTokenTitle: "Połącz token dostępu",
      connectAccessTokenSubtitle: "Wklej osobisty token dostępu GitHub",
      openGithubTokenTemplateTitle: "Utwórz token GitHub",
      openGithubTokenTemplateSubtitle: "Otwórz GitHub z wypełnionymi uprawnieniami potrzebnymi Happier",
      disconnectConfirmBody: ({ service, profileId }: { service: string; profileId: string }) =>
        `Odłączyć ${service} (${profileId})?`,
      disconnectGroupCleanupConfirmBody: ({ service, profileId, groups }: { service: string; profileId: string; groups: string }) =>
        `Odłączyć ${service} (${profileId}) i usunąć z ${groups}?`,
      prompts: {
        profileIdTitle: "Id profilu",
        profileIdBody: "Użyj krótkiej etykiety, np. work, personal, alt.",
        profileIdPlaceholder: "praca",
        apiKeyTitle: "Klucz API",
        apiKeyBody: "Wklej swój klucz API Anthropic.",
        apiKeyPlaceholder: "np. sk-ant-…",
        setupTokenTitle: "Token konfiguracji",
        setupTokenBody: "Wklej swój setup-token Claude (z claude setup-token).",
        setupTokenPlaceholder: "np. sk-ant-oat01-…",
        accessTokenTitle: "Token dostępu",
        accessTokenBody: "Wklej swój osobisty token dostępu GitHub. Użyj tokena fine-grained z uprawnieniami Contents, Pull requests i Administration ustawionymi na odczyt i zapis, aby przepływy PR i publikowania repozytoriów mogły działać.",
        accessTokenPlaceholder: "github_pat_…",
        profileLabelTitle: "Etykieta profilu",
        profileLabelBody: "Opcjonalne. Wyświetlane w wyborze autoryzacji.",
        profileLabelPlaceholder: "Konto służbowe",
      },
      alerts: {
        invalidProfileIdTitle: "Nieprawidłowe id profilu",
        invalidProfileIdBody:
          "Użyj liter, cyfr, myślnika lub podkreślenia (maks. 64).",
        unknownProfileTitle: "Nieznany profil",
        unknownProfileBody: ({ profileId, service }: { profileId: string; service: string }) =>
          `Nie istnieje profil \"${profileId}\" dla ${service}.`,
        failedToOpenTokenSetupUrl: "Nie udało się otworzyć ustawień tokena GitHub.",
      },
      errors: {
        credentialReferencedByGroup: "To konto jest nadal używane przez pulę kont. Usuń je z puli i spróbuj ponownie.",
        credentialNotFound: "To połączone konto zostało już usunięte.",
        serviceUnsupportedServer: 'Ten relay nie obsługuje tej połączonej usługi. Zaktualizuj relay, aby ją połączyć.',
        credentialRequestFailed: "Żądanie połączonego konta nie powiodło się. Odśwież połączone usługi i spróbuj ponownie.",
        groupRequestFailed: "Żądanie puli kont nie powiodło się. Odśwież połączone usługi i spróbuj ponownie.",
        generationConflict: "Ta pula kont zmieniła się przed zakończeniem akcji. Odśwież połączone usługi i spróbuj ponownie.",
        groupNotFound: "Ta pula kont już nie istnieje. Odśwież połączone usługi i spróbuj ponownie.",
        memberNotFound: "To konto nie jest już członkiem puli. Odśwież połączone usługi i spróbuj ponownie.",
        profileNotFound: "To połączone konto już nie istnieje. Odśwież połączone usługi i spróbuj ponownie.",
        fallbackDisabled: "Ręczne przełączanie pul jest wyłączone przez ten serwer.",
        requestFailed: "Żądanie połączonej usługi nie powiodło się. Odśwież połączone usługi i spróbuj ponownie.",
        runtimeCooldown: ({ reset }: { reset: string }) =>
          `To konto jest w cooldownie do ${reset}.`,
        runtimeCooldownWithoutReset: "To konto jest tymczasowo w cooldownie.",
        runtimeCooldownOverrideTitle: "Przełączyć na konto w cooldownie?",
        runtimeCooldownOverrideBody: ({ reset }: { reset: string }) =>
          `To konto jest w cooldownie do ${reset}. Mimo to na nie przełączyć?`,
        runtimeCooldownOverrideBodyWithoutReset: "To konto jest tymczasowo w cooldownie. Mimo to na nie przełączyć?",
        runtimeCooldownOverrideConfirm: "Przełącz mimo to",
        disconnectGroupCleanupRetryTitle: "Usunąć z pul?",
        disconnectGroupCleanupRetryBody: ({ service, profileId }: { service: string; profileId: string }) =>
          `${service} (${profileId}) jest nadal używane przez pulę kont. Usunąć je z pul i odłączyć?`,
        disconnectGroupCleanupRetryConfirm: "Usuń i odłącz",
      },
      profiles: {
        empty: "Brak profili.",
        connected: "Połączono",
        defaultBadge: "Domyślny",
        needsReauth: "Wymaga ponownej autoryzacji",
        refreshing: "Odświeżanie",
        refreshFailedRetryable: "Odświeżanie nie powiodło się; ponowimy próbę",
      },
      groups: {
        title: "Pule",
        empty: "Brak pul.",
        activeMember: ({ member }: { member: string }) => `Aktywny ${member}`,
        memberIdentity: ({ label, id }: { label: string; id: string }) => `${label} (${id})`,
        enabledMembers: ({ enabled, total }: { enabled: number; total: number }) => `${enabled}/${total} włączonych`,
        autoFallbackEnabled: "Automatyczne przełączenie włączone",
        autoFallbackDisabled: "Automatyczne przełączenie wyłączone",
        strategyPriority: "Kolejność priorytetów",
        strategyLeastLimited: "Najpierw najmniej ograniczone",
        strategyExpiryFirst: "Najpierw wygasający limit",
        strategyManual: "Przełączanie ręczne",
        priority: ({ priority }: { priority: string }) => `Priorytet ${priority}`,
        statusReady: "Gotowe",
        statusExhausted: "Wyczerpane",
        statusNeedsMembers: "Wymaga włączonych członków",
        cooldown: ({ time }: { time: string }) => `Cooldown do ${time}`,
        memberActive: "Aktywny członek",
        memberEnabled: "Włączony",
        memberDisabled: "Wyłączony",
        memberPriority: ({ priority }: { priority: number }) => `Priorytet ${priority}`,
        memberExhaustedUntil: ({ time }: { time: string }) => `Wyczerpane do ${time}`,
        memberQuotaExhaustedUntil: ({ time }: { time: string }) => `Limit użycia do ${time}`,
        memberRateLimitedUntil: ({ time }: { time: string }) => `Limit szybkości do ${time}`,
        memberCapacityLimitedUntil: ({ time }: { time: string }) => `Limit pojemności do ${time}`,
        memberAuthInvalidUntil: ({ time }: { time: string }) => `Uwierzytelnianie nieprawidłowe do ${time}`,
        memberPlanUnavailableUntil: ({ time }: { time: string }) => `Plan niedostępny do ${time}`,
        memberValidationBlockedUntil: ({ time }: { time: string }) => `Walidacja zablokowana do ${time}`,
        memberLastFailure: ({ reason }: { reason: string }) => `Ostatni problem: ${reason}`,
        memberAutoDisabledModelNotEntitled: "Wyłączono automatycznie: wybrany model jest niedostępny",
        warningNoEnabledMembers: "Brak włączonych członków dostępnych dla przełączenia awaryjnego.",
        warningNoFallbackMember: "Dodaj lub włącz kolejnego członka, zanim automatyczne przełączenie będzie mogło zmieniać konta.",
      },
      groupActions: {
        title: "Akcje puli",
        createTitle: "Utwórz pulę",
        createSubtitle: "Dodaj pulę zapasową dla tej połączonej usługi.",
        groupIdTitle: "ID puli",
        groupIdBody: "Wybierz krótki ID dla tej puli połączonej usługi.",
        groupIdPlaceholder: "pula-zespolu",
        invalidGroupIdTitle: "Nieprawidłowy ID puli",
        invalidGroupIdBody: "Użyj liter, cyfr, kropki, łącznika lub podkreślenia (maks. 64).",
        displayNameTitle: "Nazwa wyświetlana puli",
        displayNameBody: "Opcjonalnie. Widoczna w wyborze uwierzytelniania i ustawieniach.",
        displayNamePlaceholder: "Pula zespołu",
        editTitle: "Edytuj nazwę wyświetlaną",
        deleteTitle: "Usuń pulę",
        deleteConfirmTitle: "Usuń pulę",
        deleteConfirmBody: ({ group }: { group: string }) => `Usunąć "${group}"? Sesje używające tej puli będą wymagały innego wyboru konta.`,
        enableFallback: "Włącz automatyczne przełączenie",
        disableFallback: "Wyłącz automatyczne przełączenie",
        accountFallbackDisabled: "Ten serwer wyłączył automatyczne przełączenie.",
        runtimeFallbackUnsupported: "Tej usługi nie można użyć jako konta zapasowego w czasie działania.",
        useManualStrategy: "Użyj przełączania ręcznego",
        usePriorityStrategy: "Użyj kolejności priorytetów",
        addMember: "Dodaj członka",
        addMemberSubtitle: "Dodaj istniejący połączony profil do tej puli.",
        noProfilesAvailable: "Wszystkie połączone profile są już członkami.",
        memberProfileTitle: "Profil członka",
        memberProfileBody: "Wpisz ID profilu, który chcesz dodać do tej puli.",
        makeActive: "Ustaw jako aktywny",
        activeMember: "Aktywny członek",
        enableMember: "Włącz członka",
        disableMember: "Wyłącz członka",
        editPriority: "Edytuj priorytet",
        priorityTitle: "Priorytet członka",
        priorityBody: "Niższe liczby są próbowane jako pierwsze.",
        invalidPriorityTitle: "Nieprawidłowy priorytet",
        invalidPriorityBody: "Wpisz liczbę całkowitą.",
        removeMember: "Usuń członka",
        removeMemberConfirmTitle: "Usuń członka",
        removeMemberConfirmBody: ({ profileId }: { profileId: string }) => `Usunąć "${profileId}" z tej puli?`,
        removeMembersConfirmBody: ({ count, members }: { count: number; members: string }) => `Usunąć ${count === 1 ? "tego członka" : `tych członków (${count})`} z tej puli?\n\n${members}`,
        manageMembersTitle: 'Zarządzaj członkami',
        manageMembersSubtitle: ({ count, total }: { count: number; total: number }) => `${count} z ${total} kont`,
        searchMembersPlaceholder: "Szukaj profili",
        membersTitle: "Członkowie",
        membersSubtitle: "Zaznacz profile, które mają należeć do tej puli.",
      },
      groupDetail: {
        routeTitle: "Pula",
        nameTitle: "Nazwa puli",
        namePromptBody: "Wybierz nazwę widoczną w ustawieniach i selektorach uwierzytelniania.",
        groupIdTitle: "ID puli",
        membersTitle: "Członkowie",
        membersSubtitle: ({ enabled, total }: { enabled: number; total: number }) => `${enabled}/${total} włączonych`,
        optionsTitle: "Opcje",
        autoSwitchTitle: "Automatyczne przełączenie",
        claudeCodeAutoContinueAtUsageLimitTitle: "Pozwól Claude czekać po osiągnięciu limitu",
        claudeCodeAutoContinueAtUsageLimitSubtitle: "W nowych sesjach Claude czeka i automatycznie kontynuuje po odnowieniu limitu. Wyłącz, aby Happier zarządzał wznowieniem.",
        autoQuotaResetTitle: "Automatycznie używaj resetów limitu",
        autoQuotaResetSubtitle: "Zużywa dostępny reset tylko wtedy, gdy żadne konto w puli nie jest gotowe i można zresetować wyczerpany limit. Domyślnie wyłączone.",
        autoDisablePlanInvalidTitle: "Wyłączaj konta, które nie mogą używać wybranego modelu",
        autoDisablePlanInvalidSubtitle: "Automatycznie wyłącza konto w puli, gdy jego plan nie pozwala używać wybranego modelu. Możesz włączyć je ponownie ręcznie. Domyślnie wyłączone.",
        autoSwitchEnabledSubtitle: "Przełącz na innego członka, gdy aktywne konto wymaga odzyskiwania.",
        autoSwitchDisabledSubtitle: "Używaj aktywnego członka, dopóki nie zmienisz go ręcznie.",
        strategyTitle: "Strategia wyboru",
        strategyPriorityTitle: "Kolejność priorytetów",
        strategyPrioritySubtitle: "Najpierw próbuj niższych numerów priorytetu.",
        strategyLeastLimitedTitle: "Najpierw najmniej ograniczony",
        strategyLeastLimitedSubtitle: "Preferuj członka z największym użytecznym limitem.",
        strategyExpiryFirstSubtitle: "Preferuj dostępny limit, który odnawia się lub wygasa najwcześniej, zachowując wystarczający zapas.",
        strategyManualTitle: "Przełączanie ręczne",
        strategyManualSubtitle: "Używaj tylko aktywnego członka, dopóki nie zostanie zmieniony ręcznie.",
        softSwitchThresholdTitle: "Próg miękkiego przełączenia",
        softSwitchThresholdSubtitle: ({ percent }: { percent: string }) => `Przełącz poniżej ${percent}% pozostałego limitu, gdy ta pula ma innego członka ze świeższym użytecznym limitem.`,
        softSwitchThresholdTurnEndNote: ({ agents }: { agents: string }) => `${agents}: nie może zmienić konta w trakcie tury, więc przełączenie czeka na koniec bieżącej tury.`,
        softSwitchThresholdPromptTitle: "Próg miękkiego przełączenia",
        softSwitchThresholdPromptBody: "Wpisz pozostały procent, przy którym Happier powinien preferować bezpieczniejszego członka w tej puli wielu kont. Użyj 0, aby wyłączyć przełączanie zapobiegawcze.",
        invalidSoftSwitchThresholdTitle: "Nieprawidłowy próg",
        invalidSoftSwitchThresholdBody: "Wpisz liczbę od 0 do 100.",
        staleProbeTitle: "Sprawdzaj nieświeży limit po",
        staleProbeSubtitle: ({ minutes }: { minutes: string }) => `Sprawdź ponownie, gdy dane limitu są starsze niż ${minutes} min.`,
        staleProbePromptTitle: "Sprawdzaj nieświeży limit po",
        staleProbePromptBody: "Wpisz, przez ile minut dane limitu mogą być ponownie używane, zanim Happier sprawdzi je ponownie.",
        invalidStaleProbeTitle: "Nieprawidłowy interwał sprawdzania",
        invalidStaleProbeBody: "Wpisz co najmniej 1 minutę.",
        switchBudgetTitle: "Limity automatycznego przełączania",
        switchBudgetSubtitle: ({ perTurn, perHour }: { perTurn: string; perHour: string }) => `Maksymalnie ${perTurn} automatycznych przełączeń na turę i ${perHour} na godzinę sesji.`,
        recoveryModeTitle: "Tryb odzyskiwania",
        recoveryModeOffSubtitle: "Nie odzyskuj tej puli automatycznie.",
        recoveryModeWaitUntilResetSubtitle: "Poczekaj na zresetowanie limitu, a następnie wznów.",
        recoveryModeSwitchThenResumeSubtitle: "Przełącz na innego członka, a następnie wznów.",
        recoveryModeSwitchOrWaitSubtitle: "Przełącz na innego członka, gdy to możliwe; w przeciwnym razie poczekaj na reset.",
        recoveryPromptTitle: "Monity odzyskiwania",
        recoveryPromptSubtitle: "Używaj standardowych monitów odzyskiwania i wznawiania dla tej puli.",
        missingTitle: "Nie znaleziono puli",
        missingBody: ({ service, groupId }: { service: string; groupId: string }) =>
          `Nie istnieje pula "${groupId}" dla ${service}.`,
      },
    },
    pools: {
      title: "Pule",
      autoBadge: "Automatyczne",
      manualBadge: "Ręczne",
      capacity: ({ percent }: { percent: number }) => `${percent}% pojemności`,
      avatarOverflowA11y: ({ count }: { count: number }) => `${count} więcej członków`,
      memberWarningsA11y: ({ count }: { count: number }) => `${count} członków wymaga uwagi`,
      create: {
        title: "Utwórz pulę",
        subtitle: "Dodaj pulę zapasową dla tej połączonej usługi.",
      },
      empty: {
        title: "Brak pul",
        subtitle: "Utwórz pulę, aby automatycznie przełączać się między kontami.",
      },
      loadError: {
        title: "Nie udało się załadować pul",
        subtitle: "Nie udało się załadować pul kont. Sprawdź połączenie i spróbuj ponownie.",
        staleTitle: "Wyświetlane są ostatnio znane pule",
        staleSubtitle: "Nie udało się odświeżyć najnowszej listy pul. Spróbuj ponownie, aby ją zaktualizować.",
        retry: "Spróbuj ponownie",
      },
      detail: {
        summaryTitle: "Przegląd",
        serverActiveStatusTitle: "Zapisano na serwerze",
        serverActiveStatusSubtitle: "To jest trwale zapisane aktywne konto. Maszyny offline zastosują je po ponownym połączeniu; ten ekran nie oznacza, że wszystkie maszyny zakończyły synchronizację.",
        summary: ({ count, strategy }: { count: number; strategy: string }) => `${count} kont · ${strategy}`,
        membersTitle: "Członkowie",
        moveUp: "Przenieś w górę",
        moveDown: "Przenieś w dół",
        activeBadge: "Aktywny",
        noMembersTitle: "Brak członków",
        noMembersSubtitle: "Dodaj połączone konto do tej puli.",
        behaviorTitle: "Zachowanie",
        quotaLimitsTitle: "Limity użycia",
        quotaLimitsAll: "Wszystkie zgłoszone limity",
        quotaLimitsAllDescription: "Używa wszystkich limitów zgłoszonych przez włączone konta puli; nowe limity są dodawane automatycznie.",
        quotaLimitsRefreshing: ({ count }: { count: number }) => `Odświeżanie włączonych kont: ${count}; lista może być jeszcze niepełna.`,
        quotaLimitsSelected: ({ count }: { count: number }) => `Wybrano: ${count}`,
        quotaLimitsUnavailable: "Limity pojawią się po odświeżeniu danych kont.",
        quotaLimitsSearch: "Szukaj limitów użycia",
        quotaLimitNotReportedWithId: ({ id }: { id: string }) => `Obecnie niezgłaszany przez włączone konto · ID dostawcy: ${id}`,
        quotaLimitProviderTitle: "Limit dostawcy",
        quotaLimitDetails: ({ windowCount, windowSummary, accountCount, totalAccountCount }: { windowCount: number; windowSummary: string | null; accountCount: number; totalAccountCount: number }) => `${windowSummary ? `${windowSummary} · ` : windowCount > 1 ? `${windowCount} okna · ` : ''}${accountCount} z ${totalAccountCount} włączonych kont`,
        quotaLimitModelDetails: ({ model, windowCount, windowSummary, accountCount, totalAccountCount }: { model: string; windowCount: number; windowSummary: string | null; accountCount: number; totalAccountCount: number }) => `${model} · ${windowSummary ? `${windowSummary} · ` : windowCount > 1 ? `${windowCount} okna · ` : ''}${accountCount} z ${totalAccountCount} włączonych kont`,
        quotaLimitProviderDetails: ({ id, windowCount, windowSummary, accountCount, totalAccountCount }: { id: string; windowCount: number; windowSummary: string | null; accountCount: number; totalAccountCount: number }) => `${windowSummary ? `${windowSummary} · ` : windowCount > 1 ? `${windowCount} okna · ` : ''}${accountCount} z ${totalAccountCount} włączonych kont · ID: ${id}`,
        advancedTitle: "Zaawansowane",
        advancedSubtitle: "Dostosuj, kiedy i jak ta pula przełącza konta.",
                manualApplyDivergenceTitle: "Przełączono na serwerze, ale nie w aktywnych sesjach",
                manualApplyDivergenceSubtitle: ({ detail }: { detail: string }) => `Aktywne konto zmieniono na serwerze, ale nie udało się zastosować go do aktywnych sesji (${detail}). Ponów próbę lub przywróć, aby wszystko pozostało na poprzednim koncie.`,
                manualApplyRetry: "Ponów zastosowanie w aktywnych sesjach",
                manualApplyRevert: "Przywróć poprzednie konto",
                machineTarget: {
                  title: "Nie można zastosować do działającej sesji",
                  noBoundSession: "Żadna działająca sesja nie używa teraz tej puli, więc zmiany nie można zastosować na żywo. Uruchom sesję w tej puli i spróbuj ponownie.",
                  offline: "Maszyna z sesją tej puli jest offline, więc zmiana nie może do niej dotrzeć. Przywróć maszynę online i spróbuj ponownie.",
                },
      },
      behavior: {
        autoRestorePrimaryTitle: "Przywróć główne po resecie",
        autoRestorePrimarySubtitle: "Wróć do głównego członka, gdy jego limit zostanie zresetowany.",
        switchOnGroupSubtitle: "Przełącz na innego członka, gdy to nastąpi.",
        switchOn: {
          usageLimit: "Osiągnięto limit użycia",
          authExpired: "Uwierzytelnianie wygasło",
          accountChanged: "Konto zmienione",
          refreshFailure: "Odświeżenie nie powiodło się",
        },
      },
      delete: {
        title: "Usuń pulę",
        subtitle: "Usuń tę pulę. Konta członków pozostają połączone.",
        confirmTitle: "Usuń pulę",
        confirmMessage: ({ name }: { name: string }) => `Usunąć "${name}"? Sesje używające tej puli będą wymagały innego wyboru konta.`,
      },
    },
    profile: {
      profileId: "Id profilu",
      status: "Stan",
      email: "E-mail",
      accountId: "Id konta",
      quotaTitle: "Limity",
      defaultSubtitle: "Ten profil jest domyślnie wybrany",
      setDefaultSubtitle: "Użyj tego profilu domyślnie",
      disconnectSubtitle: "Usuń poświadczenia dla tego profilu",
      reconnectSubtitle: "Ponownie uwierzytelnij ten profil",
      replaceTokenSubtitle: "Zastąp poświadczenia dla tego profilu",
      connectionGroupTitle: "Połączenie",
      connectedVia: "Połączono przez",
      connectedViaToken: "Token dostępu",
      connectedViaOauth: "OAuth",
      lastRefreshed: "Ostatnio odświeżono",
      refreshQuotaNow: "Odśwież limit teraz",
      refreshQuotaNowSubtitle: "Pobierz najnowsze użycie dla tego konta.",
      poolsGroupTitle: "Pule",
      pools: {
        emptyTitle: "W żadnej puli",
        emptySubtitle: "Dodaj to konto do puli, aby uzyskać automatyczne przełączanie.",
      },
      addToPool: "Dodaj do puli",
      addToPoolSubtitle: "Użyj tego konta jako zapasowego w puli.",
      settingsGroupTitle: "Ustawienia",
      setDefaultRowTitle: "Ustaw jako domyślne",
      removeGroupTitle: "Usuń",
    },
    authModal: {
      nativeAuthTitle: "Natywne uwierzytelnianie backendu",
      nativeAuthSubtitle: "Użyj lokalnego logowania CLI / kluczy API",
      groupReadySubtitle: "Użyj aktywnego członka z dostępnym przełączeniem",
      groupExhaustedSubtitle: "Wszyscy włączeni członkowie czekają na limit",
      groupNeedsMembersSubtitle: "Dodaj lub włącz członka przed użyciem tej puli",
      groupSwitchingSubtitle: "Przełączanie członka puli",
      groupErrorSubtitle: "Ta pula wymaga uwagi",
      groupUnknownSubtitle: "Gotowość nadal się synchronizuje",
      groupUnsupportedSubtitle: "Ten runtime nie może przełączać pul kont",
      connectedServicesTitle: "Użyj połączonych usług",
      connectedServicesSubtitle: "Pobierz i zmaterializuj z chmury Happier",
      notConnectedTitle: "Brak połączonych usług",
      notConnectedSubtitle: "Dotknij, aby otworzyć ustawienia",
      profileLabel: "Profil",
    },
  },

  attachments: {
    alerts: {
      fileTooLargeTitle: "Plik zbyt duży",
      fileTooLargeBody: ({ count }: { count: number }) =>
        `Pominięto ${count} ${plural({ count, one: "plik", few: "pliki", many: "plików" })}, które przekraczają maksymalny rozmiar załącznika.`,
      noClipboardImageTitle: "Brak obrazu w schowku",
      noClipboardImageBody: "Skopiuj obraz, a potem wklej go jako załącznik.",
      cameraPermissionDeniedTitle: "Wymagany dostęp do aparatu",
      cameraPermissionDeniedBody: "Zezwól na dostęp do aparatu w ustawieniach urządzenia, aby zrobić zdjęcie.",
    },
  },

  settingsAttachments: {
    disabled: {
      title: "Załączniki",
      footer:
        "Ta funkcja jest wyłączona przez serwer lub politykę kompilacji.",
    },
    fileUploads: {
      title: "Przesyłanie plików",
    },
    uploadLocation: {
      title: "Lokalizacja przesyłania",
      footer:
        "Przesyłanie do katalogu workspace to najbardziej kompatybilna opcja. Przesyłanie do katalogu tymczasowego systemu może pomóc uniknąć artefaktów w repozytorium, ale może nie być czytelne w bardziej restrykcyjnych sandboxach.",
      options: {
        workspace: {
          title: "Katalog workspace (zalecane)",
          subtitle:
            "Pliki są zapisywane w katalogu względnym względem workspace, aby sandbox agenta mógł je niezawodnie odczytać.",
        },
        osTemp: {
          title: "Katalog tymczasowy systemu",
          subtitle:
            "Pliki są zapisywane w katalogu tymczasowym systemu. To może nie działać w bardziej restrykcyjnych sandboxach.",
        },
      },
    },
    workspaceDirectory: {
      title: "Katalog workspace",
      footer:
        "Używane tylko wtedy, gdy lokalizacja przesyłania jest ustawiona na Katalog workspace.",
      uploadsDirectory: {
        title: "Katalog przesyłek",
        promptTitle: "Katalog przesyłek",
        promptMessage:
          "Wpisz katalog względny względem workspace (bez ścieżek bezwzględnych, bez ..).",
        invalidDirectoryTitle: "Nieprawidłowy katalog",
        invalidDirectoryMessage: "Użyj ścieżki względnej, np. `.happier/uploads`.",
      },
    },
    sourceControlIgnore: {
      title: "Ignorowanie w kontroli wersji",
      footer:
        "Lokalne ignorowanie pomaga uniknąć przypadkowych commitów. Jeśli wybierzesz .gitignore, może to zmodyfikować śledzony plik.",
      options: {
        gitInfoExclude: {
          title: "Ignoruj lokalnie (.git/info/exclude) (zalecane)",
          subtitle:
            "Zapobiega przypadkowym commitom bez modyfikowania plików repozytorium.",
        },
        gitignore: {
          title: "Ignoruj przez .gitignore",
          subtitle:
            "Dopisuje wpis do pliku .gitignore w workspace (może zostać commitowany).",
        },
        none: {
          title: "Nie zapisuj reguł ignorowania",
          subtitle:
            "Przesyłane pliki mogą zostać wykryte przez kontrolę wersji zależnie od konfiguracji repo.",
        },
      },
      writeIgnoreRules: {
        title: "Zapisuj reguły ignorowania",
      },
    },
    limits: {
      title: "Limity",
      footer:
        "Te limity są egzekwowane przez lokalny handler przesyłania w CLI (best-effort).",
      invalidValueTitle: "Nieprawidłowa wartość",
      maxAttachmentSize: {
        title: "Maks. rozmiar załącznika (bajty)",
        promptTitle: "Maks. rozmiar załącznika (bajty)",
        promptMessage: "Przykład: 26214400 dla 25MB.",
        invalidValueMessage: "Wpisz liczbę z zakresu 1024–1073741824.",
      },
    },
  },

  settingsSourceControl: {
    title: 'Pliki i kontrola źródeł',
    editor: 'Edytor',
    editorFooter: 'Skonfiguruj zachowanie edytora plików.',
    editorAutoSave: 'Autozapis',
    editorAutoSaveDescription: 'Automatycznie zapisuj pliki po edycji.',
    markdownEditMode: {
      title: 'Domyslny tryb edycji Markdown',
      footer: 'Wybierz, jak pliki Markdown otwieraja sie do edycji. Tryb wizualny oferuje edytor WYSIWYG; tryb surowy edytuje zrodlo Markdown bezposrednio. Pliki, ktorych nie da sie bezpiecznie przekonwertowac w obie strony, zawsze otwieraja sie jako surowe.',
      options: {
        rich: {
          title: 'Wizualny (WYSIWYG)',
          subtitle: 'Edytuj Markdown wizualnie z formatowaniem na zywo.',
        },
        raw: {
          title: 'Tekst surowy',
          subtitle: 'Edytuj zrodlo Markdown bezposrednio.',
        },
      },
      disabledReason: {
        mdx: 'Edycja jako tekst surowy, poniewaz to plik MDX.',
        tooLarge: 'Edycja jako tekst surowy, poniewaz ten plik jest zbyt duzy dla edytora wizualnego.',
        referenceLinks: 'Edycja jako tekst surowy, poniewaz ten plik zawiera linki w stylu referencyjnym.',
        footnotes: 'Edycja jako tekst surowy, poniewaz ten plik zawiera przypisy.',
        htmlOrJsx: 'Edycja jako tekst surowy, poniewaz ten plik zawiera HTML lub JSX.',
      },
    },
    commitStrategy: {
      title: "Strategia commitu",
      footer:
        "Commit atomowy unika interferencji między agentami w indeksie. Staging Git umożliwia interaktywne przepływy include/exclude.",
      options: {
        atomic: {
          title: "Commit atomowy (zalecane)",
          subtitle:
            "Brak stagingu na żywo w indeksie repozytorium. Commituje wszystkie oczekujące zmiany w jednej operacji RPC.",
        },
        gitStaging: {
          title: "Przepływ stagingu Git",
          subtitle:
            "Włącza include/exclude oraz częściowy staging po liniach dla repozytoriów Git.",
        },
      },
    },
    gitRoutingPreference: {
      title: "Preferencja routingu dla .git",
      footer:
        "Wybierz, który backend preferować, gdy tryb repozytorium to .git.",
      options: {
        git: {
          title: "Repozytoria .git używają Git",
          subtitle: "Domyślne i zalecane dla kompatybilności.",
        },
        sapling: {
          title: "Repozytoria .git preferują Sapling",
          subtitle:
            "Używaj backendu Sapling, gdy dostępne są zarówno Git, jak i Sapling.",
        },
      },
    },
    remoteConfirmation: {
      title: "Potwierdzanie operacji zdalnych",
      footer: "Kontroluje, czy operacje pull/push wymagają potwierdzenia.",
      pull: {
        title: "Pytaj przed pull",
        subtitle: "Pokaż potwierdzenie przed pobraniem zmian zdalnych.",
      },
      push: {
        title: "Pytaj przed push",
        subtitle: "Pokaż potwierdzenie przed wysłaniem lokalnych commitów.",
      },
    },
    pushRejectionRecovery: {
      title: "Odzyskiwanie po odrzuceniu push",
      footer:
        "Zachowanie, gdy push jest odrzucany, ponieważ gałąź jest za upstreamem.",
      options: {
        promptFetch: {
          title: "Zapytaj o fetch",
          subtitle:
            "Pytaj przed uruchomieniem fetch, gdy push non-fast-forward zostanie odrzucony.",
        },
        autoFetch: {
          title: "Automatyczny fetch",
          subtitle:
            "Automatycznie uruchamiaj fetch po odrzuceniu push non-fast-forward.",
        },
        manual: {
          title: "Ręczne odzyskiwanie",
          subtitle:
            "Nie uruchamiaj fetch automatycznie po odrzuceniu push.",
        },
      },
    },
    commitMessageGenerator: {
      title: "Generator wiadomości commitu",
      footer:
        "Opcjonalnie: generuj sugestie wiadomości commitu za pomocą jednorazowego zadania LLM. Wymaga wsparcia execution runs w daemonie.",
      backendItemTitle: ({ backendId }: { backendId: string }) =>
        `Backend generatora: ${backendId}`,
      backendItemSubtitle:
        "Identyfikator backendu używany do jednorazowego generowania wiadomości commitu.",
      backendPromptTitle: "Backend wiadomości commitu",
      backendPromptMessage: "Wpisz identyfikator backendu",
      instructionsPlaceholder: "Instrukcje wiadomości commitu",
    },
    commitAttribution: {
      title: "Atrybucja commitu",
      footer:
        "Gdy włączone, wiadomości commitów generowane przez AI będą zawierały kredyty Co-Authored-By.",
      includeCoAuthoredBy: {
        title: "Dodaj Co-Authored-By",
      },
    },
    filesDisplay: {
      title: "Wyświetlanie plików",
      footer:
        "Podświetlanie składni jest eksperymentalne i może zostać wyłączone dla bardzo dużych diffów.",
      diffRenderer: {
        options: {
          pierre: {
            title: "Renderowanie diff: Pierre",
            subtitle:
              "Najlepsze renderowanie diffów na web/desktop. Używa pipeline z workerem i bezpiecznie przełącza się na fallback, gdy jest niedostępne.",
          },
          happier: {
            title: "Renderowanie diff: Happier",
            subtitle:
              "Renderer zapasowy dla kompatybilności i rozwiązywania problemów.",
          },
        },
      },
      diffPresentation: {
        options: {
          unified: {
            title: "Układ diff: Scalony",
            subtitle:
              "Widok liniowy (jedna kolumna). Najlepszy dla wąskich ekranów i szybkiego przeglądu.",
          },
          split: {
            title: "Układ diff: Obok siebie",
            subtitle:
              "Widok dzielony (dwie kolumny). Najlepszy dla dużych ekranów i precyzyjnych porównań.",
          },
        },
      },
      syntaxHighlighting: {
        options: {
          off: {
            title: "Podświetlanie składni: Wyłączone",
            subtitle:
              "Renderuje diffy i pliki jako zwykły tekst monospaced.",
          },
          simple: {
            title: "Podświetlanie składni: Proste",
            subtitle:
              "Szybkie podświetlanie oparte na tokenach dla popularnych języków.",
          },
          advanced: {
            title: "Podświetlanie składni: Zaawansowane",
            subtitle:
              "Wyższa jakość na web/desktop; fallback do prostego na native.",
          },
        },
      },
      changedFilesDensity: {
        options: {
          comfortable: {
            title: "Gęstość zmienionych plików: Wygodna",
            subtitle:
              "Większe wiersze z czytelniejszymi podtytułami i statusem.",
          },
          compact: {
            title: "Gęstość zmienionych plików: Kompaktowa",
            subtitle:
              "Mniejsze wiersze dla łatwiejszego skanowania, gdy zmieniono wiele plików.",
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
      }) => `Domyślny diff dla ${backendTitle}: ${diffModeTitle}`,
      defaultDiffItemSubtitle:
        "Domyślny tryb podczas przeglądania plików z delta included i pending.",
    },
    diffMode: {
      pending: "Oczekujące",
      combined: "Połączone",
      included: "Dołączone",
    },
  },

  settingsDesktop: {
    nativeTitleBarTitle: 'Używaj paska tytułu systemu Windows',
    windowControlsLoadFailed: 'Nie udało się wczytać ustawień przycisków okna.',
    nativeTitleBarSubtitle: 'Pokaż standardową ramkę i przyciski sterowania oknem systemu Windows.',
    nativeTitleBarChangeFailed: 'Nie udało się zmienić paska tytułu. Spróbuj ponownie.',
    nativeTitleBarPersistenceFailed: 'Nie udało się wczytać lub zapisać ustawienia paska tytułu. Zmień je ponownie, aby spróbować jeszcze raz.',
    title: 'Pulpit',
    footer: 'Określa, jak Happier działa na tym komputerze.',
    backgroundServiceTitle: 'Pozostań dostępny w tle',
    backgroundServiceSubtitle: 'Ten komputer odpowiada dalej po zakończeniu Happier, na każdym relayu, z którym jest połączony: Happier uruchamia się przy logowaniu i zostaje na pasku menu lub w zasobniku systemowym. Po wyłączeniu zakończenie Happier zatrzymuje usługę w tle, a telefon i przeglądarka nie dosięgną tego komputera, dopóki nie otworzysz aplikacji ponownie.',
    backgroundServiceUnknown: 'Wiersz poleceń Happier na tym komputerze nie zgłasza, czy usługa w tle uruchamia się przy logowaniu.',
    backgroundServiceNotSetUp: 'Dostępne po skonfigurowaniu tego komputera.',
    backgroundServiceChangeFailed: 'Nie udało się wprowadzić zmiany. Spróbuj ponownie.',
    trayOpen: 'Otwórz Happier',
    trayQuit: 'Zakończ Happier',
    trayQuitKeepServices: 'Zamknij Happier (usługi w tle nadal działają)',
    trayQuitStopServices: 'Zamknij Happier i zatrzymaj usługi w tle',
    trayOpenInHappier: 'Otwórz w Happier',
    traySettings: 'Ustawienia…',
    trayStartAtLogin: 'Uruchamiaj przy logowaniu',
    trayStopAndQuit: 'Zamknij Happier (zatrzymaj usługi w tle)',
    trayStart: 'Uruchom',
    trayRestart: 'Uruchom ponownie',
    trayStop: 'Zatrzymaj',
    trayUserOwned: 'Skonfigurowane poza Happier',
    trayChecking: 'Sprawdzanie usług w tle…',
    trayReadFailed: 'Nie udało się odczytać usług w tle',
    trayIncomplete: 'Nie udało się odczytać niektórych usług w tle',
    trayNoServices: 'Ten komputer nie jest jeszcze skonfigurowany',
    trayWorking: 'Trwa…',
    trayStopConfirmTitle: ({ relay }: { relay: string }) => `Zatrzymać usługę Happier w tle dla ${relay}?`,
    trayStopConfirmBody: ({ relay }: { relay: string }) => `Sesje agentów działające na tym komputerze dla ${relay} zostaną zakończone, a telefon i przeglądarka nie dosięgną go tam, dopóki usługa nie uruchomi się ponownie.`,
    trayStopAllConfirmTitle: 'Zatrzymać usługi Happier w tle i zakończyć?',
    trayStopAllConfirmBody: 'Sesje agentów działające na tym komputerze zostaną zakończone, a telefon i przeglądarka nie dosięgną go, dopóki nie otworzysz Happier ponownie.',
    trayStopConfirmAction: 'Zatrzymaj',
    trayActionFailedTitle: 'Nie udało się',
    trayQuitWaitForSystemTasks: "Happier nadal konfiguruje lub usuwa komponenty. Poczekaj na zakończenie, a następnie spróbuj ponownie zamknąć aplikację.",
    trayLoginItemFailed: 'Nie udało się zaktualizować elementu logowania Happier',
    traySessions: ({ count }: { count: string }) => `Sesje: ${count}`,
    closeStopTitle: 'Sesje agenta wciąż działają',
    closeStopBody: 'Zamknięcie Happier zatrzymuje usługę w tle na tym komputerze i kończy działające tu sesje.',
    closeStopUnknownTitle: 'Zatrzymać usługę w tle?',
    closeStopUnknownBody: 'Happier nie widzi, które sesje działają na tym komputerze. Zamknięcie zatrzyma usługę w tle i zakończy te, które działają.',
    closeStopConfirm: 'Zatrzymaj mimo to',
    closeStopKeep: 'Zostaw uruchomioną',
    closeStopFailedBody: 'Happier nie mógł zatrzymać usług w tle, więc zostaje na pasku menu lub w zasobniku systemowym, skąd możesz spróbować ponownie.',
  },

  settingsPets: {
    title: 'Zwierzaki',
    previewTitle: 'Towarzysz Blink',
    previewSubtitle: 'Mały towarzysz dla stanu sesji i uwagi wymaganej przy przeglądzie.',
    disabledTitle: 'Zwierzaki są wyłączone',
    disabledSubtitle: 'Włącz Zwierzaki w funkcjach, aby używać towarzyszy na tym urządzeniu.',
    disabledByServerTitle: 'Ten serwer wyłączył zwierzaki',
    disabledByServerSubtitle: 'Administrator wyłączył towarzyszy-zwierzaki dla tego serwera.',
    accountTitle: 'Domyślne ustawienie konta',
    enabledTitle: 'Włącz zwierzaki',
    enabledSubtitle: 'Pokazuj powierzchnie towarzysza dla tego konta.',
    companionSizeTitle: 'Rozmiar zwierzaka',
    companionSizeSubtitle: 'Dostosuj rozmiar towarzysza na tym urządzeniu.',
    companionSizeValue: ({ percent }: { percent: number }) => `${percent}%`,
    deviceOverrideTitle: 'Używaj na tym urządzeniu',
    deviceOverrideSubtitle: 'Lokalnie nadpisz ustawienie zwierzaka z konta.',
    sourceTitle: 'Źródło zwierzaka',
    builtInSubtitle: 'Wbudowany w Happier.',
    builtInBlinkSubtitle: 'Zamienia sygnały sesji w spokojne małe kontrolki statusu.',
    builtInFurySubtitle: 'Testuje trudne przepływy, zanim trafią na produkcję.',
    builtInMiloSubtitle: 'Pilnuje porządku w UI i drzemie na nieudanych testach.',
    builtInOliSubtitle: 'Wysyła ciche poprawki, zanim build je zauważy.',
    builtInTitiSubtitle: 'Triage’uje notatki release ze skupieniem staff seniora.',
    localLibraryTitle: 'To urządzenie',
    localLibraryFooter: 'Lokalne zwierzaki pozostają na tym urządzeniu, chyba że zaimportujesz je na konto.',
    helpDocsTitle: 'Pomoc zwierzaków',
    helpDocsSubtitle: 'Otwórz dokumentację Happier dotyczącą konfiguracji i rozwiązywania problemów.',
    detectCodexPetsTitle: 'Wykrywaj zwierzaki Codex',
    detectCodexPetsSubtitle: 'Szukaj zgodnych zwierzaków w lokalnych Codex homes.',
    detectedCodexPetsTileSubtitle: 'Znaleziony w Codex i gotowy do dołączenia do tego urządzenia.',
    detectedCodexPetsEmptyTitle: 'Nie znaleziono zwierzaków Codex',
    detectedCodexPetsEmptySubtitle: 'Utwórz jednego w Codex, a potem uruchom wykrywanie ponownie.',
    detectedCodexPetsErrorTitle: 'Nie udało się wykryć zwierzaków Codex',
    detectedCodexPetsErrorSubtitle: 'Sprawdź, czy daemon jest połączony, i spróbuj ponownie.',
    detectedCodexPetsNoTargetTitle: 'Brak dostępnego daemona',
    detectedCodexPetsNoTargetSubtitle: 'Uruchom Happier na tym komputerze, a potem ponownie wykryj zwierzaki Codex.',
    detectedCodexPetsDaemonMismatchTitle: 'Zaktualizuj daemon, aby wykrywać zwierzaki',
    detectedCodexPetsDaemonMismatchSubtitle: 'Ten daemon nie udostępnia jeszcze wykrywania zwierzaków. Odśwież stack i spróbuj ponownie.',
    useOnThisDeviceTitle: 'Używaj na tym urządzeniu',
    useOnThisDeviceSubtitle: 'Wybierz lokalnego zwierzaka bez zmiany domyślnego ustawienia konta.',
    importedLocalSubtitle: 'Zaimportowany z Codex na tym urządzeniu.',
    removeFromDeviceTitle: 'Usuń z urządzenia',
    removeFromDeviceSubtitle: 'Usuń tego lokalnego zwierzaka z tego urządzenia.',
    accountLibraryTitle: 'Biblioteka konta',
    accountLibraryFooter: 'Zsynchronizowane zwierzaki są dostępne na zalogowanych urządzeniach.',
    accountPetTileSubtitle: 'Zsynchronizowany z Twojego konta.',
    removeFromDeviceDaemonErrorTitle: 'Usunięto lokalnie; czyszczenie demona nie powiodło się',
    removeFromDeviceDaemonErrorSubtitle: ({ code }: { code: string }) => `Zwierzak został usunięty z listy tego urządzenia, ale czyszczenie demona zwróciło ${code}.`,
    importToDeviceDaemonErrorTitle: 'Nie udało się zaimportować zwierzaka',
    importToDeviceDaemonErrorSubtitle: ({ code }: { code: string }) => `Demon nie mógł zaimportować tego zwierzaka. Wykryj ponownie zwierzaki Codex i spróbuj jeszcze raz. (${code})`,
    importToAccountTitle: 'Importuj na konto',
    importToAccountSubtitle: 'Prześlij zgodnego lokalnego zwierzaka do użycia na wielu urządzeniach.',
    desktopOverlayTitle: 'Nakładka pulpitu',
    overlayTrayTitle: 'Aktywność zwierzaka',
    overlayStatusWaiting: 'Oczekuje',
    overlayStatusFailed: 'Niepowodzenie',
    overlayStatusReview: 'Przegląd',
    overlayStatusRunning: 'Uruchomione',
    overlayQuickReplyPlaceholder: 'Szybka odpowiedź',
    overlayReplyAction: 'Odpowiedz',
    overlayQuickReplyAction: 'Wyślij szybką odpowiedź',
    overlayDismissAction: 'Odrzuć aktywność',
    overlayTuckAction: 'Schowaj',
    overlayClosePetAction: 'Zamknij zwierzaka',
    desktopOverlayEnabledTitle: 'Włącz nakładkę pulpitu',
    desktopOverlayEnabledSubtitle: 'Pokazuj zwierzaka w przezroczystym oknie towarzysza na pulpicie.',
    desktopOverlayDeviceOverrideTitle: 'Nakładka pulpitu na tym urządzeniu',
    desktopOverlayVisibilityModeTitle: 'Widoczność nakładki na tym urządzeniu',
    desktopOverlayVisibilityModeSubtitle: 'Wybierz, kiedy lokalnie pokazywać zwierzaka na pulpicie.',
    desktopOverlayResetPositionTitle: 'Resetuj pozycję',
    desktopOverlayResetPositionSubtitle: 'Przenieś nakładkę z powrotem do prawego dolnego rogu.',
    overrideInherit: 'Wartość konta',
    overrideEnabled: 'Włączone',
    overrideDisabled: 'Wyłączone',
    visibilityModeInherit: 'Wartość konta',
    visibilityModeAlwaysWhenEnabled: 'Zawsze po włączeniu',
    visibilityModeAttentionOrActive: 'Uwaga lub aktywność',
    visibilityModeAttentionOnly: 'Tylko uwaga',
  },

  settingsNotifications: {
        mutePhoneWhenComputerFocusedTitle: "Wycisz telefon, gdy używasz komputera",
        mutePhoneWhenComputerFocusedSubtitle: "Wycisz powiadomienia Gotowe i prośby, gdy dowolne okno Happier na komputerze ma fokus. Powiadomienia wracają, gdy żadne okno na komputerze nie ma fokusu.",
    badges: {
      title: 'Odznaki na tym urządzeniu',
      footer: 'Wybierz, które działania mają wpływać na odznakę ikony aplikacji na tym urządzeniu.',
      enabledTitle: 'Włącz odznaki',
      enabledSubtitle: 'Pokazuj odznakę ikony aplikacji, gdy aktywność wymaga uwagi',
      unreadTitle: 'Nieprzeczytane sesje',
      unreadSubtitle: 'Zliczaj sesje z nieprzeczytaną aktywnością w transkrypcie',
      permissionRequestsTitle: 'Prośby o uprawnienia',
      permissionRequestsSubtitle: 'Zliczaj sesje czekające na zatwierdzenie',
      userActionsTitle: 'Prośby o akcję',
      userActionsSubtitle: 'Zliczaj sesje czekające na odpowiedź lub potwierdzenie',
      queuedTitle: 'Zakolejkowane dane wejściowe użytkownika',
      queuedSubtitle: 'Zliczaj sesje z zakolejkowaną pracą, którą nadal trzeba wysłać',
      friendRequestsTitle: 'Prośby znajomych',
      friendRequestsSubtitle: 'Dodawaj przychodzące prośby znajomych do liczbowej odznaki',
      desktopDotTitle: 'Kropka dokowania na pulpicie',
      desktopDotSubtitle: 'Na komputerze pokazuj kropkę, gdy istnieje tylko nienumeryczna aktywność skrzynki odbiorczej',
    },
    local: {
      title: 'Powiadomienia lokalne na tym urządzeniu',
      footer: 'Te ustawienia wpływają na to, jak powiadomienia wyglądają na tym konkretnym urządzeniu.',
      enabledSubtitle: 'Zezwól temu urządzeniu na wyświetlanie lokalnych powiadomień',
      readyTitle: 'Gotowe',
      readySubtitle: 'Pokazuj lokalne powiadomienie, gdy tura się kończy',
      readyPreviewTitle: 'Podglądy wiadomości gotowości',
      readyPreviewSubtitle: 'Uwzględniaj najnowszą wiadomość asystenta w powiadomieniach gotowości na tym urządzeniu',
      requestPreviewTitle: "Podgląd próśb",
      requestPreviewSubtitle: "Uwzględniaj polecenia wymagające zgody, pytania i opcje odpowiedzi. Mogą pojawić się na ekranie blokady.",
      permissionRequestsTitle: 'Prośby o uprawnienia',
      permissionRequestsSubtitle: 'Pokazuj lokalne powiadomienie, gdy sesja wymaga zatwierdzenia',
      userActionsTitle: 'Prośby o akcję',
      userActionsSubtitle: 'Pokazuj lokalne powiadomienie, gdy sesja wymaga Twojego wkładu',
    },
    desktop: {
      title: 'Powiadomienia desktopowe',
      footer: 'Sprawdza lokalne dostarczanie powiadomień dla tej aplikacji desktopowej.',
      permission: {
        title: 'Uprawnienie systemowe',
        checkingSubtitle: 'Sprawdzanie uprawnienia powiadomień macOS',
        grantedSubtitle: 'macOS pozwala tej aplikacji wysyłać powiadomienia',
        notGrantedSubtitle: 'Stuknij, aby poprosić o uprawnienie powiadomień macOS',
        errorSubtitle: 'Nie można odczytać uprawnienia powiadomień macOS',
      },
    },
    push: {
      title: "Powiadomienia push",
      footer:
        "Te powiadomienia są wysyłane z Twojego CLI przez Expo, gdy sesja wymaga Twojej uwagi.",
      enabledSubtitle: "Zezwól na powiadomienia push dla tego konta",
      troubleshootTitle: "Rozwiązywanie problemów",
      troubleshootSubtitle: "Sprawdź uprawnienia i zarejestrowane urządzenia",
    },
    connectedServices: {
      title: "Odzyskiwanie dostawcy",
      footer: "Kontroluje powiadomienia o przełączaniu kont i odzyskiwaniu limitu.",
      accountSwitch: {
        title: "Przełączenia kont",
        subtitle: "Powiadamiaj, gdy Happier automatycznie przełączy dostawcę na inne połączone konto",
      },
      quotaBlocked: {
        title: "Limit zablokowany",
        subtitle: "Powiadamiaj, gdy dostawca nie może kontynuować, bo limit się wyczerpał",
      },
      quotaRecovered: {
        title: "Limit odzyskany",
        subtitle: "Powiadamiaj, gdy zablokowany dostawca może znowu kontynuować",
      },
    },
    pushPriming: {
        title: 'Włączyć powiadomienia?',
        body: 'Happier może informować, gdy agent zakończy pracę, potrzebuje decyzji o uprawnieniach lub czeka na Ciebie. Możesz to zmienić w każdej chwili w Ustawieniach.',
        accept: 'Włącz',
        decline: 'Nie teraz',
        blockedTitle: 'Powiadomienia są zablokowane',
        blockedBody: 'Powiadomienia dla tej aplikacji są wyłączone w ustawieniach systemu. Otwórz ustawienia, aby je zezwolić.',
        openSettings: 'Otwórz ustawienia',
        openSettingsFailed: 'Nie udało się otworzyć ustawień systemu.',
    },
    pushTroubleshooting: {
            remoteTest: {
                title: "Wyślij zdalny test",
                subtitle: "Wyślij prawdziwe powiadomienie push na ten telefon przez komputer połączony z tym Home.",
                notRegistered: "Zarejestruj token tego telefonu i spróbuj ponownie.",
                noMachine: "Połącz komputer z tym Home, aby wysłać zdalny test.",
                accepted: "Usługa push przyjęła test. Nie potwierdza to odbioru ani wyświetlenia na telefonie. Sprawdź powiadomienia.",
                rejected: "Usługa push nie potwierdziła przyjęcia. Sprawdź powiadomienia i rejestrację przed ponowną próbą.",
                invalidCredentials: "Dostawca push odrzucił dane uwierzytelniające tej aplikacji. Sprawdź konfigurację APNs lub FCM.",
                unsupported: "Zaktualizuj CLI Happier na połączonym komputerze, aby wysyłać zdalne testy.",
                unconfirmed: "Nie udało się potwierdzić wyniku. Żądanie może się jeszcze zakończyć; sprawdź powiadomienia przed ponowną próbą.",
            },
      status: {
        title: "Stan",
        footer: "Sprawdza ustawienie konta, uprawnienie systemu i rejestrację na serwerze.",
        accountSettingTitle: "Ustawienie konta",
        accountSettingEnabledSubtitle: "Powiadomienia push są włączone dla tego konta",
        accountSettingDisabledSubtitle: "Powiadomienia push są wyłączone dla tego konta",
      },
      permission: {
        title: "Uprawnienie",
        loading: "Ładowanie…",
        loadingSubtitle: "Sprawdzanie uprawnień powiadomień",
        runtimeUnavailable: 'Niedostępne',
        runtimeUnavailableSubtitle: 'Nie udało się połączyć z usługą powiadomień na tym urządzeniu.',
        runtimeTimeoutSubtitle: 'Usługa powiadomień nie odpowiedziała. Sprawdź połączenie z serwerem deweloperskim i spróbuj ponownie.',
        unsupported: "Nieobsługiwane",
        unsupportedSubtitle: "Uprawnienia push nie są dostępne w web.",
        allowed: "Dozwolone",
        allowedSubtitle: "Powiadomienia są dozwolone dla tej aplikacji.",
        denied: "Odmówione",
        notRequested: "Niepoproszone",
        canAskAgainSubtitle: "Dotknij, aby poprosić o uprawnienie.",
        openSettingsSubtitle: "Dotknij, aby otworzyć ustawienia systemu.",
      },
      token: {
        title: "To urządzenie",
        subtitle: ({ fingerprint }: { fingerprint: string }) =>
          `Aktualny token: ${fingerprint}`,
        unavailableSubtitle: "Nie można odczytać tokenu push Expo.",
        checkingSubtitle: 'Odczytywanie tokenu tego urządzenia…',
        runtimeUnavailableSubtitle: 'Nie udało się połączyć z usługą powiadomień na tym urządzeniu.',
        runtimeTimeoutSubtitle: 'Usługa powiadomień nie odpowiedziała na czas.',
        deviceUnavailableSubtitle: 'Ta kompilacja nie może dostarczyć tokenu push. Sprawdź, czy powiadomienia push są włączone dla tej kompilacji.',
        registered: "Zarejestrowany",
      },
      actions: {
        title: "Akcje",
        footer: "Użyj tych kroków, jeśli powiadomienia push nie docierają.",
        requestPermissionTitle: "Poproś o uprawnienie",
        requestPermissionSubtitle: "Poproś system o uprawnienia do powiadomień.",
        reregisterTitle: "Zarejestruj token ponownie",
        reregisterSubtitle: "Wyślij ponownie token tego urządzenia na serwer.",
        refreshTitle: "Odśwież",
        refreshSubtitle: "Przeładuj uprawnienie, token i urządzenia na serwerze.",
      },
      devices: {
        title: "Zarejestrowane urządzenia",
        footer: ({ count, serverUrl }: { count: string; serverUrl: string }) =>
          `${serverUrl} — tokeny: ${count}`,
        emptyTitle: "Brak urządzeń",
        emptySubtitle: "Na serwerze nie ma zarejestrowanych tokenów push dla tego konta.",
        clientServerUrl: ({ url }: { url: string }) => `Serwer: ${url}`,
        registeredAt: ({ at }: { at: string }) => `Zarejestrowano: ${at}`,
        lastSeenAt: ({ at }: { at: string }) => `Ostatnio widziano: ${at}`,
        thisDevice: "To urządzenie",
      },
      loadError: "Nie udało się załadować stanu powiadomień push.",
      authRequired: "Zaloguj się, aby zarządzać powiadomieniami push.",
      remove: {
        confirmTitle: "Usuń urządzenie",
        confirmBody: ({ fingerprint }: { fingerprint: string }) =>
          `Usunąć token push ${fingerprint}?`,
        error: "Nie udało się usunąć tokenu push.",
      },
    },
    webhooks: {
      title: 'Powiadomienia webhook',
      footer: 'Wysyłaj zdalne powiadomienia o aktywności do dodatkowych endpointów webhook na tym koncie.',
      addTitle: 'Dodaj webhook',
      addSubtitle: 'Dostarczaj powiadomienia do innego endpointu',
      emptyTitle: 'Brak kanałów webhook',
      emptySubtitle: 'Dodaj webhook, aby dostarczać zdalne zdarzenia aktywności poza Expo push.',
      enabledTitle: 'Włącz webhook',
      enabledSubtitle: 'Powiadomienia webhook są włączone',
      disabledSubtitle: 'Powiadomienia webhook są wyłączone',
      channelEnabledSubtitle: 'Zezwól temu endpointowi na otrzymywanie powiadomień o aktywności',
      urlPromptTitle: 'URL webhooka',
      urlPromptSubtitle: 'Wpisz docelowy URL dla tego webhooka powiadomień.',
      urlPromptPlaceholder: 'https://hooks.example.test/notify',
      invalidUrlTitle: 'Nieprawidłowy URL webhooka',
      invalidUrlSubtitle: 'Wpisz prawidłowy URL HTTP lub HTTPS.',
      deleteTitle: 'Usuń webhook',
      deleteConfirm: ({ url }: { url: string }) =>
        `Przestać wysyłać powiadomienia do ${url}?`,
      signingSecretTitle: 'Sekret podpisu',
      signingSecretEmptySubtitle: 'Dodaj wspólny sekret, aby podpisywać payloady webhooka',
      signingSecretConfiguredSubtitle: 'Payloady webhooka są podpisywane wspólnym sekretem',
      signingSecretPromptTitle: 'Sekret podpisu webhooka',
      signingSecretPromptSubtitleAdd: 'Wpisz wspólny sekret, aby podpisywać ten payload webhooka.',
      signingSecretPromptSubtitleReplace: 'Wpisz nowy wspólny sekret, aby zastąpić istniejący sekret podpisu.',
      signingSecretPromptPlaceholder: 'shared-secret',
      signingSecretClearAction: 'Wyczyść sekret',
      readyTitle: 'Gotowe',
      readySubtitle: 'Wysyłaj, gdy tura się kończy, a agent czeka na Twoją komendę',
      readyPreviewTitle: 'Podglądy wiadomości gotowości',
      readyPreviewSubtitle: 'Uwzględniaj najnowszy tekst wiadomości asystenta w powiadomieniach gotowości dla tego webhooka',
      requestPreviewTitle: "Podgląd próśb",
      requestPreviewSubtitle: "Uwzględniaj polecenia wymagające zgody, pytania i opcje odpowiedzi w danych tego webhooka.",
      permissionRequestsTitle: 'Prośby o uprawnienia',
      permissionRequestsSubtitle: 'Wysyłaj, gdy sesja czeka na zatwierdzenie',
      userActionsTitle: 'Prośby o akcję',
      userActionsSubtitle: 'Wysyłaj, gdy sesja potrzebuje odpowiedzi lub potwierdzenia',
    },
    foregroundBehavior: {
      title: "Powiadomienia w aplikacji",
      footer:
        "Kontroluje powiadomienia podczas korzystania z aplikacji. Powiadomienia dla aktualnie przeglądanej sesji są zawsze wyciszane.",
      full: "Pełne",
      fullDescription: "Pokaż baner i odtwórz dźwięk",
      silent: "Ciche",
      silentDescription: "Pokaż baner bez dźwięku",
      off: "Wyłączone",
      offDescription: "Tylko plakietka, bez banera",
    },
    types: {
      title: "Typy",
      footer:
        "Wyłącz poszczególne typy, jeśli chcesz tylko wybrane alerty.",
      ready: {
        title: "Gotowe",
        subtitle:
          "Powiadamiaj, gdy tura się kończy i agent czeka na Twoją komendę",
      },
      readyPreview: {
        title: 'Podglądy wiadomości gotowości',
        subtitle: 'Uwzględniaj najnowszy tekst wiadomości asystenta w powiadomieniach push dla tur gotowości',
      },
      requestPreview: {
          title: "Podgląd próśb",
          subtitle: "Uwzględniaj polecenia wymagające zgody, pytania i opcje odpowiedzi. Mogą pojawić się na ekranie blokady.",
      },
      permissionRequests: {
        title: "Prośby o uprawnienia",
        subtitle:
          "Powiadamiaj, gdy sesja jest zablokowana i czeka na zatwierdzenie",
      },
      userActions: {
        title: "Prośby o akcję",
        subtitle:
          "Powiadamiaj, gdy sesja wymaga odpowiedzi lub potwierdzenia",
      },
    },
  },

    notifications: {
        permissionActionNeedsReview: "Nie udało się potwierdzić odpowiedzi wysłanej z powiadomienia. Sprawdź oczekujące prośby, zanim odpowiesz ponownie.",
        permissionActionReviewUnavailable: "Nie udało się otworzyć Home i konta tej odpowiedzi. Sprawdź połączenie i logowanie w Ustawieniach, a następnie oczekujące prośby.",
      actions: {
            reviewPendingRequests: "Sprawdź oczekujące prośby",
            questionReply: "Odpowiedz",
            questionPlaceholder: "Twoja odpowiedź",
        allow: 'Zezwól',
        deny: 'Odmów',
        answer: 'Odpowiedz',
      },
    activity: {
        defaultSessionTitle: "Sesja",
        readyFallbackBody: "Tura zakończona. Otwórz sesję, aby kontynuować.",
        permissionFallbackBody: "Wymagane zatwierdzenie.",
        userActionFallbackBody: "Ta sesja wymaga Twojego wkładu.",
        requestLabels: {
            command: "Polecenie",
            file: "Plik",
            selectOne: "Wybierz jedną odpowiedź",
            selectMultiple: "Wybierz kilka odpowiedzi",
            customAnswer: "Można wpisać własną odpowiedź",
            localMessages: "Wiadomości lokalne",
            remoteMessages: "Wiadomości zdalne",
        },
      },
      channels: {
        default: 'Domyślne',
        permissionRequests: 'Prośby o uprawnienia',
        userActionRequests: 'Prośby o działanie',
      },
    },

  settingsProviders: {
        sessionRetention: {
            invalidSettings: "Napraw nieprawidłowy JSON ustawień Claude i połącz komputer ponownie.",
            permissionDenied: "Zezwól na dostęp do pliku ustawień Claude i połącz komputer ponownie.",
            writeFailed: "Nie udało się zapisać ustawień Claude. Sprawdź dostęp do pliku i połącz komputer ponownie.",
            managedUnreadable: "Nie udało się odczytać ustawień organizacji. Przed zmianą przechowywania sprawdź uprawnienia w Claude.",
            group: "Grupa",
            title: "Przechowywanie sesji",
            footer: "Ustaw przechowywanie historii Claude na poziomie użytkownika na swoich maszynach. Ustawienia projektu, organizacji lub jawne ustawienia uruchamiania mogą je zastąpić.",
            policy: "Zachowaj lokalną historię",
            unmanaged: "Zachowaj obecne ustawienia",
            unmanagedHint: "Przestań zarządzać przechowywaniem; wcześniejsze zmiany pozostają.",
            providerDefault: "Domyślne Claude",
            providerDefaultHint: "Usuń okres użytkownika i użyj wartości domyślnej Claude.",
            year: "1 rok (365 dni)",
            century: "100 lat (36 500 dni)",
            custom: "Własna liczba dni",
            customDays: "Liczba dni",
            invalidDays: "Wpisz dodatnią całkowitą liczbę dni.",
            machines: "Stan komputerów",
            noMachines: "Tutaj pojawią się sparowane komputery.",
            native: "Natywny Claude",
            profile: "Profil",
            applied: "Skonfigurowano",
            unmanagedStatus: "Niezarządzane",
            pending: "Oczekiwanie na komputer",
            unknown: "Zaktualizuj daemon, aby zobaczyć stan",
            error: "Nie udało się zastosować przechowywania",
            managed: "Zasady organizacji mogą zastąpić okres przechowywania",
            offline: "Offline · ostatni potwierdzony stan",
            confirmTitle: "Skrócić przechowywanie Claude?",
            confirmBody: "Krótszy okres może pozwolić Claude usunąć starszą lokalną historię. Usuniętej historii nie można odzyskać. Ustawienia projektu lub organizacji mogą zastąpić to ustawienie.",
            confirmAction: "Zastosuj przechowywanie",
        },
        title: "Ustawienia dostawcy AI",
        entrySubtitle: "Skonfiguruj opcje specyficzne dla dostawcy",
        footer:
        "Skonfiguruj opcje specyficzne dla dostawcy. Te ustawienia mogą wpływać na zachowanie sesji.",
      configuration: 'Konfiguracja',
      cliConnection: 'Połączenie CLI',
      capabilities: 'Możliwości',
      models: 'Modele',
      providerSubtitle: "Ustawienia specyficzne dla dostawcy",
      stateEnabled: "Włączone",
      stateDisabled: "Wyłączone",
      channelStable: "Stabilny",
      channelExperimental: "Eksperymentalny",
      supported: "Obsługiwane",
      notSupported: "Nieobsługiwane",
      allowed: "Dozwolone",
      notAllowed: "Niedozwolone",
      notAvailable: "Niedostępne",
      enabledTitle: "Włączone",
      enabledSubtitle: "Używaj tego backendu w selektorach, profilach i sesjach",
      releaseChannelTitle: "Kanał wydań",
      capabilitiesTitle: "Możliwości",
      resumeSupportTitle: "Obsługa wznawiania",
      sessionModeSupportTitle: "Obsługa trybu sesji",
      runtimeModeSwitchingTitle: "Przełączanie trybu w czasie działania",
      localControlTitle: "Sterowanie lokalne",
      resumeSupportSupported: "Obsługiwane",
      resumeSupportSupportedExperimental: "Obsługiwane (eksperymentalne)",
      resumeSupportNotSupported: "Nieobsługiwane",
      sessionModeNone: "Brak trybów ACP",
      sessionModeAcpPolicyPresets: "Presety polityk ACP",
      sessionModeAcpAgentModes: "Tryby agenta ACP",
      sessionModeDynamicPolicyModes: "Dynamiczne tryby polityk",
      sessionModeDynamicAgentModes: "Dynamiczne tryby agenta",
      sessionModeStaticAgentModes: "Statyczne tryby agenta",
      runtimeSwitchNone: "Brak przełączania w runtime",
      runtimeSwitchMetadataGating: "Kontrolowane metadanymi",
      runtimeSwitchAcpSetSessionMode: "ACP: setSessionMode",
      runtimeSwitchSessionModeApi: "API trybu sesji",
      runtimeSwitchProviderNative: "Natywne dla dostawcy",
      modelsTitle: "Modele",
      modelSelectionTitle: "Wybór modelu",
      freeformModelIdsTitle: "Dowolne identyfikatory modeli",
      defaultModelTitle: "Model domyślny",
      catalogModelListTitle: "Lista modeli katalogu",
      catalogModelListEmpty: "Brak dostępnych modeli katalogu",
      dynamicModelProbeTitle: "Dynamiczne wykrywanie modeli",
      dynamicModelProbeAuto: "Automatycznie",
      dynamicModelProbeStaticOnly: "Tylko statyczne",
      nonAcpApplyScopeTitle: "Zakres stosowania modelu (bez ACP)",
      nonAcpApplyScopeSpawnOnly: "Stosuj przy starcie sesji",
      nonAcpApplyScopeNextPrompt: "Stosuj przy następnym poleceniu",
      acpApplyBehaviorTitle: "Sposób stosowania modelu (ACP)",
      acpApplyBehaviorSetModel: "Ustawiaj model na żywo",
      acpApplyBehaviorRestartSession: "Restartuj sesję",
      acpConfigOptionTitle: "Id opcji konfiguracji modelu ACP",
      cliConnectionTitle: "CLI i połączenie",
      targetMachineTitle: "Maszyna docelowa",
      detectedCliTitle: "Wykryte CLI",
      installSetupTitle: "Instalacja / konfiguracja",
      installInfoSeeSetupGuide: "Zobacz przewodnik konfiguracji",
      installInfoUseProviderCliInstaller: "Użyj instalatora CLI dostawcy",
      setup: {
        selectionFooter: "Wybierz jednego lub więcej dostawców i ukończ ich po kolei na wybranej maszynie.",
        startTitle: "Skonfiguruj dostawców",
        startDescription: "Dodaj wybranych dostawców do kolejki i przejdź przez instalację oraz logowanie w jednym kanonicznym przepływie.",
        queueTitle: "Kolejka konfiguracji dostawców",
        queueDescription: ({ provider }: { provider: string }) => `Zakończ ${provider}, a następnie przejdź do kolejnego dostawcy w kolejce.`,
        activeDescription: "Aktualny dostawca w kolejce konfiguracji",
        activeStatus: "W toku",
        completedStatus: "Ukończono",
        skippedStatus: "Pominięto",
        skipAction: "Pomiń tego dostawcę",
        completedTitle: "Konfiguracja dostawcy zakończona",
        completedDescription: "To już koniec kolejki wybranych dostawców.",
      },
      cliSourcePreference: {
        title: "Preferencja źródła CLI",
        subtitle:
          "Wybierz, czy Happier ma preferować systemowe CLI czy zarządzaną instalację, gdy oba są dostępne.",
        options: {
          systemFirst: {
            title: "Najpierw instalacja systemowa",
            subtitle: "Preferuj CLI już zainstalowane na tej maszynie.",
          },
          managedFirst: {
            title: "Najpierw instalacja zarządzana",
            subtitle: "Preferuj CLI zainstalowane przez Happier dla tego dostawcy.",
          },
        },
      },
      cliInstaller: {
        installTitle: ({ provider }: { provider: string }) =>
          `Zainstaluj ${provider} CLI`,
        reinstallTitle: ({ provider }: { provider: string }) =>
          `Zainstaluj ponownie ${provider} CLI`,
        autoInstallUnavailable:
          "Automatyczna instalacja nie jest dostępna dla tej maszyny.",
        installSubtitle:
          "Instaluje CLI dostawcy na wybranej maszynie (best-effort).",
        reinstallSubtitle:
          "Uruchamia ponownie instalator dostawcy nawet jeśli CLI jest już zainstalowane.",
        confirmInstallTitle: ({ provider }: { provider: string }) => `Zainstalować ${provider} CLI?`,
        confirmReinstallTitle: ({ provider }: { provider: string }) => `Zainstalować ponownie ${provider} CLI?`,
        confirmBody: ({ provider }: { provider: string }) =>
          `To uruchomi polecenia instalatora ${provider} na wybranej maszynie. Kontynuuj tylko jeśli ufasz dostawcy.`,
        confirmInstallConfirm: "Zainstaluj",
        confirmReinstallConfirm: "Zainstaluj ponownie",
        noMachineSelected: "Nie wybrano maszyny.",
        installNotSupported: "Instalacja nie jest obsługiwana na tej maszynie.",
        installFailed: "Instalacja nie powiodła się.",
        installed: "Zainstalowano.",
        logPath: ({ logPath }: { logPath: string }) => `Log: ${logPath}`,
      },
      setupGuideUrlTitle: "URL przewodnika konfiguracji",
      authentication: {
        title: "Uwierzytelnianie",
        footer: "Sprawdź stan lokalnego uwierzytelniania CLI i uruchom logowanie, jeśli jest obsługiwane.",
        terminalTitle: "Terminal logowania dostawcy",
        logInTitle: "Zaloguj się",
        logInSubtitle: "Otwórz terminal i uruchom logowanie dostawcy na tej maszynie.",
        reauthenticateTitle: "Uwierzytelnij ponownie",
        reauthenticateSubtitle: "Otwórz terminal i odśwież logowanie dostawcy na tej maszynie.",
        deviceCodeTitle: "Użyj kodu urządzenia",
        deviceCodeSubtitle: "Uwierzytelnij się na maszynie bez interfejsu lub zdalnej za pomocą kodu urządzenia.",
        checkNowTitle: "Sprawdź teraz",
        checkNowSubtitle: "Odśwież wykryty stan lokalnego uwierzytelniania.",
        statusTitle: "Stan",
        loggedInAsTitle: "Zalogowano jako",
        methodTitle: "Metoda uwierzytelniania",
        sourceTitle: "Źródło poświadczeń",
        reasonTitle: "Problem",
        lastCheckedTitle: "Ostatnio sprawdzono",
        stateUnknown: "Nieznany",
        stateLoggedIn: "Zalogowano",
        stateLoggedOut: "Wylogowano",
        methods: {
          apiKeyEnv: "Zmienna środowiskowa klucza API",
          authTokenEnv: "Zmienna środowiskowa tokenu uwierzytelniania",
          credentialsFile: "Plik poświadczeń",
          oauthCli: "Logowanie OAuth w CLI",
          configFile: "Plik konfiguracyjny",
          gcloudAdc: "Domyślne poświadczenia aplikacji Google Cloud",
          unknown: "Nieznany",
        },
        reasons: {
          missingCredentials: "Brak poświadczeń",
          expired: "Poświadczenia wygasły",
          cliMissing: "CLI nie jest zainstalowane",
          probeFailed: "Sprawdzenie stanu nie powiodło się",
          timeout: "Sprawdzenie stanu przekroczyło limit czasu",
          unsupported: "Lokalne uwierzytelnianie nie jest obsługiwane",
          interactiveBlocked: "Logowanie interaktywne jest zablokowane",
          notConfigured: "Nie skonfigurowano",
        },
        sources: {
          environment: "Środowisko",
          file: "Plik",
          command: "Polecenie",
          mixed: "Mieszane",
        },
      },
      connectedServiceTitle: "Połączona usługa",
      notFoundTitle: "Nie znaleziono dostawcy",
      notFoundSubtitle: "Ten dostawca nie ma ekranu ustawień.",
      noOptionsAvailable: "Brak dostępnych opcji",
      invalidNumber: "Nieprawidłowa liczba",
    invalidJson: "Nieprawidłowy JSON",
      plugins: {
            claude: {
                title: "Claude Code",
                responseLocationOptions: {
                    app_and_terminal: { title: "Aplikacja i terminal", subtitle: "Odpowiadaj w aplikacji Happier lub terminalu Claude Code." },
                    app_only: { title: "Prośby w aplikacji", subtitle: "Korzystaj z dotychczasowego sposobu obsługi próśb w aplikacji. Claude może nadal przyjmować odpowiedzi w swoim terminalu." },
                    terminal_only: { title: "Tylko terminal", subtitle: "Odpowiadaj w terminalu Claude Code." },
                },
                sections: {
                    claudeModelDiscovery: {
                        title: "Wykrywanie modeli",
                        footer: "Określa, czy Happier pyta Anthropic o modele dostępne dla wybranego konta Claude."
                    },
                    claudeUnifiedTerminal: {
                        title: "Ujednolicony runtime terminala",
                        footer: "Po włączeniu Happier wysyła prompty do tej samej sesji terminala Claude Code zamiast uruchamiać osobny runner Agent SDK."
                    },
                    claudeCodeExperiments: {
                        title: "Eksperymenty Claude Code",
                        footer: "Te ustawienia dotyczą zarówno lokalnych sesji Claude (terminal), jak i zdalnych sesji Claude (Agent SDK) uruchamianych przez Happier."
                    },
                    claudeIdleReclaim: {
                        title: "Bezczynne sesje",
                        footer: "Następny prompt wznowi tę samą sesję Claude i może potrwać nieco dłużej. Stan w pamięci zostanie zwolniony. Zadania w tle, zaplanowana praca i punkty kontrolne plików utrzymują ją aktywną. Sesje ujednoliconego terminala pozostają aktywne."
                    },
                    claudeRemoteSdk: {
                        title: "Klasyczny runtime (fallback Agent SDK)",
                        footer: "Użyj ścieżki Agent SDK, gdy ujednolicony runtime terminala jest wyłączony albo niedostępny."
                    }
                },
                fields: {
                    claudeDynamicModelProbeEnabled: {
                        title: "Wykrywaj dostępne modele",
                        subtitle: "Pozwala Happier pytać Anthropic przy użyciu wybranego konta Claude. Wyłącz, aby używać wbudowanego katalogu Happier bez odczytywania natywnych poświadczeń Claude Code."
                    },
                    claudeUnifiedTerminalEnabled: {
                        title: "Użyj ujednoliconego runtime terminala",
                        subtitle: "Steruj Claude przez sesję terminala, aby UI i terminal współdzieliły jedno uruchomienie Claude Code."
                    },
                    claudeUnifiedTerminalHost: {
                        title: "Host terminala",
                        subtitle: "Wybierz, jak Happier hostuje współdzieloną sesję terminala Claude.",
                        options: {
                            auto: {
                                title: "Automatycznie",
                                subtitle: "Użyj tmux, gdy jest dostępny; w przeciwnym razie użyj dołączonego zellij."
                            },
                            tmux: {
                                title: "tmux",
                                subtitle: "Użyj systemowej instalacji tmux."
                            },
                            zellij: {
                                title: "zellij",
                                subtitle: "Użyj hosta zellij dołączonego do Happier."
                            }
                        }
                    },
                    claudeUnifiedTerminalQuestionResponseLocation: {
                        title: "Odpowiadanie na pytania",
                        subtitle: "Wybierz, gdzie odpowiadać na pytania podczas sesji ujednoliconego terminala."
                    },
                    claudeUnifiedTerminalPermissionResponseLocation: {
                        title: "Zatwierdzanie próśb o uprawnienia",
                        subtitle: "Wybierz, gdzie zatwierdzać prośby o uprawnienia podczas sesji ujednoliconego terminala."
                    },
                    claudeUnifiedTerminalResumeChoice: {
                        title: "Wznawianie duzych sesji",
                        subtitle: "Wybierz, jak Happier odpowiada, gdy Claude pyta, jak wznowic duza sesje.",
                        options: {
                            ask_every_time: {
                                title: "Pytaj za kazdym razem",
                                subtitle: "Pokazuj akcje uzytkownika w sesji za kazdym razem, gdy Claude zapyta."
                            },
                            resume_from_summary: {
                                title: "Wznow z podsumowania",
                                subtitle: "Uzyj podsumowania Claude, aby szybciej wznowic duza sesje."
                            },
                            resume_full_session: {
                                title: "Wznow pelna sesje",
                                subtitle: "Zaladuj pelny kontekst sesji, gdy Claude zaoferuje wybor."
                            }
                        }
                    },
                    claudeUnifiedTerminalWorkspaceTrust: {
                        title: "Zaufanie do obszaru roboczego",
                        subtitle: "Wybierz, jak Happier ma odpowiadać, gdy Claude pyta, czy zaufać obszarowi roboczemu.",
                        options: {
                            ask_every_time: {
                                title: "Pytaj za każdym razem",
                                subtitle: "Pokaż w sesji dokładne pytanie o zaufanie do obszaru roboczego."
                            },
                            always_trust_happier_workspaces: {
                                title: "Zawsze ufaj obszarom roboczym Happier",
                                subtitle: "Ufaj bieżącemu ponownie przechwyconemu monitowi Claude dla obszarów roboczych otwartych przez Happier."
                            },
                            always_reject_happier_workspaces: {
                                title: "Zawsze odrzucaj obszary robocze Happier",
                                subtitle: "Odrzucaj bieżący ponownie przechwycony monit Claude dla obszarów roboczych otwartych przez Happier."
                            }
                        }
                    },
                    claudeCodeIncludeInNativeHistory: {
                        title: "Pokaż sesje w Claude Code",
                        subtitle: "Używaj identyfikacji Happier dla nowych sesji Claude, także z Agent SDK. Wyłączenie zachowuje domyślne ustawienia środowiska."
                    },
                    claudeCodeExperimentalAgentTeamsEnabled: {
                        title: "Wymuś włączenie Agent Teams",
                        subtitle: "Włącza eksperymentalne Agent Teams w Claude Code (rój agentów) we wszystkich sesjach Claude uruchamianych przez Happier."
                    },
                    claudeRemoteIdleReclaimEnabled: {
                        title: "Zwalniaj bezczynne procesy Claude",
                        subtitle: "Zwalniaj pamięć po okresie bezczynności. Domyślnie wyłączone."
                    },
                    claudeRemoteIdleReclaimTimeoutMinutes: {
                        title: "Czas bezczynności (minuty)",
                        subtitle: "Wybierz, jak długo zdalna sesja Claude z włączoną opcją pozostaje gotowa."
                    },
                    claudeRemoteAgentSdkEnabled: {
                        title: "Użyj fallbacku Agent SDK",
                        subtitle: "Gdy ujednolicony runtime terminala jest wyłączony, kieruj sesje Claude kontrolowane przez Happier przez Agent SDK."
                    },
                    claudeRemoteDebugEnabled: {
                        title: "Tryb debug",
                        subtitle: "Włącza logi debug Claude Code (odpowiednik --debug)."
                    },
                    claudeRemoteVerboseEnabled: {
                        title: "Szczegółowo",
                        subtitle: "Włącza szczegółowe logowanie (odpowiednik --verbose)."
                    },
                    claudeRemoteDebugCategories: {
                        title: "Kategorie debug",
                        subtitle: "Opcjonalny filtr kategorii. Gdy pusty, Claude loguje wszystkie kategorie debug.",
                        options: {
                            api: {
                                title: "API",
                                subtitle: "Żądania i odpowiedzi HTTP/API."
                            },
                            mcp: {
                                title: "MCP",
                                subtitle: "Połączenia serwerów MCP i ruch narzędzi."
                            },
                            hooks: {
                                title: "Hooks",
                                subtitle: "Cykl życia hooków i uruchamianie poleceń."
                            },
                            file: {
                                title: "Pliki",
                                subtitle: "Operacje systemu plików i helpery plików."
                            },
                            '1p': {
                                title: "1p",
                                subtitle: "Wewnętrzna kategoria first-party."
                            }
                        }
                    },
                    claudeRemoteSettingSourcesV2: {
                        title: "Źródła ustawień",
                        subtitle: "Kontroluje, które ustawienia Claude są ładowane.",
                        options: {
                            user: {
                                title: "Użytkownik",
                                subtitle: "Ładuje globalną konfigurację użytkownika Claude."
                            },
                            project: {
                                title: "Projekt",
                                subtitle: "Ładuje ustawienia repozytorium (w tym CLAUDE.md)."
                            },
                            local: {
                                title: "Lokalne",
                                subtitle: "Ładuje tylko lokalne nadpisania."
                            }
                        }
                    },
                    claudeLocalPermissionBridgeEnabled: {
                        title: "Eksperymentalne: lokalny most uprawnień",
                        subtitle: "Przekazuj prośby o uprawnienia z klasycznych lokalnych sesji Claude do Happier. Sesje ujednoliconego terminala używają powyższych opcji odpowiedzi."
                    },
                    claudeLocalPermissionBridgeWaitIndefinitely: {
                        title: "Trzymaj żądania otwarte do odpowiedzi",
                        subtitle: "Po włączeniu Happier utrzymuje lokalne prośby o uprawnienia Claude w oczekiwaniu, aż zatwierdzisz lub odrzucisz je w interfejsie."
                    },
                    claudeLocalPermissionBridgeTimeoutSeconds: {
                        title: "Opcjonalny limit czasu uprawnień (sekundy)",
                        subtitle: "Używane tylko wtedy, gdy nieograniczone oczekiwanie jest wyłączone. Po tym czasie Happier wraca do terminalowego promptu Claude."
                    },
                    claudeRemoteEnableFileCheckpointing: {
                        title: "Punkty kontrolne plików + /rewind",
                        subtitle: "Włącza punkty kontrolne plików i /rewind (tylko pliki; nie cofa rozmowy). Użyj /checkpoints, aby wyświetlić listę, i /rewind --confirm, aby zastosować (większy narzut)."
                    },
                    claudeRemoteMaxThinkingTokens: {
                        title: "Maksymalna liczba tokenów myślenia",
                        subtitle: "Ogranicza wewnętrzny budżet rozumowania Claude (null = domyślnie)."
                    },
                    claudeRemoteDisableTodos: {
                        title: "Wyłącz TODO",
                        subtitle: "Uniemożliwia Claude tworzenie elementów TODO w trybie zdalnym."
                    },
                    claudeRemoteStrictMcpServerConfig: {
                        title: "Ścisła konfiguracja serwera MCP",
                        subtitle: "Kończy się błędem, jeśli jakakolwiek konfiguracja serwera MCP jest nieprawidłowa."
                    },
                    claudeRemoteAdvancedOptionsJson: {
                        title: "Zaawansowane opcje (JSON)",
                        subtitle: "Zaawansowane nadpisania Agent SDK dla zaawansowanych użytkowników (walidowane po stronie klienta)."
                    }
                }
            },
            opencode: {
                title: "OpenCode",
                sections: {
                    cliGeneration: {
                        title: "Wersja OpenCode",
                        footer: "Tryb automatyczny preferuje opencode, przechodzi na opencode2 i wykrywa API serwera po uruchomieniu. Tryb stabilny zawsze wybiera opencode, ale nadal wykrywa V1 lub V2. V2 preferuje opencode2, a w przeciwnym razie używa opencode z wybranym V2. Narzędzia MCP Happier działają z V2 w trybie ACP; jego API serwera nie obsługuje jeszcze dynamicznej rejestracji MCP."
                    },
                    backendMode: {
                        title: "Tryb backendu",
                        footer: "Tryb serwerowy odblokowuje pytania i natywny fork. Tryb ACP to starszy tryb awaryjny."
                    },
                    server: {
                        title: "Połączenie z serwerem",
                        footer: "Pozostaw puste, aby użyć zarządzanego przez Happier cyklu życia serwera OpenCode. Ustaw bezwzględny adres URL http(s), aby połączyć się z istniejącym serwerem OpenCode."
                    }
                },
                fields: {
                    opencodeCliGeneration: {
                        title: "Generacja CLI",
                        subtitle: "Wybierz zainstalowane polecenie OpenCode uruchamiane przez Happier.",
                        options: {
                            auto: { title: "Automatycznie (zalecane)", subtitle: "Preferuje opencode i przechodzi na opencode2." },
                            stable: { title: "Stabilne", subtitle: "Zawsze uruchamia opencode i wykrywa API po uruchomieniu." },
                            v2: { title: "V2", subtitle: "Preferuje opencode2; w przeciwnym razie uruchamia opencode z wybranym V2." }
                        }
                    },
                    opencodeBackendMode: {
                        title: "Tryb backendu OpenCode",
                        subtitle: "Wybierz backend integracyjny.",
                        options: {
                            server: {
                                title: "Serwer (zalecane)",
                                subtitle: "Używa serwerowych API OpenCode dla bogatszych funkcji i większej niezawodności."
                            },
                            acp: {
                                title: "ACP (starsze)",
                                subtitle: "Kieruje OpenCode przez ACP; mniej funkcji."
                            }
                        }
                    },
                    opencodeServerBaseUrl: {
                        title: "URL istniejącego serwera OpenCode",
                        subtitle: "Opcjonalne nadpisanie dla serwera OpenCode zarządzanego przez użytkownika."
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
                        title: "CLI Cursor",
                        footer: "Użyj konkretnego binarium Cursor, gdy automatyczne wykrywanie nie wystarcza. Happier preferuje cursor-agent i może użyć agent jako fallbacku, gdy jest włączony."
                    }
                },
                fields: {
                    cursorBinaryPath: {
                        title: "Ścieżka binarium Cursor",
                        subtitle: "Opcjonalna ścieżka bezwzględna do cursor-agent lub agent."
                    },
                    cursorApiEndpoint: {
                        title: "Endpoint API Cursor",
                        subtitle: "Opcjonalne nadpisanie endpointu API Cursor Agent."
                    },
                    cursorAgentFallbackEnabled: {
                        title: "Zezwalaj na fallback agent",
                        subtitle: "Użyj polecenia agent, gdy cursor-agent nie jest dostępny."
                    }
                }
            },
            customAcp: {
                title: "Własny ACP"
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
                    title: "Używaj natywnego terminala Pi",
                    subtitle: "Dotyczy nowych sesji Pi uruchamianych w terminalu. Automatyczne odczytywanie w trybie natywnym wymaga aktualnej aplikacji Happier.",
                },
            },
            qwen: {
                title: "Qwen Code"
            },
            codex: {
          title: "Codex",
          sections: {
            backendMode: {
              title: "Tryb routingu",
              footer:
                "Wybierz sposób routowania Codex. Serwer aplikacji to zalecany domyślny wybór. Przełączanie lokalne/zdalne i wznawianie działają z Serwerem aplikacji; ACP pozostaje dostępne jako starszy tryb awaryjny.",
            },
            installOverrides: {
              title: "Nadpisania źródła instalacji",
              footer:
                "Opcjonalne. Pozostaw puste, aby użyć domyślnych źródeł instalacji.",
            },
          },
          fields: {
            codexReasoningSummaries: {
                title: "Podsumowania rozumowania",
                footer: "Określa, czy Codex generuje podsumowania, niezależnie od wyświetlania w rozmowie. Dotyczy uruchamiania lub wznawiania sesji. Dostępność zależy od modelu.",
                generation: "Generowanie",
                options: {
                    default: "Użyj konfiguracji Codex lub ustawienia domyślnego modelu.",
                    enabled: "Żądaj podsumowań, jeśli model je obsługuje.",
                    disabled: "Nie generuj podsumowań rozumowania.",
                },
            },
            codexBackendMode: {
              title: "Tryb routingu Codex",
              subtitle: "Wybierz Serwer aplikacji, ACP lub MCP.",
              options: {
                appServer: {
                  title: "Serwer aplikacji",
                  subtitle: "Zalecany oficjalny tryb routingu dla Codex przez Serwer aplikacji",
                },
                acp: {
                  title: "ACP",
                  subtitle: "Kieruj Codex przez ACP (codex-acp)",
                },
                mcp: {
                  title: "MCP",
                  subtitle: "Domyślny tryb Codex MCP",
                },
              },
            },
          },
        },
      },
  },

  workspaceCockpit: {
    openCockpit: 'Otwórz kokpit',
    openClassicView: 'Otwórz widok klasyczny',
    tabs: 'Karty',
    previousSession: 'Poprzednia sesja',
    nextSession: 'Następna sesja',
    sessionPosition: ({ position, total }: { position: number; total: number }) => position + ' z ' + total,
    switchedToSession: ({ name, position, total }: { name: string; position: number; total: number }) => 'Przełączono na ' + name + ', ' + position + ' z ' + total,
  },

  settingsAppearance: {
    appIcon: {
      title: "Ikona aplikacji",
      rowSubtitle: "Wybierz ikonę Happier na tym urządzeniu",
      chooseTitle: "Wybierz ikonę",
      supporterTag: "Dla wspierających",
      introSupporter: "Dziękujemy za wspieranie Happier. Te ikony są Twoje.",
      introLocked: "Sześć ikon to podziękowanie dla wspierających: każda płatność Supporter, w dowolnej kwocie, lub płatny plan odblokowuje je wszystkie.",
      noteIos: "iPhone i iPad proszą o potwierdzenie każdej zmiany.",
      noteAndroid: "Ikona zmieni się, gdy launcher się odświeży. Niektóre launchery usuwają wtedy Happier z ekranu głównego; dodaj go ponownie z listy aplikacji.",
      noteDesktop: "Zmienia ikonę w Docku i na pasku zadań, gdy Happier jest otwarty.",
      failed: "Nie udało się zmienić ikony. Spróbuj ponownie.",
      unsupported: "Ta wersja Happier nie może zmienić ikony. Zaktualizuj aplikację, aby ją wybrać.",
      names: {
        default: "Happier",
        night: "Noc",
        paper: "Papier",
        gold: "Złoto",
        aurora: "Zorza",
        sunrise: "Świt",
        blueprint: "Plan",
        pixel: "Piksel",
      },
    },
    tabBarAppearance: {
      sideRailTitle: "Karty na pasku bocznym",
      sideRailSubtitle: "Wyłącz, aby używać paska kart Happier i gestów przesuwania.",
      title: 'Pasek kart',
      footer: 'Dostosuj dolny pasek kart.',
      showLabels: 'Pokaż etykiety kart',
      size: 'Rozmiar paska kart',
      sizeCompact: 'Kompaktowy',
      sizeRegular: 'Normalny',
      sizeLarge: 'Duży',
    },
    glass: {
      title: 'Powierzchnie szklane',
      footer: 'Użyj półprzezroczystego materiału rozmycia dla pływających szklanych powierzchni — paska kart, przycisku przejścia na dół i innych.',
      enable: 'Rozmycie szkła',
      intensity: 'Intensywność rozmycia',
      intensityLight: 'Lekka',
      intensityRegular: 'Normalna',
      intensityStrong: 'Mocna',
      composer: 'Szklany edytor',
      composerHint: 'Dopasuj do paska kart — użyj jego koloru powierzchni i rzuć cień na edytor wiadomości.',
    },
    tabBarBadges: {
      title: 'Odznaki paska kart',
      footer: 'Wybierz, które odznaki pojawiają się na dolnym pasku kart.',
      gitTitle: 'Odznaka karty Git',
      gitChangedFiles: 'Zmienione pliki',
      gitDiffLines: 'Dodane i usunięte wiersze',
      gitOff: 'Wyłączone',
    },
    ...settingsAppearanceTranslationExtension,
    // Appearance settings screen
    theme: "Motyw",
    themeDescription: "Wybierz preferowaną kolorystykę",
    themeOptions: {
      adaptive: "Adaptacyjny",
      light: "Jasny",
      dark: "Ciemny",
    },
    themeDescriptions: {
      adaptive: "Dopasuj do ustawień systemu",
      light: "Zawsze używaj jasnego motywu",
      dark: "Zawsze używaj ciemnego motywu",
    },
    display: "Wyświetlanie",
    displayDescription: "Kontroluj układ i odstępy",
    contentWidth: "Szerokość treści",
    contentWidthDescription:
      "Wybierz, jak szeroko może rozciągać się główna treść",
    contentWidthOptions: {
      compact: "Kompaktowa",
      compactDescription: "Ogranicz główną treść do 850 px",
      medium: "Średnia",
      mediumDescription: "Pozwól głównej treści osiągać 960 px",
      full: "Pełna szerokość",
      fullDescription: "Użyj dostępnej szerokości okna",
    },
    feedback: "Informacje zwrotne",
    haptics: "Wibracje dotykowe",
    hapticsDescription: "Używaj wibracji przy działaniach i zmianie kolejności na tym urządzeniu.",
    backdropBlur: "Rozmycie tła",
    backdropBlurDescription:
      "Używaj rozmycia tła za modalami i menu. Wyłącz, aby poprawić wydajność przeglądarki.",
    multiPanePanels: "Panele po prawej",
    multiPanePanelsDescription:
      "Pokaż skalowalne panele po prawej stronie dla plików i kontroli wersji (web/tablet)",
    sessionsRightPaneDefaultOpen: "Zawsze pokazuj prawy pasek boczny w sesjach",
    sessionsRightPaneDefaultOpenDescription:
      "Automatycznie otwieraj prawy pasek boczny po wejściu do sesji (web/tablet)",
    detailsPaneTabsBehavior: "Karty edytora",
    detailsPaneTabsBehaviorDescription:
      "Wybierz, jak zachowują się karty plików w panelu edytora",
    detailsPaneTabsBehaviorOptions: {
      preview: "Karta podglądu",
      persistent: "Trwałe karty",
    },
    inlineToolCalls: "Wbudowane wywołania narzędzi",
    inlineToolCallsDescription:
      "Wyświetlaj wywołania narzędzi bezpośrednio w wiadomościach czatu",
    expandTodoLists: "Rozwiń listy zadań",
    expandTodoListsDescription: "Pokazuj wszystkie zadania zamiast tylko zmian",
    showLineNumbersInDiffs: "Pokaż numery linii w różnicach",
    showLineNumbersInDiffsDescription:
      "Wyświetlaj numery linii w różnicach kodu",
    showLineNumbersInToolViews: "Pokaż numery linii w widokach narzędzi",
    showLineNumbersInToolViewsDescription:
      "Wyświetlaj numery linii w różnicach widoków narzędzi",
    chatCodeBlocks: {
        title: 'Bloki kodu na czacie',
        showWrapControls: 'Pokaż przełączniki zawijania',
        showWrapControlsDescription: 'Pokaż przełącznik zawijania w każdym bloku kodu na czacie',
        wrapByDefault: 'Domyślnie zawijaj kod',
        wrapByDefaultDescription: 'Zawijaj długie wiersze w blokach kodu na czacie, chyba że wybierzesz inaczej dla danego bloku',
    },
    wrapLinesInDiffs: "Zawijanie wierszy w widokach kodu",
    wrapLinesInDiffsDescription:
      "Zawijaj długie wiersze w podglądach kodu i edytorach zamiast przewijać je poziomo",
    alwaysShowContextSize: "Zawsze pokazuj rozmiar kontekstu",
    alwaysShowContextSizeDescription:
      "Wyświetlaj użycie kontekstu nawet gdy nie jest blisko limitu",
    agentInputActionBarLayout: "Pasek akcji pola wpisywania",
    agentInputActionBarLayoutDescription:
      "Wybierz, jak wyświetlać chipy akcji nad polem wpisywania",
    agentInputActionBarLayoutOptions: {
      auto: "Automatycznie",
      wrap: "Zawijanie",
      scroll: "Przewijany",
      collapsed: "Zwinięty",
    },
    agentInputChipDensity: "Gęstość chipów akcji",
    agentInputChipDensityDescription:
      "Wybierz, czy chipy akcji pokazują etykiety czy ikony",
    agentInputChipDensityOptions: {
      auto: "Automatycznie",
      labels: "Etykiety",
      icons: "Tylko ikony",
    },
    loadingIndicator: "Wskaźnik ładowania",
    loadingIndicatorStyle: "Styl",
    loadingIndicatorDescription: "Jak wyglądają wskaźniki podczas trwającej pracy",
    loadingIndicatorFooter: "Gdy włączone jest Ograniczenie ruchu, style kropkowe pozostają nieruchome i łagodnie przygasają, a Klasyczny pierścień przestaje się obracać.",
    loadingIndicatorOptions: {
      wave: "Fala",
      handwritten: "Odręczny",
      buildAndRelease: "Buduj i uwolnij",
      relay: "Sztafeta",
      twinStems: "Bliźniacze łodygi",
      slowBreath: "Powolny oddech",
      starfield: "Pole gwiazd",
      sweep: "Omiatanie",
      radar: "Radar",
      ripple: "Zmarszczka",
      aurora: "Zorza",
      hWave: "H · Fala",
      hHandwritten: "H · Odręczny",
      hBuildAndRelease: "H · Buduj i uwolnij",
      hRelay: "H · Sztafeta",
      hTwinStems: "H · Bliźniacze łodygi",
      hSlowBreath: "H · Powolny oddech",
      hStarfield: "H · Pole gwiazd",
      hSweep: "H · Omiatanie",
      hRadar: "H · Radar",
      hRipple: "H · Zmarszczka",
      hAurora: "H · Zorza",
      classicRing: "Klasyczny pierścień",
    },
    loadingIndicatorSpeed: "Szybkość",
    loadingIndicatorSpeedDescription: "Jak szybko światło przechodzi przez kropki",
    loadingIndicatorSpeedOptions: {
      slow: "Wolno",
      normal: "Normalnie",
      fast: "Szybko",
    },
    loadingIndicatorPause: "Pauza",
    loadingIndicatorPauseDescription: "Jak długo kropki odpoczywają przed każdą pętlą",
    loadingIndicatorPauseOptions: {
      none: "Brak",
      short: "Krótka",
      long: "Długa",
    },
    loadingIndicatorPauseUnavailable: "Ten styl zapętla się bez przerwy.",
    loadingIndicatorSpeedUnavailable: "Klasyczny pierścień obraca się we własnym, stałym tempie.",
    avatarStyle: "Styl awatara",
    avatarStyleDescription: "Wybierz wygląd awatara sesji",
    avatarOptions: {
      pixelated: "Pikselowy",
      gradient: "Gradientowy",
      brutalist: "Brutalistyczny",
      meshGradient: "Gradient siatkowy",
      meshGradientOrganic: "Gradient siatkowy: organiczny",
      meshGradientRows: "Gradient siatkowy: rzędy",
      meshGradientColumns: "Gradient siatkowy: kolumny",
      meshGradientDiagonal: "Gradient siatkowy: przekątna",
      meshGradientOval: "Gradient siatkowy: owal",
      meshGradientWaves: "Gradient siatkowy: fale",
      meshGradientSoftNoise: "Gradient siatkowy: miękki szum",
      photoGradient: "Gradient warstwowy",
      photoGradientRows: "Gradient warstwowy: rzędy",
      photoGradientColumns: "Gradient warstwowy: kolumny",
      photoGradientDiagonal: "Gradient warstwowy: przekątna",
      photoGradientWaves: "Gradient warstwowy: fale",
      photoGradientOval: "Gradient warstwowy: owal",
      photoGradientValueNoise: "Gradient warstwowy: miękki szum",
      photoGradientVoronoi: "Gradient warstwowy: komórki",
      photoGradientMeshGrid: "Gradient warstwowy: siatka",
    },
    showFlavorIcons: "Pokaż ikony dostawcy AI",
    showFlavorIconsDescription:
      "Wyświetlaj ikony dostawcy AI na awatarach sesji",
    compactSessionView: "Kompaktowy widok sesji",
    compactSessionViewDescription:
      "Pokazuj aktywne sesje w bardziej zwartym układzie",
    compactSessionViewMinimal: "Minimalny widok kompaktowy",
    compactSessionViewMinimalDescription:
      "Użyj najwęższego układu wiersza sesji",
    text: "Tekst",
    textDescription: "Dostosuj rozmiar tekstu w aplikacji",
    textSize: "Rozmiar tekstu",
    textSizeDescription: "Zwiększ lub zmniejsz tekst",
    textSizeOptions: {
      xxsmall: "Bardzo bardzo mały",
      xsmall: "Bardzo mały",
      small: "Mały",
      default: "Domyślny",
      large: "Duży",
      xlarge: "Bardzo duży",
      xxlarge: "Bardzo bardzo duży",
      huge: "Ogromny",
      giant: "Gigantyczny",
    },
    itemDensity: "Gęstość elementów",
    itemDensityDescription: "Wybierz rozmiar wierszy list i ustawień w całej aplikacji",
    itemDensityOptions: {
      comfortable: "Domyślna",
      comfortableDescription: "Używa standardowego rozmiaru i odstępów wierszy",
      cozy: "Pośrednia",
      cozyDescription: "Używa nieco ciaśniejszych wierszy bez przechodzenia do widoku kompaktowego",
      compact: "Kompaktowa",
      compactDescription: "Wyświetla więcej wierszy na ekranie przy mniejszych odstępach",
    },
  },

  settingsChannelBridges: {
    unsupported: "Mosty kanałów nie są obsługiwane w tym środowisku.",
    enableInFeatures: "Włącz mosty kanałów",
    enableInFeaturesSubtitle: "Mosty kanałów są eksperymentalne i domyślnie wyłączone.",
    description: "Mosty kanałów pozwalają podłączać zewnętrzne czaty (Telegram) do sesji i przekazywać wiadomości do agenta.",
    telegramTitle: "Telegram",
    telegramFooter: "Skonfiguruj Telegram przez CLI, a następnie zarządzaj powiązaniami w Telegramie za pomocą /sessions, /attach, /detach, /help.",
  },

  settingsFeatures: {
    // Features settings screen
    experiments: "Eksperymenty",
    experimentsDescription:
      "Włącz eksperymentalne funkcje, które są nadal w rozwoju. Te funkcje mogą być niestabilne lub zmienić się bez ostrzeżenia.",
    experimentalFeatures: "Funkcje eksperymentalne",
    experimentalFeaturesEnabled: "Funkcje eksperymentalne włączone",
    experimentalFeaturesDisabled: "Używane tylko stabilne funkcje",
    experimentalOptions: "Opcje eksperymentalne",
      experimentalOptionsDescription:
        "Wybierz, które funkcje eksperymentalne są włączone.",
    localTogglesTitle: "Funkcje",
    localTogglesFooter:
      "Lokalne przełączniki funkcji (niezależnie od wsparcia serwera).",
    featureDiagnostics: {
      title: "Diagnostyka funkcji",
      footer:
        "Rozwiązane decyzje funkcji (polityka kompilacji, polityka lokalna, sondy demona/serwera i zakres).",
      decisionUnknown: "nieznane",
      decisionEnabled: "włączone",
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
      expAutomations: "Automatyzacje",
      expAutomationsSubtitle: "Włącz interfejs automatyzacji i harmonogram",
      expExecutionRuns: "Wykonania",
      expExecutionRunsSubtitle:
        "Włącz powierzchnie sterowania wykonaniami (sub-agenci / recenzje)",
      expAttachmentsUploads: "Wysyłanie załączników",
      expAttachmentsUploadsSubtitle:
        "Włącz przesyłanie plików/obrazów, aby agent mógł je czytać z dysku",
      expUsageReporting: "Raport użycia",
      expUsageReportingSubtitle: "Włącz ekrany użycia i raportowania tokenów",
    expScmOperations: "Operacje kontroli wersji",
    expScmOperationsSubtitle:
      "Włącz eksperymentalne operacje zapisu kontroli wersji (stage/commit/push/pull)",
      expFilesReviewComments: "Komentarze przeglądu plików",
      expFilesReviewCommentsSubtitle:
        "Dodawaj komentarze przeglądu na poziomie linii z widoków pliku i diff, a potem wyślij je jako ustrukturyzowaną wiadomość",
      expFilesDiffSyntaxHighlighting: "Podświetlanie składni w diff",
      expFilesDiffSyntaxHighlightingSubtitle:
        "Włącz podświetlanie składni w diff i widokach kodu (z limitami wydajności)",
      expFilesAdvancedSyntaxHighlighting: "Zaawansowane podświetlanie składni",
      expFilesAdvancedSyntaxHighlightingSubtitle:
        "Użyj cięższego, bardziej wiernego podświetlania składni (tylko web, może być wolniejsze)",
      expFilesEditor: "Wbudowany edytor plików",
      expFilesEditorSubtitle:
        "Włącz edycję plików bezpośrednio z przeglądarki plików (Monaco w web/desktop, CodeMirror w native)",
      expMarkdownRichEditor: "Edytor Markdown z formatowaniem",
      expMarkdownRichEditorSubtitle:
        "Włącz edytor Markdown z formatowaniem (WYSIWYG) w edytorze plików, z awaryjnym trybem surowym w razie potrzeby",
      expEmbeddedTerminal: "Wbudowany terminal",
      expEmbeddedTerminalSubtitle:
        "Otwórz prawdziwy terminal w sesjach.",
      expSessionType: "Wybór typu sesji",
      expSessionTypeSubtitle:
        "Pokaż wybór typu sesji (prosta vs worktree)",
      expZen: "Tryb Zen",
      expZenSubtitle: "Włącz wpis nawigacji Zen",
      expVoiceAuthFlow: "Przepływ uwierzytelniania głosu",
      expVoiceAuthFlowSubtitle:
        "Użyj uwierzytelnionego przepływu tokenu głosu (z paywallem)",
    voice: "Głos",
    voiceSubtitle: "Włącz funkcje głosowe",
      expVoiceAgent: "Agent głosowy",
      expVoiceAgentSubtitle:
        "Włącz powierzchnie agenta głosowego oparte o daemon (wymaga wykonań)",
      expConnectedServices: "Połączone usługi",
      expConnectedServicesSubtitle:
        "Włącz ustawienia połączonych usług i powiązania sesji",
      expConnectedServicesQuotas: "Limity połączonych usług",
      expConnectedServicesQuotasSubtitle:
        "Pokaż odznaki limitów i wskaźniki użycia dla połączonych usług",
      expChannelBridges: "Mosty kanałów",
      expChannelBridgesSubtitle: "Połącz Telegram i inne kanały czatu z sesjami Happier (eksperymentalne)",
      expMemorySearch: "Wyszukiwanie pamięci",
      expMemorySearchSubtitle:
        "Włącz ekrany i ustawienia lokalnego wyszukiwania pamięci",
    expSessionsDirect: "Sesje bezpośrednie",
    expSessionsDirectSubtitle: "Wyświetlaj i otwieraj na pasku bocznym bezpośrednie sesje dostawcy",
    expSessionsFolders: "Foldery sesji",
    expSessionsFoldersSubtitle: "Porządkuj sesje Happier z paska bocznego w folderach obszaru roboczego",
    expPetsCompanion: "Zwierzaki",
    expPetsCompanionSubtitle: "Włącz powierzchnie towarzysza Blink i lokalny wybór zwierzaków",
    expFriends: "Znajomi",
    expFriendsSubtitle:
      "Włącz funkcje znajomych (karta Skrzynka odbiorcza i udostępnianie sesji)",
    webFeatures: "Funkcje webowe",
    webFeaturesDescription:
      "Funkcje dostępne tylko w wersji webowej aplikacji.",
    enterToSend: "Enter aby wysłać",
    enterToSendEnabled:
      "Naciśnij Enter, aby wysłać (Shift+Enter dla nowej linii)",
    enterToSendDisabled: "Enter wstawia nową linię",
      historyScope: "Historia wiadomości",
      historyScopePerSession: "Przewijaj historię na sesję",
      historyScopeGlobal: "Przewijaj historię we wszystkich sesjach",
      historyScopeModalTitle: "Historia wiadomości",
      historyScopeModalMessage:
        "Wybierz, czy Strzałka w górę/Strzałka w dół przewija tylko wiadomości wysłane w tej sesji, czy we wszystkich sesjach.",
      historyScopePerSessionOption: "Na sesję",
      historyScopeGlobalOption: "Globalnie",
      commandPalette: "Paleta poleceń",
      commandPaletteEnabled: "Użyj skrótu, aby otworzyć",
      commandPaletteDisabled: "Szybki dostęp do poleceń wyłączony",
      hideInactiveSessions: "Ukryj nieaktywne sesje",
      hideInactiveSessionsSubtitle: "Wyświetlaj tylko aktywne czaty na liście",
      hiddenInactiveSessionsEmptyStateTitle: "Brak aktywnych sesji w tej chwili",
      hiddenInactiveSessionsEmptyStateSubtitle: "Nieaktywne sesje są ukryte na tej liście",
      hiddenInactiveSessionsSectionTitle: "Nieaktywne sesje",
      hiddenInactiveSessionsSectionSubtitle: "Ukryte na głównej liście, ponieważ są tam pokazywane tylko aktywne czaty",
    sessionListGroupGitWorktrees: "Grupuj drzewa robocze Git według repozytorium",
    sessionListGroupGitWorktreesSubtitle: "Zachowaj sesje z tego samego repozytorium razem. Wyłącz, aby grupować według katalogu.",
    sessionListActiveGrouping: "Grupowanie aktywnych sesji",
    sessionListActiveGroupingSubtitle:
      "Wybierz, jak aktywne sesje są grupowane na pasku bocznym",
    sessionListInactiveGrouping: "Grupowanie nieaktywnych sesji",
    sessionListInactiveGroupingSubtitle:
      "Wybierz, jak nieaktywne sesje są grupowane na pasku bocznym",
    sessionListGrouping: {
      projectTitle: "Projekt",
      projectSubtitle: "Grupuj sesje według maszyny i ścieżki",
      dateTitle: "Data",
      dateSubtitle: "Grupuj sesje według daty ostatniej aktywności",
    },
    groupInactiveSessionsByProject: "Grupuj nieaktywne sesje według projektu",
    groupInactiveSessionsByProjectSubtitle:
      "Porządkuj nieaktywne czaty według projektu",
      environmentBadge: "Odznaka środowiska",
      environmentBadgeSubtitle:
        "Pokaż małą odznakę obok tytułu Happier wskazującą bieżące środowisko aplikacji",
    enhancedSessionWizard: "Ulepszony kreator sesji",
    enhancedSessionWizardEnabled: "Aktywny launcher z profilem",
    enhancedSessionWizardDisabled: "Używanie standardowego launchera sesji",
    profiles: "Profile AI",
    profilesEnabled: "Wybór profili włączony",
    profilesDisabled: "Wybór profili wyłączony",
    pickerSearch: "Wyszukiwanie w selektorach",
    pickerSearchSubtitle:
      "Pokaż pole wyszukiwania w selektorach maszyn i ścieżek",
    machinePickerSearch: "Wyszukiwanie maszyn",
    machinePickerSearchSubtitle: "Pokaż pole wyszukiwania w selektorach maszyn",
    pathPickerSearch: "Wyszukiwanie ścieżek",
    pathPickerSearchSubtitle: "Pokaż pole wyszukiwania w selektorach ścieżek",
  },

  errors: {
    quotaRefreshFailed: "Nie udało się odświeżyć użycia. Spróbuj ponownie.",
    quotaRefreshRetryAt: ({ time }: { time: string }) => `Nie udało się odświeżyć użycia. Spróbuj ponownie po ${time}.`,
    machineRpcDecryptionFailed: "Nie można odszyfrować danych tego komputera. Zaloguj się przy użyciu pasującego klucza konta i spróbuj ponownie.",
    machineRpcContextUnavailable: "Połączenie z tym komputerem jest niedostępne. Odśwież komputery i spróbuj ponownie.",
    networkError: "Wystąpił błąd sieci",
    serverError: "Wystąpił błąd serwera",
    unknownError: "Wystąpił nieznany błąd",
    connectionTimeout: "Przekroczono czas oczekiwania na połączenie",
    authenticationFailed: "Uwierzytelnienie nie powiodło się",
    permissionDenied: "Brak uprawnień",
    permissionDeniedReadOnlyMode: "Odrzucono w trybie Tylko odczyt (akcje zapisu są odrzucane).",
    permissionCanceled: "Uprawnienie anulowane",
    permissionCanceledSessionInactive: "Sesja jest nieaktywna — nie można zatwierdzić tego żądania uprawnień.",
      fileNotFound: "Plik nie został znaleziony",
      invalidFormat: "Nieprawidłowy format",
      operationFailed: "Operacja nie powiodła się",
      signupDisabled: "Ten serwer ma wyłączone zakładanie nowych kont. Zaloguj się na istniejące konto lub poproś administratora serwera o włączenie rejestracji.",
      failedToForkSession: "Nie udało się utworzyć gałęzi sesji",
      daemonUnavailableTitle: "Demon niedostępny",
      daemonUnavailableBody:
        "Happier nie może połączyć się z demonem na tej maszynie. Może być offline, w trakcie uruchamiania lub odłączony od serwera.",
      tryAgain: "Spróbuj ponownie",
      contactSupport:
        "Skontaktuj się z pomocą techniczną, jeśli problem będzie się powtarzał",
      sessionNotFound: "Sesja nie została znaleziona",
      voiceSessionFailed: "Nie udało się uruchomić sesji głosowej",
    voiceServiceUnavailable: "Usługa głosowa jest tymczasowo niedostępna",
    voiceSessionLimitStarted: ({ duration }: { duration: string }) =>
      `Limit sesji głosowej: około ${duration}.`,
    voiceSessionLimitExpiring: ({ duration }: { duration: string }) =>
      `Sesja głosowa zakończy się za około ${duration}.`,
    voiceSessionLimitExpired:
      "Sesja głosowa osiągnęła bieżący limit czasu i została zakończona.",
    voiceAlreadyStarting: "Głos uruchamia się już w innej sesji",
    oauthInitializationFailed: "Nie udało się zainicjować przepływu OAuth",
    tokenStorageFailed: "Nie udało się zapisać tokenów uwierzytelniania",
    oauthStateMismatch:
      "Weryfikacja bezpieczeństwa nie powiodła się. Spróbuj ponownie",
    providerAlreadyLinked: ({ provider }: { provider: string }) =>
      `${provider} jest już połączony z istniejącym kontem Happier. Aby zalogować się na tym urządzeniu, połącz je z urządzenia, na którym jesteś już zalogowany.`,
    tokenExchangeFailed: "Nie udało się wymienić kodu autoryzacji",
    oauthAuthorizationDenied: "Autoryzacja została odrzucona",
    webViewLoadFailed: "Nie udało się załadować strony uwierzytelniania",
    failedToLoadProfile: "Nie udało się załadować profilu użytkownika",
    userNotFound: "Użytkownik nie został znaleziony",
    sessionDeleted: "Sesja nie jest dostępna",
    sessionDeletedDescription:
      "Mogła zostać usunięta lub możesz nie mieć już do niej dostępu.",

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
    }) => `${field} musi być między ${min} a ${max}`,
    retryIn: ({ seconds }: { seconds: number }) =>
      `Ponów próbę za ${seconds} ${plural({ count: seconds, one: "sekundę", few: "sekundy", many: "sekund" })}`,
    errorWithCode: ({
      message,
      code,
    }: {
      message: string;
      code: number | string;
    }) => `${message} (Błąd ${code})`,
    disconnectServiceFailed: ({ service }: { service: string }) =>
      `Nie udało się rozłączyć ${service}`,
    connectServiceFailed: ({ service }: { service: string }) =>
      `Nie udało się połączyć z ${service}. Spróbuj ponownie.`,
    failedToLoadFriends: "Nie udało się załadować listy przyjaciół",
    failedToAcceptRequest:
      "Nie udało się zaakceptować zaproszenia do znajomych",
    failedToRejectRequest: "Nie udało się odrzucić zaproszenia do znajomych",
    failedToRemoveFriend: "Nie udało się usunąć przyjaciela",
    searchFailed: "Wyszukiwanie nie powiodło się. Spróbuj ponownie.",
    failedToSendRequest: "Nie udało się wysłać zaproszenia do znajomych",
    failedToResumeSession: "Nie udało się wznowić sesji",
    failedToSendMessage: "Nie udało się wysłać wiadomości",
    failedToSwitchControl: "Nie udało się przełączyć trybu sterowania",
    cannotShareWithSelf: "Nie możesz udostępnić sobie",
    canOnlyShareWithFriends: "Można udostępniać tylko znajomym",
    shareNotFound: "Udostępnienie nie zostało znalezione",
    publicShareNotFound:
      "Publiczne udostępnienie nie zostało znalezione lub wygasło",
    consentRequired: "Wymagana zgoda na dostęp",
    maxUsesReached: "Osiągnięto maksymalną liczbę użyć",
    invalidShareLink: "Nieprawidłowy lub wygasły link do udostępnienia",
    missingPermissionId: "Brak identyfikatora prośby o uprawnienie",
    codexResumeNotInstalledTitle:
      "Serwer wznawiania Codex nie jest zainstalowany na tej maszynie",
    codexResumeNotInstalledMessage:
      "Aby wznowić rozmowę Codex, zainstaluj serwer wznawiania Codex na maszynie docelowej (Szczegóły maszyny → Installables).",
    codexAcpNotInstalledTitle:
      "Codex ACP nie jest zainstalowane na tej maszynie",
    codexAcpNotInstalledMessage:
      "Aby użyć eksperymentu Codex ACP, zainstaluj codex-acp na maszynie docelowej (Szczegóły maszyny → Installables) lub wyłącz eksperyment.",
  },

  deps: {
    installNotSupported:
      "Zaktualizuj Happier CLI, aby zainstalować tę zależność.",
    installFailed: "Instalacja nie powiodła się",
    installed: "Zainstalowano",
    installLog: ({ path }: { path: string }) => `Log instalacji: ${path}`,
    installable: {
        downloading: "Pobieranie… Dotknij, aby odświeżyć.",
        install: "Zainstaluj",
        update: "Aktualizuj",
        reinstall: "Zainstaluj ponownie",
        localEmbeddings: {
            title: "Środowisko lokalnych osadzeń",
            description: "Instaluje tylko środowisko wykonawcze. Aby wyszukiwać semantycznie offline, wczytaj też wybrany model lokalny, gdy masz połączenie z internetem.",
        },
        difftastic: {
            title: "Difftastic",
            description: "Zainstaluj Difftastic do porównywania kodu na podstawie składni przed przejściem w tryb offline.",
        },
      codexResume: {
        title: "Serwer wznawiania Codex",
      },
      codexAcp: {
        title: "Adapter Codex ACP",
      },
      githubCli: {
        title: "CLI GitHuba",
      },
    },
    ui: {
      notAvailable: "Niedostępne",
      notAvailableUpdateCli: "Niedostępne (zaktualizuj CLI)",
      errorRefresh: "Błąd (odśwież)",
      installed: "Zainstalowano",
      installedWithVersion: ({ version }: { version: string }) =>
        `Zainstalowano (v${version})`,
      installedUpdateAvailable: ({
        installedVersion,
        latestVersion,
      }: {
        installedVersion: string;
        latestVersion: string;
      }) =>
        `Zainstalowano (v${installedVersion}) — dostępna aktualizacja (v${latestVersion})`,
      notInstalled: "Nie zainstalowano",
      latest: "Najnowsza",
      latestSubtitle: ({ version, tag }: { version: string; tag: string }) =>
        `${version} (tag: ${tag})`,
      registryCheck: "Sprawdzenie rejestru",
      registryCheckFailed: ({ error }: { error: string }) =>
        `Niepowodzenie: ${error}`,
      installSource: "Źródło instalacji",
      installSourceDefault: "(domyślne)",
      lastInstallLog: "Ostatni log instalacji",
      installLogTitle: "Log instalacji",
    },
  },

  newSession: {
    modelMissingFromCatalogTitle: "Skonfigurowanego modelu nie ma na liście Codex",
    modelMissingFromCatalogMessage: ({ model }: { model: string }) => `Lista modeli Codex nie zawiera modelu ${model} wybranego w ustawieniach CLI. Wróć, aby wybrać model z listy, lub zaktualizuj Codex na wybranej maszynie.`,
    terminalHostUnavailableTitle: "Host terminala niedostępny",
    terminalHostUnavailableBody: ({ host }: { host: string }) => `Zainstaluj lub zaktualizuj ${host} i uruchom jego serwer ponownie na tej maszynie albo wybierz inny host terminala. Szkic zostaje zachowany.`,
    ...newSessionMcpTranslationExtension,
    ...acpCatalogTranslationExtension.newSession,
    // Used by new-session screen and launch flows
    title: "Rozpocznij nową sesję",
    selectAiProfileTitle: "Wybierz profil AI",
    selectAiProfileDescription:
      "Wybierz profil AI, aby zastosować zmienne środowiskowe i domyślne ustawienia do sesji.",
    changeProfile: "Zmień profil",
    aiBackendSelectedByProfile:
      "Backend AI jest wybierany przez profil. Aby go zmienić, wybierz inny profil.",
    selectAiBackendTitle: "Wybierz backend AI",
    aiBackendLimitedByProfileAndMachineClis:
      "Ograniczone przez wybrany profil i dostępne CLI na tej maszynie.",
    aiBackendSelectWhichAiRuns: "Wybierz, które AI uruchamia Twoją sesję.",
    aiBackendNotCompatibleWithSelectedProfile: "Niezgodne z wybranym profilem.",
    aiBackendCliNotDetectedOnMachine: ({ cli }: { cli: string }) =>
      `Nie wykryto CLI ${cli} na tej maszynie.`,
    selectMachineTitle: "Wybierz maszynę",
    selectMachineDescription: "Wybierz, gdzie ta sesja działa.",
    selectPathTitle: "Wybierz ścieżkę",
    selectWorkingDirectoryTitle: "Wybierz katalog roboczy",
    selectWorkingDirectoryDescription:
      "Wybierz folder używany dla poleceń i kontekstu.",
    selectPermissionModeTitle: "Wybierz tryb uprawnień",
    selectPermissionModeDescription:
      "Określ, jak ściśle akcje wymagają zatwierdzenia.",
    selectModelTitle: "Wybierz model AI",
    selectModelDescription: "Wybierz model używany przez tę sesję.",
	    checkout: {
	      selectTitle: "Wybierz punkt startowy",
	      noWorktree: "Bieżący folder",
          noWorktreeSubtitle: "Użyj już wybranego folderu bez łączenia go z checkoutem obszaru roboczego.",
          noWorktreeSectionTitle: "Bieżący folder",
	          existingWorktreesSectionTitle: "Połączone checkouty",
	          actionsSectionTitle: "Akcje",
		      newWorktree: "Nowy worktree",
		      newWorktreeSubtitle: "Utwórz i użyj nowego worktree Git dla tej sesji.",
		      pendingWorktreeSubtitle: ({ branch, path }: { branch: string; path: string }) => `Z ${branch} · ${path}`,
              existingWorktree: "Istniejący worktree",
              existingWorktreeSubtitle: "Wybierz istniejący worktree Git dla tej sesji.",
              existingWorktreeEmptyTitle: "Brak istniejących worktree",
              existingWorktreeEmptySubtitle: "Najpierw utwórz worktree Git lub wybierz Nowy worktree.",
	          newWorktreeDetailWorkspace: "Utwórz nowy połączony checkout w tym obszarze roboczym.",
	          newWorktreeDetailBranch: "Zacznij od bieżącego stanu repozytorium i wybierz nową nazwę gałęzi/worktree.",
          branchPickerTitle: "Rozpocznij od",
          branchPickerCurrentHead: "Bieżąca gałąź",
          branchPickerCurrentHeadDescription: "Rozpocznij od gałęzi aktualnie wybranej w tym repozytorium.",
          branchPickerEmpty: "Brak dostępnych gałęzi dla tego repozytorium.",
          branchPickerSearchPlaceholder: "Szukaj gałęzi…",
          branchPickerRefreshA11y: "Odśwież gałęzie",
          branchPickerLoadingA11y: "Wczytywanie gałęzi",
          branchPickerRefreshingA11y: "Odświeżanie gałęzi",
          primaryDetailDescription: "Użyj głównego połączonego checkoutu tego obszaru roboczego na wybranej maszynie.",
          gitWorktreeDetailDescription: "Użyj istniejącego połączonego checkoutu Git worktree dla tej sesji.",
          existingBranchWorktreeDescription: "Ta gałąź ma już worktree. Możesz użyć go bezpośrednio albo utworzyć z niej nową gałąź.",
          existingBranchDescription: "Ta gałąź może być użyta bezpośrednio w nowym worktree albo możesz utworzyć z niej nową gałąź.",
          createNewBranchFromBranchHint: "Użyj opcji Zastosuj, aby utworzyć z tej gałęzi nową gałąź i worktree.",
          useExistingBranchAction: "Użyj istniejącej gałęzi",
          useExistingWorktreeAction: "Użyj istniejącego worktree",
          detailBranch: ({ branch }: { branch: string }) => `Gałąź: ${branch}`,
          detailPath: ({ path }: { path: string }) => `Ścieżka: ${path}`,
          detailLinkedWorkspace: "Połączone z bieżącym obszarem roboczym.",
	    },
	    selectSessionTypeTitle: "Wybierz typ sesji",
	    selectSessionTypeDescription:
	      "Wybierz sesję prostą albo sesję powiązaną z worktree Git.",
	    searchPathsPlaceholder: "Szukaj ścieżek...",
	    noMachinesFound:
	      "Nie znaleziono maszyn. Najpierw uruchom sesję Happier na swoim komputerze.",
	    allMachinesOffline: "Wszystkie maszyny są poza siecią",
	    machineOfflineInlineTitle: "Maszyna jest offline",
	    machineOfflineInlineBody:
	      "Uruchom demona na tej maszynie lub wybierz inną maszynę przed utworzeniem sesji.",
	    machineOfflineCannotStartStatus: "offline (nie można rozpocząć sesji)",
        automationChip: {
            default: 'Automatyzuj',
            interval: ({ minutes }: { minutes: number }) => `Co ${minutes} min`,
            cron: 'Harmonogram cron',
        },
	    machineDetails: "Zobacz szczegóły maszyny →",
	    directoryDoesNotExist: "Katalog nie został znaleziony",
	    createDirectoryConfirm: ({ directory }: { directory: string }) =>
	      `Katalog ${directory} nie istnieje. Czy chcesz go utworzyć?`,
	    sessionStarted: "Sesja rozpoczęta",
    sessionStartedMessage: "Sesja została pomyślnie rozpoczęta.",
    sessionSpawningFailed:
      "Tworzenie sesji nie powiodło się - nie zwrócono ID sesji.",
    failedToStart:
      "Nie udało się uruchomić sesji. Upewnij się, że daemon działa na docelowej maszynie.",
    sessionTimeout:
      "Przekroczono czas uruchamiania sesji. Maszyna może działać wolno lub daemon może nie odpowiadać.",
    notConnectedToServer:
      "Brak połączenia z serwerem. Sprawdź połączenie internetowe.",
    daemonRpcUnavailableTitle: "Demon niedostępny",
    daemonRpcUnavailableBody:
      "Happier nie może połączyć się z demonem na tej maszynie. Może być offline, w trakcie uruchamiania lub odłączony od serwera.",
    launchStillPendingTitle: "Uruchamianie nadal trwa",
    createdWithSetupIssueTitle: "Sesja utworzona",
    createdWithSetupIssueBody: "Sesja została utworzona, ale konfiguracja początkowa nie została ukończona. Możesz spróbować ponownie na tym ekranie bez tworzenia kolejnej sesji.",
    launchStillPendingBody:
      "Happier nie potwierdził jeszcze nowej sesji. Żądanie uruchomienia jest nadal zapisane. Spróbuj ponownie, aby kontynuować to samo uruchomienie bez tworzenia duplikatu sesji.",
    connectedServiceSwitchUnavailable: {
      title: "Przełączenie niedostępne",
      body: ({ reason, agentId }: { reason: string; agentId: string }) =>
        `Tej sesji nie można kontynuować na nowym koncie, ponieważ nie udało się przenieść poprzedniej rozmowy ${agentId} (${reason}).\n\nMożesz zamiast tego zacząć od nowa na nowym koncie — rozpocznie to nową rozmowę bez poprzedniej historii.`,
      startFreshAction: "Zacznij od nowa na nowym koncie",
    },
    startingSession: "Rozpoczynanie sesji...",
    startNewSessionInFolder: "Nowa sesja tutaj",
    noMachineSelected: "Proszę wybrać maszynę do rozpoczęcia sesji",
    noPathSelected: "Proszę wybrać katalog do rozpoczęcia sesji",
    machinePicker: {
      searchPlaceholder: "Szukaj maszyn...",
      recentTitle: "Ostatnie",
      favoritesTitle: "Ulubione",
      allTitle: "Wszystkie",
      emptyMessage: "Brak dostępnych maszyn",
    },
    pathPicker: {
      enterPathTitle: "Wpisz ścieżkę",
      enterPathPlaceholder: "Wpisz ścieżkę...",
      customPathTitle: "Niestandardowa ścieżka",
      truncatedDirectoryInfo: ({ count }: { count: number }) => `Pokazano pierwsze ${count} elementy`,
      recentTitle: "Ostatnie",
      favoritesTitle: "Ulubione",
      suggestedTitle: "Sugerowane",
      allTitle: "Wszystkie",
      emptyRecent: "Brak ostatnich ścieżek",
      emptyFavorites: "Brak ulubionych ścieżek",
      emptySuggested: "Brak sugerowanych ścieżek",
      emptyAll: "Brak ścieżek",
      inThisFolderTitle: "W tym folderze",
      openInTreeBrowserLabel: "Otwórz w przeglądarce drzewa",
      openFolderLabel: "Pokaż zawartość folderu",
      emptyInThisFolder: "Brak dopasowań w tym folderze",
      favoriteAdd: "Dodaj do ulubionych",
      favoriteRemove: "Usuń z ulubionych",
      hints: {
        navigate: "nawiguj",
        commit: "zatwierdź ścieżkę",
        autocomplete: "autouzupełnianie",
        walkUp: "poziom wyżej",
      },
    },
    sessionType: {
      title: "Typ sesji",
      simple: "Prosta",
      worktree: "Drzewo robocze",
      comingSoon: "Wkrótce dostępne",
    },
    profileAvailability: {
      requiresAgent: ({ agent }: { agent: string }) => `Wymaga ${agent}`,
      cliNotDetected: ({ cli }: { cli: string }) => `Nie wykryto CLI ${cli}`,
    },
    profileSelection: {
      workspaceDefault: "Domyślne dla workspace",
    },
    cliBanners: {
      cliNotDetectedTitle: ({ cli }: { cli: string }) =>
        `Nie wykryto CLI ${cli}`,
      dontShowFor: "Nie pokazuj tego komunikatu dla",
      thisMachine: "tej maszyny",
      anyMachine: "dowolnej maszyny",
      installCommand: ({ command }: { command: string }) =>
        `Zainstaluj: ${command} •`,
      installCliIfAvailable: ({ cli }: { cli: string }) =>
        `Zainstaluj CLI ${cli}, jeśli jest dostępne •`,
      viewInstallationGuide: "Zobacz instrukcję instalacji →",
      viewGeminiDocs: "Zobacz dokumentację Gemini →",
    },
    worktree: {
      creating: ({ name }: { name: string }) =>
        `Tworzenie worktree '${name}'...`,
      notGitRepo: "Worktree wymaga repozytorium git",
      failed: ({ error }: { error: string }) =>
        `Nie udało się utworzyć worktree: ${error}`,
      success: "Worktree został utworzony pomyślnie",
      createTitle: "Nowy worktree z gałęzi",
      backToRoot: "Worktrees",
      searchPlaceholder: "Szukaj worktrees",
      searchBranchPlaceholder: "Szukaj gałęzi",
      sections: {
        localBranches: "GAŁĘZIE LOKALNE",
        remoteBranches: "GAŁĘZIE ZDALNE",
      },
      statusPill: {
        clean: "czysty",
        idle: "nieaktywny",
        // FR4-10: StatusPill renders the count separately; suffix-only.
        changesSuffix: ({ count }: { count: number }) =>
          plural({ count, one: "zmiana", few: "zmiany", many: "zmian" }),
      },
      branchRow: {
        reuseLabel: "Ma worktree",
        reuseSubtitle: ({ path }: { path: string }) => path,
      },
      nameStep: {
        title: "Nazwij swój worktree",
        backLabel: "Gałęzie",
        placeholder: "Nazwij ten worktree",
        emptyHint: "To będzie nazwa nowej gałęzi i worktree.",
        suggestedSectionTitle: "Sugerowane",
        suggestedSubtitle: "Użyj wygenerowanej nazwy",
        useSuggested: ({ name }: { name: string }) => `Użyj sugerowanej nazwy: ${name}`,
        createNamed: ({ name }: { name: string }) => `Utwórz worktree: ${name}`,
        customHint: "Albo wpisz nazwę powyżej, aby utworzyć własny worktree",
        hints: {
          create: "utwórz",
          back: "wstecz",
        },
      },
      reuseOrCreate: {
        title: "Gałąź ma już worktree",
        useExisting: "Użyj istniejącego worktree",
        createNew: "Utwórz nowy worktree z tej gałęzi",
        createNewSubtitle: "Odgałęź do nowego nazwanego worktree",
      },
      hints: {
        navigate: "nawiguj",
        select: "wybierz",
        back: "wstecz",
      },
    },
    resume: {
      title: "Wznów sesję",
      optional: "Wznów: Opcjonalnie",
      chipOptional: ({ agent }: { agent: string }) => `Wznów sesję ${agent}`,
      pickerTitle: "Wznów sesję",
      subtitle: ({ agent }: { agent: string }) =>
        `Wklej ID sesji ${agent}, aby wznowić`,
      placeholder: ({ agent }: { agent: string }) => `Wklej ID sesji ${agent}…`,
      browse: "Przeglądaj sesje",
      paste: "Wklej",
      save: "Zapisz",
      clearAndRemove: "Wyczyść",
      helpText: "ID sesji znajdziesz na ekranie informacji o sesji.",
      cannotApplyBody:
        "Nie można teraz zastosować tego ID wznowienia. Happier uruchomi zamiast tego nową sesję.",
    },
    codexResumeBanner: {
      title: "Serwer wznawiania Codex",
      updateAvailable: "Dostępna aktualizacja",
      systemCodexVersion: ({ version }: { version: string }) =>
        `Systemowy Codex: ${version}`,
      resumeServerVersion: ({ version }: { version: string }) =>
        `Serwer Codex resume: ${version}`,
      notInstalled: "nie zainstalowano",
      latestVersion: ({ version }: { version: string }) =>
        `(najnowsza ${version})`,
      registryCheckFailed: ({ error }: { error: string }) =>
        `Sprawdzenie rejestru nie powiodło się: ${error}`,
      install: "Zainstaluj",
      update: "Zaktualizuj",
      reinstall: "Zainstaluj ponownie",
    },
    codexResumeInstallModal: {
      installTitle: "Zainstalować serwer wznawiania Codex?",
      updateTitle: "Zaktualizować serwer wznawiania Codex?",
      reinstallTitle: "Zainstalować ponownie serwer wznawiania Codex?",
      description:
        "To instaluje eksperymentalny wrapper serwera MCP Codex używany wyłącznie do operacji wznawiania.",
    },
    codexAcpBanner: {
      title: "Codex ACP",
      install: "Zainstaluj",
      update: "Zaktualizuj",
      reinstall: "Zainstaluj ponownie",
    },
    codexAcpInstallModal: {
      installTitle: "Zainstalować Codex ACP?",
      updateTitle: "Zaktualizować Codex ACP?",
      reinstallTitle: "Zainstalować ponownie Codex ACP?",
      description:
        "To instaluje eksperymentalny adapter ACP dla Codex, który obsługuje ładowanie/wznawianie wątków.",
    },
        githubCliBanner: {
            title: 'GitHub CLI',
            install: 'Zainstaluj',
            update: 'Zaktualizuj',
            reinstall: 'Zainstaluj ponownie',
        },
    githubCliInstallModal: {
      installTitle: "Zainstalować GitHub CLI?",
      updateTitle: "Zaktualizować GitHub CLI?",
      reinstallTitle: "Zainstalować ponownie GitHub CLI?",
      description:
        "Instaluje GitHub CLI, aby Happier mógł używać lokalnego uwierzytelnienia GitHub w przepływach pull request.",
    },
  },

  sessionHistory: {
    // Used by session history screen
    title: "Historia sesji",
    empty: "Nie znaleziono sesji",
    today: "Dzisiaj",
    yesterday: "Wczoraj",
    daysAgo: ({ count }: { count: number }) =>
      `${count} ${plural({ count, one: "dzień", few: "dni", many: "dni" })} temu`,
    viewAll: "Zobacz wszystkie sesje",
  },

  sessionHandoff: sessionHandoffTranslationExtensions.pl,

  session: {
    inputPlaceholder: "Wpisz wiadomość...",
    transcriptNavigation: {
      title: "Nawiguj",
      modeAll: "Wszystkie",
      modePinned: "Przypięte",
      entryCount: ({ count }: { count: number }) => `${count} ${count === 1 ? "pozycja" : "pozycji"}`,
      pinnedCount: ({ count }: { count: number }) => `${count} przypięte`,
      emptyPinnedTitle: "Brak przypiętych wiadomości",
      emptyPinnedBody: "Przypnij wiadomości, aby zachować tutaj ważne tury.",
      emptyAllTitle: "Brak pozycji nawigacji",
      emptyAllBody: "Tury użytkownika i przypięte wiadomości pojawią się tutaj.",
      entryA11y: ({ label }: { label: string }) => `Przejdź do ${label}`,
      entryPinnedA11y: ({ label }: { label: string }) => `Przejdź do przypiętej wiadomości: ${label}`,
      fallbackPinnedAssistant: "Przypięta wiadomość asystenta",
      fallbackPinnedTool: "Przypięta wiadomość narzędzia",
      fallbackPinnedMessage: "Przypięta wiadomość",
      pinMessageA11y: "Przypnij wiadomość",
      unpinMessageA11y: "Odepnij wiadomość",
      pinToolCallA11y: "Przypnij wywołanie narzędzia",
      unpinToolCallA11y: "Odepnij wywołanie narzędzia",
      jumpFailed: "Nie udało się przejść do tej wiadomości.",
      emptyPinnedHint: "Najedź kursorem na wiadomość i wybierz ikonę pinezki, aby ją przypiąć.",
      emptyPinnedPrivacy: "Przypięte wiadomości są zapisywane tylko na tym urządzeniu.",
      awaitingReply: "Czekam na odpowiedź",
      replyNotLoaded: "Odpowiedź jeszcze niewczytana",
      loadingBody: "Tworzenie osi czasu tej sesji",
      railScrollUpA11y: "Przewiń nawigację w górę",
      railScrollDownA11y: "Przewiń nawigację w dół",
    },
    usageLimitRecovery: {
        overloadTitle: "Model przeciążony",
        overloadWaiting: "Oczekiwanie na ponowienie.",
        overloadDispatching: "Ponawianie teraz.",
        overloadAwaiting: "Oczekiwanie na odpowiedź modelu.",
        overloadStopped: "Automatyczne próby zatrzymane. Możesz ponowić.",
        overloadExhausted: "Automatyczne próby wyczerpane. Możesz ponowić.",
        overloadOffline: "Połącz się ponownie z maszyną sesji, aby sprawdzić stan prób.",
        stopRetrying: "Zatrzymaj próby",
        overloadCountdown: ({ seconds, attempt }: { seconds: number; attempt: number }) => `Model przeciążony — ponowienie za ${seconds} s · próba ${attempt}`,
        overloadAttempt: ({ attempt }: { attempt: number }) => `Próba ${attempt}`,
      title: "Osiągnięto limit użycia",
      readyTitle: "Limit użycia został zresetowany",
      resetBody: ({ time, duration }: { time: string; duration?: string }) =>
        `Ten dostawca prosi sesję o czekanie do ${time}${duration ? ` (${duration})` : ''} przed kontynuacją.`,
      genericBody: "Ten dostawca prosi sesję o czekanie przed kontynuacją.",
      stoppedBody: "Automatyczne odzyskiwanie zostało zatrzymane i nie ponowi się samo. Spróbuj ponownie poniżej.",
      resetCreditBody: ({ count }: { count: number }) =>
        `${count} ${count === 1 ? "reset użycia jest dostępny" : "resety użycia są dostępne"}.`,
      resetCreditExpiresBody: ({ count, time }: { count: number; time: string }) =>
        `${count} ${count === 1 ? "reset użycia jest dostępny" : "resety użycia są dostępne"}; następny wygasa ${time}.`,
      readyBody: "Możesz teraz wznowić tę sesję.",
      enableAction: "Wznów po zresetowaniu limitu",
      cancelAction: "Przestań czekać",
      checkNowAction: "Sprawdź limit teraz",
      consumeResetCreditAction: "Zastosuj reset",
      resumeNowAction: "Wznów teraz",
      switchFallbackNowAction: "Przełącz na zapasowe teraz",
      switchAccountNowAction: "Przełącz konto teraz",
      retryTemporaryThrottleAction: "Spróbuj ponownie teraz",
      rememberAction: "Zawsze czekaj i wznawiaj",
      forgetAction: "Pytaj za każdym razem",
      hideBannerAction: "Ukryj baner limitu użycia",
      showBannerAction: "Pokaż baner limitu użycia",
      statusLimitReached: "Limit osiągnięty",
      statusTemporaryThrottle: "Tymczasowo ograniczone",
      statusReady: "Gotowe do wznowienia",
      statusWaiting: "Oczekiwanie na reset limitu",
      statusWaitingUntil: ({ time }: { time: string }) => `Oczekiwanie do ${time}`,
      statusWaitingResetUntil: ({ time }: { time: string }) => `Oczekiwanie na reset limitu (reset o ${time})`,
      statusAccountRotationPending: "Oczekuje rotacja konta",
      statusChecking: "Sprawdzanie limitu",
      statusPaused: "Oczekiwanie wstrzymane",
      statusExhausted: "Grupa wyczerpana",
    },
    workState: {
      commandDescription: "Ustaw lub sprawdź cel sesji",
      unsupportedTitle: "Cel niedostępny",
      unsupportedMessage:
        "Ten backend nie obsługuje jeszcze edytowalnych celów sesji.",
      notReadyTitle: "Elementy sterujące celem nie są jeszcze gotowe",
      notReadyMessage:
        "Ta sesja wciąż się uruchamia. Spróbuj ustawić cel ponownie za chwilę.",
      noCurrentGoalTitle: "Brak celu do zaktualizowania",
      noCurrentGoalMessage:
        "Ustaw cel, zanim go wstrzymasz lub wznowisz.",
      dirtyCloseTitle: "Odrzucić zmiany celu?",
      dirtyCloseBody: "Niezapisane zmiany celu zostaną utracone.",
      emptyPlaceholder: "Jeszcze nic tu nie ma",
      badge: {
        goal: ({ title }: { title: string }) => `Cel: ${title}`,
        goalPaused: "Cel wstrzymany",
        goalBlocked: "Cel zablokowany",
        goalBudgetLimited: "Cel ograniczony budżetem",
        goalComplete: "Cel ukończony",
        item: ({ title }: { title: string }) => title,
      },
      group: {
        active: "Aktywne",
        pending: "Oczekujące",
        blockedPaused: "Zablokowane lub wstrzymane",
        done: "Ukończone lub anulowane",
      },
    activity: {
        sectionTitle: "Trwa teraz",
        openFullRoster: "Otwórz wszystkich agentów",
    },
    workflow: {
        join: ({ left, right }: { left: string; right: string }) => `${left} · ${right}`,
    },
      goal: {
        title: "Cel",
        placeholder: "Na czym ta sesja powinna się skupić?",
        set: "Ustaw cel",
        setTitle: "Ustaw cel",
        setSubtitle: "Nadaj sesji cel, aby agent trzymał się tematu.",
        addBudget: "+ Dodaj limit budżetu (opcjonalnie)",
        removeBudget: "Usuń budżet",
        noUsageYet: "Brak zużycia",
        tokensSuffix: ({ count }: { count: string }) => `${count} tokenów`,
        pause: "Wstrzymaj",
        resume: "Wznów",
        clear: "Wyczyść",
        clearTitle: "Wyczyścić cel?",
        clearBody: "Usuwa edytowalny cel z tej sesji.",
        statusActive: "Aktywne",
        statusPaused: "Wstrzymane",
        statusComplete: "Ukończone",
        statusBudgetLimited: "Ograniczone budżetem",
        budgetReachedBody: "Ten cel osiągnął budżet tokenów. Usuń budżet, aby kontynuować.",
        removeBudgetAndResume: "Usuń budżet i kontynuuj",
        statusInterrupted: "Przerwano",
        tokenBudget: "Budżet tokenów",
        budgetProgress: ({ used, budget }: { used: string; budget: string }) => `${used} / ${budget}`,
        budgetCaption: ({ budget }: { budget: string }) => `z budżetu ${budget}`,
        budgetPlaceholder: "Limit tokenów",
        invalidBudget: "Wpisz dodatni budżet tokenów.",
        pending: "Ustawianie celu…",
        stillWaiting: "Wciąż czekam na potwierdzenie…",
        accessibilityCurrent: ({ objective }: { objective: string }) => `Bieżący cel: ${objective}`,
        errorUnsupportedResponse: "Nieobsługiwana odpowiedź z RPC sesji",
        errorUnknown: "Nieznany błąd",
        errorCannotResume: "Nie można wznowić sesji, aby zaktualizować natywny cel",
      },
    },
    rightPanel: {
      tabs: {
        git: "Git",
      },
    },
    toolCalls: "Wywołania narzędzi",
    toolCallsCollapsedPreviewMore: ({ count }: { count: number }) => `+${count} więcej…`,
    agentContinuation: {
      currentAgentAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Prowadzi tę sesję.`,
      currentAgentLastUsedAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Ostatnio używany przez tę sesję.`,
      currentAgentLastReportedAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Ostatnio zgłoszony dla tej sesji.`,
      armedAccessibilityLabel: ({ agent }: { agent: string }) => `${agent}. Wybrany do następnej wiadomości.`,
      detailTitle: ({ agent }: { agent: string }) => `Kontynuuj z ${agent}`,
      sendLabel: ({ agent }: { agent: string }) => `Kontynuuj z ${agent}`,
      detailDescription: 'Ostatnia część rozmowy zostaje zachowana jako tekst; obrazy i pliki nie. Nic nie zostanie wysłane do następnej wiadomości.',
      detailDescriptionEmpty: 'Nie ma jeszcze rozmowy do zachowania. Nic nie zostanie wysłane do następnej wiadomości.',
      announcement: ({ agent }: { agent: string }) => `Wybrano ${agent} do następnej wiadomości. Nic nie zostało wysłane.`,
      dividerTitle: ({ from: from_, to }: { from: string; to: string }) => `Ta sesja została przejęta z ${from_} na ${to}`,
      handedOver: {
          open: "Pokaż kontekst przekazany w tym miejscu",
          title: "Przekazany kontekst",
          reconstructed: "Odtworzone teraz z transkrypcji tej sesji, a nie zapisane w tamtym momencie — może więc różnić się od tego, co zostało wysłane. Tego, co śledził poprzedni Agent, ani jego własnego dziennika nie da się odtworzyć, więc zostały pominięte.",
          loading: "Odtwarzanie…",
          empty: "Nic nie zostało przekazane. Nie było wcześniejszej rozmowy do odtworzenia.",
          unavailableOperation: "Zaktualizuj lub połącz ponownie CLI na tej maszynie, aby to odtworzyć.",
          notRebuildable: "Kontekst został tutaj przekazany, ale transkrypcja tej sesji już go nie zawiera, więc nie da się go odtworzyć.",
          unavailableSource: "Happier nie mógł odczytać transkrypcji tej sesji, więc nie da się tego odtworzyć.",
          unreachable: "Happier nie mógł połączyć się z maszyną hostującą tę sesję.",
          retryAction: "Spróbuj ponownie",
          jumpAction: "Przejdź do ostatniej uwzględnionej wiadomości",
      },
      checking: "Sprawdzanie dostępności…",
      unavailable: {
        unsupportedSession: ({ agent }: { agent: string }) => `Tej sesji nie można kontynuować z ${agent}.`,
        updateCli: "Zaktualizuj CLI na tej maszynie, aby zmienić agenta.",
        updateOrReconnect: "Zaktualizuj lub połącz ponownie CLI, aby zmienić agenta.",
        targetNotProven: ({ agent }: { agent: string }) => `Zmiana na ${agent} nie jest jeszcze obsługiwana.`,
        targetUnavailable: ({ agent }: { agent: string }) => `${agent} nie jest dostępny na tej maszynie.`,
      },
      transition: {
        rejected: {
          unsupportedOperation: 'Ta sesja nie obsługuje zmiany agenta. Nic nie zostało wysłane.',
          forbidden: 'Nie masz uprawnień, aby zmienić agenta tej sesji. Nic nie zostało wysłane.',
          sameTarget: ({ agent }: { agent: string }) => `Ta sesja już działa na ${agent}. Nic nie zostało wysłane.`,
          staleSelection: 'Sesja zmieniła się w trakcie wyboru. Nic nie zostało wysłane — spróbuj ponownie.',
          targetUnavailable: ({ agent }: { agent: string }) => `${agent} nie jest dostępny na tym komputerze. Nic nie zostało wysłane.`,
          sourceNotIdle: ({ agent }: { agent: string }) => `${agent} nadal pracuje. Nic nie zostało wysłane — spróbuj ponownie po zakończeniu.`,
          sourceStopFailed: ({ agent }: { agent: string }) => `Nie udało się zatrzymać ${agent}, więc nic się nie zmieniło. Nic nie zostało wysłane.`,
          connectedAccountUnsupported: ({ agent }: { agent: string }) => `Tego konta nie można używać z ${agent}. Nic nie zostało wysłane — wybierz inne konto i spróbuj ponownie.`,
          connectedAccountMissing: ({ account }: { account: string }) => `Wybrane konto „${account}” już nie istnieje. Przełączenie się nie rozpoczęło, a bieżąca sesja pozostała bez zmian. Wybierz inne konto i spróbuj ponownie.`,
        },
        conflictingDestination: ({ agent }: { agent: string }) => `Nic nie zostało wysłane. Ta wiadomość ma już inny cel, więc nie może jednocześnie przełączyć tej sesji na ${agent}. Usuń jedno z dwóch i wyślij ponownie.`,
        sourceStopped: ({ source, agent }: { source: string; agent: string }) => `${source} został zatrzymany, ale przełączenie na ${agent} nie zostało ukończone. Twoja wiadomość nie została wysłana.`,
        switched: ({ agent }: { agent: string }) => `Ta sesja to teraz ${agent}, ale Twoja wiadomość nie została wysłana. Wyślij ją ponownie.`,
        /** Compact status for the collapsed composer banner badge. */
        badgeLabel: 'Zmiana Agenta',
        /** Delegates to the Session’s existing resume owner; never a second start path. */
        resumeAction: 'Wznów sesję',
        unknown: 'Happier nie mógł potwierdzić, co się stało. Sprawdź tę sesję przed ponownym wysłaniem.',
      },
    },
    sourceContext: {
        chipLabel: ({ session }: { session: string }) => `Z ${session}`,
        unknownSession: "innej sesji",
        detailTitle: "Kontynuacja innej sesji",
        detailBodyLatest: ({ session }: { session: string }) => `Rozmowa z ${session} zostanie przeniesiona jako kontekst tej nowej sesji.`,
        detailBodyAtMessage: ({ session }: { session: string }) => `Rozmowa z ${session}, aż do wybranej wiadomości, zostanie przeniesiona jako kontekst tej nowej sesji.`,
        carriedOver: "Rozmowa zostanie przeniesiona",
        removeAction: "Usuń",
        removeA11y: "Usuń rozmowę źródłową",
        keepAction: "Zostaw",
        serverMismatch: "Ta rozmowa znajduje się na innym serwerze Happier. Wróć do niego albo usuń rozmowę źródłową, aby zacząć od nowa.",
    },
    forking: {
      dividerTitle: "Rozgałęziono z wcześniejszego kontekstu",
      dividerTitleWithParent: ({ parent }: { parent: string }) => `Rozgałęziono z ${parent}`,
      dividerSubtitle: "Starszy kontekst (tylko do odczytu)",
      openParent: "Otwórz",
      openParentA11y: "Otwórz sesję nadrzędną",
      forkFromMessageA11y: "Utwórz gałąź z tego komunikatu",
      strategy: {
          title: "Utwórz gałąź tej sesji",
          subtitleLatest: "Rozgałęź od miejsca, w którym jest teraz ta rozmowa.",
          subtitleFromMessage: "Rozgałęź od tego miejsca w rozmowie.",
          recommended: "Zalecane",
          native: {
              title: "Gałąź natywna",
              subtitle: "Agent rozgałęzia własną rozmowę. Najbliżej oryginału.",
          },
          replay: {
              title: "Gałąź przez Replay",
              subtitle: "Happier odtwarza dotychczasową rozmowę jako kontekst nowej sesji.",
          },
          configure: {
              title: "Skonfiguruj nową sesję",
              subtitle: "Wybierz innego agenta, model, maszynę lub folder i zabierz tę rozmowę ze sobą.",
          },
          unavailable: {
              nativeAgent: "Ten agent nie może rozgałęzić własnej rozmowy.",
              nativeFromMessage: "Ten agent może rozgałęzić całą rozmowę, ale nie od wcześniejszej wiadomości.",
              replayOff: "Replay jest wyłączony w Ustawieniach.",
              replaySettingsAction: "Ustawienia Replay",
          },
          progress: {
              creatingNative: "Tworzenie gałęzi natywnej…",
              creatingReplay: "Tworzenie gałęzi Replay…",
              opening: "Otwieranie gałęzi…",
              stalledTitle: "Gałąź została utworzona",
              stalledBody: "Jeszcze się tu nie pojawiła. Spróbuj otworzyć ją ponownie.",
              openAction: "Otwórz gałąź",
          },
          unknown: {
              title: "Happier nie potwierdził utworzenia gałęzi",
              body: "Żądanie zostało wysłane, więc gałąź może już istnieć. Sprawdź to zamiast tworzyć ją ponownie, bo druga próba może utworzyć duplikat.",
              checkAction: "Sprawdź gałąź",
              checking: "Szukanie gałęzi…",
              noneFound: "Nie ma jeszcze pasującej gałęzi. Może się nadal uruchamiać, więc możesz sprawdzić ponownie.",
              ambiguous: "Pojawiła się więcej niż jedna pasująca gałąź. Otwórz listę sesji, aby wybrać właściwą.",
          },
          failure: {
              updateRequired: "Zaktualizuj lub połącz ponownie CLI na tej maszynie, aby rozgałęzić tę sesję.",
              generic: "Happier nie mógł utworzyć gałęzi.",
          },
      },
	    },
	    transcriptGap: {
	      earlierMessages: "Wcześniejsze wiadomości",
	      laterMessages: "Późniejsze wiadomości",
	    },
	    rollback: {
	      latestTurnA11y: 'Cofnij ostatnia ture',
	      beforeUserMessageA11y: 'Cofnij do chwili przed ta wiadomoscia',
	    },
	    resuming: "Wznawianie...",
	    resumeFailed: "Nie udało się wznowić sesji",
        pendingActivation: {
            waiting_offline: { title: 'Wiadomość w kolejce dla tej maszyny', body: 'Zostanie przetworzona, gdy ta maszyna i jej daemon znów będą online.' },
            waiting: { title: 'Oczekiwanie na wznowienie', body: 'Wiadomość jest bezpiecznie w kolejce, gdy daemon wznawia tę sesję.' },
            failed: { title: 'Nie udało się wznowić sesji', body: 'Wiadomość nadal jest bezpiecznie w kolejce. Spróbuj ponownie, gdy chcesz.' },
            queued: { title: 'Wiadomość w kolejce', body: 'Ta nieaktywna sesja ma wiadomość w kolejce. Wznów ją, gdy chcesz.' },
            queued_offline: { title: 'Wiadomość czeka na ręczne wznowienie', body: 'Pozostanie w kolejce, dopóki nie wznowisz tej sesji.' },
            actions: { retry: 'Spróbuj ponownie', resume: 'Wznów', process_when_online: 'Przetwórz po powrocie online', keepQueued: 'Pozostaw w kolejce', autoResumeOptions: 'Opcje automatycznego wznawiania' },
        },
        composerBanners: {
            showBannerAction: 'Pokaż baner',
            hideBannerAction: 'Ukryj baner',
	    },
	    runnerRestartBackgroundWork: {
	        title: 'Praca w tle jest w toku',
	        body: ({ count }: { count: number }) => `Praca w tle jest w toku (${count}). Ponowne uruchomienie ją zatrzyma.`,
	        confirmAction: 'Zatrzymaj i uruchom ponownie',
	    },
	    staleRunner: {
	      title: "Sesja nadal działa na starszej CLI",
	      body: "Uruchom ponownie runner tej sesji, aby kontynuować na zaktualizowanej CLI daemona. Sesja Happier pozostaje ta sama.",
	      busyBody: "Runner sesji jest zajęty. Spróbuj ponownie po zakończeniu bieżącej aktywności.",
	      failureBody: "Happier nie mógł ponownie uruchomić tego runnera sesji. Spróbuj ponownie po odświeżeniu sesji.",
	      identityChangedBody: "Runner sesji zmienił się podczas żądania restartu. Odśwież sesję i spróbuj ponownie.",
	      ineligibleBody: "Ten runner sesji nie kwalifikuje się już do zaplanowanego restartu.",
	      unsupportedBody: "Ten daemon nie udostępnia jeszcze operacji restartu runnera sesji.",
	      versionUnknownBody: "Happier nie może jeszcze potwierdzić, której wersji CLI używa ten runner.",
	      restartAction: "Uruchom runner ponownie",
	      restartPendingAction: "Restartowanie...",
	      statusBadge: "Starsza CLI",
	      showBannerAction: "Pokaż ostrzeżenie o starszej CLI",
	      hideBannerAction: "Ukryj ostrzeżenie o starszej CLI",
	      errorTitle: "Restart runnera niedostępny",
	      errorBody: "Daemon nie mógł ponownie uruchomić tego runnera sesji. Sesja nadal jest dostępna.",
	    },
	    mcpRestartRequired: {
	        title: "Uruchom ponownie, aby zastosować zmiany MCP",
	        body: "Serwery MCP są stosowane podczas uruchamiania sesji. Uruchom ponownie ten proces, aby użyć zaktualizowanego wyboru.",
	        failureBody: "Happier nie zdołał ponownie uruchomić procesu. Twój wybór MCP został zapisany i zostanie zastosowany przy następnym uruchomieniu.",
	        restartAction: "Uruchom sesję ponownie",
	        restartPendingAction: "Ponowne uruchamianie…",
	        badgeLabel: "Zmiany MCP",
	        showBannerAction: "Pokaż powiadomienie o ponownym uruchomieniu MCP",
	        hideBannerAction: "Ukryj powiadomienie o ponownym uruchomieniu MCP",
	        errorTitle: "Ponowne uruchomienie sesji jest niedostępne",
	        errorBody: "Nie udało się ponownie uruchomić procesu. Twój wybór MCP został zapisany i zostanie zastosowany przy następnym uruchomieniu sesji.",
	    },
	    invalidLinkTitle: "Nieprawidłowy link do sesji",
	    invalidLinkDescription: "Link do sesji jest brakujący lub nieprawidłowy. Sprawdź URL i spróbuj ponownie.",
	    resumeSupportNoteChecking:
	      "Uwaga: Happier wciąż sprawdza, czy ta maszyna może wznowić sesję dostawcy.",
	    resumeSupportNoteUnverified:
	      "Uwaga: Happier nie mógł zweryfikować obsługi wznawiania na tej maszynie.",
    resumeSupportDetails: {
      cliNotDetected: "Nie wykryto CLI na maszynie.",
      capabilityProbeFailed: "Nie udało się sprawdzić możliwości.",
      acpProbeFailed: "Nie udało się sprawdzić ACP.",
      loadSessionFalse: "Agent nie obsługuje ładowania sesji.",
    },
    inactiveResumable: "Nieaktywna (można wznowić)",
    inactiveMachineOffline: "Nieaktywna (maszyna offline)",
    inactiveNotResumable: "Nieaktywna",
    inactiveNotResumableNoticeTitle: "Nie można wznowić tej sesji",
    inactiveNotResumableNoticeBody: ({ provider }: { provider: string }) =>
      `Ta sesja została zakończona i nie można jej wznowić, ponieważ ${provider} nie obsługuje przywracania kontekstu tutaj. Rozpocznij nową sesję, aby kontynuować.`,
    machineOfflineNoticeTitle: "Maszyna jest offline",
    machineOfflineNoticeBody: ({ machine }: { machine: string }) =>
      `“${machine}” jest offline. Możesz teraz dodać wiadomość do kolejki; Happier będzie kontynuować, gdy maszyna wróci online.`,
      machineOfflineCannotResume:
        "Maszyna jest offline. Przywróć ją online, aby wznowić tę sesję.",
        openRuns: "Otwórz uruchomienia sesji",
        openAutomations: "Otwórz automatyzacje sesji",
        openSubagents: ({ count }: { count: number }) => (count > 0 ? `Otwórz podagentów (${count})` : 'Otwórz podagentów'),
        openTranscriptNavigation: "Otwórz nawigację transkrypcji",
        participants: {
          to: 'Do',
          lead: 'Główny',
          sendToTitle: 'Wyślij do',
          broadcast: ({ teamId }: { teamId: string }) => `Broadcast: ${teamId}`,
          executionRun: ({ runId }: { runId: string }) => `Uruchomienie ${runId}`,
          cardTo: ({ label }: { label: string }) => `Do: ${label}`,
          unsupportedAttachmentsOrReviewComments: 'Wysyłanie do odbiorcy nie obsługuje jeszcze załączników ani komentarzy do przeglądu.',
        },
        // Agent-activity row vocabulary. Status is rendered as a translated word, never as a raw
        // enum, so colour is never the only carrier of an abnormal state.
        agentActivity: {
            composer: {
                workflowsWithAgents: ({ workflows, agents }: { workflows: number; agents: number }) =>
                    `${workflows} ${plural({ count: workflows, one: 'przepływ pracy', few: 'przepływy pracy', many: 'przepływów pracy' })}, ${agents} ${plural({ count: agents, one: 'agent', few: 'agenci', many: 'agentów' })}`,
                workflowsRunning: ({ count }: { count: number }) =>
                    `${count} ${plural({ count, one: 'przepływ pracy', few: 'przepływy pracy', many: 'przepływów pracy' })} ${plural({ count, one: 'działa', few: 'działają', many: 'działa' })}`,
                subagentsWorking: ({ count }: { count: number }) =>
                    `${count} ${plural({ count, one: 'subagent', few: 'subagenci', many: 'subagentów' })} ${plural({ count, one: 'pracuje', few: 'pracują', many: 'pracuje' })}`,
                backgroundTasksRunning: ({ count }: { count: number }) =>
                    `${count} ${plural({ count, one: 'polecenie w tle', few: 'polecenia w tle', many: 'poleceń w tle' })} ${plural({ count, one: 'działa', few: 'działają', many: 'działa' })}`,
            },
          untitled: "Agent bez nazwy",
          screenTitle: "Agenci",
          transcriptScreenTitle: "Zapis agenta",
          menuTitle: "Akcje agenta",
          row: {
            a11yLabel: ({ title, status }: { title: string; status: string }) => `${title}, ${status}`,
              expand: ({ title }: { title: string }) => `Pokaż ostatnią aktywność: ${title}`,
              collapse: ({ title }: { title: string }) => `Ukryj ostatnią aktywność: ${title}`,
          },
          staleness: {
            quiet: "Brak niedawnych aktualizacji",
            stale: ({ minutes }: { minutes: number }) => `Brak aktualizacji od ponad ${minutes} min`,
          },
          sessionNotice: {
            stopped: "Ta sesja została zatrzymana — to, co widzisz, może już nie działać.",
            stoppedAuth: "Ta sesja została zatrzymana, ponieważ wygasło logowanie — to, co widzisz, może już nie działać.",
            unobserved: "Ta sesja nie jest już obserwowana — to, co widzisz, może już nie działać.",
          },
          backgroundTask: {
              title: "Polecenie w tle",
              statusWithDuration: ({ status, duration }: { status: string; duration: string }) => `${status} · ${duration}`,
              openCommand: "Otwórz polecenie w transkrypcji",
          },
          preview: {
              openDetails: 'Otwórz szczegóły',
              empty: 'Nic jeszcze nie zapisano',
          },
          status: {
            queued: "W kolejce",
            starting: "Uruchamianie",
            running: "W trakcie",
            waiting: "Oczekuje na zatwierdzenie",
            blocked: "Zablokowany",
            succeeded: "Zakończony",
            failed: "Niepowodzenie",
            timedOut: "Przekroczono czas",
            cancelled: "Anulowany",
            unknown: "Nieznany",
          },
          time: {
            staleA11y: ({ duration }: { duration: string }) => `Upłynęło ${duration}, brak niedawnych aktualizacji`,
            hoursMinutes: ({ hours, minutes }: { hours: number; minutes: string }) => `${hours} godz. ${minutes} min`,
            elapsedA11y: ({ duration }: { duration: string }) => `Działa od ${duration}`,
            totalA11y: ({ duration }: { duration: string }) => `Czas: ${duration}`,
          },
          action: {
            openFull: "Otwórz pełny widok",
            openAdvanced: "Szczegóły zaawansowane",
            send: "Wyślij wiadomość",
            stop: "Zatrzymaj",
            delete: "Usuń",
            deleteConfirmTitle: "Usunąć tego agenta?",
            deleteConfirmMessage: ({ title }: { title: string }) => `${title} zostanie usunięty z tej sesji.`,
            deleteConfirmAction: "Usuń",
            deleteTeam: "Usuń zespół",
            deleteTeamConfirmTitle: "Usunąć ten zespół?",
            deleteTeamConfirmMessage: "Wszyscy członkowie tego zespołu zostaną zatrzymani. Tej operacji nie można cofnąć.",
            deleteTeamConfirmAction: "Usuń zespół",
          },
          section: {
            working: "W trakcie",
            finished: "Zakończone",
          },
          list: {
            showAllFinished: ({ count }: { count: number }) => `Pokaż wszystkie (${count})`,
          },
          empty: {
            firstUseTitle: "Twoi agenci pojawią się tutaj",
            firstUseSubtitle: "Uruchom jednego, a zobaczysz, co robi, ile to trwa i kiedy potrzebuje Ciebie.",
          },
        },
        subagents: {
          messages: {
            teamLabel: ({ teamId }: { teamId: string }) => `Team: ${teamId}`,
            memberLabel: ({ memberLabel, teamId }: { memberLabel: string; teamId: string }) =>
              `${memberLabel} · ${teamId}`,
            launch: {
              createTeamTitle: "Utwórz zespół",
              createMemberTitle: "Uruchom członka zespołu",
            },
            command: {
              deleteTeamTitle: "Usuń zespół",
              deleteMemberTitle: "Wyłącz członka zespołu",
            },
          },
                    panel: {
            title: "Agenci",
            active: "Aktywne",
            recent: "Ostatnie",
            emptyActive: "Brak aktywnych agentów.",
            emptyRecent: "Nie ma jeszcze ostatnich agentów.",
            tabWithRunningCount: ({ count }: { count: number }) => `Agenci, uruchomionych: ${count}`,
            openFull: "Otwórz pełny widok",
            openAdvancedRun: "Szczegóły uruchomienia",
            send: "Wyślij wiadomość",
            delete: "Usuń",
            launchSectionTitle: "Uruchamianie",
            launchSectionSubtitle: "Uruchamiaj nowe agenty i wykonania z poziomu tej sesji.",
            sectionCount: ({ count }: { count: number }) => `${count}`,
            groupCount: ({ count }: { count: number }) => `${count} agenty`,
            launchExecutionRunsTitle: "Uruchom wykonania",
            launchExecutionRunsSubtitle: "Otwórz uruchamianie wykonania z ustawieniami przeglądu, planu lub delegowania.",
            launchExecutionRunsAdvanced: "Zaawansowane…",
            launchClaudeTeamsTitle: "Uruchom zespoły Claude",
            launchClaudeTeamsSubtitle: "Utwórz zespół lub uruchom członka zespołu za pomocą uporządkowanych poleceń zespołów Claude.",
            teamIdLabel: "ID zespołu",
            teamIdPlaceholder: "id-zespołu",
            teamDescriptionPlaceholder: "Za co odpowiada ten zespół?",
            launchClaudeTeamA11y: "Utwórz zespół Claude",
            launchClaudeTeamAction: "Utwórz zespół",
            teammateTeamIdLabel: "Zespół członka",
            teammateLabelPlaceholder: "Etykieta członka",
            teammateInstructionsPlaceholder: "Co powinien robić ten członek zespołu?",
            launchTeammateA11y: "Uruchom członka zespołu",
            launchTeammateAction: "Uruchom członka zespołu",
            typeFact: ({ value }: { value: string }) => `Typ: ${value}`,
            nativeTypeFact: ({ value }: { value: string }) => `Typ natywny: ${value}`,
            modelFact: ({ value }: { value: string }) => `Model: ${value}`,
            agentIdFact: ({ value }: { value: string }) => `ID agenta: ${value}`,
            durationFact: ({ value }: { value: string }) => `Czas trwania: ${value}`,
            providerFact: ({ value }: { value: string }) => `Dostawca: ${value}`,
            backendFact: ({ value }: { value: string }) => `Backend: ${value}`,
            intentFact: ({ value }: { value: string }) => `Intencja: ${value}`,
            errors: {
              teamIdRequired: "Najpierw wpisz ID zespołu.",
              memberTeamIdRequired: "Najpierw wpisz ID zespołu członka.",
              memberLabelRequired: "Najpierw wpisz etykietę członka.",
              memberInstructionsRequired: "Najpierw wpisz instrukcje dla członka.",
            },
          },
          details: {
            unavailable: "Ten zapis agenta nie jest już dostępny.",
          },
          kind: {
            execution_run: "Uruchomienie",
            agent_team_member: "Agent zespołu",
            subagent_sidechain: "Podagent",
          },
          intent: {
            review: "Przegląd",
            plan: "Planowanie",
            delegate: "Delegowanie",
          },
        },
        actionMenu: {
          openA11y: "Otwórz akcje sesji",
        },
      detailsPanel: {
        emptyHint: "Otwórz plik lub diff z prawego panelu.",
        unsupportedTab: "Nieobsługiwana karta szczegółów.",
        transcriptFromOtherSession: "Ten zapis rozmowy należy do innej sesji.",
        closeA11y: "Zamknij szczegóły",
          openRightSidebarA11y: "Otwórz prawy pasek boczny",
          closeRightSidebarA11y: "Zamknij prawy pasek boczny",
          openTabA11y: ({ title }: { title: string }) => `Otwórz kartę ${title}`,
          pinTabA11y: "Przypnij kartę",
          unpinTabA11y: "Odepnij kartę",
          pinnedTabA11y: "Przypięta karta",
          closeTabA11y: "Zamknij kartę",
          enterFocusModeA11y: "Włącz tryb skupienia panelu",
          exitFocusModeA11y: "Wyłącz tryb skupienia panelu",
      },
  
      actionsDraft: {
        noInputHints: "Ta akcja nie ma podpowiedzi wejściowych.",
        validation: {
          requiredField: ({ field }: { field: string }) =>
            `${field} jest wymagane.`,
        },
      },

    planOutput: {
      title: "Plan działania",
      recommendedBackend: "Zalecany backend",
      risks: "Ryzyka",
      milestones: "Kamienie milowe",
      adoptPlan: "Przyjmij plan",
      sending: "Wysyłanie…",
      failedToAdopt: "Nie udało się zastosować planu",
      a11y: {
        adoptPlan: "Przyjmij plan",
      },
    },

    reviewFindings: {
      title: ({ count }: { count: number }) => `Wyniki przeglądu (${count})`,
      questionsTitle: "Pytania recenzenta",
      assumptionsTitle: "Założenia",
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
        untriaged: "Oczekuje",
        accept: "Wprowadź poprawkę",
        reject: "Ignoruj",
        defer: "Zdecyduj później",
        needsRefinement: "Poproś o wyjaśnienie",
      },
      refinementPlaceholder: "Co wymaga wyjaśnienia?",
      actions: {
        applyTriage: "Zastosuj działania przeglądu",
        applying: "Zastosowywanie…",
        askReviewer: "Zapytaj recenzenta",
        answerQuestion: "Odpowiedz recenzentowi",
        applyAcceptedFindings: "Wprowadź wybrane poprawki",
        sendFollowUp: "Wyślij doprecyzowanie",
        sending: "Wysyłanie…",
      },
      errors: {
        applyTriageFailed: "Nie udało się zastosować działań przeglądu.",
        followUpFailed: "Nie udało się wysłać doprecyzowania przeglądu.",
        applyAcceptedFailed: "Nie udało się wysłać wybranych poprawek.",
      },
    },

      pendingMessages: {
        title: "Wiadomości oczekujące",
        indicator: ({ count }: { count: number }) => `Oczekujące (${count})`,
        badgeLabel: ({ count }: { count: number }) =>
          count > 0 ? `Oczekujące (+${count})` : "Oczekujące",
        deliveryStatus: {
          blocked: "Zablokowane",
          deliveryUncertain: 'Stan dostarczenia niepewny',
          delivering: "Dostarczanie",
          queuedInClaude: "W kolejce w Claude",
          queued: 'W kolejce',
          sending: 'Wysyłanie…',
          sendFailed: 'Nie wysłano',
          waitingForTurn: 'Oczekiwanie',
        },
        deliveryBlockedReasons: {
          terminalComposerDraft: "Szkic w terminalu blokuje dostarczenie",
          runtimeConfigBlocked: "Konfiguracja runtime blokuje dostarczenie",
          unsupportedAction: "Ta wiadomość używa nieobsługiwanej akcji dostarczenia",
          providerUnavailableBeforeAcceptance: "Dostawca jest tymczasowo niedostępny",
          ambiguousTerminalDelivery: "Stan dostarczenia jest niejednoznaczny",
          terminalHostUnreachable: "Host terminala jest nieosiągalny",
          runtimeDisposedBeforeDelivery: "Runtime zamknął się przed dostarczeniem",
          invalidPromptText: "Tekstu wiadomości nie można dostarczyć",
          manualUserHandled: "Oznaczono jako obsłużone",
          attemptExpiredBeforeWrite: "Próba dostarczenia wygasła przed zapisem",
          providerRejectedBeforeAcceptance: "Dostawca odrzucił wiadomość",
          steeringUnavailable: "Nie można sterować aktywną turą",
          payloadTooLarge: "Wiadomość jest za duża",
          unknown: "Stan dostarczenia wymaga sprawdzenia",
        },
	        empty: "Brak oczekujących wiadomości.",
	        decryptFailed: "Nie udało się odszyfrować tej oczekującej wiadomości.",
	        sendFailedNotice: 'Nie wysłano wiadomości. Sprawdź połączenie i spróbuj ponownie.',
	        waitingForTurnNotice: ({ minutes }: { minutes: number }) =>
	            minutes > 0
	                ? `Czekanie na zakończenie bieżącego zadania · trwa ${minutes} min`
	                : 'Czekanie na zakończenie bieżącego zadania',
	        waitingForPredecessorNotice: 'Oczekiwanie na wcześniejszą wiadomość',
	        waitingForRuntimeActivityNotice: 'Oczekiwanie na zakończenie aktywności środowiska',
	        runtimeActivityUnknownNotice: 'Oczekiwanie na stan aktywności środowiska',
	        waitingForRuntimeNotice: 'Oczekiwanie na ponowne połączenie środowiska',
	        steerUnavailableWaitingForTurnNotice: 'Nie można teraz wstawić do tej tury · zostanie wysłana po niej',
	        nonSteerableNotice: "Bieżąca tura nie może przyjąć wstawienia po tej zmianie trybu. Wiadomość uruchomi się później albo użyj Wyślij teraz, aby przerwać.",
	        steerBlockedTerminalDraftNotice: 'Oczekiwanie: szkic w polu tekstowym terminala blokuje dostarczenie. Wyczyść go w terminalu lub przerwij turę.',
	        clearTerminalComposer: {
	          action: "Wyczyść pole",
	          confirmTitle: "Wyczyścić pole terminala?",
	          confirmBody: "To odrzuci niewysłany tekst wpisany obecnie w terminalu. Wiadomości w kolejce będą mogły potem kontynuować.",
	          confirmButton: "Wyczyść pole",
	        },
	        actions: {
          up: "W górę",
          down: "W dół",
          edit: "Edytuj",
            viewMore: "Pokaż więcej",
            viewLess: "Pokaż mniej",
          steerNow: "Wstaw teraz",
          sendNow: "Wyślij teraz",
          sendNowInterrupt: "Wyślij teraz (przerwij)",
          interruptAndRunNow: "Przerwij i uruchom teraz",
          continueWaiting: "Czekaj dalej",
          dismiss: "Odrzuć",
          sendAsNew: "Wyślij jako nową",
          retryDelivery: "Ponów",
          retrySend: 'Wyślij ponownie',
          markHandled: "Oznacz jako obsłużone",
          requeue: "Przywróć do kolejki",
        },
        editPrompt: {
          title: "Edytuj oczekującą wiadomość",
        },
        removeConfirm: {
          title: "Usunąć oczekującą wiadomość?",
          body: "To usunie oczekującą wiadomość.",
        },
        discardConfirm: {
          title: "Odrzucić oczekującą wiadomość?",
          body: "To zachowa odrzuconą kopię i powstrzyma Happier przed dostarczeniem tej oczekującej wiadomości.",
        },
        markHandledConfirm: {
          title: "Oznaczyć oczekującą wiadomość jako obsłużoną?",
          body: "Użyj tego tylko wtedy, gdy dostawca już obsłużył wiadomość albo nie chcesz już, aby Happier ją dostarczył.",
        },
        dismissDeliveryConfirm: {
          title: "Odrzucić niepewne dostarczenie?",
          body: "Oryginalna wiadomość zostanie zarchiwizowana bez ponownego wysyłania. Jeśli dostawca później potwierdzi dostarczenie, Happier nadal może dodać oryginalną wiadomość do transkrypcji.",
        },
        sendAsNewConfirm: {
          title: "Wysłać tę wiadomość jako nową?",
          body: "Niepewne dostarczenie zostanie zarchiwizowane, a nowa kopia trafi do kolejki. Dostawca mógł już otrzymać oryginał, więc wiadomość może zostać obsłużona dwukrotnie.",
        },
        sendConfirm: {
          title: "Wyślij teraz?",
          interruptTitle: "Wyślij teraz (przerwij)?",
          body: "To przerwie bieżącą turę i wyśle tę wiadomość natychmiast.",
          resumeBody: "To wznowi sesję i natychmiast wyśle tę wiadomość.",
          takenTitle: 'Wiadomość jest już dostarczana',
          takenBody: 'Agent pobrał tę wiadomość, zanim można było mu przerwać, i kontynuuje bieżącą pracę. Zatrzymać ją teraz?',
        },
        discarded: {
          title: "Odrzucone wiadomości",
          subtitle:
            "Te wiadomości nie są już w kolejce. Ich dostarczenie może być niepewne; sprawdź historię rozmowy przed ponownym wysłaniem.",
          label: "Odrzucone",
          removeConfirm: {
            title: "Usunąć odrzuconą wiadomość?",
            body: "To usunie odrzuconą wiadomość.",
          },
        },
        errors: {
          updateFailed: "Nie udało się zaktualizować oczekującej wiadomości",
          deleteFailed: "Nie udało się usunąć oczekującej wiadomości",
          discardFailed: "Nie udało się odrzucić oczekującej wiadomości",
          sendFailed: "Nie udało się wysłać oczekującej wiadomości",
          restoreFailed: "Nie udało się przywrócić odrzuconej wiadomości",
          deleteDiscardedFailed: "Nie udało się usunąć odrzuconej wiadomości",
          sendDiscardedFailed: "Nie udało się wysłać odrzuconej wiadomości",
          reorderFailed: "Nie udało się zmienić kolejności oczekujących wiadomości",
          retryDeliveryFailed: "Nie udało się ponowić oczekującego dostarczenia",
          actionConflict: "Stan tej oczekującej wiadomości zmienił się podczas wykonywania działania. Sprawdź jej bieżący stan i spróbuj ponownie.",
          retrySendFailed: 'Nie udało się ponownie wysłać wiadomości',
          markHandledFailed: "Nie udało się oznaczyć oczekującego dostarczenia jako obsłużonego",
          clearTerminalComposerFailed: "Nie udało się wyczyścić pola terminala",
          clearTerminalComposerUnsupported: "Ta sesja nie obsługuje czyszczenia pola terminala z Happier.",
          clearTerminalComposerUnsafe: "Nie można teraz bezpiecznie wyczyścić pola terminala.",
        },
      },

      sharing: {
        title: "Udostępnianie",
        directSharing: "Udostępnianie bezpośrednie",
        addShare: "Udostępnij znajomemu",
      accessLevel: "Poziom dostępu",
      shareWith: "Udostępnij",
      sharedWith: "Udostępniono",
      noShares: "Nieudostępnione",
      viewOnly: "Tylko podgląd",
      viewOnlyDescription:
        "Może przeglądać sesję, ale nie może wysyłać wiadomości.",
      viewOnlyMode: "Tylko podgląd (sesja udostępniona)",
      noEditPermission: "Masz dostęp tylko do odczytu do tej sesji.",
      canEdit: "Może edytować",
      canEditDescription: "Może wysyłać wiadomości. Agent wykonuje je na Twoim komputerze z Twoim dostępem, więc udostępniaj to tylko osobom, którym ufasz.",
      canManage: "Może zarządzać",
      canManageDescription: "Może zarządzać udostępnianiem.",
      manageSharingDenied:
        "Nie masz uprawnień do zarządzania ustawieniami udostępniania dla tej sesji.",
      stopSharing: "Zatrzymaj udostępnianie",
      stopSharingDescription: "Cofa bezpośredni dostęp tej osoby.",
      recipientMissingKeys:
        "Ten użytkownik nie zarejestrował jeszcze kluczy szyfrowania.",
      permissionApprovals: "Może zatwierdzać uprawnienia",
      allowPermissionApprovals: "Zezwól na zatwierdzanie uprawnień",
      allowPermissionApprovalsDescription:
        "Pozwala temu użytkownikowi zatwierdzać prośby o uprawnienia i uruchamiać narzędzia na Twojej maszynie.",
      permissionApprovalsDisabledTitle:
        "Zatwierdzanie uprawnień jest wyłączone",
      permissionApprovalsDisabledPublic:
        "Linki publiczne są tylko do odczytu. Nie można zatwierdzać uprawnień.",
      permissionApprovalsDisabledReadOnly:
        "Masz dostęp tylko do odczytu do tej sesji.",
      permissionApprovalsDisabledInactive:
        "Ta sesja jest nieaktywna. Nie można zatwierdzać uprawnień.",
      permissionApprovalsDisabledNotGranted:
        "Właściciel nie pozwolił Ci zatwierdzać uprawnień dla tej sesji.",
      publicReadOnlyTitle: "Link publiczny (tylko do odczytu)",
      publicReadOnlyBody:
        "Ta sesja jest udostępniona przez link publiczny. Możesz przeglądać wiadomości i wyniki narzędzi, ale nie możesz wchodzić w interakcję ani zatwierdzać uprawnień.",

      publicLink: "Link publiczny",
      publicLinkActive: "Link publiczny jest aktywny",
      publicLinkDescription: "Każdy, kto ma ten link, może anonimowo wyświetlić sesję. Usuń lub wygeneruj link ponownie, aby odebrać dostęp wszystkim.",
      createPublicLink: "Utwórz link publiczny",
      regeneratePublicLink: "Wygeneruj nowy link publiczny",
      deletePublicLink: "Usuń link publiczny",
      linkToken: "Token linku",
      tokenNotRecoverable: "Token niedostępny",
      tokenNotRecoverableDescription:
        "Ze względów bezpieczeństwa tokeny linków publicznych są przechowywane jako hash i nie można ich odzyskać. Wygeneruj nowy link, aby utworzyć nowy token.",

      expiresIn: "Wygasa za",
      expiresOn: "Wygasa",
      days7: "7 dni",
      days30: "30 dni",
      never: "Nigdy",

      maxUsesLabel: "Maksymalna liczba użyć",
      unlimited: "Bez limitu",
      uses10: "10 użyć",
      uses50: "50 użyć",
      usageCount: "Liczba użyć",
      usageCountWithMax: ({ used, max }: { used: number; max: number }) =>
        `${used}/${max} użyć`,
      usageCountUnlimited: ({ used }: { used: number }) => `${used} użyć`,

      requireConsent: "Wymagaj zgody",
      requireConsentDescription: "Poproś o zgodę przed rejestrowaniem dostępu.",
      consentRequired: "Wymagana zgoda",
      consentDescription:
        "Ten link wymaga Twojej zgody na zapisanie adresu IP i user agenta.",
      acceptAndView: "Akceptuj i wyświetl",
      sharedBy: ({ name }: { name: string }) => `Udostępnione przez ${name}`,

      shareNotFound: "Link udostępniania nie istnieje lub wygasł",
      failedToDecrypt: "Nie udało się odszyfrować sesji",
      noMessages: "Brak wiadomości",
      session: "Sesja",
    },
  },

  commandPalette: {
    placeholder: "Wpisz polecenie lub wyszukaj...",
    noCommandsFound: "Nie znaleziono poleceń",
        shortcutsHelpTitle: 'Skróty klawiaturowe',
        shortcutsHelpBody: ({ shortcuts }: { shortcuts: string }) => `Aktywne skróty:\n${shortcuts}`,
        shortcutsHelpEmpty: 'Na tym urządzeniu nie ma aktywnych skrótów.',
        shortcutsHelpCommandPalette: 'Otwórz paletę poleceń',
        shortcutsHelpHelp: 'Otwórz skróty klawiaturowe',
        shortcutsHelpNewSession: 'Nowa sesja',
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
      category: "Zwierzaki",
      wakeTitle: "Obudź zwierzaka",
      wakeSubtitle: "Pokaż towarzysza na tej powierzchni.",
      tuckTitle: "Schowaj zwierzaka",
      tuckSubtitle: "Ukryj towarzysza na tej powierzchni.",
      resetPositionTitle: "Resetuj pozycję zwierzaka",
      resetPositionSubtitle: "Przenieś towarzysza z powrotem w domyślne miejsce.",
      chooseTitle: "Wybierz zwierzaka",
      chooseSubtitle: "Otwórz ustawienia zwierzaków.",
      refreshCodexTitle: "Odśwież zwierzaki Codex",
      refreshCodexSubtitle: "Otwórz ustawienia i wykryj lokalne zwierzaki Codex.",
    },
  },

  commandView: {
    completedWithNoOutput: "[Polecenie zakończone bez danych wyjściowych]",
  },

  delegation: {
    output: {
      title: "Delegowanie",
      deliverablesTitle: "Rezultaty",
    },
  },

  modelPickerOverlay: {
    refreshModelsA11y: "Odśwież modele",
    loadingModelsA11y: "Wczytywanie modeli…",
    refreshingModelsA11y: "Odświeżanie modeli…",
    searchPlaceholder: "Szukaj modeli…",
    customTitle: "Niestandardowe…",
    effectiveLabel: ({ label }: { label: string }) => `Aktywny: ${label}`,
  },

  voiceAssistant: {
    connecting: "Łączenie...",
    active: "Asystent głosowy aktywny",
    connectionError: "Błąd połączenia",
    label: "Asystent głosowy",
    tapToEnd: "Dotknij, aby zakończyć",
  },

  voiceSurface: {
    start: "Uruchom",
    stop: "Zatrzymaj",
    selectSessionToStart: "Wybierz sesje, aby uruchomic glos",
    targetSession: "Sesja docelowa",
    noTarget: "Nie wybrano sesji",
    clearTarget: "Wyczysc cel",
    errors: {
        sendFailed: "Nie udało się wysłać wiadomości do sesji.",
        sttFailed: "Nie udało się przetranskrybować tego, co powiedziałeś. Spróbuj ponownie.",
        sttTimeout: "Przekroczono czas rozpoznawania mowy. Sprawdź połączenie i spróbuj ponownie.",
        sttAuthFailed: "Rozpoznawanie mowy odrzuciło klucz API. Sprawdź klucz i jego ograniczenia w Ustawienia → Głos.",
        sttRateLimited: "Rozpoznawanie mowy osiągnęło limit zapytań. Odczekaj chwilę i spróbuj ponownie.",
        missingSttBaseUrl: "Ustaw adres URL serwera rozpoznawania mowy w Ustawienia → Głos.",
        missingSttApiKey: "Dodaj klucz API rozpoznawania mowy w Ustawienia → Głos.",
        recordingStartFailed: "Nie udało się uruchomić mikrofonu. Sprawdź, czy nie używa go inna aplikacja.",
        recordingStopFailed: "Nie udało się zakończyć nagrywania. Spróbuj ponownie.",
        deviceSttUnavailable: "Rozpoznawanie mowy nie jest dostępne na tym urządzeniu. Wybierz innego dostawcę rozpoznawania mowy w Ustawienia → Głos.",
        speechPermissionDenied: "Odmówiono dostępu do mikrofonu lub rozpoznawania mowy. Zezwól na niego w ustawieniach urządzenia.",
        deviceSttStartFailed: "Nie udało się uruchomić rozpoznawania mowy. Spróbuj ponownie.",
        localNeuralSttUnavailable: "Rozpoznawanie mowy na urządzeniu nie jest dostępne w tej wersji. Wybierz innego dostawcę rozpoznawania mowy w Ustawienia → Głos.",
        localNeuralPackNotInstalled: "Pobierz model mowy w Ustawienia → Głos.",
        localNeuralSttStartFailed: "Nie udało się uruchomić rozpoznawania mowy na urządzeniu. Spróbuj ponownie.",
        localNeuralAudioCaptureFailed: "Mikrofon nieoczekiwanie przestał działać. Spróbuj ponownie.",
        ttsFailed: "Nie udało się odtworzyć odpowiedzi głosowej. Sprawdź syntezę mowy w Ustawienia → Głos.",
        voiceAgentRequiresFeature: ({ feature }: { feature: string }) => `Tryb agenta wymaga włączenia „${feature}” w Ustawienia → Funkcje.`,
        voiceAgentUnavailable: "Agent głosowy nie jest dostępny na tym serwerze.",
        generic: "Wystąpił problem z głosem.",
    },
    a11y: {
      teleport: "Przenieś agenta głosowego",
      toggleActivity: "Przełącz aktywność głosową",
      clearActivity: "Wyczyść aktywność głosową",
      bargeIn: "Przerwij",
      cancelTurn: "Anuluj odpowiedź",
    },
  },

  voiceActivity: {
    title: "Aktywnosc glosowa",
    empty: "Brak aktywnosci glosowej.",
    clear: "Wyczysc",
    format: {
      voiceAgent: "Agent głosowy",
      you: "Ty",
      assistant: "Asystent",
      assistantStreaming: "Asystent…",
      action: "Akcja",
      error: "Błąd",
      status: "Stan",
      started: "Uruchomiono",
      stopped: "Zatrzymano",
      errorFallback: "błąd",
      eventFallback: "zdarzenie",
    },
  },

  devVoiceQa: {
    menuTitle: "Panel QA głosu",
    menuSubtitle: "Steruj prawdziwym agentem głosowym za pomocą tekstowych promptów",
    title: "Panel QA głosu",
    subtitle: "Uruchom skonfigurowane środowisko głosowe i wysyłaj prompty bez używania mikrofonu.",
    instructions: "Użyj tego ekranu, aby testować prawdziwego lokalnego agenta głosowego lub sesję ElevenLabs za pomocą deterministycznych promptów tekstowych. Pozostaw identyfikator sesji pusty, aby kierować na bieżący cel głosowy albo globalną sesję agenta głosowego.",
    configurationTitle: "Konfiguracja",
    configuredProvider: "Skonfigurowany dostawca",
    qaProvider: "Aktywny dostawca QA",
    qaStatus: "Stan QA",
    targetSession: "Bieżąca sesja docelowa",
    runtimeSession: "Aktywna sesja środowiska",
    inputsTitle: "Dane wejściowe",
    sessionIdLabel: "Nadpisanie ID sesji",
    sessionIdPlaceholder: "Pozostaw puste, aby użyć bieżącego celu głosowego",
    initialContextLabel: "Kontekst początkowy",
    initialContextPlaceholder: "Opcjonalny kontekst wysyłany przy starcie sesji QA",
    promptLabel: "Polecenie",
    promptPlaceholder: "Wpisz tekst, który chcesz wysłać do agenta głosowego",
    contextUpdateLabel: "Aktualizacja kontekstu",
    contextUpdatePlaceholder: "Opcjonalna późniejsza aktualizacja kontekstu",
    actionsTitle: "Akcje",
    sendContext: "Wyślij kontekst",
    usesCurrentProvider: "Ten panel zawsze używa bieżących ustawień głosu i prawdziwych integracji środowiska.",
    localModeHint: "Lokalne QA wymaga Local voice z trybem rozmowy ustawionym na Agent.",
    elevenLabsHint: "QA ElevenLabs wymaga skonfigurowanego dostawcy ElevenLabs i pomyślnego połączenia sesji czasu rzeczywistego.",
    transcriptTitle: "Transkrypt QA",
    transcriptEmpty: "Brak transkryptu QA.",
    activityTitle: "Aktywność głosowa",
    activityEmpty: "Brak zarejestrowanej aktywności głosowej dla bieżącej sesji QA.",
  },

  server: {
    // Used by Server Configuration screen (app/(app)/server.tsx)
    serverConfiguration: "Ustawienia Relay",
    enterServerUrl: "Proszę wprowadzić URL Relay",
    notValidHappyServer: "To nie jest prawidłowy Relay Happier",
    changeServer: "Zmień Relay",
    continueWithServer: "Kontynuować z tym Relay?",
    resetToDefault: "Resetuj do domyślnego",
    resetServerDefault: "Zresetować Relay do domyślnego?",
    validating: "Sprawdzanie...",
    validatingServer: "Sprawdzanie Relay...",
    serverReturnedError: "Relay zwrócił błąd",
    failedToConnectToServer: "Nie udało się połączyć z Relay",
    currentlyUsingCustomServer: "Aktualnie używany jest niestandardowy Relay",
    customServerUrlLabel: "URL niestandardowego Relay",
    advancedFeatureFooter:
      "To jest zaawansowana funkcja. Zmieniaj Relay tylko jeśli wiesz, co robisz. Po zmianie Relay będziesz musiał się wylogować i zalogować ponownie.",
    useThisServer: "Użyj tego Relay",
    autoConfigHint:
      "Jeśli hostujesz samodzielnie: najpierw skonfiguruj Relay, potem zaloguj się (lub utwórz konto), a na końcu połącz terminal.",
    renameServer: "Zmień nazwę Relay",
    renameServerPrompt: "Wpisz nową nazwę tego Relay.",
    renameServerGroup: "Zmień nazwę grupy Relay",
    renameServerGroupPrompt: "Wpisz nową nazwę tej grupy Relay.",
    serverNamePlaceholder: "Nazwa Relay",
    cannotRenameCloud: "Nie możesz zmienić nazwy Relay w chmurze.",
    removeServer: "Usuń Relay",
    removeServerConfirm: ({ name }: { name: string }) =>
      `Usunąć "${name}" z zapisanych Relay?`,
    removeServerDisconnectsThisComputer: ({ name }: { name: string }) => `Ten komputer rozłączy się też z „${name}”, a sesje agentów działające tu dla niego zostaną zatrzymane.`,
    removeServerMayDisconnectThisComputer: ({ name }: { name: string }) => `Jeśli ten komputer jest połączony z „${name}”, też się rozłączy, a sesje agentów działające tu dla niego zostaną zatrzymane.`,
    removeServerEndsSessions: ({ count }: { count: number }) => count === 1 ? 'Działa tu teraz 1 sesja agenta.' : `Działa tu teraz sesji agentów: ${count}.`,
    removeServerKeepsUserService: ({ name }: { name: string }) => `Usługa w tle tego komputera dla „${name}” została skonfigurowana poza Happier, więc zostaje bez zmian.`,
    removeServerDisconnectFailed: 'Ten komputer nie mógł rozłączyć się z tym relayem, więc relay został zachowany. Spróbuj ponownie.',
    removeServerAnywayTitle: 'Usunąć mimo to?',
    removeServerAnywayBody: ({ name }: { name: string }) => `Nie udało się sprawdzić usług w tle tego komputera, więc usługa dla „${name}” może tu nadal działać po usunięciu. Możesz ją później usunąć za pomocą Happier CLI.`,
    removeServerAnywayConfirm: 'Usuń mimo to',
    removeServerGroup: "Usuń grupę Relay",
    removeServerGroupConfirm: ({ name }: { name: string }) =>
      `Usunąć "${name}" z zapisanych grup Relay?`,
    cannotRemoveCloud: "Nie możesz usunąć Relay w chmurze.",
    signOutThisServer: "Czy wylogować się także z tego Relay?",
    signOutThisServerPrompt:
      "Na tym urządzeniu znaleziono zapisane dane logowania dla tego Relay.",
    savedServersTitle: "Zapisane Relaye",
    signedIn: "Zalogowano",
    signedOut: "Wylogowano",
    authStatusUnknown: "Nieznany stan uwierzytelnienia",
    switchToServer: "Przełącz na ten Relay",
    active: "Aktywny",
    default: "Domyślny",
    addServerTitle: "Dodaj Relay",
    switchForThisTab: "Przełącz dla tej karty",
    makeDefaultOnDevice: "Ustaw jako domyślny na tym urządzeniu",
    serverNameLabel: "Nazwa Relay",
    addAndUse: "Dodaj i użyj",
    addTargetsTitle: "Dodaj",
    addServerSubtitle: "Dodaj nowy Relay i przełącz na niego",
    notificationAddServerHint: "Ten Relay nie jest jeszcze zapisany na tym urządzeniu. Dodaj go poniżej, aby kontynuować.",
    serverCount: ({ count }: { count: number }) =>
      `${count} ${plural({ count, one: "Relay", few: "Relaye", many: "Relayów" })}`,
    useCanonicalServerUrlTitle: "Użyć kanonicznego URL Relay?",
    useCanonicalServerUrlBody:
      "Ten Relay podaje kanoniczny adres URL, który powinien działać z innych urządzeń. Użyć go zamiast wprowadzonego?",
    insecureHttpUrlTitle: "Niezabezpieczony URL Relay",
    insecureHttpUrlBody:
      "Ten adres URL używa http:// i może nie działać z telefonu lub spoza Twojej sieci LAN. Jeśli to możliwe, użyj HTTPS. Kontynuować mimo to?",
    signedOutSwitchConfirmTitle: "Nie jesteś połączony",
    signedOutSwitchConfirmBody:
      "Przełączyć na ten Relay i przejść do ekranu głównego, aby móc się zalogować lub utworzyć konto?",
    addServerGroupTitle: "Dodaj grupę Relay",
    addServerGroupSubtitle: "Utwórz wielokrotnie używaną grupę Relay",
    serverGroupNameLabel: "Nazwa grupy",
    serverGroupNamePlaceholder: "Moja grupa Relay",
    serverGroupServersLabel: "Relaye",
    saveServerGroup: "Zapisz grupę",
    serverGroupMustHaveServer:
      "Grupa Relay musi zawierać co najmniej jeden Relay.",
    relayDrift: {
        bannerDifferentRelayTitle: 'Usługa w tle jest połączona z innym Relay',
        bannerNeedsAuthTitle: 'Usługa w tle musi zalogować się do tego Relay',
        bannerNeedsAuthDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) => `Aplikacja używa ${activeRelayUrl}, ale usługa w tle nadal potrzebuje zatwierdzenia lub logowania.`,
        bannerAccountMismatchTitle: 'Usługa w tle jest zalogowana na innym koncie',
        bannerAccountMismatchDescription: ({ relay, account, appAccount }: { relay: string; account: string; appAccount: string }) => `Ten komputer jest połączony z ${relay} jako ${account}, a nie ${appAccount}.`,
        bannerNotConfiguredTitle: 'Usługa w tle nie jest jeszcze połączona z tym Relay',
        bannerNotConfiguredDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) => `Aplikacja używa ${activeRelayUrl}, ale ten komputer nie zakończył jeszcze łączenia usługi w tle.`,
        bannerNotInstalledTitle: 'Usługa w tle nie jest zainstalowana dla tego Relay',
        bannerNotInstalledDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) =>
            `Aplikacja używa ${activeRelayUrl}, ale ten komputer nadal musi zainstalować usługę w tle dla tego Relay.`,
        bannerNotRunningTitle: 'Usługa w tle jest zainstalowana, ale nie działa',
        bannerNotRunningDescription: ({ activeRelayUrl }: { activeRelayUrl: string }) =>
            `Aplikacja używa ${activeRelayUrl}, ale usługa w tle jest zatrzymana i trzeba ją ponownie uruchomić.`,
        repairAction: 'Połącz usługę w tle z tym Relay',
        connectHereAction: 'Połącz tu ten komputer',
        connectedElsewhere: ({ relay }: { relay: string }) => `Ten komputer jest połączony z ${relay}.`,
        connectedElsewhereAs: ({ relay, account }: { relay: string; account: string }) => `Ten komputer jest połączony z ${relay} jako ${account}.`,
        serviceConnectedElsewhere: ({ relay }: { relay: string }) => `Usługa w tle jest połączona z ${relay}.`,
        progressTitle: 'Łączenie usługi w tle z tym Relay',
        progressStepPrepare: 'Przygotuj usługę w tle',
        progressStepAuthenticate: 'Dokończ logowanie i zatwierdzanie',
        statusUnknown: 'Nieznany',
    },
    retention: {
      title: "Polityka retencji",
      summary: "Podsumowanie",
      keepForever: "Bez automatycznego usuwania",
      automaticDeletionEnabled: "Automatyczne usuwanie jest włączone",
      detailsUnavailable: "Automatyczne usuwanie jest włączone, ale ten klient nie może wyświetlić wszystkich aktywnych zasad",
      singlePolicySummary: ({ domain, policy }: { domain: string; policy: string }) => `${domain}: ${policy}`,
      relayCleanupSummary: ({ policies }: { policies: string }) => `Ten relay usuwa ${policies}.`,
      relayCleanupAfterDays: ({ domain, count }: { domain: string; count: number }) => `${domain} po ${count} ${plural({ count, one: 'dniu', few: 'dniach', many: 'dniach' })}`,
      relayCleanupInactiveSessionsAfterDays: ({ count }: { count: number }) => `nieaktywne sesje po ${count} ${plural({ count, one: 'dniu', few: 'dniach', many: 'dniach' })}`,
      deleteInactiveSessionsDays: ({ count }: { count: number }) => `Usuwa nieaktywne sesje po ${count} ${plural({ count, one: 'dniu', few: 'dniach', many: 'dniach' })}.`,
      deleteOlderThanDays: ({ count }: { count: number }) => `Usuwa dane po ${count} ${plural({ count, one: 'dniu', few: 'dniach', many: 'dniach' })}.`,
      sessionNotice: ({ count }: { count: number }) => `Ten serwer usuwa nieaktywne sesje po ${count} ${plural({ count, one: 'dniu', few: 'dniach', many: 'dniach' })} bezczynności.`,
      sessions: "Sesje",
      sessionMessages: "Transkrypcje sesji",
      sidechainMessages: "Transkrypcje podagentów",
      accountChanges: "Zmiany konta",
      voiceSessionLeases: "Dzierzawy sesji glosowych",
      feedItems: "Elementy kanalu",
      sessionShareAccessLogs: "Logi dostepu do udostepnionych sesji",
      publicShareAccessLogs: "Logi dostepu do publicznych udostepnien",
      terminalAuthRequests: "Zadania uwierzytelnienia terminala",
      accountAuthRequests: "Zadania uwierzytelnienia konta",
      authPairingSessions: "Sesje parowania uwierzytelniania",
      repeatKeys: "Klucze powtorzen",
      globalLocks: "Blokady globalne",
      automationRuns: "Uruchomienia automatyzacji",
      automationRunEvents: "Zdarzenia uruchomien automatyzacji",
    },
    multiServerView: {
      title: "Równoległy widok wielu Relay",
      footer: "Wybierz, czy łączyć wiele Relay w jednej liście sesji.",
      enableTitle: "Włącz widok równoległy",
      enableSubtitle: "Pokazuj razem sesje z wybranych Relay",
      presentationTitle: "Tryb prezentacji",
      presentation: {
        flatWithBadges: "Płaska lista z odznakami Relay",
        groupedByServer: "Pogrupowane według Relay",
      },
    },
  },

  sessionTags: {
    searchOrAddPlaceholder: "Szukaj lub dodaj tagi",
    editTagsLabel: "Edytuj tagi",
    noTagsFound: "Brak tagów",
    newTagItem: "Nowy tag…",
    newTagTitle: "Nowy tag",
    newTagMessage: "Wpisz nazwę nowego tagu.",
    newTagConfirm: "Dodaj",
  },

  sessionDrafts: {
    sectionTitle: 'Wersje robocze', badge: 'Wersja robocza', untitled: 'Wersja bez tytułu', continueEditing: 'Kontynuuj edycję', startAnother: 'Rozpocznij nową', startedOpen: "Sesja rozpoczęta · Otwórz",
    status: { offline: 'Poza siecią', syncing: 'Synchronizowanie', conflict: 'Konflikt', machineUnavailable: 'Maszyna niedostępna', attachmentNeedsAttention: 'Załącznik wymaga uwagi', starting: 'Uruchamianie', startFailed: 'Nie udało się uruchomić' },
    error: { title: 'Błąd szkicu', storageDescription: 'Nie udało się zapisać tego szkicu na tym urządzeniu. Skopiuj tekst w bezpieczne miejsce, zanim wyjdziesz; zapis zostanie ponowiony przy następnej edycji.', encryptionDescription: "To urządzenie nie mogło zsynchronizować szkicu.", showDetailsHint: 'Pokazuje, dlaczego ten szkic ma błąd' },
    new: { action: 'Nowa wersja robocza' }, delete: { action: 'Usuń wersję roboczą', confirmTitle: 'Usunąć wersję roboczą?', confirmDescription: 'Ta wersja robocza zostanie usunięta z Twoich urządzeń.' },
    conflict: { title: 'Konflikt wersji roboczej', description: 'To pole zmieniono na innym urządzeniu.', mine: 'Na tym urządzeniu', synced: 'Zsynchronizowane', useSynced: 'Użyj zsynchronizowanej', keepDevice: 'Zachowaj z urządzenia', copyMine: 'Kopiuj moją', copied: 'Skopiowano', copyFailed: 'Nie udało się skopiować', field: { text: 'Tekst', mentions: 'Wzmianki', attachments: 'Załączniki', recipient: 'Odbiorca', agentContinuation: 'Kontynuacja agenta', executionRunDelivery: 'Dostarczenie wykonania' } },
  },
  sessionsList: {
    serverHeader: ({ server }: { server: string }) => `Serwer: ${server}`,
    storagePersistedTab: "Happier",
    storageDirectTab: "Bezpośrednie",
    renameWorkspace: 'Zmień nazwę przestrzeni roboczej',
    renameWorkspacePromptTitle: 'Zmień nazwę przestrzeni roboczej',
    renameWorkspacePromptPlaceholder: 'Wprowadź nazwę...',
    resetWorkspaceName: 'Resetuj nazwę',
    viewOptions: 'Opcje widoku',
    searchSessions: 'Szukaj sesji',
    searchSessionsPlaceholder: 'Szukaj sesji...',
    filterByTags: 'Filtruj według tagów',
    folders: 'Foldery',
    addFolder: 'Dodaj folder',
    addFolderPromptTitle: 'Dodaj folder',
    addSubfolder: 'Dodaj podfolder',
    addSubfolderPromptTitle: 'Dodaj podfolder',
    folderNamePlaceholder: 'Nazwa folderu',
    renameFolder: 'Zmień nazwę folderu',
    renameFolderPromptTitle: 'Zmień nazwę folderu',
    moveFolder: 'Przenieś folder',
    deleteFolder: 'Usuń folder',
    deleteFolderPromptTitle: 'Usuń folder',
    deleteFolderPromptDescription: 'Sesje w tym folderze pozostaną w obszarze roboczym.',
    newSessionInFolder: 'Nowa sesja w folderze',
    clearFolderFocus: 'Wyczyść fokus folderu',
    folderVisibility: 'Widoczność folderów',
    folderViewTree: 'Widok folderów',
    folderViewOff: 'Ukryj foldery',
    folderSortMode: 'Kolejność folderów',
    folderSortFoldersFirst: 'Foldery najpierw',
    folderSortFoldersFirstDescription: 'Pokazuj foldery przed sesjami w każdej grupie.',
    folderSortMixed: 'Wymieszane z sesjami',
    folderSortMixedDescription: 'Zachowaj niestandardową kolejność folderów i sesji.',
    folderSortMixedDisabledInDateMode: 'Mieszana kolejność folderów jest dostępna w trybie kolejności niestandardowej.',
    filters: 'Filtry',
    moveToFolder: 'Przenieś do folderu',
    moveToWorkspaceRoot: 'Katalog główny przestrzeni roboczej',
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
        dragA11yBlockedDateOrderingMode: 'Kolejnością sesji steruje bieżące sortowanie według daty.',
        selectionSelectedCount: ({ count }: { count: number }) => count === 1 ? '1 session selected' : `${count} sessions selected`,
        selectionA11ySelectedCount: ({ count }: { count: number }) => count === 1 ? '1 session selected' : `${count} sessions selected`,
        selectionCheckboxA11yLabel: 'Wybierz sesję',
        selectionSelectAction: 'Wybierz',
        selectionSelectAllVisible: 'Wybierz wszystkie',
        selectionSelectAllVisibleA11yLabel: 'Wybierz wszystkie widoczne sesje',
        selectionAddTags: 'Dodaj tagi',
        selectionRemoveTags: 'Usuń tagi',
        selectionSetTags: 'Ustaw tagi',
        selectionKeepInAttention: 'Zostaw w sekcji Wymaga uwagi',
        selectionRemoveFromAttention: 'Usuń z sekcji Wymaga uwagi',
        selectionAddTagsPromptTitle: 'Dodaj tagi',
        selectionRemoveTagsPromptTitle: 'Usuń tagi',
        selectionSetTagsPromptTitle: 'Ustaw tagi',
        selectionTagsPromptMessage: 'Oddziel tagi przecinkami.',
        selectionTagsPlaceholder: 'tag-jeden, tag-dwa',
        selectionCancelA11yLabel: 'Anuluj zaznaczenie sesji',
        selectionProgress: ({ action, completed, total }: { action: string; completed: number; total: number }) => `${action} · ${completed} z ${total}`,
        selectionCancelRunningA11yLabel: 'Anuluj działanie na zaznaczonych sesjach',
        selectionResult: ({ action, succeeded, failed, skipped, cancelled }: { action: string; succeeded: number; failed: number; skipped: number; cancelled: number }) => [action, ...[succeeded > 0 ? `${succeeded} gotowe` : null, failed > 0 ? `${failed} nieudane` : null, skipped > 0 ? `${skipped} pominięte` : null, cancelled > 0 ? `${cancelled} anulowane` : null].filter(Boolean)].join(' · '),
        selectionStop: 'Zatrzymaj',
        selectionSelectFailed: 'Zaznacz nieudane',
        selectionConfirm: ({ action, count }: { action: string; count: number }) => `${action} ${count} selected ${count === 1 ? 'session' : 'sessions'}?`,
        selectionConfirmA11yLabel: ({ action }: { action: string }) => `Confirm ${action}`,
        selectionMoveSheetSourceLabel: ({ count }: { count: number }) => `${count} selected ${count === 1 ? 'session' : 'sessions'}`,
        orderingMode: {
            title: 'Kolejność sesji',
            description: 'Wybierz ręczną kolejność albo stabilne sortowanie według daty.',
            custom: 'Custom order',
            created: 'Sort by created date',
            updated: 'Sort by last activity',
        },
    attentionSectionTitle: 'Wymaga uwagi',
    reminders: {
      due: 'Czas na przypomnienie',
      title: 'Przypomnij mi', inOneHour: 'Za 1 godzinę', inThreeHours: 'Za 3 godziny',
      tomorrowMorning: 'Jutro rano', nextWeek: 'W przyszłym tygodniu', custom: 'Wybierz datę i godzinę…',
      customTitle: 'Wybierz datę i godzinę', customMessage: 'Wpisz lokalną datę i godzinę',
      customPlaceholder: '2026-09-08 09:00', futureTimeRequired: 'Wybierz czas w przyszłości.',
      dateLabel: 'Data', timeLabel: 'Godzina', addToPresets: 'Dodaj do ustawień',
      datePlaceholder: 'RRRR-MM-DD', hourLabel: 'godz.', minuteLabel: 'min',
      setReminder: 'Ustaw przypomnienie',
      remove: 'Usuń przypomnienie',
      presetPreviewUnavailable: 'Wybierz prawidłowy przyszły czas, aby zobaczyć podgląd.',
      managePresets: 'Zarządzaj ustawieniami', managePresetsMessage: 'Zmieniaj nazwy, kolejność lub usuwaj zapisane przypomnienia.',
      presetName: 'Nazwa ustawienia', movePresetUp: 'Przenieś wyżej', movePresetDown: 'Przenieś niżej',
      noPresets: 'Brak zapisanych ustawień', noPresetsMessage: 'Zapisz je przy następnym niestandardowym przypomnieniu.',
    },
    appearance: {
      setColor: 'Ustaw kolor',
      customColor: 'Własny kolor…',
      customColorTitle: 'Własny kolor',
      customColorMessage: 'Wybierz odcień lub wpisz wartość szesnastkową.',
      invalidColor: 'Użyj wartości szesnastkowej, np. #3A7BD5.',
      resetColor: 'Resetuj kolor',
      inheritedFromProject: 'Z projektu',
      customColorLabel: ({ hex }: { hex: string }) => `Własny kolor ${hex}`,
      colors: { blue: 'Niebieski', green: 'Zielony', orange: 'Pomarańczowy', yellow: 'Żółty', red: 'Czerwony', indigo: 'Indygo', purple: 'Fioletowy' },
    },
    workingSectionTitle: 'Pracuje',
    hideInactiveSessions: 'Ukryj nieaktywne sesje',
    showInactiveSessions: 'Pokaż nieaktywne sesje',
  },

  directSessions: {
    browseTitle: "Przeglądaj sesje dostawcy",
    browseOpenExisting: "Przeglądaj sesje dostawcy",
    browseActionSubtitle: "Wybierz maszynę, dostawcę i sesję, aby otworzyć ją tutaj.",
    browseFiltersTitle: "Wybierz źródło",
    browseMachines: "Maszyny",
    browseProviders: "Dostawcy",
    browseSources: "Źródła",
    browseSourceCodexUserHome: "Mój katalog Codex",
    browseSourceCodexConnectedServices: ({ service }: { service: string }) => `${service} connected services`,
    browseSourceClaudeDefault: "Domyślna konfiguracja Claude",
    browseSourceOpenCodeDefault: "Domyślny serwer OpenCode",
    browseSourceAcpAgentSessions: 'Sesje agenta',
    browseSourcePiDefault: "Domyślny katalog agenta Pi",
    browseCandidates: "Dostępne sesje",
    browseNoMachines: "Na razie nie ma dostępnych maszyn dla sesji bezpośrednich.",
    browseNoCandidates: "Nie znaleziono sesji dostawcy dla tej maszyny i dostawcy.",
    browseActivityRunning: "Uruchomiona",
        browseActivityRunningNow: "Uruchomiona teraz",
    browseActivityRecent: "Niedawna",
    browseActivityIdle: "Bezczynna",
    browseActivityUnknown: "Nieznana",
        browseSearchPlaceholder: "Szukaj sesji…",
        browseNoSearchResults: "Żadna sesja nie pasuje jeszcze do tego wyszukiwania.",
    browseLoadMore: "Wczytaj więcej sesji",
    browseFailedToLoad: "Nie udało się wczytać sesji dostawcy.",
    browseRequiresDaemonUpgrade: "Zaktualizuj Happier na tym komputerze, aby przeglądać sesje dostawcy.",
    browseLinkFailed: "Nie udało się połączyć wybranej sesji dostawcy.",
    deleteCandidateActionsAccessibilityLabel: ({ title }: { title: string }) => `Więcej działań dla ${title}`,
    deleteCandidateConfirmTitle: "Usunąć sesję dostawcy?",
    deleteCandidateConfirmMessage: ({ title, provider }: { title: string; provider: string }) => `Usunąć „${title}” z ${provider}? Tej operacji nie można cofnąć.`,
    deleteCandidateFailed: "Nie udało się usunąć sesji dostawcy.",
  },

    workspacePresentation: {
        checkoutKinds: {
            primary: 'Główny checkout',
            git_worktree: 'Worktree Git',
        },
    },
    sourceControlWorkspace: {
        createTitle: 'Utwórz połączony obszar roboczy',
        createSubtitle: 'Dodaj ten checkout do połączonego obszaru roboczego i otwórz jego ustawienia.',
        otherCheckoutsTitle: 'Inne checkouty',
        unlinkedWorktreesTitle: 'Niepołączone worktree\'y',
        createSessionInWorktreeTitle: 'Utwórz tutaj sesję',
        adoptWorktreeTitle: 'Dodaj worktree do obszaru roboczego',
    },

	  sessionInfo: {
	    // Used by Session Info screen (app/(app)/session/[id]/info.tsx)
	    title: "Informacje o sesji",
	    killSession: "Zakończ sesję",
    killSessionConfirm: "Czy na pewno chcesz zakończyć tę sesję?",
    stopSession: "Zatrzymaj sesję",
    stopSessionConfirm: "Czy na pewno chcesz zatrzymać tę sesję?",
    stopSessionControlUnavailable: "Happier nie może połączyć się ze sterowaniem sesją. Upewnij się, że maszyna sesji i daemon są online, a następnie spróbuj ponownie.",
    archiveSession: "Zarchiwizuj sesję",
    archiveSessionConfirm: "Czy na pewno chcesz zarchiwizować tę sesję?",
    workspaceTitle: "Obszar roboczy",
    workspaceLabel: "Obszar roboczy",
    linkWorkspaceTitle: "Połącz ten obszar roboczy",
    linkWorkspaceSubtitle: "Utwórz połączony obszar roboczy z tej ścieżki sesji i otwórz jego ustawienia.",
    openWorkspaceTitle: "Otwórz obszar roboczy",
    openWorkspaceSubtitle: "Otwórz szczegóły i ustawienia połączonego obszaru roboczego.",
    createWorktreeTitle: "Utwórz worktree",
    createWorktreeSubtitle: "Uruchom nową sesję, która utworzy Git worktree w tym połączonym obszarze roboczym.",
    locationLabel: "Lokalizacja",
    checkoutLabel: "Wybrany checkout",
    happySessionIdCopied: "ID sesji Happier skopiowane do schowka",
    failedToCopySessionId: "Nie udało się skopiować ID sesji Happier",
    happySessionId: "ID sesji Happier",
    claudeCodeSessionId: "ID sesji Claude Code",
    claudeCodeSessionIdCopied: "ID sesji Claude Code skopiowane do schowka",
    aiProfile: "Profil AI",
    aiProvider: "Dostawca AI",
    failedToCopyClaudeCodeSessionId:
      "Nie udało się skopiować ID sesji Claude Code",
    codexSessionId: "ID sesji Codex",
    codexSessionIdCopied: "ID sesji Codex skopiowane do schowka",
    failedToCopyCodexSessionId: "Nie udało się skopiować ID sesji Codex",
    opencodeSessionId: "ID sesji OpenCode",
    opencodeSessionIdCopied: "ID sesji OpenCode skopiowane do schowka",
    auggieSessionId: "ID sesji Auggie",
    auggieSessionIdCopied: "ID sesji Auggie skopiowane do schowka",
    geminiSessionId: "ID sesji Gemini",
    geminiSessionIdCopied: "ID sesji Gemini skopiowane do schowka",
    qwenSessionId: "ID sesji Qwen Code",
    qwenSessionIdCopied: "ID sesji Qwen Code skopiowane do schowka",
    kimiSessionId: "ID sesji Kimi",
    kimiSessionIdCopied: "ID sesji Kimi skopiowane do schowka",
    kiloSessionId: "ID sesji Kilo",
    kiloSessionIdCopied: "ID sesji Kilo skopiowane do schowka",
    kiroSessionId: "ID sesji Kiro",
    kiroSessionIdCopied: "ID sesji Kiro skopiowane do schowka",
    devinSessionId: "ID sesji Devin",
    devinSessionIdCopied: "ID sesji Devin skopiowane do schowka",
    agySessionId: "ID sesji Agy",
    agySessionIdCopied: "ID sesji Agy skopiowane do schowka",
    fxSessionId: "ID sesji FX",
    fxSessionIdCopied: "ID sesji FX skopiowane do schowka",
    droidSessionId: "ID sesji Factory Droid",
    codebuddySessionId: "ID sesji CodeBuddy",
    gooseSessionId: "ID sesji goose",
    droidSessionIdCopied: "ID sesji Factory Droid skopiowane do schowka",
    codebuddySessionIdCopied: "ID sesji CodeBuddy skopiowane do schowka",
    gooseSessionIdCopied: "ID sesji goose skopiowane do schowka",
    customAcpSessionId: "ID sesji niestandardowego ACP",
    grokSessionId: "ID sesji Grok",
    grokSessionIdCopied: "ID sesji Grok skopiowane do schowka",
    customAcpSessionIdCopied: "ID sesji niestandardowego ACP skopiowane do schowka",
    piSessionId: "ID sesji Pi",
    piSessionIdCopied: "ID sesji Pi skopiowane do schowka",
    copilotSessionId: "ID sesji Copilot",
    copilotSessionIdCopied: "ID sesji Copilot skopiowano do schowka",
    cursorSessionId: "ID sesji Cursor",
    cursorSessionIdCopied: "ID sesji Cursor skopiowano do schowka",
    metadataCopied: "Metadane skopiowane do schowka",
    failedToCopyMetadata: "Nie udało się skopiować metadanych",
    failedToKillSession: "Nie udało się zakończyć sesji",
    failedToStopSession: "Nie udało się zatrzymać sesji",
    failedToArchiveSession: "Nie udało się zarchiwizować sesji",
    connectionStatus: "Status połączenia",
    created: "Utworzono",
    lastUpdated: "Ostatnia aktualizacja",
    sequence: "Sekwencja",
    quickActions: "Szybkie akcje",
    markSessionRead: "Oznacz jako przeczytaną",
    markSessionReadSubtitle: "Wyczyść nieprzeczytaną uwagę dla tej sesji",
    markSessionUnread: "Oznacz jako nieprzeczytaną",
    markSessionUnreadSubtitle: "Zostaw tę sesję na liście nieprzeczytanych",
    keepInAttention: "Zostaw w sekcji Wymaga uwagi",
    keepInAttentionSubtitle: "Zostanie tutaj nawet po przeczytaniu",
    removeFromAttention: "Usuń z sekcji Wymaga uwagi",
    removeFromAttentionSubtitle: "Po przeczytaniu znów zejdzie niżej na liście",
    executionRunsSubtitle: "Zobacz uruchomienia tej sesji",
    automationsTitle: "Automatyzacje",
    automationsSubtitle: "Zarządzaj zaplanowanymi wiadomościami dla tej sesji",
    viewSessionLogTitle: "Zobacz log sesji",
    viewSessionLogSubtitle: "Otwórz podgląd końcówki logu na żywo dla tej sesji",
    pinSession: "Przypnij sesję",
        unpinSession: "Odepnij sesję",
        pinLimitExceeded: ({ count }: { count: number }) => `Możesz przypiąć maksymalnie ${count.toLocaleString()} sesji. Odepnij inną sesję i spróbuj ponownie.`,
    copyResumeCommand: "Kopiuj komendę wznowienia",
    resumeCommand: ({ sessionId }: { sessionId: string }) =>
      `happier resume ${sessionId}`,
    viewMachine: "Zobacz maszynę",
    viewMachineSubtitle: "Zobacz szczegóły maszyny i sesje",
    killSessionSubtitle: "Natychmiastowo zakończ sesję",
    stopSessionSubtitle: "Zatrzymaj proces sesji",
    archiveSessionSubtitle: "Przenieś tę sesję do Archiwum",
    archivedSessions: "Zarchiwizowane sesje",
    inactiveAndArchivedSessions: "Nieaktywne i zarchiwizowane sesje",
    unarchiveSession: "Przywróć z archiwum",
    unarchiveSessionConfirm: "Czy na pewno chcesz przywrócić tę sesję z archiwum?",
    unarchiveSessionSubtitle: "Przenieś tę sesję z powrotem do Inaktywnych",
    failedToUnarchiveSession: "Nie udało się przywrócić sesji z archiwum",
    metadata: "Metadane",
    host: "Host (nazwa)",
    path: "Ścieżka",
    operatingSystem: "System operacyjny",
    processId: "ID procesu",
    happyHome: "Katalog domowy Happier",
    attachFromTerminal: "Dołącz z terminala",
    tmuxTarget: "Cel tmux",
    tmuxFallback: "Fallback tmux",
    copyMetadata: "Kopiuj metadane",
    copyDebugInformation: "Kopiuj informacje",
    sessionInformation: "Informacje o sesji",
    happierSessionId: "ID sesji Happier",
    providerSessionId: ({ provider }: { provider: string }) => `ID sesji ${provider}`,
    debugInformationCopyLabel: "Informacje",
    providerSessionLogs: ({ provider }: { provider: string }) => `Logi sesji ${provider}`,
    agentState: "Stan agenta",
    rawJsonDevMode: "Surowy JSON (tryb deweloperski)",
    sessionStatus: "Status sesji",
    fullSessionObject: "Pełny obiekt sesji",
    controlledByUser: "Kontrolowany przez użytkownika",
    pendingRequests: "Oczekujące żądania",
    activity: "Aktywność",
    thinking: "Myśli",
    thinkingGroupCount: ({ count }: { count: number }) => `Myślenie ×${count}`,
    thinkingSince: "Myśli od",
    thinkingLevel: "Poziom myślenia",
    peerReportFrom: ({ name }: { name: string }) => `Raport od ${name}`,
    peerMessageFrom: ({ name }: { name: string }) => `Wiadomość od ${name}`,
    peerUnnamedSender: "innego agenta",
    cliVersion: "Wersja CLI",
    cliVersionOutdated: "Wymagana aktualizacja CLI",
    cliVersionOutdatedMessage: ({
      currentVersion,
      requiredVersion,
    }: {
      currentVersion: string;
      requiredVersion: string;
    }) =>
      `Zainstalowana wersja ${currentVersion}. Zaktualizuj do ${requiredVersion} lub nowszej`,
    updateCliInstructions:
      "Proszę uruchomić happier self update",
    deleteSession: "Usuń sesję",
    deleteSessionSubtitle: "Trwale usuń tę sesję",
    deleteSessionConfirm: "Usunąć sesję na stałe?",
    deleteSessionWarning:
      "Ta operacja jest nieodwracalna. Wszystkie wiadomości i dane powiązane z tą sesją zostaną trwale usunięte.",
    stopAndDeleteSession: "Zatrzymaj i usuń",
    stopAndDeleteSessionWarning: "Spowoduje to zatrzymanie sesji i trwałe usunięcie wszystkich jej wiadomości i danych. Tej operacji nie można cofnąć.",
    failedToDeleteSession: "Nie udało się usunąć sesji",
    sessionDeleted: "Sesja została pomyślnie usunięta",
    manageSharing: "Zarządzanie udostępnianiem",
    manageSharingSubtitle:
      "Udostępnij tę sesję znajomym lub utwórz publiczny link",
    renameSession: "Zmień nazwę sesji",
    renameSessionSubtitle: "Zmień wyświetlaną nazwę tej sesji",
    renameSessionPlaceholder: "Wprowadź nazwę sesji...",
    forkSession: "Utwórz gałąź sesji",
    forkSessionSubtitle: "Utwórz nową sesję z najnowszego kontekstu",
    newSessionSameSetup: "Nowa sesja z tą samą konfiguracją",
    newSessionSameSetupSubtitle: "Użyj ponownie maszyny, folderu, silnika, modelu i opcji tej sesji.",
    failedToRenameSession: "Nie udało się zmienić nazwy sesji",
    failedToMarkSessionRead: "Nie udało się oznaczyć sesji jako przeczytanej",
    failedToMarkSessionUnread: "Nie udało się oznaczyć sesji jako nieprzeczytanej",
    sessionRenamed: "Pomyślnie zmieniono nazwę sesji",
  },

  components: {
    emptyMainScreen: {
      // Used by SessionGettingStartedGuidance component
      readyToCode: "Gotowy do kodowania?",
      installCli: "Zainstaluj Happier CLI",
      runIt: "Uruchom je",
      scanQrCode: "Zeskanuj kod QR",
      openCamera: "Otwórz kamerę",
      runCommand: "$ happier",
    },
    emptyMessages: {
      noMessagesYet: "Brak wiadomości",
      created: ({ time }: { time: string }) => `Utworzono ${time}`,
    },
    emptySessionsTablet: {
      noActiveSessions: "Brak aktywnych sesji",
      startNewSessionDescription:
        "Rozpocznij nową sesję na dowolnej z połączonych maszyn.",
      startNewSessionButton: "Rozpocznij nową sesję",
      openTerminalToStart:
        "Otwórz nowy terminal na komputerze, aby rozpocząć sesję.",
    },
  },

  zen: {
    title: "Zen",
    add: {
      placeholder: "Co trzeba zrobić?",
    },
    home: {
      noTasksYet: "Brak zadań. Stuknij +, aby dodać.",
    },
    view: {
      workOnTask: "Pracuj nad zadaniem",
      clarify: "Doprecyzuj",
      delete: "Usuń",
      linkedSessions: "Powiązane sesje",
      tapTaskTextToEdit: "Stuknij tekst zadania, aby edytować",
    },
  },

  agentInput: {
      keepKeyboard: { label: "Nie zamykaj klawiatury po wysłaniu" },
      historyPosition: ({ index, total }: { index: number; total: number }) => `${index} z ${total}`,
      sendOptions: {
          title: "Opcje wysyłania",
          sendAndStartAnother: "Wyślij i rozpocznij kolejną",
          sendAndOpen: "Wyślij i otwórz sesję",
          queue: "Dodaj do kolejki",
          hint: "Przytrzymaj, aby wybrać sposób wysłania",
      },
      chipPicker: {
          selectedOptionAccessibilityLabel: ({ option }: { option: string }) => `${option}. Wybrano.`,
      },
    suggestionGroups: {
      files: 'Pliki',
      plugins: 'Wtyczki',
      sessions: 'Sesje',
      skills: 'Umiejętności',
      commands: 'Polecenia',
    },
    nonSteerableSend: {
      title: 'Agent jest zajęty',
      modeChangeMessage: 'Zmiany trybu uprawnień nie można zastosować do trwającej tury.',
      providerConfigMessage: 'Zmiany tego ustawienia dostawcy nie można zastosować do trwającej tury.',
      specialCommandMessage: 'Tego polecenia nie można wykonać podczas aktywnej tury.',
      interruptAndSend: 'Przerwij i wyślij teraz',
      applySettingAndSteer: 'Zastosuj ustawienie i steruj teraz',
      applyNamedSettingAndSteer: ({ setting, value }: { setting: string; value: string }) => `Zastosuj ${setting} → ${value} i steruj teraz`,
      steerWithoutApplying: 'Steruj teraz bez stosowania (zastosuje się przy następnej wiadomości)',
      queueForAfterTurn: 'Dodaj do kolejki po turze',
    },
    dropToAttach: "Upuść, aby dołączyć pliki",
    providerUsage: {
      title: "Użycie dostawcy",
      titleForProvider: ({ provider }: { provider: string }) => `Użycie ${provider}`,
      activeAccount: ({ account }: { account: string }) => `Konto: ${account}`,
      accessibilityLabel: ({ value }: { value: string }) =>
        `Użycie dostawcy: ${value}`,
      remaining: ({ percent }: { percent: string }) => `pozostało ${percent}`,
      remainingWithReset: ({ percent, reset }: { percent: string; reset: string }) =>
        `pozostało ${percent} · reset za ${reset}`,
      usedCount: ({ used, limit }: { used: string; limit: string }) =>
        `${used}/${limit} użyto`,
      duration: {
        now: "teraz",
        outdated: "nieaktualne",
        daysHours: ({ days, hours }: { days: number; hours: number }) =>
          `${days}d ${hours}g`,
        hoursMinutes: ({ hours, minutes }: { hours: number; minutes: number }) =>
          `${hours}g ${minutes}m`,
        hours: ({ hours }: { hours: number }) => `${hours}g`,
        minutes: ({ minutes }: { minutes: number }) => `${minutes}m`,
      },
    },
    usageOverflow: {
      accessibilityLabel: "Pokaż ukryte szczegóły użycia",
    },
    envVars: {
      title: "Zmienne środowiskowe",
      titleWithCount: ({ count }: { count: number }) =>
        `Zmienne środowiskowe (${count})`,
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
      title: "TRYB UPRAWNIEŃ",
      approvalPresets: {
        manualApproval: {
          label: "Zapytaj o zgodę",
          description: "Agent pyta przed użyciem narzędzi wymagających zgody. Nadal obowiązują jego reguły dotyczące narzędzi.",
        },
        smartApproval: {
          label: "Inteligentna zgoda",
          description: "Agent ocenia, które użycia narzędzi wymagają zgody. Nadal obowiązują jego reguły dotyczące narzędzi.",
        },
      },
      effectiveLabel: ({ label }: { label: string }) => `Obowiązuje: ${label}`,
      nativeModeOverrides: ({ mode }: { mode: string }) => `Tryb agenta ${mode} ma pierwszeństwo przed tym ustawieniem uprawnień. Usuń wybór trybu, aby użyć ustawienia uprawnień.`,
      planModeGuidance: "Użyj osobnego ustawienia „Tryb”, aby przełączyć się na Plan, jeśli dostawca go udostępnia.",
      agentDefaultPermissions: ({ agent }: { agent: string }) => `Tryb domyślny używa ustawień zatwierdzania dla ${agent}.`,
      default: "Domyślny",
      readOnly: "Tylko do odczytu",
      acceptEdits: "Akceptuj edycje",
      safeYolo: "Auto",
      yolo: "YOLO",
      plan: "Tryb planowania",
      bypassPermissions: "Tryb YOLO",
      badgeAccept: "Akceptuj",
      badgePlan: "Plan",
      badgeReadOnly: "Tylko do odczytu",
      badgeSafeYolo: "Auto",
      badgeYolo: "YOLO",
      badgeAcceptAllEdits: "Akceptuj wszystkie edycje",
      badgeBypassAllPermissions: "Omiń wszystkie uprawnienia",
      badgePlanMode: "Tryb planowania",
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
      on: "Indeksowanie: włączone",
      off: "Indeksowanie: wyłączone",
    },
      model: {
        title: "MODEL",
        useCliSettings: "Użyj ustawień CLI",
        configureInCli: "Skonfiguruj modele w ustawieniach CLI",
        running: ({ model }: { model: string }) => `Uruchomiony: ${model}`,
        lastUsed: ({ model }: { model: string }) => `Ostatnio używany: ${model}`,
        lastReported: ({ model }: { model: string }) => `Ostatnio zgłoszony: ${model}`,
        applyTimingNextMessage: "Obowiązuje od następnej wiadomości",
        applyTimingNewSession: "Obowiązuje po rozpoczęciu nowej sesji",
        selectedForResume: "Wybrany model zostanie użyty po wznowieniu tej sesji.",
        extendedContextToggleLabel: 'Kontekst 1M',
        extendedContextToggleDescription: 'Użyj rozszerzonego okna kontekstu 1M tokenów dla tego modelu.',
        extendedContextLabel: ({ model }: { model: string }) => `${model} (1M)`,
        customDescription: "Użyj id modelu, którego nie ma na liście.",
        customPromptBody: "Wpisz id modelu",
        customPlaceholder: "np. claude-3.5-sonnet",
      },
    codexPermissionMode: {
      title: "TRYB UPRAWNIEŃ",
      default: "Ustawienia CLI",
      plan: "Tryb planowania",
      readOnly: "Tryb tylko do odczytu",
      safeYolo: "Auto",
      yolo: "YOLO",
      badgePlan: "Plan",
      badgeReadOnly: "Tylko do odczytu",
      badgeSafeYolo: "Auto",
      badgeYolo: "YOLO",
    },
    codexModel: {
      title: "MODEL CODEX",
      gpt5CodexLow: "gpt-5-codex niski",
      gpt5CodexMedium: "gpt-5-codex średni",
      gpt5CodexHigh: "gpt-5-codex wysoki",
      gpt5Minimal: "GPT-5 Minimalny",
      gpt5Low: "GPT-5 Niski",
      gpt5Medium: "GPT-5 Średni",
      gpt5High: "GPT-5 Wysoki",
    },
    geminiPermissionMode: {
      title: "TRYB UPRAWNIEŃ GEMINI",
      default: "Domyślny",
      readOnly: "Tylko do odczytu",
      safeYolo: "Bezpieczne YOLO",
      yolo: "YOLO",
      badgeReadOnly: "Tylko do odczytu",
      badgeSafeYolo: "Bezpieczne YOLO",
      badgeYolo: "YOLO",
    },
    geminiModel: {
      title: "MODEL GEMINI",
      gemini25Pro: {
        label: "Gemini 2.5 Pro",
        description: "Najbardziej zaawansowany",
      },
      gemini25Flash: {
        label: "Gemini 2.5 Flash",
        description: "Szybki i wydajny",
      },
      gemini25FlashLite: {
        label: "Gemini 2.5 Flash Lite",
        description: "Najszybszy",
      },
    },
    context: {
      remaining: ({ percent }: { percent: number }) => `Pozostało ${percent}%`,
      badgeLabel: "Kontekst",
      windowTitle: "Okno kontekstu",
      usedDetail: ({
        percent,
        used,
        total,
      }: {
        percent: string;
        used: string;
        total: string;
      }) => `${percent} • wykorzystano ${used}/${total} kontekstu`,
      description: "Automatycznie kompaktuje kontekst, gdy jest to potrzebne.",
    },
    suggestion: {
      fileLabel: "PLIK",
      folderLabel: "KATALOG",
    },
    mode: {
      sectionTitle: "Tryb",
      badge: ({ name }: { name: string }) => `Tryb: ${name}`,
      badgePending: ({ name }: { name: string }) => `Tryb: ${name} (oczekuje)`,
      refreshModesA11y: "Odśwież tryby",
      pendingSwitching: ({ from, to }: { from: string; to: string }) =>
        `Oczekuje: przełączanie z ${from} na ${to}`,
      currentMode: ({ name }: { name: string }) => `Aktualnie: ${name}`,
      loadingModes: "Ładowanie trybów…",
      refreshingModes: "Odświeżanie trybów…",
      useDefaultModeHint: "Użyj domyślnego trybu dla tego agenta.",
      startIn: ({ name }: { name: string }) => `Uruchom w: ${name}`,
      build: "Buduj",
      buildDescription: "Domyślne zachowanie",
      plan: "Planowanie",
      planDescription: "Najpierw pomyśl",
    },
    acp: {
      modeSectionTitle: "Tryb",
      refreshModesA11y: "Odśwież tryby",
      pendingSwitching: ({ from, to }: { from: string; to: string }) =>
        `Oczekuje: przełączanie z ${from} na ${to}`,
      currentMode: ({ name }: { name: string }) => `Aktualnie: ${name}`,
      loadingModes: "Ładowanie trybów…",
      refreshingModes: "Odświeżanie trybów…",
      useDefaultModeHint: "Użyj domyślnego trybu dla tego agenta.",
      startIn: ({ name }: { name: string }) => `Uruchom w: ${name}`,
      optionsSectionTitle: "Opcje",
      currentValue: ({ value }: { value: string }) => `Aktualnie: ${value}`,
      optionOverriddenBy: ({ name }: { name: string }) => `Nadpisane przez ${name}`,
      pendingValue: ({
        current,
        requested,
      }: {
        current: string;
        requested: string;
      }) => `Oczekuje: ${current} → ${requested}`,
    },
    actionMenu: {
      title: "AKCJE",
      files: "Pliki",
      stop: "Zatrzymaj",
    },
    noMachinesAvailable: "Brak maszyn",
  },

  machineLauncher: {
    showLess: "Pokaż mniej",
    showAll: ({ count }: { count: number }) =>
      `Pokaż wszystkie (${count} ${plural({ count, one: "ścieżka", few: "ścieżki", many: "ścieżek" })})`,
    enterCustomPath: "Wprowadź niestandardową ścieżkę",
    offlineUnableToSpawn: "Nie można utworzyć nowej sesji, offline",
  },

  sidebar: {
    sessionsTitle: "Happier",
  },

  toolView: {
    open: "Otwórz szczegóły",
    expand: "Rozwiń/zwiń",
    input: "Wejście",
    output: "Wyjście",
    payloadTruncated: "Duży ładunek skrócony ze względu na wydajność.",
    showFullPayload: "Pokaż pełny ładunek",
    showLessPayload: "Pokaż mniej",
  },

  tools: {
    common: {
      more: ({ count }: { count: number }) => `+${count} więcej`,
      elapsedSeconds: ({ seconds }: { seconds: string }) => `${seconds}s`,
      unknownToolTitle: "Narzędzie",
      autoApproved: "zatwierdzono automatycznie",
      autoReviewAsked: "automatyczny przegląd zapytał",
      autoReviewAskedNoRule: "zapytano: brak pasującej reguły automatycznego przeglądu",
    },
    taskOutputView: {
      waitingForTask: "Oczekiwanie na zakończenie zadania w tle.",
    },
    taskStopView: {
      stoppedCommandLabel: "Zatrzymane polecenie",
    },
    bashView: {
      cwd: ({ cwd }: { cwd: string }) => `📁 ${cwd}`,
      backgroundNotice: "Wysłano w tło — ten krok nie czeka na zakończenie.",
      commandDiffTitle: "Surowe polecenie",
      commandDiffHint:
        "Podgląd polecenia ukrywa krótki prefiks czyszczenia środowiska, aby zachować czytelność. Pełne surowe polecenie jest pokazane poniżej.",
    },
    webFetch: {
      httpStatus: ({ status }: { status: number }) => `HTTP ${status}`,
    },
    codeSearch: {
      aggregateMatchUnavailable: '1 dopasowanie; szczegóły nie zostały podane.',
      aggregateMatchesUnavailable: ({ count }: { count: number }) => `${count} dopasowań; szczegóły nie zostały podane.`,
      aggregateFilesUnavailable: ({ count }: { count: number }) => `${count} plików; szczegóły nie zostały podane.`,
      detailsUnavailable: "Wyszukiwanie zakończone; szczegóły nie zostały podane.",
      truncated: "Wyniki mogą być skrócone.",
    },
    fullView: {
      description: "Opis",
      inputParams: "Parametry wejściowe",
      output: "Wyjście",
      error: "Błąd",
      completed: "Narzędzie ukończone pomyślnie",
      noOutput: "Nie wygenerowano żadnego wyjścia",
      running: "Narzędzie działa...",
      debug: "Debugowanie",
      show: "Pokaż",
      hide: "Ukryj",
      rawJsonDevMode: "Surowy JSON (tryb deweloperski)",
    },
    agentTeamView: {
      team: "Zespół",
      member: "Członek",
      type: "Typ",
      content: "Treść",
      status: "Stan",
      description: "Opis",
    },
    subAgentRunView: {
      planTitle: "Plan działania",
      delegateTitle: "Delegowanie",
      reviewDigestTitle: "Skrót przeglądu",
    },
  workflowActivityView: {
      untitled: "Przepływ pracy",
      loading: "Ładowanie…",
      unavailable: "Szczegóły niedostępne",
      noDetail: "Brak dalszych szczegółów",
      statusActive: "Uruchomiony",
      statusComplete: "Ukończony",
      statusFailed: "Nieudany",
      statusStopped: "Zatrzymany",
      statusInterrupted: "Przerwano",
      statusBlocked: "Zablokowany",
      statusCancelled: "Anulowany",
      statusUnknown: "Nieznany",
      phaseUntitled: "Faza",
      phaseActivity: "Aktywność",
      phaseComplete: ({ complete, total }: { complete: number; total: number }) => `${complete}/${total} ukończonych`,
      phaseActive: ({ count }: { count: number }) => `${count} aktywnych`,
      phaseFailed: ({ count }: { count: number }) => `${count} nieudanych`,
      phaseBlocked: ({ count }: { count: number }) => `${count} zablokowanych`,
      phasePending: ({ count }: { count: number }) => `${count} oczekujących`,
      phaseSummary: ({ index, total, complete, agents }: { index: number; total: number; complete: number; agents: number }) => `Faza ${index} z ${total} · ${complete}/${agents} agentów`,
      agentFraction: ({ complete, total }: { complete: number; total: number }) => `${complete}/${total} agentów`,
      agentsCount: ({ count }: { count: number }) => `${count} agentów`,
      tokens: ({ tokens }: { tokens: string }) => `${tokens} tokenów`,
      toolCalls: ({ count }: { count: number }) => `${count} narzędzi`,
      showMore: ({ count }: { count: number }) => `Pokaż ${count}`,
      detailShowMore: 'Pokaż więcej',
      detailShowLess: 'Pokaż mniej',
  },
    changeTitleView: {
      titleLabel: "Tytuł",
    },
    enterPlanMode: {
      title: "Włączono tryb planowania",
      body:
        "Agent będzie teraz przedstawiać uporządkowany plan przed podjęciem działania. Gdy będziesz gotowy, możesz wyjść z trybu planowania lub poprosić o zmiany.",
    },
    structuredResult: {
      exit: "Kod wyjścia",
      stdout: "Standardowe wyjście",
      stderr: "Standardowy błąd",
      diff: "Różnice",
      result: "Wynik",
      items: "Elementy",
      more: ({ count }: { count: number }) => `+${count} więcej`,
    },
    taskLikeSummary: {
        submitted: 'Przesłano',
      createTaskWithSubject: ({ subject }: { subject: string }) => `Utwórz subagenta: ${subject}`,
      createTask: "Utwórz subagenta",
      listTasks: "Pokaż subagentów",
      updateTaskWithIdStatus: ({ id, status }: { id: string; status: string }) => `Zaktualizuj subagenta ${id} → ${status}`,
      updateTaskWithId: ({ id }: { id: string }) => `Zaktualizuj subagenta ${id}`,
      updateTask: "Zaktualizuj subagenta",
    },
    taskView: {
      moreTools: ({ count }: { count: number }) => `+${count} narzędzi więcej`,
    },
    workspaceIndexingPermission: {
      defaultTitle: "Indeksowanie obszaru roboczego",
      description:
        "Indeksowanie pomaga agentowi szybciej przeszukiwać bazę kodu i udzielać dokładniejszych odpowiedzi. Może to skanować pliki w Twoim obszarze roboczym.",
      optionFallback: "Opcja",
      chooseOptionHint: "Aby kontynuować, wybierz jedną z opcji poniżej.",
    },
    acpHistoryImport: {
      title: "Zaimportować historię sesji?",
      defaultNote:
        "Ta historia sesji różni się od tego, co jest już w Happier. Import może spowodować duplikaty.",
      counts: {
        local: ({ count }: { count: number }) => `Lokalnie: ${count}`,
        remote: ({ count }: { count: number }) => `Zdalnie: ${count}`,
      },
      preview: {
        localTail: "Lokalnie (koniec)",
        remoteTail: "Zdalnie (koniec)",
        unknownRole: "nieznany",
      },
      actions: {
        import: "Importuj",
        skip: "Pomiń",
      },
    },
    multiEdit: {
      editNumber: ({ index, total }: { index: number; total: number }) =>
        `Edycja ${index} z ${total}`,
      replaceAll: "Zamień wszystkie",
      summaryEdits: ({ count }: { count: number }) =>
        `${count} ${plural({ count, one: "edycja", few: "edycje", many: "edycji" })}`,
    },
    subAgentTitle: ({ label }: { label: string }) => `${label} Agent`,
    names: {
      task: "Zadanie",
      subAgent: "Podagent",
      terminal: "Konsola",
      searchFiles: "Wyszukaj pliki",
      search: "Wyszukaj",
      searchContent: "Wyszukaj zawartość",
      listFiles: "Lista plików",
      planProposal: "Propozycja planu",
      readFile: "Czytaj plik",
      editFile: "Edytuj plik",
      writeFile: "Zapisz plik",
      fetchUrl: "Pobierz URL",
      readNotebook: "Czytaj notatnik",
      editNotebook: "Edytuj notatnik",
      todoList: "Lista zadań",
      webSearch: "Wyszukiwanie w sieci",
      reasoning: "Rozumowanie",
      applyChanges: "Zaktualizuj plik",
      viewDiff: "Różnice",
      turnDiff: "Różnice tury",
      question: "Pytanie",
      changeTitle: "Zmień tytuł",
      switchMode: "Zmień tryb",
      taskOutput: "Wynik zadania",
      taskStop: "Zatrzymaj zadanie",
    },
    desc: {
      terminalCmd: ({ cmd }: { cmd: string }) => `Terminal(cmd: ${cmd})`,
      searchPattern: ({ pattern }: { pattern: string }) =>
        `Wyszukaj(wzorzec: ${pattern})`,
      searchPath: ({ basename }: { basename: string }) =>
        `Wyszukaj(ścieżka: ${basename})`,
      fetchUrlHost: ({ host }: { host: string }) => `Pobierz URL(url: ${host})`,
      editNotebookMode: ({ path, mode }: { path: string; mode: string }) =>
        `Edytuj notatnik(plik: ${path}, tryb: ${mode})`,
      todoListCount: ({ count }: { count: number }) =>
        `Lista zadań(liczba: ${count})`,
      webSearchQuery: ({ query }: { query: string }) =>
        `Wyszukiwanie w sieci(zapytanie: ${query})`,
      grepPattern: ({ pattern }: { pattern: string }) =>
        `grep(wzorzec: ${pattern})`,
      multiEditEdits: ({ path, count }: { path: string; count: number }) =>
        `${path} (${count} ${plural({ count, one: "edycja", few: "edycje", many: "edycji" })})`,
      readingFile: ({ file }: { file: string }) => `Odczytywanie ${file}`,
      writingFile: ({ file }: { file: string }) => `Zapisywanie ${file}`,
      modifyingFile: ({ file }: { file: string }) => `Modyfikowanie ${file}`,
      modifyingFiles: ({ count }: { count: number }) =>
        `Modyfikowanie ${count} ${plural({ count, one: "pliku", few: "plików", many: "plików" })}`,
      modifyingMultipleFiles: ({
        file,
        count,
      }: {
        file: string;
        count: number;
      }) =>
        `${file} i ${count} ${plural({ count, one: "więcej", few: "więcej", many: "więcej" })}`,
      showingDiff: "Pokazywanie zmian",
      turnDiffRecap: "Podsumowanie zmian z tej tury",
    },
    askUserQuestion: {
        submit: "Wyślij odpowiedź",
        dismiss: 'Odrzuć pytanie',
        dismissed: 'Pytanie odrzucone',
        submissionFailures: {
            unconfirmed: "Happier nie mógł potwierdzić Twojej odpowiedzi. Spróbuj ponownie lub otwórz terminal Claude, aby ją sprawdzić.",
            update: "Zaktualizuj Happier CLI i spróbuj ponownie.",
            reconnect: "Połącz ponownie tę sesję i spróbuj jeszcze raz.",
            retry: "Nie udało się przyjąć odpowiedzi. Sprawdź ją i spróbuj ponownie.",
        },
      claudeDialogNotice: {
        header: "Okno dialogowe Claude",
        question: "Claude wyświetla okno dialogowe. Otwórz terminal, aby je sprawdzić i wybrać sposób kontynuacji.",
        openTerminal: "Otwórz terminal",
        description: "Sprawdź okno dialogowe i odpowiedz na nie w terminalu Claude.",
        closedInTerminal: "Zamknięto w terminalu Claude",
      },
      multipleQuestions: ({ count }: { count: number }) =>
        `${count} ${plural({ count, one: "pytanie", few: "pytania", many: "pytań" })}`,
      other: "Inne",
      otherDescription: "Wpisz własną odpowiedź",
      otherPlaceholder: "Wpisz swoją odpowiedź...",
    },
    exitPlanMode: {
    selectionLimit: ({ count }: { count: number }) => `Wybierz maksymalnie ${count} odpowiedzi. Odznacz jedną, aby wybrać inną.`,
      approve: "Zatwierdź plan",
      reject: "Odrzuć",
      requestChanges: "Poproś o zmiany",
      planMissing:
        "Nie podano treści planu. Sprawdź plan w wiadomości powyżej albo poproś agenta, aby dołączył go do prośby o zatwierdzenie.",
      requestChangesPlaceholder:
        "Napisz Claude, co chcesz zmienić w tym planie…",
      requestChangesSend: "Wyślij uwagi",
      requestChangesEmpty: "Wpisz, co chcesz zmienić.",
      requestChangesFailed:
        "Nie udało się poprosić o zmiany. Spróbuj ponownie.",
      responded: "Odpowiedź wysłana",
      approvalMessage:
        "Zatwierdzam ten plan. Proszę kontynuować implementację.",
      rejectionMessage:
        "Nie zatwierdzam tego planu. Proszę go poprawić lub zapytać mnie, jakie zmiany chciałbym wprowadzić.",
    },
  },

  files: {
            revealInFiles: "Pokaż w plikach",
            openChanges: "Otwórz zmiany",
    searchPlaceholder: "Wyszukaj pliki...",
    clearSearchA11y: "Wyczyść wyszukiwanie",
    createFileA11y: "Utwórz plik",
    createFolderA11y: "Utwórz folder",
    createFilePromptTitle: "Utwórz plik",
    createFilePromptBody: "Wprowadź ścieżkę względną względem katalogu głównego projektu.",
    createFileInvalidPath:
      "Nieprawidłowa ścieżka pliku. Użyj ścieżki względnej w obrębie workspace, np. src/new-file.ts.",
    createFileFailed: "Nie udało się utworzyć pliku.",
    createFolderPromptTitle: "Utwórz folder",
	    createFolderPromptBody:
	      "Wprowadź ścieżkę folderu względną względem katalogu głównego projektu.",
	    createFolderInvalidPath:
	      "Nieprawidłowa ścieżka folderu. Użyj ścieżki względnej w obrębie workspace, np. src/new-folder.",
	    createFolderFailed: "Nie udało się utworzyć folderu.",
	    repositoryTree: {
	      actions: {
	        copyPath: "Kopiuj ścieżkę",
	        download: "Pobierz",
	        downloadAsZip: "Pobierz jako ZIP",
	        openWith: 'Otwórz za pomocą',
	        share: 'Udostępnij',
	      },
	      dropToUpload: "Upuść pliki, aby przesłać",
	      rename: {
	        title: "Zmień nazwę",
	        body: "Wprowadź nową ścieżkę względną względem katalogu głównego projektu.",
	        invalidPath:
	          "Nieprawidłowa ścieżka. Użyj ścieżki względnej w obrębie workspace, np. src/new-file.ts.",
	        failed: "Nie udało się zmienić nazwy.",
	        conflicts: {
	          title: "Element docelowy już istnieje",
	          body: ({ path }: { path: string }) => `"${path}" już istnieje. Co chcesz zrobić?`,
	        },
	      },
	      deleteFolder: {
	        title: "Usunąć folder?",
	        body: ({ path }: { path: string }) =>
	          `Usunąć folder ${path} i całą jego zawartość?`,
	        confirm: "Usuń folder",
	      },
	      deleteFile: {
	        title: "Usunąć plik?",
	        body: ({ path }: { path: string }) => `Usunąć plik ${path}?`,
	      },
	      delete: {
	        failed: "Nie udało się usunąć.",
	      },
	      download: {
	        notReady: "Pobieranie nie jest jeszcze dostępne.",
	      },
	    },
	    changeRow: {
	      viewDiffA11y: ({ file }: { file: string }) => `Pokaż diff dla ${file}`,
	      status: {
	        untracked: "Plik nieśledzony",
        added: "Nowy plik",
        deleted: "Usunięty plik",
        renamed: "Zmieniona nazwa pliku",
        copied: "Skopiowany plik",
        conflicted: "Plik w konflikcie",
        modified: "Zmodyfikowany plik",
      },
    },
    projectLinkPicker: {
      title: "Połącz plik projektu",
      searchFailed: "Wyszukiwanie nie powiodło się. Spróbuj ponownie.",
    },
    detachedHead: "odłączony HEAD",
    branchSwitchDialog: {
      title: "Przełącz gałąź",
      body: "Masz niezacommitowane zmiany. Jak chcesz je obsłużyć?",
      leaveTitle: ({ branch }: { branch: string }) => `Zostaw moje zmiany na ${branch}`,
      leaveSubtitle: "Utwórz stash na bieżącej gałęzi i przełącz.",
      bringTitle: ({ branch }: { branch: string }) => `Przenieś moje zmiany na ${branch}`,
      bringSubtitle: "Spróbuj przełączyć i zachować zmiany na nowej gałęzi.",
    },
    branchMenu: {
      openA11y: "Otwórz menu gałęzi",
      failedToLoad: "Nie udało się wczytać gałęzi.",
      unavailable: "Lista gałęzi niedostępna",
      empty: "Nie znaleziono gałęzi",
      searchPlaceholder: "Szukaj gałęzi...",
      category: {
        actions: "Akcje",
        branches: "Gałęzie",
        worktrees: "Worktree'y",
        remote: "Zdalne",
        local: "Lokalne",
        options: "Opcje",
      },
      publish: {
        title: "Opublikuj gałąź",
        subtitle: "Wypchnij bieżącą gałąź do zdalnej gałęzi upstream",
        short: "Opublikuj",
        failed: "Nie udało się opublikować gałęzi.",
      },
      create: {
        title: "Utwórz gałąź",
        subtitle: ({ name }: { name: string }) => `Utwórz "${name}"`,
        failed: "Nie udało się utworzyć gałęzi.",
      },
      switch: {
        failed: "Nie udało się przełączyć gałęzi.",
      },
      branch: {
        upstream: ({ upstream }: { upstream: string }) => `Upstream: ${upstream}`,
      },
      remotes: {
        show: "Pokaż gałęzie zdalne",
        hide: "Ukryj gałęzie zdalne",
        subtitle: "Uwzględniaj gałęzie zdalne na liście",
      },
      worktrees: {
        createFromCurrentBranchTitle: "Nowy worktree z bieżącej gałęzi",
        createFromCurrentBranchSubtitle: ({ branch }: { branch: string }) => `Utwórz nowy worktree z ${branch} i rozpocznij tam sesję.`,
        createFromCurrentBranchDetachedSubtitle: "Przełącz się na gałąź przed utworzeniem worktree z bieżącej gałęzi.",
        createFromAnotherBranchTitle: "Nowy worktree z innej gałęzi",
        createFromAnotherBranchSubtitle: "Otwórz przepływ nowej sesji, aby wybrać inną gałąź lub użyć istniejącego worktree.",
        removeTitle: "Usuń worktree",
        removeSubtitle: ({ target }: { target: string }) => `Usuń ${target} z tego repozytorium.`,
        removeConfirmTitle: "Usunąć worktree?",
        removeConfirmBody: ({ path }: { path: string }) => `Usunąć worktree w lokalizacji ${path}? Tego nie można cofnąć.`,
        removeConfirmButton: "Usuń worktree",
        pruneTitle: "Oczyść nieaktualne worktree",
        pruneSubtitle: "Wyczyść nieaktualne metadane worktree dla tego repozytorium.",
        createFailed: "Nie udało się utworzyć worktree.",
        removeFailed: "Nie udało się usunąć worktree.",
        pruneFailed: "Nie udało się oczyścić worktree.",
      },
      pullRequests: {
        checkoutLocalTitle: "Pobierz pull request",
        checkoutLocalSubtitle: "Wklej URL PR lub merge requesta, numer albo komendę checkout.",
        openWorktreeTitle: "Otwórz pull request w worktree",
        openWorktreeSubtitle: "Przygotuj pull request w osobnym worktree i uruchom tam sesję.",
        promptTitle: "Referencja pull requesta",
        promptBody: "Wklej URL pull requesta lub merge requesta, numer albo komendę checkout.",
        promptPlaceholder: "https://github.com/owner/repo/pull/123",
        invalidReferenceBody: "Podaj prawidłową referencję pull requesta lub merge requesta.",
        checkoutFailed: "Nie udało się pobrać pull requesta.",
        worktreeFailed: "Nie udało się przygotować worktree dla pull requesta.",
      },
      indexLock: {
        title: "Usunąć nieaktualną blokadę Git?",
        body: "Git zgłosił blokadę indeksu. Jeśli nie działa inna komenda Git, Happier może usunąć nieaktualną blokadę i spróbować ponownie.",
        confirm: "Usuń blokadę i ponów",
        recoveryFailed: "Nie udało się usunąć blokady indeksu Git.",
      },
      stashOverwrite: {
        title: "Nadpisać stash gałęzi?",
        body: ({ branch }: { branch: string }) =>
          `Stash dla ${branch} już istnieje. Nadpisać go?`,
        confirm: "Nadpisz stash",
      },
    },
    stash: {
      summaryA11y: "Otwórz szczegóły stash",
      summaryTitle: "Zarządzane stashe",
      detailsTitle: "Zarządzane stashe",
      empty: "Brak zarządzanych stashy.",
      failedToLoad: "Nie udało się załadować stashy.",
      failedToLoadDiff: "Nie udało się załadować diffu stasha.",
      diffTruncated: "Diff ucięty (limit wyjścia).",
      writeDisabled: "Operacje zapisu kontroli źródła są wyłączone.",
      noSelection: "Wybierz stash, aby kontynuować.",
      selectA11y: ({ stash }: { stash: string }) => `Wybierz stash ${stash}`,
      restore: "Przywróć",
      discard: "Odrzuć",
      restoreFailed: "Nie udało się przywrócić stasha.",
      discardFailed: "Nie udało się odrzucić stasha.",
      restoreConfirm: {
        title: "Przywrócić zmiany ze stasha?",
        body: "Zastosuje zmiany ze stasha do katalogu roboczego. Konflikty mogą wymagać ręcznego rozwiązania.",
        confirm: "Przywróć",
      },
      discardConfirm: {
        title: "Odrzucić zmiany ze stasha?",
        body: "To trwale usunie ten stash.",
        confirm: "Odrzuć",
      },
    },
    summary: ({ staged, unstaged }: { staged: number; unstaged: number }) =>
      `${staged} przygotowanych • ${unstaged} nieprzygotowanych`,
    branchSummary: {
      ahead: "Przed",
      behind: "Za",
      included: "Uwzględnione",
      staged: "Zindeksowane",
      pending: "Oczekujące",
      unstaged: "Niezindeksowane",
      upstreamLabel: ({ upstream }: { upstream: string }) => `Upstream ${upstream}`,
      noUpstream: "Brak upstream",
    },
    stageActions: {
      selectPendingDiffMode:
        "Wybierz tryb diff „Oczekujące”, aby wybrać linie do commitu.",
      unableToBuildPatchFromSelection:
        "Nie udało się zbudować patcha z wybranych linii.",
      diffChangedRefreshAndReselect:
        "Diff się zmienił — odśwież i wybierz linie ponownie.",
    },
    discardChangesFor: ({ path }: { path: string }) => `Odrzuć zmiany dla ${path}`,
    commitSelection: {
      addToCommit: "Dodaj do commitu",
      removeFromCommit: "Usuń z commitu",
    },
    sourceControlStatus: {
      changedFilesLabel: ({ count }: { count: number }) =>
        `${count} ${plural({ count, one: "plik", few: "pliki", many: "plików" })}`,
    },
    repositoryChangedFiles: ({ count }: { count: number }) =>
      `Repository changed files (${count})`,
    sessionAttributedChanges: ({ count }: { count: number }) =>
      `Session-attributed changes (${count})`,
    latestTurnChanges: ({ count }: { count: number }) =>
      `Zmiany ostatniej tury (${count})`,
    selectedForCommitChanges: ({ count }: { count: number }) =>
      `Wybrane do commita (${count})`,
    latestTurnDescription:
      'Zmiany pochodzące od dostawcy z ostatnio zakończonej tury.',
    otherRepositoryChanges: ({ count }: { count: number }) =>
      `Other repository changes (${count})`,
    attributionReliabilityHigh:
      "Atrybucja best-effort. Widok repozytorium pozostaje źródłem prawdy.",
    attributionReliabilityLimited:
      "Ograniczona wiarygodność: wiele sesji jest aktywnych dla tego repozytorium. Pokazuję tylko bezpośrednią atrybucję.",
    attributionLegendFull:
      "direct = z operacji tej sesji, inferred = atrybucja na podstawie snapshotu",
    attributionLegendDirectOnly: "direct = z operacji tej sesji",
    inferredSuppressed: ({ count }: { count: number }) =>
      `${count} inferred file${count === 1 ? "" : "s"} kept in repository-only changes.`,
    noSessionAttributedChanges:
      "Obecnie nie wykryto zmian przypisanych do sesji.",
    noLatestTurnChanges:
      "Obecnie nie wykryto zmian ostatniej tury.",
    notRepo: "To nie jest repozytorium kontroli wersji",
    notUnderSourceControl: "Ten katalog nie jest pod kontrolą wersji",
    repositoryInit: {
      initialize: "Zainicjuj repozytorium",
      initializing: "Inicjowanie…",
      confirmTitle: "Zainicjować repozytorium?",
      confirmBody: "Utworzy repozytorium Git w tym folderze. Istniejące pliki nie zostaną dodane do stagingu ani zatwierdzone.",
      errors: {
        failed: "Nie udało się zainicjować repozytorium.",
      },
    },
    searching: "Wyszukiwanie plików...",
      noFilesFound: "Nie znaleziono plików",
      noFilesInProject: "Brak plików w projekcie",
      repositoryFolderLoadFailed: "Nie można wczytać folderu",
      repositoryCollapseAll: "Zwiń wszystko",
    commitCreated: "Utworzono commit",
    commitRefreshFailed: ({ sha }: { sha: string }) => `Commit ${sha} został utworzony, ale odświeżenie repozytorium nie powiodło się. Ponów odświeżenie stanu kontroli wersji.`,
    refreshingRepository: "Odświeżanie repozytorium…",
    retryRefresh: "Ponów odświeżenie",
    sourceControlOperationsLog: {
      title: "Ostatnie operacje kontroli wersji",
      allSessions: "Wszystkie sesje",
      thisSession: "Ta sesja",
      emptyThisSession: "Brak ostatnich operacji dla tej sesji.",
    },
    operationsHistory: {
      recentCommits: "Ostatnie commity",
      noCommitsAvailable: "Brak commitów.",
      loadMore: "Wczytaj więcej commitów",
    },
      reviewFilterPlaceholder: "Filtruj pliki...",
      reviewNoMatches: "Brak dopasowań",
      reviewLargeDiffOneAtATime: "Wykryto duży diff; różnice będą wczytywane podczas przewijania.",
      reviewDiffRequestFailed: "Nie można wczytać diffu",
      reviewPreviousHunk: "Poprzedni fragment",
      reviewNextHunk: "Następny fragment",
      reviewUnableToLoadDiff: "Nie można wczytać diffu",
      tryDifferentTerm: "Spróbuj innego terminu wyszukiwania",
      previousSearchResults: "Wyniki poprzedniego wyszukiwania",
      searchResults: ({ count }: { count: number }) =>
        `Wyniki wyszukiwania (${count})`,
    projectRoot: "Katalog główny projektu",
    stagedChanges: ({ count }: { count: number }) =>
      `Przygotowane zmiany (${count})`,
      unstagedChanges: ({ count }: { count: number }) =>
        `Nieprzygotowane zmiany (${count})`,
      // File viewer strings
      fileReadFailed: "Nie udało się odczytać pliku",
      androidFileActionsUnavailable: "Operacje na plikach Android nie są dostępne w tej wersji aplikacji. Zaktualizuj Happier i spróbuj ponownie.",
      fileSharingUnavailable: "Udostępnianie plików nie jest dostępne na tym urządzeniu.",
      fileCleanupFailed: "Nie można usunąć pliku tymczasowego",
      fileTooLargeToPreview: "Plik jest zbyt duży, aby go wyświetlić",
      fileWriteFailed: "Nie udało się zapisać pliku",
      fileEditor: {
        experimentalHint:
          "Edycja jest eksperymentalna. Zapisz, aby zapisać zmiany z powrotem do worktree sesji.",
        frontmatterReadOnly: "Frontmatter (tylko do odczytu)",
      },
      fileEditingUnsupported:
        "Edycja plików nie jest obsługiwana przez podłączonego daemona. Zaktualizuj Happier na maszynie, aby włączyć operacje zapisu.",
      fileChangedExternally:
        "Ten plik zmienił się na dysku podczas edycji. Szkic pozostał bez zmian; sprawdź najnowszą wersję pliku przed zapisaniem.",
      selectionFailed: "Nie udało się zaktualizować wyboru",
      openReviewCommentsFailed: "Nie udało się otworzyć komentarzy do przeglądu",
        reviewPreviousFile: "Poprzedni plik",
                  reviewNextFile: "Następny plik",
                  reviewComments: {
          title: ({ count }: { count: number }) => `Komentarze przeglądu (${count})`,
          placeholder: "Dodaj komentarz do przeglądu…",
          jump: "Przejdź",
          addCommentA11y: "Dodaj komentarz",
          closeCommentA11y: "Zamknij komentarz",
          draftsChipLabel: ({ count }: { count: number }) => `Przegląd (${count})`,
          modalSubtitle: "Sprawdź, które komentarze zostaną wysłane z następną wiadomością.",
          modalSummary: ({ included, count }: { included: number; count: number }) =>
            `${included} z ${count} wybranych do następnego promptu`,
          goToComposer: 'Przejdź do wiadomości',
          detachOrDiscardTitle: "Usunąć komentarze przeglądu?",
          detachOrDiscardBody:
            "Odłączenie zachowa komentarze, ale wykluczy je z następnego promptu. Odrzucenie je usunie.",
          detachFromPrompt: "Odłącz od promptu",
          errors: {
            empty: "Komentarz nie może być pusty",
            couldNotMapSelection: "Nie udało się powiązać zaznaczenia z linią diffu",
          },
        },
        commitDetails: {
          missingContext: "Brak kontekstu commitu",
          failedToLoadDiff: "Nie udało się wczytać diffu commitu",
          diffUnavailableTitle: "Diff commitu niedostępny",
          diffUnavailableHint:
            "Spróbuj ponownie otworzyć commit z ekranu Pliki.",
          commitLabel: "Zatwierdzenie",
          running: ({ operation }: { operation: string }) => `W toku: ${operation}`,
          revert: {
            title: "Cofnij commit",
            button: "Cofnij commit",
            confirm: "Cofnij",
            success: "Commit został cofnięty",
            failed: "Nie udało się cofnąć commitu",
          },
        },
        commitRevertUnavailable: "Cofnięcie jest niedostępne dla tego commitu.",
	        commitMessageEditor: {
	          placeholder: "Wiadomość commita",
	          generate: "Wygeneruj",
	          generating: "Generowanie…",
	          applySuggestion: "Zastosuj sugestię",
	          suggestionReady: "Sugestia jest gotowa. Zastosować ją?",
	          commit: "Wykonaj commit",
	          generateFailed: "Nie udało się wygenerować wiadomości commitu",
	          generatorDisabled: "Generator wiadomości commitu jest wyłączony",
	        },
      commitAdjacentPush: {
        accessibilityLabel: ({ target }: { target: string }) => `Push do ${target}`,
        confirm: {
          title: "Wysłać lokalne commity?",
          body: ({ target }: { target: string }) =>
            `Wyślij lokalne commity do ${target}.`,
          push: "Tak",
          notNow: "Nie",
          pushAndDontAskAgain: "Push i nie pytaj ponownie",
        },
      },
      loadingFile: ({ fileName }: { fileName: string }) =>
        `Ładowanie ${fileName}...`,
        binaryFile: "Plik binarny",
        videoPreview: 'Podgląd wideo',
        imagePreviewTooLarge: "Podgląd obrazu jest zbyt duży, aby go wyświetlić",
        sessionMedia: {
          generatedImageA11y: ({ name }: { name: string }) => `Otwórz wygenerowany obraz ${name}`,
          attachmentImageA11y: ({ name }: { name: string }) => `Otwórz załączony obraz ${name}`,
          toolArtifactImageA11y: ({ name }: { name: string }) => `Otwórz obraz artefaktu narzędzia ${name}`,
          imageUnavailable: 'Obraz jest niedostępny',
        },
        cannotDisplayBinary: "Nie można wyświetlić zawartości pliku binarnego",
        diff: "Różnice",
      file: "Plik",
      markdown: "Markdown",
    diffModes: {
      pending: "Oczekujące",
      included: "Uwzględnione",
      combined: "Połączone",
    },
    fileActions: {
      selectEntireFileForCommit: 'Wybierz cały plik do commita',
      selectLines: 'Wybierz wiersze',
      selectForCommit: "Wybierz do commitu",
      selectFilesToCommit: "Wybierz pliki do commitu",
      stageFile: "Dodaj do stage",
      removeFromSelection: "Usuń z zaznaczenia",
      removeFromCommitSelection: "Usuń z wyboru do commitu",
      unstageFile: "Usuń ze stage",
      selectionHint:
        "Wybierz Uwzględnione lub Oczekujące, aby włączyć wybór linii.",
      selectedLines: {
        selectLinesForCommit: "Wybierz linie do commitu",
        stageSelectedLines: "Dodaj zaznaczone linie do stage",
        unstageSelectedLines: "Usuń zaznaczone linie ze stage",
      },
      clearSelection: "Wyczyść zaznaczenie",
    },
	    toolbar: {
	      changedFiles: "Zmienione pliki",
	      projectFiles: "Projekt",
	      allFiles: "Wszystkie pliki",
	      projectFilesUnavailable: "Filtrowanie projektu jest tutaj niedostępne. Wyświetlane są wszystkie pliki.",
	      hiddenFiles: "Pokaż ukryte pliki",
	      details: "Szczegóły",
	      upload: "Prześlij",
	      uploadFiles: "Prześlij pliki",
	      uploadFolder: "Prześlij folder",
      allRepositoryFiles: "Wszystkie pliki repozytorium",
      repositoryView: "Widok repozytorium",
      selectedForCommitView: "Wybrane do commita",
      turnView: "Widok tury",
      sessionView: "Widok sesji",
      view: "Widok",
      review: "Przegląd",
      list: "Lista",
      scm: "Git",
    },
    transfers: {
      preparingUpload: ({ count }: { count: number }) =>
        `Przygotowywanie wysyłania (${count} plików)…`,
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
      }) => `Wysyłanie ${completed}/${total} · ${uploaded} / ${totalBytes}`,
      downloading: ({
        name,
        downloaded,
        totalBytes,
      }: {
        name: string;
        downloaded: string;
        totalBytes: string;
      }) => `Pobieranie ${name} · ${downloaded} / ${totalBytes}`,
    },
    upload: {
      conflicts: {
        title: "Konflikty przesyłania",
        body: ({
          conflictCount,
          totalCount,
        }: {
          conflictCount: number;
          totalCount: number;
        }) =>
          `${conflictCount} z ${totalCount} plików już istnieje. Co chcesz zrobić?`,
        keepBoth: {
          title: "Zachowaj oba",
          subtitle: "Dodaj „ (1)”, „ (2)”, … do nazw w konflikcie.",
        },
        replace: {
          title: "Zastąp",
          subtitle: "Nadpisz istniejące pliki.",
        },
        skip: {
          title: "Pomiń",
          subtitle: "Prześlij tylko pliki, które jeszcze nie istnieją.",
        },
      },
    },
    fileEmpty: "Plik jest pusty",
    noChanges: "Brak zmian do wyświetlenia",
    sourceControlOperations: {
      title: "Kontrola wersji",
      actorThisSession: "ta sesja",
      actorSession: ({ sessionIdPrefix }: { sessionIdPrefix: string }) =>
        `sesja ${sessionIdPrefix}`,
      running: ({ operation, actor }: { operation: string; actor: string }) =>
        `W trakcie: ${operation} · ${actor}`,
      lockedBy: ({ actor }: { actor: string }) =>
        `Operacje kontroli wersji są zablokowane przez ${actor}.`,
      globalLock:
        "Operacje są tymczasowo zablokowane, ponieważ inna sesja uruchamia polecenie kontroli wersji.",
      selection: ({ count }: { count: number }) =>
        count === 1
          ? "Wybrano 1 plik do następnego commita."
          : `Wybrano ${count} plików do następnego commita.`,
      clear: "Wyczyść",
      conflictsDetected:
        "Wykryto konflikty. Commit, pull i push są zablokowane do czasu rozwiązania konfliktów.",
      actions: {
        fetch: "Pobierz",
        pull: "Pobierz i scal",
        push: "Wyślij",
      },
      blockedHints: {
        lock: "Blokada",
        commitBlocked: "Commit zablokowany",
        pullBlocked: "Pull zablokowany",
        pushBlocked: "Push zablokowany",
      },
      update: {
        remotes: {
          title: "Zdalne",
          empty: "Dla tego repozytorium nie skonfigurowano zdalnych.",
          addTitle: "Dodaj zdalne",
          editTitle: ({ name }: { name: string }) => `Edytuj ${name}`,
          add: "Dodaj zdalne",
          remove: "Usuń",
          nameLabel: "Nazwa zdalnego",
          fetchUrlLabel: "URL fetch",
          pushUrlLabel: "URL push",
          namePlaceholder: "origin",
          fetchUrlPlaceholder: "URL fetch",
          pushUrlPlaceholder: "URL push (opcjonalnie)",
          noFetchUrl: "Brak URL fetch",
          removeConfirmTitle: "Usunąć zdalne?",
          removeConfirmBody: ({ name }: { name: string }) =>
            `Usunąć ${name} z tego repozytorium?`,
          errors: {
            nameRequired: "Wpisz nazwę zdalnego.",
            fetchUrlRequired: "Wpisz URL fetch.",
            addFailed: "Nie udało się dodać zdalnego.",
            saveFailed: "Nie udało się zaktualizować zdalnego.",
            removeFailed: "Nie udało się usunąć zdalnego.",
          },
        },
        publishRepository: {
          title: "Opublikuj w GitHub",
          body: "Utwórz repozytorium GitHub i dodaj je jako origin.",
          ownerLabel: "Właściciel",
          repositoryNameLabel: "Nazwa repozytorium",
          repositoryNamePlaceholder: "nazwa-repozytorium",
          visibilityLabel: "Widoczność",
          private: "Prywatne",
          public: "Publiczne",
          internal: "Wewnętrzne",
          remoteKindLabel: "URL zdalny",
          httpsRemote: "Zdalne HTTPS",
          sshRemote: "Zdalne SSH",
          originConflictLabel: "Istniejący origin",
          keepOrigin: "Nie zastępuj",
          setOriginUrl: "Ustaw URL origin",
          pushCurrentBranch: "Wypchnij bieżącą gałąź",
          publish: "Opublikuj repozytorium",
          publishing: "Publikowanie…",
          noTargets: "Połącz GitHub albo zaloguj się przez gh CLI, aby opublikować to repozytorium.",
          errors: {
            targetRequired: "Wybierz konto lub organizację GitHub.",
            nameRequired: "Wpisz nazwę repozytorium.",
            loadTargetsFailed: "Nie udało się wczytać celów publikacji GitHub.",
            publishFailed: "Nie udało się opublikować repozytorium.",
          },
        },
        branchIntegration: {
          title: "Merge i rebase",
          sourceLabel: "Gałąź źródłowa",
          sourcePlaceholder: "Gałąź lub zdalna referencja",
          merge: "Scal",
          rebase: "Przebazuj",
          continue: "Kontynuuj",
          abort: "Przerwij",
          operationInProgress: ({ operation, source }: { operation: string; source: string }) =>
            `${operation} w toku z ${source}`,
          errors: {
            sourceRequired: "Wpisz gałąź lub referencję źródłową.",
            mergeFailed: "Nie udało się scalić gałęzi.",
            rebaseFailed: "Nie udało się wykonać rebase gałęzi.",
            continueFailed: "Nie udało się kontynuować operacji.",
            abortFailed: "Nie udało się przerwać operacji.",
          },
        },
        pullRequests: {
          title: "Żądanie pull",
          readyTitle: "Gotowe do otwarcia pull requesta",
          view: "Pokaż PR",
          openOrReuse: "Otwórz lub użyj PR",
          pushAndOpen: "Wypchnij i otwórz PR",
          createFeatureBranch: "Utwórz gałąź funkcji",
          createFeatureBranchAndOpen: "Utwórz gałąź i otwórz PR",
          featureBranchPromptTitle: "Nazwa gałęzi funkcji",
          featureBranchPromptBody: "Happier przełączy się na tę gałąź przed kontynuacją.",
          defaultBranchRequiresFeature: "Utwórz gałąź funkcji przed otwarciem pull requesta z gałęzi domyślnej.",
          defaultBranchDenied: "Nie można otwierać pull requestów bezpośrednio z gałęzi domyślnej.",
          states: {
            ready: "Gotowe",
            open: "Otwarty",
            closed: "Zamknięty",
            merged: "Scalony",
          },
          status: {
            creating: "Otwieranie pull requesta…",
            creatingFeatureBranch: "Tworzenie gałęzi funkcji…",
            creatingFeatureBranchPullRequest: "Tworzenie gałęzi funkcji i otwieranie pull requesta…",
            pushingAndCreating: "Wypychanie gałęzi i otwieranie pull requesta…",
          },
          unavailable: {
            notRepositoryTitle: "Nie wykryto repozytorium",
            notRepositoryBody: "Akcje pull requesta pojawią się, gdy ta sesja będzie połączona z repozytorium kontroli wersji.",
            unknownProviderTitle: "Nie wykryto dostawcy hostingu",
            unknownProviderBody: "Dodaj zdalny GitHub, GitLab lub Bitbucket, aby włączyć akcje pull requesta.",
            noBranchTitle: "Nie wybrano gałęzi",
            noBranchBody: "Przełącz się na gałąź przed otwarciem pull requesta.",
            detachedHeadTitle: "Odłączony HEAD",
            detachedHeadBody: "Przełącz się na gałąź przed otwarciem pull requesta.",
          },
          errors: {
            featureBranchRequired: "Utwórz gałąź funkcji przed otwarciem pull requesta.",
            openFailed: "Nie udało się otworzyć pull requesta.",
            branchNameRequired: "Wpisz nazwę gałęzi funkcji.",
            createBranchFailed: "Nie udało się utworzyć gałęzi funkcji.",
            stackedFailed: "Nie udało się ukończyć przepływu pull requesta.",
          },
        },
      },
    },
  },

  executionRuns: {
    newRun: {
      headerTitle: "Uruchom wykonanie",
      sections: {
        intent: "Cel",
        permissions: "Uprawnienia",
        backends: "Backendy",
        instructions: "Instrukcje",
      },
      intents: {
        review: "Przegląd",
        plan: "Planowanie",
        delegate: "Deleguj",
      },
      permissionModes: {
        readOnly: "Tylko do odczytu",
        default: "Domyślne",
      },
      instructionsPlaceholder: "Co ma zrobić subagent?",
      actions: {
        start: "Uruchom",
      },
      guidancePreview: "Podgląd wskazówek",
      a11y: {
        startRun: "Uruchom wykonanie",
        cancel: "Anuluj",
        selectIntent: ({ intent }: { intent: string }) =>
          `Wybierz cel ${intent}`,
        selectPermissionMode: ({ mode }: { mode: string }) =>
          `Wybierz uprawnienia ${mode}`,
        toggleBackend: ({ backendId }: { backendId: string }) =>
          `Przełącz backend ${backendId}`,
      },
    },
    details: {
      titles: {
        executionRun: "Uruchomienie",
        executionRunWithIntent: ({ intent }: { intent: string }) => `${intent} · uruchomienie`,
      },
      labels: {
        status: "Stan",
        statusValue: ({ value }: { value: string }) => `Status: ${value}`,
        runId: ({ value }: { value: string }) => `Run ID: ${value}`,
        backend: ({ value }: { value: string }) => `Backend: ${value}`,
        permissions: ({ value }: { value: string }) => `Permissions: ${value}`,
        mode: ({ value }: { value: string }) => `Mode: ${value}`,
        intent: "Intencja",
        backendId: "Identyfikator backendu",
        permissionMode: "Tryb uprawnień",
        retentionPolicy: "Polityka retencji",
        runClass: "Klasa uruchomienia",
        ioMode: "Tryb I/O",
      },
      launchOrigin: {
        crossSession: ({ sessionId }: { sessionId: string }) => `Uruchomiono z sesji ${sessionId}`,
        externalCli: "Uruchomiono zewnętrznie z CLI",
        externalMcp: "Uruchomiono zewnętrznie przez MCP",
        externalAction: "Uruchomiono zewnętrznie przez akcję Happier",
        externalUnknown: "Uruchomiono zewnętrznie (nieznane źródło)",
        legacyUnknown: "Nieznane źródło uruchomienia",
      },
      timestamps: {
        started: "Rozpoczęto",
        finished: "Zakończono",
      },
    },
  },

        settingsActions: {
        aboutSubtitle: 'Wybierz, gdzie każda akcja ma być widoczna w aplikacji, w głosie i w integracjach. Niedostępne kafelki pozostają widoczne, aby było jasne, co blokują funkcje, prywatność lub obsługa środowiska uruchomieniowego.',
        aboutFooter: 'Te ustawienia obowiązują globalnie jako domyślne dla konta. Niedostępne kafelki wyjaśniają, dlaczego dany cel jest obecnie zablokowany.',
        searchPlaceholder: 'Wyszukaj akcje',
        detailSearchPlaceholder: 'Szukaj powierzchni',
        noResults: 'Żadne akcje nie pasują do bieżącego wyszukiwania.',
        noTargetsMatch: 'Żadne powierzchnie nie pasują do bieżącego wyszukiwania.',
        noDescription: 'Opis nie jest jeszcze dostępny.',
        requireApproval: 'Wymagaj zatwierdzenia',
        invalidActionTitle: 'Nie znaleziono akcji',
        invalidActionSubtitle: 'Ta akcja nie jest już dostępna w tej wersji.',
        configureActionAccessibilityLabel: 'Skonfiguruj akcję',
        approvalHelpTitle: 'Tryby zatwierdzania',
        approvalHelpBody: "„Najpierw zapytaj” wymaga zatwierdzenia przed uruchomieniem tej akcji z tej powierzchni. Elementy aplikacji mogą wyświetlić okno potwierdzenia. Dla sesji AI prośba trafia do istniejącej powierzchni zatwierdzeń i nie czeka w modalu. „Dozwolone” pozwala uruchamiać akcję bez prośby o zatwierdzenie.",
        toolExposure: {
            title: 'Ekspozycja narzędzia',
            footer: 'Określa, czy obsługiwane akcje pojawiają się jako narzędzia bezpośrednie, czy są dostępne tylko przez odkrywanie akcji.',
            subtitle: 'Steruje rejestracją narzędzia bezpośredniego dla tej powierzchni.',
            disabledSubtitle: 'Włącz tę powierzchnię przed zmianą ekspozycji narzędzia.',
            options: {
                default: {
                    subtitle: 'Użyj domyślnego ustawienia produktu dla tej powierzchni.',
                },
                defaultDiscoverableOnly: {
                    title: 'Użyj domyślnego (tylko odkrywalne)',
                },
                defaultDirect: {
                    title: 'Użyj domyślnego (narzędzie bezpośrednie)',
                },
                discoverableOnly: {
                    title: 'Tylko odkrywalne',
                    subtitle: 'Dostępne przez odkrywanie akcji bez dodawania narzędzia bezpośredniego.',
                },
                direct: {
                    title: 'Narzędzie bezpośrednie',
                    subtitle: 'Zarejestruj tę akcję jako narzędzie wywoływane bezpośrednio.',
                },
            },
        },
        spawnPolicy: {
            title: 'Zasady tworzenia sesji AI',
            footer: 'Te kontrolki dotyczą tylko sytuacji, gdy asystent w sesji Happier tworzy inną sesję. Odziedziczone ustawienia sesji nadrzędnej pozostają dozwolone; zablokowane elementy odrzucają jawne nadpisania czytelnym błędem.',
            toggles: {
                allowCustomDirectory: { title: 'Niestandardowy katalog', subtitle: 'Pozwala asystentowi wybrać inny katalog roboczy.' },
                allowCrossMachine: { title: 'Cele na innych maszynach', subtitle: 'Pozwala utworzyć sesję na innej dostępnej maszynie.' },
                allowBackendTargetOverride: { title: 'Cel backendu', subtitle: 'Pozwala wybrać innego agenta lub cel backendu.' },
                allowModelOverride: { title: 'Model AI', subtitle: 'Pozwala wybrać model zamiast dziedziczyć model nadrzędny.' },
                allowPermissionModeOverride: { title: 'Tryb uprawnień', subtitle: 'Pozwala na nadpisania równe lub niższe. Eskalacje nadal są odrzucane.' },
                allowAgentModeOverride: { title: 'Tryb agenta', subtitle: 'Pozwala wybrać tryb agenta lub sesji.' },
                allowConfigOptionOverrides: { title: 'Opcje konfiguracji', subtitle: 'Pozwala na opcje dostawcy, takie jak wysiłek rozumowania i workflow.' },
                allowProfileOverride: { title: 'Profil', subtitle: 'Pozwala wybrać profil po identyfikatorze bez ujawniania sekretów.' },
                allowEnvironmentVariables: { title: 'Zmienne środowiskowe', subtitle: 'Pozwala na jawne zmienne środowiskowe w nowych sesjach.' },
                allowConnectedServicesOverride: { title: 'Połączone usługi', subtitle: 'Pozwala wybrać powiązania połączonych usług przez referencję.' },
                allowMcpSelectionOverride: { title: 'Wybór MCP', subtitle: 'Pozwala nadpisać odziedziczony wybór serwerów MCP.' },
                allowTranscriptStorageOverride: { title: 'Przechowywanie transkrypcji', subtitle: 'Pozwala wybrać zgodny tryb przechowywania.' },
            },
            permissionCeiling: {
                title: 'Limit uprawnień',
                subtitle: 'Opcjonalny dodatkowy limit poniżej uprawnień wywołującego.',
                options: {
                    inherit: { title: 'Bez dodatkowego limitu', subtitle: 'Użyj uprawnień wywołującego jako jedynego limitu.' },
                    default: { title: 'Domyślny', subtitle: 'Wymaga normalnego zachowania zatwierdzania lub niższego.' },
                    acceptEdits: { title: 'Akceptuj edycje', subtitle: 'Pozwala na automatyczne edycje, ale nie pełne obejście.' },
                    bypassPermissions: { title: 'Omiń uprawnienia', subtitle: 'Pozwala na pełne obejście tylko wtedy, gdy wywołujący też je ma.' },
                    plan: { title: 'Planowanie', subtitle: 'Ogranicza tworzone sesje do planowania lub tylko odczytu.' },
                    'read-only': { title: 'Tylko odczyt', subtitle: 'Ogranicza tworzone sesje do zachowania tylko do odczytu.' },
                    'safe-yolo': { title: 'Bezpieczne yolo', subtitle: 'Pozwala na bezpieczne automatyczne zapisy w obszarze roboczym.' },
                    yolo: { title: 'Tryb yolo', subtitle: 'Pozwala do yolo tylko wtedy, gdy wywołujący też je ma.' },
                },
            },
        },
        status: {
            allowed: ({ count }: { count: number }) => `${count} dozwolone`,
            askFirst: ({ count }: { count: number }) => `${count} najpierw zapytaj`,
            off: ({ count }: { count: number }) => `${count} wyłączone`,
            unavailable: ({ count }: { count: number }) => `${count} niedostępne`,
        },
        modes: {
            off: 'Wyłączone',
            askFirst: 'Najpierw zapytaj',
            allowed: 'Dozwolone',
        },
        sections: {
            app: 'W aplikacji',
            voice: 'Głos',
            integrations: 'Integracje',
        },
        badges: {
            unavailable: 'Niedostępne',
        },
        reasons: {
            voiceFeature: 'Włącz ustawienia Asystenta głosowego, aby użyć tego celu.',
            voiceInventoryPrivacy: 'Włącz opcję Udostępnij inwentarz urządzenia w ustawieniach prywatności Asystenta głosowego, aby użyć tego celu.',
            mcpFeature: 'Włącz serwery MCP, aby wystawiać tę akcję przez MCP.',
            executionRunsFeature: 'Włącz execution runs, aby użyć tej akcji lub celu.',
            memorySearchFeature: 'Włącz lokalne wyszukiwanie pamięci, aby użyć tej akcji.',
            sessionHandoffFeature: 'Włącz obsługę handoff sesji, aby użyć tej akcji.',
            notAvailableInThisApp: 'To miejsce wyświetlania nie jest jeszcze dostępne w tym kliencie.',
        },
        targets: {
            session_header: {
                title: 'Nagłówek sesji',
                subtitle: 'Widoczne na pasku narzędzi nagłówka sesji.',
            },
            session_action_menu: {
                title: 'Menu sesji',
                subtitle: 'Widoczne w menu akcji sesji.',
            },
            session_info: {
                title: 'Szczegóły sesji',
                subtitle: 'Widoczne na ekranie informacji o sesji.',
            },
            command_palette: {
                title: 'Paleta poleceń',
                subtitle: 'Widoczne w globalnej palecie poleceń.',
            },
            slash_command: {
                title: 'Polecenie slash',
                subtitle: 'Dostępne z selektorów akcji w stylu slash-command.',
            },
            agent_input_chips: {
                title: 'Kafelki kompozytora',
                subtitle: 'Wyświetlane jako szybkie kafelki obok pola wprowadzania agenta.',
            },
            voice_panel: {
                title: 'Panel głosowy',
                subtitle: 'Wyświetlane w panelu asystenta głosowego.',
            },
            run_list: {
                title: 'Lista uruchomień',
                subtitle: 'Widoczne na listach execution run.',
            },
            run_card: {
                title: 'Karty uruchomień',
                subtitle: 'Widoczne na kartach execution run.',
            },
            voice_tool: {
                title: 'Narzędzie głosowe',
                subtitle: 'Dostępne dla agenta głosowego jako wywoływalne narzędzie.',
            },
            voice_action_block: {
                title: 'Blok akcji głosowej',
                subtitle: 'Wyświetlane wewnątrz bloków akcji głosowej i ich elementów.',
            },
            session_agent: {
                title: 'Sesja AI',
                subtitle: 'Kontroluje narzędzia dostępne dla asystenta działającego w sesji Happier.',
            },
            mcp: {
                title: 'MCP',
                subtitle: 'Kontroluje zewnętrznych klientów MCP używających katalogu akcji MCP Happier.',
            },
            cli: {
                title: 'CLI sterowania sesją',
                subtitle: 'Dostępne przez interfejs CLI sterowania sesją.',
            },
            contextual_ui: {
                title: 'Interfejs kontekstowy',
                subtitle: 'Wyświetlane w kontekstowych powierzchniach UI bez dedykowanego miejsca.',
            },
        },
    },

settingsSession: {
    localHistory: {
        title: "Historia lokalna",
        openHint: "Zarządzaj czasem przechowywania transkrypcji przez agentów na maszynie.",
        never: "Nigdy",
        neverHint: "Claude Code nie pozwala wyłączyć czyszczenia. Ta opcja ustawia okres 100 lat i może zwiększyć użycie dysku.",
        period: ({ days }: { days: number }) => `${days.toLocaleString()} dni`,
        accountPolicy: "Obowiązuje reguła dla całego konta. Otwórz ustawienia Claude i wybierz Zachowaj istniejące ustawienia.",
        unavailable: "Zaktualizuj demona, aby zarządzać historią lokalną.",
    },
    terminalHostTitle: 'Host terminala dla nowych sesji',
    terminalHostNone: 'Bez hosta terminala',
    newSessionAfterSend: { title: "Po wysłaniu", footer: "Wybierz, co ma się dziać po wysłaniu z edytora nowej sesji. Przytrzymaj Wyślij, aby dla jednej wiadomości wybrać drugą opcję.", openTitle: "Otwórz sesję", openSubtitle: "Przejdź do sesji, gdy tylko się rozpocznie.", startAnotherTitle: "Zostań i rozpocznij kolejną", startAnotherSubtitle: "Kontynuuj uruchamianie w tle i otwórz nowy szkic." },
    newSessionDraftEntry: {
        title: 'Wersje robocze nowej sesji',
        footer: 'Wybierz, czy Nowa sesja ma kontynuować wersję roboczą z tego urządzenia, czy otworzyć nową.',
        resumeTitle: 'Wznów poprzednią wersję roboczą',
        resumeSubtitle: 'Kontynuuj wersję roboczą rozpoczętą przez Nową sesję na tym urządzeniu.',
        freshTitle: 'Zawsze zaczynaj od nowa',
        freshSubtitle: 'Otwieraj nową wersję roboczą za każdym wybraniem Nowej sesji.',
    },
	      sessionList: {
	          title: 'Lista sesji',
	          footer: 'Dostosuj, co jest widoczne w wierszu sesji.',
	          tagsTitle: 'Tagi sesji',
	          tagsEnabledSubtitle: 'Kontrolki tagów widoczne na liście sesji',
	          tagsDisabledSubtitle: 'Kontrolki tagów ukryte',
           agentActivityCountTitle: 'Liczba agentów w wierszach',
           agentActivityCountEnabledSubtitle: 'Pokazuj, ilu agentów pracuje nad każdą sesją',
           agentActivityCountDisabledSubtitle: 'Nie pokazuj liczby agentów w wierszach',
	          workingStatusAnimatedTextTitle: 'Animowany tekst pracy',
	          workingStatusAnimatedTextEnabledSubtitle: 'Zmieniaj czasowniki pracy podczas działania sesji',
	          workingStatusAnimatedTextDisabledSubtitle: 'Pokazuj stałą etykietę pracuje... podczas działania sesji',
	          backgroundWorkAttentionModeTitle: "Nieprzeczytane odpowiedzi podczas pracy w tle",
	          backgroundWorkAttentionModeSubtitle: "Wybierz, gdzie pojawiają się nieprzeczytane odpowiedzi, gdy praca w tle trwa nadal. Prośby skierowane do ciebie nadal wymagają uwagi.",
	          backgroundWorkAttentionKeepWorkingTitle: "Zachowaj status pracy",
	          backgroundWorkAttentionKeepWorkingSubtitle: "Zachowaj status pracy i pokaż niebieską kropkę na środku dla nieprzeczytanych odpowiedzi",
	          backgroundWorkAttentionKeepWorkingUnreadTitle: "Pokaż status nieprzeczytanej odpowiedzi w sekcji Pracuje",
	          backgroundWorkAttentionKeepWorkingUnreadSubtitle: "Pozostaw sesje w sekcji „Pracuje” i pokazuj status nieprzeczytanej odpowiedzi, dopóki jej nie przeczytasz",
	          backgroundWorkAttentionShowUnreadTitle: "Przenieś sesje z nieprzeczytanymi odpowiedziami do sekcji Wymaga uwagi",
	          backgroundWorkAttentionShowUnreadSubtitle: "Przenieś sesje z nieprzeczytanymi odpowiedziami do sekcji Wymaga uwagi, gdy praca w tle trwa nadal",
	          attentionPromotionModeTitle: 'Sesje wymagające uwagi',
	          attentionPromotionModeSubtitle: 'Wybierz, gdzie pojawiają się sesje czekające na Ciebie lub gotowe do przeglądu',
	          attentionPromotionModeOffTitle: 'Zostaw w zwykłym miejscu',
	          attentionPromotionModeOffSubtitle: 'Zachowaj listę dokładnie według grup i sortowania',
	          attentionPromotionModeGlobalTitle: 'Grupuj u góry',
	          attentionPromotionModeGlobalSubtitle: 'Pokaż jedną sekcję uwagi nad resztą',
	          attentionPromotionModeWithinGroupsTitle: 'Przenieś na górę bieżącej grupy',
	          attentionPromotionModeWithinGroupsSubtitle: 'Zachowaj sesje w ich folderze lub obszarze roboczym',
	          reminderAutoClearOnOpenTitle: "Usuwaj przypomnienia po otwarciu",
	          reminderAutoClearOnOpenSubtitle: "Wyłącz, aby ręcznie usuwać przypomnienia, których termin minął. Przyszłe pozostają zaplanowane.",
	          attentionStandingDefaultTitle: 'Zatrzymuj sesje w sekcji Wymaga uwagi',
	          attentionStandingDefaultEnabledSubtitle: 'Każda sesja zostaje, dopóki jej nie usuniesz',
	          attentionStandingDefaultDisabledSubtitle: 'Zatrzymuj sesje pojedynczo',
	          attentionStandingDefaultUnavailableSubtitle: 'Najpierw wybierz umiejscowienie w Sesje wymagające uwagi',
	          workingPlacementModeTitle: 'Pracujące sesje',
	          workingPlacementModeSubtitle: 'Wybierz, gdzie pojawiają się sesje, które właśnie pracują',
	          workingPlacementModeOffTitle: 'Zostaw w zwykłym miejscu',
	          workingPlacementModeOffSubtitle: 'Zachowaj pracujące sesje dokładnie według grup i sortowania',
	          workingPlacementModeGlobalTitle: 'Grupuj u góry',
	          workingPlacementModeGlobalSubtitle: 'Pokaż sekcję pracy pod sesjami wymagającymi uwagi',
	          workingPlacementModeWithinGroupsTitle: 'Przenieś na górę bieżącej grupy',
	          workingPlacementModeWithinGroupsSubtitle: 'Zachowaj pracujące sesje w ich folderze lub obszarze roboczym',
	          narrowWorkingIndicatorTitle: 'Wąski wskaźnik pracy',
	          narrowWorkingIndicatorSpinnerSelectedSubtitle: 'Pokaż mały neutralny spinner w wąskich wierszach',
	          narrowWorkingIndicatorPulseSelectedSubtitle: 'Pokaż pulsującą kropkę w wąskich wierszach',
	          narrowWorkingIndicatorSpinnerTitle: 'Spinner',
	          narrowWorkingIndicatorSpinnerSubtitle: 'Kompaktowy neutralny spinner, gdy sesja pracuje.',
	          narrowWorkingIndicatorPulseTitle: 'Pulsująca kropka',
	          narrowWorkingIndicatorPulseSubtitle: 'Kompaktowa animowana kropka, gdy sesja pracuje.',
	          workingIndicatorTitle: 'Wskaźnik pracy',
	          workingIndicatorSpinnerSelectedSubtitle: 'Pokazuj mały neutralny spinner, gdy sesje pracują',
	          workingIndicatorPulseSelectedSubtitle: 'Pokazuj pulsującą kropkę, gdy sesje pracują',
	          workingIndicatorSpinnerTitle: 'Spinner',
	          workingIndicatorSpinnerSubtitle: 'Kompaktowy neutralny spinner, gdy sesja pracuje.',
	          workingIndicatorPulseTitle: 'Pulsująca kropka',
	          workingIndicatorPulseSubtitle: 'Kompaktowa animowana kropka, gdy sesja pracuje.',
	          identityDisplayTitle: 'Tożsamość sesji',
	          identityDisplaySubtitle: 'Wybierz, co pojawia się przed nazwami sesji na liście.',
	          identityDisplayAvatarTitle: 'Awatar',
	          identityDisplayAvatarSubtitle: 'Pokaż wygenerowany awatar każdej sesji.',
	          identityDisplayAgentLogoTitle: 'Logo agenta',
	          identityDisplayAgentLogoSubtitle: 'Pokaż logo agenta dla każdej sesji.',
	          identityDisplayNoneTitle: 'Brak',
	          identityDisplayNoneSubtitle: 'Ukryj znacznik tożsamości w wierszach sesji.',
	          headerIdentityDisplayTitle: 'Tożsamość nagłówka sesji',
	          headerIdentityDisplaySubtitle: 'Wybierz, co pojawia się przed tytułem wewnątrz sesji.',
	          headerIdentityDisplayAvatarTitle: 'Awatar',
	          headerIdentityDisplayAvatarSubtitle: 'Pokaż wygenerowany awatar sesji.',
	          headerIdentityDisplayAgentLogoTitle: 'Logo agenta',
	          headerIdentityDisplayAgentLogoSubtitle: 'Pokaż logo agenta obsługującego sesję.',
	          headerIdentityDisplayNoneTitle: 'Brak',
	          headerIdentityDisplayNoneSubtitle: 'Zacznij nagłówek od tytułu sesji.',
	          activeColorTitle: 'Aktywny kolor tytułu',
	          activeColorSubtitle: 'Wybierz, które sesje używają aktywnego koloru tytułu.',
	          activeColorActivityAndAttentionTitle: 'Aktywność i uwaga',
	          activeColorActivityAndAttentionSubtitle: 'Używaj aktywnego koloru dla sesji pracujących i wymagających uwagi.',
	          activeColorAttentionOnlyTitle: 'Tylko uwaga',
	          activeColorAttentionOnlySubtitle: 'Używaj aktywnego koloru tylko dla sesji wymagających Twojej uwagi.',
	          activeColorAllActiveTitle: 'Wszystkie aktywne sesje',
	          activeColorAllActiveSubtitle: 'Używaj aktywnego koloru dla każdej aktywnej i połączonej sesji.',
	          folderSortModeTitle: 'Kolejność folderów',
	          folderSortModeSubtitle: 'Wybierz, jak foldery i sesje współdzielą listę.',
	          folderSortModeFoldersFirstTitle: 'Najpierw foldery',
	          folderSortModeFoldersFirstSubtitle: 'Grupuj foldery nad sesjami w każdym obszarze roboczym lub folderze.',
	          folderSortModeMixedTitle: 'Wymieszane z sesjami',
	          folderSortModeMixedSubtitle: 'Pozwól folderom i sesjom zachować dokładną wspólną kolejność.',
	          sectionModeTitle: 'Sekcje sesji',
	          sectionModeActivitySelectedSubtitle: 'Oddziel sesje aktywne i nieaktywne',
	          sectionModeSingleSelectedSubtitle: 'Pokaż jedną sekcję sesji pogrupowaną według workspace',
	          sectionModeActivityTitle: 'Aktywne i nieaktywne',
	          sectionModeActivitySubtitle: 'Oddziel sesje według aktywności przed grupowaniem według workspace.',
	          sectionModeSingleTitle: 'Wszystkie sesje razem',
	          sectionModeSingleSubtitle: 'Użyj jednej sekcji sesji i zachowaj grupowanie według workspace dla każdej sesji.',
	          workspacePathDisplayTitle: 'Nazwy obszarów roboczych',
	          workspacePathDisplayNameSelectedSubtitle: 'Domyślnie pokazuj nazwę ostatniego folderu',
	          workspacePathDisplayPathSelectedSubtitle: 'Pokazuj pełną ścieżkę obszaru roboczego',
	          workspacePathDisplayName: 'Nazwa folderu',
	          workspacePathDisplayNameDescription: 'Użyj ostatniego segmentu ścieżki, chyba że zmieniono nazwę obszaru roboczego.',
	          workspacePathDisplayPath: 'Pełna ścieżka',
	          workspacePathDisplayPathDescription: 'Użyj sformatowanej ścieżki obszaru roboczego, chyba że zmieniono jego nazwę.',
	          workspaceFaviconsTitle: 'Favikony obszarów roboczych',
	          workspaceFaviconsEnabledSubtitle: 'Pokazuj wykryte favikony projektu obok nazw obszarów roboczych',
	          workspaceFaviconsDisabledSubtitle: 'Ukryj favikony projektu w nagłówkach obszarów roboczych',
	          workspaceMachineSubtitlesTitle: 'Nazwy maszyn',
	          workspaceMachineSubtitlesEnabledSubtitle: 'Pokazuj nazwę maszyny pod nazwami obszarów roboczych, gdy jest potrzebna',
	          workspaceMachineSubtitlesDisabledSubtitle: 'Ukryj nazwy maszyn w nagłówkach obszarów roboczych',
	      },
	      mobileWorkspaceExperience: {
	          groupTitle: 'Mobilny obszar roboczy',
	          groupFooter: 'Określa sposób organizacji ekranów sesji na telefonach.',
	          title: 'Tryb kokpitu',
	          subtitle: 'Wybierz układ telefonu używany w sesjach.',
	          options: {
	              cockpitTitle: 'Kokpit',
	              cockpitSubtitle: 'Użyj dolnych kart dla czatu, plików, Git, kart i terminala.',
	              classicTitle: 'Klasyczny',
	              classicSubtitle: 'Użyj poprzedniego układu ekranu sesji.',
	          },
	      },
	      cockpitSwipeNavigation: {
	          title: 'Przesuwanie między sesjami',
	          enabledSubtitle: 'Przesuń po dolnym pasku, aby zmienić sesję',
	          disabledSubtitle: 'Przesunięcia po dolnym pasku nie zmieniają sesji',
	      },
	      input: {
	          title: 'Wygląd wprowadzania',
	          footer: 'Skonfiguruj wygląd paska wprowadzania agenta.',
	      },
          detailedBehavior: {
              title: 'Szczegółowe zachowanie sesji',
              footer: 'Otwórz osobne strony dla kompozytora, limitów dostawcy, wznawiania i terminala.',
          },
          rootGroups: {
              launchDefaults: { title: 'Domyślne ustawienia nowej sesji', footer: 'Wybierz, jak rozpoczynają się nowe sesje i które wybory są zapamiętywane.' },
              listOrganization: { title: 'Organizacja listy sesji', footer: 'Kontroluj kolejność, grupowanie, sekcje, nieaktywne sesje i domyślny panel na komputerze.' },
              rowDetails: { title: 'Szczegóły wierszy sesji', footer: 'Wybierz, które etykiety i szczegóły wizualne pojawiają się w każdym wierszu sesji.' },
              activitySignals: { title: 'Sygnały aktywności i stanu', footer: 'Kontroluj, jak wyróżniane są sesje aktywne, pracujące i wymagające uwagi.' },
              mobileLayout: { title: 'Układ sesji na telefonie', footer: 'Wybierz układ telefonu używany wewnątrz sesji. W trybie kokpitu przesunięcie w lewo lub w prawo po dolnym pasku przechodzi do następnej lub poprzedniej sesji w ostatnio widzianej kolejności listy.' },
              agentPersonalization: { title: 'Instrukcje promptu dla agenta', footer: 'Kontroluj instrukcje, które proszą agentów o nazywanie sesji i sugerowanie odpowiedzi.' },
          },
          composer: {
              title: 'Kompozytor i wysyłanie',
              entrySubtitle: 'Enter do wysyłania, historia, wygląd kompozytora i wysyłanie, gdy agent pracuje.',
          },
          providerLimits: {
              title: 'Limity i użycie dostawcy',
              entrySubtitle: 'Odzyskiwanie po limitach użycia i wskaźnik użycia obok kompozytora.',
          },
          resume: {
              title: 'Wznawianie i przekazanie',
              entrySubtitle: 'Wznawianie przez odtworzenie transkryptu i domyślne przenoszenie sesji między maszynami.',
          },
          runtime: {
              title: 'Środowisko i terminal',
              entrySubtitle: 'Tmux, okna Windows Terminal i zgodność Terminal Connect.',
          },
      banners: {
          title: 'Banery',
          footer: 'Banery nad polem wiadomości można zwinąć do plakietki stanu. Wybierz, czy ma to być zapamiętywane.',
          rememberVisibilityTitle: 'Zapamiętuj widoczność banerów',
          rememberVisibilitySubtitle: 'Zamknięte banery pozostają ukryte we wszystkich sesjach na tym urządzeniu.',
          resetHiddenTitle: 'Pokaż wszystkie ukryte banery',
          resetHiddenSubtitle: 'Wyczyść banery ukryte na tym urządzeniu.',
      },
      inputBehavior: {
          keepFocusTitle: "Zachowaj fokus w edytorze po wysłaniu",
          keepFocusSubtitle: "Pozostań w polu wiadomości, aby od razu pisać następną.",
          typeToFocusTitle: "Pisz z dowolnego miejsca",
          typeToFocusSubtitle: "Zacznij pisać poza polem tekstowym, aby przejść do pola wiadomości.",
          title: 'Zachowanie wprowadzania',
          footer: 'Skonfiguruj wysyłanie klawiszem Enter i zachowanie historii wiadomości.',
          enterToSendEnabledNativeSubtitle: 'Naciśnij Enter, aby wysłać',
      },
      windows: {
          title: 'Windows',
          defaultModeTitle: 'Domyślny tryb zdalnej sesji Windows',
          windowNameTitle: 'Nazwa okna Windows Terminal',
          windowNamePlaceholder: 'happier',
          windowNameHint: 'Sesje otwierane w Windows Terminal używają tego nazwanego okna, aby nowe sesje mogły pojawiać się jako karty.',
      },
      advanced: {
          title: 'Zaawansowane',
      },
      messageSending: {
        inactiveResumePolicyTitle: "Automatyczne wznawianie po wysłaniu",
        inactiveResumePolicySubtitle: "Wybierz, co Happier ma zrobić po wysłaniu do nieaktywnej sesji.",
        inactiveResumePolicy: {
          whenAvailableTitle: "Teraz lub po powrocie maszyny",
          whenAvailableSubtitle: "Wznów od razu, jeśli jest dostępna; w przeciwnym razie przetwórz po ponownym połączeniu daemona.",
          onlineOnlyTitle: "Tylko gdy maszyna jest online",
          onlineOnlySubtitle: "Spróbuj raz podczas wysyłania. Jeśli jest niedostępna, pozostaw wiadomość w kolejce.",
          manualTitle: "Nigdy automatycznie",
          manualSubtitle: "Zawsze pozostawiaj wiadomości w kolejce do ręcznego wznowienia sesji.",
        },
        title: "Wysyłanie wiadomości",
        footer: 'Wybierz, co się dzieje, gdy wysyłasz wiadomość, kiedy agent pracuje.',
        busySend: {
          addToTurnTitle: 'Wstaw do bieżącej tury',
          addToTurnSubtitle: 'Agent od razu ją czyta i pracuje dalej, jak przy pisaniu w jego terminalu. Jeśli nie może jej przyjąć w trakcie tury, wiadomość czeka w Oczekujących do końca tury.',
          waitForTurnTitle: 'Dodaj do kolejki do końca tury',
          waitForTurnSubtitle: 'Wiadomość zostaje w Oczekujących, gdzie możesz ją edytować lub zmienić kolejność, i zostanie wysłana po turze.',
          interruptTitle: 'Przerwij i wyślij',
          interruptSubtitle: 'Zatrzymuje pracę agenta i od razu wysyła wiadomość.',
        },
        inactiveSessionsTitle: 'Nieaktywne sesje',
        inactiveSessionsFooter: 'Dotyczy wysyłania do sesji, której agent się zatrzymał lub której maszyna jest offline.',
        pendingDeliveryTimingTitle: "Moment obsługi kolejki oczekujących",
        pendingDeliveryTimingFooter:
          "Wybierz, czy wiadomości oczekujące mają zostać wysłane po gotowości odpowiedzi głównej, czy czekać aż śledzona aktywność runtime będzie bezczynna.",
        pendingDeliveryTiming: {
          afterForegroundReadyTitle: "Po odpowiedzi głównej",
          afterForegroundReadySubtitle:
            "Wyślij wiadomości oczekujące, gdy agent może przyjąć następną turę.",
          afterRuntimeIdleTitle: "Gdy runtime jest bezczynny",
          afterRuntimeIdleSubtitle:
            "Zatrzymaj wiadomości oczekujące, dopóki śledzona aktywność runtime nadal trwa.",
        },
        nonSteerablePromptTitle: 'Gdy wiadomość nie może sterować aktywną turą',
        nonSteerablePromptFooter: 'Zmiany trybu uprawnień oraz /clear lub /compact nie mogą zostać zastosowane w trakcie tury. Wybierz, co Happier robi z taką wiadomością, gdy agent jest zajęty.',
        nonSteerablePrompt: {
          askTitle: 'Pytaj za każdym razem',
          askSubtitle: 'Zaproponuj „Przerwij i wyślij teraz” lub „Dodaj do kolejki po turze”.',
          queueSilentlyTitle: 'Kolejkuj bez pytania',
          queueSilentlySubtitle: 'Umieść wiadomość w Oczekujących bez pytania.',
          offTitle: 'Wyłączone (starsze zachowanie)',
          offSubtitle: 'Wysyłaj jak dotychczas, nawet jeśli zmiana nie może zostać zastosowana w trakcie tury.',
        },
      },
      usageLimitRecovery: {
        title: "Odzyskiwanie po limicie użycia",
        footer:
          "Wybierz, co Happier robi, gdy dostawca prosi o odczekanie przed kontynuacją.",
        modeTitle: "Gdy osiągnięto limit użycia",
        askTitle: "Pytaj za każdym razem",
        askSubtitle: "Pokaż akcje sesji przed czekaniem lub ponowieniem.",
        askSelectedSubtitle: "Pytaj przed czekaniem lub ponowieniem.",
        autoWaitTitle: "Kontynuuj automatycznie",
        autoWaitSubtitle:
          "Poczekaj i wznów, gdy dostawca zgłosi, że użycie jest znów dostępne.",
        autoWaitSelectedSubtitle: "Czekaj i wznawiaj automatycznie.",
        resumePromptTitle: "Prompt kontynuacji",
        resumePromptStandardTitle: "Wyślij prompt kontynuacji",
        resumePromptStandardSubtitle:
          "Po odzyskaniu poproś dostawcę o kontynuację od przerwanego kontekstu.",
        resumePromptStandardSelectedSubtitle:
          "Wyślij prompt kontynuacji po odzyskaniu.",
        resumePromptOffTitle: "Nie wysyłaj automatycznie",
        resumePromptOffSubtitle:
          "Pozostaw sesję oczekującą na ręczne wejście po odzyskaniu.",
        resumePromptOffSelectedSubtitle:
          "Czekaj na ręczne wejście po odzyskaniu.",
        resumePromptCustomTitle: "Wyślij własny prompt",
        resumePromptCustomSubtitle:
          "Po odzyskaniu wyślij własny prompt kontynuacji.",
        resumePromptCustomSelectedSubtitle:
          "Wysyłaj własny prompt kontynuacji po odzyskaniu.",
        customResumePromptTitle: "Własny prompt kontynuacji",
        customResumePromptPlaceholder: "Kontynuuj od miejsca, w którym skończyłeś.",
      },
      providerUsageGauge: {
          numberTitle: "Liczba w środku pierścieni",
          numberSubtitle: "Wybierz limit dla liczby w pierścieniach. Jeśli jest niedostępny, używany jest najbardziej ograniczający limit.",
        title: "Użycie dostawcy",
        footer:
          "Wybierz wskaźniki edytora dla wszystkich kont. Uwzględniają limity użycia wybrane w każdej puli. Ulubione dodają wskaźniki aktywnego konta.",
        visibilityTitle: "Pokaż wskaźnik użycia dostawcy",
        visibilityEnabledSubtitle:
          "Pokazuj pozostały limit dostawcy obok pola wpisywania, gdy jest dostępny.",
        visibilityHiddenSubtitle: "Ukryj limit dostawcy przy polu wpisywania.",
        windowTitle: "Okresy wskaźników",
        labelsTitle: 'Pokaż etykiety użycia',
        labelsSubtitle: 'Wyświetlaj etykiety wskaźników kontekstu i dostawcy.',
        windowMostConstrainedTitle: "Najbardziej ograniczone",
        windowMostConstrainedSubtitle:
          "Pokazuj wiarygodne okno limitu z najmniejszym pozostałym limitem.",
        windowDailyTitle: "Dzienne",
        windowDailySubtitle: "Preferuj dzienne okno limitu.",
        windowWeeklyTitle: "Tygodniowe",
        windowWeeklySubtitle: "Preferuj tygodniowe okno limitu.",
        windowSessionTitle: "Krótki okres",
        windowSessionSubtitle: "Pokaż krótkie okresy limitów, na przykład pięć godzin.",
        windowPrimaryTitle: "Główne",
        windowPrimarySubtitle: "Preferuj główne okno limitu dostawcy.",
        windowSecondaryTitle: "Dodatkowe",
        windowSecondarySubtitle: "Preferuj dodatkowe okno limitu dostawcy.",
      },
      thinking: {
        title: "Myślenie",
        footer:
          "Kontroluje, jak wiadomości myślenia agenta pojawiają się w transkrypcie sesji.",
          displayModeTitle: "Wyświetlanie myślenia",
          displayMode: {
            inlineSummaryTitle: "W linii (podsumowanie)",
            inlineSummarySubtitle: "Pokaż jednolinijkowe podsumowanie; dotknij, aby rozwinąć.",
            inlineTitle: "W linii (pełne)",
            inlineSubtitle: "Pokaż pełną treść myślenia bezpośrednio w transkrypcie.",
            toolTitle: "Karta narzędzia",
            toolSubtitle: "Pokazuj wiadomości myślenia jako kartę narzędzia \"Rozumowanie\".",
            hiddenTitle: "Ukryte",
            hiddenSubtitle: "Ukrywaj wiadomości myślenia w transkrypcie.",
          },
              inlineChromeTitle: "Karty myślenia",
              inlineChromeSubtitle: "Pokazuj myślenie w linii z subtelnym tłem karty.",
        },
      toolRendering: {
        title: "Renderowanie narzędzi",
          footer:
            "Kontroluje, ile szczegółów narzędzi jest pokazywanych w osi czasu sesji. To preferencja interfejsu; nie zmienia zachowania agenta.",
          defaultToolDetailLevelTitle: "Domyślny poziom szczegółów narzędzi",
          expandedToolDetailLevelTitle: "Poziom szczegółów po rozwinięciu",
          cardTapActionTitle: "Akcja dotknięcia",
          timelineChrome: {
            title: "Styl narzędzi w osi czasu",
            cardsTitle: "Karty",
          cardsSubtitle:
            "Karty narzędzi z treścią inline (zależnie od poziomu szczegółów).",
          activityFeedTitle: "Kanał narzędzi",
          activityFeedSubtitle:
            "Kompaktowe wiersze zoptymalizowane pod dużą liczbę narzędzi.",
        },
        cardDensity: {
          title: "Gęstość kart",
          comfortableTitle: "Wygodna",
          comfortableSubtitle: "Więcej odstępów i wyraźniejsze rozdzielenie.",
          compactTitle: "Kompaktowa",
          compactSubtitle: "Mniej odstępów i mniejsze nagłówki.",
        },
        activityFeed: {
          defaultDetailTitle: "Domyślne szczegóły (kanał narzędzi)",
          expandedDetailTitle: "Szczegóły po rozwinięciu (kanał narzędzi)",
          tapActionTitle: "Akcja dotknięcia (kanał narzędzi)",
          tapAction: {
            expandTitle: "Rozwiń",
            expandSubtitle:
              "Dotknięcie rozwija lub zwija szczegóły inline.",
            openTitle: "Otwórz",
            openSubtitle: "Dotknięcie otwiera pełny widok narzędzia.",
          },
          defaultExpandedTitle: "Domyślnie rozwinięte",
          defaultExpandedSubtitle:
            "Domyślnie rozwijaj wiersze narzędzi w kanale narzędzi.",
        },
        localControlDefaultTitle: "Domyślnie (kontrola lokalna)",
        showDebugByDefaultTitle: "Domyślnie pokazuj debug",
        showDebugByDefaultSubtitle:
          "Automatycznie rozwijaj surowe payloady narzędzi w pełnym widoku narzędzia.",
      },
      transcript: {
        title: "Transkrypt",
        entrySubtitle: "Otwórz ustawienia transkryptu",
        footer:
          "Dostosuj sposób wyświetlania czatów i zachowanie transkryptu.",
        codeDiffs: 'Kod i diffy',
        codeDiffsFooter: 'Skonfiguruj sposób wyświetlania kodu i diffów w transkrypcie.',
        layoutTitle: "Układ",
        layoutFooter:
          "Wybierz między prostym transkryptem liniowym a grupowaniem na tury.",
        layoutPickerTitle: "Układ transkryptu",
        messageTimestampsTitle: "Pokazuj godzinę i datę pod wiadomościami",
        messageTimestampsSubtitle:
          "Wyświetlaj znacznik czasu każdej wiadomości użytkownika i asystenta pod wiadomością.",
        messageTimestamps: {
          hoverWebHiddenMobileTitle: "Po najechaniu w webie, ukryte na telefonie",
          hoverWebHiddenMobileSubtitle:
            "Pokazuj znaczniki czasu z akcjami wiadomości w webie i ukrywaj je na telefonie.",
          hoverWebAlwaysMobileTitle: "Po najechaniu w webie, zawsze na telefonie",
          hoverWebAlwaysMobileSubtitle:
            "Pokazuj znaczniki czasu z akcjami wiadomości w webie i zawsze pokazuj je na telefonie.",
          alwaysTitle: "Zawsze widoczne",
          alwaysSubtitle: "Zawsze pokazuj znaczniki czasu pod wiadomościami transkryptu.",
          neverTitle: "Nigdy",
          neverSubtitle: "Ukrywaj znaczniki czasu pod wiadomościami transkryptu.",
        },
        hideSuggestedRepliesTitle: "Ukryj sugerowane odpowiedzi po odpowiedzi",
        hideSuggestedRepliesSubtitle: "Usuwa przyciski odpowiedzi agenta, gdy wyślesz po nich wiadomość. Wyłącz, aby wszystkie pozostały widoczne.",
        messageActions: {
          groupTitle: 'Akcje wiadomości',
          groupFooter: 'Skonfiguruj zaznaczanie wiadomości i akcje przekazywania w transkrypcie.',
          selectionEnabled: {
            title: 'Włącz zaznaczanie wiadomości',
            subtitle: 'Pokaż ikonę zaznaczania pod wiadomościami, aby kopiować lub przekazywać je zbiorczo',
          },
          sendToSessionEnabled: {
            title: 'Włącz wysyłanie do sesji',
            subtitle: 'Pokaż zbiorczą akcję wysyłania, która dodaje wybrane wiadomości do szkicu innej sesji',
          },
          template: {
            title: 'Szablon wysyłania do sesji',
            subtitle: 'Użyj {{MESSAGES}}, {{SELECTED_COUNT}} i {{SOURCE_SESSION_NAME}} jako symboli zastępczych',
            placeholder: '{{MESSAGES}}',
            warningMissingPlaceholder: 'Wskazówka: dodaj {{MESSAGES}}, aby określić, gdzie pojawią się wybrane wiadomości',
          },
          bulkCopyFormat: {
            title: 'Format kopiowania',
            subtitle: 'Jak formatować skopiowane wiadomości',
            markdownLabeled: 'Markdown z etykietami ról (zalecane)',
            plain: 'Zwykły tekst',
          },
        },
        layout: {
          linearTitle: "Liniowy",
          linearSubtitle: "Pokaż wiadomości jako płaską listę.",
          turnsTitle: "Tury",
          turnsSubtitle: "Grupuj wiadomości w tury użytkownik/asystent.",
        },
        toolCallsGroupTitle: "Grupuj wywołania narzędzi",
        toolCallsGroupSubtitle:
          "Kompaktuj wywołania narzędzi w sekcję wywołań narzędzi w każdej turze.",
        toolCallsGroupBackgroundTitle: "Tło grup wywołań",
        toolCallsGroupBackgroundSubtitle:
          "Pokaż tło za grupami wywołań w trybie feed narzędzi.",
        toolAppearanceTitle: "Wygląd narzędzi",
        toolAppearanceSubtitle:
          "Dostosuj wygląd narzędzi w transkrypcie.",
        motionTitle: "Animacje",
        motionFooter: "Kontroluj animacje w transkrypcie.",
        motionPickerTitle: "Animacje",
        motion: {
          offTitle: "Wyłączone",
          offSubtitle: "Wyłącz animacje transkryptu.",
          subtleTitle: "Subtelne (domyślne)",
          subtleSubtitle: "Szybki, minimalny ruch dla nowej aktywności.",
          fullTitle: "Pełne",
          fullSubtitle: "Bardziej ekspresyjne animacje i przejścia.",
        },
        advancedMotionTitle: "Zaawansowane animacje…",
        advancedMotionSubtitle:
          "Dostosuj okno świeżości i przełączniki animacji.",
        scrollTitle: "Przewijanie",
        scrollFooter:
          "Kontroluj przypięcie do dołu i zachowanie skoku na dół.",
          scrollPinTitle: "Przypnij do dołu",
          scrollPinSubtitle: "Podążaj za nowymi wiadomościami, gdy jesteś na dole.",
          jumpToBottomTitle: "Skocz na dół",
          jumpToBottomButtonLabel: "Skocz na dół",
          jumpToBottomButtonNewActivityLabel: ({ count }: { count: number }) => `${count} ${count === 1 ? "nowy element aktywności" : "nowe elementy aktywności"}, skocz na dół`,
          jumpToBottomSubtitle:
            "Pokaż przycisk, gdy przewiniesz w górę i pojawi się nowa aktywność.",
            advancedScrollTitle: "Zaawansowane przewijanie…",
          advancedScrollSubtitle: "Dostosuj progi i liczniki.",
          advancedTitle: "Zaawansowane…",
          advancedSubtitle: "Kontrole wydajności i debugowania.",
          advanced: {
            turnGroupingTitle: "Grupowanie tur",
            turnGroupingFooter:
            "Kontroluje, jak powstają grupy wywołań narzędzi w turach.",
            performanceTitle: "Wydajność",
            performanceFooter: "Ustawienia wydajności streamingu i list.",
            coalesceEnabledTitle: "Scalaj aktualizacje streamingu",
            coalesceEnabledSubtitle:
              "Scalaj aktualizacje z socketów, aby przewijanie było płynne.",
            coalesceWindowTitle: "Okno scalania",
            coalesceWindowSubtitle: ({ value }: { value: string }) => `Obecnie: ${value}ms`,
            coalesceWindowPromptTitle: "Okno scalania (ms)",
            coalesceWindowPromptBody:
              "Ustaw, jak często buforowane aktualizacje streamingu są stosowane w store.",
            coalesceMaxBatchTitle: "Maksymalny rozmiar partii",
            coalesceMaxBatchSubtitle: ({ value }: { value: string }) => `Obecnie: ${value}`,
            coalesceMaxBatchPromptTitle: "Maksymalny rozmiar partii",
            coalesceMaxBatchPromptBody:
              "Ustaw górny limit liczby wiadomości stosowanych w jednym flush.",
            streamingPartialOutputTitle: "Pokaż częściowy streaming",
            streamingPartialOutputSubtitle:
              "Gdy wyłączone, wiadomości asystenta pojawiają się dopiero po zakończeniu.",
            thinkingPulseStaleTitle: "Okno wygasania myślenia",
            thinkingPulseStaleSubtitle: ({ value }: { value: string }) => `Obecnie: ${value}ms`,
            thinkingPulseStalePromptTitle: "Okno wygasania myślenia (ms)",
            thinkingPulseStalePromptBody:
              "Ukryj aktywne myślenie po tym czasie bez aktualizacji.",
          toolCallsStrategyTitle: "Strategia grupowania wywołań",
          toolCallsStrategy: {
            consecutiveTitle: "Kolejne narzędzia (domyślne)",
            consecutiveSubtitle:
              "Grupuj tylko kolejne wywołania narzędzi w wywołaniach narzędzi.",
            allToolsTitle: "Wszystkie narzędzia w turze",
            allToolsSubtitle:
              "Grupuj wszystkie wywołania narzędzi w turze w jedną sekcję wywołań narzędzi.",
          },
            toolCallsCollapsedPreviewCountTitle: "Podgląd (zwinięte)",
            toolCallsCollapsedPreviewCountSubtitle: ({ value }: { value: string }) => `Pokaż ostatnie ${value} narzędzie(-a/-i), gdy Wywołania narzędzi jest zwinięte.`,
            toolCallsCollapsedPreviewCount: {
              offTitle: "Wyłączone",
              offSubtitle: "Pokaż tylko nagłówek wywołań narzędzi.",
              oneTitle: "1 narzędzie",
              oneSubtitle: "Pokaż najnowsze narzędzie jako wiersz podglądu.",
              twoTitle: "2 narzędzia",
              twoSubtitle: "Pokaż 2 najnowsze narzędzia jako wiersze podglądu.",
              threeTitle: "3 narzędzia",
              threeSubtitle: "Pokaż 3 najnowsze narzędzia jako wiersze podglądu.",
              countTitle: ({ value }: { value: string }) => `${value} narzędzi`,
              countSubtitle: ({ value }: { value: string }) =>
                `Pokaż ${value} najnowszych narzędzi jako wiersze podglądu.`,
            },
          motionTitle: "Animacje (zaawansowane)",
          motionFooter:
            "Animacje są ograniczane oknem świeżości, aby historia pozostała stabilna.",
          freshnessTitle: "Okno świeżości",
          freshnessSubtitle: ({ value }: { value: string }) => `Obecnie: ${value}ms`,
          freshnessPromptTitle: "Okno świeżości (ms)",
          freshnessPromptBody:
            "Ustaw, jak długo nowe elementy są „świeże” dla animacji.",
          animateNewItemsTitle: "Animuj nowe elementy",
          animateNewItemsSubtitle:
            "Animuj nowe wiadomości i narzędzia strumieniowane do transkryptu.",
          animateToolExpandCollapseTitle:
            "Animuj rozwijanie/zwijanie narzędzi",
          animateToolExpandCollapseSubtitle:
            "Animuj przejścia rozwijania/zwijania narzędzi inline.",
          animateToolExpandCollapseFreshOnlyTitle:
            "Rozwijanie/zwijanie tylko świeże",
          animateToolExpandCollapseFreshOnlySubtitle:
            "Animuj rozwijanie/zwijanie tylko dla świeżych narzędzi.",
          animateThinkingTitle: "Animuj myślenie",
          animateThinkingSubtitle:
            "Animuj strumieniowane wiadomości myślenia, gdy są widoczne.",
          scrollTitle: "Przewijanie (zaawansowane)",
          scrollFooter:
            "Dostosuj progi przypięcia i zachowanie skoku na dół.",
          pinOffsetTitle: "Próg odchylenia przypięcia",
          pinOffsetSubtitle: ({ value }: { value: string }) => `Obecnie: ${value}px`,
          pinOffsetPromptTitle: "Próg odchylenia przypięcia (px)",
          pinOffsetPromptBody:
            "Ustaw, jak daleko od dołu nadal uznajemy za przypięte.",
          autoFollowTitle: "Automatyczne podążanie przy przypięciu",
          autoFollowSubtitle:
            "Gdy przypięte, automatycznie podążaj za nową aktywnością.",
          jumpMinNewCountTitle: "Minimalna liczba nowych dla przycisku",
          jumpMinNewCountSubtitle: ({ value }: { value: string }) => `Obecnie: ${value}`,
          jumpMinNewCountPromptTitle: "Minimalna liczba nowych (przycisk)",
          jumpMinNewCountPromptBody:
            "Pokaż przycisk skoku na dół dopiero po tylu nowych elementach.",
          jumpAnimateScrollTitle: "Animuj skok na dół",
          jumpAnimateScrollSubtitle:
            "Animuj przewijanie podczas skoku na dół.",
        },
      },
        toolDetailOverrides: {
          title: "Nadpisania szczegółów narzędzi",
          entrySubtitle: "Nadpisz pojedyncze narzędzia",
          footer:
            "Nadpisz poziom szczegółów dla wybranych narzędzi. Nadpisania dotyczą kanonicznej nazwy narzędzia (V2) po normalizacji legacy.",
          expandedTitle: "Nadpisania szczegółów po rozwinięciu",
          expandedFooter: "Nadpisz poziom szczegółów po rozwinięciu dla wybranych narzędzi.",
        },
      permissions: {
        title: "Uprawnienia",
        entrySubtitle: "Otwórz ustawienia uprawnień",
        footer:
          "Skonfiguruj domyślne uprawnienia i sposób stosowania zmian do działających sesji.",
        promptSurfaceTitle: "Monity uprawnień",
        promptSurfaceFooter:
          "Wybierz, gdzie podczas sesji pojawiają się prośby o zatwierdzenie.",
        applyChangesFooter:
          "Wybierz, kiedy zmiany uprawnień zaczną obowiązywać w działających sesjach.",
        backendFooter:
          "Ustaw domyślny tryb uprawnień używany przy uruchamianiu sesji z tym backendem.",
        defaultPermissionModeTitle: "Domyślny tryb uprawnień",
        promptSurface: {
          composerTitle: "Przy polu wpisywania (zalecane)",
          composerSubtitle: "Pokazuj bogate karty uprawnień przy polu wpisywania.",
          transcriptTitle: "W transkrypcie",
          transcriptSubtitle:
            "Pokazuj monity uprawnień wewnątrz wiadomości narzędzi.",
          bothTitle: "Oba",
          bothSubtitle:
            "Pokazuj przy polu wpisywania i wewnątrz transkryptu.",
        },
        applyTiming: {
          immediateTitle: "Zastosuj od razu",
          nextPromptTitle: "Zastosuj przy następnej wiadomości",
        },
      },
      subAgentGuidanceEntry: {
        openSubtitle: "Otwórz ustawienia sub-agenta",
      },
      handoff: settingsSessionHandoffTranslationExtensions.pl,
      sessionCreation: {
        title: "Modal nowej sesji",
        footer: "Wybierz, jak otwiera się modal nowej sesji i jak wypełniają go skróty projektu.",
        modalModeTitle: "Tryb modalu nowej sesji",
        modalModeSimpleTitle: "Prosty",
        modalModeSimpleSubtitle: "Otwiera kompaktowy modal z kompozytorem na pierwszym planie.",
        modalModeWizardTitle: "Kreator",
        modalModeWizardSubtitle: "Otwiera konfigurację krokową z oddzielnymi selektorami.",
        wizardModeTitle: "Tryb kreatora",
        wizardModeEnabledSubtitle: "Otwiera konfigurację krokową z oddzielnymi selektorami.",
        wizardModeDisabledSubtitle: "Używa kompaktowego modalu z kompozytorem na pierwszym planie.",
        rememberLastProjectSelectionsTitle: "Pamiętaj ostatnie wybory sesji projektu",
        rememberLastProjectSelectionsEnabledSubtitle:
          "Skróty projektu używają ponownie maszyny, folderu, silnika, modelu i opcji najnowszej sesji.",
        rememberLastProjectSelectionsDisabledSubtitle:
          "Skróty projektu tylko wstępnie wybierają maszynę i folder projektu.",
        rememberLastEngineSelectionsTitle: "Pamiętaj ostatni model i opcje dla każdego silnika",
        rememberLastEngineSelectionsEnabledSubtitle:
          "Nowe sesje przywracają ostatni model, tryb i opcje silnika wybrane na tym koncie.",
        rememberLastEngineSelectionsDisabledSubtitle:
          "Nowe sesje używają wartości domyślnych, chyba że skrót projektu lub szkic podaje konfigurację.",
        wizardSettingsTitle: "Kreator nowej sesji",
        wizardSettingsSubtitle: "Wybierz, czy każdy selektor kreatora ma być listą czy menu rozwijanym.",
        wizardDispositionTitle: "Układ kreatora",
        wizardDispositionSubtitle: "Wybierz, które selektory kreatora są listami lub menu rozwijanymi.",
        wizardLayoutTitle: "Układ kreatora",
        wizardLayoutFooter: "Określa rozmieszczenie sekcji kreatora na szerokich ekranach.",
        wizardColumnsTitle: "Układ dwukolumnowy",
        wizardColumnsEnabledSubtitle: "Umieszcza powiązane selektory obok siebie na szerokich ekranach.",
        wizardColumnsDisabledSubtitle: "Układa wszystkie selektory kreatora w jednej kolumnie.",
        defaultWorktreeTitle: "Twórz worktree dla nowych sesji",
        defaultWorktreeEnabledSubtitle: "Rozpoczynaj każdą nową sesję Git w nowym worktree.",
        defaultWorktreeDisabledSubtitle: "Rozpoczynaj nowe sesje Git w wybranym folderze.",
        wizardPresentationTitle: "Układ selektorów kreatora",
        wizardPresentationFooter:
          "Auto zostawia krótkie sekcje jako listy i przełącza długie sekcje na przeszukiwalne menu rozwijane.",
        wizardPresentationAutoTitle: "Auto",
        wizardPresentationAutoSubtitle:
          "Pozwól Happier wybrać najlepszy układ dla ilości treści.",
        wizardPresentationListTitle: "Lista",
        wizardPresentationListSubtitle: "Pokaż wszystkie wiersze bezpośrednio w kreatorze.",
        wizardPresentationDropdownTitle: "Menu rozwijane",
        wizardPresentationDropdownSubtitle: "Pokaż kompaktowy wiersz otwierający pełny selektor.",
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
              planStepsGuidanceTitle: 'Proś agentów o prowadzenie planu',
              planStepsGuidanceDescription: 'Agenci wypisują kroki dłuższej pracy i oznaczają postęp, aby można go było śledzić.',
              visualSuggestionsTitle: 'Sugeruj wizualizacje',
              visualSuggestionsDescription: 'Agenci mogą odpowiedzieć wykresem, tabelą lub diagramem, gdy wyjaśnia to więcej niż tekst. Zawsze możesz też sam o to poprosić.',
          },
      defaultPermissions: {
        title: "Domyślne uprawnienia",
        footer:
          "Stosowane przy uruchamianiu nowej sesji. Profile mogą to opcjonalnie nadpisać.",
        applyPermissionChangesTitle: "Zastosuj zmiany uprawnień",
        applyPermissionChangesImmediateSubtitle:
          "Zastosuj od razu w działających sesjach (aktualizuje metadane sesji).",
        applyPermissionChangesNextPromptSubtitle: "Zastosuj tylko przy następnej wiadomości.",
      },
          defaultStorage: {
              title: 'Domyślny typ sesji',
              footer: 'Wybierz, czy nowe sesje mają zaczynać jako sesje Happier, czy jako bezpośrednie sesje oparte na dostawcy.',
              globalTitle: 'Domyślne globalne',
              persistedSubtitle: 'Domyślnie zapisuj nowe sesje w Happier i synchronizuj je między urządzeniami.',
              directSubtitle: 'Uruchamiaj bezpośrednie sesje powiązane z maszyną, gdy dostawca to obsługuje.',
              globalSubtitle: ({ label }: { label: string }) => `Domyślne globalne: ${label}`,
              useGlobalDefault: 'Użyj domyślnego globalnego',
              currently: ({ label }: { label: string }) => `Aktualnie: ${label}`,
          },
      replayResume: {
        title: "Wznawianie przez odtwarzanie",
        footer:
          "Gdy wznowienie dostawcy jest niedostępne, opcjonalnie odtwórz ostatnie wiadomości transkryptu w nowej sesji jako kontekst.",
        enabledTitle: "Włącz wznawianie przez odtwarzanie",
        enabledSubtitleOn:
          "Oferuj wznowienie przez odtwarzanie, gdy wznowienie dostawcy jest niedostępne.",
        enabledSubtitleOff: "Nie oferuj wznawiania przez odtwarzanie.",
        strategyTitle: "Strategia odtwarzania",
        strategy: {
          recentTitle: "Ostatnie wiadomości",
          recentSubtitle: "Użyj tylko najnowszych wiadomości transkryptu.",
          summaryRecentTitle: "Podsumowanie + ostatnie (eksperymentalne)",
          summaryRecentSubtitle:
            "Dołącz krótkie podsumowanie i ostatnie wiadomości (best-effort).",
        },
        summaryRunner: {
          title: "Generator podsumowań (na żądanie)",
          backendTitle: "Silnik",
          backendPlaceholder: "claude (np.)",
          searchBackendsPlaceholder: "Szukaj backendów…",
          modelTitle: "Model (LLM)",
          modelPlaceholder: "default (np.)",
          searchModelsPlaceholder: "Szukaj modeli…",
          notSet: "Nie ustawiono",
          customTitle: "Własny",
          customBackendIdSubtitle: "Wpisz id backendu (np. claude).",
          customModelIdSubtitle: "Wpisz id modelu (np. default).",
          requiresModelNotice: "Wybierz poniżej model podsumowania. Bez niego powtórka użyje tylko ostatnich wiadomości.",
          requiresExecutionRunsNotice: "Podsumowania wymagają uruchomień, które są wyłączone na tym koncie. Powtórka użyje tylko ostatnich wiadomości.",
        },
        recentMessagesTitle: "Ostatnie wiadomości do dołączenia",
        recentMessagesPlaceholder: "16",
        maxSeedCharsTitle: "Limit seed (znaki)",
        maxSeedCharsPlaceholder: "50000",
        maxSeedCharsRange: ({ min, max }: { min: number; max: number }) => `Od ${min} do ${max} znaków. Liczba spoza tego zakresu zostanie zapisana jako najbliższa granica.`,
      },
      toolDetailLevel: {
        titleOnlyTitle: "Tylko tytuł",
        titleOnlySubtitle:
          "Pokazuj tylko nazwę narzędzia w osi czasu (bez podtytułu, bez treści).",
        compactTitle: "Kompaktowy",
        compactSubtitle: "Pokazuj nazwę narzędzia + krótki podtytuł w tej samej linii (bez treści).",
        summaryTitle: "Podsumowanie",
        summarySubtitle: "Pokazuj kompaktowe, bezpieczne podsumowanie w osi czasu.",
        fullTitle: "Pełne",
        fullSubtitle: "Pokazuj pełne szczegóły w linii w osi czasu.",
        defaultTitle: "Domyślne",
        defaultSubtitle: "Użyj globalnej wartości domyślnej.",
          styleDefaultTitle: "Domyślne (zalecane)",
          styleDefaultSubtitle: "Karty: Podsumowanie. Kanał narzędzi: Kompaktowy.",
          expandedStyleDefaultTitle: "Domyślne (zalecane)",
          expandedStyleDefaultSubtitle: "Karty: Pełne. Kanał narzędzi: Podsumowanie.",
      },
      terminalConnect: {
        title: "Połączenie terminala",
        legacySecretExportTitle: "Eksport starego sekretu (zgodność)",
        legacySecretExportEnabledSubtitle:
          "Włączone: eksportuje stary sekret konta do terminala, aby starsze terminale mogły się połączyć. Niezalecane.",
        legacySecretExportDisabledSubtitle:
          "Wyłączone (zalecane): provisionuj terminale tylko kluczem treści (Terminal Connect V2).",
      },
  },

  windowsRemoteSessionLaunchMode: {
    hidden: "Ukryty",
    shortHidden: "Ukryty",
    hiddenSubtitle: "Uruchom sesję w tle bez otwierania okna terminala.",
    windowsTerminal: "Windows Terminal",
    shortWindowsTerminal: "WT",
    windowsTerminalSubtitle: "Otwórz sesję jako kartę we współdzielonym oknie Windows Terminal.",
    console: "Konsola",
    shortConsole: "Konsola",
    consoleSubtitle: "Otwórz sesję w standardowym oknie konsoli Windows.",
  },

  settingsVoice: {
    // Voice settings screen
    modeTitle: "Głos",
    modeDescription:
      "Skonfiguruj funkcje głosowe. Możesz całkowicie wyłączyć głos, użyć Happier Voice (wymaga subskrypcji) albo użyć własnego konta ElevenLabs.",
    mode: {
      off: "Wyłączone",
      offSubtitle: "Wyłącz wszystkie funkcje głosowe",
      happier: "Happier Voice",
      happierSubtitle: "Użyj Happier Voice (wymagana subskrypcja)",
      local: "Lokalny OSS Voice",
      localSubtitle:
        "Użyj lokalnych endpointów STT/TTS kompatybilnych z OpenAI",
      byo: "Użyj mojego ElevenLabs",
      byoSubtitle: "Użyj własnego klucza API i agenta ElevenLabs",
    },
    ui: {
      title: "Powierzchnia glosowa",
      footer: "Opcjonalny feed zdarzen glosowych na ekranie (nie trafia do sesji).",
      activityFeedEnabled: "Wlacz feed aktywnosci glosowej",
      activityFeedEnabledSubtitle: "Pokazuj ostatnie zdarzenia glosowe na ekranie",
      activityFeedAutoExpandOnStart: "Automatycznie rozwin na starcie",
      activityFeedAutoExpandOnStartSubtitle: "Rozwijaj feed automatycznie po starcie glosu",
      scopeTitle: "Domyslny zakres glosu",
      scopeSubtitle: "Wybierz, czy glos jest globalny (konto) czy sesyjny domyslnie.",
      scopeGlobal: "Globalny (konto)",
      scopeGlobalSubtitle: "Glos pozostaje widoczny podczas nawigacji",
      scopeSession: "Sesja",
      scopeSessionSubtitle: "Glos jest sterowany w sesji, w ktorej zostal uruchomiony",
      surfaceLocationTitle: "Umiejscowienie",
      surfaceLocationSubtitle: "Wybierz gdzie pojawia sie powierzchnia glosowa.",
      surfaceLocation: {
        autoTitle: "Automatycznie",
        autoSubtitle: "Globalny w pasku bocznym; sesyjny w sesji.",
        sidebarTitle: "Pasek boczny",
        sidebarSubtitle: "Pokaz w pasku bocznym.",
        sessionTitle: "Sesja",
        sessionSubtitle: "Pokaz nad polem wpisu w sesji.",
      },
      updates: {
        title: "Aktualizacje sesji",
        footer: "Kontroluj co asystent glosowy otrzymuje jako kontekst.",
        activeSessionTitle: "Aktywna sesja docelowa",
        activeSessionSubtitle: "Co wysylac automatycznie dla sesji docelowej.",
        otherSessionsTitle: "Inne sesje",
        otherSessionsSubtitle: "Co wysylac automatycznie dla pozostalych sesji.",
        level: {
          noneTitle: "Brak",
          noneSubtitle: "Nie wysylaj automatycznych aktualizacji.",
          activityTitle: "Tylko aktywnosc",
          activitySubtitle: "Tylko liczniki i znaczniki czasu.",
          summariesTitle: "Podsumowania",
          summariesSubtitle: "Krotkie, bezpieczne podsumowania (bez tresci wiadomosci).",
          snippetsTitle: "Fragmenty",
          snippetsSubtitle: "Krotkie fragmenty wiadomosci (ryzyko prywatnosci).",
        },
        snippetsMaxMessagesTitle: "Maks. wiadomosci",
        snippetsMaxMessagesSubtitle: "Limit ile wiadomosci uwzglednic w aktualizacji.",
        includeUserMessagesInSnippetsTitle: "Uwzglednij Twoje wiadomosci",
        includeUserMessagesInSnippetsSubtitle: "Jesli wlaczone, fragmenty moga zawierac Twoje wiadomosci.",
        otherSessionsSnippetsModeTitle: "Fragmenty innych sesji",
        otherSessionsSnippetsModeSubtitle: "Kontroluj kiedy fragmenty innych sesji sa dozwolone.",
        otherSessionsSnippetsMode: {
          neverTitle: "Nigdy",
          neverSubtitle: "Wylacz fragmenty innych sesji.",
          onDemandTitle: "Na zadanie",
          onDemandSubtitle: "Pozwol tylko gdy uzytkownik poprosi.",
          autoTitle: "Automatycznie",
          autoSubtitle: "Pozwol na automatyczne fragmenty (szum).",
        },
      },
    },
    byo: {
      title: "Użyj mojego ElevenLabs",
	      agentReuseDialog: {
	        title: "Agent Happier już istnieje",
	        messageWithId: ({ name, id }: { name: string; id: string }) =>
	          `Znaleźliśmy istniejącego agenta ElevenLabs („${name}”, id: ${id}).\n\nCzy chcesz go zaktualizować, czy utworzyć nowego?`,
	        messageNoId: ({ name }: { name: string }) =>
	          `Znaleźliśmy istniejącego agenta ElevenLabs („${name}”).\n\nCzy chcesz go zaktualizować, czy utworzyć nowego?`,
	        actions: {
	          createNew: "Utwórz nowy",
	          updateExisting: "Zaktualizuj istniejący",
	        },
	      },
      configured:
        "Skonfigurowano. Użycie głosu będzie rozliczane na Twoim koncie ElevenLabs.",
      notConfigured:
        "Wpisz swój klucz API ElevenLabs i ID agenta, aby używać głosu bez subskrypcji.",
      createAccount: "Utwórz konto ElevenLabs",
      createAccountSubtitle:
        "Zarejestruj się (lub zaloguj) przed utworzeniem klucza API",
      openApiKeys: "Otwórz klucze API ElevenLabs",
      openApiKeysSubtitle: "ElevenLabs → Developers → API Keys → Create API key",
      apiKeyHelp: "Jak utworzyć klucz API",
      apiKeyHelpSubtitle:
        "Instrukcja krok po kroku tworzenia i kopiowania klucza API ElevenLabs",
      apiKeyHelpDialogTitle: "Utwórz klucz API ElevenLabs",
      apiKeyHelpDialogBody:
        "Open ElevenLabs → Developers → API Keys → Create API key → Copy the key.",
      autoprovCreate: "Utwórz agenta Happier",
      autoprovCreateSubtitle:
        "Utwórz i skonfiguruj agenta Happier na swoim koncie ElevenLabs używając klucza API",
      autoprovUpdate: "Aktualizuj agenta",
      autoprovUpdateSubtitle:
        "Zaktualizuj agenta do najnowszego szablonu Happier",
      autoprovCreated: ({ agentId }: { agentId: string }) =>
        `Utworzono agenta: ${agentId}`,
      autoprovUpdated: "Agent zaktualizowany",
      autoprovFailed:
        "Nie udało się utworzyć/zaktualizować agenta. Spróbuj ponownie.",
      agentId: "ID agenta",
      agentIdSet: "Ustawiono",
      agentIdNotSet: "Nie ustawiono",
      agentIdTitle: "ID agenta ElevenLabs",
      agentIdDescription: "Wpisz ID agenta z panelu ElevenLabs.",
      agentIdPlaceholder: "agent_...",
      apiKey: "Klucz API",
      apiKeySet: "Ustawiono",
      apiKeyNotSet: "Nie ustawiono",
      apiKeyTitle: "Klucz API ElevenLabs",
      apiKeyDescription:
        "Wpisz swój klucz API ElevenLabs. Jest przechowywany na urządzeniu w formie zaszyfrowanej.",
      apiKeyPlaceholder: "xi-api-key",
      voiceSearchPlaceholder: "Szukaj głosów",
      speakerBoostTitle: "Wzmocnienie mówcy",
      speakerBoostSubtitle: "Poprawia wyrazistość i prezencję (opcjonalnie).",
      speakerBoostAuto: "Automatycznie",
      speakerBoostAutoSubtitle: "Użyj domyślnych ustawień ElevenLabs.",
      speakerBoostOn: "Włączone",
      speakerBoostOnSubtitle: "Wymuś włączenie wzmocnienia mówcy.",
      speakerBoostOff: "Wyłączone",
      speakerBoostOffSubtitle: "Wymuś wyłączenie wzmocnienia mówcy.",
      voiceGroupTitle: "Głos",
      voiceGroupFooter:
        "Wybierz, jak mówi Twój agent ElevenLabs. Zmiany zastosują się po aktualizacji agenta.",
      provisioningGroupTitle: "Aprowizacja agenta",
      provisioningGroupFooter:
        "Jeśli zmienisz głos lub strojenie, stuknij Aktualizuj agenta, aby zastosować zmiany w ElevenLabs.",
      realtime: {
        call: {
          title: "Połączenie",
          welcome: {
            title: "Wiadomość powitalna",
            subtitle: "Opcjonalne powitanie na początku połączenia.",
            detail: {
              off: "Wył.",
              immediate: "Natychmiast",
              onFirstTurn: "Przy pierwszej wypowiedzi",
            },
            options: {
              offSubtitle: "Bez powitania.",
              immediateSubtitle: "Powitaj zaraz po połączeniu.",
              onFirstTurnSubtitle: "Powitaj na początku pierwszej odpowiedzi.",
            },
          },
        },
        voicePicker: {
          title: "Głos",
          subtitle: "Wybierz głos ElevenLabs używany w odpowiedziach.",
          missingApiKeyTitle: "Dodaj klucz API, aby wczytać głosy",
          loadingTitle: "Wczytywanie głosów…",
          errorTitle: "Nie udało się wczytać głosów",
          errorSubtitle: "Sprawdź klucz API i spróbuj ponownie.",
        },
        modelPicker: {
          title: "Model TTS",
          subtitle:
            "Opcjonalnie: nadpisz identyfikator modelu TTS ElevenLabs.",
          detailAuto: "Automatycznie",
          options: {
            autoTitle: "Automatycznie",
            autoSubtitle: "Użyj domyślnego modelu ElevenLabs.",
            multilingualV2Subtitle: "Częsty domyślny wybór (wielojęzyczny).",
            turboV2Subtitle:
              "Niższe opóźnienie (jeśli dostępne w Twoim planie).",
            turboV25Subtitle: "Turbo 2.5 (jeśli dostępne).",
            customTitle: "Własny…",
            customSubtitle: "Wpisz id modelu.",
          },
          prompt: {
            title: "Id modelu",
            body: "Wpisz id modelu ElevenLabs lub zostaw puste, aby użyć domyślnego.",
          },
        },
        voiceSettings: {
          default: "Domyślne",
          stability: {
            title: "Stabilność",
            subtitle: "0–1. Puste = domyślne.",
            promptTitle: "Stabilność (0–1)",
            promptBody:
              "Wpisz liczbę od 0 do 1. Zostaw puste, aby użyć domyślnego.",
            invalid: "Wpisz liczbę od 0 do 1.",
          },
          similarityBoost: {
            title: "Wzmocnienie podobieństwa",
            subtitle: "0–1. Puste = domyślne.",
            promptTitle: "Wzmocnienie podobieństwa (0–1)",
            promptBody:
              "Wpisz liczbę od 0 do 1. Zostaw puste, aby użyć domyślnego.",
            invalid: "Wpisz liczbę od 0 do 1.",
          },
          style: {
            title: "Styl",
            subtitle: "0–1. Puste = domyślne.",
            promptTitle: "Styl (0–1)",
            promptBody:
              "Wpisz liczbę od 0 do 1. Zostaw puste, aby użyć domyślnego.",
            invalid: "Wpisz liczbę od 0 do 1.",
          },
          speed: {
            title: "Prędkość",
            subtitle: "0.5–2. Puste = domyślne.",
            promptTitle: "Prędkość (0.5–2)",
            promptBody:
              "Wpisz liczbę od 0.5 do 2. Zostaw puste, aby użyć domyślnego.",
            invalid: "Wpisz liczbę od 0.5 do 2.",
          },
        },
        getStartedTitle: "Zacznij",
      },
      apiKeySaveFailed: "Nie udało się zapisać klucza API. Spróbuj ponownie.",
      disconnect: "Rozłącz",
      disconnectSubtitle:
        "Usuń zapisane na tym urządzeniu dane uwierzytelniające ElevenLabs",
      disconnectTitle: "Rozłącz ElevenLabs",
      disconnectDescription:
        "Spowoduje to usunięcie zapisanego klucza API ElevenLabs i ID agenta z tego urządzenia.",
      disconnectConfirm: "Rozłącz",
    },
    local: {
      title: "Lokalny OSS Voice",
      footer:
        "Skonfiguruj endpointy kompatybilne z OpenAI dla STT (speech-to-text) i TTS (text-to-speech).",
      localhostWarning:
        "Uwaga: „localhost” i „127.0.0.1” zwykle nie działają na telefonach. Użyj adresu LAN komputera lub tunelu.",
      notSet: "Nie ustawiono",
      apiKeySet: "Ustawiono",
      apiKeyNotSet: "Nie ustawiono",
      baseUrlPlaceholder: "http://192.168.1.10:8000/v1",
      apiKeyPlaceholder: "Opcjonalne",
      apiKeySaveFailed: "Nie udało się zapisać klucza API. Spróbuj ponownie.",
      googleCloudTts: {
        provider: {
          title: "Google Cloud: Text‑to‑Speech",
          subtitle:
            "Użyj własnego klucza API Google Cloud do syntezy audio.",
          detail: "Google Cloud (GCP)",
        },
        common: {
          default: "Domyślne",
        },
        apiKey: {
          title: "Klucz API Google Cloud",
          promptTitle: "Klucz API Google Cloud",
          promptBody:
            "Utwórz klucz API z włączonym Text-to-Speech API. Opcjonalnie: ogranicz klucz do tej aplikacji (iOS bundle id / Android package+SHA1).",
        },
        androidCertSha1: {
          title: "SHA-1 certyfikatu Android (opcjonalnie)",
          subtitle:
            "Potrzebne tylko, jeśli ograniczysz klucz API do aplikacji Android.",
          promptTitle: "SHA-1 certyfikatu Android",
          promptBody: "Przykład: AA:BB:CC:... (z certyfikatu podpisywania).",
        },
        language: {
          title: "Język",
          subtitle: "Opcjonalny filtr listy głosów.",
          searchPlaceholder: "Szukaj języków",
          allTitle: "Wszystkie",
          allSubtitle: "Pokaż głosy dla wszystkich języków.",
        },
        speakingRate: {
          title: "Tempo mowy",
          subtitle: "0.25–4.0 (puste = domyślne dla głosu).",
          promptTitle: "Tempo mowy",
          promptBody:
            "Ustaw tempo mowy (0.25–4.0). Zostaw puste, aby użyć domyślnego.",
        },
        pitch: {
          title: "Wysokość tonu",
          subtitle: "-20–20 (puste = domyślne dla głosu).",
          promptTitle: "Wysokość tonu",
          promptBody:
            "Ustaw wysokość tonu (-20–20). Zostaw puste, aby użyć domyślnego.",
        },
        voice: {
          title: "Głos",
          subtitle: "Wybierz głos Google Cloud.",
          searchPlaceholder: "Szukaj głosów",
          selectPrompt: "Wybierz…",
          setApiKeyPrompt: "Ustaw klucz API",
          loadingTitle: "Wczytywanie głosów…",
        },
        format: {
          title: "Format audio",
          subtitle: "MP3 jest mniejsze; WAV jest bez kompresji.",
          mp3Subtitle: "Mniejszy rozmiar, szeroka kompatybilność.",
          wavSubtitle: "Większy rozmiar, bez kompresji.",
        },
        alerts: {
          missingApiKey: "Brak klucza API Google Cloud.",
          missingVoice: "Najpierw wybierz głos Google Cloud.",
        },
      },
      googleGeminiStt: {
        provider: {
          title: "Gemini od Google (audio)",
          subtitle: "Transkrybuj audio za pomocą multimodalnych modeli Gemini.",
          detail: "Gemini od Google",
        },
        apiKey: {
          title: "Klucz API Gemini",
          promptTitle: "Klucz API Gemini",
          promptBody: "Utwórz klucz API w Google AI Studio (Gemini API).",
        },
        model: {
          title: "Model Gemini",
          subtitle: "Wybierz model Gemini do transkrypcji.",
          searchPlaceholder: "Szukaj modeli",
          customTitle: "Własny identyfikator modelu…",
          customSubtitle: "Wpisz nazwę modelu ręcznie.",
          loadingModelsTitle: "Ładowanie modeli…",
          promptTitle: "Model Gemini",
          promptBody: "Przykład: gemini-2.5-flash",
        },
        language: {
          title: "Język",
          subtitle:
            "Opcjonalna podpowiedź, aby poprawić dokładność transkrypcji.",
          searchPlaceholder: "Szukaj języków",
          autoTitle: "Automatycznie",
          autoSubtitle: "Nie podawaj podpowiedzi językowej.",
        },
      },
      kokoro: {
        common: {
          default: "Domyślne",
          none: "Brak",
        },
        runtime: {
          title: "Środowisko Kokoro",
          unsupportedSubtitle:
            "Kokoro nie jest obsługiwane na tym urządzeniu/środowisku.",
          unavailableDetail: "Niedostępne",
        },
        manifest: {
          title: "Manifest pakietu modelu",
          subtitle:
            "Domyślnie używa pakietów modeli Happier (nadpisz przez EXPO_PUBLIC_HAPPIER_MODEL_PACK_MANIFESTS).",
          detailResolved: "Ustalono",
          detailMissing: "Brak",
        },
        assetPack: {
          title: "Pakiet modelu Kokoro",
          subtitleNative: "Wybierz pakiet zasobów dla Kokoro.",
          subtitleWeb: "Wybierz konfigurację środowiska dla Kokoro.",
        },
        model: {
          title: "Model Kokoro",
          subtitleNative:
            "Pobierz wymagane pliki, aby włączyć syntezę na urządzeniu.",
          subtitleWeb: "Pobierane na żądanie. WebAssembly (beta).",
        },
        modelStatus: {
          downloading: "Pobieranie…",
          downloadingPrefix: "Pobieranie",
          ready: "Gotowe",
          error: "Błąd",
          notDownloaded: "Nie pobrano",
        },
        removeAssets: {
          title: "Usuń zasoby Kokoro",
          subtitle: "Zwolnij miejsce, usuwając pobrane pliki Kokoro.",
          detailRemove: "Usuń",
          confirmTitle: "Usunąć zasoby Kokoro?",
          confirmBody:
            "Spowoduje to usunięcie pobranych plików Kokoro z tego urządzenia.",
          confirmButton: "Usuń",
        },
        updates: {
          title: "Sprawdź aktualizacje modelu",
          subtitle: "Ręcznie sprawdź, czy jest dostępny nowszy pakiet modelu.",
          check: "Sprawdź",
          upToDate: "Aktualne",
          updateAvailable: "Dostępna aktualizacja",
        },
        alerts: {
          runtimeUnsupported: {
            body: "Kokoro nie jest obsługiwane na tym urządzeniu/środowisku.",
          },
          missingManifest: {
            title: "Brak URL manifestu",
            body: "Nie można ustalić URL manifestu pakietu modelu. Sprawdź EXPO_PUBLIC_HAPPIER_MODEL_PACK_MANIFESTS (lub starsze zmienne środowiskowe Kokoro).",
          },
          notInstalledTitle: "Nie zainstalowano",
          notInstalledBody:
            "Najpierw pobierz pakiet modelu, aby włączyć sprawdzanie aktualizacji.",
          upToDateTitle: "Aktualne",
          upToDateBody: "Brak dostępnych aktualizacji dla tego pakietu modelu.",
          updateAvailableTitle: "Dostępna aktualizacja",
          updateAvailableBody: ({
            remoteBuild,
          }: {
            remoteBuild: string | null;
          }) =>
            `Pobrać najnowszą wersję tego pakietu modelu teraz?${remoteBuild ? `\n\nZdalna kompilacja: ${remoteBuild}` : ""}`,
          updatedTitle: "Zaktualizowano",
          updatedBody: "Pakiet modelu został pomyślnie zaktualizowany.",
          updateFailedTitle: "Aktualizacja nie powiodła się",
          updateFailedBody: ({ message }: { message: string }) =>
            `Nie można zaktualizować tego pakietu modelu.\n\n${message}`,
        },
        voice: {
          title: "Głos",
          subtitleNative: "Wybierz głos Kokoro.",
          searchPlaceholder: "Szukaj głosów",
          titleWeb: "Głos Kokoro",
          subtitleWeb: "Wybierz głos urządzenia używany w odpowiedziach.",
          loadingVoicesTitle: "Ładowanie głosów…",
        },
        speed: {
          title: "Szybkość",
          subtitle: "Dostosuj tempo mowy (0,5–2,0).",
        },
        web: {
          warmingUp: "Rozgrzewanie…",
          clearCache: {
            confirmTitle: "Wyczyścić cache Kokoro?",
            confirmBody:
              "To usunie pobrane pliki modelu i głosu Kokoro z tego urządzenia.",
            confirmButton: "Wyczyść",
          },
          cacheDetail: {
            modelFiles: "Pliki modelu",
            voices: "Głosy",
          },
          cache: {
            title: "Cache Kokoro",
            subtitle: "Zarządzaj pobranymi plikami Kokoro na tym urządzeniu.",
          },
        },
      },
      modelPackDownload: {
        progress: ({ loaded, total }: { loaded: string; total: string }) => `${loaded} z ${total}`,
        progressWithFiles: ({ loaded, total, filesDone, filesTotal }: { loaded: string; total: string; filesDone: number; filesTotal: number }) =>
          `${loaded} z ${total} · ${filesDone} z ${filesTotal} ${filesTotal === 1 ? 'pliku' : 'plików'}`,
        progressAccessibilityLabel: "Postęp pobierania",
        verifyingDetail: "Weryfikacja",
        verifyingProgress: ({ verified, total, filesDone, filesTotal }: { verified: string; total: string; filesDone: number; filesTotal: number }) =>
          `Zweryfikowano ${verified} z ${total} · ${filesDone} z ${filesTotal} ${filesTotal === 1 ? 'pliku' : 'plików'}`,
        verifyingAccessibilityLabel: "Postęp weryfikacji",
        failedDetail: "Niepowodzenie",
        failedSubtitle: "Nie udało się przygotować modelu. Dotknij, aby spróbować ponownie.",
        failedResumableSubtitle: ({ size }: { size: string }) => `Pobieranie nie zostało ukończone. Zachowano ${size} — dotknij, aby wznowić.`,
        incompleteDetail: "Niekompletne",
        incompleteSubtitle: ({ size }: { size: string }) => `Dotąd pobrano ${size}. Dotknij, aby kontynuować.`,
        discardSubtitle: "Usuń niedokończone pobieranie, aby zwolnić miejsce.",
        discardConfirmTitle: "Odrzucić niedokończone pobieranie?",
        discardConfirmBody: ({ size }: { size: string }) => `Spowoduje to usunięcie pobranych dotąd ${size}. Model możesz pobrać ponownie później.`,
        insufficientStorage: ({ required, available }: { required: string; available: string }) =>
            `Za mało wolnego miejsca. To pobieranie wymaga ${required}, a wolne jest tylko ${available}.`,
      },
      localNeuralStt: {
        modelPack: {
          title: "Pakiet modelu",
          subtitle: "Id pakietu modelu STT (streaming).",
        },
        modelFiles: {
          title: "Pliki modelu",
          subtitle:
            "Pobierz wymagane pliki, aby włączyć streaming STT na urządzeniu.",
        },
        removeModelFiles: {
          title: "Usuń pliki modelu",
          subtitle: "Zwolnij miejsce, usuwając pobrane pliki modelu.",
          confirmTitle: "Usunąć pliki modelu?",
          confirmBody:
            "Spowoduje to usunięcie pobranego pakietu modelu STT z tego urządzenia.",
        },
        status: {
          installed: "Zainstalowano",
          installedWithBuild: ({ build }: { build: string }) =>
            `Zainstalowano • ${build}`,
          notInstalled: "Nie zainstalowano",
        },
        alerts: {
          downloadFailedTitle: "Pobieranie nie powiodło się",
          downloadFailedBody: ({ message }: { message: string }) =>
            `Nie można pobrać tego pakietu modelu.\n\n${message}`,
          notInstalledTitle: "Nie zainstalowano",
          notInstalledBody:
            "Najpierw pobierz pakiet modelu, aby włączyć sprawdzanie aktualizacji.",
          upToDateBody: "Brak dostępnych aktualizacji dla tego pakietu modelu.",
          updateAvailableBody: ({ remoteBuild }: { remoteBuild: string | null }) =>
            `Pobrać teraz najnowszą wersję tego pakietu modelu?${remoteBuild ? `\n\nZdalny build: ${remoteBuild}` : ""}`,
          updatedTitle: "Zaktualizowano",
          updatedBody: "Pakiet modelu został zaktualizowany pomyślnie.",
          updateFailedTitle: "Aktualizacja nie powiodła się",
          updateFailedBody: ({ message }: { message: string }) =>
            `Nie można zaktualizować tego pakietu modelu.\n\n${message}`,
        },
      },
      conversationMode: "Tryb rozmowy",
      transcriptDelivery: "Po zatrzymaniu mikrofonu",
      transcriptDeliveryComposer: "Wstaw do pola wiadomości",
      conversationModeSubtitle:
        "Bezpośrednio do sesji lub agent głosowy z jawnym commitem",
      conversation: {
        mode: {
          voiceAgentSubtitle:
            "Użyj agenta głosowego (jawny commit, kontrola narzędzi).",
          directTitle: "Bezpośrednia sesja",
          directSubtitle: "Mów bezpośrednio do aktywnej sesji.",
        },
        handsFree: {
          title: "Tryb hands‑free",
          enableTitle: "Włącz tryb hands-free",
          silenceTitle: "Limit ciszy (ms)",
          minSpeechTitle: "Minimalna mowa (ms)",
          pushToTalkTitle: "Naciśnij, aby mówić",
          pushToTalkSubtitle: "Ten dostawca transkrybuje gotowe nagranie — dotknij mikrofonu ponownie, aby zakończyć nagrywanie. Aby używać trybu bez rąk, wybierz rozpoznawanie mowy urządzenia lub lokalne neuronowe.",
        },
        customBackendIdSubtitle: "Wpisz niestandardowy identyfikator backendu.",
        searchBackendsPlaceholder: "Szukaj backendów",
        searchModelsPlaceholder: "Szukaj modeli",
        machineAutoSubtitle:
          "Automatycznie wybieraj maszynę na podstawie ostatniego użycia.",
        rootSessionPolicy: {
          title: "Polityka sesji głównej",
          fallbackSubtitle: "Wybierz politykę.",
          singleTitle: "Pojedyncza",
          singleSubtitle: "Za każdym razem twórz nową sesję główną.",
          keepWarmTitle: "Utrzymuj w gotowości",
          keepWarmSubtitle:
            "W miarę możliwości używaj ponownie rozgrzanej sesji głównej.",
          maxWarmRootsTitle: "Maks. rozgrzanych korzeni",
          maxWarmRootsSubtitle:
            "Ogranicz liczbę rozgrzanych sesji głównych.",
        },
        persistence: {
          title: "Trwałość transkrypcji",
          ephemeralTitle: "Tymczasowa",
          ephemeralSubtitle:
            "Nie zapisuj stanu agenta głosowego między sesjami.",
          persistentTitle: "Trwała",
          persistentSubtitle:
            "Zapisuj stan agenta głosowego między sesjami (wznawialne).",
        },
        resetVoiceAgent: {
          title: "Zresetuj stan agenta głosowego",
          subtitle: "Czyści trwały stan agenta głosowego.",
          confirmBody:
            "To wyczyści zapisany stan agenta głosowego. Nie można tego cofnąć.",
        },
        agentSettings: {
          title: "Agent głosowy",
        },
        backend: {
          daemonSubtitle:
            "Używa backendu Happier i obsługuje wznawianie u dostawcy.",
          openAiSubtitle:
            "Połącz z endpointami HTTP zgodnymi z OpenAI.",
        },
        agentMachine: {
          title: "Maszyna agenta",
          fallbackSubtitle: "Wybierz, gdzie uruchomić agenta głosowego.",
          stayInVoiceHomeTitle: "Pozostań w voice home",
          stayInVoiceHomeEnabledSubtitle:
            "Utrzymuj agenta na maszynie voice home.",
          stayInVoiceHomeDisabledSubtitle:
            "Pozwól agentowi podążać za maszyną sesji.",
          allowTeleportTitle: "Zezwól na teleport",
          teleportEnabledSubtitle:
            "Pozwól przenosić agenta na inną maszynę, gdy to potrzebne.",
          teleportDisabledSubtitle: "Teleport wyłączony.",
        },
        machineRecovery: {
          switchTitle: "Maszyna głosowa jest niedostępna",
          switchBody: ({ currentMachine, nextMachine }: { currentMachine: string; nextMachine: string }) =>
            `Bieżąca maszyna głosowa (${currentMachine}) jest niedostępna.\n\nPrzełączyć głos na ${nextMachine}?`,
          switchAction: "Przełącz maszynę",
          replayTitle: "Przenieść rozmowę?",
          replayBody: ({ nextMachine }: { nextMachine: string }) =>
            `Możesz zacząć od nowa na ${nextMachine} albo przełączyć maszynę i odtworzyć ostatni kontekst głosowy z poprzedniej maszyny.`,
          replayAction: "Przełącz i odtwórz ostatni kontekst głosowy",
          startFreshAction: "Zacznij od nowa",
        },
        agentSource: {
          followSessionTitle: "Podążaj za sesją",
          followSessionSubtitle: "Używaj backendu i konfiguracji sesji.",
          fixedAgentTitle: "Stały agent",
          fixedAgentSubtitle:
            "Zawsze używaj konkretnego backendu agenta.",
        },
        permissionPolicy: {
          readOnlySubtitle:
            "Może widzieć kontekst, ale nie może uruchamiać narzędzi.",
          noToolsSubtitle:
            "Powinien unikać próśb o narzędzia i nigdy ich nie uruchamiać.",
        },
        chatModelSource: {
          sessionSubtitle:
            "Użyj konfiguracji modelu sesji do czatu agenta.",
          customSubtitle:
            "Nadpisz identyfikator modelu czatu agenta głosowego.",
        },
        chatModelId: {
          title: "Id modelu czatu agenta głosowego",
          subtitle:
            "Używane, gdy źródło modelu czatu ustawiono na Własny model.",
        },
        commitModelSource: {
          chatSubtitle: "Użyj modelu czatu agenta do commitów.",
          sessionSubtitle:
            "Użyj konfiguracji modelu sesji do commitów.",
          customSubtitle:
            "Nadpisz identyfikator modelu commitów agenta głosowego.",
        },
        commitModelId: {
          title: "Id modelu commitów agenta głosowego",
          subtitle:
            "Używane, gdy źródło modelu commitów ustawiono na Własny model.",
        },
        commitIsolation: {
          title: "Izolacja commitów",
          subtitle:
            "Użyj oddzielnej sesji dostawcy do generowania commitów (zaawansowane).",
        },
        resumability: {
          modeTitle: "Wznawianie",
          replayTitle: "Odtwarzanie",
          replaySubtitle:
            "Wznawiaj poprzez odtworzenie ostatnich wiadomości.",
          providerResumeTitle: "Wznawianie dostawcy",
          providerResumeSubtitle:
            "Wznawiaj na podstawie stanu sesji dostawcy (gdy obsługiwane).",
          disabledVoiceAgent: "Wymaga Happier Voice Agent.",
          disabledDaemonBackend: "Wymaga backendu Daemon.",
          disabledAgentNoProviderResume:
            "Wybrany agent nie obsługuje wznawiania u dostawcy.",
        },
        providerResumeFallback: {
          title: "Zapasowo: odtwarzanie",
          subtitle:
            "Jeśli wznawianie dostawcy się nie powiedzie, przejdź na odtwarzanie.",
        },
        replayRecentMessagesPromptBody:
          "Ile ostatnich wiadomości uwzględnić (1–100).",
        prewarm: {
          title: "Rozgrzewaj przy połączeniu",
          subtitle: "Uruchamiaj agenta głosowego od razu po połączeniu.",
        },
        welcome: {
          title: "Wiadomość powitalna",
          offTitle: "Wył.",
          offSubtitle: "Nie wysyłaj wiadomości powitalnej.",
          immediateTitle: "Od razu",
          immediateSubtitle:
            "Wyślij powitanie zaraz po uruchomieniu agenta.",
          onFirstTurnTitle: "Przy pierwszej wypowiedzi",
          onFirstTurnSubtitle:
            "Wyślij powitanie, gdy odezwiesz się po raz pierwszy.",
        },
        verbosity: {
          shortSubtitle: "Utrzymuj odpowiedzi agenta krótkie.",
          balancedSubtitle:
            "Pozwól na trochę więcej szczegółów, gdy potrzeba.",
        },
        streaming: {
          title: "Strumieniowanie",
          enableTitle: "Włącz strumieniowanie",
          enableSubtitle:
            "Przesyłaj częściowy tekst agenta w trakcie generowania (używane do mowy w streamingu).",
          enableTtsTitle: "Włącz strumieniowanie TTS",
          enableTtsSubtitle:
            "Wypowiadaj odpowiedź podczas streamingu (wymaga streamingu).",
          ttsChunkCharsTitle: "Znaki w kawałku TTS",
          ttsChunkCharsPromptBody:
            "Ile znaków buforować przed pobraniem kolejnego kawałka TTS (32–2000).",
        },
        network: {
          title: "Sieć",
          timeoutTitle: "Limit czasu sieci (ms)",
          timeoutPromptBody:
            "Limit czasu żądań do Twoich endpointów (1000–60000).",
        },
      },
      mediatorBackend: "Backend agenta głosowego",
      mediatorBackendSubtitle:
        "Daemon (używa backendu Happier) lub OpenAI-compatible HTTP",
      mediatorBackendDaemon: "Demon",
      mediatorBackendOpenAi: "HTTP zgodne z OpenAI",
      mediatorAgentSource: "Źródło agenta głosowego",
      mediatorAgentSourceSubtitle:
        "Użyj backendu sesji lub wymuś konkretny backend agenta",
      mediatorAgentSourceSession: "Backend sesji",
      mediatorAgentSourceAgent: "Konkretny agent",
      mediatorAgentId: "Agent głosowy",
      mediatorAgentIdSubtitle:
        "Którego backendu agenta użyć dla agenta głosowego (gdy nie używasz sesji)",
      mediatorPermissionPolicy: "Uprawnienia agenta głosowego",
      mediatorPermissionPolicySubtitle:
        "Ogranicz użycie narzędzi podczas działania agenta głosowego",
      mediatorPermissionReadOnly: "Tylko odczyt",
      mediatorPermissionNoTools: "Brak narzędzi",
      mediatorVerbosity: "Szczegółowość agenta głosowego",
      mediatorVerbositySubtitle: "Jak szczegółowy ma być agent głosowy",
      mediatorVerbosityShort: "Krótko",
      mediatorVerbosityBalanced: "Zrównoważone",
      mediatorIdleTtl: "TTL bezczynności agenta głosowego",
      mediatorIdleTtlSubtitle:
        "Automatyczne zatrzymanie po bezczynności (60–3600s)",
      mediatorIdleTtlTitle: "TTL bezczynności agenta głosowego (sekundy)",
      mediatorIdleTtlDescription: "Wpisz liczbę od 60 do 3600.",
      mediatorIdleTtlInvalid: "Wpisz liczbę od 60 do 3600.",
      mediatorChatModelSource: "Źródło modelu (chat)",
      mediatorChatModelSourceSubtitle:
        "Użyj modelu sesji lub własnego szybkiego modelu",
      mediatorChatModelSourceSession: "Model sesji",
      mediatorChatModelSourceCustom: "Własny model",
      mediatorCommitModelSource: "Źródło modelu (commit)",
      mediatorCommitModelSourceSubtitle:
        "Użyj modelu chatu, sesji lub własnego modelu",
      mediatorCommitModelSourceChat: "Model chatu",
      mediatorCommitModelSourceSession: "Model sesji",
      mediatorCommitModelSourceCustom: "Własny model",
      chatBaseUrl: "Bazowy URL czatu",
      chatBaseUrlTitle: "Bazowy URL czatu",
      chatBaseUrlDescription:
        "Bazowy URL do endpointu chat completion kompatybilnego z OpenAI (zwykle kończy się na /v1).",
      chatApiKey: "Klucz API czatu",
      chatApiKeyTitle: "Klucz API czatu",
      chatApiKeyDescription:
        "Opcjonalny klucz API dla serwera chat (przechowywany zaszyfrowany). Zostaw puste, aby wyczyścić.",
      chatModel: "Model chat",
      chatModelSubtitle: "Szybki model używany do rozmowy głosowej",
      chatModelTitle: "Model chat",
      chatModelDescription:
        "Nazwa modelu wysyłana do serwera chat (pole kompatybilne z OpenAI).",
      modelCustomTitle: "Własny…",
      modelCustomSubtitle: "Wpisz ID modelu",
      commitModel: "Model commit",
      commitModelSubtitle: "Model używany do wygenerowania finalnej instrukcji",
      commitModelTitle: "Model commit",
      commitModelDescription:
        "Nazwa modelu wysyłana przy generowaniu finalnej wiadomości.",
      chatTemperature: "Temperatura czatu",
      chatTemperatureSubtitle: "Kontroluje losowość (0–2)",
      chatTemperatureTitle: "Temperatura czatu",
      chatTemperatureDescription: "Wpisz liczbę od 0 do 2.",
      chatTemperatureInvalid: "Wpisz liczbę od 0 do 2.",
      chatMaxTokens: "Maks. tokenów czatu",
      chatMaxTokensSubtitle: "Limit długości odpowiedzi (puste = domyślne)",
      chatMaxTokensTitle: "Maks. tokenów czatu",
      chatMaxTokensDescription:
        "Wpisz dodatnią liczbę całkowitą lub zostaw puste dla domyślnej.",
      chatMaxTokensPlaceholder: "Puste = domyślne",
      chatMaxTokensUnlimited: "Domyślne",
      chatMaxTokensInvalid: "Wpisz dodatnią liczbę lub zostaw puste.",
      sttBaseUrl: "Bazowy URL STT",
      sttBaseUrlTitle: "Bazowy URL STT",
      sttBaseUrlDescription:
        "Bazowy URL do endpointu transkrypcji kompatybilnego z OpenAI (zwykle kończy się na /v1).",
      sttApiKey: "Klucz API STT",
      sttApiKeyTitle: "Klucz API STT",
      sttApiKeyDescription:
        "Opcjonalny klucz API dla serwera STT (przechowywany zaszyfrowany). Zostaw puste, aby wyczyścić.",
      sttModel: "Model STT",
      sttModelSubtitle: "Nazwa modelu wysyłana w żądaniach transkrypcji",
      sttModelTitle: "Model STT",
      sttModelDescription:
        "Nazwa modelu wysyłana do serwera STT (pole kompatybilne z OpenAI).",
      deviceStt: "STT urządzenia (eksperymentalne)",
      deviceSttSubtitle:
        "Użyj rozpoznawania mowy na urządzeniu zamiast OpenAI-compat endpointu",
      sttProvider: "Dostawca STT",
      neuralStt: {
        title: "STT na urządzeniu",
        webFallbackSubtitle: "Działa tylko w aplikacji mobilnej. W przeglądarce głos korzysta z rozpoznawania mowy przeglądarki.",
      },
      ttsBaseUrl: "Bazowy URL TTS",
      ttsBaseUrlTitle: "Bazowy URL TTS",
      ttsBaseUrlDescription:
        "Bazowy URL do endpointu mowy kompatybilnego z OpenAI (zwykle kończy się na /v1).",
      ttsApiKey: "Klucz API TTS",
      ttsApiKeyTitle: "Klucz API TTS",
      ttsApiKeyDescription:
        "Opcjonalny klucz API dla serwera TTS (przechowywany zaszyfrowany). Zostaw puste, aby wyczyścić.",
      ttsModel: "Model TTS",
      ttsModelSubtitle: "Nazwa modelu wysyłana w żądaniach mowy",
      ttsModelTitle: "Model TTS",
      ttsModelDescription:
        "Nazwa modelu wysyłana do serwera TTS (pole kompatybilne z OpenAI).",
      ttsVoice: "Głos TTS",
      ttsVoiceSubtitle: "Nazwa/ID głosu wysyłana w żądaniach mowy",
      ttsVoiceTitle: "Głos TTS",
      ttsVoiceDescription:
        "Nazwa/ID głosu wysyłana do serwera TTS (pole kompatybilne z OpenAI).",
      ttsFormat: "Format TTS",
      ttsFormatSubtitle: "Format audio zwracany przez TTS",
      ttsFormatOptions: {
        mp3Subtitle: "Mniejszy plik, szeroka kompatybilność.",
        wavSubtitle: "Większy plik, bez kompresji.",
      },
      testTts: "Testuj TTS",
      testTtsSubtitle:
        "Odtwórz krótki przykład używając skonfigurowanego lokalnego TTS (na urządzeniu lub przez endpoint)",
      testTtsSample: "Cześć z Happier. To test Twojego lokalnego TTS.",
      testTtsMissingBaseUrl: "Najpierw ustaw bazowy URL TTS.",
      testTtsFailed:
        "TTS test failed. Check your base URL, API key, model, and voice.",
      deviceTts: "TTS urządzenia (eksperymentalne)",
      deviceTtsSubtitle:
        "Użyj syntezy mowy na urządzeniu zamiast OpenAI-compat endpointu",
      ttsProvider: "Dostawca TTS",
      ttsProviderSubtitle:
        "Wybierz TTS urządzenia, endpoint zgodny z OpenAI lub Kokoro (web/desktop)",

      autoSpeak: "Automatycznie odtwarzaj odpowiedzi",
      autoSpeakSubtitle:
        "Odtwarzaj następną odpowiedź asystenta po wysłaniu wiadomości głosowej",
      bargeIn: "Przerywanie",
      speaking: "Mówi…",
    },
    privacy: {
      title: "Prywatność",
      footer: "Dostawcy głosu otrzymują wybrany kontekst sesji.",
      shareSessionSummary: "Udostępniaj podsumowanie sesji",
      shareSessionSummarySubtitle:
        "Dołącz podsumowanie sesji do kontekstu głosowego",
      shareRecentMessages: "Udostępniaj ostatnie wiadomości",
      shareRecentMessagesSubtitle:
        "Dołącz ostatnie wiadomości do kontekstu głosowego",
      recentMessagesCount: "Liczba ostatnich wiadomości",
      recentMessagesCountSubtitle: "Ile ostatnich wiadomości dołączyć (0–50)",
      recentMessagesCountTitle: "Liczba ostatnich wiadomości",
      recentMessagesCountDescription: "Wpisz liczbę od 0 do 50.",
      recentMessagesCountInvalid: "Wpisz liczbę od 0 do 50.",
      shareToolNames: "Udostępniaj nazwy narzędzi",
      shareToolNamesSubtitle: "Dołącz nazwy/opisy narzędzi w kontekście głosowym",
      shareDeviceInventory: "Udostępniaj inwentarz urządzeń",
      shareDeviceInventorySubtitle:
        "Pozwól głosowi wyświetlać ostatnie workspace’y, maszyny i serwery",
      shareToolArgs: "Udostępniaj argumenty narzędzi",
      shareToolArgsSubtitle: "Dołącz argumenty narzędzi (może zawierać ścieżki lub sekrety)",
      sharePermissionRequests: "Udostępniaj prośby o uprawnienia",
      sharePermissionRequestsSubtitle: "Przekazuj prośby o uprawnienia do głosu",
      shareFilePaths: "Udostępniaj ścieżki plików",
      shareFilePathsSubtitle:
        "Dołącz lokalne ścieżki w kontekście głosowym (niezalecane)",
    },
    languageTitle: "Język",
    languageDescription:
      "Wybierz preferowany język dla interakcji z asystentem głosowym. To ustawienie synchronizuje się na wszystkich Twoich urządzeniach.",
    preferredLanguage: "Preferowany język",
    preferredLanguageSubtitle:
      "Język używany do odpowiedzi asystenta głosowego",
    language: {
      searchPlaceholder: "Wyszukaj języki...",
      title: "Języki",
      footer: ({ count }: { count: number }) =>
        `Dostępnych ${count} ${plural({ count, one: "język", few: "języki", many: "języków" })}`,
      autoDetect: "Automatyczne wykrywanie",
      autoDetectSubtitle: "Pozwól rozpoznawaniu zdecydować (zalecane).",
      customTitle: "Własne…",
      customSubtitle: "Wpisz znacznik języka BCP-47.",
      options: {
        english: "Angielski",
        englishUs: "Angielski (USA)",
        french: "Francuski",
        spanish: "Hiszpański",
      },
    },
  },

  settingsAccount: {
    // Account settings screen
    accountInformation: "Informacje o koncie",
    status: "Stan",
    statusActive: "Aktywny",
    statusNotAuthenticated: "Nie uwierzytelniony",
    anonymousId: "ID anonimowe",
    publicId: "ID publiczne",
    notAvailable: "Niedostępne",
    linkNewDevice: "Zeskanuj QR, aby połączyć nowe urządzenie",
    linkNewDeviceSubtitle: "Zeskanuj kod QR wyświetlony na nowym urządzeniu",
    profile: "Profil",
    name: "Nazwa",
    github: "GitHub",
    showGitHubOnProfile: "Pokaż w profilu",
    showProviderOnProfile: ({ provider }: { provider: string }) =>
      `Pokaż ${provider} w profilu`,
    tapToDisconnect: "Dotknij, aby rozłączyć",
    server: "Serwer",
    backup: "Kopia zapasowa",
    backupDescription:
      "Twój klucz tajny to jedyny sposób na odzyskanie konta. Zapisz go w bezpiecznym miejscu, takim jak menedżer haseł.",
    secretKey: "Klucz tajny",
    tapToReveal: "Dotknij, aby pokazać",
    tapToHide: "Dotknij, aby ukryć",
    secretKeyLabel: "KLUCZ TAJNY (DOTKNIJ, ABY SKOPIOWAĆ)",
    secretKeyCopied:
      "Klucz tajny skopiowany do schowka. Przechowuj go w bezpiecznym miejscu!",
    secretKeyCopyFailed: "Nie udało się skopiować klucza tajnego",
    privacy: "Prywatność",
    privacyDescription:
      "Analityka i raporty awarii są anonimowe i pomagają ulepszać aplikację. Możesz je tu wyłączyć w dowolnym momencie.",
    analytics: "Analityka",
    analyticsDisabled: "Dane nie są udostępniane",
    analyticsEnabled: "Anonimowe dane o użytkowaniu są udostępniane",
    crashReports: "Raporty awarii",
    crashReportsDisabled: "Raporty awarii nie są udostępniane",
    crashReportsEnabled: "Raporty awarii są udostępniane",
    dangerZone: "Strefa niebezpieczna",
    logout: "Wyloguj",
    signOutEverywhere: "Wyloguj wszędzie",
    signOutEverywhereSubtitle: "Wylogowuje wszystkie inne urządzenia i komputery. To urządzenie pozostaje zalogowane.",
    signOutEverywhereBody: "Wszystkie inne telefony, przeglądarki i komputery zostaną wylogowane i będą musiały zalogować się ponownie, także CLI Happier na tym komputerze. To urządzenie pozostaje zalogowane.\n\nJeśli Twoje konto ma klucz tajny, najpierw go zapisz: wylogowane urządzenia go zapominają. Każdy, kto ma klucz, nadal może się zalogować.",
    signOutEverywhereDone: "Wylogowano wszędzie indziej",
    signOutEverywhereDoneBody: "Tylko to urządzenie jest nadal zalogowane.",
    signOutEverywhereFailed: "Nie udało się potwierdzić wylogowania innych urządzeń. Sprawdź połączenie i spróbuj ponownie.",
    logoutSubtitle: "Wyloguj się i wyczyść dane lokalne",
    logoutConfirm:
      "Czy na pewno chcesz się wylogować? Upewnij się, że masz kopię zapasową klucza tajnego!",
    encryptionUpdateFailed: "Nie udało się zaktualizować ustawienia szyfrowania",
    requireE2ee: "Wymagaj szyfrowania end-to-end",
    requireE2eeDescription: "Odrzucaj ustawienia konta i sesje w postaci jawnej na tym urządzeniu i zsynchronizowanych demonach.",
    requireE2eeNeedsEncryptionTitle: "Najpierw włącz szyfrowanie",
    requireE2eeNeedsEncryptionDescription: "Włącz szyfrowanie end-to-end dla tego konta, zanim ustawisz je jako wymagane.",
    secretKeyMissing: "Brak klucza tajnego. Najpierw przywróć konto.",
    restoreRequiredTitle: "Wymagane przywrócenie",
    restoreRequiredBody:
      "To konto ma zaszyfrowaną historię. Aby ponownie włączyć szyfrowanie na tym urządzeniu, przywróć swój klucz tajny. Jeśli zgubiłeś klucz, możesz zresetować konto i zacząć od nowa (starej zaszyfrowanej historii nie da się odzyskać).",
  },

  settingsLanguage: {
    // Language settings screen
    title: "Język",
    description:
      "Wybierz preferowany język interfejsu aplikacji. To ustawienie zostanie zsynchronizowane na wszystkich Twoich urządzeniach.",
    currentLanguage: "Aktualny język",
    automatic: "Automatycznie",
    automaticSubtitle: "Wykrywaj na podstawie ustawień urządzenia",
    needsRestart: "Język zmieniony",
    needsRestartMessage:
      "Aplikacja musi zostać uruchomiona ponownie, aby zastosować nowe ustawienia języka.",
    restartNow: "Uruchom ponownie",
  },

  updates: {
    title: "Aktualizacje",
    thisAppTitle: "Happier",
    happierCliTitle: "Happier CLI",
    sections: {
      thisApp: "Ta aplikacja",
      thisComputer: "Ten komputer",
      machine: "Maszyna",
    },
    offline: "Offline",
    pill: {
      updates: ({ count }: { count: number }) => plural({ count, one: "aktualizacja", few: "aktualizacje", many: "aktualizacji" }),
      running: "Aktualizowanie…",
      ready: "Uruchom ponownie, aby zaktualizować",
      failed: "Aktualizacja nie została ukończona",
      required: "Wymagana aktualizacja",
      completed: "Zaktualizowano",
    },
    a11y: {
      pillAvailable: ({ count }: { count: number }) => `Aktualizacje, dostępne: ${count}`,
      pillRunning: "Aktualizacje, trwa aktualizowanie",
      pillReady: "Aktualizacje, uruchom ponownie, aby dokończyć",
      pillFailed: "Aktualizacje, jedna z aktualizacji nie została ukończona",
      pillRequired: "Aktualizacje, wymagana aktualizacja",
      pillCompleted: "Aktualizacje, zakończono",
      rowOn: ({ title, where }: { title: string; where: string }) => `${title} na ${where}`,
      actionOn: ({ action, title, where }: { action: string; title: string; where: string }) => `${action} ${title} na ${where}`,
      progress: ({ percent }: { percent: number }) => `${percent} procent`,
    },
    summary: {
      checking: "Sprawdzanie aktualizacji…",
      available: ({ count }: { count: number }) => plural({ count, one: `${count} dostępna aktualizacja`, few: `${count} dostępne aktualizacje`, many: `${count} dostępnych aktualizacji` }),
      updatingBatch: ({ done, total }: { done: number; total: number }) => `Aktualizowanie ${Math.min(done + 1, total)} z ${total}…`,
      updating: "Aktualizowanie…",
      keepWorking: "Możesz dalej pracować.",
      ready: "Uruchom ponownie, aby dokończyć aktualizację Happier",
      failedCount: ({ count }: { count: number }) => plural({ count, one: `${count} aktualizacja nie została ukończona`, few: `${count} aktualizacje nie zostały ukończone`, many: `${count} aktualizacji nie zostało ukończonych` }),
      notCheckedYet: "Jeszcze nie sprawdzono",
      required: "Wymagana jest aktualizacja",
      upToDate: "Wszystko jest aktualne",
      unknown: "Nie udało się sprawdzić niektórych wersji",
      unchecked: "Brak znanych aktualizacji",
      uncheckedMeta: "Niektóre narzędzia nie zostały jeszcze sprawdzone.",
      offline: "Niektóre maszyny są offline",
      checkedAt: ({ time }: { time: string }) => `Ostatnio sprawdzono: ${time}`,
      upToDateDescription: "Happier, jego wiersz poleceń i Twoi agenci są aktualni.",
      unknownDescription: "Niektóre informacje o aktualizacjach są niedostępne lub pochodzą z pamięci podręcznej. Szczegóły są w odpowiednich wierszach.",
      offlineDescription: "Wszystko, co osiągalne, jest aktualne. Maszyny offline sprawdzimy, gdy wrócą.",
    },
    settingsSubtitle: {
      upToDate: "Aktualne",
      available: ({ count }: { count: number }) => plural({ count, one: `${count} dostępna aktualizacja`, few: `${count} dostępne aktualizacje`, many: `${count} dostępnych aktualizacji` }),
      running: "Aktualizowanie…",
      ready: "Uruchom ponownie, aby dokończyć aktualizację",
      required: "Wymagana jest aktualizacja",
      failed: "Jedna z aktualizacji nie została ukończona",
      unknown: "Nie udało się sprawdzić wszystkich aktualizacji",
      unchecked: "Niektóre narzędzia nie zostały sprawdzone",
      offline: "Niektóre maszyny są offline",
      checking: "Sprawdzanie aktualizacji…",
    },
    action: {
      update: "Aktualizuj",
      updateAll: "Aktualizuj wszystko",
      restart: "Uruchom ponownie, aby zaktualizować",
      reload: "Odśwież",
      storeIos: "Aktualizuj w App Store",
      storeAndroid: "Aktualizuj w Google Play",
      checkNow: "Sprawdź aktualizacje",
      stopAfterThis: "Zatrzymaj po tej",
      skipVersion: "Pomiń tę wersję",
      openUpdates: "Otwórz Aktualizacje",
      whatsNew: "Co nowego",
      viewLog: "Pokaż dziennik",
    },
    row: {
      versionChange: ({ from, to }: { from: string; to: string }) => `${from} → ${to}`,
      upToDateVersion: ({ version }: { version: string }) => `Aktualne · ${version}`,
      available: ({ version }: { version: string }) => `Dostępna wersja ${version}`,
      downloading: ({ version }: { version: string }) => `Pobieranie ${version}`,
      downloadingUpdate: "Pobieranie aktualizacji",
      updatingTo: ({ version }: { version: string }) => `Aktualizowanie do ${version}…`,
      updating: "Aktualizowanie…",
      restarting: "Ponowne uruchamianie…",
      restartingService: "Ponowne uruchamianie usługi w tle…",
      readyVersion: ({ version }: { version: string }) => `Wersja ${version} jest gotowa`,
      cliRestartRequired: ({ version }: { version: string }) => `Wersja ${version} jest zainstalowana. Uruchom ponownie usługę działającą w tle na tej maszynie, aby dokończyć aktualizację.`,
      ready: "Aktualizacja gotowa",
      webNewBuild: "Nowsza wersja Happier jest gotowa",
      requiredApp: "Ta wersja nie jest już obsługiwana. Zaktualizuj, aby dalej korzystać z Happier.",
      appCheckFailed: "Nie udało się sprawdzić, czy jest nowsza wersja.",
      appDownloadFailed: "Pobieranie nie zostało ukończone.",
      appInstallFailed: "Nie udało się zainstalować aktualizacji.",
      cachedRelease: "Informacje o wydaniu z pamięci podręcznej; nie są tutaj odświeżane",
      cachedReleaseChannel: ({ channel }: { channel: string }) => `Informacje o wydaniu ${channel} z pamięci podręcznej; nie są tutaj odświeżane`,
      manualUpdateInterruptsSessions: "Zaktualizuj na tym komputerze. Usługi mogą zostać zatrzymane, a aktywne sesje zakończone.",
      latestUnknown: "Nie udało się sprawdzić, czy jest nowsza wersja",
      rolledBack: ({ kept, target }: { kept: string; target: string }) => `Wersja ${target} nie uruchomiła się na tej maszynie, więc nadal działa ${kept}.`,
      installedByYou: "Zainstalowane przez Ciebie",
      updateItYourWay: "Zaktualizuj tak samo, jak przy instalacji.",
      offline: "Nie można aktualizować offline",
      skipped: ({ version }: { version: string }) => `Pominięto ${version}`,
      checking: "Sprawdzanie…",
      failedGeneric: "Aktualizacja nie została ukończona. Spróbuj ponownie.",
      remoteUnsupported: "Ta maszyna nie może zdalnie zaktualizować swojego wiersza poleceń. Zaktualizuj go bezpośrednio na maszynie.",
      archiveExpandedByteLimit: "Pobrane środowisko przekracza limit rozmiaru po rozpakowaniu.",
      updateNotVerified: "Aktualizacja się wykonała, ale wersja się nie zmieniła.",
      rolledBackLocal: "Aktualizacja się nie uruchomiła, więc ten komputer wrócił do poprzedniej wersji.",
      smokeFailed: "Nowa wersja nie zadziałała na tym komputerze, więc nic się nie zmieniło.",
      waitingReconnect: "Zainstalowano, czekam na ponowne połączenie tej maszyny",
      couldNotStart: ({ message }: { message: string }) => `Nie udało się uruchomić aktualizacji: ${message}`,
      restartsService: 'Uruchamia ponownie usługę w tle; sesje połączą się ponownie.',
      alreadyCurrent: 'Już aktualne',
      anotherUpdateRunning: 'Na tej maszynie trwa inna aktualizacja. Spróbuj ponownie, gdy się zakończy.',
      outcomeUnknown: 'Nie udało się potwierdzić, że aktualizacja się rozpoczęła. Spróbuj ponownie, aby to sprawdzić.',
      othersUpToDate: ({ count }: { count: number }) => plural({ count, one: `Jeszcze ${count} element jest aktualny`, few: `Jeszcze ${count} elementy są aktualne`, many: `Jeszcze ${count} elementów jest aktualnych` }),
      waitingOffline: ({ count }: { count: number }) => plural({ count, one: `${count} aktualizacja czeka, aż maszyna wróci do sieci`, few: `${count} aktualizacje czekają, aż maszyna wróci do sieci`, many: `${count} aktualizacji czeka, aż maszyna wróci do sieci` }),
    },
    footer: "Aktualizacje instalują się na każdej maszynie osobno. Po aktualizacji wiersza poleceń Happier uruchamia ponownie usługę w tle na tej maszynie.",
    tray: {
      available: ({ count }: { count: number }) => `Dostępne aktualizacje (${count})…`,
      running: "Aktualizowanie…",
      ready: "Uruchom ponownie, aby zaktualizować Happier",
      required: "Wymagana aktualizacja…",
      failed: "Jedna z aktualizacji nie została ukończona…",
    },
  },

  changelog: {
    // Used by the changelog screen
    version: ({ version }: { version: number }) => `Wersja ${version}`,
    noEntriesAvailable: "Brak dostępnych wpisów dziennika zmian.",
  },

  releaseNotes: {
    viewFullChangelog: "Zobacz pełne informacje o wydaniu",
    mediaUnavailable: "Media niedostępne",
    storyDeck: {
      dragToDismiss: "Przeciągnij, aby zamknąć",
      letsGo: "Zaczynajmy!",
      slideAnnouncement: ({ title, current, total }: { title: string; current: number; total: number }) => `${title} - ${current} / ${total}`,
    },
    defaultTitle: "Co nowego",
    onboardingShowcase: {
                "title": "Witamy w Happier",
                "subtitle": "Twoi agenci AI wszędzie tam, gdzie pracujesz.",
                "cards": {
                    "welcome": {
                        "title": "Witamy w Happier",
                        "everywhereTitle": "Twoi agenci AI wszędzie tam, gdzie pracujesz",
                        "everywhereBody": "Claude Code, Codex, OpenCode, Pi i wiele więcej: na telefonie, tablecie, w przeglądarce albo na desktopie.",
                        "cockpitTitle": "Twój mobilny kokpit",
                        "cockpitBody": "Czat, pliki, Git, edytor, terminal. Wszystko, czego potrzebujesz, żeby budować i wysyłać kolejny projekt, pod ręką.",
                        "existingTitle": "Istniejące sesje, już dostępne",
                        "existingBody": "Każdą sesję Claude, Codex albo OpenCode uruchomioną na Twojej maszynie możesz otworzyć w Happier na żywo.",
                        "voiceTitle": "Asystent głosowy do wspólnego myślenia",
                        "voiceBody": "Zapytaj, co robią Twoi agenci, zatwierdzaj prośby o uprawnienia i wysyłaj wiadomości. Bez użycia rąk.",
                        "reviewTitle": "Przeglądaj diffy i zostawiaj komentarze",
                        "reviewBody": "Oznacz konkretne linie w plikach albo diffach, wybierz notatki do wysłania i przekaż je prosto agentowi.",
                        "subagentsTitle": "Subagenci między providerami",
                        "subagentsBody": "Uruchamiaj subagentów Codex z sesji Claude. Dziel pracę między agentów. Przekazuj wiadomości między sesjami.",
                        "tuisTitle": "Używaj swoich ulubionych TUI",
                        "tuisBody": "Uruchamiaj Claude Code, Codex albo OpenCode w ich natywnym terminalowym UI. Happier przechwytuje je i synchronizuje na wszystkie urządzenia.",
                        "inboxTitle": "Jedna skrzynka. Każda sesja.",
                        "inboxBody": "Wszystkie oczekujące zatwierdzenia, prośby o uprawnienia i sesje gotowe do przejrzenia, ze wszystkich maszyn, w jednym miejscu.",
                        "mcpTitle": "Jedna konfiguracja MCP. Każdy provider.",
                        "mcpBody": "Zdefiniuj serwery MCP raz. Działają we wszystkich backendach, także u providerów bez natywnego wsparcia MCP.",
                        "controlTitle": "Kolejkuj, steruj, fork, rollback",
                        "controlBody": "Kolejkuj wiadomości, gdy agent jest zajęty. Steruj trwającą turą. Forkuj z dowolnej wiadomości. Cofnij, gdy trzeba.",
                        "automationsTitle": "Automatyzacje",
                        "automationsBody": "Planuj cykliczne sesje agentów do monitorowania PR-ów, sprawdzania issue albo regularnego wykonywania dowolnych zadań.",
                        "accountsTitle": "Wiele kont i śledzenie limitów",
                        "accountsBody": "Połącz wiele kont Claude albo OpenAI: prywatne, służbowe, zespołowe. Monitoruj użycie każdego bezpośrednio w aplikacji.",
                        "promptsTitle": "Prompty, skills i profile",
                        "promptsBody": "Prompty wielokrotnego użytku, pakiety skills i profile backendów, synchronizowane między każdą sesją i urządzeniem.",
                        "privacyTitle": "Open-source. Szyfrowanie end-to-end. Self-hosting.",
                        "privacyBody": "Twoje sesje pozostają prywatne. Kod jest otwarty. Uruchom własny serwer jedną komendą.",
                        "petsTitle": "Poznaj Pets",
                        "petsBody": "Mały towarzysz na długie sesje. Przydatny? Może. Uroczy? Zdecydowanie."
                    },
                    "anywhere": {
                        "title": "Zacznij gdziekolwiek. Kontynuuj wszędzie.",
                        "wideTitle": "Zacznij gdziekolwiek.\nKontynuuj wszędzie.",
                        "body": "Uruchom sesję z dowolnego miejsca. Śledź ją na żywo, wysyłaj wiadomości i zatwierdzaj uprawnienia z telefonu, przeglądarki albo desktopu.",
                        "alt": "Abstrakcyjny obraz zastępczy dla sesji agentów między urządzeniami."
                    },
                    "terminalTuis": {
                        "title": "Kochasz terminal? My też!",
                        "wideTitle": "Kochasz terminal?\nMy też!",
                        "body": "Uruchamiaj Claude Code, Codex albo OpenCode w ich natywnym terminalowym UI. Śledź, wysyłaj wiadomości i zatwierdzaj uprawnienia z telefonu.",
                        "alt": "Abstrakcyjny obraz zastępczy dla synchronizacji terminalowego TUI."
                    },
                    "cockpit": {
                        "title": "Wszystko, czego potrzebujesz. Jednym stuknięciem.",
                        "wideTitle": "Wszystko, czego potrzebujesz.\nJednym stuknięciem",
                        "body": "Czat, pliki, Git, edytor, terminal. Rozmawiaj z agentem, przeglądaj i edytuj pliki, sprawdzaj diffy, zarządzaj gałęziami Git, otwieraj PR-y i terminal na żywo.",
                        "alt": "Abstrakcyjny obraz zastępczy dla mobilnego kokpitu."
                    },
                    "existingSessions": {
                        "title": "Istniejące sesje Claude, Codex, OpenCode? Już są.",
                        "body": "Przeglądaj dowolne sesje Claude, Codex albo OpenCode, aktualnie uruchomione lub nie.",
                        "alt": "Abstrakcyjny obraz zastępczy dla istniejących sesji providerów."
                    },
                    "voiceAssistant": {
                        "title": "Kolega, z którym możesz porozmawiać",
                        "wideTitle": "Asystent głosowy: kolega, z którym możesz porozmawiać",
                        "body": "Asystent głosowy monitoruje wszystkie uruchomione sesje. Omawiaj kolejne zmiany, zatwierdzaj uprawnienia i rób znacznie więcej bez użycia rąk.",
                        "alt": "Abstrakcyjny obraz zastępczy dla asystenta głosowego."
                    },
                    "reviewComments": {
                        "title": "Przeglądaj kod i zostawiaj komentarze",
                        "body": "Przeglądaj zmiany i diffy agenta. Oznacz dokładne linie, którymi chcesz się zająć. Wyślij je do agenta w bieżącej sesji albo nowej.",
                        "alt": "Abstrakcyjny obraz zastępczy dla komentarzy przeglądu."
                    },
                    "subagents": {
                        "title": "Jedna sesja, subagenci wielu providerów",
                        "body": "Uruchamiaj Codex, Claude albo innych subagentów w dowolnej sesji. Wykorzystaj moc każdego z nich i pozwól im pracować razem w tej samej sesji.",
                        "alt": "Abstrakcyjny obraz zastępczy dla subagentów między providerami."
                    },
                    "inbox": {
                        "title": "Nigdy więcej nie zgub wątku",
                        "body": "Masz 10 sesji naraz i tracisz z oczu, co wymaga Twojej uwagi? Skrzynka pokazuje całą aktywność ze wszystkich sesji i maszyn.",
                        "alt": "Abstrakcyjny obraz zastępczy dla globalnej skrzynki."
                    },
                    "mcp": {
                        "title": "Jedna konfiguracja. Każdy provider.",
                        "wideTitle": "Jedna konfiguracja.\nKażdy provider.",
                        "body": "Zdefiniuj MCP raz w Happier, a zadziałają we wszystkich backendach, nawet tych bez natywnego wsparcia MCP. Zarządzaj skills, promptami i nie tylko!",
                        "alt": "Abstrakcyjny obraz zastępczy dla współdzielonej konfiguracji MCP."
                    },
                    "queue": {
                        "title": "Kolejkuj, steruj, fork, rollback",
                        "body": "Kolejkuj wiadomości, gdy agent jest zajęty. Steruj trwającą sesją. Forkuj z dowolnej wiadomości. Cofnij, jeśli coś pójdzie nie tak.",
                        "alt": "Abstrakcyjny obraz zastępczy dla narzędzi kontroli sesji."
                    },
                    "automations": {
                        "title": "Twój agent, według harmonogramu",
                        "body": "Planuj cykliczne sesje do monitorowania pull requestów, sprawdzania issue albo regularnego wykonywania dowolnych zadań.",
                        "alt": "Abstrakcyjny obraz zastępczy dla zaplanowanych automatyzacji agentów."
                    },
                    "accounts": {
                        "title": "Wiele kont i śledzenie limitów",
                        "body": "Połącz wiele kont OpenAI albo Claude. Monitoruj użycie i limity każdego bezpośrednio w aplikacji.",
                        "alt": "Abstrakcyjny obraz zastępczy dla połączonych kont i limitów."
                    },
                    "privacy": {
                        "title": "Open-source. Szyfrowanie end-to-end.",
                        "wideTitle": "Open-source.\nSzyfrowanie end-to-end.",
                        "body": "Twój kod, prompty i treść sesji są szyfrowane na urządzeniu, zanim trafią na jakikolwiek serwer. Prywatne z założenia. Otwarte domyślnie.",
                        "alt": "Abstrakcyjny obraz zastępczy dla prywatności i self-hostingu."
                    },
                    "pets": {
                        "title": "Nigdy nie czuj się sam. Poznaj Pets.",
                        "wideTitle": "Nigdy nie czuj się sam.\nPoznaj Pets.",
                        "body": "Mały towarzysz, który pomaga trzymać rytm między sesjami. Przydatny? Może. Uroczy? Zdecydowanie.",
                        "alt": "Abstrakcyjny obraz zastępczy dla Pets."
                    }
                }
            },
  },

  terminal: {
    // Used by terminal connection screens
    webBrowserRequired: "Wymagana przeglądarka internetowa",
    webBrowserRequiredDescription:
      "Linki połączenia terminala można otwierać tylko w przeglądarce internetowej ze względów bezpieczeństwa. Użyj skanera kodów QR lub otwórz ten link na komputerze.",
    processingConnection: "Przetwarzanie połączenia...",
    invalidConnectionLink: "Nieprawidłowy link połączenia",
    invalidConnectionLinkDescription:
      "Link połączenia jest nieprawidłowy lub go brakuje. Sprawdź URL i spróbuj ponownie.",
    connectTerminal: "Połącz terminal",
    terminalRequestDescription:
      "Terminal żąda połączenia z Twoim kontem Happier Coder. Pozwoli to terminalowi bezpiecznie wysyłać i odbierać wiadomości.",
    connectionDetails: "Szczegóły połączenia",
    publicKey: "Klucz publiczny",
    encryption: "Szyfrowanie",
    endToEndEncrypted: "Szyfrowanie end-to-end",
    acceptConnection: "Akceptuj połączenie",
    connecting: "Łączenie...",
    reject: "Odrzuć",
    security: "Bezpieczeństwo",
    securityFooter:
      "Ten link połączenia został bezpiecznie przetworzony w Twojej przeglądarce i nigdy nie został wysłany na żaden serwer. Twoje prywatne dane pozostaną bezpieczne i tylko Ty możesz odszyfrować wiadomości.",
    securityFooterDevice:
      "To połączenie zostało bezpiecznie przetworzone na Twoim urządzeniu i nigdy nie zostało wysłane na żaden serwer. Twoje prywatne dane pozostaną bezpieczne i tylko Ty możesz odszyfrować wiadomości.",
    clientSideProcessing: "Przetwarzanie po stronie klienta",
    linkProcessedLocally: "Link przetworzony lokalnie w przeglądarce",
    linkProcessedOnDevice: "Link przetworzony lokalnie na urządzeniu",
    switchServerToConnectTerminal: ({ serverUrl }: { serverUrl: string }) =>
      `To połączenie dotyczy ${serverUrl}. Przełączyć serwer i kontynuować?`,
  },

  terminalEmbedded: {
    dockMenuA11y: "Dokuj terminal",
    settings: {
      locationTitle: "Lokalizacja wbudowanego terminala",
    },
    quickKeys: {
      esc: "ESC",
      tab: "TAB",
      ctrlC: "Ctrl + C",
      ctrlD: "Ctrl + D",
      enter: "Enter ↵",
    },
    location: {
      sidebar: "Panel boczny",
      details: "Panel szczegółów",
      bottom: "Panel dolny",
    },
    errors: {
      missingMachineTarget: "Ta sesja nie ma ustawionego celu maszyny.",
      rpcTargetUnavailable: "RPC maszyny jest niedostępne dla tej maszyny.",
      machineUnreachable: "Nie można połączyć się z maszyną.",
      disabled: "Obsługa terminala jest wyłączona w konfiguracji demona. Włącz ją i uruchom ponownie demona.",
      disabledLocally: "Wbudowany terminal jest wyłączony w tej aplikacji. Jeśli opcja jest dostępna, włącz go w Ustawienia → Funkcje.",
      disabledOnServer: "Wbudowany terminal jest niedostępny na tym serwerze. Poproś administratora serwera o sprawdzenie, czy jest obsługiwany i włączony.",
      disabledUnavailable: "Wbudowany terminal nie jest tutaj dostępny.",
      notFound: "Nie znaleziono sesji terminala. Spróbuj uruchomić ponownie.",
      cwdDenied: "Demon nie ma uprawnień do użycia tego katalogu roboczego.",
      spawnFailed: "Nie udało się uruchomić procesu terminala.",
      invalidRequest: "Nieprawidłowe żądanie terminala.",
      busy: "Terminal jest zajęty. Spróbuj ponownie.",
    },
  },

  modals: {
    // Used across connect flows and settings
    authenticateTerminal: "Uwierzytelnij terminal",
    pasteUrlFromTerminal: "Wklej URL uwierzytelnienia z terminala",
    deviceLinkedSuccessfully: "Urządzenie połączone pomyślnie",
    terminalConnectedSuccessfully: "Terminal połączony pomyślnie",
    terminalAlreadyConnected: "Połączenie zostało już użyte",
    terminalConnectionAlreadyUsedDescription: "Ten link połączenia został już użyty przez inne urządzenie. Aby połączyć wiele urządzeń z tym samym terminalem, wyloguj się i zaloguj na to samo konto na wszystkich urządzeniach.",
    authRequestExpired: "Połączenie wygasło",
    authRequestExpiredDescription: "Ten link połączenia wygasł. Wygeneruj nowy link ze swojego terminala.",
    pleaseSignInFirst: "Najpierw zaloguj się (lub utwórz konto).",
    invalidAuthUrl: "Nieprawidłowy URL uwierzytelnienia",
    microphoneAccessRequiredTitle: "Wymagany dostęp do mikrofonu",
    microphoneAccessRequiredRequestPermission:
      "Happier potrzebuje dostępu do mikrofonu do czatu głosowego. Udziel zgody, gdy pojawi się prośba.",
    microphoneAccessRequiredEnableInSettings:
      "Happier potrzebuje dostępu do mikrofonu do czatu głosowego. Włącz dostęp do mikrofonu w ustawieniach urządzenia.",
    microphoneAccessRequiredBrowserInstructions:
      "Zezwól na dostęp do mikrofonu w ustawieniach przeglądarki. Być może musisz kliknąć ikonę kłódki na pasku adresu i włączyć uprawnienie mikrofonu dla tej witryny.",
    openSettings: "Otwórz ustawienia",
    developerMode: "Tryb deweloperski",
    developerModeEnabled: "Tryb deweloperski włączony",
    developerModeDisabled: "Tryb deweloperski wyłączony",
    disconnectGithub: "Rozłącz GitHub",
    disconnectGithubConfirm:
      "Rozłączenie wyłączy Przyjaciół i udostępnianie przyjaciołom do czasu ponownego połączenia.",
    disconnectService: ({ service }: { service: string }) =>
      `Rozłącz ${service}`,
    disconnectServiceConfirm: ({ service }: { service: string }) =>
      `Czy na pewno chcesz rozłączyć ${service} ze swojego konta?`,
    disconnect: "Rozłącz",
    failedToConnectTerminal: "Nie udało się połączyć terminala",
    cameraPermissionsRequiredToConnectTerminal:
      "Uprawnienia do kamery są wymagane do połączenia terminala",
    failedToLinkDevice: "Nie udało się połączyć urządzenia",
    deviceLinkRequestNotFound: "Na tym przekaźniku nie znaleziono oczekującej prośby o połączenie urządzeń. Sprawdź, czy oba urządzenia używają tego samego przekaźnika, a następnie wygeneruj nowy kod QR.",
    cameraPermissionsRequiredToScanQr:
      "Uprawnienia do kamery są wymagane do skanowania kodów QR",
    qrScannerUnavailable:
      "Nie można otworzyć skanera QR. Spróbuj ponownie lub wpisz URL ręcznie.",
  },

    navigation: {
        sessionDocumentTitle: ({ name }: { name: string }) => `Happier - ${name}`,
      // Navigation titles and screen headers
      connectTerminal: "Połącz terminal",
      linkNewDevice: "Połącz nowe urządzenie",
      restoreWithSecretKey: "Przywróć kluczem tajnym",
      whatsNew: "Co nowego",
      friends: "Przyjaciele",
      automations: "Automatyzacje",
      automation: "Automatyzacja",
      newAutomation: "Nowa automatyzacja",
      sourceControl: "Kontrola wersji",
      developerTools: "Narzędzia deweloperskie",
      listComponentsDemo: "Demo komponentów listy",
      typography: "Typografia",
      colors: "Kolory",
      toolViewsDemo: "Demo widoków narzędzi",
      maskedProgress: "Maskowany postęp",
      shimmerViewDemo: "Demo efektu migotania",
      multiTextInput: "Wieloliniowe pole tekstowe",
      connectClaude: "Połącz z Claude",
      zenNewTask: "Nowe zadanie",
      zenTaskDetails: "Szczegóły zadania",
    },

  welcome: {
    // Main welcome screen for unauthenticated users
    title: "Mobilny klient Codex i Claude Code",
    subtitle:
      "Domyślnie szyfrowane end-to-end, z przywracaniem konta na innych Twoich urządzeniach.",
    createAccount: "Utwórz konto",
    chooseEncryptionTitle: "Wybierz szyfrowanie",
    chooseEncryptionBody: "Ten serwer obsługuje konta szyfrowane i nieszyfrowane. Wybierz, jak chcesz przechowywać dane konta.",
    chooseEncryptionEncrypted: "Kontynuuj z szyfrowaniem end‑to‑end",
    chooseEncryptionPlain: "Kontynuuj bez szyfrowania",
    signUpWithProvider: ({ provider }: { provider: string }) =>
      `Kontynuuj z ${provider}`,
    signInWithCertificate: "Zaloguj się certyfikatem",
    linkOrRestoreAccount: "Połącz lub przywróć konto",
    loginWithMobileApp: "Zaloguj się przez aplikację mobilną",
    serverUnavailableTitle: "Nie można połączyć się z Relay",
    serverUnavailableBody: ({ serverUrl }: { serverUrl: string }) =>
      `Nie możemy połączyć się z ${serverUrl}. Spróbuj ponownie lub wybierz inny Relay, aby kontynuować.`,
    serverIncompatibleTitle: "Relay nie jest obsługiwany",
    serverIncompatibleBody: ({ serverUrl }: { serverUrl: string }) =>
      `Relay pod adresem ${serverUrl} zwrócił nieoczekiwaną odpowiedź. Zaktualizuj ten Relay lub wybierz inny Relay, aby kontynuować.`,

    // Unified onboarding redesign — BrandPanel (left pane / mobile hero)
    brandTaglineLine1: "Zacznij gdziekolwiek.",
    brandTaglineLine2: "Kontynuuj wszędzie.",
    brandSubTagline: "Jedno centrum kontroli dla każdego agenta kodującego — na każdym urządzeniu, które posiadasz.",
    brandTrustStrip: "SZYFROWANIE END-TO-END · OTWARTE ŹRÓDŁA · SELF-HOSTING",
    providerMarkRowAccessibilityLabel: "Obsługiwane agenty kodujące AI",

    // Unified onboarding redesign — welcome decision (right pane)
    welcomeQuestionTitle: "Witaj.",
    welcomeQuestionSubtitle: "Jesteś tu pierwszy raz?",
    welcomeQuestionBody: "Happier to centrum kontroli twoich agentów kodujących AI. E-mail nie jest potrzebny. Twoje konto to klucz prywatny generowany na tym urządzeniu.",

    welcomePrimaryButton: "Pierwszy raz tutaj — zaczynajmy",
    welcomePrimarySubtitle: "Jedno dotknięcie. Bez formularzy. Twój klucz zostaje tutaj.",

    welcomeSecondaryButton: "Zaloguj się — używam już Happier",
    welcomeSecondarySubtitle: "Zeskanuj kod QR albo wpisz swój tajny klucz",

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
    welcomeReturningTitle1: "Witaj z powrotem.",
    welcomeReturningTitle2: "Miło Cię widzieć.",
    welcomeReturningTitle3: "Dobrze, że jesteś.",
    welcomeReturningTitle4: "Witaj w domu.",
    welcomeReturningSubtitle1: "Wróćmy do pracy.",
    welcomeReturningSubtitle2: "Gotowy, by zacząć?",
    welcomeReturningSubtitle3: "Co dziś tworzymy?",

    // Returning-user buttons. For returning users we invert the visual
    // hierarchy: Login becomes the filled primary action (probability of
    // intent is high), Start fresh becomes the bordered secondary action.
    // "I already use Happier" is dropped from the login button title for
    // returning users because — they obviously do already use Happier.
    welcomeReturningLoginButton: "Zaloguj się — wróćmy do pracy",
    welcomeReturningStartFreshButton: "Zacznij od nowa — utwórz nowe konto",
    welcomeReturningStartFreshSubtitle: "Wygeneruj nowy klucz na tym urządzeniu.",

    // Welcome step footer links
    welcomeFooterRelay: "Self-hosting?",
    welcomeFooterRelayAction: "Użyj własnego Relay",
    // Shown in place of welcomeFooterRelay when the active server is a
    // custom (non-Happier-Cloud) relay. The action below the label is the
    // relay's host (optionally with :port) followed by a small pencil
    // icon so the user can tap to edit. Long hostnames are truncated with
    // a tail-ellipsis to avoid colliding with the right-side Docs group.
    welcomeFooterRelayActiveLabel: "Twój relay:",
    welcomeFooterRelayEditAccessibility: "Zmień relay",
    welcomeFooterDocs: "Potrzebujesz pomocy?",
    welcomeFooterDocsAction: "Dokumentacja",
    welcomeFooterGithubLabel: "Repozytorium GitHub",
    welcomeFooterDiscordLabel: "Społeczność Discord",

    // Mobile brand hero CTA
    brandHeroGetStarted: "Zacznij",
  },

      sessionGettingStarted: {

          title: {

              connectMachine: 'Skonfiguruj ten komputer',

              startDaemon: 'Połącz ponownie ten komputer',

              createSession: 'Utwórz sesję',

              selectSession: 'Wybierz sesję',

              loading: 'Ładowanie…',

          },
        cliFollowUpTitle: 'Alternatywa w terminalu (opcjonalnie)',
        manualDisclosure: {
            show: 'Pokaż ręczne kroki terminala',
            hide: 'Ukryj ręczne kroki terminala',
        },

          subtitle: {

              connectMachine: ({ targetLabel }: { targetLabel: string }) =>

                  `Użyj desktopowego procesu konfiguracji, aby połączyć ten komputer z ${targetLabel}. Otwórz ręczne kroki tylko jeśli wolisz ścieżkę terminalową.`,

              startDaemon: ({ targetLabel }: { targetLabel: string }) =>

                  `Użyj desktopowego procesu konfiguracji, aby ponownie połączyć usługę w tle dla ${targetLabel}. Otwórz ręczne kroki tylko jeśli jesteś już na tym komputerze.`,
              connectMachineElsewhere: ({ targetLabel }: { targetLabel: string }) => `Otwórz Happier na komputerze, który chcesz połączyć z ${targetLabel}, albo wykonaj na nim poniższe kroki w terminalu.`,
              startDaemonElsewhere: ({ targetLabel }: { targetLabel: string }) => `Otwórz Happier na tamtym komputerze, aby ponownie połączyć jego usługę w tle z ${targetLabel}, albo wykonaj na nim poniższe kroki w terminalu.`,

              createSession: 'Rozpocznij nową sesję przyciskiem + albo z terminala.',

              selectSession: 'Wybierz sesję z paska bocznego, aby zobaczyć ją tutaj.',

              loading: 'Pobieranie maszyn i sesji…',

          },

          steps: {

              openSetup: {

                  title: 'Użyj desktopowego procesu konfiguracji',

                  description: 'To zalecana ścieżka. Konfiguruje Relay, instaluje usługę w tle i resztę konfiguracji zostawia w aplikacji.',

              },

              startDaemonOpenSetup: {

                  description: 'Użyj desktopowego procesu konfiguracji, aby ponownie połączyć lub naprawić usługę w tle na tym komputerze, zanim przejdziesz do poleceń terminala.',

              },

              installCli: {

                  title: 'Zainstaluj CLI',

                  description: 'Uruchom to raz na maszynie, którą chcesz połączyć.',

                  copyLabel: 'Polecenie instalacji',

              },

              serverSetup: {

                  title: 'Ustaw aktywny Relay',

                  description: 'Jednorazowo, aby kolejne polecenia trafiały do właściwego Relay.',

                  copyLabel: 'Konfiguracja Relay',

              },

              authLogin: {

                  title: 'Zaloguj się',

                  description: 'Wyświetla kod QR / link do połączenia terminala z kontem.',

                  copyLabel: 'Logowanie auth',

              },

              daemonInstall: {

                  title: 'Zainstaluj usługę w tle (zalecane)',

                  description: 'Utrzymuje Happier w tle, gotowe do zdalnych uruchomień.',

                  copyLabel: 'Instalacja demona',

              },

              startDaemonInstall: {

                  description: 'Instaluje zawsze włączoną usługę użytkownika i ją uruchamia.',

              },

              daemonStart: {

                  title: 'Uruchom usługę w tle raz',

                  description: 'Użyj tego, jeśli potrzebujesz jej działać tylko teraz.',

                  copyLabel: 'Start demona',

              },

              createSession: {

                  title: 'Utwórz sesję',

                  description: 'Użyj przycisku + w aplikacji albo uruchom jedno z tych poleceń z terminala.',

                  copyLabel: 'Utwórz sesję',

              },

              startSession: {

                  title: 'Uruchom sesję z komputera',

                  description: 'Albo użyj przycisku + w aplikacji.',

                  copyLabel: 'Start sesji',

              },

          },

      },


    setupSurface: {
        acquisitionResolvingReleaseStatus: "Wyszukiwanie wersji narzędzia wiersza poleceń Happier.",
        acquisitionDownloadingStatus: "Pobieranie narzędzia wiersza poleceń Happier.",
        acquisitionVerifyingStatus: "Weryfikowanie pobranego pliku.",
        acquisitionUnpackingStatus: "Rozpakowywanie narzędzia wiersza poleceń Happier.",
        acquisitionInstallingStatus: "Instalowanie narzędzia wiersza poleceń Happier.",
        acquisitionFinalizingStatus: "Kończenie instalacji narzędzia wiersza poleceń.",
        acquisitionCheckingCliStatus: "Sprawdzanie narzędzia wiersza poleceń Happier.",
        acquisitionCheckingDaemonStatus: "Sprawdzanie usługi działającej w tle.",
        acquisitionReleaseFailed: "Happier nie znalazł wersji narzędzia wiersza poleceń. Spróbuj ponownie.",
        acquisitionDownloadFailed: "Pobieranie narzędzia wiersza poleceń nie zostało ukończone. Spróbuj ponownie.",
        acquisitionVerificationFailed: "Happier nie mógł zweryfikować pobranego pliku. Spróbuj ponownie.",
        acquisitionInstallFailed: "Instalacja narzędzia wiersza poleceń nie została ukończona. Spróbuj ponownie.",
        acquisitionDownloadBytes: ({ received }: { received: string }) => `Pobrano ${received}`,
        acquisitionDownloadBytesTotal: ({ received, total }: { received: string; total: string }) => `Pobrano ${received} z ${total}`,
    checkingTitle: 'Sprawdzanie tego komputera',
    checkingStatus: ({ relay }: { relay: string }) => `Sprawdzamy, co ten komputer ma już dla ${relay}.`,
    workingTitle: 'Konfigurowanie tego komputera',
    movingTitle: ({ relay }: { relay: string }) => `Przenosimy ten komputer do ${relay}`,
    stagePrepareStatus: 'Przygotowujemy wiersz poleceń Happier na tym komputerze.',
    stageConnectStatus: ({ relay }: { relay: string }) => `Łączymy ten komputer z ${relay}. Nie musisz nic robić.`,
    stageConnectStatusAs: ({ relay, account }: { relay: string; account: string }) => `Łączenie tego komputera z ${relay} jako ${account}. Nie musisz nic robić.`,
    stageServiceStatus: 'Instalujemy usługę w tle, dzięki której Twoje sesje pozostają dostępne.',
    stageServiceStartStatus: 'Uruchamiamy usługę w tle, dzięki której Twoje sesje pozostają dostępne.',
    stageServiceRestartStatus: 'Ponownie uruchamiamy usługę w tle z nowymi ustawieniami.',
    stageVerifyStatus: ({ relay }: { relay: string }) => `Sprawdzamy, czy ten komputer odpowiada na ${relay}.`,
    blockedTitle: 'Konfiguracja zatrzymana',
    blockedStatusFallback: 'Konfiguracja nie mogła się zakończyć. Twoje konto i sesje pozostają nienaruszone.',
    blockedServiceConflictStatus: 'Najpierw trzeba rozwiązać sprawę innej usługi w tle na tym komputerze. Została bez zmian — otwórz Szczegóły, aby zobaczyć którą.',
    blockedServiceManagerUnavailableStatus: 'Happier nie może skonfigurować usługi w tle na tym komputerze. Otwórz Szczegóły, aby uzyskać pomoc, lub korzystaj dalej z innych maszyn.',
    blockedConsentDeclinedStatus: 'Konfiguracja została zatrzymana. Usługa w tle, która już tu była, została dokładnie taka, jaka była.',
    blockedAccountKeptStatus: 'Konfiguracja została zatrzymana. Ten komputer pozostaje połączony z kontem, na którym jest zalogowany.',
    blockedAccountChangedStatus: 'Podczas konfiguracji ten komputer zalogował się na inne konto, więc konfiguracja zatrzymała się przed parowaniem. Spróbuj ponownie.',
    blockedPairingDeclinedStatus: 'Ten komputer nie został zatwierdzony do połączenia. Twoje konto i sesje pozostają nienaruszone.',
    blockedPairingIncompleteStatus: 'Łączenie tego komputera nie zostało ukończone.',
    blockedCliOutdatedStatus: 'Wiersz poleceń Happier na tym komputerze jest starszy, niż wymaga konfiguracja. Zaktualizuj Happier i spróbuj ponownie.',
    blockedCliChannelOutdatedStatus: ({ channel }: { channel: string }) => `Ten komputer używa CLI ${channel}, które jest starsze, niż wymaga ta aplikacja.`,
    blockedCliChannelOutdatedVersionStatus: ({ channel, version }: { channel: string; version: string }) => `Ten komputer używa CLI ${channel}. Jego najnowsza wersja, ${version}, jest starsza, niż wymaga ta aplikacja.`,
    blockedCliUnresponsiveStatus: 'Wiersz poleceń Happier przestał odpowiadać.',
        blockedCliUnavailableStatus: "Happier nie mógł uruchomić swojego narzędzia wiersza poleceń na tym komputerze.",
    blockedCliFailedStatus: 'Happier nie mógł dokończyć odczytu konfiguracji tego komputera.',
    blockedStepStatus: ({ step }: { step: string }) => `Nie udało się ukończyć: ${step}`,
    unreachableStatus: ({ relay }: { relay: string }) => `Ten komputer jeszcze nie odpowiada na ${relay}.`,
    notConvergedStatus: ({ relay }: { relay: string }) => `Usługa w tle na tym komputerze nie zakończyła jeszcze uruchamiania dla ${relay}.`,
    canceledTitle: 'Konfiguracja anulowana',
    canceledStatus: 'Nic nie zostało zrobione połowicznie. Ponowne uruchomienie konfiguracji kontynuuje od tego miejsca.',
    stepOfTotal: ({ step, total }: { step: number; total: number }) => `Krok ${step} z ${total}`,
    hideDetails: 'Ukryj szczegóły',
    consentTitle: 'Zastąpić usługę w tle na tym komputerze?',
    consentBodyFallback: 'Na tym komputerze działa już usługa w tle Happier, którą nie zarządza ta aplikacja.',
    consentServicesList: ({ services }: { services: string }) => `Usługi, których to dotyczy: ${services}`,
    consentConfirm: 'Zastąp',
    consentKeep: 'Zachowaj istniejącą usługę',
    relayMoveTitle: 'Przenieść usługę w tle na ten Relay?',
    relayMoveBody: ({ relay }: { relay: string }) => `Us\u0142uga w tle na tym komputerze dzia\u0142a na innym Relay. Przenie\u015b\u0107 j\u0105 na ${relay}?`,
    relayMoveConfirm: 'Przenieś',
    relayMoveKeep: 'Zostaw bez zmian',
    relayMoveAlways: 'Zawsze przenoś',
    relayConnectToo: ({ relay }: { relay: string }) => `Połącz także z ${relay}`,
    relayMoveBodyFromTo: ({ from, to }: { from: string; to: string }) => `Usługa w tle na tym komputerze jest połączona z ${from}. Przenieść ją na ${to}? Przestanie odpowiadać na ${from}.`,
    accountMoveTitle: ({ account }: { account: string }) => `Przełączyć ten komputer na ${account}?`,
    accountMoveBody: ({ from, to, relay }: { from: string; to: string; relay: string }) => `Ten komputer jest zalogowany w ${relay} jako ${from}. Po przełączeniu na ${to} konto ${from} nie będzie już mieć dostępu do tego komputera.`,
    accountMoveBodyAcrossRelays: ({ from, fromRelay, to, toRelay }: { from: string; fromRelay: string; to: string; toRelay: string }) => `Ten komputer jest zalogowany w ${fromRelay} jako ${from}. Po przełączeniu na ${to} w ${toRelay} konto ${from} nie będzie już mieć dostępu do tego komputera.`,
    accountMoveConfirm: 'Przełącz',
    consentTakeoverTitle: 'Pozwolić Happier prowadzić tu usługę w tle?',
    consentTakeoverConfirm: 'Przejmij',
    continueWithoutAction: 'Kontynuuj bez tego komputera',
    updateCliAction: 'Zaktualizuj',
    cliChoiceTitle: ({ version }: { version: string }) => `Happier CLI ${version} jest już zainstalowany`,
    cliChoiceTitleUnknownVersion: 'Happier CLI jest już zainstalowany',
    cliChoiceBody: ({ path }: { path: string }) => `Znajduje się w ${path}. Happier może zainstalować własną kopię, aktualizować ją i ustawić jako pierwszą w PATH albo możesz dalej używać tej.`,
    cliChoiceBodyOutdated: ({ path }: { path: string }) => `Znajduje się w ${path} i jest za stary dla konfiguracji. Happier może zainstalować własną, aktualną kopię i ustawić ją jako pierwszą w PATH albo możesz zachować swoją i zaktualizować ją samodzielnie.`,
    cliChoiceTitleMissing: 'Twój Happier CLI nie jest już zainstalowany',
    cliChoiceBodyMissing: ({ path }: { path: string }) => `Wybrano zachowanie tego w ${path}, ale już go tam nie ma. Happier może zainstalować własną kopię i ją aktualizować albo możesz zainstalować swój ponownie i dalej go używać.`,
    cliChoiceBodyKeepBlocked: ({ path, link }: { path: string; link: string }) => `Znajduje się w ${path}, ale nowe terminale najpierw uruchamiają CLI Happier przez ${link}, którego Happier nie dodał. Pozwól Happier zarządzać wierszem poleceń albo usuń ${link} i uruchom konfigurację ponownie, aby zachować swój.`,
    cliChoiceNotNow: 'Nie teraz',
    cliChoiceManage: 'Niech Happier nim zarządza',
    cliChoiceKeep: 'Zachowaj mój',
    blockedCliChoiceStatus: 'Konfiguracja zatrzymała się przed wprowadzeniem zmian. Wybierz, kto zarządza wierszem poleceń, aby kontynuować.',
    blockedCliOwnOutdatedStatus: ({ command }: { command: string }) => `Twój wiersz poleceń jest za stary dla konfiguracji. Zaktualizuj go poleceniem ${command}`,
    blockedCliOwnOutdatedUnknownStatus: 'Twój wiersz poleceń jest za stary dla konfiguracji. Zaktualizuj go tam, gdzie go zainstalowano.',
    blockedCliOwnMissingStatus: 'Zachowany wiersz poleceń nie jest już zainstalowany. Zainstaluj go ponownie albo pozwól Happier zarządzać wierszem poleceń.',
    cliTrustTitle: 'Zatwierdzić ten wiersz poleceń?',
    cliTrustBody: ({ command }: { command: string }) => `Happier nie zainstalował wiersza poleceń w ${command}. Zatwierdzenie pozwoli mu odczytywać i zapisywać sesje tego konta. Zatwierdź tylko ten, który sam tam umieściłeś.`,
    cliTrustBodyUnknownCommand: 'Happier nie zainstalował tego wiersza poleceń. Zatwierdzenie pozwoli mu odczytywać i zapisywać sesje tego konta. Zatwierdź tylko ten, który sam tam umieściłeś.',
    cliTrustApprove: 'Zatwierdź',
  },

  setupOnboarding: {
          screenTitle: 'Skonfiguruj ten komputer',
          webDesktopOnlyTitle: 'Wymagana aplikacja desktopowa',
          webDesktopOnlyBody: 'Otwórz aplikację desktopową, aby skonfigurować ten komputer. Aplikacja webowa może pokazywać status, ale nie może zainstalować ani skonfigurować usługi w tle.',
          preAuthTitle: 'Wybierz Relay przed zalogowaniem',
          preAuthBody: 'Wybierz Relay, którego chcesz używać na tym komputerze, zanim utworzysz, odtworzysz lub zalogujesz konto.',
          preAuthContinueHint: 'Po kontynuowaniu Happier cofnie Cię do logowania na wybranym Relay, a potem wróci tutaj, aby dokończyć konfigurację.',
    currentRelayTitle: 'Wybrany Relay',
    currentRelayDescription: ({ relayUrl }: { relayUrl: string }) => `Wybrany Relay: ${relayUrl}`,
    savedRelaysTitle: 'Zapisane Relay',
    customRelayUrlLabel: 'URL Relay',
    relayNameLabel: 'Nazwa Relay',
    addAndUseRelay: 'Dodaj Relay',
    changeRelayAction: 'Użyj innego adresu URL Relay',
          continueToAuth: 'Kontynuuj z wybranym Relay',
          continueWithLocalRelayAction: 'Kontynuuj z tym lokalnym Relay',
    postAuthTitle: 'Dokończ konfigurację tego komputera',
    postAuthBody: 'Jesteś zalogowany. Kontynuuj lokalny proces konfiguracji, aby ten komputer był gotowy dla wybranego Relay.',
    controlPanelTitle: 'Podsumowanie gotowości',
    activeRelaySummaryTitle: 'Aktywny Relay',
    resumeIntentTitle: 'Kontynuuj konfigurację na tym komputerze',
          resumeIntentBody: 'Zaloguj się lub utwórz konto, aby kontynuować konfigurację tego komputera dla wybranego Relay.',
          openSetupAction: 'Skonfiguruj ten komputer',
      },

  review: {
    // Used by utils/requestReview.ts
    enjoyingApp: "Podoba Ci się aplikacja?",
    feedbackPrompt: "Chcielibyśmy usłyszeć Twoją opinię!",
    yesILoveIt: "Tak, uwielbiam ją!",
    notReally: "Nie bardzo",
  },

	  items: {
	    // Used by Item component for copy toast
	    copiedToClipboard: ({ label }: { label: string }) =>
	      `${label} skopiowano do schowka`,
	    failedToCopyToClipboard: "Nie udało się skopiować do schowka",
	  },

    machine: {
    offlineUnableToSpawn: "Launcher wyłączony, gdy maszyna jest offline",
    offlineHelp:
      "• Upewnij się, że komputer jest online\n• Uruchom `happier daemon status`, aby zdiagnozować\n• Czy używasz najnowszej wersji CLI? Uruchom `happier self update`",
    launchNewSessionInDirectory: "Uruchom nową sesję w katalogu",
    customPathPlaceholder: "Wpisz własną ścieżkę",
    tools: {
      title: "Narzędzia",
      installablesTitle: "Instalowalne",
      installablesSubtitle:
        "Zarządzaj instalowalnymi narzędziami dla tej maszyny.",
    },
    installables: {
      screenTitle: "Instalowalne",
      aboutGroupTitle: "Informacje",
      aboutSubtitle:
        "Zarządzaj narzędziami, które Happier może instalować i utrzymywać w aktualności na tej maszynie.",
      experimentalGroupTitle: ({ title }: { title: string }) =>
        `${title} (eksperymentalne)`,
      autoInstallTitle: "Automatyczna instalacja w razie potrzeby",
      autoInstallSubtitle:
        "Instaluje w tle, gdy jest to wymagane dla wybranego backendu (best‑effort).",
      autoUpdateTitle: "Automatyczna aktualizacja",
      autoUpdatePromptTitle: "Automatyczna aktualizacja",
      autoUpdatePromptBody:
        "Wybierz, jak Happier ma obsługiwać aktualizacje dla tego instalowalnego elementu.",
      autoUpdateModes: {
        off: "Wyłączone",
        notify: "Powiadamiaj",
        auto: "Automatycznie",
      },
    },
    daemon: "Demon",
    status: "Stan",
    daemonStatus: {
      unknown: "Nieznany",
      stopped: "Zatrzymany",
      likelyAlive: "Prawdopodobnie działa",
    },
    thisComputer: {
        notSetUp: 'Ten komputer nie jest jeszcze skonfigurowany.',
        connectedAs: ({ relay, account }: { relay: string; account: string }) => `Połączono z ${relay} jako ${account}.`,
        cliTitle: 'Wiersz poleceń',
        cliManaged: ({ version }: { version: string }) => `Happier ${version}, zainstalowany przez tę aplikację`,
        cliManagedOnChannel: ({ channel, version }: { channel: string; version: string }) => `CLI ${channel} ${version}, zainstalowany przez tę aplikację`,
        cliChoiceManaged: 'Zarządzany przez Happier',
        cliChoiceOwn: ({ path }: { path: string }) => `Twój własny — ${path}`,
        cliChoiceChange: 'Zmień, kto zarządza wierszem poleceń',
        cliOldCopyTitle: 'Stary wiersz poleceń',
        cliOldCopyRemove: ({ path, command }: { path: string; command: string }) => `Nadal zainstalowany w ${path}. Usuń go poleceniem ${command}`,
        cliOldCopyPath: ({ path }: { path: string }) => `Nadal zainstalowany w ${path}.`,
        cliChannelStable: 'Stabilny',
        cliChannelPreview: 'Preview',
        cliChannelDev: 'Dev',
        cliManagedUnknownVersion: 'Zainstalowany przez tę aplikację',
        cliFromPath: ({ version, path }: { version: string; path: string }) => `${version} z ${path}`,
        updateCliTitle: 'Zaktualizuj wiersz poleceń',
        updateCliAvailable: ({ version }: { version: string }) => `Dostępny jest Happier ${version}.`,
        updateCliKept: ({ version, command }: { version: string; command: string }) => `Dostępny jest Happier ${version}. Zaktualizuj go poleceniem ${command}`,
        relayAccount: ({ account }: { account: string }) => `Zalogowano jako ${account}`,
        updatingCli: 'Aktualizowanie wiersza poleceń',
        cliNotManaged: 'Happier nie instalował tego wiersza poleceń, więc go nie zastąpi.',
        cliUpdateFailed: 'Aktualizacja się nie zakończyła. Spróbuj ponownie.',
        cliUpdateRestartNotConverged: 'Wiersz poleceń został zaktualizowany, ale usługa w tle nadal działa w poprzedniej wersji. Spróbuj ponownie.',
    },
    cliPath: {
      title: "Terminal",
      footer: "Happier Desktop zmienia tylko utworzone przez siebie wpisy PATH; wpisy instalatora powłoki pozostają bez zmian.",
      cleanupTitle: "Usuń składniki Desktop",
      cleanupSubtitle: "Usuń wiersz poleceń i usługi należące do Desktop, a potem zakończ aplikację.",
      cleanupConfirmTitle: "Usunąć składniki Desktop i zakończyć?",
      cleanupConfirmBody: "Ta operacja usuwa pliki wiersza poleceń, wpisy PATH i usługi należące do Desktop, jeśli nie potrzebuje ich inna aplikacja Desktop. Składniki współdzielone lub zainstalowane przez Ciebie, historia sesji i dane konta zostaną zachowane. Usuwane usługi zostaną zatrzymane, co może przerwać trwające sesje i dostęp zdalny.\n\nPo zakończeniu czyszczenia Desktop zostanie zamknięty. Następnie usuń aplikację przy użyciu systemu operacyjnego; w macOS lub przenośnym Linuksie usuń pakiet lub plik aplikacji. Ponowne otwarcie Desktop może ponownie skonfigurować składniki.",
      cleanupConfirmAction: "Usuń składniki i zakończ",
      cleanupBusy: "Usuwanie składników Desktop…",
      cleanupFailed: "Czyszczenie nie zostało ukończone. Spróbuj ponownie.",
      cleanupQuitFailed: "Czyszczenie zakończone, ale Desktop nie mógł się zamknąć. Zamknij aplikację przed jej usunięciem.",
      addTitle: "Dodaj happier do PATH",
      addSubtitle: "Udostępnij polecenie happier w nowych terminalach.",
      removeTitle: "Usuń happier z PATH",
      removeSubtitle: "Usuń tylko wpisy PATH dodane przez Happier Desktop.",
      added: "Dodano. Otwórz nowy terminal, aby używać happier.",
      alreadyPresent: "happier jest już w Twoim PATH.",
      existingCommand: ({ path }: { path: string }) => `Inny happier w ${path} już odpowiada w Twoim terminalu, więc nic nie dodano.`,
      removed: "Usunięto wpisy PATH dodane przez Happier Desktop.",
      nothingToRemove: "Happier Desktop nie dodał żadnych wpisów PATH.",
    },
    stopDaemon: "Zatrzymaj daemon",
    stopDaemonConfirmTitle: "Zatrzymać daemon?",
    stopDaemonConfirmBody:
      "Nie będziesz mógł tworzyć nowych sesji na tej maszynie, dopóki nie uruchomisz ponownie daemona na komputerze. Obecne sesje pozostaną aktywne.",
    daemonStoppedTitle: "Daemon zatrzymany",
    stopDaemonFailed: "Nie udało się zatrzymać daemona. Może nie działa.",
    renameTitle: "Zmień nazwę maszyny",
    renameDescription:
      "Nadaj tej maszynie własną nazwę. Pozostaw puste, aby użyć domyślnej nazwy hosta.",
      renamePlaceholder: "Wpisz nazwę maszyny",
      renamedSuccess: "Nazwa maszyny została zmieniona",
      renameFailed: "Nie udało się zmienić nazwy maszyny",
      actions: {
        removeMachine: "Usuń maszynę",
        removeMachineSubtitle: "Wylogowuje ten komputer i usuwa go z Twojego konta.",
        removeMachineConfirmBody: "Komputer zostanie wylogowany z Twojego konta, a jego klucze dostępu i przypisania automatyzacji zostaną usunięte. Zachowa to, co już pobrał. Aby znów go używać, zaloguj się z CLI.",
        removeMachineSubtitleStaysSignedIn: "Usuwa tę maszynę z Twojej listy. Pozostaje zalogowana.",
        removeMachineConfirmBodyStaysSignedIn: "Komputer zostanie usunięty z Twojej listy razem z kluczami dostępu i przypisaniami automatyzacji. Nie zostanie wylogowany i może pojawić się tu ponownie. Aby go wylogować, najpierw uruchom na nim \"happier auth logout\".",
        removeMachineStillSignedIn: "Nadal zalogowany",
        removeMachineReplacedBody: "Ten komputer jest też na Twojej liście jako maszyna, która zastąpiła tę. Aby go wylogować, usuń również tamtą maszynę.",
        removeMachineMaybeSignedIn: "Ten komputer może być nadal zalogowany",
        removeMachineUnknownBody: "Został usunięty z Twojej listy, ale nie możemy ustalić, jakich logowań używa. Dla pewności wyloguj wszędzie: wszystkie inne telefony, przeglądarki i komputery będą musiały zalogować się ponownie, a to urządzenie pozostanie zalogowane.\n\nJeśli Twoje konto ma klucz tajny, najpierw go zapisz.",
        removeMachineAlreadyRemoved:
          "Ta maszyna została już usunięta z Twojego konta.",
      },
      replacementRepair: {
        replaceWithMachine: "Oznacz jako zastąpioną",
        replaceWithMachineSubtitle: ({ machine }: { machine: string }) =>
          `Użyj ${machine} jako zastępstwa tej maszyny.`,
        chooseReplacementSubtitle: "Wybierz maszynę, która zastępuje tę maszynę.",
        pickerTitle: "Wybierz maszynę zastępczą",
        pickerCandidatesTitle: "Kwalifikujące się maszyny",
        confirmTitle: "Oznaczyć maszynę jako zastąpioną?",
        confirmBody: ({ machine }: { machine: string }) =>
          `Przyszłe uruchomienia i stare sesje tej maszyny będą używać ${machine}.`,
        confirmAction: "Zastąp",
        undo: "Cofnij zastąpienie",
        undoSubtitle: ({ machine }: { machine: string }) =>
          `Ta maszyna jest obecnie zastąpiona przez ${machine}.`,
        undoConfirmTitle: "Cofnąć zastąpienie maszyny?",
        undoConfirmBody:
          "Ta maszyna znów pojawi się jako cel uruchamiania, jeśli będzie dostępna.",
        undoAction: "Cofnij",
        error: "Nie udało się zaktualizować zastąpienia maszyny.",
      },
      lastKnownPid: "Ostatni znany PID",
      lastKnownHttpPort: "Ostatni znany port HTTP",
      startedAt: "Uruchomiony o",
      cliVersion: "Wersja CLI",
    daemonStateVersion: "Wersja stanu daemon",
    activeSessions: ({ count }: { count: number }) =>
      `Aktywne sesje (${count})`,
    machineGroup: "Maszyna",
    host: "Host (nazwa)",
    machineId: "ID maszyny",
    username: "Nazwa użytkownika",
    homeDirectory: "Katalog domowy",
    platform: "Platforma",
    architecture: "Architektura",
    lastSeen: "Ostatnio widziana",
    never: "Nigdy",
    metadataVersion: "Wersja metadanych",
    detectedClis: "Wykryte CLI",
    detectedCliDetected: "Wykryto",
    detectedCliNotDetected: "Nie wykryto",
    detectedCliUnknown: "Nieznane",
    detectedCliNotSupported: "Nieobsługiwane (zaktualizuj @happier-dev/cli)",
    untitledSession: "Sesja bez nazwy",
    back: "Wstecz",
    notFound: "Nie znaleziono maszyny",
    unknownMachine: "nieznana maszyna",
    unknownPath: "nieznana ścieżka",
    previousSessionsTitle: "Poprzednie sesje (do 5 najnowszych)",
    tmux: {
      overrideTitle: "Zastąp domyślne ustawienie konta",
      overrideEnabledSubtitle: "Ta maszyna używa własnego hosta terminala dla nowych sesji.",
      overrideDisabledSubtitle: "Nowe sesje dziedziczą host terminala z konta.",
      notDetectedSubtitle: "tmux nie został wykryty na tej maszynie.",
      notDetectedMessage:
        "tmux nie został wykryty na tej maszynie. Zainstaluj tmux i odśwież wykrywanie.",
    },
    windows: {
      title: "Windows",
      remoteSessionConsoleTitle: "Pokaż konsolę dla sesji zdalnych",
      remoteSessionConsoleVisibleSubtitle:
        "Sesje zdalne otwierają się w widocznym oknie konsoli na tej maszynie.",
      remoteSessionConsoleHiddenSubtitle:
        "Sesje zdalne uruchamiają się ukryte, aby uniknąć otwierania/zamykania okien.",
      remoteSessionConsoleUpdateFailed:
        "Nie udało się zaktualizować ustawienia konsoli sesji w Windows.",
      remoteSessionModeTitle: "Tryb sesji zdalnej",
      remoteSessionModeOverrideTitle: "Nadpisz globalny tryb sesji Windows",
      remoteSessionModeOverrideEnabledSubtitle:
        "Ta maszyna używa własnego trybu zdalnej sesji Windows.",
      remoteSessionModeOverrideDisabledSubtitle:
        "Ta maszyna korzysta z globalnego trybu zdalnej sesji Windows.",
      windowsTerminalUnavailableSuffix: "Windows Terminal nie został wykryty na tej maszynie.",
    },
  },

  message: {
    provenanceFrom: ({ source }: { source: string }) => `Od ${source}`,
    provenanceSession: 'Sesja',
    sessionReferenceUnavailable: "Sesja niedostępna",
    sessionReferenceOpen: ({ name }: { name: string }) => `Otwórz sesję ${name}`,
    switchedToMode: ({ mode }: { mode: string }) =>
      `Przełączono na tryb ${mode}`,
    discarded: "Odrzucono",
    readAloudA11y: "Odczytaj na głos",
    stopReadAloudA11y: "Zatrzymaj czytanie na głos",
    readAloudFailed: "Nie udało się odczytać tej wiadomości na głos. Sprawdź ustawienia głosu.",
    recoveredHistory: "Odzyskana historia",
    unknownEvent: "Nieznane zdarzenie",
    contextCompactionStarted: "Kompaktowanie kontekstu...",
    contextCompactionCompleted: "Kontekst skompaktowany",
    contextCompactionFailed: "Kompaktowanie kontekstu nie powiodło się",
    contextCompactionCancelled: "Kompaktowanie kontekstu anulowane",
    contextCompactionPaused: "Kontekst skompaktowany; wyślij wiadomość, aby kontynuować",
    usageLimitUntil: ({ time }: { time: string }) =>
      `Osiągnięto limit użycia do ${time}`,
    connectedServiceDirectAccountSwitch: ({ provider, from, to }: { provider: string; from: string; to: string }) =>
      `Konto ${provider} przełączono z ${from} na ${to}`,
    connectedServiceGroupAccountSwitch: ({ provider, group, from, to }: { provider: string; group: string; from: string; to: string }) =>
      `Grupę ${group} dla ${provider} przełączono z ${from} na ${to}`,
    providerQuotaWait: ({ time }: { time: string }) =>
      `Oczekiwanie na reset limitu dostawcy o ${time}`,
    providerQuotaRecovered: "Limit dostawcy odzyskany",
    connectedServiceSwitchDeferred: "Przełączenie konta odroczone do granicy tury",
    connectedServiceSwitchDeferredIdle: "Przełączenie konta odroczone do chwili bezczynności sesji",
    connectedServiceSwitchDeferralCompleted: "Przełączenie konta gotowe",
    connectedServiceSwitchDeferralCancelled: "Przełączenie konta anulowane",
    connectedServiceSwitchDeferralSuperseded: "Przełączenie konta zastąpione nowszym",
    providerStateSharingDegraded: "Udostępnianie stanu dostawcy zastosowane częściowo",
    connectedServiceRuntimeAuthRecoveryRecovered: "Uwierzytelnianie dostawcy odzyskane",
    connectedServiceRuntimeAuthRecoveryCancelled: "Odzyskiwanie uwierzytelniania dostawcy anulowane",
        connectedServiceRuntimeAuthRecoveryStopped: "Odzyskiwanie dostawcy zatrzymane; brak automatycznych ponownych prób",
        eventActionOpenLink: "Otwórz link",
        eventActionVerifyAccount: "Zweryfikuj konto",
        eventActionContinueWithHistory: "Kontynuuj z historią",
    runtimeConfigOutcomeAppliesBeforeNextMessage: "Zostanie zastosowane przed następną wiadomością",
    runtimeConfigOutcomeQueuedUntilReady: "W kolejce do czasu gotowości",
    runtimeConfigOutcomeAlreadySet: "Już ustawione",
    runtimeConfigOutcomeSessionMode: "Tryb sesji",
    runtimeConfigOutcomeKeyModel: "Model",
    runtimeConfigOutcomeKeyFallbackModel: "Model zapasowy",
    runtimeConfigOutcomeKeyPermissionMode: "Tryb uprawnień",
    runtimeConfigOutcomeKeyReasoningEffort: "Wysiłek rozumowania",
    runtimeConfigOutcomeKeyMaxThinkingTokens: "Budżet rozumowania",
    runtimeConfigOutcomeKeyLaunchOption: "Opcja uruchomienia",
    runtimeConfigOutcomeRequiresRestart: "Wymagany restart",
    runtimeConfigOutcomeRequiresInteractiveControl: "Wymaga interakcji w terminalu",
    runtimeConfigOutcomeUnsupported: "Nieobsługiwane",
    runtimeConfigOutcomeFailed: "Nie udało się zastosować",
    unknownTime: "nieznany czas",
  },

  chatFooter: {
    permissionsTerminalOnly:
      "Uprawnienia są widoczne tylko w terminalu. Zresetuj lub wyślij wiadomość, aby sterować z aplikacji.",
    sessionRunningLocally:
      "Ta sesja działa lokalnie na tym komputerze. Możesz przełączyć na zdalny, aby sterować z aplikacji.",
    sessionRunningLocallyAndRemotely:
      "Ta sesja jest lokalnie podłączona i nadal można nią sterować z aplikacji.",
    switchingToRemote: "Przełączanie na tryb zdalny…",
    switchToRemote: "Przełącz na zdalny",
    detachLocalTerminal: "Odłącz terminal",
    directSessionTakeoverAvailable:
      "Ta bezpośrednia sesja jest dostępna na Twojej maszynie. Przejmij ją w Happier, aby sterować nią tutaj.",
    directSessionMachineOffline:
      "Ta bezpośrednia sesja jest obecnie niedostępna, ponieważ maszyna jest offline.",
    switchingToDirectTakeover: "Przejmowanie tej bezpośredniej sesji…",
    switchingToPersistedTakeover: "Przejmowanie i importowanie tej sesji…",
    takeOverDirect: "Przejmij",
    takeOverPersist: "Przejmij i importuj",
    directImportPreparing: "Przygotowywanie importu…",
    directImportReading: "Odczytywanie historii…",
    directImportImporting: "Importowanie historii…",
    directImportStarting: "Uruchamianie sesji…",
    directImportConverting: "Kończenie przejęcia…",
    directImportCancelling: "Zatrzymywanie importu…",
    directImportCancelled: "Import zatrzymany. Historia jest zachowana; możesz spróbować ponownie.",
    directImportFailed: "Import nie powiódł się. Historia jest zachowana; możesz spróbować ponownie.",
    directImportStatusUnavailable: "Postęp niedostępny. Połącz się ponownie lub sprawdź jeszcze raz.",
    directImportRequiresDaemonUpgrade: "Zaktualizuj Happier na tym komputerze, aby importować sesje z postępem i opcją zatrzymania.",
    directImportStop: "Zatrzymaj import",
    directImportCount: ({ count }: { count: number }) => `Zaimportowane wiadomości: ${count}`,
    directImportCountWithTotal: ({ count, total }: { count: number; total: number }) => `Zaimportowane wiadomości: ${count} z ${total}`,
    directTakeoverDialogTitle: "Kontynuować tę bezpośrednią sesję w Happier?",
    directTakeoverDialogBody: "Wybierz, jak Happier ma przejąć kontrolę. Tryb bezpośredni nadal korzysta z transkryptu dostawcy. Import przenosi transkrypt do Happier.",
    directTakeoverDialogDirectTitle: "Przejmij",
    directTakeoverDialogDirectBody: "Steruj tą sesją w Happier bez importowania transkryptu do Happier.",
    directTakeoverDialogPersistTitle: "Przejmij i importuj",
    directTakeoverDialogPersistBody: "Zaimportuj transkrypt do Happier i kontynuuj z pełnym zestawem funkcji sesji Happier.",
    directTakeoverDialogForceStopTitle: "Najpierw spróbować zatrzymać proces lokalny",
    directTakeoverDialogForceStopBody: "Happier znalazł zaufany lokalny proces dla tej sesji. Włącz to, jeśli chcesz, aby Happier zatrzymał go przed przejęciem.",
    directTakeoverForceStopConfirmTitle: "Najpierw zatrzymać proces lokalny?",
    directTakeoverForceStopConfirmBody: "Happier znalazł zaufany lokalny proces dla tej bezpośredniej sesji. Zatrzymać go przed przejęciem tutaj?",
    directTakeoverForceStopConfirmAction: "Zatrzymaj i przejmij",
  },

    codex: {
      // Codex permission dialog buttons
      permissions: {
        yesAlwaysAllowCommand: "Tak, zezwól globalnie",
        yesForSession: "Tak, i nie pytaj dla tej sesji",
        stop: "Zatrzymaj",
        stopAndExplain: "Zatrzymaj i wyjaśnij, co zrobić",
      },
    },

    claude: {
      // Claude permission dialog buttons
      permissions: {
        yesAllowAllEdits: "Tak, zezwól na wszystkie edycje podczas tej sesji",
        yesForTool: "Tak, nie pytaj ponownie dla tego narzędzia",
        yesForCommandPrefix:
          "Tak, nie pytaj ponownie dla tego prefiksu polecenia",
        yesForSubcommand: "Tak, nie pytaj ponownie dla tego podpolecenia",
        yesForCommandName: "Tak, zezwól na każde pasujące polecenie w tej sesji",
        stop: "Zatrzymaj",
        noTellClaude: "Nie, przekaż opinię",
      },
    },

  textSelection: {
    // Text selection screen
    selectText: "Wybierz zakres tekstu",
    title: "Wybierz tekst",
    noTextProvided: "Nie podano tekstu",
    textNotFound: "Tekst nie został znaleziony lub wygasł",
    textCopied: "Tekst skopiowany do schowka",
    failedToCopy: "Nie udało się skopiować tekstu do schowka",
    noTextToCopy: "Brak tekstu do skopiowania",
    failedToOpen: "Nie udało się otworzyć wyboru tekstu. Spróbuj ponownie.",
  },

    markdown: {
      // Markdown copy functionality
      codeCopied: "Kod skopiowany",
      copyFailed: "Błąd kopiowania",
      mermaidRenderFailed: "Nie udało się wyświetlić diagramu mermaid",
      mermaidViewer: {
          title: "Diagram Mermaid",
          open: "Rozwiń diagram",
          fit: "Dopasuj diagram do ekranu",
          zoomIn: "Powiększ",
          zoomOut: "Pomniejsz",
      },
      table: {
          open: "Otwórz tabelę",
          copyCsv: "Kopiuj jako CSV",
          copyMarkdown: "Kopiuj jako Markdown",
          csvLabel: "CSV",
          viewerTitle: "Tabela",
      },
      diffLabel: "Różnice",
      codeLabel: "Kod",

      // Slash menu commands (Lane G)
      slash: {
          heading1: { label: 'Nagłówek 1', description: 'Duży nagłówek' },
          heading2: { label: 'Nagłówek 2', description: 'Średni nagłówek' },
          heading3: { label: 'Nagłówek 3', description: 'Mały nagłówek' },
          bulletList: { label: 'Lista punktowana', description: 'Lista nieuporządkowana' },
          orderedList: { label: 'Lista numerowana', description: 'Lista uporządkowana' },
          taskList: { label: 'Lista zadań', description: 'Lista z polami wyboru' },
          blockquote: { label: 'Cytat', description: 'Blok cytatu' },
          codeBlock: { label: 'Blok kodu', description: 'Blok kodu' },
          horizontalRule: { label: 'Separator', description: 'Linia pozioma' },
          groups: { headings: 'Nagłówki', lists: 'Listy', blocks: 'Bloki' },
      },

      // Link bubble (Lane H)
      linkBubble: {
          open: 'Otwórz',
          edit: 'Edytuj',
          unlink: 'Usuń link',
          cancel: 'Anuluj',
          save: 'Zapisz',
          inputPlaceholder: 'Wklej lub wpisz link…',
      },
    },

    // Accessibility labels for the rich markdown editor formatting toolbar.
    markdownEditorToolbar: {
      bold: "Pogrubienie",
      italic: "Kursywa",
      strikethrough: "Przekreślenie",
      code: "Kod w wierszu",
      heading1: "Nagłówek 1",
      heading2: "Nagłówek 2",
      heading3: "Nagłówek 3",
      bulletList: "Lista punktowana",
      orderedList: "Lista numerowana",
      taskList: "Lista zadań",
      blockquote: "Cytat",
      codeBlock: "Blok kodu",
      horizontalRule: "Separator",
      openLink: "Otwórz link",
      unlink: "Usuń link",
    },

    artifacts: {
    // Artifacts feature
    title: "Artefakty",
    countSingular: "1 artefakt",
    countPlural: ({ count }: { count: number }) => {
      const n = Math.abs(count);
      const n10 = n % 10;
      const n100 = n % 100;

      // Polish plural rules: 1 (singular), 2-4 (few), 5+ (many)
      if (n === 1) {
        return `${count} artefakt`;
      }
      if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) {
        return `${count} artefakty`;
      }
      return `${count} artefaktów`;
    },
    empty: "Brak artefaktów",
    emptyDescription: "Utwórz pierwszy artefakt, aby rozpocząć",
    new: "Nowy artefakt",
    edit: "Edytuj artefakt",
    delete: "Usuń",
    updateError: "Nie udało się zaktualizować artefaktu. Spróbuj ponownie.",
    deleteError: "Nie udało się usunąć artefaktu. Spróbuj ponownie.",
    notFound: "Artefakt nie został znaleziony",
    discardChanges: "Odrzucić zmiany?",
    discardChangesDescription:
      "Masz niezapisane zmiany. Czy na pewno chcesz je odrzucić?",
    deleteConfirm: "Usunąć artefakt?",
    deleteConfirmDescription: "Tej operacji nie można cofnąć",
    noContent: "Brak treści",
    untitled: "Bez tytułu",
    titleLabel: "TYTUŁ",
    titlePlaceholder: "Wprowadź tytuł dla swojego artefaktu",
    bodyLabel: "TREŚĆ",
    bodyPlaceholder: "Napisz swoją treść tutaj...",
    emptyFieldsError: "Proszę wprowadzić tytuł lub treść",
    createError: "Nie udało się utworzyć artefaktu. Spróbuj ponownie.",
    save: "Zapisz",
    saving: "Zapisywanie...",
    loading: "Ładowanie artefaktów...",
    error: "Nie udało się załadować artefaktu",
  },

  friends: {
    // Friends feature
    title: "Przyjaciele",
    sharedSessions: "Udostępnione sesje",
    noSharedSessions: "Brak udostępnionych sesji",
    manageFriends: "Zarządzaj swoimi przyjaciółmi i połączeniami",
    searchTitle: "Znajdź przyjaciół",
    pendingRequests: "Zaproszenia do znajomych",
    myFriends: "Moi przyjaciele",
    noFriendsYet: "Nie masz jeszcze żadnych przyjaciół",
    findFriends: "Znajdź przyjaciół",
    remove: "Usuń",
    pendingRequest: "Oczekujące",
    sentOn: ({ date }: { date: string }) => `Wysłano ${date}`,
    accept: "Akceptuj",
    reject: "Odrzuć",
    addFriend: "Dodaj do znajomych",
    alreadyFriends: "Już jesteście znajomymi",
    requestPending: "Zaproszenie oczekuje",
    searchInstructions: "Wprowadź nazwę użytkownika, aby znaleźć przyjaciół",
    searchPlaceholder: "Wprowadź nazwę użytkownika...",
    searching: "Szukanie...",
    userNotFound: "Nie znaleziono użytkownika",
    noUserFound: "Nie znaleziono użytkownika o tej nazwie",
    checkUsername: "Sprawdź nazwę użytkownika i spróbuj ponownie",
    howToFind: "Jak znaleźć przyjaciół",
    findInstructions:
      "Szukaj przyjaciół po nazwie użytkownika. W zależności od serwera możesz musieć połączyć dostawcę lub wybrać nazwę użytkownika, aby korzystać z Przyjaciół.",
    emptyTitle: "Brak aktywności przyjaciół",
    emptyDescription: "Dodaj przyjaciół, aby udostępniać sesje i widzieć aktywność tutaj.",
    activity: "Aktywność",
    requestSent: "Zaproszenie do znajomych wysłane!",
    requestAccepted: "Zaproszenie do znajomych zaakceptowane!",
    requestRejected: "Zaproszenie do znajomych odrzucone",
    friendRemoved: "Przyjaciel usunięty",
    confirmRemove: "Usuń przyjaciela",
    confirmRemoveMessage: "Czy na pewno chcesz usunąć tego przyjaciela?",
    cannotAddYourself: "Nie możesz wysłać zaproszenia do siebie",
    bothMustHaveGithub:
      "Obaj użytkownicy muszą mieć połączonego wymaganego dostawcę, aby zostać przyjaciółmi",
    status: {
      none: "Nie połączono",
      requested: "Zaproszenie wysłane",
      pending: "Zaproszenie oczekuje",
      friend: "Przyjaciele",
      rejected: "Odrzucone",
    },
    acceptRequest: "Zaakceptuj zaproszenie",
    removeFriend: "Usuń z przyjaciół",
    removeFriendConfirm: ({ name }: { name: string }) =>
      `Czy na pewno chcesz usunąć ${name} z przyjaciół?`,
    requestSentDescription: ({ name }: { name: string }) =>
      `Twoje zaproszenie do grona przyjaciół zostało wysłane do ${name}`,
    requestFriendship: "Wyślij zaproszenie do znajomych",
    cancelRequest: "Anuluj zaproszenie do znajomych",
    cancelRequestConfirm: ({ name }: { name: string }) =>
      `Anulować zaproszenie do znajomych wysłane do ${name}?`,
    denyRequest: "Odrzuć zaproszenie",
    nowFriendsWith: ({ name }: { name: string }) =>
      `Teraz jesteś w gronie znajomych z ${name}`,
    disabled: "Przyjaciele są wyłączeni na tym serwerze.",
    username: {
      required: "Wybierz nazwę użytkownika, aby używać Przyjaciół.",
      taken: "Ta nazwa użytkownika jest już zajęta.",
      invalid: "Ta nazwa użytkownika nie jest dozwolona.",
      disabled:
        "Przyjaciele z nazwą użytkownika nie są włączeni na tym serwerze.",
      preferredNotAvailable:
        "Twoja preferowana nazwa użytkownika jest niedostępna na tym serwerze. Wybierz inną.",
      preferredNotAvailableWithLogin: ({ login }: { login: string }) =>
        `Twoja preferowana nazwa użytkownika @${login} jest niedostępna na tym serwerze. Wybierz inną.`,
    },
    githubGate: {
      title: "Połącz GitHub, aby używać Przyjaciół",
      body: "Przyjaciele używają nazw użytkowników GitHub do wyszukiwania i udostępniania.",
      connect: "Połącz GitHub",
      notAvailable: "Nie działa?",
      notConfigured: "GitHub OAuth nie jest skonfigurowany na tym serwerze.",
    },
    providerGate: {
      title: ({ provider }: { provider: string }) =>
        `Połącz ${provider}, aby używać Przyjaciół`,
      body: ({ provider }: { provider: string }) =>
        `Przyjaciele używają nazw użytkowników ${provider} do wyszukiwania i udostępniania.`,
      connect: ({ provider }: { provider: string }) => `Połącz ${provider}`,
      notAvailable: "Nie działa?",
      notConfigured: ({ provider }: { provider: string }) =>
        `${provider} OAuth nie jest skonfigurowany na tym serwerze.`,
    },
  },

  usage: {
    // Usage panel strings
    today: "Dzisiaj",
    last7Days: "Ostatnie 7 dni",
    last30Days: "Ostatnie 30 dni",
    totalTokens: "Łącznie tokenów",
    totalCost: "Całkowity koszt",
    tokens: "Tokeny",
    cost: "Koszt",
    usageOverTime: "Użycie w czasie",
    byModel: "Według modelu",
    noData: "Brak danych o użyciu",
    errors: {
      notAuthenticated: "Zaloguj się, aby zobaczyć użycie.",
      failedToLoad: "Nie udało się wczytać użycia.",
    },
  },

  feed: {
    // Feed notifications for friend requests and acceptances
    friendRequestFrom: ({ name }: { name: string }) =>
      `${name} wysłał Ci zaproszenie do znajomych`,
    friendRequestGeneric: "Nowe zaproszenie do znajomych",
    friendAccepted: ({ name }: { name: string }) =>
      `Jesteś teraz znajomym z ${name}`,
    friendAcceptedGeneric: "Zaproszenie do znajomych zaakceptowane",
  },

  secrets: {
    addTitle: "Nowy sekret",
    savedTitle: "Zapisane sekrety",
    badgeReady: "Sekret",
    badgeRequired: "Wymagany sekret",
    missingForProfile: ({ env }: { env: string | null }) =>
      `Brak sekretu (${env ?? "sekret"}). Skonfiguruj go na maszynie lub wybierz/wpisz sekret.`,
    defaultForProfileTitle: "Domyślny sekret",
    defineDefaultForProfileTitle: "Ustaw domyślny sekret dla tego profilu",
    addSubtitle: "Dodaj zapisany sekret",
    noneTitle: "Brak",
    noneSubtitle: "Użyj środowiska maszyny lub wpisz sekret dla tej sesji",
    emptyTitle: "Brak zapisanych sekretów",
    emptySubtitle:
      "Dodaj jeden, aby używać profili z sekretem bez ustawiania zmiennych środowiskowych na maszynie.",
    savedHiddenSubtitle: "Zapisany (wartość ukryta)",
    defaultLabel: "Domyślny",
    fields: {
      name: "Nazwa",
      value: "Wartość",
    },
    placeholders: {
      nameExample: "np. Work OpenAI",
      valueExample: "sk-...",
    },
    validation: {
      nameRequired: "Nazwa jest wymagana.",
      valueRequired: "Wartość jest wymagana.",
    },
    actions: {
      replace: "Zastąp",
      replaceValue: "Zastąp wartość",
      setDefault: "Ustaw jako domyślny",
      unsetDefault: "Usuń domyślny",
    },
    prompts: {
      renameTitle: "Zmień nazwę sekretu",
      renameDescription: "Zaktualizuj przyjazną nazwę dla tego sekretu.",
      replaceValueTitle: "Zastąp wartość sekretu",
      replaceValueDescription:
        "Wklej nową wartość sekretu. Ta wartość nie będzie ponownie wyświetlana po zapisaniu.",
      deleteTitle: "Usuń sekret",
      deleteConfirm: ({ name }: { name: string }) =>
        `Usunąć “${name}”? Tej czynności nie można cofnąć.`,
    },
  },

  profiles: {
    // Profile management feature
    title: "Profile",
    subtitle: "Zarządzaj profilami zmiennych środowiskowych dla sesji",
    sessionUses: ({ profile }: { profile: string }) =>
      `Ta sesja używa: ${profile}`,
    profilesFixedPerSession:
      "Profile są stałe dla sesji. Aby użyć innego profilu, rozpocznij nową sesję.",
    noProfile: "Brak Profilu",
    noProfileDescription: "Użyj domyślnych ustawień środowiska",
    defaultModel: "Domyślny Model",
    addProfile: "Dodaj Profil",
    profileName: "Nazwa Profilu",
    enterName: "Wprowadź nazwę profilu",
    baseURL: "Adres URL",
    authToken: "Token Autentykacji",
    enterToken: "Wprowadź token autentykacji",
    model: "Model AI",
    tmuxSession: "Sesja Tmux",
    enterTmuxSession: "Wprowadź nazwę sesji tmux",
    tmuxTempDir: "Katalog tymczasowy Tmux",
    enterTmuxTempDir: "Wprowadź ścieżkę do katalogu tymczasowego",
    tmuxUpdateEnvironment: "Aktualizuj środowisko automatycznie",
    nameRequired: "Nazwa profilu jest wymagana",
    invalidProfile: 'Przed zapisaniem sprawdź nazwę profilu, zmienne środowiskowe i ustawienia domyślne.',
    deleteConfirm: ({ name }: { name: string }) =>
      `Czy na pewno chcesz usunąć profil "${name}"?`,
    editProfile: "Edytuj Profil",
    addProfileTitle: "Dodaj Nowy Profil",
    builtIn: "Wbudowane",
    custom: "Niestandardowe",
    builtInSaveAsHint:
      "Zapisanie wbudowanego profilu tworzy nowy profil niestandardowy.",
    builtInNames: {
      anthropic: "Anthropic (Domyślny)",
      deepseek: "DeepSeek (Reasoner)",
      zai: "Z.AI (GLM-4.6)",
      minimax: "MiniMax (M3.1 Flash)",
      minimaxCn: "MiniMax (M3.1 Flash, CN)",
      codex: "Codex (Domyślny)",
      openai: "OpenAI (GPT-5)",
      azureOpenai: "Azure OpenAI",
      gemini: "Gemini (Domyślny)",
      geminiApiKey: "Gemini (klucz API)",
      geminiVertex: "Gemini (Vertex AI)",
    },
    groups: {
      favorites: "Ulubione",
      custom: "Twoje profile",
      builtIn: "Profile wbudowane",
    },
    actions: {
      viewEnvironmentVariables: "Zmienne środowiskowe",
      addToFavorites: "Dodaj do ulubionych",
      removeFromFavorites: "Usuń z ulubionych",
      editProfile: "Edytuj profil",
      duplicateProfile: "Duplikuj profil",
      deleteProfile: "Usuń profil",
    },
    copySuffix: "(Kopia)",
    duplicateName: "Profil o tej nazwie już istnieje",
    setupInstructions: {
      title: "Instrukcje konfiguracji",
      viewCloudGuide: "Zobacz oficjalny przewodnik konfiguracji",
    },
    machineLogin: {
      title: "Wymagane logowanie na maszynie",
      subtitle:
        "Ten profil korzysta z pamięci podręcznej logowania CLI na wybranej maszynie.",
      status: {
        loggedIn: "Zalogowano",
        notLoggedIn: "Nie zalogowano",
      },
      claudeCode: {
        title: "Claude Code",
        instructions:
          "Uruchom `claude`, a następnie wpisz `/login`, aby się zalogować.",
        warning:
          "Uwaga: ustawienie `ANTHROPIC_AUTH_TOKEN` zastępuje logowanie CLI.",
      },
      codex: {
        title: "Codex",
        instructions: "Uruchom `codex login`, aby się zalogować.",
      },
      geminiCli: {
        title: "Gemini CLI",
        instructions: "Uruchom `gemini auth`, aby się zalogować.",
      },
    },
    requirements: {
      secretRequired: "Sekret",
      configured: "Skonfigurowano na maszynie",
      notConfigured: "Nie skonfigurowano",
      checking: "Sprawdzanie…",
      missingConfigForProfile: ({ env }: { env: string }) =>
        `Ten profil wymaga skonfigurowania ${env} na maszynie.`,
      modalTitle: "Wymagany sekret",
      modalBody:
        "Ten profil wymaga sekretu.\n\nDostępne opcje:\n• Użyj środowiska maszyny (zalecane)\n• Użyj zapisanego sekretu z ustawień aplikacji\n• Wpisz sekret tylko dla tej sesji",
      sectionTitle: "Wymagania",
      sectionSubtitle:
        "Te pola służą do wstępnej weryfikacji i aby uniknąć niespodziewanych błędów.",
      secretEnvVarPromptDescription:
        "Wpisz nazwę wymaganej tajnej zmiennej środowiskowej (np. OPENAI_API_KEY).",
      modalHelpWithEnv: ({ env }: { env: string }) =>
        `Ten profil wymaga ${env}. Wybierz jedną z opcji poniżej.`,
      modalHelpGeneric:
        "Ten profil wymaga sekretu. Wybierz jedną z opcji poniżej.",
      chooseOptionTitle: "Wybierz opcję",
      machineEnvStatus: {
        theMachine: "maszynie",
        checkFor: ({ env }: { env: string }) => `Sprawdź ${env}`,
        checking: ({ env }: { env: string }) => `Sprawdzanie ${env}…`,
        found: ({ env, machine }: { env: string; machine: string }) =>
          `${env} znaleziono na ${machine}`,
        notFound: ({ env, machine }: { env: string; machine: string }) =>
          `${env} nie znaleziono na ${machine}`,
      },
      machineEnvSubtitle: {
        checking: "Sprawdzanie środowiska daemona…",
        found: "Znaleziono w środowisku daemona na maszynie.",
        notFound:
          "Ustaw w środowisku daemona na maszynie i uruchom ponownie daemona.",
      },
      options: {
        none: {
          title: "Brak",
          subtitle: "Nie wymaga sekretu ani logowania CLI.",
        },
        machineLogin: {
          subtitle: "Wymaga zalogowania przez CLI na maszynie docelowej.",
          longSubtitle:
            "Wymaga zalogowania w CLI dla wybranego backendu AI na maszynie docelowej.",
        },
        useMachineEnvironment: {
          title: "Użyj środowiska maszyny",
          subtitleWithEnv: ({ env }: { env: string }) =>
            `Użyj ${env} ze środowiska daemona.`,
          subtitleGeneric: "Użyj sekretu ze środowiska daemona.",
        },
        useSavedSecret: {
          title: "Użyj zapisanego sekretu",
          subtitle: "Wybierz (lub dodaj) zapisany sekret w aplikacji.",
        },
        enterOnce: {
          title: "Wpisz sekret",
          subtitle: "Wklej sekret tylko dla tej sesji (nie zostanie zapisany).",
        },
      },
      secretEnvVar: {
        title: "Zmienna środowiskowa sekretu",
        subtitle:
          "Wpisz nazwę zmiennej środowiskowej, której ten dostawca oczekuje dla sekretu (np. OPENAI_API_KEY).",
        label: "Nazwa zmiennej środowiskowej",
      },
      sections: {
        machineEnvironment: "Środowisko maszyny",
        useOnceTitle: "Użyj raz",
        useOnceLabel: "Wprowadź sekret",
        useOnceFooter:
          "Wklej sekret tylko dla tej sesji. Nie zostanie zapisany.",
      },
      actions: {
        useMachineEnvironment: {
          subtitle: "Rozpocznij z kluczem już obecnym na maszynie.",
        },
        useOnceButton: "Użyj raz (tylko sesja)",
      },
    },
    defaultPermissionMode: {
      title: "Domyślny tryb uprawnień",
      descriptions: {
        default: "Pytaj o uprawnienia",
        acceptEdits: "Automatycznie zatwierdzaj edycje",
        plan: "Zaplanuj przed wykonaniem",
        bypassPermissions: "Pomiń wszystkie uprawnienia",
      },
    },
    defaultBackend: {
        title: 'Domyślny backend AI',
        footer: 'Rozpoczyna nowe sesje na tym backendzie, gdy profil jest wybrany i nie wybrano innego backendu.',
        noneTitle: 'Brak domyślnego',
        noneSubtitle: 'Happier wybiera backend w zwykły sposób.',
        selectedSubtitle: 'Używane przy rozpoczynaniu sesji z tym profilem.',
    },
    defaultPermissions: {
      title: "Domyślne uprawnienia",
      footer:
        "Nadpisuje domyślne uprawnienia na poziomie konta dla nowych sesji, gdy ten profil jest wybrany.",
      accountDefaultSubtitle: ({ label }: { label: string }) =>
        `Domyślne dla konta: ${label}`,
      useAccountDefault: "Użyj domyślnego konta",
      currently: ({ label }: { label: string }) => `Aktualnie: ${label}`,
    },
    defaultStorage: {
      title: 'Domyślny typ sesji',
      footer: 'Nadpisuje domyślny dla konta typ sesji Happier/bezpośredniej dla nowych sesji, gdy wybrany jest ten profil.',
      accountDefaultSubtitle: ({ label }: { label: string }) => `Domyślne konto: ${label}`,
      useAccountDefault: 'Użyj domyślnego konta',
      currently: ({ label }: { label: string }) => `Aktualnie: ${label}`,
    },
    aiBackend: {
      title: "Backend AI",
      selectAtLeastOneError: "Wybierz co najmniej jeden backend AI.",
      claudeSubtitle: "CLI Claude",
      codexSubtitle: "CLI Codex",
      opencodeSubtitle: "CLI OpenCode",
      geminiSubtitleExperimental: "CLI Gemini (eksperymentalne)",
      auggieSubtitle: "Auggie CLI",
      qwenSubtitleExperimental: "Qwen Code CLI (eksperymentalne)",
      kimiSubtitleExperimental: "Kimi Code CLI (eksperymentalne)",
      kiloSubtitleExperimental: "Kilo CLI (eksperymentalne)",
      kiroSubtitleExperimental: "Kiro CLI (eksperymentalne)",
      devinSubtitleExperimental: "Devin CLI (eksperymentalne)",
      agySubtitleExperimental: "Antigravity CLI (eksperymentalne)",
      fxSubtitleExperimental: "FX CLI (eksperymentalne)",
      droidSubtitleExperimental: "Factory Droid CLI (eksperymentalne)",
      codebuddySubtitleExperimental: "CodeBuddy Code CLI (eksperymentalne)",
      gooseSubtitleExperimental: "goose CLI (eksperymentalne)",
      customAcpSubtitleExperimental: "Niestandardowy ACP CLI (eksperymentalne)",
      grokSubtitleExperimental: "Grok Build CLI (eksperymentalne)",
      piSubtitleExperimental: "Pi CLI (eksperymentalne)",
      copilotSubtitleExperimental: "GitHub Copilot CLI (eksperymentalne)",
      cursorSubtitleExperimental: "Cursor Agent CLI (eksperymentalne)",
    },
    tmux: {
      title: "Tmux",
      spawnSessionsTitle: "Uruchamiaj sesje w Tmux",
      spawnSessionsEnabledSubtitle:
        "Sesje uruchamiają się w nowych oknach tmux.",
      spawnSessionsDisabledSubtitle:
        "Sesje uruchamiają się w zwykłej powłoce (bez integracji z tmux)",
      isolatedServerTitle: "Izolowany serwer tmux",
      isolatedServerEnabledSubtitle:
        "Uruchamiaj sesje w izolowanym serwerze tmux (zalecane).",
      isolatedServerDisabledSubtitle:
        "Uruchamiaj sesje w domyślnym serwerze tmux.",
      sessionNamePlaceholder: "Puste = bieżąca/najnowsza sesja",
      tempDirPlaceholder: "Pozostaw puste, aby wygenerować automatycznie",
    },
    previewMachine: {
      title: "Podgląd maszyny",
      itemTitle: "Maszyna podglądu dla zmiennych środowiskowych",
      selectMachine: "Wybierz maszynę",
      resolveSubtitle:
        "Służy tylko do podglądu rozwiązanych wartości poniżej (nie zmienia tego, co zostanie zapisane).",
      selectSubtitle:
        "Wybierz maszynę, aby podejrzeć rozwiązane wartości poniżej.",
    },
    environmentVariables: {
      title: "Zmienne środowiskowe",
      addVariable: "Dodaj zmienną",
      namePlaceholder: "Nazwa zmiennej (np. MY_CUSTOM_VAR)",
      valuePlaceholder: "Wartość (np. my-value lub ${MY_VAR})",
      validation: {
        nameRequired: "Wprowadź nazwę zmiennej.",
        invalidNameFormat:
          "Nazwy zmiennych muszą zawierać wielkie litery, cyfry i podkreślenia oraz nie mogą zaczynać się od cyfry.",
        duplicateName: "Taka zmienna już istnieje.",
      },
      card: {
        valueLabel: "Wartość:",
        fallbackValueLabel: "Wartość fallback:",
        valueInputPlaceholder: "Wartość",
        defaultValueInputPlaceholder: "Wartość domyślna",
        fallbackDisabledForVault:
          "Fallback jest wyłączony podczas używania sejfu sekretów.",
        secretNotRetrieved:
          "Wartość sekretna - nie jest pobierana ze względów bezpieczeństwa",
        secretToggleLabel: "Ukryj wartość w UI",
        secretToggleSubtitle:
          "Ukrywa wartość w UI i nie pobiera jej z maszyny na potrzeby podglądu.",
        secretToggleEnforcedByDaemon: "Wymuszone przez daemon",
        secretToggleEnforcedByVault: "Wymuszone przez sejf sekretów",
        secretToggleResetToAuto: "Przywróć automatyczne",
        requirementRequiredLabel: "Wymagane",
        requirementRequiredSubtitle:
          "Blokuje tworzenie sesji, jeśli zmienna jest brakująca.",
        requirementUseVaultLabel: "Użyj sejfu sekretów",
        requirementUseVaultSubtitle:
          "Użyj zapisanego sekretu (bez wartości fallback).",
        defaultSecretLabel: "Domyślny sekret",
        overridingDefault: ({ expectedValue }: { expectedValue: string }) =>
          `Nadpisywanie udokumentowanej wartości domyślnej: ${expectedValue}`,
        useMachineEnvToggle: "Użyj wartości ze środowiska maszyny",
        resolvedOnSessionStart:
          "Rozwiązywane podczas uruchamiania sesji na wybranej maszynie.",
        sourceVariableLabel: "Zmienna źródłowa",
        sourceVariablePlaceholder: "Nazwa zmiennej źródłowej (np. Z_AI_MODEL)",
        checkingMachine: ({ machine }: { machine: string }) =>
          `Sprawdzanie ${machine}...`,
        emptyOnMachine: ({ machine }: { machine: string }) =>
          `Pusto na ${machine}`,
        emptyOnMachineUsingFallback: ({ machine }: { machine: string }) =>
          `Pusto na ${machine} (używam fallback)`,
        notFoundOnMachine: ({ machine }: { machine: string }) =>
          `Nie znaleziono na ${machine}`,
        notFoundOnMachineUsingFallback: ({ machine }: { machine: string }) =>
          `Nie znaleziono na ${machine} (używam fallback)`,
        valueFoundOnMachine: ({ machine }: { machine: string }) =>
          `Znaleziono wartość na ${machine}`,
        differsFromDocumented: ({ expectedValue }: { expectedValue: string }) =>
          `Różni się od udokumentowanej wartości: ${expectedValue}`,
      },
      preview: {
        secretValueHidden: ({ value }: { value: string }) =>
          `${value} - ukryte ze względów bezpieczeństwa`,
        hiddenValue: "***ukryte***",
        emptyValue: "(puste)",
        sessionWillReceive: ({
          name,
          value,
        }: {
          name: string;
          value: string;
        }) => `Sesja otrzyma: ${name} = ${value}`,
      },
      previewModal: {
        titleWithProfile: ({ profileName }: { profileName: string }) =>
          `Zmienne środowiskowe · ${profileName}`,
        descriptionPrefix:
          "Te zmienne środowiskowe są wysyłane podczas uruchamiania sesji. Wartości są rozwiązywane przez daemon na",
        descriptionFallbackMachine: "wybranej maszynie",
        descriptionSuffix: ".",
        emptyMessage:
          "Dla tego profilu nie ustawiono zmiennych środowiskowych.",
        checkingSuffix: "(sprawdzanie…)",
        detail: {
          fixed: "Stała",
          machine: "Maszyna",
          checking: "Sprawdzanie",
          fallback: "Wartość zapasowa",
          missing: "Brak",
        },
      },
    },
    delete: {
      title: "Usuń Profil",
      message: ({ name }: { name: string }) =>
        `Czy na pewno chcesz usunąć "${name}"? Tej czynności nie można cofnąć.`,
      confirm: "Usuń",
      cancel: "Anuluj",
    },
  },
} as const;

export type TranslationsPl = typeof pl;
