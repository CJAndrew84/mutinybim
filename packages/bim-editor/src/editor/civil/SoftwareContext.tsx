// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef } from 'react'
import type { TerrainTile } from './geographic-context-mesh'

type ScreenPoint = { x: number; y: number; depth: number }
type Surface = TerrainTile & { image: HTMLImageElement }
type Triangle = { a: ScreenPoint; b: ScreenPoint; c: ScreenPoint; depth: number; offset: number }
type Project = (x: number, elevation: number, south: number) => ScreenPoint
const width = 1000, height = 600

function faces(positions: Float32Array, project: Project, maxTriangles: number) {
  const point = (i: number) => project(positions[i]!, positions[i + 1]!, positions[i + 2]!)
  const out: Triangle[] = []
  const end = Math.min(positions.length, maxTriangles * 9)
  for (let i = 0; i + 8 < end; i += 9) {
    const a = point(i), b = point(i + 3), c = point(i + 6)
    if (Math.max(a.x, b.x, c.x) < 0 || Math.min(a.x, b.x, c.x) > width ||
        Math.max(a.y, b.y, c.y) < 0 || Math.min(a.y, b.y, c.y) > height) continue
    const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)
    if (!Number.isFinite(area) || Math.abs(area) < .005) continue
    out.push({ a, b, c, depth: a.depth + b.depth + c.depth, offset: i })
  }
  return out
}

function path(ctx: CanvasRenderingContext2D, { a, b, c }: Triangle) {
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
  ctx.lineTo(c.x, c.y)
  ctx.closePath()
}

/** Fit a projected triangle to its source in a north-up raster. The clipped
 * image and the GPU material use the same UVs and terrain subdivision. */
function drawTile(ctx: CanvasRenderingContext2D, face: Triangle, { uv, image }: Surface) {
  const { a, b, c, offset } = face
  const k = offset / 3 * 2, w = image.naturalWidth, h = image.naturalHeight
  const u = uv[k]! * w, v = (1 - uv[k + 1]!) * h
  const u1 = uv[k + 2]! * w - u, u2 = uv[k + 4]! * w - u
  const v1 = (1 - uv[k + 3]!) * h - v, v2 = (1 - uv[k + 5]!) * h - v
  const det = u1 * v2 - u2 * v1
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return
  const m11 = ((b.x - a.x) * v2 - (c.x - a.x) * v1) / det
  const m12 = ((b.y - a.y) * v2 - (c.y - a.y) * v1) / det
  const m21 = ((c.x - a.x) * u1 - (b.x - a.x) * u2) / det
  const m22 = ((c.y - a.y) * u1 - (b.y - a.y) * u2) / det
  ctx.save()
  path(ctx, face)
  ctx.clip()
  ctx.setTransform(m11, m12, m21, m22, a.x - m11 * u - m21 * v, a.y - m12 * u - m22 * v)
  ctx.drawImage(image, 0, 0)
  ctx.restore()
}

/** Single bounded drawing surface, independent of the number of buildings.
 * Queuing a frame coalesces orbit events and cancels stale renders on unmount. */
export function SoftwareContext({ buildings, tiles, project, opacity }: {
  buildings: { positions: Float32Array; colors: Float32Array }
  tiles: readonly Surface[]
  project: Project
  opacity: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const ctx = canvas.current?.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, width, height)
      if (opacity > 0) {
        ctx.globalAlpha = Math.min(1, opacity)
        const textures: (Triangle & { tile: Surface })[] = []
        let remaining = 60_000
        for (const tile of tiles.slice(0, 12)) {
          if (!tile.image.complete || !tile.image.naturalWidth) continue
          for (const f of faces(tile.positions, project, remaining)) textures.push({ ...f, tile })
          remaining -= tile.positions.length / 9
          if (remaining <= 0) break
        }
        textures.sort((a, b) => a.depth - b.depth)
        for (const face of textures) drawTile(ctx, face, face.tile)
        ctx.globalAlpha = 1
      }
      const solids = faces(buildings.positions, project, 90_000)
      solids.sort((a, b) => a.depth - b.depth)
      const channel = (i: number) => Math.round(255 * buildings.colors[i]!)
      for (const face of solids) {
        const i = face.offset
        ctx.fillStyle = 'rgb(' + channel(i) + ',' + channel(i + 1) + ',' + channel(i + 2) + ')'
        path(ctx, face)
        ctx.fill()
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [buildings, tiles, project, opacity])
  return <foreignObject x={0} y={0} width={width} height={height} pointerEvents="none" aria-hidden="true">
    <canvas ref={canvas} width={width} height={height} style={{ display: 'block', width: '100%', height: '100%' }} />
  </foreignObject>
}
