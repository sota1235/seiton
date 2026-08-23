import { describe, it, expect } from 'vitest'
import { buildPgConnectionConfig } from './connection-config'

describe('buildPgConnectionConfig', () => {
  it('ソケット指定がなければ connectionString をそのまま使う', () => {
    const config = buildPgConnectionConfig('postgresql://user:pass@localhost:5432/db', undefined)
    expect(config).toEqual({ connectionString: 'postgresql://user:pass@localhost:5432/db' })
  })

  it('ソケット指定時は URL を分解し host をソケットパスに置き換える', () => {
    const config = buildPgConnectionConfig(
      'postgresql://seiton_app:secret@localhost:5432/seiton_staging',
      '/cloudsql/project:region:instance',
    )
    expect(config).toEqual({
      host: '/cloudsql/project:region:instance',
      port: 5432,
      user: 'seiton_app',
      password: 'secret',
      database: 'seiton_staging',
    })
  })

  it('URL エンコードされた認証情報をデコードする', () => {
    const config = buildPgConnectionConfig(
      'postgresql://user:p%40ss%2Fword@localhost/db',
      '/cloudsql/x',
    )
    expect(config.password).toBe('p@ss/word')
    expect(config.port).toBeUndefined()
    expect(config.database).toBe('db')
  })
})
