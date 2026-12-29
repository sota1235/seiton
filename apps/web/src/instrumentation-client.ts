import { config } from 'zod/v4/core'

/**
 * ブラウザで、画面のコードより先に 1 回だけ実行される（Next.js の instrumentation-client）。
 *
 * Zod は、スキーマを作るときに `new Function` を使えるかを試す。本番の
 * Content-Security-Policy（src/lib/security-headers.ts）は eval を許可しないため、試すたびに
 * ブラウザが違反として記録する（検証は別の経路で続くが、本当の違反と見分けられなくなる）。
 * jitless にすると試さなくなる。サーバーには影響しない。
 *
 * `zod` ではなく `zod/v4/core` から読むのは、設定に要る部分（約 15 KB）だけを全画面に配るため
 */
config({ jitless: true })
