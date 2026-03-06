# PR #60 レビュー指摘事項

## 重大 (Must Fix)

### 1. 最後の admin を降格できてしまう

**ファイル:** `packages/db/src/services/user-service.ts`

`updateUserRole` に、組織内で唯一の admin を member に降格することを防ぐチェックがない。これが発生すると、誰もインテグレーション管理やチーム管理ができなくなり、ロールを元に戻す手段もなくなる。

```typescript
// 現状: 自分自身のロール変更のみ防止
if (actorId === targetUserId) {
  throw new UserServiceError('自分自身のロールは変更できません', 'SELF_ROLE_CHANGE')
}
// → 最後のadmin降格チェックが必要
```

**推奨:** `newRole !== 'admin'` の場合、組織内のadmin数をカウントし、1人以下なら拒否する。

### 2. `updateUserRole` でトランザクションが使われていない

**ファイル:** `packages/db/src/services/user-service.ts` (46-61行目)

`db.update()` と `createAuditLog()` が別々のクエリとして実行されている。CLAUDE.md の DB処理指針にも「複数テーブルへの書き込みはトランザクションで囲む」と記載されている。

```typescript
// 現状: トランザクションなし
const [updated] = await db.update(users).set({...}).where(...).returning()
await createAuditLog({...})  // ここで失敗するとロール変更済み・監査ログなしの不整合
```

**推奨:** `db.transaction()` で囲む。

---

## 中程度 (Should Fix)

### 3. `as UserRole` キャストに防御的ガードがない

**ファイル:** `apps/web/src/lib/api-auth.ts` (53行目)

```typescript
role: dbUser.role as UserRole,
```

DB上のrole値が想定外（空文字やタイポ等）だった場合、`ROLE_PERMISSIONS[role]` が `undefined` になり、`.has()` でランタイムエラーが発生する。

**推奨:** `hasPermission` 内で `ROLE_PERMISSIONS[role]` の undefined チェックを入れるか、`api-auth.ts` で role をバリデーションする。

```typescript
// authorization.ts の hasPermission に追加
const perms = ROLE_PERMISSIONS[role]
if (!perms) return false  // 未知のロールは全拒否
```

### 4. `updateUserRole` の `newRole` が `string` 型

**ファイル:** `packages/db/src/services/user-service.ts` (23行目)

`newRole: string` と定義されているが、実際には `'admin' | 'member'` しか受け付けるべきではない。ルート側で Zod バリデーションしているものの、サービス層でも型を制約すべき。

```typescript
// 現状
newRole: string

// 推奨
newRole: UserRole  // import type { UserRole } from '@seiton/shared'
```

### 6. `layout.tsx` での型の不整合

**ファイル:** `apps/web/src/app/(dashboard)/layout.tsx` (24行目)

```typescript
const role = session.user.role ?? 'member'
// role は string 型になる
const permissions = getPermissions(role)
// getPermissions は UserRole を期待
```

`session.user.role` は `UserRole` 型（`next-auth.d.ts`で定義済み）だが、`?? 'member'` によって `string` に広がる。`getPermissions(role as UserRole)` とするか、型アサーションなしで渡せるように修正すべき。

---

## 軽微 (Nice to Have)

### 7. ChangeRoleDialog のエラー表示に `alert()` を使用

**ファイル:** `apps/web/src/app/(dashboard)/users/components/user-table.tsx` (119, 122行目)

`alert()` を使っている。他のUIコンポーネントでは shadcn/ui を使っているので、Toast やインラインエラー表示のほうが一貫性がある。
