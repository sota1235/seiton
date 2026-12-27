import type { SVGProps } from 'react'
import { LayoutGrid } from 'lucide-react'

// seiton には正式なロゴがまだないため、「整頓」を表す汎用アイコンで代用する
export function SeitonIcon({ className }: SVGProps<SVGSVGElement>) {
  return <LayoutGrid color="#111827" aria-hidden="true" className={className} />
}
