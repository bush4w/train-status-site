// 由 scripts/fetch-railway-data.mjs 生成（2026-11-30）——请勿手改，重跑脚本更新
export const meta = {
  "line": "全国路网（京沪高铁精确坐标，其余城市级近似）",
  "dataDate": "2026-11-30",
  "complete": true,
  "counts": {
    "stations": 3768,
    "trains": 13920,
    "services": 18274
  },
  "coverage": {
    "catalogTrainNo": 12809,
    "catalogServices": 16527,
    "emuServices": 14284,
    "convServices": 2243,
    "capturedTrains": 13920,
    "capturedServices": 18274,
    "prevDayInstances": 1132
  },
  "disclaimer": "非官方实时数据，仅供参考；时刻以 12306 为准，不得作为行程决策依据",
  "generatedAt": "2026-11-30",
  "delayAsOf": "2026-11-30 20:10",
  "delaySampled": 15,
  "sources": {
    "telecode": "12306 station_name.js（实测抓取）",
    "coord": "OSM 实测站点坐标 3711 站（© OpenStreetMap contributors, ODbL）；其余城市级近似（公开地理信息整理）",
    "timetable": "12306 queryTrainInfo 抓取（2026-11-30 发车日，免 cookie，全量模式）",
    "delay": "12306 正晚点实测（zwdch 抽样）"
  }
}
