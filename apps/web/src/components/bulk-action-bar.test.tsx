import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { BulkAction } from '@/lib/bulk-action'
import { BulkActionBar } from './bulk-action-bar'

const action = (id: string, applicable: string[]): BulkAction<string> => ({
  id,
  label: (count) => `${count} 件を${id}`,
  runningLabel: '処理中...',
  failedMessage: () => '',
  intervalMs: 0,
  rowKeyOf: (target) => (applicable.includes(target) ? target : null),
  run: async () => ({ status: 'done' }),
})
const actions = [action('作成', ['a', 'b']), action('アーカイブ', ['b', 'c', 'd'])]

const render = (selected: string[], progress: React.ComponentProps<typeof BulkActionBar>['progress'] = null) =>
  renderToStaticMarkup(
    <BulkActionBar
      targets={['a', 'b', 'c', 'd', 'e']}
      selected={selected}
      actions={actions}
      progress={progress}
      isStopping={false}
      isBusy={false}
      summaryError={null}
      onToggleAll={() => {}}
      onRun={() => {}}
      onStop={() => {}}
    />,
  )

describe('BulkActionBar', () => {
  it('操作ごとに、選んだうち対象になる件数を出す', () => {
    const html = render(['a', 'b', 'c', 'd'])
    expect(html).toContain('4 件を選択中')
    expect(html).toContain('2 件を作成')
    expect(html).toContain('3 件をアーカイブ')
  })

  it('対象が 1 件もない操作は出さず、どの操作もできなければそう伝える', () => {
    expect(render(['c'])).not.toContain('件を作成')
    expect(render(['c'])).not.toContain('できる操作はありません')
    expect(render(['e'])).toContain('できる操作はありません')
    expect(render([])).not.toContain('できる操作はありません')
  })

  it('処理中は、操作の代わりに進み具合と中止を出す', () => {
    const html = render(['a', 'b'], { label: '処理中...', finished: 1, total: 2 })
    expect(html).toContain('1 / 2')
    expect(html).toContain('中止する')
    expect(html).not.toContain('件を作成')
  })
})
