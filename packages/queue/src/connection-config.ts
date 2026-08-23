/**
 * pg-boss（node-postgres）向けの接続設定を組み立てる。
 *
 * pg の ConnectionParameters は `Object.assign({}, config, parse(connectionString))`
 * でマージするため、**connectionString の解析結果が個別オプションを上書きする**。
 * そのため Cloud SQL の Unix ソケット接続（INSTANCE_UNIX_SOCKET）では
 * connectionString をそのまま渡さず、URL を分解して個別オプションで渡す
 * （host に接続文字列内のホスト名が残ると TCP 接続を試みて失敗する）。
 */
export type PgConnectionConfig = {
  connectionString?: string
  host?: string
  port?: number
  user?: string
  password?: string
  database?: string
}

export function buildPgConnectionConfig(
  connectionString: string,
  socketHost: string | undefined,
): PgConnectionConfig {
  if (!socketHost) {
    return { connectionString }
  }
  const url = new URL(connectionString)
  return {
    host: socketHost,
    // Unix ソケットでも port はソケットファイル名（.s.PGSQL.<port>）の解決に使われる
    ...(url.port ? { port: Number(url.port) } : {}),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
  }
}
