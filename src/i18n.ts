import { moment } from "obsidian";

const en = {
  commandTranslate: "Translate current note",
  viewTitle: "Translation",
  translate: "Translate",
  retranslate: "Retranslate",
  stopTranslation: "Stop",
  copyMarkdown: "Copy Markdown",
  deleteCache: "Delete this cache",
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
  model: "Model",
  endpoint: "Endpoint",
  apiKey: "API key",
  apiKeyDesc: "Stored in Obsidian SecretStorage, never in plugin data or cache.",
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

type MessageKey = keyof typeof en;

const ja: Partial<Record<MessageKey, string>> = {
  commandTranslate: "現在のノートを翻訳",
  viewTitle: "翻訳",
  translate: "翻訳",
  retranslate: "再翻訳",
  stopTranslation: "停止",
  copyMarkdown: "Markdownをコピー",
  deleteCache: "このキャッシュを削除",
  copied: "翻訳をMarkdownとしてコピーしました。",
  cacheDeleted: "翻訳キャッシュを削除しました。",
  noSource: "翻訳するMarkdownノートを開いてください。",
  sourceMissing: "元ノートは削除されています。キャッシュのコピーまたは削除は引き続き行えます。",
  notTranslated: "このノートはまだ翻訳されていません。",
  staleCache: "元ノートまたは翻訳設定が変更されています。古いキャッシュを表示しています。",
  cached: "キャッシュ済み",
  fresh: "最新",
  translating: "翻訳中…",
  configureProvider: "Translate Viewの設定で選択中のプロバイダーを構成してください。",
  openSettings: "設定を開く",
  retry: "再試行",
  settingsTitle: "Translate View",
  provider: "プロバイダー",
  providerDesc: "新しい翻訳に使用するサービスです。",
  targetLanguage: "翻訳先言語",
  targetLanguageDesc: "変更すると既存の翻訳は古いキャッシュとして扱われます。",
  customLanguage: "任意の言語",
  model: "モデル",
  endpoint: "エンドポイント",
  apiKey: "APIキー",
  apiKeyDesc: "プラグインデータやキャッシュではなくObsidian SecretStorageに保存されます。",
  cache: "ローカルキャッシュ",
  cacheUsage: "{entries}件、{size}",
  clearCache: "翻訳をすべて削除",
  cacheCleared: "端末内の翻訳をすべて削除しました。",
  providerOpenAI: "OpenAI",
  providerAnthropic: "Anthropic",
  providerGemini: "Google Gemini",
  providerOpenRouter: "OpenRouter",
  providerXAI: "xAI（Grok）",
  providerCompatible: "OpenAI互換",
  status: "{provider}・{model}・{date}",
  unknownError: "翻訳に失敗しました。",
  deletedSource: "元ノート削除済み"
};

export function t(key: MessageKey, vars: Record<string, string | number> = {}): string {
  const locale = moment.locale().toLowerCase();
  let message = locale.startsWith("ja") ? (ja[key] ?? en[key]) : en[key];
  for (const [name, value] of Object.entries(vars)) {
    message = message.replaceAll(`{${name}}`, String(value));
  }
  return message;
}
