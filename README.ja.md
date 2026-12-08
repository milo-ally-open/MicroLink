# MicroLink

<p align="center"><img src="src/renderer/src/assets/app-icon-rounded.png" alt="MicroLink ロゴ" width="112"></p>
<p align="center"><strong>選択した ACP Harness と Agent をつなぐデスクトップワークスペース。</strong></p>
<p align="center"><a href="README.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.en.md">English</a></p>
<p align="center"><a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-blue.svg" alt="Apache License 2.0"></a> <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-informational" alt="Windows, macOS, Linux"></p>

MicroLink は、ワークスペース、チャット、設定可能な Agent を整理するローカル動作の Electron デスクトップアプリです。ACP クライアントとして外部 Harness サービスに接続します。Codex と DeepSeek Harness は接続プロファイルとして用意されていますが、各 ACP サービスは別途インストールして設定してください。画面は簡体字中国語、日本語、英語に対応しています。

## 主な機能

- ローカルのプロジェクトフォルダーと複数のチャットをワークスペースで管理。
- Harness ごとに Agent インスタンスを設定。モデル、指示、アバター、Tools、MCP、Skills、Plugins に対応。
- チャットに参加する Agent を選び、`@` で特定の Agent を指定。
- ローカル MCP ツールを介して Agent 間で宛先指定の協業メッセージを送受信。
- 画像やファイルを添付し、対応形式をプレビューして、ワークスペース内のパスを Agent に渡す。
- Harness の機能一覧を確認し、読み取り専用と設定可能な機能を区別。
- Harness アダプターが対応する場合、アカウント使用量をリアルタイム表示。
- ワークスペース、チャット、プロフィール、言語、Agent 設定をローカル SQLite に保存。

## 開発

要件: Node.js 24.22.3 以上、26.13.1 以上、またはサポート対象の新しいメジャーバージョン。対象 OS で依存関係をインストールして開発版を起動します。

```sh
npm ci
npm run dev
```

主な確認コマンド:

```sh
npm run typecheck
npm run test:architecture
npm run build
```

## インストーラーのビルド

各 OS のネイティブ環境でビルドしてください。

```sh
npm run package:win    # Windows x64 NSIS → release/win/
npm run package:mac    # macOS DMG → release/mac/
npm run package:linux  # Linux AppImage / DEB → release/linux/
```

Windows のビルドスクリプトは Node ランタイムを固定・検証し、パッケージの起動確認を実行します。macOS の署名と公証はビルド環境の証明書に依存します。詳細は[実行手順](docs/RUNBOOK.md)、[プラットフォーム互換性](docs/PLATFORM-COMPATIBILITY.md)、[アーキテクチャ](docs/ARCHITECTURE.md)を参照してください。

## ローカルデータとプライバシー

開発時のデータは既定で `.dev-microlink-data/` に、インストール版のデータは OS のユーザーデータ領域にある `MicroLink/` に保存されます。Harness と認証情報は設定されたローカルのアプリ用ホームで管理します。チャット添付ファイルは連携ワークスペース内の `.microlink/attachments/` にコピーされ、アプリのデータベースをリセットしても自動削除されません。認証情報、実際のチャット履歴、添付ファイル、端末固有のパスをコミットしないでください。

## ライセンスと商標

MicroLink のソースコードは [Apache License 2.0](LICENSE) に基づきます。このライセンスは MicroLink の名称やロゴの商標使用権を付与しません。第三者のプロバイダーロゴと依存パッケージは各自の条件に従います。ロゴの出典は [`provider-brand-sources.md`](src/renderer/src/assets/provider-brand-sources.md) に記載しています。

## セキュリティ

Issue やスクリーンショットに API キー、認証情報、実際の会話、ワークスペース添付ファイル、個人のファイルパスを含めないでください。脆弱性はリポジトリのメンテナーへ非公開で報告してください。
