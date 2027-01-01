# デザインシステム

web アプリ（`apps/web`）の画面をそろえるための、部品・色・書き方のルール。そう決めた理由は [ADR 019](../adr/019-design-system-in-code.md) を参照。

- **部品**: `apps/web/src/components/ui/`。見本は Storybook（`pnpm storybook`）の `UI/`
- **色**: `apps/web/src/app/globals.css` のトークン

利用者は、期限切れや設定漏れのような「いつもと違うもの」を見つけて対応するために画面を開く。飾りや説明を減らし、対象の名前と、対応が必要な状態がすぐ目に入ることを優先する。

## 部品

| 部品 | 使うところ |
|---|---|
| `Page` / `PageHeader` | すべてのページの外枠と見出し。最大幅は全ページ共通で 1280px。ページごとに変えない |
| `Section` | 詳細ページの 1 まとまり |
| `DescriptionList` / `DescriptionItem` | 詳細ページの、項目名と値の組。未設定の値は「—」になる |
| `List` / `ListRow` | 名前と状態を見渡す一覧。行全体が詳細へのリンクになる。`Section` の中では `inSection` を付け、枠を重ねない |
| `SelectionBar` / `RowCheckbox` | 一覧から複数を選び、まとめて操作する。`RowCheckbox` は `ListRow` の `selection` に渡す |
| `Table` / `TableRow` / `RowLink` | 列をそろえて比べる一覧。`RowLink` を名前の列に置くと、行のどこを押しても開く。`Section` の中では `inSection` を付ける |
| `Pagination` | 一覧のページ送り |
| `Tabs` / `TabNav` | 一覧の切り替え。タブごとにページが分かれるときは `TabNav` に `tabClass()` を付けたリンクを並べる |
| `Button` / `IconButton` | すべての操作。`<Link>` をボタンの見た目にするときは `buttonClass()` |
| `Badge` | 対応が必要な状態と、名前だけでは分からない分類 |
| `TextField` / `Field` / `Input` / `Select` / `Textarea` / `SearchInput` | 入力欄と、一覧の検索欄。1 行の入力欄は、ラベルと補足までまとめた `TextField` を使う |

`components/` の直下にも、画面をまたいで使う部品がある。

| 部品 | 使うところ |
|---|---|
| `Dialog` / `ConfirmDialog` / `FormFooter` | ダイアログと、その下端のボタン |
| `LoadingIndicator` / `LoadError` / `EmptyState` | 読み込み中・取得の失敗・0 件 |
| `ErrorBanner` | 保存などの操作に失敗した理由 |
| `BulkActionBar` | `SelectionBar` に、選んだものへの操作・進み具合・中止を載せたもの。`useSelection`・`useBulkActions`（`hooks/`）と組み合わせる |
| `BackLink` | 詳細ページから一覧へ戻るリンク。最後に見ていた絞り込みのまま戻る |
| `ExternalLink` | 外部サービスのページを新しいタブで開くリンク |
| `BrandIcon`（`icons/`） | seiton のアイコン。ロゴ・ログイン（`sorting`）、Task が残っている（`messy`）、Task が 0 件（`tidy`）。単色で小さく見せる場所は `SeitonIcon` |

同じ見た目を 2 か所以上で使うなら、`className` を写さずに部品にする。部品を足したり変えたりしたら、ストーリーとこの表も更新する。

## 色

色は役割の名前で指定する。`text-gray-500` や `bg-white` のような色そのものの名前は使わない。

画面は白・黒・グレーだけで組む。飾りの赤は、アイコンの本と、サイドバーで選択中の項目のアイコンだけに使う。それ以外の赤は `danger` だけにする。

| トークン | 役割 |
|---|---|
| `foreground` | 本文・対象の名前 |
| `muted-foreground` | 補足の文字と、入力欄の例。これより薄い文字は使わない |
| `page` | ページの背景 |
| `background` | カード・表・入力欄・副ボタンの背景 |
| `muted` | 表の見出し・件数・ホバーの背景 |
| `border` | 区切り・カードの枠 |
| `input` | 入力欄・選択欄の枠。`border` では薄く、欄の範囲が分かりにくい |
| `primary` | 主ボタン・選択中のタブの線 |
| `link` | リンク。本文と色の差が小さいので、必ず下線を付ける |
| `sidebar` / `sidebar-foreground` | サイドバーとスマホのヘッダーの背景・その上の文字。補足の文字は `sidebar-foreground/80`、選択中の背景と区切り線は `sidebar-foreground/[0.16]` |
| `sidebar-accent` | サイドバーで選択中の項目のアイコン |
| `danger` | 失敗・期限切れ・取り消せない操作 |
| `warning` | 対応が必要な状態 |
| `info` | 進行中 |
| `success` | 正常に終わったこと。記録の一覧など、結果を並べて比べる場所だけ |

`danger`・`warning`・`info`・`success` には、背景用の `-subtle` と枠用の `-border` がある（例: `border-danger-border bg-danger-subtle text-danger`）。

色だけで状態を伝えず、必ず文字を添える。文字と背景の組み合わせを足したら、`design-tokens.test.ts` にも足してコントラスト比を確かめる。

## 画面のルール

### 文字を減らす

- ページ名を言い換えただけの説明文を付けない。補足は、入力に迷う項目と、押すと何が起きるか分かりにくい操作だけに付ける
- 対象は名前で示す。ID や内部の値（`credential_rotate` など）を画面に出さない。名前がないものは、サービスや種別で代える
- 同じ情報を 1 つの画面に 2 回出さない
- 1 つのものは 1 つの言葉で呼ぶ。用語は `prh.yml` と利用者向けドキュメントに合わせる
- 複数の情報を `・` でつながない。余白・列・行で分ける

### 状態

- バッジは普段と違うときだけ付ける。正常な状態に緑の丸やバッジを付けない
- 0 件・読み込み中・取得の失敗を区別する。取得に失敗したら `LoadError` で、やり直せるようにする。空の一覧に見せない
- 権限のない操作は表示しない。サーバー側でも必ず権限を確かめる

### 操作

- `primary` のボタンは、ページ・ダイアログごとに 1 つまで。残りは `secondary`
- ボタンには、押すと何が起きるかを書く。「OK」「実行」ではなく「チームを作成」「アーカイブする」
- 取り消せない操作は、入口を `danger` にし、`ConfirmDialog` で影響を示してから実行する
- 処理中は `busy` にして、二重に押せないようにする

### 配置

- 枠の中に枠を重ねない。`Section` の中は余白か `divide-y` で区切る
- ダイアログからダイアログを開かない。長い入力や、一覧を見ながらの作業はページにする
- 一覧は行全体を押せるようにする。名前を最初に置き、種別や日時は `muted-foreground` で添える
- タブ・絞り込み・検索は URL に残し、戻ったときや共有したときに同じ表示になるようにする。`useListView`（`hooks/use-list-view.ts`）を使う
- 幅 375px でも横にはみ出さないようにする。情報を隠すときは、対応が必要かどうかの判断に使うものを残す

## 守られているかの検査

`pnpm lint` が次を検査する（`apps/web/eslint.config.mjs`）。

- クラスで、色そのものの名前や `bg-[#fff]` のような値を使っていないか（`style` に書いた色は検査しない）
- `<button>`・`<select>`・`<textarea>`・文字の `<input>` を直接書いていないか（チェックボックスとラジオボタンは直接書いてよい）

共通部品ができる前の違反は `apps/web/eslint-suppressions.json` にファイルごとの件数で記録してあり、増えると lint が失敗する。**件数を増やして通さないこと。** 既存の画面を直して件数が減ったときも、記録を減らすまで lint が失敗する。次のコマンドで更新する。

```bash
pnpm --filter @seiton/web lint:prune
```

ほかのルールは機械では検査していない。画面を変えたら、実際に表示して確かめる。
