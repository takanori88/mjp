# Publishing the source

[日本語](../ja/RELEASING.md)

The first publication is source-only, for macOS Apple Silicon. It does not include prebuilt executables, a Homebrew package, or an installer. The repository owner controls commits, pushes, tags, releases, and visibility changes.

## Local verification

Use the tool versions in [README.md](../../README.md), and run from the repository root:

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

`npm test` includes `tests/versioning.test.mjs`, which verifies that all six release version values agree and use `X.Y.Z` without leading zeros (currently 0.2.0). Confirm that the built executable prints exactly `mjp 0.2.0` followed by a newline for both `--version` and `-V`. On the target Mac, check window rendering, close shortcuts, live reload, and launching from a path containing spaces. The command-line and automated test results do not replace these GUI checks.

## Versioning and source releases

Use SemVer. Before 1.0, increment the minor version for new features or behavior changes, and the patch version for bug fixes alone. Bump versions only when preparing a release, rather than for every PR. The first release is `v0.2.0`, distinguishing the version with configuration support and subsequent additions, including Mermaid, from the installed 0.1.0 build.

Keep these six values in five tracked files equal:

- `package.json`: `version`.
- `package-lock.json`: top-level `version` and `packages[""].version`.
- `src-tauri/Cargo.toml`: `[package].version`.
- `src-tauri/Cargo.lock`: `version` in the `mjp` package block.
- `src-tauri/tauri.conf.json`: `version`.

Generated files such as `node_modules/.package-lock.json` are outside this contract. `tests/versioning.test.mjs` checks the tracked values through `npm test`.

1. Prepare a version-bump PR. For 0.2.0, run `npm version 0.2.0 --no-git-tag-version --ignore-scripts --offline`, edit the Cargo package version, then run `cargo metadata --offline --format-version 1 --manifest-path src-tauri/Cargo.toml > /dev/null` from the repository root to update Cargo.lock. Set the Tauri version to match. For later releases, substitute the chosen version. Verify that the lockfile changes affect only mjp's own versions and that no dependency versions change.
2. Complete the local checks above and merge the PR into `main`.
3. After owner approval, the repository owner creates an annotated `vX.Y.Z` tag on the merged `main` commit (`v0.2.0` for the first release) and publishes the tag.
4. After owner approval, the repository owner creates the GitHub Release from that tag, with source only and no binary attachments. Write the release description in English, summarizing the PRs merged since the previous release; for the first release, summarize the changes included so far.

Keep release history only in GitHub Releases, without a `CHANGELOG.md`, so the release description has one maintained home. Creating the tag and GitHub Release happens after the version-bump PR is merged and is outside that PR.

## Dependency updates and CI

[Dependabot](../../.github/dependabot.yml) checks Cargo in `src-tauri`, npm at the root, and GitHub Actions on the first day of each month, with at most five open version-update PRs per ecosystem. Minor and patch updates are combined into one PR per ecosystem; each major update gets its own PR. Security updates are opened separately from this schedule. Review and merge updates manually after CI succeeds; automatic merging is not enabled by this configuration. For a grouped PR, check the release notes of each listed dependency, and check the app on a Mac when the group includes Tauri, notify, or a rendering dependency. If one dependency blocks the group, handle that dependency separately so the others can proceed.

The [CI workflow](../../.github/workflows/ci.yml) runs on pull requests, including Dependabot PRs, and pushes to `main`. The `macOS checks` job uses a macOS 15 Apple Silicon runner, Node.js from `package.json`'s supported range, and Rust 1.99.0 with rustfmt and Clippy. It installs with `npm ci`, runs the existing tests and frontend build, then checks Rust formatting, Clippy with warnings denied, and Rust tests. It then checks the generated capabilities for the normal build, runs `cargo check --locked --features perf` and checks the perf capabilities, and runs `cargo check --locked` and checks the restored normal capabilities. Cargo checks use the committed lockfile. This is the selected CI toolchain, not verification of every Rust version allowed by the manifest.

Pull requests skip the Cargo cache, formatting, Clippy, Rust test, and capability steps when they change none of `src-tauri`, `.cargo`, `rust-toolchain`, `rust-toolchain.toml`, `.github/workflows/ci.yml`, and `tests/check-capabilities.mjs`. The run summary says so, and `macOS checks` still reports a result. Pushes to `main` always run every step, so check that run after merging such a pull request.

GitHub's Actions are pinned to full commit SHAs. npm downloads and Cargo registry/index/Git downloads are cached; installed modules and compiled artifacts are rebuilt. The workflow uses a read-only repository token, does not persist checkout credentials, and requires no repository secrets. It does not publish releases or perform signing or notarization. Keep the existing dependency graph, alerts, and Dependabot security-update settings.

After the reviewed configuration reaches the default branch:

1. In **Settings → Actions → General**, ensure GitHub Actions and the `actions/checkout`, `actions/setup-node`, and `actions/cache` actions are allowed. Read-only workflow permissions are sufficient; PR write permissions and secrets are unnecessary.
2. Check a PR run and the `main` push run in **Actions → CI**, including a real Dependabot update when one is available. A local test result does not confirm a hosted workflow run.
3. In **Insights → Dependency graph → Dependabot**, verify all three update jobs are recognized and inspect their update logs. Version updates start from the default-branch configuration. The five-PR cap applies to version updates; security updates have separate limits.
4. To enforce the workflow, use **Settings → Rules → Rulesets** to create an active branch ruleset for `main`, require a pull request and the successful `macOS checks` status, and keep automatic merging disabled. Select the check after it has run. Ruleset availability depends on repository visibility and your GitHub plan; see [GitHub's ruleset documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository).

## Owner publication steps

1. Review the local diff, the MIT copyright notice, and [third-party dependency scope](THIRD_PARTY.md).
2. Inspect the complete set of branches and tags that will become visible, including deleted files in their history. Review author metadata and repository attachments as well as the current source.
3. Stage only intended source and documentation. Check the staged file list; do not include generated binaries, dependency directories, local notes, or credentials. A Git source snapshot is preferable to zipping the entire working folder.
4. Commit and push the reviewed changes when ready. Keep the current history unless there is a concrete reason to rewrite it.
5. Change repository visibility in GitHub, then check the repository and README from a signed-out browser. After merging the version-bump PR, follow the versioning and source release steps above to tag `v0.2.0` and create the GitHub Release with owner approval.

## Later binary distribution

Before uploading binaries, prepare complete license notices and corresponding-source information, choose the signing and notarization policy, verify the downloaded artifact on another Mac, and document that installation path. Validate the final executable for build-machine paths and produce checksums. These steps are deferred for the source-only publication.
