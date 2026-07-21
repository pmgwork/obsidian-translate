# Translate View

Translate the active Obsidian note into a cached, read-only split view with OpenAI, Anthropic, Google Gemini, OpenRouter, xAI (Grok), an OpenAI-compatible API, or the local PLaMo Translate CLI.

> [!IMPORTANT]
> When an API provider is selected, this plugin sends the body of the note you choose to translate to that provider. Review its privacy and data-retention terms before use. The PLaMo CLI provider processes notes locally. Translate View has no telemetry and does not operate its own server.

## Features

- Opens the translation beside the source note on desktop and in a new tab on mobile.
- Preserves frontmatter, code, math, URLs, tags, comments, embeds, and link destinations.
- Splits long notes on Markdown boundaries and validates protected placeholders before accepting a response.
- Stores translations in a device-local IndexedDB cache. Cached translations are not added to the vault or synced.
- Detects changed notes and settings, then shows the previous translation as stale until you explicitly retranslate.
- Stores API keys through Obsidian SecretStorage rather than `data.json`.
- Provides Japanese and English UI text based on the Obsidian locale.

## Supported providers

| Provider | Default model | API |
| --- | --- | --- |
| OpenAI | `gpt-5-mini` | Responses API |
| Anthropic | `claude-haiku-4-5-20251001` | Messages API |
| Google Gemini | `gemini-3.1-flash-lite` | Generate Content API |
| OpenRouter | `anthropic/claude-haiku-4.5` | Chat Completions API |
| xAI (Grok) | `grok-4.5` | Chat Completions API |
| OpenAI-compatible | User-defined | Chat Completions API |
| PLaMo Translate CLI | PLaMo 2 Translate (`4bit` by default) | Local CLI (desktop only) |

Model names and endpoints can be changed in the plugin settings. OpenRouter model names use provider-qualified IDs such as `anthropic/claude-haiku-4.5`. OpenAI-compatible endpoints may be used without an API key for local servers.

### PLaMo Translate CLI

Install [PLaMo Translate CLI](https://github.com/pfnet/plamo-translate-cli), select **PLaMo Translate CLI** as the provider, and set the executable path. Obsidian launched from the desktop may not inherit your shell's `PATH`, so an absolute path such as `/Users/you/.local/bin/plamo-translate` is recommended.

Translate View passes each protected Markdown chunk over stdin and never places note content in command-line arguments. PLaMo supports Japanese, English, and its documented experimental languages. This provider is unavailable on Obsidian mobile.

For repeated or multi-chunk translations, start the server before translating so the model remains loaded:

```bash
plamo-translate server --precision 4bit
```

## Installation

Translate View requires Obsidian 1.11.4 or later.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from a release.
2. Create `<vault>/.obsidian/plugins/translate-view/`.
3. Copy the three files into that directory.
4. Reload Obsidian and enable **Translate View** under **Community plugins**.

### Usage

1. Open **Settings → Translate View**.
2. Select a provider, model, and target language. For an API provider, also select a secret containing its API key; for PLaMo, set the CLI executable path.
3. Open a Markdown note.
4. Run **Translate current note** from the command palette or select the ribbon language icon.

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

- OpenAI、Anthropic、Google Gemini、OpenRouter、xAI（Grok）、OpenAI互換API、ローカルのPLaMo翻訳CLIに対応
- frontmatter、コード、数式、URL、タグ、コメント、埋め込み、リンク先を保持
- 長いノートをMarkdown境界で分割して翻訳
- 翻訳は端末ローカルのIndexedDBへ保存し、Vaultにはファイルを作成しない
- 原文や設定の変更後は古い翻訳を警告付きで表示し、明示的に再翻訳するまでAPIを呼び出さない
- APIキーはObsidian SecretStorageで管理

### プライバシー

APIプロバイダーを選択した場合、翻訳を実行したノート本文はそのプロバイダーへ直接送信されます。利用前にプライバシーおよびデータ保持条件を確認してください。PLaMo翻訳CLIを選択した場合、ノートはローカルで処理されます。このプラグインにテレメトリーや独自サーバーはありません。

APIキーはプラグイン設定、翻訳キャッシュ、ログ、エラーへ保存されません。翻訳キャッシュは設定画面からすべて削除できます。

### PLaMo翻訳CLI

[PLaMo翻訳CLI](https://github.com/pfnet/plamo-translate-cli)をインストールし、プロバイダーに**PLaMo翻訳CLI**を選択して実行ファイルのパスを設定します。Obsidianがシェルの`PATH`を引き継がない場合があるため、`/Users/you/.local/bin/plamo-translate`のような絶対パスを推奨します。ノート本文はコマンドライン引数ではなくstdinで渡されます。デスクトップ版専用です。

複数チャンクの翻訳では、事前に`plamo-translate server --precision 4bit`を起動しておくと、チャンクごとのモデル再読み込みを避けられます。

## License

[MIT](LICENSE)
