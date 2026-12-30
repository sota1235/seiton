import Link from 'next/link'

export type ReplacementInProgressSectionProps = {
  /** 古いキー */
  replaces: { id: string; name: string | null }
  serviceName: string
}

/** 新しいキーの詳細で、古いキーがまだ使える状態で残っていることを知らせる */
export function ReplacementInProgressSection({ replaces, serviceName }: ReplacementInProgressSectionProps) {
  return (
    <section className="mb-6 rounded-lg border border-info-border bg-info-subtle p-4 text-sm">
      <h3 className="mb-1 font-semibold text-info">古いキーから切り替え中</h3>
      <p className="[overflow-wrap:anywhere]">
        設置先のキーをこのキーに差し替えたら、古いキー「
        <Link href={`/inventory/credentials/${replaces.id}`} className="text-link underline underline-offset-2 hover:text-foreground">
          {replaces.name ?? '名前未設定'}
        </Link>
        」を {serviceName} で失効させてください。
      </p>
    </section>
  )
}
