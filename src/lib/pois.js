// 车站周边 POI（景点/美食/住宿）查询 + 平台实时内容跳转
// POI 数据来自 public/data/pois.json（OSM ODbL，构建期抓取，离线可用）。
// 抖音/小红书/微博没有可公开调用的接口且禁止未授权抓取，这里只生成搜索跳转链接：
// 用户点开后在各自 App/网页里看实时内容，登录态与反爬都不经过本站。

import { distanceKm } from './access'

export const POI_CLASSES = [
  { key: 'a', label: '景点' },
  { key: 'f', label: '美食' },
  { key: 'h', label: '住宿' },
]

/**
 * 区县周边信息：取该区县内 POI 最多的车站（同分时取先出现的）
 * @param {{stations: Record<string, {a:any[], f:any[], h:any[]}>}|null} pois
 * @param {Array<{code:string, name:string}>} countyStations
 * @returns {{station:object, data:{a:any[],f:any[],h:any[]}, total:number}|null}
 */
export function poisOfCounty(pois, countyStations) {
  if (!pois?.stations || !countyStations?.length) return null
  let best = null
  for (const s of countyStations) {
    const v = pois.stations[s.code]
    if (!v) continue
    const total = (v.a?.length ?? 0) + (v.f?.length ?? 0) + (v.h?.length ?? 0)
    if (!total) continue
    if (!best || total > best.total) best = { station: s, data: v, total }
  }
  return best
}

/**
 * 区县内没有覆盖站时，取区县中心 20km 内最近的已覆盖车站
 * @param {object|null} pois
 * @param {Array<{code:string,name:string,lat:number,lng:number}>} stations 全量车站
 * @param {{lat:number,lng:number}|null} center 区县中心
 * @param {number} maxKm
 */
export function nearestWithPois(pois, stations, center, maxKm = 20) {
  if (!pois?.stations || !center || !stations?.length) return null
  let best = null
  for (const s of stations) {
    const v = pois.stations[s.code]
    if (!v) continue
    const total = (v.a?.length ?? 0) + (v.f?.length ?? 0) + (v.h?.length ?? 0)
    if (!total) continue
    const d = distanceKm(center, s)
    if (d > maxKm) continue
    if (!best || d < best.d) best = { station: s, data: v, total, d, nearby: true }
  }
  return best
}

/**
 * 平台搜索跳转（实时内容由平台自己渲染，不做抓取）
 * @param {string} keyword 例如「成都东站 美食」
 */
export function platformLinks(keyword) {
  const q = encodeURIComponent(String(keyword || '').trim())
  return [
    { id: 'douyin', label: '抖音', url: `https://www.douyin.com/search/${q}` },
    { id: 'xhs', label: '小红书', url: `https://www.xiaohongshu.com/search_result?keyword=${q}` },
    { id: 'weibo', label: '微博', url: `https://s.weibo.com/weibo?q=${q}` },
    { id: 'amap', label: '高德地图', url: `https://uri.amap.com/search?keyword=${q}` },
  ]
}
