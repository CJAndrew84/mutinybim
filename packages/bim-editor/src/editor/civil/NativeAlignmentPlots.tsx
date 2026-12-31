// SPDX-License-Identifier: Apache-2.0
import { pathPieces, profileElevationAt, spiralChords, type Vec2 } from '@permitzip/bim-kernel'
import { verticalElements } from '@permitzip/bim-pack-civil/ui'
import { axisInput, type NativeAxisSession } from './native-axis-session'
import { metres } from './civil-session'
import { gridPitch } from './plan-view'

type Preview = NonNullable<NativeAxisSession['proposed']>
type Report = Preview['report']
type Profile = Report['profile']
type Rows = NonNullable<NativeAxisSession['rows']>
const ink = 'var(--mutiny-text)', paper = 'var(--mutiny-canvas)', muted = 'var(--mutiny-muted)'
const design = 'var(--mutiny-viewer-selection-outline)', focus = 'var(--mutiny-viewer-axis-z)'
const plot = 'block w-full max-h-56 bg-(--mutiny-canvas)'
const detail = 'flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-(--mutiny-border) bg-(--mutiny-surface) px-3 py-2 tabular-nums'

export function axisPieces(n: NativeAxisSession) {
  if (!n.proposed || !n.base) return []
  const axis = n.proposed.model.elements[n.base.alignmentId]
  return axis?.kind === 'component' && axis.placement?.kind === 'path' ? pathPieces(axis.placement) : []
}

export function grade(profile: Profile, i: number) {
  const a = profile[i], b = profile[i + 1]
  return a && b ? 100 * (b.elevationMm - a.elevationMm) / (b.stationMm - a.stationMm) : null
}

function pi(point: Rows['points'][number]) {
  return { x: Number(point.x) * 1000, y: Number(point.y) * 1000 }
}

// A fillet can consume more than half the distance between PIs. Insert into
// the remaining tangent, keeping both neighbours' radii and tangent points.
export function tangentMidpoint(n: NativeAxisSession, a: Rows['points'][number], b: Rows['points'][number]) {
  const p = pi(a), q = pi(b), u = q.x - p.x, v = q.y - p.y
  const length = Math.hypot(u, v)
  function onLeg(pt: Vec2) {
    const dx = pt.x - p.x, dy = pt.y - p.y, s = (dx * u + dy * v) / length
    return s > -0.001 && s < length + 0.001 && Math.abs(dx * v - dy * u) < 0.001 * length
  }
  const tangent = axisPieces(n).find(part => part.kind === 'line' && onLeg(part.from) && onLeg(part.to))
  const start = tangent?.from ?? p, end = tangent?.to ?? q
  return { x: axisInput((start.x + end.x) / 2), y: axisInput((start.y + end.y) / 2), radius: '', transition: '' }
}

export function NativePlan({ n, rows, selected }: { n: NativeAxisSession, rows: Rows, selected: number }) {
  const parts = axisPieces(n), first = parts[0], last = parts.at(-1)
  if (!n.proposed || !first || !last) return null
  const { points, startStationMm } = n.proposed.command
  const chosen = points[selected]?.transitionLengthMm ? points.slice(0, selected).filter(p => p.transitionLengthMm).length : -1
  let run = 0
  const spirals = parts.flatMap(part => {
    const start = startStationMm + run
    run += part.lengthMm
    return part.kind === 'spiral' ? [{ start, end: startStationMm + run }] : []
  })
  const entry = spirals[2 * chosen], exit = spirals[2 * chosen + 1]
  const nodes = rows.points.map(pi)
  const xs = nodes.map(p => p.x), ys = nodes.map(p => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  // Fit long north–south roads without distorting circular arcs. In that view north is to the right.
  const rotate = y1 - y0 > x1 - x0
  const span = Math.max(x1 - x0, y1 - y0, 1), rise = Math.min(x1 - x0, y1 - y0)
  const k = Math.min(642 / span, 132 / Math.max(1, rise))
  const xy = (p: Vec2) => {
    const x = (p.x - (x0 + x1) / 2) * k, y = (p.y - (y0 + y1) / 2) * k
    return [375 + (rotate ? y : x), 99 + (rotate ? x : -y)].join(',')
  }
  const pitch = gridPitch(70 / k)
  return <><svg className={plot} role="img" aria-label="Native alignment plan" viewBox="0 0 760 200">
    <g stroke={muted} opacity=".23">
      {Array.from({ length: 2 * Math.ceil(380 / (pitch * k)) + 1 }, (_, i) => {
        const t = (i - Math.ceil(380 / (pitch * k))) * pitch * k
        return <path key={i} d={'M' + (375 + t) + ',0v200 M0,' + (99 + t) + 'h760'} />
      })}
    </g>
    <g fontSize="13" fill={ink}>
      <text x="12" y="19">Plan · grid {metres(pitch)} m</text>
      <text x="744" y="19" textAnchor="end">{rotate ? 'N →' : 'N ↑'}</text>
      <text x="12" y="190">Dashed · PI tangents</text>
      {!!spirals.length && <text x="744" y="190" textAnchor="end">Diamonds · transition limits</text>}
    </g>
    <polyline fill="none" points={nodes.map(xy).join(' ')} stroke={muted} strokeWidth="1.5" strokeDasharray="5 4" />
    <path stroke={design} fill="none" strokeWidth="3.5" d={'M' + xy(first.from) + parts.map(part => {
      if (part.kind === 'line') return 'L' + xy(part.to)
      if (part.kind === 'spiral') return 'L' + spiralChords(part, .15 / k, 128).map(xy).join(' ')
      const r = part.radiusMm * k
      return 'A' + r + ',' + r + ' 0 ' + Number(Math.abs(part.sweep) > Math.PI) + ',' + Number(part.sweep < 0) + ' ' + xy(part.to)
    }).join('')} />
    {parts.map((part, i) => part.kind === 'spiral' && <g key={i} fill={focus} stroke={paper} strokeWidth="1">
      {[part.from, part.to].map((p, j) => <path key={j} transform={'translate(' + xy(p) + ')'} d="M0,-5L5,0 0,5 -5,0Z" />)}
    </g>)}
    {nodes.map((node, i) => <g key={i} transform={'translate(' + xy(node) + ')'}>
      <circle r={selected === i ? 6 : 4} stroke={selected === i ? focus : design} strokeWidth="2.5" fill={paper} />
      {(i === 0 || i === nodes.length - 1 || i === selected) && <text y={i === nodes.length - 1 ? 22 : -11}
        textAnchor="middle" fontSize="13" fill={ink} stroke={paper} strokeWidth="3" paintOrder="stroke">PI {i + 1}</text>}
    </g>)}
  </svg>
  {entry && exit && <div className={detail} aria-label="Transition chainages">
    <strong>PI {selected + 1} · Ch (m)</strong>
    <span title="Tangent to spiral">TS {metres(entry.start)}</span>
    <span title="Spiral to circle">SC {metres(entry.end)}</span>
    <span title="Circle to spiral">CS {metres(exit.start)}</span>
    <span title="Spiral to tangent">ST {metres(exit.end)}</span>
  </div>}</>
}

// Only the neighbouring tangents set this PVI's grades. Use the same readout
// as the corridor designer without imposing its total point or datum limits.
function CurveReadout({ profile, selected }: { profile: Profile, selected: number }) {
  const p = profile[selected], a = profile[selected - 1], b = profile[selected + 1]
  if (!a || !b || !p?.curveLengthMm) return null
  const local = (v: Profile[number]) => ({ stationMm: v.stationMm - p.stationMm, elevationMm: v.elevationMm - p.elevationMm })
  const level = profileElevationAt({ profile, offsetMm: 0 }, p.stationMm)
  const neighbourhood = [local(a), { ...local(p), curveLengthMm: p.curveLengthMm }, local(b)]
  const curve = neighbourhood.every(v => Math.abs(v.stationMm) <= 1e10 && Math.abs(v.elevationMm) <= 1e10)
    ? verticalElements(neighbourhood)[1] : undefined
  return <div className={detail} aria-label="Vertical curve details">
    <strong>PVI {selected + 1} · {curve?.kind ?? 'parabola'}</strong>
    <span>BVC {metres(p.stationMm - p.curveLengthMm / 2)} m</span>
    <span>EVC {metres(p.stationMm + p.curveLengthMm / 2)} m</span>
    {curve?.k != null && <span>K {curve.k.toFixed(3)} m/%</span>}
    <span>Design level at PVI {metres(level)} m</span>
    {curve?.turningStationMm != null && curve.turningLevelMm != null && <span>
      {curve.kind === 'crest' ? 'High' : 'Low'} point {metres(p.elevationMm + curve.turningLevelMm)} m at Ch {metres(p.stationMm + curve.turningStationMm)} m
    </span>}
  </div>
}

export function NativeProfile({ report, selected }: { report: Report, selected: number }) {
  const { profile, startStationMm: start, endStationMm: end, lengthMm } = report
  const left = profile[0]?.elevationMm ?? report.points[0]?.elevationMm ?? 0
  const right = profile.at(-1)?.elevationMm ?? left
  const heights = profile.map(p => p.elevationMm)
  const low = Math.min(left, ...heights), high = Math.max(left, ...heights)
  const sx = 644 / lengthMm, sy = 124 / Math.max(100, high - low)
  const x = (s: number) => 76 + (s - start) * sx
  const y = (z: number) => 98 - (z - (high + low) / 2) * sy
  const sel = profile[selected]
  const control = (p: Profile[number]) => x(p.stationMm) + ',' + y(p.elevationMm)
  const designAt = (s: number) => x(s) + ',' + y(profileElevationAt({ profile, offsetMm: 0 }, s))
  const curved = profile.some(p => p.curveLengthMm)
  // A symmetric parabola is exactly a quadratic Bézier with the tangent
  // intersection as its control and the two tangency points as endpoints.
  const path = 'M' + x(start) + ',' + y(left) + profile.map(p => {
    if (!p.curveLengthMm) return 'L' + control(p)
    const half = p.curveLengthMm / 2
    return 'L' + designAt(p.stationMm - half) + 'Q' + control(p) + ' ' + designAt(p.stationMm + half)
  }).join('') + 'L' + x(end) + ',' + y(right)
  return <><svg className={plot} role="img" aria-label="Native alignment profile" viewBox="0 0 760 200">
    <g fill={ink} fontSize="13">
      <text x="12" y="17">Level (m)</text>
      {curved && <text x="380" y="17" textAnchor="middle">Dashed · PVI tangents</text>}
      <text x="740" y="17" textAnchor="end">Vertical ×{Number((sy / sx).toPrecision(4))}</text>
      {[0, 1, 2, 3, 4].map(i => {
        const s = start + i * lengthMm / 4
        return <g key={i}>
          <path stroke={muted} opacity=".35" d={'M' + x(s) + ',26V169'} />
          <text x={x(s)} y="188" textAnchor="middle">{metres(s)}</text>
        </g>
      })}
      <text x="10" y="188">Ch (m)</text>
      {(high === low ? [low] : [low, (low + high) / 2, high]).map(z => <g key={z}>
        <path stroke={muted} opacity=".35" d={'M76,' + y(z) + 'h644'} />
        <text textAnchor="end" x="66" y={y(z) + 5}>{metres(z)}</text>
      </g>)}
    </g>
    {curved && <polyline stroke={muted} strokeDasharray="5 4" strokeWidth="1.5" fill="none" points={profile.map(control).join(' ')} />}
    <path stroke={design} strokeWidth="3" fill="none" d={path} />
    {profile.length <= 150 && profile.map((p, i) => <circle key={i} cx={x(p.stationMm)} cy={y(p.elevationMm)}
      r="3" fill={paper} stroke={design} strokeWidth="1.75" />)}
    {sel && <g stroke={focus}>
      <path strokeDasharray="4 3" d={'M' + x(sel.stationMm) + ',26V169'} />
      <circle cx={x(sel.stationMm)} cy={y(sel.elevationMm)} r="5" fill={paper} strokeWidth="3" />
      {!!sel.curveLengthMm && <circle transform={'translate(' + designAt(sel.stationMm) + ')'} r="3" fill={focus} />}
    </g>}
  </svg>
  <CurveReadout profile={profile} selected={selected} /></>
}
