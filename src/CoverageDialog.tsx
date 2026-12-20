import { Fragment, useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  COLUMNS, CORE_OUTLETS, EVENTS, JUDGE, OTHER_OUTLETS, OUTLETS, REPORTS,
} from './data/coverage'
import type { Report } from './data/coverage'
import { intensityOf } from './data/intensity'

const COLORS = [
  '#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f',
  '#bcbd22', '#17becf', '#393b79', '#e6550d', '#31a354', '#756bb1', '#636363',
]
const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'cross'] as const
const STAR = Array.from({ length: 10 }, (_, i) => {
  const a = (Math.PI / 5) * i - Math.PI / 2
  const r = i % 2 ? 4 : 9
  return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`
}).join(' L')
type Shape = (typeof SHAPES)[number] | 'star'

const styleOf = (outlet: string) => {
  if (outlet === JUDGE) return { color: 'var(--fg)', shape: 'star' as Shape }
  const i = OUTLETS.indexOf(outlet)
  return { color: COLORS[i % COLORS.length], shape: SHAPES[i % SHAPES.length] as Shape }
}

function Mark({ shape, r = 6 }: { shape: Shape; r?: number }) {
  switch (shape) {
    case 'circle': return <circle r={r} />
    case 'square': return <rect x={-r} y={-r} width={2 * r} height={2 * r} />
    case 'triangle': return <path d={`M0 ${-r - 1} L${r + 1} ${r} L${-r - 1} ${r} Z`} />
    case 'diamond': return <path d={`M0 ${-r - 1} L${r + 1} 0 L0 ${r + 1} L${-r - 1} 0 Z`} />
    case 'star': return <path d={`M${STAR} Z`} />
    case 'cross': return <path d={`M${-r} ${-2} H${-2} V${-r} H2 V${-2} H${r} V2 H2 V${r} H${-2} V2 H${-r} Z`} />
  }
}

const W = 720
const H = 380
const M = { l: 44, r: 16, t: 14, b: 34 }
const Y_LEVELS = [4, 3, 2, 1, 0, -1, -2, -3, -4]

interface Point {
  key: string
  outlet: string
  col: number
  score: number
  evTitle: string
  evColumn: string
  base: number
  baseReason: string
  /** 畫成這一點的報導;事實分析點沒有 */
  rep?: Report
  /** 同一家對同一事件的全部報導 */
  all: Report[]
}

/** 以網址決定的固定亂數(0~1),重新整理後位置不變 */
function rand(seed: string, salt: number) {
  let h = 2166136261 ^ salt
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  h ^= h >>> 15
  h = Math.imul(h, 2246822507)
  h ^= h >>> 13
  return ((h >>> 0) % 10000) / 10000
}

/** 同一家對同一事件只畫一點,另加每個事件一個「事實分析」點 */
function buildPoints(): Point[] {
    const evs = new Map(EVENTS.map((e) => [e.id, e]))
    const groups = new Map<string, Report[]>()
    for (const r of REPORTS) groups.set(`${r.event}|${r.outlet}`, [...(groups.get(`${r.event}|${r.outlet}`) ?? []), r])
    const out: Point[] = []
    for (const all of groups.values()) {
      const ev = evs.get(all[0].event)
      if (!ev) continue
      // 同一家對同一事件只畫一點:取最多則所在的欄(平手以事件所屬欄優先),分數取該欄各則平均並四捨五入
      const cnt = new Map<string, number>()
      for (const r of all) cnt.set(r.column, (cnt.get(r.column) ?? 0) + 1)
      const top = Math.max(...cnt.values())
      const col = [...cnt].filter(([, n]) => n === top).map(([c]) => c).includes(ev.column) ? ev.column : [...cnt].find(([, n]) => n === top)![0]
      const inCol = all.filter((r) => r.column === col)
      const mean = inCol.reduce((a, r) => a + r.score, 0) / inCol.length
      const score = Math.sign(mean) * Math.round(Math.abs(mean))
      const rep = [...inCol].sort((x, y) => Math.abs(x.score - mean) - Math.abs(y.score - mean))[0]
      out.push({ key: rep.url, outlet: rep.outlet, col: COLUMNS.indexOf(col as never), score, evTitle: ev.title, evColumn: ev.column, base: ev.base, baseReason: ev.baseReason, rep, all })
    }
    for (const ev of EVENTS) {
      out.push({ key: `judge|${ev.id}`, outlet: JUDGE, col: COLUMNS.indexOf(ev.column), score: ev.base, evTitle: ev.title, evColumn: ev.column, base: ev.base, baseReason: ev.baseReason, all: [] })
    }
    return out
}

function Scatter() {
  const [hover, setHover] = useState<string | null>(null)
  const [locked, setLocked] = useState<string | null>(null)
  const [picked, setPicked] = useState<Point | null>(null)
  const [tip, setTip] = useState<Point | null>(null)
  const active = hover ?? locked

  const points = useMemo<Point[]>(() => buildPoints(), [])

  const cw = (W - M.l - M.r) / COLUMNS.length
  const ch = (H - M.t - M.b) / (Y_LEVELS.length - 1)
  /** 點離格子中心的隨機偏移,限制在格子內,不會跳到相鄰的欄或分數 */
  const px = (p: Point) => M.l + cw * (p.col + 0.5) + (rand(p.key, 1) - 0.5) * cw * 0.6
  const py = (p: Point) => M.t + (4 - p.score) * ch + (rand(p.key, 2) - 0.5) * ch * 0.6

  // 只看某一家時,事實分析的星形仍保留(轉淺灰)
  const dimJudge = !!active && active !== JUDGE
  const shown = points.filter((p) => !active || p.outlet === active || (dimJudge && p.outlet === JUDGE))
  // 繪製順序:事實分析的星形在下層,新聞點在上層
  const ordered = [...shown].sort((a, b) => Number(a.outlet !== JUDGE) - Number(b.outlet !== JUDGE))
  /** 滑鼠所在新聞對應的事實分析點,原地加深放大 */
  const matched = tip && tip.outlet !== JUDGE ? points.find((p) => p.outlet === JUDGE && p.evTitle === tip.evTitle) : undefined

  const legendItem = (o: string) => {
    const { color, shape } = styleOf(o)
    const n = points.filter((p) => p.outlet === o).length
    return (
      <li key={o}>
        <button
          type="button"
          className={`cov-leg${locked === o ? ' on' : ''}`}
          onMouseEnter={() => setHover(o)}
          onMouseLeave={() => setHover(null)}
          onFocus={() => setHover(o)}
          onBlur={() => setHover(null)}
          onClick={() => setLocked(locked === o ? null : o)}
          aria-pressed={locked === o}
        >
          <svg width="16" height="16" viewBox="-8 -8 16 16" fill={color} aria-hidden><Mark shape={shape} r={5} /></svg>
          {o}
          {n > 0 && <small>{n}</small>}
        </button>
      </li>
    )
  }

  return (
    <div>
      <div className="cov-wrap cov-wrap-small">
      <svg viewBox={`0 0 ${W} ${H}`} className="cov-chart" role="img" aria-label="報導評分散點圖">
        {Y_LEVELS.map((y) => (
          <g key={y}>
            <line x1={M.l} x2={W - M.r} y1={M.t + (4 - y) * ch} y2={M.t + (4 - y) * ch} className={y === 0 ? 'cov-zero' : 'cov-grid'} />
          </g>
        ))}
        <text x={M.l - 6} y={M.t + (H - M.t - M.b) / 4} textAnchor="end" className="cov-tick">↑ 正向</text>
        <text x={M.l - 6} y={M.t + ((H - M.t - M.b) * 3) / 4} textAnchor="end" className="cov-tick">↓ 負向</text>
        {COLUMNS.map((c, i) => (
          <g key={c}>
            {i > 0 && <line x1={M.l + cw * i} x2={M.l + cw * i} y1={M.t} y2={H - M.b} className="cov-grid" />}
            <text x={M.l + cw * (i + 0.5)} y={H - 10} textAnchor="middle" className="cov-tick">{c}</text>
          </g>
        ))}
        {ordered.map((p, i) => {
          const { color: base, shape } = styleOf(p.outlet)
          const hit = matched?.key === p.key && p.outlet === JUDGE
          const faded = dimJudge && p.outlet === JUDGE && !hit
          const color = hit ? 'var(--fg)' : faded ? '#b8bcc2' : base
          return (
            <g
              key={`${p.key}|${i}`}
              transform={`translate(${px(p)},${py(p)})${hit ? ' scale(1.5)' : ''}`}
              style={{ fill: color }}
              fillOpacity={hit ? 1 : faded ? 0.7 : p.outlet === JUDGE ? 0.9 : 0.75}
              stroke="var(--card)"
              strokeWidth={0.8}
              className="cov-point"
              tabIndex={0}
              onMouseEnter={() => { setPicked(p); setTip(p) }}
              onMouseLeave={() => setTip(null)}
              onFocus={() => { setPicked(p); setTip(p) }}
              onBlur={() => setTip(null)}
              onClick={() => setPicked(p)}
            >
              <Mark shape={shape} />
              <title>{`${p.outlet}|${p.score > 0 ? '+' : ''}${p.score}|${p.rep?.title ?? p.evTitle}`}</title>
            </g>
          )
        })}
      </svg>
      {tip && (() => {
        // 對應的星形在點的上方時,文字框改放下方,避免蓋住星形;兩者很接近時以外側那一個為基準
        const star = matched ? py(matched) : undefined
        const below = star !== undefined && star < py(tip)
        const near = star !== undefined && Math.abs(star - py(tip)) < 30
        const anchor = near ? (below ? Math.max(star, py(tip)) : Math.min(star, py(tip))) : py(tip)
        return (
          <div className={`cov-tip${below ? ' below' : ''}`} style={{ left: `${(px(tip) / W) * 100}%`, top: `${(anchor / H) * 100}%` }}>
            <strong>{tip.outlet}</strong> {tip.score > 0 ? '+' : ''}{tip.score}<br />{tip.rep?.title ?? tip.evTitle}
          </div>
        )
      })()}
      </div>

      <ul className="cov-legend" aria-label="媒體圖例,點選只顯示該家">
        <li>
          <button type="button" className={`cov-leg cov-all${!active ? ' on' : ''}`} onClick={() => { setLocked(null); setHover(null) }}>
            全部
          </button>
        </li>
        <li className="cov-group">查核團隊的判斷</li>
        {legendItem(JUDGE)}
        <li className="cov-group">來源 7 家</li>
        {CORE_OUTLETS.map(legendItem)}
        <li className="cov-group">比對的其他媒體</li>
        {OTHER_OUTLETS.map(legendItem)}
      </ul>

      <div className="cov-detail" aria-live="polite">
        {picked ? (
          <>
            <p><strong>{picked.evTitle}</strong></p>
            {picked.rep ? (
              <>
                <p>
                  {picked.outlet}:<a href={picked.rep.url} target="_blank" rel="noreferrer">{picked.rep.title}</a>
                </p>
                <p>
                  標題帶給「{COLUMNS[picked.col]}」的印象分:{picked.score > 0 ? '+' : ''}{picked.score}(只依標題判定)。
                  {COLUMNS[picked.col] !== picked.evColumn
                    ? <>事件本身歸在「{picked.evColumn}」,但標題的寫法把印象導向「{COLUMNS[picked.col]}」,所以畫在這一欄。</>
                    : <>事件本身的最終裁決分 {picked.base > 0 ? '+' : ''}{picked.base}({picked.baseReason})。</>}
                </p>
                {picked.all.length > 1 && (
                  <details>
                    <summary>{picked.outlet}對這個事件共 {picked.all.length} 則報導,只畫一點(取平均後四捨五入)</summary>
                    <ul>
                      {picked.all.map((r) => (
                        <li key={r.url}>
                          <a href={r.url} target="_blank" rel="noreferrer">{r.title}</a>({r.column} {r.score > 0 ? '+' : ''}{r.score})
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            ) : (
              <p>
                事實分析(查核團隊判斷):這個事件歸在「{picked.evColumn}」,事件本身的分數 {picked.base > 0 ? '+' : ''}{picked.base}。理由:{picked.baseReason}。
                這是只看事件本身、不看任何媒體標題的判斷,可能有誤。
              </p>
            )}
          </>
        ) : (
          <p className="cov-hint">移到或點選圖上的點,這裡顯示該則報導與評分理由;星形是查核團隊對事件本身的判斷。</p>
        )}
      </div>
    </div>
  )
}

/** 各媒體與「事實分析」的比較:只看該媒體有報導的事件 */
function compare(points: Point[], outlet: string) {
  const judge = new Map(points.filter((p) => p.outlet === JUDGE).map((p) => [p.evTitle, p]))
  const mine = points.filter((p) => p.outlet === outlet)
  const pairs = mine.map((p) => ({ p, j: judge.get(p.evTitle)! })).filter((x) => x.j)
  if (!pairs.length) return null
  const same = pairs.filter(({ p, j }) => p.col === j.col)
  // 標題沒標明方向(0 分)不算不一致;標題有方向時,要和事實同向(事實 0 分而標題有方向,算不一致)
  const dir = same.filter(({ p, j }) => p.score === 0 || Math.sign(p.score) === Math.sign(j.score)).length
  // 分布相似度:把(政黨欄,分數)當格子,比較兩邊各格子的點數,取重疊比例
  const cell = (x: Point) => `${x.col}|${x.score}`
  const hm = new Map<string, number>()
  const hj = new Map<string, number>()
  for (const { p, j } of pairs) {
    hm.set(cell(p), (hm.get(cell(p)) ?? 0) + 1)
    hj.set(cell(j), (hj.get(cell(j)) ?? 0) + 1)
  }
  let overlap = 0
  for (const [k, v] of hm) overlap += Math.min(v, hj.get(k) ?? 0)
  return { n: pairs.length, overlap: overlap / pairs.length, dir: dir / pairs.length }
}

/** 各媒體標題語氣統計與和事實分析的相似度 */
/** 結論欄標籤用的短詞 */
const SHORT_VERDICT: Record<string, string> = {
  對民進黨相關事件較負面: '報導民進黨較負面',
  對國民黨相關事件較負面: '報導國民黨較負面',
  看不出明顯差異: '無明顯差異',
}

/** 方向一致達這個比例才上綠色 */
const DIR_GOOD = 0.75
/** 平均情緒值表:某媒體在某政黨欄的報導不超過這個則數,該格灰字、不上色,則數後標「樣本偏少」 */
const EMO_FEW = 20
/** 與事實分析比較(分布相似度、方向一致、與事實相符度高)至少要有的對照則數 */
const FACT_MIN_N = 50

function ToneTable() {
  const points = useMemo(() => buildPoints(), [])
  const rows = OUTLETS.map((o) => {
    const rs = REPORTS.filter((r) => r.outlet === o)
    const byCol = (c: string) => {
      const xs = rs.filter((r) => r.column === c)
      return { n: xs.length, avg: xs.length ? xs.reduce((a, r) => a + r.score, 0) / xs.length : 0 }
    }
    const d = byCol('民進黨')
    const k = byCol('國民黨')
    const inten = (c: string) => {
      const xs = rs.filter((r) => r.column === c)
      return { n: xs.length, avg: xs.length ? xs.reduce((a, r) => a + intensityOf(r.title).score, 0) / xs.length : 0 }
    }
    let verdict = '樣本不足'
    if (d.n >= 5 && k.n >= 5) {
      const diff = d.avg - k.avg
      verdict = Math.abs(diff) < 0.15
        ? '看不出明顯差異'
        : diff < 0 ? '對民進黨相關事件較負面' : '對國民黨相關事件較負面'
    }
    return { o, n: rs.length, d, k, di: inten('民進黨'), ki: inten('國民黨'), verdict, c: compare(points, o) }
  }).filter((r) => r.n > 0)
  const MIN_N = 5
  const f = (x: { n: number; avg: number }) => (x.n ? `${x.avg > 0 ? '+' : ''}${x.avg.toFixed(2)}(${x.n})` : '—')
  const g = (x: { n: number; avg: number }) => (x.n ? `${x.avg.toFixed(2)}(${x.n})` : '—')
  const pct = (x: number) => `${Math.round(x * 100)}%`
  const sgn = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`
  const usable = (x: { n: number }) => x.n >= MIN_N
  const quantile = (xs: number[], p: number) => {
    const v = [...xs].sort((a, b) => a - b)
    if (!v.length) return 0
    const i = (v.length - 1) * p
    return v[Math.floor(i)] + (v[Math.ceil(i)] - v[Math.floor(i)]) * (i - Math.floor(i))
  }
  /** 只強調「特別」的格子:平均標題印象分最低四分之一標紅,用字激烈度最高四分之一標橘;越極端顏色越深 */
  /** 報導總則數不到 FACT_MIN_N 的媒體:整行灰字,不參與全表門檻,結論只標「樣本數偏低不評論」 */
  const small = (r: (typeof rows)[number]) => r.n < FACT_MIN_N
  const big = rows.filter((r) => !small(r))
  const avgVals = big.flatMap((r) => [r.d, r.k]).filter(usable).map((x) => x.avg)
  const intVals = big.flatMap((r) => [r.di, r.ki]).filter(usable).map((x) => x.avg)
  const lowQ = quantile(avgVals, 0.25)
  const lowMin = Math.min(...avgVals)
  const highQ = quantile(intVals, 0.75)
  const highMax = Math.max(...intVals)
  const redCell = (x: { n: number; avg: number }): CSSProperties => {
    if (!usable(x)) return { color: 'var(--muted)' }
    if (x.avg > lowQ) return {}
    const t = lowQ === lowMin ? 1 : (lowQ - x.avg) / (lowQ - lowMin)
    return { background: `color-mix(in srgb, #e03131 ${Math.round(25 + t * 55)}%, transparent)`, fontWeight: 700 }
  }
  const orangeCell = (x: { n: number; avg: number }): CSSProperties => {
    if (!usable(x)) return { color: 'var(--muted)' }
    if (x.avg < highQ) return {}
    const t = highMax === highQ ? 1 : (x.avg - highQ) / (highMax - highQ)
    return { background: `color-mix(in srgb, #e8590c ${Math.round(25 + t * 55)}%, transparent)`, fontWeight: 700 }
  }
  /** 判斷標籤:可重複;有任一標籤就不再顯示「對誰較負面」或「看不出明顯差異」 */
  const tagsOf = (r: (typeof rows)[number]) => {
    const t: string[] = []
    if (r.verdict === '看不出明顯差異' && r.c && r.c.n >= FACT_MIN_N && r.c.dir >= DIR_GOOD) t.push('敘事中立')
    if (r.c && r.c.n >= FACT_MIN_N && r.c.overlap > 0.75) t.push('與事實相符度高')
    if (usable(r.di) && usable(r.ki) && r.di.avg < 0.7 && r.ki.avg < 0.7) t.push('情緒用詞較少')
    return t
  }
  /** 該黨欄的用字激烈度落在全表最高四分之一(表中橘色格),且比另一黨高出 0.15 以上(兩黨差不多就不標)時,另加「語氣較強」標籤,不取代其他結論 */
  const hotOf = (r: (typeof rows)[number]) =>
    ([['民進黨', r.di, r.ki], ['國民黨', r.ki, r.di]] as const)
      .filter(([, x, other]) => usable(x) && x.avg >= highQ && (!usable(other) || x.avg - other.avg >= 0.15))
      .map(([party]) => `對${party}語氣較強`)
  const gaps = rows.map((r) => (!small(r) && usable(r.d) && usable(r.k) ? { a: r.k.avg - r.d.avg, i: r.ki.avg - r.di.avg } : null))
  const maxA = Math.max(0.0001, ...gaps.map((x) => (x ? Math.abs(x.a) : 0)))
  const maxI = Math.max(0.0001, ...gaps.map((x) => (x ? Math.abs(x.i) : 0)))
  /** 一致性較好的數值上綠色:全表(則數足夠的媒體)最高的二分之一才上色,從中位數到最高值逐步加深;則數少於 MIN_N 的不上色 */
  const median = (xs: number[]) => {
    const v = [...xs].sort((a, b) => a - b)
    if (!v.length) return 0
    const m = v.length / 2
    return v.length % 2 ? v[Math.floor(m)] : (v[m - 1] + v[m]) / 2
  }
  const pool = big.filter((r) => r.c && r.c.n >= FACT_MIN_N)
  const simLow = median(pool.map((r) => r.c!.overlap))
  const dirLow = DIR_GOOD
  const simMax = Math.max(simLow, ...pool.map((r) => r.c!.overlap))
  const dirMax = Math.max(dirLow, ...pool.map((r) => r.c!.dir))
  const good = (v: number, n: number, low: number, top: number): CSSProperties => {
    if (n < FACT_MIN_N) return { color: 'var(--muted)' }
    if (v < low) return {}
    const t = top <= low ? 1 : (v - low) / (top - low)
    return { background: `color-mix(in srgb, #2f9e44 ${Math.round(15 + t * 55)}%, transparent)` }
  }
  const purple = (v: number, max: number): CSSProperties => ({
    background: `color-mix(in srgb, #7048e8 ${Math.round((Math.abs(v) / max) * 70)}%, transparent)`,
    fontWeight: Math.abs(v) / max > 0.5 ? 700 : 400,
  })
  return (
    <div>
      <div className="cov-scroll">
        <table className="cov-table cov-itable">
          <thead>
            <tr>
              <th rowSpan={2}>媒體</th><th rowSpan={2}>則數</th>
              <th rowSpan={2} className="cov-gap" aria-hidden="true" />
              <th colSpan={3} title="點選看標題印象頁"><a className="cov-link" href="#impression">平均標題印象分</a></th>
              <th rowSpan={2} className="cov-gap" aria-hidden="true" />
              <th colSpan={3} title="點選看用字激烈度頁"><a className="cov-link" href="#intensity">平均用字激烈度</a></th>
              <th rowSpan={2} className="cov-gap" aria-hidden="true" />
              <th rowSpan={2} title="把(政黨欄,分數)當格子,比較該媒體與事實分析在各格的點數重疊比例,100% 為完全相同">分布相似度</th>
              <th rowSpan={2} title="與事實分析在同一政黨欄的事件中,方向一致的比例:標題沒標明方向(平鋪直敘)不算不一致;標題有正負方向時,要和事實判斷同向;事實為 0 分而標題帶正負,算不一致。">方向一致</th>
              <th rowSpan={2}>結論</th>
            </tr>
            <tr>
              <th>民進黨</th><th>國民黨</th><th title="國民黨減民進黨;負值代表對國民黨更負面">落差</th>
              <th>民進黨</th><th>國民黨</th><th title="國民黨減民進黨;正值代表對國民黨用字更激烈">落差</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const gp = gaps[i]
              const lo = small(r)
              const G: CSSProperties = { color: 'var(--muted)' }
              const st = (x: CSSProperties | undefined) => (lo ? G : x)
              return (
                <tr key={r.o}>
                  <td style={st(undefined)}>{r.o}</td><td style={st(undefined)}>{r.n}</td>
                  <td className="cov-gap" aria-hidden="true" />
                  <td style={st(redCell(r.d))}>{f(r.d)}</td>
                  <td style={st(redCell(r.k))}>{f(r.k)}</td>
                  <td style={st(gp ? purple(gp.a, maxA) : G)}>{gp ? sgn(gp.a) : '—'}</td>
                  <td className="cov-gap" aria-hidden="true" />
                  <td style={st(orangeCell(r.di))}>{g(r.di)}</td>
                  <td style={st(orangeCell(r.ki))}>{g(r.ki)}</td>
                  <td style={st(gp ? purple(gp.i, maxI) : G)}>{gp ? sgn(gp.i) : '—'}</td>
                  <td className="cov-gap" aria-hidden="true" />
                  <td style={st(r.c ? good(r.c.overlap, r.c.n, simLow, simMax) : undefined)}>{r.c ? `${pct(r.c.overlap)}(${r.c.n})` : '—'}</td>
                  <td style={st(r.c ? good(r.c.dir, r.c.n, dirLow, dirMax) : undefined)}>{r.c ? pct(r.c.dir) : '—'}</td>
                  <td>
                    {lo ? <span className="cov-chip" style={G}>樣本數偏低不評論</span> : (() => {
                      const t = tagsOf(r)
                      return t.length
                        ? t.map((x) => <span key={x} className="cov-chip cov-chip-good">{x}</span>)
                        : <span className={`cov-chip${r.verdict.startsWith('對') ? ' cov-chip-neg' : ''}`}>{SHORT_VERDICT[r.verdict] ?? r.verdict}</span>
                    })()}
                    {!lo && hotOf(r).map((x) => <span key={x} className="cov-chip cov-chip-hot">{x}</span>)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="cov-sub cov-legend-note">
        <span className="cov-key" style={{ background: 'color-mix(in srgb, #e03131 60%, transparent)' }} />平均標題印象分特別低(全表最低四分之一)
        <span className="cov-key" style={{ background: 'color-mix(in srgb, #e8590c 60%, transparent)' }} />用字特別激烈(全表最高四分之一)
        <span className="cov-key" style={{ background: 'color-mix(in srgb, #7048e8 60%, transparent)' }} />兩黨落差大(越深落差越大,落差為國民黨減民進黨)
        <span className="cov-key" style={{ background: 'color-mix(in srgb, #2f9e44 15%, transparent)' }} />
        <span className="cov-key" style={{ background: 'color-mix(in srgb, #2f9e44 45%, transparent)' }} />
        <span className="cov-key" style={{ background: 'color-mix(in srgb, #2f9e44 70%, transparent)' }} />與事實分析較一致(綠色):分布相似度為全表最高二分之一、方向一致達 75% 以上、與事實分析對照至少 50 則,數值越高顏色越深
        <span className="cov-key cov-key-muted" />灰字:該格少於 {MIN_N} 則(與事實分析的比較少於 {FACT_MIN_N} 則),不參與強調;整行灰字是報導總則數少於 {FACT_MIN_N} 則的媒體,結論只標「樣本數偏低不評論」。
      </p>
    </div>
  )
}

/** 各政黨欄的標題用字激烈程度:每個點是一則報導的分數(不看正負、不看事實分析) */
const ICOLS = COLUMNS.filter((c) => c !== '其他黨')
const IH = 310
const IM = { l: 94, r: 16, t: 14, b: 42 }
const I_LEVELS = [3, 2, 1, 0]
const I_NAMES = ['平鋪直敘', '輕度', '中度', '激烈']

interface IRow {
  r: Report
  score: number
  words: string[]
  col: number
}

function IntensityChart() {
  const [hover, setHover] = useState<string | null>(null)
  const [locked, setLocked] = useState<string | null>(null)
  const [picked, setPicked] = useState<IRow | null>(null)
  const [tip, setTip] = useState<IRow | null>(null)
  const [showAll, setShowAll] = useState(false)
  const active = hover ?? locked

  const rows = useMemo<IRow[]>(
    () =>
      REPORTS.map((r) => {
        const it = intensityOf(r.title)
        return { r, score: it.score, words: it.words, col: ICOLS.indexOf(r.column as never) }
      }).filter((x) => x.col >= 0),
    [],
  )
  /** 底下的平均分數跟著目前顯示的媒體變:平常是全體,滑鼠移到或點選某家就變成該家 */
  const colAvg = useMemo(
    () => ICOLS.map((_, i) => {
      const xs = rows.filter((x) => x.col === i && (!active || x.r.outlet === active))
      return {
        n: xs.length,
        avg: xs.length ? xs.reduce((a, x) => a + x.score, 0) / xs.length : 0,
        mid: xs.length ? xs.filter((x) => x.score >= 2).length / xs.length : 0,
      }
    }),
    [rows, active],
  )

  const cw = (W - IM.l - IM.r) / ICOLS.length
  const ch = (IH - IM.t - IM.b) / 3
  const y = (v: number) => IM.t + (3 - v) * ch
  const px = (x: IRow) => IM.l + cw * (x.col + 0.5) + (rand(x.r.url, 1) - 0.5) * cw * 0.6
  /** 0 分只往上錯開、3 分只往下錯開,不會畫出 0 到 3 的範圍;1、2 分上下都可 */
  const py = (x: IRow) => {
    const j = rand(x.r.url, 2)
    if (x.score === 0) return y(0) - j * ch * 0.5
    if (x.score === 3) return y(3) + j * ch * 0.5
    return y(x.score) + (j - 0.5) * ch * 0.55
  }

  const shown = rows.filter((x) => !active || x.r.outlet === active)

  const legendItem = (o: string) => {
    const { color, shape } = styleOf(o)
    const n = rows.filter((x) => x.r.outlet === o).length
    return (
      <li key={o}>
        <button
          type="button"
          className={`cov-leg${locked === o ? ' on' : ''}`}
          onMouseEnter={() => setHover(o)}
          onMouseLeave={() => setHover(null)}
          onFocus={() => setHover(o)}
          onBlur={() => setHover(null)}
          onClick={() => setLocked(locked === o ? null : o)}
          aria-pressed={locked === o}
        >
          <svg width="16" height="16" viewBox="-8 -8 16 16" fill={color} aria-hidden><Mark shape={shape} r={5} /></svg>
          {o}
          {n > 0 && <small>{n}</small>}
        </button>
      </li>
    )
  }

  const top = useMemo(
    () => [...shown].sort((a, b) => b.score - a.score || b.words.length - a.words.length).slice(0, 5),
    [shown],
  )
  const tableRows = useMemo(
    () => (showAll ? [...shown].sort((a, b) => b.score - a.score || a.r.outlet.localeCompare(b.r.outlet)) : []),
    [shown, showAll],
  )

  return (
    <div>
      <div className="cov-wrap cov-wrap-small">
        <svg viewBox={`0 0 ${W} ${IH}`} className="cov-chart" role="img" aria-label="各則標題用字激烈程度散點圖">
          {I_LEVELS.map((v) => (
            <g key={v}>
              <line x1={IM.l} x2={W - IM.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'cov-zero' : 'cov-grid'} />
              <text x={IM.l - 6} y={y(v) + 4} textAnchor="end" className="cov-tick">{I_NAMES[v]}({v}分)</text>
            </g>
          ))}
          {ICOLS.map((c, i) => (
            <g key={c}>
              {i > 0 && <line x1={IM.l + cw * i} x2={IM.l + cw * i} y1={IM.t} y2={IH - IM.b} className="cov-grid" />}
              <text x={IM.l + cw * (i + 0.5)} y={IH - 24} textAnchor="middle" className="cov-tick cov-colname">{c}</text>
              <text x={IM.l + cw * (i + 0.5)} y={IH - 8} textAnchor="middle" className="cov-tick">
                {colAvg[i].n ? `${active ?? '全體'}・平均 ${colAvg[i].avg.toFixed(2)}` : `${active ?? '全體'}・無報導`}
              </text>

            </g>
          ))}
          {shown.map((x) => {
            const { color, shape } = styleOf(x.r.outlet)
            return (
              <g
                key={x.r.url}
                transform={`translate(${px(x)},${py(x)})`}
                style={{ fill: color }}
                fillOpacity={0.75}
                stroke="var(--card)"
                strokeWidth={0.6}
                className="cov-point"
                tabIndex={0}
                onMouseEnter={() => { setPicked(x); setTip(x) }}
                onMouseLeave={() => setTip(null)}
                onFocus={() => { setPicked(x); setTip(x) }}
                onBlur={() => setTip(null)}
                onClick={() => setPicked(x)}
              >
                <Mark shape={shape} r={3.4} />
                <title>{`${x.r.outlet}|激烈度 ${x.score}|${x.r.title}`}</title>
              </g>
            )
          })}
        </svg>
        {tip && (
          <div className="cov-tip" style={{ left: `${(px(tip) / W) * 100}%`, top: `${(py(tip) / IH) * 100}%` }}>
            <strong>{tip.r.outlet}</strong> 激烈度 {tip.score}<br />{tip.r.title}
          </div>
        )}
      </div>

      <ul className="cov-legend" aria-label="媒體圖例,點選只顯示該家">
        <li>
          <button type="button" className={`cov-leg cov-all${!active ? ' on' : ''}`} onClick={() => { setLocked(null); setHover(null); setPicked(null) }}>
            全部
          </button>
        </li>
        <li className="cov-group">來源 7 家</li>
        {CORE_OUTLETS.map(legendItem)}
        <li className="cov-group">比對的其他媒體</li>
        {OTHER_OUTLETS.map(legendItem)}
      </ul>

      <div className="cov-detail" aria-live="polite">
        {picked ? (
          <>
            <p>
              {picked.r.outlet}:<a href={picked.r.url} target="_blank" rel="noreferrer">{picked.r.title}</a>
            </p>
            <p>
              標題用字激烈度:<strong>{picked.score}</strong>({I_NAMES[picked.score]});命中字眼:{picked.words.join('、') || '無'}。畫在「{ICOLS[picked.col]}」欄。
            </p>
          </>
        ) : (
          <>
            <p><strong>{active ? `${active}` : '全部報導'}用字最激烈的 5 則標題</strong>(移到或點選圖上的點,看該則的分數)</p>
            <ol>
              {top.map((x) => (
                <li key={x.r.url}>
                  <a href={x.r.url} target="_blank" rel="noreferrer">{x.r.title}</a>
                  ({x.r.outlet}・激烈度 {x.score}・命中:{x.words.join('、') || '無'})
                </li>
              ))}
            </ol>
          </>
        )}
      </div>

      <details onToggle={(e) => setShowAll((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>逐則列表:每則標題的用字激烈度({shown.length} 則{active ? `,${active}` : ''})</summary>
        {showAll && (
          <div className="cov-scroll cov-list">
            <table className="cov-table">
              <thead>
                <tr><th>激烈度</th><th>政黨欄</th><th>媒體</th><th>標題</th><th>命中字眼</th></tr>
              </thead>
              <tbody>
                {tableRows.map((x) => (
                  <tr key={x.r.url}>
                    <td>{x.score}</td>
                    <td>{ICOLS[x.col]}</td>
                    <td>{x.r.outlet}</td>
                    <td><a href={x.r.url} target="_blank" rel="noreferrer">{x.r.title}</a></td>
                    <td>{x.words.join('、') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </div>
  )
}

/** 各家媒體對每個政黨欄的平均情緒值(用字激烈度)與中度以上(2 分以上)的比例 */
function IntensityTable() {
  const rows = useMemo(
    () => REPORTS.map((r) => ({ r, score: intensityOf(r.title).score })),
    [],
  )
  const cell = (xs: { score: number }[]) =>
    xs.length ? { n: xs.length, avg: xs.reduce((a, x) => a + x.score, 0) / xs.length, mid: xs.filter((x) => x.score >= 2).length / xs.length } : null
  const outlets = OUTLETS.filter((o) => rows.some((x) => x.r.outlet === o))
  /** 兩種數值各用自己的色相,並以實際最小到最大拉開色階(最深約 80%) */
  const all = outlets.flatMap((o) => ICOLS.map((c) => cell(rows.filter((x) => x.r.outlet === o && x.r.column === c)))).filter((c): c is NonNullable<ReturnType<typeof cell>> => !!c && c.n > EMO_FEW)
  const range = (f: (c: NonNullable<ReturnType<typeof cell>>) => number) => {
    const v = all.map(f)
    return { lo: Math.min(...v), hi: Math.max(...v) }
  }
  const rAvg = range((c) => c.avg)
  const rMid = range((c) => c.mid)
  const shade = (v: number, r: { lo: number; hi: number }, hue: string) => ({
    background: `color-mix(in srgb, ${hue} ${Math.round(((v - r.lo) / (r.hi - r.lo || 1)) * 80)}%, transparent)`,
  })
  const GREY = { color: 'var(--muted)' }
  const show = (c: ReturnType<typeof cell>, mark: boolean) =>
    c ? (
      <>
        <td style={mark && c.n <= EMO_FEW ? GREY : shade(c.avg, rAvg, '#e8590c')}>{c.avg.toFixed(2)}</td>
        <td style={mark && c.n <= EMO_FEW ? GREY : shade(c.mid, rMid, '#1c7ed6')}>{Math.round(c.mid * 100)}%</td>
        <td className="cov-n" style={mark && c.n <= EMO_FEW ? GREY : undefined}>{c.n}{mark && c.n <= EMO_FEW ? '(樣本偏少)' : ''}</td>
      </>
    ) : (
      <><td>—</td><td>—</td><td className="cov-n">0</td></>
    )
  /** 情緒用詞較低:本表三黨報導合起來的平均低於 0.7,媒體名稱上淺綠色 */
  const calm = (xs: typeof rows) => {
    const v = cell(xs.filter((x) => (ICOLS as readonly string[]).includes(x.r.column)))
    return !!v && v.n >= 5 && v.avg < 0.7
  }
  const line = (label: string, xs: typeof rows, mark = true) => {
    return (
      <tr key={label}>
        <td className={mark && calm(xs) ? 'cov-calm' : undefined}>{label}</td>
        {ICOLS.map((c) => <Fragment key={c}>{show(cell(xs.filter((x) => x.r.column === c)), mark)}</Fragment>)}
      </tr>
    )
  }
  return (
    <div className="cov-scroll">
      <table className="cov-table cov-itable">
        <thead>
          <tr>
            <th rowSpan={2}>媒體</th>
            {ICOLS.map((c) => <th key={c} colSpan={3}>{c}</th>)}
          </tr>
          <tr>
            {ICOLS.map((c) => (
              <Fragment key={c}>
                <th title="該媒體在這個政黨欄的標題用字激烈度平均,0 到 3">平均情緒值</th>
                <th title="用字激烈度 2 分(中度)以上的報導占該格全部報導的比例">中度以上</th>
                <th>則</th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {outlets.map((o) => line(o, rows.filter((x) => x.r.outlet === o)))}
          {line('全部媒體', rows, false)}
        </tbody>
      </table>
    </div>
  )
}

/** 各家媒體三黨報導合計的平均情緒值(用字激烈度),長條由小到大 */
function EmotionBars() {
  const bars = useMemo(() => {
    const cols = ICOLS as readonly string[]
    return OUTLETS.map((o) => {
      const xs = REPORTS.filter((r) => r.outlet === o && cols.includes(r.column)).map((r) => intensityOf(r.title).score)
      return { o, n: xs.length, avg: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0 }
    })
      .filter((b) => b.n > 0)
      .sort((a, b) => a.avg - b.avg)
  }, [])
  const W = 720, H = 300, L = 54, R = 16, T = 24, B = 44
  const max = 3
  const step = (W - L - R) / bars.length
  const bw = Math.min(56, step * 0.62)
  const y = (v: number) => T + (H - T - B) * (1 - v / max)
  return (
    <div className="cov-wrap-small">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="各家媒體平均情緒值長條圖,由小到大排列">
        {[0, 1, 2, 3].map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#e3e6ea" />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="#666">{t}</text>
          </g>
        ))}
        <text x={L - 8} y={T - 10} textAnchor="end" fontSize="12" fill="#666">平均情緒值</text>
        {bars.map((b, i) => {
          const cx = L + step * (i + 0.5)
          return (
            <g key={b.o}>
              <title>{`${b.o}:平均 ${b.avg.toFixed(2)}(${b.n} 則)`}</title>
              <rect x={cx - bw / 2} y={y(b.avg)} width={bw} height={y(0) - y(b.avg)} fill="#e8590c" rx="2" />
              <text x={cx} y={y(b.avg) - 6} textAnchor="middle" fontSize="12" fill="#333">{b.avg.toFixed(2)}</text>
              <text x={cx} y={H - B + 18} textAnchor="middle" fontSize="12" fill="#333">{b.o}</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** 有用到「事實分析」的分頁,在圖表下方附上聲明 */
function Disclaimer() {
  return (
    <p className="cov-note">
      <strong>查核團隊的判斷,非事實認定。</strong>
      下列分數與「事實分析」是查核團隊依公開資料所做的主觀判斷,可能有誤,也不代表任何媒體或候選人的實際立場。發現錯誤請回報。
    </p>
  )
}

/** 平均情緒值表三個欄位的說明,範例數字由資料即時計算 */
function EmotionExamples() {
  const xs = REPORTS.filter((r) => r.outlet === '華視' && r.column === '民進黨').map((r) => intensityOf(r.title).score)
  const avg = xs.reduce((a, v) => a + v, 0) / (xs.length || 1)
  const mid = Math.round((xs.filter((v) => v >= 2).length / (xs.length || 1)) * 100)
  return (
    <>
      <li><b>平均情緒值</b>是標題用字激烈程度的平均(0 到 3)。例如華視報導民進黨的新聞,標題的情緒激烈程度平均為 {avg.toFixed(2)} 分。</li>
      <li><b>中度以上</b>是激烈程度 2 分以上的報導占比。例如華視報導民進黨的新聞,有 {mid}% 的標題達到中度以上。</li>
      <li><b>則</b>是報導數量。例如華視報導民進黨的新聞,本站收錄了 {xs.length} 則。</li>
    </>
  )
}

/** 分析結果表括號數字的說明,範例由資料即時計算 */
function SummaryExample() {
  const xs = REPORTS.filter((r) => r.outlet === '華視' && r.column === '民進黨')
  const avg = xs.reduce((a, r) => a + r.score, 0) / (xs.length || 1)
  const text = `${avg > 0 ? '+' : ''}${avg.toFixed(2)}(${xs.length})`
  return (
    <li><b>括號內的數字是新聞則數</b>。例如華視民進黨欄的平均標題印象分寫作 {text},表示 {xs.length} 則新聞的平均是 {avg.toFixed(2)} 分。</li>
  )
}

const EVENT_DATES = EVENTS.map((e) => e.date).sort()
const EVENT_SPAN = `${EVENT_DATES[0].slice(0, 4)} 至 ${EVENT_DATES[EVENT_DATES.length - 1].slice(0, 4)} 年`

const TABS = [
  { key: 'purpose', label: '總覽' },
  { key: 'intensity', label: '用字激烈度' },
  { key: 'emotion', label: '平均情緒值' },
  { key: 'impression', label: '標題印象' },
  { key: 'summary', label: '分析結果' },
  { key: 'rules', label: '評分方式與限制' },
] as const
type TabKey = (typeof TABS)[number]['key']

/** 分頁記在網址的 # 後面,重新整理或分享連結時停在同一頁 */
const tabFromHash = (): TabKey => TABS.find((t) => `#${t.key}` === window.location.hash)?.key ?? 'purpose'

export function CoveragePage() {
  const [tab, setTab] = useState<TabKey>(tabFromHash)
  useEffect(() => {
    document.title = '媒體立場分析'
    const onHash = () => setTab(tabFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const go = (key: TabKey) => {
    window.location.hash = key
    setTab(key)
  }

  return (
    <main className="cov-page">
      <nav className="cov-nav" aria-label="頁面導覽">
        <a href="map.html">← 回到全台候選人地圖</a>
        <a href="./">找到契合您的候選人</a>
        <a href="https://cat2758rabbit8964.github.io/niau-niau-tsheh-tiam/">回到貓貓冊店首頁</a>
      </nav>
      <h1>媒體立場分析</h1>

      <nav className="cov-tabs" aria-label="分析分頁">
        {TABS.map((t) => (
          <button key={t.key} type="button" aria-current={tab === t.key ? 'page' : undefined} onClick={() => go(t.key)}>
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'purpose' && (
        <section>
          <p className="cov-intro">
            同一件事,不同新聞標題會讓讀者留下不同的<strong className="cov-hl">印象</strong>。<br />
            此分析統計各家媒體標題的<strong className="cov-hl">用字語氣</strong>,以及對各政黨的<strong className="cov-hl">情緒意向</strong>。
          </p>
          <dl className="cov-stats">
            <div><dt>媒體</dt><dd>{OUTLETS.length}<small>家</small></dd></div>
            <div><dt>事件</dt><dd>{EVENTS.length}<small>個</small></dd></div>
            <div><dt>報導</dt><dd>{REPORTS.length}<small>則</small></dd></div>
            <div><dt>事件年份</dt><dd>{EVENT_SPAN.replace(' 至 ', '–').replace(' 年', '')}</dd></div>
          </dl>
        </section>
      )}
      {tab === 'intensity' && (
        <>
        <section>
          <div className="cov-howto">
            <strong>怎麼看</strong>
            <ul>
              <li>每個點是一則新聞標題,左右分欄是標題指向的政黨。</li>
              <li>高低是用字激烈程度:最下面 0 是平鋪直敘,最上面 3 是激烈。越上面代表用字越激烈,不代表正面或負面。</li>
              <li>點下方的媒體名稱可以只看一家,滑鼠移到點上可以看標題。</li>
            </ul>
          </div>
          <IntensityChart />
        </section>
        </>
      )}
      {tab === 'emotion' && (
        <>
        <section>
          <div className="cov-howto">
            <strong>怎麼看</strong>
            <ul>
              <li><b>政黨欄是指新聞所指涉的主事者屬於哪個政黨</b>(事情是誰做的、標題在講誰)。例如民進黨欄,就是主事者為民進黨人物的新聞。</li>
              <EmotionExamples />
            </ul>
          </div>
          <EmotionBars />
          <IntensityTable />
        </section>
        </>
      )}
      {tab === 'impression' && (
        <>
        <section>
          <div className="cov-howto">
            <strong>怎麼看</strong>
            <ul>
              <li>每個點是一家媒體對一個事件的報導,左右分欄是政黨。</li>
              <li>高低是標題讓人對該政黨留下的印象:虛線以上偏正面,以下偏負面,離虛線越遠越強烈。</li>
              <li>星形是查核團隊只看事實的判斷。同一事件的點和星形越接近,代表標題越貼近事實。只看某一家時星形轉淺灰,滑鼠移到新聞點上,對應的星形會加深放大。</li>
              <li>點下方的媒體名稱可以只看一家,滑鼠移到點上可以看標題。</li>
            </ul>
          </div>
          <Scatter />
          <Disclaimer />
        </section>
        </>
      )}
      {tab === 'summary' && (
        <>
        <section>
          <div className="cov-howto">
            <strong>怎麼看</strong>
            <ul>
              <li><a className="cov-link" href="#impression">標題印象分</a>是標題讓人對該政黨留下的正面或負面印象,負值越大越負面。</li>
              <li><a className="cov-link" href="#intensity">用字激烈度</a>是標題用字有多激烈,數值越高越激烈,不分正面或負面。</li>
              <SummaryExample />
              <li><b>分布相似度</b>是媒體給各政黨的分數分布,和事實判斷的分數分布有多少重疊;100% 代表完全相同。比的是整體分布,不是逐則對照。</li>
              <li><b>方向一致</b>是同一政黨的事件中,標題方向沒有和事實判斷相反的比例。標題沒標明方向(平鋪直敘)不算不一致;事實判斷為 0 分而標題帶了正負,則算不一致。</li>
            </ul>
          </div>
          <ToneTable />
          <Disclaimer />
        </section>
        </>
      )}
      {tab === 'rules' && (
        <>
        <details open>
          <summary>評分方式</summary>
          <ul>
            <li>報導的點:這則標題的寫法讓觀眾對某個政黨欄產生多大的正面或負面印象,−3 到 +3。與事實對錯無關。</li>
            <li>標題平鋪直敘就是 0;只有用字帶引導(如「慘了」「挨轟」「捷報」「打臉」)才給分。標題可把矛頭轉向另一陣營,那一點就畫在另一欄。</li>
            <li>星形(事實分析):只看事件本身。有官方認定、當事人承認或判決才給負分;只有質疑、當事人否認、尚無結論,給 0。</li>
            <li>方向一致:只比同一政黨欄的事件。標題沒標明方向(0 分)不算不一致;標題有正負方向時,要和事實分析同向;事實分析為 0 分(尚無認定)而標題帶了正負,算不一致。綜合成一個比例。</li>
            <li>主詞不是該政黨的事件(被害、被攻擊、不起訴、駁回、互批)不算該黨負面。</li>
            <li>分數由查核團隊逐則判定,可能有誤。</li>
            <li>
              用字激烈度(0 到 3):依標題字眼詞表自動判定,不看正負。3 級如「怒轟」「痛批」「翻車」「噁心」;2 級如「打臉」「踢爆」「轟」「嗆」「爆」;1 級如「質疑」「批評」「要求」「澄清」。
              取命中字眼的最高級;同時命中兩個以上 2 級以上字眼算 3;已有字眼且用驚嘆號再加 1,最高 3;沒有命中就是 0。
            </li>
          </ul>
        </details>
        <details open>
          <summary>方法與限制</summary>
          <ul>
            <li>以搜尋引擎限定各媒體網域查詢事件關鍵字,查到標題才收錄;查不到不代表沒有報導。</li>
            <li>樣本有限,不可據此判斷任何媒體是否偏頗。</li>
            <li>事件取自本站已收錄的紀事,這些紀事當初主要依少數幾家媒體蒐集,所以那幾家的覆蓋會偏高,這是樣本造成的偏差。</li>
            <li>用字激烈度只比對詞表,不理解語意:同一個字在不同上下文可能意思不同(例如「爆」),也可能漏掉詞表之外的激烈寫法,僅供參考。</li>
            <li>評分只依標題,沒有逐篇讀內文。事件取自本站已收錄的紀事,已排除提名、登記、個人經歷介紹等非事件性紀事。</li>
          </ul>
        </details>
        </>
      )}
    </main>
  )
}
