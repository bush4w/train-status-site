import { describe, it, expect } from 'vitest'
import { specialServiceOf, countSpecialServices, SPECIAL_SERVICES } from './special-service'

describe('specialServiceOf', () => {
  it('Y 字头判为旅游专列/专线', () => {
    expect(specialServiceOf({ no: 'Y2001' }).id).toBe('tour')
    expect(specialServiceOf({ no: 'Y888' }).id).toBe('tour')
    expect(specialServiceOf({ no: 'Y2001' }).label).toBe('旅游专列')
    expect(specialServiceOf({ no: 'Y888' }).label).toBe('旅游专线')
  })

  it('L 字头判为临时旅客列车', () => {
    expect(specialServiceOf({ no: 'L1234' }).id).toBe('temp')
    expect(specialServiceOf({ no: 'L1234' }).label).toBe('临客')
  })

  it('运行超过 24 小时判为超长交路', () => {
    expect(specialServiceOf({ no: 'Z1', durationMin: 31 * 60 }).id).toBe('long')
    expect(specialServiceOf({ no: 'Z1', durationMin: 20 * 60 })).toBeNull()
  })

  it('常规车次不标记', () => {
    expect(specialServiceOf({ no: 'G1', durationMin: 4 * 60 })).toBeNull()
    expect(specialServiceOf({ no: 'K123', durationMin: 10 * 60 })).toBeNull()
  })

  it('统计按类别计数', () => {
    const trains = [
      { no: 'Y2001', durationMin: 5 * 60 },
      { no: 'Y888', durationMin: 5 * 60 },
      { no: 'Z9', durationMin: 30 * 60 },
      { no: 'G1', durationMin: 4 * 60 },
    ]
    expect(countSpecialServices(trains)).toEqual({ tour: 2, long: 1 })
  })
})
