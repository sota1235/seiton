import Lean.Data.Json
import Seiton.SignIn
import Seiton.PageAccess

/-
標準入力の 1 行を 1 件の入力（JSON）として判定し、結果を 1 行ずつ返す。
TypeScript の実装と突き合わせるために使う（src/*.formal.test.ts）。
-/
open Lean Seiton

deriving instance FromJson for SignIn.Role, SignIn.Invitation, SignIn.Facts, PageAccess.Request

def SignIn.Decision.toJson : SignIn.Decision → Json
  | .existingUser => json% { type: "existing_user" }
  | .join org role via =>
    let role := match role with | .admin => "admin" | .member => "member"
    let via := match via with | .invitation => "invitation" | .allowedDomain => "allowed_domain"
    json% { type: "join", organizationId: $org, role: $role, via: $via }
  | .createOrganization => json% { type: "create_organization" }
  | .notAllowed => json% { type: "not_allowed" }

def PageAccess.Decision.toJson : PageAccess.Decision → Json
  | .pass => "pass"
  | .redirectToLogin => "redirect_to_login"
  | .redirectFromLogin => "redirect_from_login"
  | .unauthorized => "unauthorized"

def run (α : Type) [FromJson α] (decide : α → Json) : IO Unit := do
  let input ← (← IO.getStdin).readToEnd
  for line in input.splitOn "\n" do
    if line.isEmpty then continue
    let value ← IO.ofExcept (Json.parse line >>= fromJson? (α := α))
    IO.println (decide value).compress

def main : List String → IO Unit
  | ["sign-in"] => run SignIn.Facts (SignIn.Decision.toJson ∘ SignIn.decide)
  | ["page-access"] => run PageAccess.Request (PageAccess.Decision.toJson ∘ PageAccess.decide)
  | _ => throw (IO.userError "usage: decide (sign-in | page-access)")
