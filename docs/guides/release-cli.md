# CLI（`@sota1235/seiton-cli`）の公開手順

- 公開先: npm registry の [`@sota1235/seiton-cli`](https://www.npmjs.com/package/@sota1235/seiton-cli)
- ワークフロー: `.github/workflows/tagpr-cli.yml`（リリース PR とタグ）、`.github/workflows/publish-cli.yml`（npm への仮置き）

公開までの流れは次のとおり。人がするのは 2 と 4 だけ。

1. CLI に関わる変更が `main` に入ると、tagpr がリリース PR を作る（あれば更新する）。PR には、バージョンの変更と `apps/cli/CHANGELOG.md` が入る
2. リリース PR をマージすると、tagpr が `apps/cli/vX.Y.Z` のタグと GitHub Release を作る
3. タグが付くと、GitHub Actions がパッケージを作り、動作を確かめて npm に仮置き（`npm stage publish`）する。**この時点では公開されない**
4. メンテナが 2 要素認証で承認すると公開される

タグの形と、app 本体と分けている理由は [ADR 039](../adr/039-release-tags-per-product.md) を参照。

npm への認証は Trusted Publishing（GitHub Actions の OIDC）で行い、長期トークンはリポジトリに置かない。CLI は利用者の API トークンを扱うため、タグの作成やワークフローの乗っ取りだけでは公開できないようにしている。

## 初回だけ行う設定

Trusted Publishing は npm に存在するパッケージにしか設定できないため、最初のバージョンは手元から公開する。npm 11.15.0 以上と、2 要素認証を有効にした npm アカウントが必要。

1. npm にログインし、`sota1235` のアカウントであることを確かめる（`@seiton` スコープは別の利用者のものなので使えない）

   ```bash
   npm login --registry=https://registry.npmjs.org/
   npm whoami --registry=https://registry.npmjs.org/   # sota1235
   ```

   ユーザー名とパスワードを聞かれて 403 になるときは、`npm config get registry` が `https://registry.npmjs.org/` 以外を指していないかを確かめる

2. 最初のバージョンを公開する

   ```bash
   git switch main && git pull && pnpm install --frozen-lockfile
   pnpm --filter @sota1235/seiton-cli run build
   pnpm --filter @sota1235/seiton-cli run package:check
   out=$(mktemp -d)
   pnpm --filter @sota1235/seiton-cli pack --pack-destination "$out"
   tar tzf "$out"/*.tgz   # package/dist/index.js が入っていること
   npm publish "$out"/*.tgz --access public --registry=https://registry.npmjs.org/
   ```

   `build` を先に実行するのは、pnpm で `ignoreScripts` を有効にしていると `pack` のときに自動でビルドされず、`dist` が入らないため

3. 公開されたことを確かめる

   ```bash
   npm view @sota1235/seiton-cli version --registry=https://registry.npmjs.org/   # 公開したバージョン
   ```

   公開の直後は、404 や仮のバージョン `0.0.0-stage` が返ることがある。数分待っても変わらないときは、仮置きされて承認を待っていないかを `npm stage list @sota1235/seiton-cli` で確かめる。一覧にあれば、`npm stage download <stage-id>` で中身を確かめてから `npm stage approve <stage-id>` で公開する
4. GitHub のリポジトリ設定で、公開を始められる人と場所を絞る
   - **Environments** に `npm` を作り、Deployment branches and tags を `apps/cli/v*` のタグだけに限定する
   - **Rulesets** でタグ `apps/cli/v*` の作成・更新・削除を制限し、Bypass list に管理者と octo-sts の GitHub App だけを入れる。これが無いと、書き込み権限を持つ人なら誰でも `main` にないコードを仮置きできる
5. Trusted Publishing を設定する。CI には仮置きだけを許可し、直接の公開（`--allow-publish`）は許可しない

   ```bash
   npm trust github @sota1235/seiton-cli --file publish-cli.yml --repo sota1235/seiton --env npm --allow-stage-publish
   ```

   設定は 2 日以内に一度使わないと失効する。すぐに次のバージョンを出さない場合は、出す直前に設定する
6. npmjs.com のパッケージ設定の Publishing access で、トークンによる公開を禁止する（**Require two-factor authentication and disallow tokens**）
7. リリース PR とタグを自動で作れるようにする
   - [octo-sts の GitHub App](https://github.com/apps/octo-sts/installations/new) を、このリポジトリで使えるようにする。tagpr に短命なトークンを渡すために使う。渡す条件は `.github/chainguard/tagpr-cli.sts.yaml` にあり、`main` の `tagpr-cli.yml` に限定している
   - 起点になるタグを 1 つだけ手で付ける。0.2.0 は `package.json` が先に上がっているので、このタグで公開まで進む

     ```bash
     git switch main && git pull
     git tag apps/cli/v0.2.0 && git push origin apps/cli/v0.2.0
     ```

   `apps/cli/v*` のタグが 1 つもない間、tagpr は何もしない

## 新しいバージョンを公開する

CLI が新しい API を使う場合は、先に web をデプロイする（0.2.0 のログインには、リフレッシュトークンに対応した web が必要）。

1. リリース PR（`[apps/cli] Release for vX.Y.Z`）のバージョンと変更履歴を確かめる
   - 標準ではパッチが上がる。マイナーやメジャーを上げるときは、`tagpr:minor` / `tagpr:major` のラベルを付けて `tagpr (CLI)` ワークフローを再実行するか、PR の `apps/cli/package.json` を直接書き換える
   - 変更履歴には、`cli` ラベルの付いた PR のタイトルが載る。ラベルは変更したファイルから自動で付く。fork からの PR には付かないので、手で付ける
2. リリース PR をマージする。タグが付き、`Publish CLI` ワークフローが動く
3. `Publish CLI` ワークフローの完了後、仮置きされたものが意図したコードから作られたことを確かめる。**承認は不正な公開を止める最後の機会なので、省略しない**

   ```bash
   git fetch origin main --tags --force
   git merge-base --is-ancestor apps/cli/v0.2.0 origin/main && echo OK   # タグが main のコミットを指している
   npm stage list @sota1235/seiton-cli
   npm stage download <stage-id>
   sha256sum sota1235-seiton-cli-0.2.0.tgz   # ワークフローの Summary に出ている値と一致する（macOS は shasum -a 256）
   ```

4. 承認する。2 要素認証のあと公開される（取りやめるなら `npm stage reject <stage-id>`）

   ```bash
   npm stage approve <stage-id>
   ```

`0.2.0-beta.1` のようなプレリリースは `next` タグで仮置きされ、`npm install -g @sota1235/seiton-cli` の対象にはならない。公開済みより古いバージョンを出そうとすると、`latest` が巻き戻らないよう npm がエラーにする。

仮置きを取りやめたバージョンの番号は、タグと GitHub Release が残るため使い回さない。直したものは次のバージョンとして出す。

## 社内の registry で配布する

公開物は公開先を固定していない（`publishConfig` を設定していない）ため、同じ tarball をそのまま別の registry に公開できる。

```bash
npm pack @sota1235/seiton-cli@0.2.0
npm publish ./sota1235-seiton-cli-0.2.0.tgz --registry https://<社内 registry の URL>
```

npm registry をプロキシできる社内 registry なら、公開し直さずにプロキシ経由でインストールしてもよい。

利用者は `.npmrc` で `@sota1235` の取得先だけを切り替える。`commander` などの依存パッケージは通常の取得先から入る。

```ini
@sota1235:registry=https://<社内 registry の URL>
```

独自の変更を加えて配布する場合は、公開版と取り違えないよう `apps/cli/package.json` の `name` を自社のスコープに変える。
