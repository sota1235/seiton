import { defineContentScript } from 'wxt/utils/define-content-script'
import { findAdapter } from '../adapters/registry'
import type { ExtractionResultMessage } from '../lib/messages'

// オンデマンド注入される extractor。
// manifest には登録せず（registration: 'runtime'）、ユーザーが popup で
// 「スキャン」を押したときだけ background が chrome.scripting.executeScript で
// このスクリプトを注入する。常駐 content script を持たないことで
// 権限フットプリントを最小化し、半自動（ユーザー起点）の性質を保つ
export default defineContentScript({
  registration: 'runtime',
  matches: [],
  main() {
    const adapter = findAdapter(location.href)
    const message: ExtractionResultMessage = {
      type: 'seiton:extraction-result',
      url: location.href,
      result: adapter
        ? adapter.extract(document)
        : { ok: false, error: 'UNSUPPORTED_VIEW', detail: `No adapter for ${location.origin}` },
    }
    void chrome.runtime.sendMessage(message)
  },
})
