# asc-mcp

[English](./README.md) | 日本語

[![npm](https://img.shields.io/npm/v/@hiruge/asc-mcp)](https://www.npmjs.com/package/@hiruge/asc-mcp)
[![license](https://img.shields.io/github/license/Hiru-ge/asc-mcp)](./LICENSE)

App Store Connect API 用の非公式MCPサーバー。Claude CodeなどのMCP対応エージェントから、リリース、審査提出、TestFlight、ASO分析、アプリ内課金まで、自分のアプリの運営を会話で進められる。318ツールを備える。

```bash
claude mcp add app-store-connect \
  -e ASC_KEY_ID=xxx -e ASC_ISSUER_ID=xxx -e ASC_PRIVATE_KEY_PATH=/path/to/AuthKey_xxx.p8 \
  -- npx -y @hiruge/asc-mcp
```

あとはエージェントにそのまま頼むだけ

> 直近のカスタマーレビューを5件見せて

> バージョン1.4.0を作って、更新内容を入れて、最新ビルドを紐付けて審査に出して

> 「家計簿 無料」で検索したときのうちのアプリの順位は？

公式のApp Store Connect向けMCPサーバーはまだない。このMCPサーバーを使えば、読み取り専用のレポートにとどまらず、リリースから審査提出までの一連の作業をAIに任せられるようになる。

## できること

- リリース: バージョン作成、ローカライズ、ビルド紐付け、審査情報、審査提出、手動・自動・予約・段階的リリース
- スクリーンショット: セット作成、ローカル画像のアップロード、削除
- TestFlight: グループ、テスター、What to Test、外部テスト審査
- アプリ内課金: 消耗型・非消耗型の作成、ローカライズ、価格、配信国、審査提出
- フィーチャーのノミネート: 一覧、取得、作成、更新、削除
- 価格と配信国: 価格ポイント、価格スケジュール、国別の配信可否
- プロダクトページ: Product Page Optimization、カスタムプロダクトページ
- レビュー: 取得（並び順・国・星評価でフィルタ）とデベロッパー返信
- ASO分析: キーワード検索順位（認証不要）、Analytics Reports、売上レポート
- 診断: クラッシュ・ハングのログ、起動時間などのパフォーマンス指標
- サブスクリプション: グループ、ローカライズ、価格、配信国、各種オファー、オファーコード、審査提出
- アプリ内イベント: 作成、ローカライズ、画像と動画のアップロード、削除
- Game Center: 達成項目とリーダーボードの作成、バージョン、ローカライズ、画像
- Xcode Cloud: ワークフロー、ビルドの開始、成果物、テスト結果
- Webhook: 作成、更新、削除、テスト送信、再送
- 証明書とプロビジョニング: Bundle ID、証明書、デバイス、プロファイル
- ユーザー管理: 招待、権限変更、削除
- 財務レポート: 地域と月を指定した取得

アプリの新規登録、Appのプライバシーの回答、審査のメッセージ、契約と税務と銀行口座は、APIが提供していないため対象外。

追加分のツールは `scripts/operations.txt` に1行ずつ定義し、`python3 -I scripts/generate-tools.py <openapi.oas.json>` で[Appleの公式定義](https://developer.apple.com/sample-code/app-store-connect/app-store-connect-openapi-specification.zip)から生成する。

## セットアップ

1. [App Store Connect](https://appstoreconnect.apple.com/) の Users and Access > Integrations > App Store Connect API > Team Keys でAPIキーを作り、`.p8` をダウンロードする。`.p8` は一度しかダウンロードできない。同じページの Issuer ID と Key ID も控える。ロールは売上レポートまで使うなら Admin、使わないなら App Manager でよい。
2. 上のコマンドを実行する。Claude Desktop、Cursorなど JSON で設定するクライアントは、次の形で登録する。

```json
{
  "mcpServers": {
    "app-store-connect": {
      "command": "npx",
      "args": ["-y", "@hiruge/asc-mcp"],
      "env": {
        "ASC_KEY_ID": "xxx",
        "ASC_ISSUER_ID": "xxx",
        "ASC_PRIVATE_KEY_PATH": "/path/to/AuthKey_xxx.p8"
      }
    }
  }
}
```

| 環境変数 | 必須 | 説明 |
|---|---|---|
| `ASC_KEY_ID` | 必須 | APIキーのKey ID |
| `ASC_ISSUER_ID` | 必須 | Issuer ID |
| `ASC_PRIVATE_KEY_PATH` | 必須 | `.p8` ファイルの絶対パス |
| `ASC_VENDOR_NUMBER` | 任意 | 売上レポート用。Payments and Financial Reports ページに表示される数字 |

ソースから動かす場合は、クローンして `npm install && npm run build` を実行し、コマンドを `node /path/to/asc-mcp/dist/index.js` に置き換える。

## ツール数を絞る（任意）

設定しなくても318ツール全部が使える。ツール数に上限があるクライアントや、コンテキストを節約したい場合は、環境変数 `ASC_TOOLSETS` に読み込む分野をカンマ区切りで指定する。

```
ASC_TOOLSETS=release,testflight,reviews,analytics
```

指定できる分野は `release` `testflight` `reviews` `analytics` `monetization` `marketing` `game-center` `xcode-cloud` `webhooks` `provisioning` `users`。

## セキュリティ上の注意

レビュー本文は第三者が自由に書ける。そこに仕込まれた指示にエージェントが従い、`asc_reply_to_review` で公開返信を投稿する経路がありうる。審査提出、公開、価格変更、配信国変更、削除、ユーザー招待、証明書の発行と失効のツールも含めて、自動承認に入れず、実行前に内容を確認すること。

## 免責事項

非公式のオープンソースプロジェクトで、Apple Inc.とは無関係。Apple・App Store Connect・iTunesは各社の商標。

## ライセンス

[MIT](./LICENSE)
