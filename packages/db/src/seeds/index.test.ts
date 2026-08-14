import { describe, it, expect, vi } from 'vitest'

const { seedServicePresetsMock } = vi.hoisted(() => ({
  seedServicePresetsMock: vi.fn(),
}))

vi.mock('./service-presets', () => ({
  seedServicePresets: seedServicePresetsMock,
}))

import { runSeeds } from './index'

describe('runSeeds', () => {
  it('全シードを実行する', async () => {
    seedServicePresetsMock.mockResolvedValue(undefined)

    await runSeeds()

    expect(seedServicePresetsMock).toHaveBeenCalledOnce()
  })

  it('シードが失敗した場合はエラーを伝播する', async () => {
    seedServicePresetsMock.mockRejectedValue(new Error('db error'))

    await expect(runSeeds()).rejects.toThrow('db error')
  })
})
