# ソースの公開手順

[English](../en/RELEASING.md)

初回は macOS Apple Silicon 向けのソースのみを公開します。ビルド済み実行ファイル、Homebrew パッケージ、インストーラーは含みません。コミット、プッシュ、タグ、リリース、公開設定の操作はリポジトリ所有者が行います。

## ローカル検証

[README.md](README.md) のツールバージョンを用い、リポジトリのルートで実行します。

```sh
npm ci
npm test
npm run build
cargo fmt --all --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --all-targets --locked --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
node tests/check-capabilities.mjs
npm run build:release -- --bundles app -- --locked
./src-tauri/target/release/mjp --version
./src-tauri/target/release/mjp --help
./src-tauri/target/release/mjp README.md
```

`npm test` に含まれる `tests/versioning.test.mjs` が、リリース番号の6つの値の一致と、先頭ゼロのない `X.Y.Z` 形式を検査します（現在は 0.2.0）。ビルドした実行ファイルの `--version` と `-V` が、どちらも `mjp 0.2.0` と末尾の改行だけを出力することを確認します。対象の Mac で表示、終了キー、自動更新、空白を含むパスからの起動を確認してください。CLI と自動テストの結果は、これらの GUI 確認を代替しません。

## 番号の管理とソースリリース

SemVer を使います。1.0 より前は、機能追加や振る舞いの変更でマイナー番号を、不具合修正だけならパッチ番号を上げます。PR ごとではなく、リリースを準備するときだけ番号を上げます。最初のリリースは `v0.2.0` とし、設定ファイル対応と、その後の Mermaid などの追加を含む版を、インストール済みの 0.1.0 と区別します。

追跡対象の5ファイルにある次の6つの値を同じ番号に保ちます。

- `package.json`: `version`。
- `package-lock.json`: トップレベルの `version` と `packages[""].version`。
- `src-tauri/Cargo.toml`: `[package].version`。
- `src-tauri/Cargo.lock`: `mjp` パッケージのブロックの `version`。
- `src-tauri/tauri.conf.json`: `version`。

`node_modules/.package-lock.json` などの生成物は対象外です。追跡対象の値は `npm test` に含まれる `tests/versioning.test.mjs` で確かめます。

1. 番号を上げる PR を準備します。0.2.0 では `npm version 0.2.0 --no-git-tag-version --ignore-scripts --offline` を実行し、Cargo のパッケージ番号を編集した後、リポジトリのルートで `cargo metadata --offline --format-version 1 --manifest-path src-tauri/Cargo.toml > /dev/null` を実行して Cargo.lock を更新します。Tauri の番号も揃えます。以降は選んだ番号に読み替えます。lock ファイルの差分が mjp 自身の番号だけで、依存物の版が変わっていないことを確認します。
2. 上記のローカル検証を完了し、PR を `main` にマージします。
3. 持ち主の承認後、リポジトリ所有者がマージ後の `main` のコミットに注釈付きの `vX.Y.Z` タグ（初回は `v0.2.0`）を付け、タグを公開します。
4. 持ち主の承認後、リポジトリ所有者がそのタグから GitHub Release を作成します。ソースのみとし、バイナリは添付しません。説明は英語で、前回のリリース以降にマージした PR の要点を書きます。初回は、それまでに含まれる変更の要点をまとめます。

変更履歴の保守先を1つにするため、GitHub Releases だけに記載し、`CHANGELOG.md` は置きません。タグと GitHub Release の作成は、番号を上げる PR のマージ後に行い、その PR には含めません。

## 依存関係の更新と CI

[Dependabot](../../.github/dependabot.yml) は `src-tauri` の Cargo、ルートの npm、GitHub Actions を毎月1日に確認し、バージョン更新 PR はエコシステムごとに最大5件まで開きます。マイナー更新とパッチ更新はエコシステムごとに1つの PR にまとめ、メジャー更新はそれぞれ個別の PR にします。セキュリティ更新はこの予定とは別に開かれます。CI 成功後に人間がレビューして手動マージします。この設定では自動マージを有効にしません。まとめた PR では、含まれる依存物ごとにリリースノートを確認し、Tauri、notify、表示に関わる依存物を含む場合は Mac の実機でもアプリを確認します。1つの依存物が原因でまとめた PR を進められない場合は、その依存物を個別に扱い、残りを先に進めます。

[CI ワークフロー](../../.github/workflows/ci.yml) は Dependabot を含む PR と `main` への push で動作します。`macOS checks` ジョブは macOS 15 Apple Silicon Runner、`package.json` の対応範囲の Node.js、rustfmt と Clippy を含む Rust 1.99.0 を使用します。`npm ci`、既存テスト、フロントエンドビルドの後、Rust のフォーマット、警告をエラーとする Clippy、Rust テストを実行します。続いて通常ビルドの生成済み capability を検査し、`cargo check --locked --features perf` と perf 用の検査、`cargo check --locked` と通常ビルドへ戻した後の検査を実行します。Cargo の検証ではコミット済みロックファイルを使用します。これは CI に選んだツールチェーンであり、マニフェストが許容する全 Rust バージョンを検証するものではありません。

PR が `src-tauri`、`.cargo`、`rust-toolchain`、`rust-toolchain.toml`、`.github/workflows/ci.yml`、`tests/check-capabilities.mjs` のいずれも変えない場合、Cargo のキャッシュ、フォーマット、Clippy、Rust テスト、capability の各ステップを省きます。その旨を実行サマリーに表示し、`macOS checks` の結果は通常どおり報告します。`main` への push では常に全ステップを実行するので、そのような PR のマージ後はこの実行結果を確認してください。

GitHub 公式 Action は完全なコミット SHA で固定します。npm のダウンロードと Cargo のレジストリ・インデックス・Git ダウンロードをキャッシュし、インストール済みモジュールやコンパイル済み成果物は再構築します。リポジトリトークンは読み取り専用とし、checkout の認証情報を残さず、リポジトリシークレットを必要としません。Release 作成、署名、公証は行いません。既存の Dependency graph、各種アラート、Dependabot security updates の設定は維持します。

確認済みの設定がデフォルトブランチに入った後、以下を確認します。

1. **Settings → Actions → General** で GitHub Actions と `actions/checkout`、`actions/setup-node`、`actions/cache` の利用が許可されていることを確認します。ワークフロー権限は読み取り専用で十分で、PR 書き込み権限やシークレットは不要です。
2. **Actions → CI** で PR と `main` push の実行結果を確認し、Dependabot の実際の更新 PR ができた際も確認します。ローカルテストの成功は GitHub 上でのワークフロー成功を意味しません。
3. **Insights → Dependency graph → Dependabot** で3種類の更新ジョブが認識されることと更新ログを確認します。バージョン更新はデフォルトブランチの設定から動作します。PR 上限5件はバージョン更新に適用され、セキュリティ更新には別の上限があります。
4. 運用を強制する場合は **Settings → Rules → Rulesets** で `main` 向けの有効なブランチルールを作り、PR と `macOS checks` の成功を必須にして、自動マージは無効のままにします。チェックは一度実行された後に選択します。Ruleset の利用可否は公開状態と GitHub プランに依存します。[GitHub の説明](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository)を参照してください。

## 所有者が行う公開操作

1. ローカルの差分、MIT の著作権表示、[依存物の範囲](THIRD_PARTY.md)を確認します。
2. 公開対象の全ブランチとタグについて、削除済みファイルを含む履歴を確認します。現在のソースに加え、作成者のメタデータやリポジトリの添付物も対象にします。
3. 意図したソースと文書だけをステージします。一覧を確認し、生成バイナリ、依存ディレクトリ、ローカルのメモ、認証情報を含めません。作業フォルダ全体の ZIP より、Git のソーススナップショットを使用します。
4. 準備が整ったら、確認済みの変更をコミットしてプッシュします。書き換える具体的な理由がない限り、既存履歴を保持します。
5. GitHub で公開設定を変更し、ログアウトしたブラウザでリポジトリと README を確認します。番号を上げる PR のマージ後、上記の番号管理とソースリリースの手順に従い、持ち主の承認を得て `v0.2.0` のタグと GitHub Release を作成します。

## 後のバイナリ配布

バイナリをアップロードする前に、ライセンス表示と対応ソースの案内を揃え、署名・公証の方針を決め、別の Mac でダウンロードした成果物を確認し、そのインストール手順を記載します。完成した実行ファイルにビルド環境のパスが残っていないか調べ、チェックサムを作成します。これらはソースのみの初回公開では後の段階に回します。
