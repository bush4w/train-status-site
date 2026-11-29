// 特殊班次识别（纯函数）
// 依据 12306 车次目录与时刻表可得的信号，标出三类不常规的班次：
//   1. 旅游专列/旅游专线 —— Y 字头（Y1-Y998 专线、Y1001-Y9998 专列）
//   2. 临时旅客列车     —— L 字头（过渡期旧编号）
//   3. 超长交路         —— 单次运行跨越 24 小时以上（跨日多日列车）
// 目的：地图与详情里一眼能挑出这些车，便于盯旅游团、临客和长途交路。

import { trainTypeInfo } from './train-type'

export const SPECIAL_SERVICES = {
  tour: { id: 'tour', short: '旅', label: '旅游专列/专线', desc: 'Y 字头普速旅游列车（Y1–Y998 旅游专线，Y1001–Y9998 旅游专列）' },
  temp: { id: 'temp', short: '临', label: '临时旅客列车', desc: 'L 字头临时旅客列车（过渡期旧编号）' },
  long: { id: 'long', short: '长', label: '超长交路', desc: '单次运行跨越 24 小时以上的长途列车' },
}

/**
 * 判定一个车次实例是否属于特殊班次
 * @param {{no:string, durationMin?:number}} train
 * @returns {{id:string, short:string, label:string, desc:string}|null}
 */
export function specialServiceOf(train) {
  if (!train?.no) return null
  const info = trainTypeInfo(train.no)
  if (info.letter === "Y") {
    // Y1–Y998 旅游专线；Y1001–Y9998 旅游专列
    const n = Number.parseInt(String(train.no).replace(/^\D+/, ''), 10) || 0
    return n >= 1001 ? { ...SPECIAL_SERVICES.tour, label: "旅游专列" } : { ...SPECIAL_SERVICES.tour, label: "旅游专线" }
  }
  if (info.letter === "L") return { ...SPECIAL_SERVICES.temp, label: "临客" }
  if ((train.durationMin ?? 0) >= 24 * 60) return SPECIAL_SERVICES.long
  return null
}

/** 批量统计（用于图例/面板计数） */
export function countSpecialServices(trains) {
  const out = {}
  for (const t of trains ?? []) {
    const s = specialServiceOf(t)
    if (!s) continue
    out[s.id] = (out[s.id] ?? 0) + 1
  }
  return out
}
