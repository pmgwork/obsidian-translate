# Obsidian LLM Translate

Translate the active Obsidian note into a cached, read-only split view using Claude Code, Codex, or Antigravity CLI. Desktop only.

> [!IMPORTANT]
> This plugin sends the body of the note you choose to translate to the selected CLI and its model provider. Review its privacy and data-retention terms before use. Obsidian LLM Translate has no telemetry and does not operate its own server.

## Features

- Opens the translation beside the source note on desktop.
- Translates a contiguous range from one outline heading through another.
- Keeps an open translation view in sync with the active Markdown note without starting translation automatically.
- Keeps source and translation scrolling synchronized.
- Streams Claude and Antigravity text into the view; Codex updates on message events.
- Provides a stop button that cancels an active desktop stream without caching partial output.
- Preserves frontmatter, code, math, URLs, tags, comments, embeds, and link destinations.
- Translates each note in one request.
- Stores translations in a device-local IndexedDB cache. Cached translations are not added to the vault or synced.
- Keeps the previous translation after notes or settings change until you explicitly retranslate.
- Uses existing CLI login; no API key settings.
- Supports a configurable JSON terminology dictionary in the plugin settings.
- Follows the Obsidian locale with English, Japanese, Simplified/Traditional Chinese, and Korean UI translations.

## Supported providers

| Provider | Default model | Output |
| --- | --- | --- |
| Claude Code CLI | CLI default | JSONL text deltas |
| Codex CLI | CLI default | JSONL message events |
| Antigravity CLI | CLI default | JSONL text deltas |

### CLI setup (desktop only)

Install and log in to Claude Code, Codex, or Antigravity (`agy`) in a terminal first. In plugin settings, select **Claude Code CLI**, **Codex CLI**, or **Antigravity CLI**. No API key is entered in the plugin for these providers. Choose **CLI default**, a listed model, or **Custom model** to enter an ID. Codex and Antigravity load their model catalogs from the CLI and provide a refresh button. Claude offers official CLI aliases; their availability depends on your account and CLI settings. Your current selection is retained if discovery fails.

The **CLI executable** field accepts `claude` / `codex` / `agy` or an absolute executable path, without arguments. If Obsidian cannot find the command, use the full path reported by `command -v claude`, `command -v codex`, or `command -v agy` (Windows: `where claude` / `where codex` / `where agy`). The executable must be directly launchable; Windows `.cmd` wrappers need the underlying executable.

Claude and Antigravity stream text deltas. Codex displays agent message snapshots as JSONL events arrive; `codex exec` does not guarantee token-by-token text updates. All three reuse Markdown protection, terminology, and the translation cache. Stop cancels the process and partial output is not cached. Requests time out after five minutes.

Each CLI runs in a temporary working directory with the document passed through stdin. Claude built-in tools and inherited MCP servers are disabled; Codex uses a read-only sandbox. Antigravity receives one JSONL user message through stdin and runs with terminal sandbox restrictions, plan mode, and slash command expansion disabled. CLI authentication, account limits, global settings, hooks, and any CLI-managed records remain governed by that CLI; the plugin does not copy credentials or diagnostics into its settings or cache.

## Installation

Obsidian LLM Translate requires Obsidian 1.11.4 or later.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from a release.
2. Create `<vault>/.obsidian/plugins/llm-translate/`.
3. Copy the three files into that directory.
4. Reload Obsidian and enable **Obsidian LLM Translate** under **Community plugins**.

### Usage

1. Open **Settings → Obsidian LLM Translate**.
2. Select a CLI provider, executable path, optional model, and target language.
   Optionally enter a JSON terminology dictionary. Entries whose source and target are identical are preserved without translation.
3. Open a Markdown note.
4. Run **Open translation view** from the command palette or select the ribbon language icon.
5. Select the first and last outline headings, then select **Translate**. Opening the view never starts an CLI invocation automatically.

An exact cached translation opens without an CLI invocation. If the note, target language, provider, model, executable path, or translation prompt version changes, the old result remains visible and is only replaced when you select **Retranslate**.

## Privacy and storage

- Note content is sent only when a new translation or explicit retranslation is requested.
- Documents are passed to the selected CLI, which connects to its configured model provider.
- Authentication is managed by the CLI. The plugin does not retrieve or store credentials.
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

Obsidian LLM Translateは、開いているObsidianノートをCLI経由で翻訳し、右分割に読み取り専用で表示するデスクトップ専用プラグインです。

### 主な機能

- デスクトップ版ではClaude Code CLI（`claude -p`）とCodex CLI（`codex exec`）、Antigravity CLI（`agy`）にも対応
- アウトラインで指定した開始見出しから終了見出しまでを翻訳
- 開いている翻訳ビューはアクティブなMarkdownノートへ追従し、自動では翻訳を開始しない
- 原文と翻訳のスクロールを常に同期
- ClaudeとAntigravityは生成途中の本文を表示し、Codexは回答イベント単位で更新
- 翻訳中の停止ボタンで通信を中断し、途中結果をキャッシュせず破棄
- frontmatter、コード、数式、URL、タグ、コメント、埋め込み、リンク先を保持
- ノート全体を1回のリクエストで翻訳
- 翻訳は端末ローカルのIndexedDBへ保存し、Vaultにはファイルを作成しない
- 原文や設定の変更後も以前の翻訳を表示し、明示的に再翻訳するまでCLIを実行しない
- 各CLIのログインを使用し、プラグインでAPIキーを管理しない
- 設定画面のJSON用語辞書に対応。同じ語への変換は翻訳せず保持

### CLIの利用

ターミナルでClaude Code、Codex、またはAntigravity（`agy`）をインストールしてログインした後、設定のプロバイダーからCLIを選択します。APIキーの入力は不要です。モデルは「CLIの既定モデル」、一覧の候補、または「カスタムモデル」から選択します。CodexとAntigravityはCLIから一覧を取得でき、更新ボタンも用意しています。Claudeは公式のモデル別名を選択できます。利用可否はアカウントとCLI設定によります。一覧の取得に失敗しても保存済みのモデルは保持されます。「CLI実行ファイル」には実行ファイル名か絶対パスを引数なしで指定してください。見つからない場合は `command -v claude` / `command -v codex` / `command -v agy` の結果を使用します。

ClaudeとAntigravityは生成途中の本文を表示します。Codexは回答メッセージのイベント単位で表示し、文字単位の更新は保証されません。停止ボタンでプロセスを終了し、途中結果はキャッシュしません。5分でタイムアウトします。CLIは一時ディレクトリで実行し、原文は標準入力に渡します。Antigravityはサンドボックスとplanモードを指定し、スラッシュコマンドの展開を無効化します。認証・利用枠・グローバル設定・フック・CLI側の記録は各CLIの設定に従います。

### プライバシー

翻訳を実行したノート本文は、選択したCLIを通じてモデルの提供元へ送信されます。利用前にプライバシーおよびデータ保持条件を確認してください。このプラグインにテレメトリーや独自サーバーはありません。

認証情報は各CLIが管理し、プラグインは取得・保存しません。翻訳キャッシュは設定画面からすべて削除できます。

## License

[MIT](LICENSE)
