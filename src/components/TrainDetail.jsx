import { computeTrainPosition } from '../lib/position'
import { statusColor, STATUS_TEXT } from '../lib/status'
import { trainTypeInfo } from '../lib/train-type'
import { isPrevDayInstance } from '../lib/train-id'
import { specialServiceOf } from '../lib/special-service'

// F3 车次详情：点击列车后展示车次、当前区间、正晚点与全程时刻表
// 时刻表高亮当前所在站（运行中时同时标记前方站）
export default function TrainDetail({ train, stationsMap, simMinutes, nowAbs, onClose, onJourney }) {
  const special = specialServiceOf(train)
  // 与车型名重复时不重复挂徽标（如 Y 字头已是「旅游专线」）
  const showSpecial = special && special.label !== type.label
  const pos = computeTrainPosition(train, stationsMap, nowAbs ?? simMinutes)
  const known = train.delayKnown !== false
  const color = statusColor(pos.delay, known)
  const type = trainTypeInfo(train.no)
  const first = stationsMap[train.stops[0].code]
  const last = stationsMap[train.stops[train.stops.length - 1].code]

  return (
    <div className="detail">
      <div className="detail-head">
        <span className="detail-no" style={{ background: type.color }}>
          {train.no}
        </span>
        <span className="detail-route">
          {first.name} → {last.name}
          <span className="detail-type" title={type.desc}>
            {type.label} · {type.speed}
          </span>
          {train.crossDay && <span className="detail-type next-day">跨日</span>}
          {isPrevDayInstance(train) && <span className="detail-type next-day">昨发</span>}
          {showSpecial && (
            <span className="detail-type special" title={special.desc}>
              {special.label}
            </span>
          )}
        </span>
        <button type="button" className="detail-close btn-icon" onClick={onClose} aria-label="关闭">
          ×
        </button>
      </div>

      <div className="detail-status">
        <span className="badge" style={{ background: color }}>
          {STATUS_TEXT[pos.status]}
        </span>
        <span className={known ? (pos.delay ? 'delay-text' : 'ontime-text') : 'unknown-text'}>
          {known ? (pos.delay ? `晚点 ${pos.delay} 分` : '正点') : '未实测'}
        </span>
      </div>

      <div className="detail-current">
        <div>{pos.label}</div>
        {pos.nextStation && (
          <div className="muted">
            预计 {pos.arrTime} 到 {pos.nextStation}
          </div>
        )}
        {onJourney && (
          <button type="button" className="diagram-btn" onClick={onJourney}>
            📈 查看全程运行图
          </button>
        )}
      </div>

      <table className="detail-timetable">
        <thead>
          <tr>
            <th>车站</th>
            <th>到</th>
            <th>发</th>
          </tr>
        </thead>
        <tbody>
          {train.stops.map((s, i) => {
            const isCurrent = i === pos.stopIndex
            const isNext = i === pos.nextIndex
            return (
              <tr
                key={s.code}
                className={isCurrent ? 'current' : isNext ? 'next' : ''}
              >
                <td>
                  {stationsMap[s.code].name}
                  {isCurrent && <span className="here">◀ 当前</span>}
                </td>
                <td>
                  {s.arr ?? '—'}
                  {s.arrDay > 0 && <span className="next-day">次日</span>}
                </td>
                <td>
                  {s.dep ?? '—'}
                  {s.depDay > 0 && <span className="next-day">次日</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>

      <div className="detail-note">
        {known ? '推算位置 · 非官方实时数据，仅供参考' : '本轮抽样未覆盖该车次 · 位置为时刻表推算，仅供参考'}
      </div>
    </div>
  )
}
