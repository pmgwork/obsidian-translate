const messages = {
  commandTranslate: "Translate current note",
  viewTitle: "Translation",
  translate: "Translate",
  retranslate: "Retranslate",
  stopTranslation: "Stop",
  copyMarkdown: "Copy Markdown",
  deleteCache: "Delete cache",
  copied: "Translation copied as Markdown.",
  cacheDeleted: "Translation cache deleted.",
  noSource: "Open a Markdown note before translating.",
  sourceMissing: "The source note no longer exists. You can still copy or delete this cached translation.",
  notTranslated: "This note has not been translated yet.",
  staleCache: "The source note or translation settings changed. This is an older cached translation.",
  cached: "Cached translation",
  fresh: "Up to date",
  translating: "Translating…",
  configureProvider: "Configure the selected provider in Translate View settings.",
  openSettings: "Open settings",
  retry: "Retry",
  settingsTitle: "Translate View",
  provider: "Provider",
  providerDesc: "The service used for new translations.",
  targetLanguage: "Target language",
  targetLanguageDesc: "Changing this makes existing translations stale.",
  customLanguage: "Custom language",
  terminology: "Terminology",
  conversionDictionary: "Conversion dictionary",
  conversionDictionaryDesc: "Enter a JSON object mapping source terms to preferred translations. Use the same source and target value to preserve a term without translating it.",
  model: "Model",
  endpoint: "Endpoint",
  apiKey: "API key",
  apiKeyDesc: "Stored in Obsidian SecretStorage, never in plugin data or cache.",
  secretId: "ID: {id}",
  noSecretId: "No ID selected",
  cache: "Local cache",
  cacheUsage: "{entries} entries, {size}",
  clearCache: "Clear all translations",
  cacheCleared: "All local translations were removed.",
  providerOpenAI: "OpenAI",
  providerAnthropic: "Anthropic",
  providerGemini: "Google Gemini",
  providerOpenRouter: "OpenRouter",
  providerXAI: "xAI (Grok)",
  providerCompatible: "OpenAI-compatible",
  status: "{provider} · {model} · {date}",
  unknownError: "Translation failed.",
  deletedSource: "Source deleted"
} as const;

type MessageKey = keyof typeof messages;

export function t(key: MessageKey, vars: Record<string, string | number> = {}): string {
  let message: string = messages[key];
  for (const [name, value] of Object.entries(vars)) {
    message = message.replaceAll(`{${name}}`, String(value));
  }
  return message;
}
