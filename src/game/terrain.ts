import { DEFAULT_SEED, HEIGHT, STARTING_RIDGE, WIDTH, WALL_HALF, WALL_HEIGHT, clamp, type Cannon, type Point } from './rules.ts'

// Fraction of the gap between starting ledges, then depth below the line joining them.
const valleys = [
  { kind: 'open', profile: [[0.12, 20], [0.22, 29], [0.44, 30], [0.67, 28], [0.82, 27], [0.93, 12]] },
  { kind: 'open', profile: [[0.05, 10], [0.10, 13], [0.17, 27], [0.24, 32], [0.33, 47], [0.49, 52], [0.64, 48], [0.74, 35], [0.84, 27], [0.94, 10]] },
  { kind: 'open', profile: [[0.12, 22], [0.25, 42], [0.36, 38], [0.49, 17], [0.57, 12], [0.66, 20], [0.76, 35], [0.85, 32], [0.94, 11]] },
  { kind: 'open', profile: [[0.10, 26], [0.16, 35], [0.24, 29], [0.32, 12], [0.39, 15], [0.49, 36], [0.57, 39], [0.65, 24], [0.73, 13], [0.80, 17], [0.88, 31], [0.94, 17]] },
  { kind: 'ridge', profile: [[0.12, 30], [0.23, 28], [0.34, -7], [0.41, -42], [0.48, -99], [0.53, -109], [0.60, -47], [0.69, -20], [0.78, 27], [0.91, 18]] },
  { kind: 'shelves', profile: [[0.07, 34], [0.18, 42], [0.31, 23], [0.45, 48], [0.60, 51], [0.73, 21], [0.84, 45], [0.93, 33]] },
] as const
const valleyIndex = (seed: number) => (seed >>> 0) % valleys.length

export function freshTerrainSeed(previous?: number) {
  const [roll] = crypto.getRandomValues(new Uint32Array(1))
  if (previous === undefined) return roll
  const lastKind = valleys[valleyIndex(previous)].kind
  // Walking either way also guarantees a new layout when the random draw repeats.
  const step = (roll & 0x100) === 0 ? 1 : -1
  let seed = roll
  while (valleys[valleyIndex(seed)].kind === lastKind) seed = (seed + step) >>> 0
  return seed
}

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
  readonly starts: [Point, Point]
  readonly kind: (typeof valleys)[number]['kind']
  revision = 0

  constructor(seed: number) {
    const valley = valleys[valleyIndex(seed)]
    this.kind = valley.kind
    const random = seededRandom(seed)
    const shape = seededRandom(seed ^ 0x63d83591)
    const ledge = (right: boolean): Point => {
      const inset = seed === DEFAULT_SEED ? 81 : Math.round(68 + 26 * shape())
      const y = STARTING_RIDGE + (seed === DEFAULT_SEED ? 0 : Math.round(22 * shape() - 11))
      return { x: right ? WIDTH - 1 - inset : inset, y }
    }
    const left = ledge(false)
    const right = ledge(true)
    this.starts = [left, right]
    const leftEdge = left.x + 27
    const rightEdge = right.x - 27
    const depth = 0.87 + shape() * 0.25
    const profile = [[0, left.y + 16], [left.x - 42, left.y + 4], [left.x - 25, left.y + 7],
      [left.x - 14, left.y], [left.x + 14, left.y], [leftEdge, left.y + 1]]
    for (const [position, offset] of valley.profile) {
      const t = position + (shape() - 0.5) * 0.026
      const grade = left.y + (right.y - left.y) * t
      profile.push([Math.round(leftEdge + (rightEdge - leftEdge) * t), grade + offset * depth + shape() * 4 - 2])
    }
    profile.push([rightEdge, right.y + 1], [right.x - 14, right.y], [right.x + 14, right.y],
      [right.x + 25, right.y + 7], [right.x + 42, right.y + 4], [WIDTH - 1, right.y + 16])
    let segment = 0
    let jitter = 0
    for (let x = 0; x < WIDTH; x++) {
      while (x > profile[segment + 1][0]) segment++
      const [x0, y0] = profile[segment]
      const [x1, y1] = profile[segment + 1]
      if (x % 4 === 0) jitter = clamp(jitter + Math.round(random() * 3 - 1.5), -2, 2)
      const t = (x - x0) / (x1 - x0)
      const slope = t * t * (3 - 2 * t)
      const onLedge = Math.abs(x - left.x) <= 14 || Math.abs(x - right.x) <= 14
      const height = clamp(Math.round(y0 + (y1 - y0) * slope + (onLedge ? 0 : jitter)), 1, HEIGHT - 8)
      this.originalSurface[x] = height
      for (let y = height; y < HEIGHT; y++) this.cells[y * WIDTH + x] = 1
    }
    if (valley.kind === 'shelves') this.starts.forEach(start => this.cutShelf(start))
  }

  private cutShelf(start: Point) {
    // Two gaps isolate the ledge. The narrow stem carries the entire cap.
    for (let dx = -37; dx <= 37; dx++) {
      const x = start.x + dx
      const distance = Math.abs(dx)
      const surface = this.originalSurface[x]
      const floor = start.y + 46 - Math.max(0, distance - 27)
      const lip = distance <= 23 ? 13 - Math.floor(distance / 4) : 0
      for (let y = surface + lip; y < floor; y++) {
        const stem = 5 + Math.floor(Math.max(0, y - start.y - 26) / 4)
        if (distance > stem) this.cells[y * WIDTH + x] = 0
      }
      this.originalSurface[x] = this.surface(x)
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
