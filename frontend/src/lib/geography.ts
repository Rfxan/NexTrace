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

/** Refined, non-muddy sequential heat palette (soft teal -> warm gold -> coral -> crimson). */
export function heatColor(t: number): string {
  const clamped = Math.max(0, Math.min(1, t))
  const stops: [number, [number, number, number]][] = [
    [0, [56, 189, 248]],    // cool sky cyan
    [0.32, [45, 212, 191]], // clear teal
    [0.58, [251, 191, 36]], // warm amber gold
    [0.80, [249, 115, 22]], // bright orange
    [1, [225, 29, 72]],     // crisp rose-crimson peak
  ]
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i - 1]
    const [t2, c2] = stops[i]
    if (clamped <= t2) {
      const u = (clamped - t1) / (t2 - t1 || 1)
      const r = Math.round(c1[0] + (c2[0] - c1[0]) * u)
      const g = Math.round(c1[1] + (c2[1] - c1[1]) * u)
      const b = Math.round(c1[2] + (c2[2] - c1[2]) * u)
      return `rgb(${r}, ${g}, ${b})`
    }
  }
  return 'rgb(225, 29, 72)'
}

/** Accurate cartographic scaling: 'linear' shows absolute dominance; 'sqrt' reveals mid-size hubs cleanly without flattening peaks. */
export function scaleHeat(value: number, maxValue: number, mode: 'linear' | 'sqrt'): number {
  const pos = Math.max(0, value)
  if (maxValue <= 0 || pos === 0) return 0
  const ratio = Math.min(1, pos / maxValue)
  return mode === 'sqrt' ? Math.sqrt(ratio) : ratio
}
