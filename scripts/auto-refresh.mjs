// 定时自动刷新：以随机间隔重跑数据管道（US-14 防风控）
//
// 用法：
//   npm run refresh                     # 常驻循环（默认 15±8 分钟随机间隔）
//   npm run refresh:once                # 只刷一轮
//   node scripts/auto-refresh.mjs --base-min=20 --jitter-min=10
//
// 随机化设计（三层）：
//   轮次间隔 base±jitter（均匀分布，下限 1 分钟）→ 轮前预备抖动 0–90s → 管道内请求间隔 1–3s + 车次顺序洗牌
// 日志：控制台 + .cache/refresh.log（gitignored）
// 数据日期不是今天时，本轮先跑全量抓取 + 重建 + 构建（失败后 2 小时内不重试）
// Ctrl+C 退出；数据文件原子性由管道自身保证（失败时保留上一轮数据）

import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { nextIntervalMs, preDelayMs } from './lib/schedule.mjs'
import { isLocked, isPidAlive } from './lib/lock.mjs'

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/)
    return m ? [m[1], m[2] ?? true] : [a, true]
  }),
)
const BASE_MIN = Number(args['base-min'] ?? 15)
const JITTER_MIN = Number(args['jitter-min'] ?? 8)
const PRE_DELAY_MAX_SEC = 90
const LOG = '.cache/refresh.log'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function log(msg) {
  const line = `[${new Date().toLocaleString('zh-CN', { hour12: false })}] ${msg}`
  console.log(line)
  try {
    mkdirSync('.cache', { recursive: true })
    appendFileSync(LOG, line + '\n')
  } catch { /* 日志失败不影响主流程 */ }
}

// 常驻循环单实例：计划任务可能重复拉起，已有存活进程时直接退出
const DAEMON_LOCK = '.cache/refresh-daemon.lock'

function claimDaemon() {
  try {
    if (existsSync(DAEMON_LOCK)) {
      const prev = JSON.parse(readFileSync(DAEMON_LOCK, 'utf8'))
      if (prev?.pid !== process.pid && isPidAlive(prev?.pid)) return prev
    }
  } catch {
    /* 锁损坏按无锁处理 */
  }
  try {
    mkdirSync('.cache', { recursive: true })
    writeFileSync(DAEMON_LOCK, JSON.stringify({ pid: process.pid, startedAt: Date.now() }))
  } catch {
    /* 锁写入失败不阻断刷新 */
  }
  return null
}

function releaseDaemon() {
  try {
    const prev = JSON.parse(readFileSync(DAEMON_LOCK, 'utf8'))
    if (prev?.pid === process.pid) unlinkSync(DAEMON_LOCK)
  } catch {
    /* 忽略 */
  }
}

// 预览/静态部署读取 dist/live：每轮把实时数据同步过去，页面不刷新也能拿到新晚点
function syncLiveToDist() {
  const distDir = 'dist/live'
  if (!existsSync(distDir)) return
  for (const f of ['delays.json', 'fetch-status.json']) {
    const src = `public/live/${f}`
    if (!existsSync(src)) continue
    try {
      writeFileSync(`${distDir}/${f}`, readFileSync(src))
    } catch {
      /* 同步失败不影响主流程 */
    }
  }
}

function run(cmd, argv, shell = false) {
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { stdio: 'inherit', shell })
    child.on('close', (code) => resolve(code === 0))
  })
}

function todayStr() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function readDataDate() {
  try {
    return JSON.parse(readFileSync('public/data/status.json', 'utf8')).dataDate ?? null
  } catch {
    return null
  }
}

// 数据日期不是今天时，跑一次全量抓取 + 重建 + 构建；失败后 2 小时内不重试，避免反复请求
const FULL_ATTEMPT = '.cache/last-full-attempt.json'
function fullFetchDue() {
  if (readDataDate() === todayStr()) return false
  try {
    const { at } = JSON.parse(readFileSync(FULL_ATTEMPT, 'utf8'))
    if (Date.now() - Number(at) < 2 * 60 * 60 * 1000) return false
  } catch {
    /* 无记录按到期处理 */
  }
  try {
    writeFileSync(FULL_ATTEMPT, JSON.stringify({ at: Date.now() }))
  } catch {
    /* 记录失败不阻断 */
  }
  return true
}

async function refreshFullDataIfStale() {
  const staleDate = readDataDate()
  if (!fullFetchDue()) return false
  log(`数据日期 ${staleDate ?? '未知'} 不是今天，先跑全量抓取与重建`)
  const steps = [
    ['全量抓取', process.execPath, ['scripts/fetch-railway-data.mjs', '--full']],
    ['车站坐标', process.execPath, ['scripts/build-lines.mjs', '--stations-only']],
    ['坐标同步', process.execPath, ['scripts/apply-station-coords.mjs']],
    ['线位重建', process.execPath, ['scripts/build-lines.mjs']],
    ['区县重建', process.execPath, ['scripts/build-counties.mjs']],
    ['构建产物', 'npm', ['run', 'build'], true],
  ]
  for (const [label, cmd, argv, shell] of steps) {
    const ok = await run(cmd, argv, Boolean(shell))
    log(`${ok ? '✓' : '✗'} ${label}`)
    if (!ok && label === '全量抓取') return false
  }
  return true
}

function runPipeline() {
  return new Promise((resolve) => {
    // 定时轮次只做正晚点抽样刷新（~25 请求/轮，轻量防风控）；
    // 时刻表全量刷新请手动跑 npm run fetch（运行图调整周期约数周一次）
    const child = spawn(process.execPath, ['scripts/fetch-railway-data.mjs', '--delays-only'], { stdio: 'inherit' })
    child.on('close', (code) => resolve(code === 0))
  })
}

async function main() {
  const once = Boolean(args.once)
  if (!once) {
    const owner = claimDaemon()
    if (owner) {
      log(`已有刷新循环在运行（pid ${owner.pid}），本次退出`)
      return
    }
  }
  log(`自动刷新启动：间隔 ${BASE_MIN}±${JITTER_MIN} 分钟（随机），轮前抖动 0–${PRE_DELAY_MAX_SEC}s${once ? '，单轮模式' : ''}`)
  for (;;) {
    const pre = preDelayMs(PRE_DELAY_MAX_SEC)
    log(`轮前抖动 ${Math.round(pre / 1000)}s`)
    await sleep(pre)
    const lockState = isLocked()
    if (lockState.running) {
      log(`全量抓取进行中（pid ${lockState.lock.pid}），跳过本轮，避免覆盖主数据`)
    } else {
      // 数据日期过旧时先补全量（含抽样与构建）；失败则退回只刷正晚点
      const refreshed = once ? false : await refreshFullDataIfStale()
      if (refreshed) {
        log('全量数据已更新（本轮不再重复抽样）')
      } else {
        const ok = await runPipeline()
        syncLiveToDist()
        log(ok ? '本轮刷新完成 ✓' : '本轮刷新失败 ✗（保留上一轮数据，下轮重试）')
      }
    }
    if (once) break
    const wait = nextIntervalMs(BASE_MIN, JITTER_MIN)
    log(`下轮约 ${Math.round(wait / 60000)} 分钟后`)
    await sleep(wait)
  }
}

process.on('SIGINT', () => {
  releaseDaemon()
  log('收到退出信号，自动刷新停止')
  process.exit(0)
})
process.on('SIGTERM', () => {
  releaseDaemon()
  process.exit(0)
})

main()
