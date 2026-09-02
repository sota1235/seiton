import { Fragment } from 'react'

export type InlineCodeSegment = { code: boolean; text: string }

/**
 * バッククオート区切りのテキストをセグメントに分解する。
 * バッククオートが対になっていない場合は解釈せず、全体を平文として返す
 * （記号を欠落させて意味を変えないため）
 */
export function splitInlineCode(text: string): InlineCodeSegment[] {
  const parts = text.split('`')
  // 偶数個 = バッククオートが奇数個で不均衡
  if (parts.length % 2 === 0) {
    return [{ code: false, text }]
  }
  return parts
    .map((part, index) => ({ code: index % 2 === 1, text: part }))
    .filter((segment) => segment.text !== '')
}

export type InlineCodeTextProps = {
  text: string
  className?: string
}

/**
 * `command` のようなバッククオート区切りをインラインコードとして描画する。
 * 廃止方法ガイド等、Markdown 全体は不要だがコマンドだけ等幅で見せたい短文用
 */
export function InlineCodeText({ text, className }: InlineCodeTextProps) {
  return (
    <span className={className}>
      {splitInlineCode(text).map((segment, index) =>
        segment.code ? (
          <code
            key={index}
            className="font-mono text-[0.9em] bg-gray-100 border border-gray-200 rounded px-1 py-px"
          >
            {segment.text}
          </code>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </span>
  )
}
