# CLI（`@seiton/cli`）の公開手順

- 公開先: npm registry の [`@seiton/cli`](https://www.npmjs.com/package/@seiton/cli)
- ワークフロー: `.github/workflows/publish-cli.yml`

`cli-vX.Y.Z` のタグを push すると、GitHub Actions がパッケージを作り、動作を確かめて npm に仮置き（`npm stage publish`）する。**この時点では公開されない。** メンテナが 2 要素認証で承認すると公開される。

npm への認証は Trusted Publishing（GitHub Actions の OIDC）で行い、長期トークンはリポジトリに置かない。CLI は利用者の API トークンを扱うため、タグの作成やワークフローの乗っ取りだけでは公開できないようにしている。

## 初回だけ行う設定

Trusted Publishing は npm に存在するパッケージにしか設定できないため、最初のバージョンは手元から公開する。npm 11.15.0 以上と、2 要素認証を有効にした npm アカウントが必要。

1. npm で organization `seiton` を作成する（`@seiton` スコープの確保）
2. 最初のバージョンを公開する

   ```bash
   git switch main && git pull && pnpm install --frozen-lockfile
   out=$(mktemp -d)
   pnpm --filter @seiton/cli run package:check "$out"
   npm login
   npm publish "$out"/*.tgz --access public
   ```

3. Trusted Publishing を設定する。CI には仮置きだけを許可し、直接の公開（`--allow-publish`）は許可しない

   ```bash
   npm trust github @seiton/cli --file publish-cli.yml --repo sota1235/seiton --allow-stage-publish
   ```

   設定は 2 日以内に一度使わないと失効する。すぐに次のバージョンを出さない場合は、出す直前に設定する
4. npmjs.com のパッケージ設定の Publishing access で、トークンによる公開を禁止する（**Require two-factor authentication and disallow tokens**）

## 新しいバージョンを公開する

1. `apps/cli/package.json` の `version` を上げる PR を作り、`main` にマージする
2. マージしたコミットにタグを付けて push する

   ```bash
   git switch main && git pull
   git tag cli-v0.2.0 && git push origin cli-v0.2.0
   ```

3. `Publish CLI` ワークフローの完了後、内容を確認して承認する

   ```bash
   npm stage list @seiton/cli
   npm stage download <stage-id>   # 中身を確認する場合
   npm stage approve <stage-id>    # 2 要素認証のあと公開される。取りやめるなら reject
   ```

`0.2.0-beta.1` のようなプレリリースは `next` タグで仮置きされ、`npm install -g @seiton/cli` の対象にはならない。

## 社内の registry で配布する

公開物は公開先を固定していない（`publishConfig` を設定していない）ため、同じ tarball をそのまま別の registry に公開できる。

```bash
npm pack @seiton/cli@0.2.0
npm publish ./seiton-cli-0.2.0.tgz --registry https://<社内 registry の URL>
```

npm registry をプロキシできる社内 registry なら、公開し直さずにプロキシ経由でインストールしてもよい。

利用者は `.npmrc` で `@seiton` の取得先だけを切り替える。`commander` などの依存パッケージは通常の取得先から入る。

```ini
@seiton:registry=https://<社内 registry の URL>
```

独自の変更を加えて配布する場合は、公開版と取り違えないよう `apps/cli/package.json` の `name` を自社のスコープに変える。
