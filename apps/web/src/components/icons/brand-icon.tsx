import Image from 'next/image'
import messyTile from './brand/messy-tile.svg'
import sortingTile from './brand/sorting-tile.svg'
import tidyTile from './brand/tidy-tile.svg'

const TILES = {
  /** ロゴ */
  sorting: sortingTile,
  /** Task が残っている。絵が細かいので 40px 以上で使う */
  messy: messyTile,
  /** Task が 0 件 */
  tidy: tidyTile,
} as const

export type BrandIconProps = {
  variant?: keyof typeof TILES
  /** 縦横の大きさ（px） */
  size: number
  className?: string
}

/** seiton のアイコン。飾りなので読み上げない。意味は必ず隣の文字で伝える */
export function BrandIcon({ variant = 'sorting', size, className }: BrandIconProps) {
  return <Image src={TILES[variant]} alt="" aria-hidden="true" width={size} height={size} priority className={className} />
}
