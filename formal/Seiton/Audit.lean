import Lean
import Seiton.SignIn
import Seiton.PageAccess

/-
証明の抜け道がないことを確かめる。
`sorry`（証明の省略）や、独自の `axiom`（証明なしの前提）に頼った定理があると、ビルドが失敗する。
-/
open Lean Elab Command in
run_cmd do
  let env ← getEnv
  let mut count := 0
  for (name, info) in env.constants.toList do
    unless (`Seiton).isPrefixOf name do continue
    if info matches .thmInfo _ then count := count + 1
    for ax in ← liftCoreM (collectAxioms name) do
      unless [``propext, ``Quot.sound, ``Classical.choice].contains ax do
        throwError "{name} が、認めていない前提 {ax} に頼っています"
  if count == 0 then throwError "定理が見つかりません"
