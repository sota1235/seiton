import { describe, expect, it } from 'vitest'
import { describeError, hint, judgeKeyMatch, parseDiagnoseArgs } from './diagnose-gcp-helpers'

describe('parseDiagnoseArgs', () => {
  it('全オプションをパースする', () => {
    const result = parseDiagnoseArgs(['--key', 'k.json', '--org', '123', '--max-projects', '5'])

    expect(result).toEqual({
      ok: true,
      args: { key: 'k.json', org: '123', project: null, maxProjects: 5 },
    })
  })

  it('--key=path 形式も受け付け、未指定のオプションはデフォルト値になる', () => {
    const result = parseDiagnoseArgs(['--key=k.json', '--project', 'my-project'])

    expect(result).toEqual({
      ok: true,
      args: { key: 'k.json', org: null, project: 'my-project', maxProjects: 10 },
    })
  })

  it('--key がない場合はエラーにする', () => {
    const result = parseDiagnoseArgs(['--org', '123'])

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('--key')
  })

  it('--org も --project もない場合はエラーにする', () => {
    const result = parseDiagnoseArgs(['--key', 'k.json'])

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('--org')
  })

  it('--org と --project の同時指定はエラーにする（スキャナー本体との優先順位の食い違い防止）', () => {
    const result = parseDiagnoseArgs(['--key', 'k.json', '--org', '123', '--project', 'p'])

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('同時に指定できません')
  })

  it('不明なオプションはエラーにする（typo の握りつぶし防止）', () => {
    const result = parseDiagnoseArgs(['--kye', 'k.json'])

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('--kye')
  })

  it('値の位置に別のフラグが来た場合はエラーにする', () => {
    const result = parseDiagnoseArgs(['--key', '--org', '123'])

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('--key')
  })

  it('--max-projects に数値以外を渡すとエラーにする（NaN で診断が空振りしない）', () => {
    const result = parseDiagnoseArgs(['--key', 'k.json', '--org', '123', '--max-projects', 'ten'])

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('--max-projects')
  })

  it('--max-projects に 0 以下を渡すとエラーにする', () => {
    const result = parseDiagnoseArgs(['--key', 'k.json', '--org', '123', '--max-projects', '0'])

    expect(result.ok).toBe(false)
  })
})

describe('describeError', () => {
  it('gRPC コードを含めて整形する', () => {
    const err = Object.assign(new Error('7 PERMISSION_DENIED: denied'), { code: 7 })
    expect(describeError(err)).toBe('[code=7] 7 PERMISSION_DENIED: denied')
  })

  it('HTTP ステータスも code= として整形する（classifyScannerError 準拠）', () => {
    const err = Object.assign(new Error('invalid_grant'), { status: 400 })
    expect(describeError(err)).toBe('[code=400] invalid_grant')
  })

  it('Error でないオブジェクトの message も表示する', () => {
    expect(describeError({ message: 'plain object failure', code: 7 })).toBe('[code=7] plain object failure')
  })

  it('オブジェクトでない値はそのまま文字列化する', () => {
    expect(describeError('boom')).toBe('boom')
  })
})

describe('hint', () => {
  it.each([
    ['DECODER routines::unsupported', 'private_key をパースできていません'],
    ['invalid_grant: Invalid JWT Signature.', 'Google 側の公開鍵と一致していません'],
    // Google の OAuth エラーはアンダースコア区切りの invalid_grant で返る
    ['invalid_grant: Robot is disabled.', 'サービスアカウント自体が削除・無効化されているか'],
    ['16 UNAUTHENTICATED: Request had invalid authentication credentials.', 'トークンが Google に受け付けられていません'],
    ['Secret Manager API has not been used in project x before or it is disabled.', 'API が無効'],
    ['7 PERMISSION_DENIED: The caller does not have permission', 'ロールが付与されていない'],
    ['5 NOT_FOUND: Requested entity was not found', 'リソース ID'],
  ])('%s に対応するヒントを返す', (message, expected) => {
    expect(hint(new Error(message))).toContain(expected)
  })

  it('該当しないエラーは null を返す', () => {
    expect(hint(new Error('completely unknown error'))).toBeNull()
  })
})

describe('judgeKeyMatch', () => {
  it('key id まで一致したら matched', () => {
    expect(judgeKeyMatch('abc', 'abc', ['abc', 'def'])).toEqual({ kind: 'matched', keyId: 'abc' })
  })

  it('JSON に private_key_id がなくても鍵が一致すれば有効と判定する', () => {
    expect(judgeKeyMatch('abc', null, ['abc'])).toEqual({ kind: 'matched_without_key_id', keyId: 'abc' })
  })

  it('鍵は一致するが key id が食い違う場合は mismatch', () => {
    expect(judgeKeyMatch('abc', 'def', ['abc'])).toEqual({
      kind: 'key_id_mismatch',
      actualKeyId: 'abc',
      declaredKeyId: 'def',
    })
  })

  it('一致する鍵がなければ not_found と公開中の key id 一覧を返す', () => {
    expect(judgeKeyMatch(undefined, 'abc', ['x', 'y'])).toEqual({ kind: 'not_found', publishedIds: ['x', 'y'] })
  })
})
