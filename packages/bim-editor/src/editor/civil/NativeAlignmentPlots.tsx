// SPDX-License-Identifier: Apache-2.0
import { pathPieces, type Vec2 } from '@permitzip/bim-kernel'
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
  return { x: axisInput((start.x + end.x) / 2), y: axisInput((start.y + end.y) / 2), radius: '' }
}

export function NativePlan({ n, rows, selected }: { n: NativeAxisSession, rows: Rows, selected: number }) {
  const parts = axisPieces(n), first = parts[0], last = parts.at(-1)
  if (!first || !last) return null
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
  return <svg className={plot} role="img" aria-label="Native alignment plan" viewBox="0 0 760 200">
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
    </g>
    <polyline fill="none" points={nodes.map(xy).join(' ')} stroke={muted} strokeWidth="1.5" strokeDasharray="5 4" />
    <path stroke={design} fill="none" strokeWidth="3.5" d={'M' + xy(first.from) + parts.map(part => {
      if (part.kind === 'line') return 'L' + xy(part.to)
      const r = part.radiusMm * k
      return 'A' + r + ',' + r + ' 0 ' + Number(Math.abs(part.sweep) > Math.PI) + ',' + Number(part.sweep < 0) + ' ' + xy(part.to)
    }).join('')} />
    {nodes.map((node, i) => <g key={i} transform={'translate(' + xy(node) + ')'}>
      <circle r={selected === i ? 6 : 4} stroke={selected === i ? focus : design} strokeWidth="2.5" fill={paper} />
      {(i === 0 || i === nodes.length - 1 || i === selected) && <text y={i === nodes.length - 1 ? 22 : -11}
        textAnchor="middle" fontSize="13" fill={ink} stroke={paper} strokeWidth="3" paintOrder="stroke">PI {i + 1}</text>}
    </g>)}
  </svg>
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
  const path = 'M' + x(start) + ',' + y(left) + profile.map(p => 'L' + x(p.stationMm) + ',' + y(p.elevationMm)).join('') + 'L' + x(end) + ',' + y(right)
  return <svg className={plot} role="img" aria-label="Native alignment profile" viewBox="0 0 760 200">
    <g fill={ink} fontSize="13">
      <text x="12" y="17">Level (m)</text>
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
    <path stroke={design} strokeWidth="3" fill="none" d={path} />
    {profile.length <= 150 && profile.map((p, i) => <circle key={i} cx={x(p.stationMm)} cy={y(p.elevationMm)}
      r="3" fill={paper} stroke={design} strokeWidth="1.75" />)}
    {sel && <g stroke={focus}>
      <path strokeDasharray="4 3" d={'M' + x(sel.stationMm) + ',26V169'} />
      <circle cx={x(sel.stationMm)} cy={y(sel.elevationMm)} r="5" fill={paper} strokeWidth="3" />
    </g>}
  </svg>
}
