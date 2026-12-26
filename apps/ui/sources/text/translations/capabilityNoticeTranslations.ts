// Transcript capability notice copy (P1 U7): one quiet line when an MCP server or skill was left out of a Session.
// Mounted under `capabilities.notice`; the reason words cover the producer's known codes, anything else is shown as stored.

type Name = Readonly<{ name: string }>;
type Words = readonly [
  mcpTitle: string,
  skillTitle: string,
  missing: string,
  signIn: string,
  signInMismatch: string,
  bridge: string,
  skillLaunch: string,
  openMcp: string,
  openSkills: string,
  contentUnreadable: string,
  signInUnavailable: string,
  mcpSpawnFailed: string,
  mcpInitializeFailed: string,
  mcpListFailed: string,
  pluginUnchecked: string,
  pluginMissing: string,
  pluginListUnchecked: string,
  savedSecretUnavailable: string,
  mcpCatalogCouldntStart: string,
  startContentUnreadable: string,
];

export function copy(words: Words) {
  const named = (text: string) => ({ name }: Name) => text.replace('{name}', name);
  return {
    couldntStart: named(words[0]),
    couldntLoad: named(words[1]),
    missing: ({ key }: Readonly<{ key: string }>) => words[2].replace('{key}', key),
    signIn: words[3],
    signInMismatch: words[4],
    bridge: words[5],
    skillLaunch: words[6],
    openMcp: words[7],
    openSkills: words[8],
    contentUnreadable: words[9],
    signInUnavailable: words[10],
    mcpSpawnFailed: words[11],
    mcpInitializeFailed: words[12],
    mcpListFailed: words[13],
    pluginUnchecked: words[14],
    pluginMissing: named(words[15]),
    pluginListUnchecked: words[16],
    savedSecretUnavailable: words[17],
    mcpCatalogCouldntStart: words[18],
    startContentUnreadable: words[19],
  };
}

export const capabilityNoticeTranslations = {
  en: copy(['{name} couldn’t start', '{name} couldn’t load', 'missing {key}', 'needs sign-in', 'sign-in is for another address',
    'remote bridge unavailable', 'this agent can’t take skills this way', 'MCP servers', 'Skills', 'its files couldn’t be read', 'its sign-in couldn’t be passed to this session',
    'the server process couldn’t start', 'initialization with the server failed', 'the server’s tools couldn’t be listed',
    'it couldn’t be checked and is tried again at the next start',
    'The {name} plugin and its tools are missing', 'Plugins couldn’t be checked, so their tools are missing in this session. Happier tries again at the next start.',
    'its saved secret changed or was deleted. Start a new session to use it',
    "Your MCP servers couldn’t start", "they couldn’t be read when this was started"]),
} as const;
