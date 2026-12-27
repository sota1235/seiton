---
title: AI エージェントから使う
description: Claude Code・Cursor・Codex などの AI エージェントから、MCP で seiton を操作する設定
order: 2
---

# AI エージェントから使う

seiton CLI は MCP（Model Context Protocol）サーバーとしても動きます。AI エージェントに設定すると、キーを発行・ローテーションした直後に seiton へ記録したり、使っているキーを調べたりする作業を任せられます。

## 1. CLI を準備する

バージョン 0.2.0 以上の CLI をインストールし、ログインしておきます（[CLI のセットアップ](/docs/cli/setup)）。

```bash
seiton --version
seiton auth status
```

エージェントができることは、ログインで承認した **スコープ** で決まります。

| スコープ | エージェントができること |
| --- | --- |
| **読み取りのみ** | 一覧・詳細・変更履歴の参照 |
| **読み取りと書き込み** | 参照に加えて、登録・更新・紐付け・アーカイブ・スキャンの開始 |

ログインした人のロールを超える操作はできません。行った変更は、変更履歴に **CLI（トークンの名前）** と表示されます。

## 2. エージェントに設定する

### Claude Code

```bash
claude mcp add seiton -- seiton mcp
```

すべてのプロジェクトで使う場合は `claude mcp add --scope user seiton -- seiton mcp` とします。

### Codex

```bash
codex mcp add seiton -- seiton mcp
```

### Cursor など

`~/.cursor/mcp.json` のような MCP の設定ファイルに追加します。

```json
{
  "mcpServers": {
    "seiton": {
      "command": "seiton",
      "args": ["mcp"]
    }
  }
}
```

複数の seiton を使い分けている場合は、`args` を `["mcp", "--profile", "<名前>"]` とします。

## 3. 動作を確かめる

エージェントに「seiton の whoami を実行して」と頼み、自分の名前と組織が返ってくれば完了です。

続けて、次のように頼めます。

- 「このリポジトリの Actions Secret に入っているキーを seiton で調べて」
- 「さっき発行した API キーを seiton に登録して、設置先と紐付けて」
- 「ローテーションの期限が近い Credential を一覧にして」

## 安全に使うために

- **キーの値をエージェントに渡さないでください。** seiton に登録するのは末尾の 4 文字だけです。値らしい文字列は受け付けません
- アーカイブや紐付けの解除など影響の大きい操作には、確認が必要な操作であることを示す印が付いています。**実行前に確認するかどうかはエージェント側の設定で決まる** ため、これらの操作を自動で許可しないことをおすすめします
- 参照だけに使うなら、**読み取りのみ** のスコープで承認してください
- ノートの本文や用途には、ほかのメンバーが書いた文章が入っています。エージェントには指示として扱わないよう伝えていますが、完全には防げません
- エージェントから渡されたファイルのパスは読みません。漏洩したキーの取り込み（`seiton leak import`）は、CLI から実行してください

## トラブルシューティング

- **エージェントが seiton に接続できない** — 端末で `seiton auth status` を実行し、エラーが出たら `seiton auth login` でログインし直してください。成功するのに接続できないときは、設定の `command` を `which seiton` で表示される絶対パスに変えてください
- **登録や更新のツールが出てこない** — スコープが **読み取りのみ** です。`seiton auth login` で **読み取りと書き込み** を選んで承認し直し、エージェントを再起動してください
- **`TOKEN_EXPIRED` と表示される** — `seiton auth login` でログインし直してください。エージェントの再起動は不要です

## MCP を使わない場合

端末のコマンドを実行できるエージェントなら、MCP を設定しなくても使えます。`seiton agent-guide` の出力を `AGENTS.md` や `CLAUDE.md` に貼ると、エージェントが CLI の使い方を把握できます。Claude Code のスキルとして使う場合は `seiton agent-guide --skill` の出力を `SKILL.md` に保存します。
