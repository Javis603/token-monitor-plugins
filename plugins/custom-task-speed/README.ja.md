# Task Speeds & Pure-White Bubble

Codex と Antigravity のタスク平均出力速度（tok/s）を集計し、Token Monitor のフローティングバブルやトレイで直近のアクティブツールアイコンとリアルタイムのコンテキスト使用率リングを表示するほか、Antigravity セッション一覧にサブエージェントのロール名を表示します。

## 互換性とインストール

- **Token Monitor**: `>=0.81.0`（Linux x64 の Token Monitor `0.100.0` で動作確認済み）。
- **プラットフォーム**: Linux x64 で検証済み。macOS および Windows の標準データパスにも対応コードを含みますが、両プラットフォームでの手動実機検証は未実施です。
- **対象ツール**: 同一マシン上のローカル Codex（`~/.codex` または `$CODEX_HOME`）および Antigravity（`~/.gemini/antigravity` / `~/.gemini/antigravity-ide`）データを読み取ります。別途 Node.js をインストールする必要はありません。

**設定 → プラグイン → ファイルからインストール** からプラグインフォルダー全体または `.tmplugin` をインポートし、確認のうえ有効化してください。

## ビューとウィジェット

- **Task speeds**（`page`、`home`、初回推奨：`page`）：現在のタスク・現在の会話・全会話の平均出力速度（出力トークン ÷ 実行時間。ツール待機を含み、ユーザーの待機時間は除外）とモデル別フィルターを表示し、パネル内限定で Linux の `<select>` ドロップダウン暗色コントラスト補正も備えます。
- **Active App Icon (White)**（`tray`）：直近のローカル活動に応じて Codex / Antigravity の白背景アイコンを自動切替します。
- **Active Context Usage**（`tray`）：現在アクティブなメイン会話のコンテキスト使用率リングと `使用量/上限` をリアルタイム表示します（`≥70%` で黄、`≥85%` で赤に変化し、サブエージェントは除外）。
- **Codex Task Speed (White)**、**Antigravity Task Speed (White)**、**Codex + Antigravity Speed (White)**（`tray`）：トレイ／フローティングバブル向けの白文字速度表示ウィジェット。
- **Antigravity Subagent Names**（`main.session.content`、`decorate`）：Antigravity サブエージェントセッションの既定ラベルを記録されたロール名に置き換えます。

## 設定

- **Auto-switch Floating Bubble layout**（デフォルト：オフ）：有効にすると、バックエンドが直近アクティブなツール（Antigravity または Codex）に合わせて、Token Monitor のカスタムフローティングバブルを **「アクティブツールアイコン＋クォータ · コンテキストリング · リアルタイム出力速度」** の 3 セクション構成へ自動切替します。

UI は英語・繁体字中国語・簡体字中国語に対応し、その他の言語では英語を表示します。

## データと実行

このプラグインは現在の OS ユーザー権限でローカル動作し、**外部へのネットワーク通信は一切行いません**。

- **読み取り専用ローカルファイル**：Token Monitor の `session-usage-archive.sqlite`、Codex のセッションおよび SQLite データベース（`~/.codex` または `$CODEX_HOME`）、Antigravity の会話／要約 DB およびモデルカタログ（`~/.gemini/antigravity`、`~/.gemini/antigravity-ide`、`~/.antigravity`）。
- **ローカル書き込み**：プラグイン管理下の `dataDirectory` に `active-client-state.json` を保存します。**Auto-switch Floating Bubble layout** を明示的に有効化した場合のみ、ホストの `app.updateSettings` 経由でフローティングバブル設定を更新します。

## ライセンスと保守

Elexs126 が保守するコミュニティプラグインであり、**OpenAI Codex または Google Antigravity の公式製品ではありません**。オリジナルコードおよびドキュメントは [MIT](LICENSE) ライセンスで提供されます。ブランドマークに関する表記は [SOURCE-NOTICE.md](SOURCE-NOTICE.md) を参照してください。

[更新履歴](CHANGELOG.ja.md) · [全プラグイン](../../README.ja.md)
