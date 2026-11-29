import { describe, it, expect } from 'vitest'
import { applyLiveDelays } from './delays.js'

const trains = [
  { no: 'G1', delay: 0 },
  { no: 'G2', delay: 3 },
  { no: 'K1', delay: 0 },
]

describe('applyLiveDelays · 未实测与正点区分', () => {
  it('sampled 只覆盖部分车次时，未覆盖标记 delayKnown=false', () => {
    const out = applyLiveDelays(trains, { delayAsOf: 'x', sampled: ['G1', 'G2'], delays: { G1: 0, G2: 7 } })
    expect(out[0]).toMatchObject({ no: 'G1', delay: 0, delayKnown: true })
    expect(out[1]).toMatchObject({ no: 'G2', delay: 7, delayKnown: true })
    expect(out[2]).toMatchObject({ no: 'K1', delay: 0, delayKnown: false })
  })

  it('sampled 为空数组时全部视为未实测', () => {
    const out = applyLiveDelays(trains, { sampled: [], delays: {} })
    expect(out.every((t) => t.delayKnown === false)).toBe(true)
  })

  it('旧格式（无 sampled）按全量实测处理，且不写 delayKnown', () => {
    const out = applyLiveDelays(trains, { delays: { G2: 9, G1: 0 } })
    expect(out[1].delay).toBe(9)
    expect(out[0].delayKnown).toBeUndefined()
    expect(out[2].delayKnown).toBeUndefined()
  })

  it('无变化时返回原数组引用（避免无谓重渲染）', () => {
    const out = applyLiveDelays(trains, { delays: { G2: 3 } })
    expect(out).toBe(trains)
  })
})

describe('多日实例（startOffset<0）不套用当日实测', () => {
  const live = { sampled: ['Z9'], delays: { Z9: 25 } }
  const trains = [
    { id: 'Z9', no: 'Z9', startOffset: 0, delay: 0 },
    { id: 'Z9@-1', no: 'Z9', startOffset: -1, delay: 0, delayKnown: false },
  ]
  it('当日班次拿到实测晚点，前一日实例保持未实测', () => {
    const out = applyLiveDelays(trains, live)
    const today = out.find((t) => t.id === 'Z9')
    const prev = out.find((t) => t.id === 'Z9@-1')
    expect(today.delay).toBe(25)
    expect(today.delayKnown).toBe(true)
    expect(prev.delay).toBe(0)
    expect(prev.delayKnown).toBe(false)
  })
})
