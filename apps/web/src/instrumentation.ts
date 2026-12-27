import { isDemoMode } from '@/lib/demo-mode'

// Next.js instrumentation hook。サーバーがリクエストを受ける前に 1 回だけ実行される
export async function register() {
  if (process.env['NEXT_RUNTIME'] === 'nodejs' && isDemoMode()) {
    const { assertDemoEnvironment } = await import('@/lib/demo-startup')
    await assertDemoEnvironment()
  }
}
