# Translate View

Translate the active Obsidian note into a cached, read-only split view with OpenAI, Anthropic, Google Gemini, OpenRouter, xAI (Grok), or an OpenAI-compatible API.

> [!IMPORTANT]
> This plugin sends the body of the note you choose to translate to the selected API provider. Review its privacy and data-retention terms before use. Translate View has no telemetry and does not operate its own server.

## Features

- Opens the translation beside the source note on desktop and in a new tab on mobile.
- Translates a contiguous range from one outline heading through another.
- Keeps an open translation view in sync with the active Markdown note without starting translation automatically.
- Lets you turn synchronized source/translation scrolling on or off from the view toolbar or plugin settings.
- Streams translations into the view on desktop; mobile waits for the complete response.
- Provides a stop button that cancels an active desktop stream without caching partial output.
- Preserves frontmatter, code, math, URLs, tags, comments, embeds, and link destinations.
- Translates each note in one request.
- Stores translations in a device-local IndexedDB cache. Cached translations are not added to the vault or synced.
- Detects changed notes and settings, then shows the previous translation as stale until you explicitly retranslate.
- Stores API keys through Obsidian SecretStorage rather than `data.json`.
- Supports a configurable JSON terminology dictionary in the plugin settings.
- Follows the Obsidian locale with English, Japanese, Simplified/Traditional Chinese, and Korean UI translations.

## Supported providers

| Provider | Default model | API |
| --- | --- | --- |
| OpenAI | `gpt-5-mini` | Responses API |
| Anthropic | `claude-haiku-4-5-20251001` | Messages API |
| Google Gemini | `gemini-3.1-flash-lite` | Generate Content API |
| OpenRouter | `anthropic/claude-haiku-4.5` | Chat Completions API |
| xAI (Grok) | `grok-4.5` | Chat Completions API |
| OpenAI-compatible | User-defined | Chat Completions API |

Model names and endpoints can be changed in the plugin settings. OpenRouter model names use provider-qualified IDs such as `anthropic/claude-haiku-4.5`. OpenAI-compatible endpoints may be used without an API key for local servers.

## Installation

Translate View requires Obsidian 1.11.4 or later.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from a release.
2. Create `<vault>/.obsidian/plugins/translate-view/`.
3. Copy the three files into that directory.
4. Reload Obsidian and enable **Translate View** under **Community plugins**.

### Usage

1. Open **Settings → Translate View**.
2. Select a provider, model, target language, and a secret containing its API key.
   Optionally enter a JSON terminology dictionary. Entries whose source and target are identical are preserved without translation.
3. Open a Markdown note.
4. Run **Open translation view** from the command palette or select the ribbon language icon.
5. Select the first and last outline headings, then select **Translate**. Opening the view never starts an API request automatically.

An exact cached translation opens without an API request. If the note, target language, provider, model, endpoint, or translation prompt version changes, the old result is marked stale and is only replaced when you select **Retranslate**.

## Privacy and storage

- Note content is sent only when a new translation or explicit retranslation is requested.
- Requests go directly from Obsidian to the selected provider.
- API keys are retrieved from Obsidian SecretStorage and are not written to plugin settings, translation cache, logs, or errors.
- Translation bodies are stored in IndexedDB under a random vault namespace, with an LRU limit of 100 entries or 50 MiB.
- Clearing the cache is available in settings. No analytics or telemetry are collected.

## Development

```bash
npm install
npm run dev
```

Validation:

```bash
npm run validate
```

The production release assets are `main.js`, `manifest.json`, and `styles.css`.

---

## 日本語

Translate Viewは、開いているObsidianノートをLLM APIで翻訳し、PCでは右分割、モバイルでは新しいタブに読み取り専用で表示するプラグインです。

### 主な機能

- OpenAI、Anthropic、Google Gemini、OpenRouter、xAI（Grok）、OpenAI互換APIに対応
- アウトラインで指定した開始見出しから終了見出しまでを翻訳
- 開いている翻訳ビューはアクティブなMarkdownノートへ追従し、自動では翻訳を開始しない
- 原文と翻訳のスクロール追従を、ツールバーまたは設定画面からON/OFF可能
- デスクトップ版では翻訳をリアルタイム表示し、モバイル版では完了後に一括表示
- 翻訳中の停止ボタンで通信を中断し、途中結果をキャッシュせず破棄
- frontmatter、コード、数式、URL、タグ、コメント、埋め込み、リンク先を保持
- ノート全体を1回のリクエストで翻訳
- 翻訳は端末ローカルのIndexedDBへ保存し、Vaultにはファイルを作成しない
- 原文や設定の変更後は古い翻訳を警告付きで表示し、明示的に再翻訳するまでAPIを呼び出さない
- APIキーはObsidian SecretStorageで管理
- 設定画面のJSON用語辞書に対応。同じ語への変換は翻訳せず保持

### プライバシー

翻訳を実行したノート本文は、選択したAPIプロバイダーへ直接送信されます。利用前にプライバシーおよびデータ保持条件を確認してください。このプラグインにテレメトリーや独自サーバーはありません。

APIキーはプラグイン設定、翻訳キャッシュ、ログ、エラーへ保存されません。翻訳キャッシュは設定画面からすべて削除できます。

## License

[MIT](LICENSE)
