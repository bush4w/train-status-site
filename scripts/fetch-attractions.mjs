// 全国车站景点批量抓取：OSM Overpass 5° 网格 → 归到最近车站（≤8km）→ 并入 public/data/pois.json
//
// 为什么不用「每站 around」：3,768 站 × 1 次查询会被镜像限流（403/502），跑几天也跑不完；
// 改成按 5° 网格整块抓 tourism=attraction 类要素（每格十几秒、几百 KB），一次覆盖全国。
// 美食/住宿仍沿用 fetch-pois.mjs 的枢纽站模式（小站按用户口径走平台外链）。
//
// 用法：
//   node scripts/fetch-attractions.mjs                 # 全部网格（缓存续跑）
//   node scripts/fetch-attractions.mjs --limit=3       # 只跑前 3 格（烟测）
//   --proxy=http://127.0.0.1:10808 --radius=8000 --max=14
//
// 归属：© OpenStreetMap contributors，ODbL。

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/)
    return m ? [m[1], m[2] ?? true] : [a, true]
  }),
)

const PROXY = args.proxy ?? null
const UA = 'train-status-site/1.0 (personal learning project; low-frequency attraction extraction)'
const MIRRORS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
]
const CACHE_DIR = '.cache/attractions'
const OUT = 'public/data/pois.json'
const CELL = 5 // 网格边长（度）
const RADIUS_KM = Number(args.radius ?? 8) // 景点归到车站的最大距离
const MAX_PER_STATION = Number(args.max ?? 14)
const LIMIT = args.limit ? Number(args.limit) : 0
const BBOX = { s: 18, n: 54, w: 73, e: 135 }
const FILTER = '^(attraction|museum|viewpoint|zoo|theme_park|gallery)$'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let blockedUntil = 0
const km = (a, b) => {
  const c = Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180)
  return Math.hypot((b[1] - a[1]) * c, b[0] - a[0]) * 111.32
}

function loadStations() {
  const all = JSON.parse(readFileSync('public/data/stations.json', 'utf8'))
  return all.filter((s) => s.lat > 15 && s.lat < 56 && s.lng > 70 && s.lng < 140)
}

function cells() {
  const out = []
  for (let lat = BBOX.s; lat < BBOX.n; lat += CELL) {
    for (let lon = BBOX.w; lon < BBOX.e; lon += CELL) {
      out.push({ lat, lon, n: Math.min(lat + CELL, BBOX.n), e: Math.min(lon + CELL, BBOX.e) })
    }
  }
  return out
}

function cellFile(c) {
  return `${CACHE_DIR}/cell_${c.lat}_${c.lon}.json`
}

function buildQuery(c) {
  return `[out:json][timeout:300];(nwr["tourism"~"${FILTER}"](${c.lat},${c.lon},${c.n},${c.e}););out center tags;`
}

async function fetchCell(c) {
  const q = buildQuery(c)
  for (const mirror of MIRRORS) {
    const host = new URL(mirror).host
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await sleep(attempt * 15000)
      const tmp = `${CACHE_DIR}/.tmp.json`
      const curlArgs = ['-s', '--max-time', '420', '-A', UA, '-X', 'POST', mirror,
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
          /* 截断重试 */
        }
      }
      if (status === 403) {
        blockedUntil = Date.now() + 45000
        console.warn(`  · ${host} 403（限流），冷却 45s`)
        break
      }
      console.warn(`  · ${host} HTTP ${status || 'ERR'}（第 ${attempt + 1} 次）`)
    }
  }
  return { ok: false }
}

/** 车站网格索引（0.1°），避免每个景点都遍历 3,700 个站 */
function stationIndex(stations) {
  const grid = new Map()
  for (const s of stations) {
    const k = `${Math.floor(s.lat / 0.1)}_${Math.floor(s.lng / 0.1)}`
    let arr = grid.get(k)
    if (!arr) grid.set(k, (arr = []))
    arr.push(s)
  }
  return grid
}

function reduceCell(grid, elements) {
  const byStation = {}
  for (const el of elements ?? []) {
    const lat = el.lat ?? el.center?.lat
    const lng = el.lon ?? el.center?.lon
    const name = el.tags?.name ?? el.tags?.['name:zh']
    if (lat == null || lng == null || !name) continue
    const la = Math.floor(lat / 0.1)
    const ln = Math.floor(lng / 0.1)
    let best = null
    for (let da = -1; da <= 1; da++) {
      for (let db = -1; db <= 1; db++) {
        const arr = grid.get(`${la + da}_${ln + db}`)
        if (!arr) continue
        for (const s of arr) {
          const d = km([lat, lng], [s.lat, s.lng])
          if (!best || d < best.d) best = { code: s.code, d }
        }
      }
    }
    if (!best || best.d > RADIUS_KM) continue
    ;(byStation[best.code] ??= []).push([name, +lat.toFixed(5), +lng.toFixed(5), +best.d.toFixed(2)])
  }
  for (const code of Object.keys(byStation)) {
    const list = byStation[code]
    list.sort((x, y) => x[3] - y[3])
    byStation[code] = list.slice(0, MAX_PER_STATION)
  }
  return byStation
}

function mergeAttractions(out, part) {
  for (const [code, list] of Object.entries(part)) {
    const cur = (out[code] ??= { a: [], f: [], h: [] })
    const seen = new Set(cur.a.map((x) => x[0]))
    for (const item of list) if (!seen.has(item[0])) cur.a.push(item)
    cur.a.sort((x, y) => x[3] - y[3])
    cur.a = cur.a.slice(0, MAX_PER_STATION)
  }
}

function writePayload(out) {
  const withAny = Object.values(out).filter((v) => v.a.length + v.f.length + v.h.length > 0).length
  let a = 0
  let f = 0
  let h = 0
  for (const v of Object.values(out)) {
    a += v.a.length
    f += v.f.length
    h += v.h.length
  }
  const payload = {
    generatedAt: new Date().toISOString().slice(0, 10),
    source: 'OpenStreetMap Overpass（tourism / amenity 标签）',
    attribution: '© OpenStreetMap contributors — ODbL',
    radius: { attraction: RADIUS_KM * 1000, foodHotel: 2500 },
    classes: { a: '景点', f: '美食', h: '住宿' },
    stations: out,
  }
  writeFileSync(OUT, JSON.stringify(payload))
  const mb = (statSync(OUT).size / 1048576).toFixed(2)
  console.log(`  ↳ pois.json：${mb}MB，有数据车站 ${withAny}，景点 ${a} / 美食 ${f} / 住宿 ${h}`)
}

async function main() {
  mkdirSync(CACHE_DIR, { recursive: true })
  const stations = loadStations()
  const grid = stationIndex(stations)
  const list = cells()
  const total = LIMIT ? Math.min(LIMIT, list.length) : list.length
  console.log(`→ 网格 ${list.length} 个（${CELL}°），本次跑 ${total} 个；车站 ${stations.length}`)

  // 以已发布数据为底（保留美食/住宿）
  const out = {}
  if (existsSync(OUT)) {
    try {
      const prev = JSON.parse(readFileSync(OUT, 'utf8'))
      if (prev?.stations) Object.assign(out, prev.stations)
    } catch {
      /* 忽略损坏 */
    }
  }
  console.log(`  以已发布数据为底：${Object.keys(out).length} 个车站`)

  // 先合并已有缓存网格
  let cached = 0
  for (const c of list) {
    const f = cellFile(c)
    if (!existsSync(f) || statSync(f).size < 20) continue
    try {
      const j = JSON.parse(readFileSync(f, 'utf8'))
      mergeAttractions(out, reduceCell(grid, j.elements))
      cached++
    } catch {
      console.warn(`  ⚠ 跳过损坏网格 ${f}`)
    }
  }
  if (cached) console.log(`  已有缓存网格 ${cached} 个，先合并`)

  let done = 0
  for (let i = 0; i < total; i++) {
    const c = list[i]
    const f = cellFile(c)
    if (existsSync(f) && statSync(f).size > 20) continue
    if (Date.now() < blockedUntil) await sleep(blockedUntil - Date.now())
    const r = await fetchCell(c)
    if (!r.ok) {
      console.warn(`✗ 网格 ${c.lat},${c.lon} 失败（重跑续抓）`)
      continue
    }
    writeFileSync(f, JSON.stringify({ cell: [c.lat, c.lon], elements: r.elements }))
    mergeAttractions(out, reduceCell(grid, r.elements))
    done++
    console.log(`✓ 网格 ${c.lat},${c.lon}：${r.elements.length} 个景点要素（新增 ${done}）`)
    writePayload(out)
    const wait = Math.max(3000 + Math.random() * 3000, blockedUntil - Date.now())
    await sleep(wait)
  }
  writePayload(out)
  console.log(`✓ 完成：新增网格 ${done}，缓存命中 ${cached}`)
}

main()
