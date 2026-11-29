import { describe, it, expect } from 'vitest'
import { poisOfCounty, nearestWithPois, platformLinks, POI_CLASSES } from './pois'

const pois = {
  stations: {
    A: { a: [['甲景点', 30, 104, 1.2]], f: [['甲面馆', 30, 104, 0.8]], h: [['甲宾馆', 30, 104, 1.5]] },
    B: { a: [], f: [['乙小吃', 30, 104, 2]], h: [] },
  },
}

describe('poisOfCounty', () => {
  it('取区县内 POI 最多的车站', () => {
    const r = poisOfCounty(pois, [{ code: 'B', name: '乙站' }, { code: 'A', name: '甲站' }])
    expect(r.station.name).toBe('甲站')
    expect(r.total).toBe(3)
  })

  it('没有 POI 数据时返回 null', () => {
    expect(poisOfCounty(pois, [{ code: 'C', name: '丙站' }])).toBeNull()
    expect(poisOfCounty(null, [{ code: 'A', name: '甲站' }])).toBeNull()
  })
})

describe('platformLinks', () => {
  it('生成四个平台的搜索链接并转义关键词', () => {
    const links = platformLinks('成都东站 美食')
    expect(links).toHaveLength(4)
    const enc = encodeURIComponent('成都东站 美食')
    expect(links.find((l) => l.id === 'douyin').url).toContain(enc)
    expect(links.find((l) => l.id === 'xhs').url).toContain(enc)
    expect(links.find((l) => l.id === 'weibo').url).toContain(enc)
    for (const l of links) expect(l.url.startsWith('https://')).toBe(true)
  })

  it('类别标签齐全', () => {
    expect(POI_CLASSES.map((c) => c.key)).toEqual(['a', 'f', 'h'])
  })
})

describe('nearestWithPois（区县内无覆盖站时的兜底）', () => {
  it('取区县中心 20km 内最近的已覆盖车站', () => {
    const stations = [
      { code: 'A', name: '甲站', lat: 30.0, lng: 104.0 },
      { code: 'B', name: '乙站', lat: 31.0, lng: 105.0 },
    ]
    const data = { stations: { A: { a: [['景点', 30, 104, 1]], f: [], h: [] } } }
    const r = nearestWithPois(data, stations, { lat: 30.05, lng: 104.05 })
    expect(r.station.name).toBe('甲站')
    expect(r.nearby).toBe(true)
  })

  it('超出半径返回 null', () => {
    const stations = [{ code: 'A', name: '甲站', lat: 30, lng: 104 }]
    const data = { stations: { A: { a: [['景点', 30, 104, 1]], f: [], h: [] } } }
    expect(nearestWithPois(data, stations, { lat: 31, lng: 105 }, 20)).toBeNull()
  })
})
