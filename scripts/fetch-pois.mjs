// 车站周边 POI（景点 / 美食 / 住宿）抓取：OSM Overpass → public/data/pois.json
//
// 背景：M6b「区县热门内容与本地景点」。抖音/小红书/微博没有可公开调用的内容接口，
// 且都禁止未授权抓取（登录态 + 签名反爬 + CORS），本项目是纯静态站点，不做这类抓取。
// 因此这里内置离线可用的周边 POI（OSM，ODbL），实时内容由前端给出跳转链接。
//
// 用法：
//   node scripts/fetch-pois.mjs                      # 全部车站（分批续跑）
//   node scripts/fetch-pois.mjs --top=160            # 只抓客流量前 160 站（快速首包）
//   node scripts/fetch-pois.mjs --limit=3            # 只跑前 3 批（烟测）
//   node scripts/fetch-pois.mjs --batch=12           # 每批车站数（默认 12，实测 12 站/查询可接受）
//   node scripts/fetch-pois.mjs --radius=2500        # 搜索半径（米）
//   --proxy=http://127.0.0.1:10808
//
// 说明：每完成一批就并入 public/data/pois.json（断点续跑时已有的批次不会重抓），
// 中途 Ctrl+C 也保留已完成部分。
//
// 归属：POI 数据 © OpenStreetMap contributors，ODbL。

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/)
    return m ? [m[1], m[2] ?? true] : [a, true]
  }),
)

const PROXY = args.proxy ?? null
const UA = 'train-status-site/1.0 (personal learning project; low-frequency POI extraction)'
const MIRRORS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
]
const CACHE_DIR = '.cache/pois'
const OUT = 'public/data/pois.json'
const BATCH = Number(args.batch ?? 12) // 每次查询包含多少个车站（每站 1 个 around 子句）
const RADIUS = Number(args.radius ?? 2500) // 统一搜索半径（米）
const MAX_PER_CLASS = 14
const LIMIT = args.limit ? Number(args.limit) : 0
const WRITE_EVERY = 5 // 每完成几批落一次 pois.json

// 每站只发 1 个 around 子句（多子句会被镜像按用量拒），拉到要素后再按 tags 归类
const POI_FILTER =
  '^(attraction|museum|viewpoint|zoo|theme_park|gallery|restaurant|cafe|fast_food|food_court|hotel|guest_house|hostel|motel)$'
const A_RE = /^(attraction|museum|viewpoint|zoo|theme_park|gallery)$/
const F_RE = /^(restaurant|cafe|fast_food|food_court)$/
const H_RE = /^(hotel|guest_house|hostel|motel)$/
const CATS = {
  a: { label: '景点' },
  f: { label: '美食' },
  h: { label: '住宿' },
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let blockedUntil = 0 // 被镜像限流后的全局冷却时间戳
const km = (a, b) => {
  const c = Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180)
  return Math.hypot((b[1] - a[1]) * c, b[0] - a[0]) * 111.32
}

function loadStations() {
  const all = JSON.parse(readFileSync('public/data/stations.json', 'utf8'))
  // 只要落在中国及中老铁路范围内、有坐标的站
  const inRange = all.filter((s) => s.lat > 15 && s.lat < 56 && s.lng > 70 && s.lng < 140)
  const top = Number(args.top ?? 0)
  if (!top || top >= inRange.length) return inRange
  // 按停靠车次数排序：优先覆盖客流集中的站，POI 数据更有价值
  const counts = stopCounts()
  return [...inRange].sort((a, b) => (counts[b.code] ?? 0) - (counts[a.code] ?? 0)).slice(0, top)
}

function stopCounts() {
  try {
    const trains = JSON.parse(readFileSync('public/data/trains.json', 'utf8'))
    const counts = {}
    for (const t of trains) for (const st of t.stops) counts[st.code] = (counts[st.code] ?? 0) + 1
    return counts
  } catch {
    return {}
  }
}

function batchFile(i, stations) {
  // 名字里带上本批车站范围：换 --batch 大小后旧缓存不会误命中
  const a = stations[0]?.code ?? 'X'
  const b = stations[stations.length - 1]?.code ?? 'Y'
  return `${CACHE_DIR}/batch_${String(i).padStart(4, '0')}_${a}-${b}.json`
}

function buildQuery(stations) {
  const parts = stations.map(
    (s) =>
      `nwr[~"^(tourism|amenity)$"~"${POI_FILTER}"](around:${RADIUS},${s.lat.toFixed(5)},${s.lng.toFixed(5)});`,
  )
  return `[out:json][timeout:240];(${parts.join('')});out center tags;`
}

async function fetchBatch(stations) {
  const q = buildQuery(stations)
  for (const mirror of MIRRORS) {
    const host = new URL(mirror).host
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await sleep(attempt * 15000)
      const tmp = `${CACHE_DIR}/.tmp.json`
      const curlArgs = ['-s', '--max-time', '300', '-A', UA, '-X', 'POST', mirror,
        '--data-urlencode', `data=${q}`, '-o', tmp, '-w', '%{http_code}']
      if (PROXY) curlArgs.splice(1, 0, '-x', PROXY)
      let status = 0
      try {
        status = Number(execFileSync('curl', curlArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim())
      } catch {
        status = 0
      }
      if (status === 200) {
        try {
          const j = JSON.parse(readFileSync(tmp, 'utf8'))
          if (Array.isArray(j.elements)) return { ok: true, elements: j.elements }
        } catch {
          /* 响应截断，重试 */
        }
      }
      if (status === 403) {
        blockedUntil = Date.now() + 45000
        console.warn(`  · ${host} 403（限流），冷却 45s`)
        break // 换下一个镜像，不在同一镜像上连撞
      }
      console.warn(`  · ${host} HTTP ${status || 'ERR'}（第 ${attempt + 1} 次）`)
    }
  }
  return { ok: false }
}

/** 把原始 elements 归到最近的批次车站，按类别留最近 N 个 */
function reduceBatch(stations, elements) {
  const byStation = {}
  for (const s of stations) byStation[s.code] = { a: [], f: [], h: [] }
  for (const el of elements ?? []) {
    const lat = el.lat ?? el.center?.lat
    const lng = el.lon ?? el.center?.lon
    const name = el.tags?.name ?? el.tags?.['name:zh']
    if (lat == null || lng == null || !name) continue
    const pt = [lat, lng]
    // 类别：按 tags 判定（一个 POI 只归一类）
    const tags = el.tags ?? {}
    let cat = null
    if (F_RE.test(tags.amenity ?? '')) cat = 'f'
    else if (H_RE.test(tags.tourism ?? '')) cat = 'h'
    else if (A_RE.test(tags.tourism ?? '')) cat = 'a'
    if (!cat) continue
    // 最近的批次车站
    let best = null
    for (const s of stations) {
      const d = km(pt, [s.lat, s.lng])
      if (!best || d < best.d) best = { code: s.code, d }
    }
    if (!best || best.d * 1000 > RADIUS) continue
    byStation[best.code][cat].push([name, +lat.toFixed(5), +lng.toFixed(5), +best.d.toFixed(2)])
  }
  for (const code of Object.keys(byStation)) {
    for (const key of Object.keys(CATS)) {
      const list = byStation[code][key]
      list.sort((x, y) => x[3] - y[3])
      byStation[code][key] = list.slice(0, MAX_PER_CLASS)
    }
  }
  return byStation
}

function mergeInto(out, part) {
  for (const [code, v] of Object.entries(part)) {
    const cur = (out[code] ??= { a: [], f: [], h: [] })
    for (const key of Object.keys(CATS)) {
      const seen = new Set(cur[key].map((x) => x[0]))
      for (const item of v[key]) if (!seen.has(item[0])) cur[key].push(item)
      cur[key].sort((x, y) => x[3] - y[3])
      cur[key] = cur[key].slice(0, MAX_PER_CLASS)
    }
  }
}

function writePayload(out, stations, batchCount) {
  const withAny = Object.values(out).filter((v) => v.a.length + v.f.length + v.h.length > 0).length
  const counts = Object.values(out).reduce(
    (acc, v) => ({ a: acc.a + v.a.length, f: acc.f + v.f.length, h: acc.h + v.h.length }),
    { a: 0, f: 0, h: 0 },
  )
  const payload = {
    generatedAt: new Date().toISOString().slice(0, 10),
    source: 'OpenStreetMap Overpass（tourism / amenity 标签）',
    attribution: '© OpenStreetMap contributors — ODbL',
    radius: RADIUS,
    classes: { a: '景点', f: '美食', h: '住宿' },
    stations: out,
  }
  writeFileSync(OUT, JSON.stringify(payload))
  const mb = (statSync(OUT).size / 1048576).toFixed(2)
  console.log(
    `  ↳ ${OUT} 更新：${mb}MB，批次 ${batchCount}，有 POI 的车站 ${withAny}/${stations.length}；景点 ${counts.a} / 美食 ${counts.f} / 住宿 ${counts.h}`,
  )
}

function cacheFiles() {
  if (!existsSync(CACHE_DIR)) return []
  return readdirSync(CACHE_DIR)
    .filter((x) => /^batch_\d+\.json$/.test(x))
    .sort()
}

async function main() {
  mkdirSync(CACHE_DIR, { recursive: true })
  const stations = loadStations()
  const byCode = Object.fromEntries(stations.map((s) => [s.code, s]))
  const batches = []
  for (let i = 0; i < stations.length; i += BATCH) batches.push(stations.slice(i, i + BATCH))
  const total = LIMIT ? Math.min(LIMIT, batches.length) : batches.length
  console.log(`→ 车站 ${stations.length} 个 → ${batches.length} 批（本次跑 ${total} 批，每批 ${BATCH} 站）`)

  // 以已发布的 pois.json 为底（边抓边补充，不会把已有覆盖清零）
  const out = {}
  if (existsSync(OUT)) {
    try {
      const prev = JSON.parse(readFileSync(OUT, 'utf8'))
      if (prev?.stations) Object.assign(out, prev.stations)
    } catch {
      /* 旧文件损坏就忽略 */
    }
  }
  console.log(`  以已发布数据为底：${Object.keys(out).length} 个车站`)
  let files = 0
  for (const f of cacheFiles()) {
    try {
      const j = JSON.parse(readFileSync(`${CACHE_DIR}/${f}`, 'utf8'))
      const stationsInBatch = j.stations.map((code) => byCode[code]).filter(Boolean)
      mergeInto(out, reduceBatch(stationsInBatch, j.elements))
      files++
    } catch {
      console.warn(`  ⚠ 跳过损坏批次 ${f}`)
    }
  }
  if (files) console.log(`  已有缓存批次 ${files} 个，先合并一次`)
  writePayload(out, stations, files)

  let done = 0
  let cached = 0
  for (let i = 0; i < total; i++) {
    const f = batchFile(i, batches[i])
    if (existsSync(f) && statSync(f).size > 20) {
      cached++
      continue
    }
    const r = await fetchBatch(batches[i])
    if (!r.ok) {
      console.warn(`✗ 第 ${i + 1}/${total} 批失败（重跑脚本会续跑）`)
      continue
    }
    writeFileSync(f, JSON.stringify({ stations: batches[i].map((s) => s.code), elements: r.elements }))
    mergeInto(out, reduceBatch(batches[i], r.elements))
    done++
    console.log(`✓ 第 ${i + 1}/${total} 批：${r.elements.length} 个 POI（新增批次 ${done}）`)
    if (done % WRITE_EVERY === 0) writePayload(out, stations, cached + done)
    const wait = Math.max(4000 + Math.random() * 4000, blockedUntil - Date.now())
    await sleep(wait)
  }
  console.log(`  批次：新增 ${done}，缓存命中 ${cached}`)
  writePayload(out, stations, cached + done)
}

main()
