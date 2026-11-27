import { DEFAULT_SEED, HEIGHT, STARTING_RIDGE, WIDTH, WALL_HALF, WALL_HEIGHT, clamp, type Cannon } from './rules.ts'

export function seededRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

export interface WallSite { x: number; top: number; bottom: number }

// Each pixel is one collision cell. 1 is native rock, 2 is player-built earth.
export class Terrain {
  cells = new Uint8Array(WIDTH * HEIGHT)
  originalSurface = new Int16Array(WIDTH)
  revision = 0

  constructor(seed: number) {
    const random = seededRandom(seed)
    // Height offsets from each cannon's ridge, mirrored across the central valley.
    const profile = [[0, 16], [16, 12], [39, 3], [54, 7], [71, 0], [91, 0], [108, 1], [127, 11], [141, 12], [165, 28], [181, 29], [204, 46], [220, 48], [236, 44], [255, 51], [272, 55], [286, 51], [300, 53]]
    let ridge = STARTING_RIDGE
    if (seed !== DEFAULT_SEED) {
      const shape = seededRandom(seed ^ 0x63d83591)
      ridge += Math.round(shape() * 32 - 16)
      const depth = 0.72 + shape() * 0.54
      const phase = shape() * Math.PI * 2
      for (const point of profile) {
        const x = point[0]
        if (x >= 67 && x <= 108) continue
        if (x !== 0 && x !== 300) point[0] += Math.round(shape() * 10 - 5)
        point[1] = point[1] * depth + 9 * Math.sin(x / 28 + phase) + Math.round(shape() * 10 - 5)
      }
    }
    let segment = 0
    let jitter = 0
    for (let left = 0; left < WIDTH / 2; left++) {
      while (left > profile[segment + 1][0]) segment++
      const [x0, y0] = profile[segment]
      const [x1, y1] = profile[segment + 1]
      if (left % 4 === 0) jitter = Math.max(-2, Math.min(2, jitter + Math.round(random() * 3 - 1.5)))
      let height = clamp(ridge + Math.round(y0 + (y1 - y0) * (left - x0) / (x1 - x0) + jitter), ridge - 6, HEIGHT - 8)
      if (left >= 67 && left <= 96) height = ridge
      for (const x of [left, WIDTH - 1 - left]) {
        this.originalSurface[x] = height
        for (let y = height; y < HEIGHT; y++) this.cells[y * WIDTH + x] = 1
      }
    }
  }

  solid(x: number, y: number) {
    return x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT && this.cells[Math.floor(y) * WIDTH + Math.floor(x)] !== 0
  }

  surface(x: number, from = 0) {
    if (x < 0 || x >= WIDTH) return HEIGHT
    const column = Math.floor(x)
    for (let y = Math.max(0, Math.ceil(from)); y < HEIGHT; y++) {
      if (this.cells[y * WIDTH + column]) return y
    }
    return HEIGHT
  }

  support(x: number, feet: number) {
    let nearest = HEIGHT
    for (const dx of [-6, -3, 0, 3, 6]) {
      nearest = Math.min(nearest, this.surface(x + dx, feet - 0.001))
    }
    return nearest
  }

  carve(cx: number, cy: number, radius: number) {
    let changed = false
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(HEIGHT - 1, Math.ceil(cy + radius)); y++) {
      const dy = y + 0.5 - cy
      if (Math.abs(dy) > radius) continue
      const span = Math.sqrt(radius * radius - dy * dy)
      const left = Math.max(0, Math.ceil(cx - span - 0.5))
      const right = Math.min(WIDTH - 1, Math.floor(cx + span - 0.5))
      for (let x = left; x <= right; x++) {
        const index = y * WIDTH + x
        if (this.cells[index]) { this.cells[index] = 0; changed = true }
      }
    }
    if (changed) this.revision++
  }

  wallSite(position: number, owner: Cannon, cannons: Cannon[]): WallSite | null {
    const x = Math.round(position)
    if (!Number.isFinite(x) || Math.abs(x - owner.x) > 72 || x - WALL_HALF < 0 || x + WALL_HALF >= WIDTH) return null
    if (cannons.some(c => Math.abs(x - c.x) < 27)) return null
    const ground: number[] = []
    for (let dx = -WALL_HALF; dx <= WALL_HALF; dx++) ground.push(this.surface(x + dx))
    const highest = Math.min(...ground)
    const lowest = Math.max(...ground)
    if (highest <= WALL_HEIGHT || lowest >= HEIGHT || lowest - highest > 7) return null
    return { x, top: highest - WALL_HEIGHT, bottom: lowest }
  }

  buildWall(site: WallSite) {
    for (let x = site.x - WALL_HALF; x <= site.x + WALL_HALF; x++) {
      const base = this.surface(x)
      const bevel = Math.max(0, Math.abs(x - site.x) - 3)
      for (let y = site.top + bevel; y < base; y++) this.cells[y * WIDTH + x] = 2
    }
    this.revision++
  }

  releaseUnsupported() {
    // Rock arches remain solid while connected to the bed below. Isolated pieces crumble.
    const connected = new Uint8Array(this.cells.length)
    const queue = new Int32Array(this.cells.length)
    let head = 0
    let tail = 0
    const visit = (i: number) => {
      if (this.cells[i] && !connected[i]) {
        connected[i] = 1
        queue[tail++] = i
      }
    }
    for (let x = 0; x < WIDTH; x++) visit((HEIGHT - 1) * WIDTH + x)
    while (head < tail) {
      const i = queue[head++]
      if (i >= WIDTH) visit(i - WIDTH)
      if (i < this.cells.length - WIDTH) visit(i + WIDTH)
      if (i % WIDTH > 0) visit(i - 1)
      if (i % WIDTH < WIDTH - 1) visit(i + 1)
    }
    let changed = false
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i] && !connected[i]) { this.cells[i] = 0; changed = true }
    }
    if (changed) this.revision++
  }
}
