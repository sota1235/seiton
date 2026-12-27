/-
ログインした人をどの組織に入れるかの判定。
本物は packages/db/src/services/sign-in-decision.ts。
-/
namespace Seiton.SignIn

inductive Role where
  | admin | member

structure Invitation where
  organizationId : String
  role : Role

/-- 判定に使う事実。DB から正しく集められているかは、ここでは扱わない -/
structure Facts where
  existingUser : Bool
  invitation : Option Invitation
  /-- メールアドレスのドメインを許可している組織 -/
  allowedOrganizationId : Option String
  /-- ドメインを許可している組織から、外されたことがある -/
  removedFromAllowedOrganization : Bool
  canCreateOrganization : Bool

inductive Via where
  | invitation | allowedDomain

inductive Decision where
  | existingUser
  | join (organizationId : String) (role : Role) (via : Via)
  | createOrganization
  | notAllowed

def decide (f : Facts) : Decision :=
  if f.existingUser then .existingUser
  else match f.invitation with
    | some ⟨org, role⟩ => .join org role .invitation
    | none =>
      match f.allowedOrganizationId, f.removedFromAllowedOrganization with
      | some org, false => .join org .member .allowedDomain
      | _, _ => if f.canCreateOrganization then .createOrganization else .notAllowed

/-- 既存の組織に管理者として入れるのは、その組織に管理者として招待された人だけ -/
theorem admin_requires_invitation (f : Facts) (org : String) (via : Via)
    (h : decide f = .join org .admin via) :
    f.invitation = some ⟨org, .admin⟩ := by
  unfold decide at h
  grind

/-- 入れる組織は、招待した組織か、ドメインを許可している組織だけ -/
theorem join_requires_grant (f : Facts) (org : String) (role : Role) (via : Via)
    (h : decide f = .join org role via) :
    f.invitation = some ⟨org, role⟩ ∨ f.allowedOrganizationId = some org := by
  unfold decide at h
  grind

/-- 外された人は、招待がなければ戻れない -/
theorem removed_needs_invitation (f : Facts) (org : String) (role : Role) (via : Via)
    (removed : f.removedFromAllowedOrganization = true) (noInvitation : f.invitation = none) :
    decide f ≠ .join org role via := by
  unfold decide
  grind

/-- 新しい組織を作れるのは、デプロイ時に指定された人だけ -/
theorem creation_requires_permission (f : Facts) (h : decide f = .createOrganization) :
    f.canCreateOrganization = true := by
  unfold decide at h
  grind

end Seiton.SignIn
