# AI Clock Bridge

**AI Clock Bridge は、Windows のタスクバー時計へ小さなローカル状態スナップショットを書き出す Token Monitor のバックグラウンドプラグインです。** タスクバーを置き換えず、フローティングウィンドウを追加せず、Agent の生ログを走査せず、ネットワーク通信も行いません。

![AI 推定レートを表示するタスクバー時計](docs/images/taskbar-weighted.png)

`~` は、最近のリクエストを所要時間で重み付けした出力推定であり、トークン単位のリアルタイム速度でも並列リクエストの合計スループットでもないことを示します。

Token Monitor **0.109.0** と Windows 10/11 x64 に対応します。プラグインをインポートしてバックグラウンド実行を有効にした後、Windhawk で [`windhawk/taskbar-clock-ai-local.wh.cpp`](windhawk/taskbar-clock-ai-local.wh.cpp) をローカル mod として作成してください。状態ファイルは通常 `%APPDATA%\Token Monitor\plugin-data\ai-clock-bridge\ai-status.json` です。時計には `AI ~%ai_tps%` などを設定できます。

プラグインは本日の usage と sessions のキャッシュだけを読み、プロンプト、応答、API キー、セッション名、ファイルパスを状態ファイルへ書きません。現在のデータ源には逐次トークン計数や正規化された並列合計がないため、真の瞬間速度として表示しません。

プラグインのオリジナルコードは MIT、Windhawk 派生ソースは GPL-3.0-only です。詳細は [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) を参照してください。

[変更履歴](CHANGELOG.ja.md) · [すべてのプラグイン](../../README.ja.md)
