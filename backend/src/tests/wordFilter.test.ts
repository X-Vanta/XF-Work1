import { expect, it } from 'vitest'
import { dictionary, findWords, filterSentences, replaceWords } from '../shared/wordFilter.js'

it('归一化全角字符、空格、标点并保留原文区间', () => {
  const s = '本店Ｎ ｏ．１，最·正 宗'
  expect(findWords(s).map(h => s.slice(h.start, h.end))).toEqual(['Ｎ ｏ．１', '最·正 宗'])
})
it('按谓词和白名单区分正常用语', () => {
  expect(findWords('最近，最后，最少放，最多点 99 份，最左边')).toEqual([])
  expect(findWords('最香')).toHaveLength(1)
  expect(findWords('最香', { ...dictionary, whitelist: ['最香'] })).toEqual([])
})
it('过滤含违规词的分句或使用建议替换', () => {
  expect(filterSentences('全城最正宗，手工拉面。')).toBe('手工拉面。')
  expect(replaceWords('最好吃。')).toBe('点的人不少。')
})
