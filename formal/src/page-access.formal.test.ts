import fc from 'fast-check'
import { expect, it } from 'vitest'
import { decidePageAccess, type PageAccessInput } from '../../apps/web/src/lib/page-access'
import { runLeanModel } from './lean-model'

const RUNS = 100_000

// でたらめな文字列だけでは判定の境目にほとんど当たらないため、特別扱いされる語と、それに似た語を混ぜる
const segment = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom('login', 'docs', 'api', 'internal', 'cli', 'auth', 'exchange', 'refresh', 'revoke') },
  {
    weight: 2,
    arbitrary: fc.constantFrom('', 'inbox', 'Login', 'docs-internal', 'loginx', 'apis', '.', '..', '%2e%2e', 'docs%2f'),
  },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 8 }) },
)
const pathname = fc.oneof(
  fc.array(segment, { minLength: 1, maxLength: 6 }).map((segments) => `/${segments.join('/')}`),
  fc
    .tuple(fc.constantFrom('/login', '/docs', '/api/internal', '/api/cli/auth/exchange', '/api/cli/auth/refresh', '/api/cli/auth/revoke'), segment)
    .map(([known, suffix]) => known + suffix),
  // 語をつなぐだけでは 4 語のパスにほとんど当たらないため、そのままでも入れる
  fc.constantFrom('/api/cli/auth/exchange', '/api/cli/auth/refresh', '/api/cli/auth/revoke'),
)
const input: fc.Arbitrary<PageAccessInput> = fc.record({
  pathname,
  isLoggedIn: fc.boolean(),
  hasApiToken: fc.boolean(),
})

it(`入口の判定は、自動生成した ${RUNS} 件で Lean のモデルと一致する`, () => {
  // 失敗したときに同じ入力で再現できるよう、シードを表示する
  const seed = Number(process.env['FORMAL_SEED'] ?? Date.now() % 2 ** 31)
  const inputs = fc.sample(input, { numRuns: RUNS, seed })
  const expected = runLeanModel('page-access', inputs)

  const mismatches = inputs
    .map((request, i) => ({ request, web: decidePageAccess(request), lean: expected[i] }))
    .filter(({ web, lean }) => web !== lean)
    .sort((a, b) => a.request.pathname.length - b.request.pathname.length)
  expect(mismatches.slice(0, 5), `FORMAL_SEED=${seed} で再現できます`).toEqual([])
  // 片方の結果ばかりを比べていないことを確かめる
  expect(new Set(expected)).toEqual(new Set(['pass', 'redirect_to_login', 'redirect_from_login', 'unauthorized']))
})
