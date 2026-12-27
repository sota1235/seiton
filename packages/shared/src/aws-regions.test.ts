import { describe, expect, it } from 'vitest'
import { awsRegionsFromConfig, splitAWSRegions } from './aws-regions'

describe('splitAWSRegions', () => {
  it('空行・前後の空白・重複を除き、入力順を保つ', () => {
    expect(splitAWSRegions(' us-east-1 \n\nap-northeast-1\r\nus-east-1\n')).toEqual(['us-east-1', 'ap-northeast-1'])
    expect(splitAWSRegions(' \n')).toEqual([])
  })
})

describe('awsRegionsFromConfig', () => {
  it.each([
    ['regions', { regions: ['ap-northeast-1', 'us-east-1'] }, ['ap-northeast-1', 'us-east-1']],
    ['すべてのリージョン', { regions: 'all' }, 'all'],
    ['以前の形式の region', { region: 'ap-northeast-1' }, ['ap-northeast-1']],
    ['両方あれば regions', { regions: ['us-east-1'], region: 'ap-northeast-1' }, ['us-east-1']],
    ['どちらもない', {}, []],
    ['文字列以外を含む', { regions: ['us-east-1', 1, null, ''] }, ['us-east-1']],
  ])('%s を読む', (_label, config, expected) => {
    expect(awsRegionsFromConfig(config)).toEqual(expected)
  })
})
