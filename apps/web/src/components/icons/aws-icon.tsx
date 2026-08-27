import type { SVGProps } from 'react'

// AWS は公式ロゴの第三者利用が制限されている（プレーンテキストでの言及のみ許容）ため、
// 公式ロゴではなくブランドカラーの汎用クラウドグリフで表現する
export function AWSIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M7 18a4.5 4.5 0 1 1 .5-8.97A6 6 0 0 1 19 10.5 3.75 3.75 0 0 1 18.25 18H7Z"
        stroke="#FF9900"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  )
}
