/** EPSG:4326 input: longitude, latitude. All map layers share this transform. */
export type Position = [number, number]
export interface BoundaryFeature {
  id?: string
  properties?: { state_id?: string; name?: string; shapeName?: string; shapeID?: string }
  geometry: { type: 'Polygon'; coordinates: Position[][] } | { type: 'MultiPolygon'; coordinates: Position[][][] }
}
export interface BoundaryCollection { type: 'FeatureCollection'; features: BoundaryFeature[] }
export interface Camera { x: number; y: number; k: number }
export const INITIAL_CAMERA: Camera = { x: -34, y: -32, k: 1.12 }
export const project = ([lon, lat]: readonly number[]): Position => [40 + (lon - 66) * 22, 15 + (39 - lat) * 21]
export const validPosition = (lon: number, lat: number) => Number.isFinite(lon) && Number.isFinite(lat) && lon >= 66 && lon <= 100 && lat >= 5 && lat <= 39
export function parseBoundary(value: unknown) {
  const data = value as BoundaryCollection
  if (!data || data.type !== 'FeatureCollection' || !Array.isArray(data.features) || !data.features.length || data.features.length > 100) throw new Error('Invalid boundary collection')
  let vertices = 0
  const identifiers = new Set<string>()
  return data.features.map((f, index) => {
    if (!f.geometry || !['Polygon', 'MultiPolygon'].includes(f.geometry.type)) throw new Error('Unsupported geometry')
    const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
    const positions: Position[] = []
    const path = polygons.map(polygon => polygon.map(ring => {
      if (!Array.isArray(ring) || ring.length < 4 || ring[0][0] !== ring.at(-1)?.[0] || ring[0][1] !== ring.at(-1)?.[1]) throw new Error('Unclosed boundary ring')
      return ring.map((xy, i) => {
        if (xy.length !== 2 || !validPosition(xy[0], xy[1]) || ++vertices > 2_000_000) throw new Error('Invalid coordinates')
        const point = project(xy); positions.push(point)
        return (i ? 'L' : 'M') + point[0] + ' ' + point[1]
      }).join('') + 'Z'
    }).join('')).join('')
    const id = f.properties?.state_id || f.id || f.properties?.shapeID || 'boundary:' + index
    if (identifiers.has(id)) throw new Error('Duplicate boundary identifier')
    identifiers.add(id)
    return { id, name: f.properties?.name || f.properties?.shapeName || 'India boundary', path, positions }
  })
}
export function fitPositions(points: Position[]): Camera {
  if (!points.length) return { ...INITIAL_CAMERA }
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  for (const [x, y] of points) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y) }
  const k = Math.max(.75, Math.min(6, 720 / Math.max(90, right - left), 570 / Math.max(90, bottom - top)))
  return { k, x: 450 - (left + right) / 2 * k, y: 380 - (top + bottom) / 2 * k }
}

/** Classic GIS thermal heat ramp: indigo-blue -> cyan -> emerald green -> yellow -> orange -> crimson red. */
const HEAT_STOPS: [number, [number, number, number]][] = [
  [0.0, [59, 82, 212]],   // indigo blue (outer halo)
  [0.22, [24, 178, 220]], // bright cyan / aqua
  [0.42, [44, 212, 108]], // vivid emerald green
  [0.64, [250, 220, 42]], // golden yellow
  [0.82, [251, 126, 24]], // vivid orange
  [1.0, [232, 42, 48]],   // fiery crimson red (peak)
]

function sampleHeatRgb(t: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t))
  for (let i = 1; i < HEAT_STOPS.length; i++) {
    const [t1, c1] = HEAT_STOPS[i - 1]
    const [t2, c2] = HEAT_STOPS[i]
    if (clamped <= t2) {
      const u = (clamped - t1) / (t2 - t1 || 1)
      return [
        Math.round(c1[0] + (c2[0] - c1[0]) * u),
        Math.round(c1[1] + (c2[1] - c1[1]) * u),
        Math.round(c1[2] + (c2[2] - c1[2]) * u),
      ]
    }
  }
  return [232, 42, 48]
}

export function heatColor(t: number): string {
  const [r, g, b] = sampleHeatRgb(t)
  return `rgb(${r}, ${g}, ${b})`
}

export const HEAT_RAMP_CSS = 'linear-gradient(90deg, #3b52d4 0%, #18b2dc 22%, #2cd46c 42%, #fadc2a 64%, #fb7e18 82%, #e82a30 100%)'

/** Accurate cartographic scaling: 'linear' shows absolute dominance; 'sqrt' reveals mid-size hubs cleanly without flattening peaks. */
export function scaleHeat(value: number, maxValue: number, mode: 'linear' | 'sqrt'): number {
  const pos = Math.max(0, value)
  if (maxValue <= 0 || pos === 0) return 0
  const ratio = Math.min(1, pos / maxValue)
  return mode === 'sqrt' ? Math.sqrt(ratio) : ratio
}

export interface KdePoint { x: number; y: number; weight: number }

const HEAT_LUT = new Uint8ClampedArray(256 * 4)
for (let i = 0; i < 256; i++) {
  const t = i / 255
  const base = i * 4
  if (t < 0.03) {
    HEAT_LUT[base + 3] = 0
    continue
  }
  const [r, g, b] = sampleHeatRgb(t)
  // Smooth alpha fade-in on outer blue halo, rich opaque glow through green/yellow/red cores
  const alpha = t < 0.18
    ? Math.pow((t - 0.03) / 0.15, 0.85) * 0.56
    : 0.56 + Math.min(1, (t - 0.18) / 0.82) * 0.32
  HEAT_LUT[base] = r
  HEAT_LUT[base + 1] = g
  HEAT_LUT[base + 2] = b
  HEAT_LUT[base + 3] = Math.round(Math.min(1, alpha) * 255)
}

/** True continuous additive Gaussian Kernel Density Estimation (KDE) heat map rendered offscreen. */
export function renderKdeHeatmap(
  points: KdePoint[],
  width = 900,
  height = 760,
  radius = 92,
  scaleMode: 'linear' | 'sqrt' = 'sqrt',
): string | null {
  if (!points.length || typeof document === 'undefined') return null
  // Render at 450x380 and let SVG smoothly upscale — 4x faster while looking silky smooth
  const scale = 0.5
  const cw = Math.round(width * scale)
  const ch = Math.round(height * scale)
  const sigma = Math.max(8, radius * 0.44 * scale)
  const invTwoSigma2 = 1 / (2 * sigma * sigma)
  const cutoff = Math.ceil(sigma * 3.1)
  const field = new Float32Array(cw * ch)

  let maxVal = 0
  for (const pt of points) {
    if (pt.weight <= 0) continue
    const px = pt.x * scale
    const py = pt.y * scale
    const x0 = Math.max(0, Math.floor(px - cutoff))
    const x1 = Math.min(cw - 1, Math.ceil(px + cutoff))
    const y0 = Math.max(0, Math.floor(py - cutoff))
    const y1 = Math.min(ch - 1, Math.ceil(py + cutoff))
    for (let y = y0; y <= y1; y++) {
      const dy = y - py
      const dy2 = dy * dy
      const row = y * cw
      for (let x = x0; x <= x1; x++) {
        const dx = x - px
        const d2 = dx * dx + dy2
        if (d2 > cutoff * cutoff) continue
        const next = field[row + x] + pt.weight * Math.exp(-d2 * invTwoSigma2)
        field[row + x] = next
        if (next > maxVal) maxVal = next
      }
    }
  }
  if (maxVal <= 0) return null

  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(cw, ch)
  const pixels = img.data
  const gamma = scaleMode === 'sqrt' ? 0.68 : 0.92
  for (let i = 0; i < field.length; i++) {
    const raw = field[i]
    if (raw <= 0) continue
    const norm = Math.pow(Math.min(1, raw / maxVal), gamma)
    const lutIdx = Math.min(255, Math.max(0, Math.round(norm * 255))) * 4
    const p = i * 4
    pixels[p] = HEAT_LUT[lutIdx]
    pixels[p + 1] = HEAT_LUT[lutIdx + 1]
    pixels[p + 2] = HEAT_LUT[lutIdx + 2]
    pixels[p + 3] = HEAT_LUT[lutIdx + 3]
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL('image/png')
}
