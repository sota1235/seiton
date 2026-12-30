const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function format(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  // 2 月 30 日のような存在しない日付を弾く
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date.toISOString().slice(0, 10)
}

/**
 * Notion の画面に出る日付を YYYY-MM-DD にする。対応するのは日本語と英語の表示だけで、
 * 読めない表示や「—」（未使用）は null にする（推測で誤った日付を入れない）
 */
export function parseNotionDate(text: string, now = new Date()): string | null {
  const value = text.trim().toLowerCase()

  const ja = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(value)
  if (ja) return format(Number(ja[1]), Number(ja[2]), Number(ja[3]))

  const en = /^([a-z]{3,9})\.? (\d{1,2}), (\d{4})$/.exec(value)
  if (en) {
    const month = MONTHS.indexOf(en[1]!.slice(0, 3)) + 1
    return month > 0 ? format(Number(en[3]), month, Number(en[2])) : null
  }

  const at = (msAgo: number, daysAgo = 0) => {
    const date = new Date(now.getTime() - msAgo)
    return daysBefore(date, daysAgo)
  }
  if (/^(たった今|今日|just now|today)$/.test(value)) return at(0)
  if (/^(昨日|yesterday)$/.test(value)) return at(0, 1)
  const relative = /^(\d{1,3}) ?(分|時間|日|minutes?|hours?|days?) ?(前|ago)$/.exec(value)
  if (relative) {
    const amount = Number(relative[1])
    if (/^(分|minute)/.test(relative[2]!)) return at(amount * 60_000)
    if (/^(時間|hour)/.test(relative[2]!)) return at(amount * 3_600_000)
    return at(0, amount)
  }
  return null
}

/** 端末のタイムゾーンでの日付から、指定した日数だけ前の日付 */
function daysBefore(date: Date, daysAgo: number): string | null {
  const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate() - daysAgo))
  return format(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate())
}
