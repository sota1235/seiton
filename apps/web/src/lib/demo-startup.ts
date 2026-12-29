import { db } from '@seiton/db'
import { findDemoModeProblem } from './demo-mode'

/** デモ用でない環境なら、リクエストを受ける前にプロセスを終了する */
export async function assertDemoEnvironment(): Promise<void> {
  let problem: string | null
  try {
    // 2 件あればデモ用ではないと分かる
    const organizations = await db.query.organizations.findMany({ columns: { id: true }, limit: 2 })
    problem = findDemoModeProblem(organizations.map((organization) => organization.id))
  } catch (err) {
    console.error(err)
    problem = 'DB を確認できませんでした'
  }
  if (problem) {
    console.error(`[demo] デモモードでは起動できません: ${problem}`)
    process.exit(1)
  }
}
