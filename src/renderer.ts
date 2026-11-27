import { TEAM, drawCannon, drawSmokePuff, drawTankExplosion, drawWreck } from './art.ts'
import { DESTRUCTION_DURATION, HEIGHT, WALL_HALF, WIDTH, flightPoint, launch, type Action, type Point, type Side } from './game/rules.ts'
import type { Duel, GameEvent } from './game/duel.ts'
import { seededRandom, type Terrain, type WallSite } from './game/terrain.ts'

type Ink = CanvasRenderingContext2D
interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number; gravity: number }
interface Trail { x: number; y: number; life: number; color: string }
interface Ripple { x: number; y: number; age: number; size: number; color: string }
interface FloatText { x: number; y: number; age: number; label: string; color: string }
interface TankExplosion extends Point { age: number; side: Side; smoke: (Point & { born: number })[] }

const FIREBALL_DURATION = 0.42
const SMOKE_START = 0.32
const SMOKE_INTERVAL = 0.12
const SMOKE_LIFETIME = 0.95

const soil = ['#f6c18b', '#dda073', '#c88462', '#ad6758', '#945653', '#7c4950', '#6d404b', '#5e3848', '#523345', '#432e40', '#36283b']

function landTexture(terrain: Terrain, seed: number) {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')!
  const rng = seededRandom(seed + 288)
  const image = ctx.createImageData(WIDTH, HEIGHT)
  const colors = soil.map(color => [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5), 16)])
  for (let x = 0; x < WIDTH; x++) {
    for (let y = terrain.originalSurface[x]; y < HEIGHT; y++) {
      const depth = y - terrain.originalSurface[x]
      const strata = depth + 3 * Math.sin(x / 16 + y / 13) + 2 * Math.sin(x / 6 + y / 19)
      let level = depth < 1 ? 0 : depth < 3 ? 1 : depth < 5 ? 2 : strata < 11 ? 3 : strata < 18 ? 4 : strata < 27 ? 5 : strata < 36 ? 6 : strata < 46 ? 7 : strata < 60 ? 8 : 9
      if (depth > 5 && Math.floor(strata + 2 * Math.sin(x / 9)) % 12 < 2) level = Math.max(3, level - 1)
      if (depth > 3 && rng() < 0.075) level = Math.min(10, level + 1)
      const i = (y * WIDTH + x) * 4
      const color = colors[level]
      image.data.set([color[0], color[1], color[2], 255], i)
    }
  }
  ctx.putImageData(image, 0, 0)
  // Embedded stones are painted once. The live collision mask clips them as the arena erodes.
  for (let i = 0; i < 1750; i++) {
    const x = Math.floor(rng() * WIDTH)
    const y = Math.floor(rng() * HEIGHT)
    const depth = y - terrain.originalSurface[x]
    if (depth < 4) continue
    const large = rng() > 0.76
    const w = large ? 3 + Math.floor(rng() * 5) : 1 + Math.floor(rng() * 3)
    const layer = Math.min(8, 3 + Math.floor(depth / 9))
    ctx.fillStyle = soil[Math.min(10, layer + 1)]
    ctx.fillRect(x, y, w, large ? 2 : 1)
    if (large) {
      ctx.fillRect(x + 1, y + 2, w - 2, 1)
      ctx.fillStyle = soil[Math.max(2, layer - 1)]
      ctx.fillRect(x + 1, y - 1, w - 2, 1)
    }
  }
  return canvas
}

class GroundPainting {
  canvas = document.createElement('canvas')
  private ctx: Ink
  private base: ImageData
  private revision = -1
  private terrain: Terrain
  private props: { x: number; y: number; kind: number }[] = []

  constructor(game: Duel) {
    this.terrain = game.terrain
    this.canvas.width = WIDTH
    this.canvas.height = HEIGHT
    this.ctx = this.canvas.getContext('2d')!
    this.base = landTexture(game.terrain, game.seed).getContext('2d')!.getImageData(0, 0, WIDTH, HEIGHT)
    const rng = seededRandom(game.seed + 9)
    for (let x = 6; x < WIDTH - 4; x += 9 + Math.floor(rng() * 16)) {
      if (game.cannons.some(c => Math.abs(c.x - x) < 18)) continue
      this.props.push({ x, y: this.terrain.originalSurface[x], kind: Math.floor(rng() * 4) })
    }
  }

  paint(ctx: Ink) {
    const terrain = this.terrain
    if (this.revision !== terrain.revision) {
      const image = this.ctx.createImageData(WIDTH, HEIGHT)
      const out = new Uint32Array(image.data.buffer)
      const original = new Uint32Array(this.base.data.buffer)
      for (let i = 0; i < terrain.cells.length; i++) {
        const value = terrain.cells[i]
        if (!value) continue
        out[i] = original[i]
        const x = i % WIDTH
        const y = Math.floor(i / WIDTH)
        if (value === 2) {
          const joint = y % 5 === 0 || (x + (Math.floor(y / 5) % 2) * 4) % 8 === 0
          out[i] = joint ? 0xff514563 : (x + y) % 11 < 3 ? 0xff6f94c9 : 0xff5f7ead
        }
        if (y > 0 && !terrain.cells[i - WIDTH]) out[i] = 0xff91c5f8
        else if (y > terrain.originalSurface[x] + 2 && ((!terrain.cells[i - 1] && x > 0) || (!terrain.cells[i + 1] && x < WIDTH - 1))) out[i] = 0xff6388bb
      }
      this.ctx.putImageData(image, 0, 0)
      for (const prop of this.props) {
        const { x, y, kind } = prop
        if (!terrain.solid(x, y) || terrain.surface(x) !== y) continue
        this.ctx.fillStyle = '#784b53'
        if (kind < 2) {
          this.ctx.fillRect(x - 2, y - 2, 5, 2)
          this.ctx.fillRect(x - 1, y - 3, 3, 2)
          this.ctx.fillStyle = '#df9971'
          this.ctx.fillRect(x - 1, y - 3, 2, 1)
          this.ctx.fillRect(x + 4, y - 1, 2, 1)
        } else {
          this.ctx.fillRect(x, y - 5, 1, 5)
          this.ctx.fillRect(x - 2, y - 3, 2, 1)
          this.ctx.fillRect(x - 2, y - 5, 1, 2)
          this.ctx.fillRect(x + 1, y - 4, 2, 1)
          this.ctx.fillStyle = '#c99478'
          this.ctx.fillRect(x, y - 6, 1, 2)
          this.ctx.fillRect(x + 2, y - 5, 1, 1)
        }
      }
      this.revision = terrain.revision
    }
    ctx.drawImage(this.canvas, 0, 0)
  }
}

export class Renderer {
  private world: HTMLElement
  private ctx: Ink
  private game: Duel
  private ground: GroundPainting
  private particles: Particle[] = []
  private trail: Trail[] = []
  private rings: Ripple[] = []
  private explosions: TankExplosion[] = []
  private text: FloatText[] = []
  private recoil = [0, 0]
  private shakeTime = 0
  private sampleTime = 0
  shakeEnabled = true

  constructor(world: HTMLElement, game: Duel) {
    this.game = game
    this.world = world
    const canvas = world.querySelector<HTMLCanvasElement>('#field')!
    canvas.width = WIDTH
    canvas.height = HEIGHT
    this.ctx = canvas.getContext('2d')!
    this.ctx.imageSmoothingEnabled = false
    this.ground = new GroundPainting(game)
    // Reflect the starting terrain into the scenery beyond each end of the field.
    for (const edge of world.querySelectorAll<HTMLCanvasElement>('.terrain-edge')) {
      edge.width = WIDTH
      edge.height = HEIGHT
      const ctx = edge.getContext('2d')!
      ctx.setTransform(-1, 0, 0, 1, WIDTH, 0)
      this.ground.paint(ctx)
    }
  }

  effect(e: GameEvent) {
    const tint = TEAM[e.side]
    if (e.type === 'damage' || e.type === 'fall') {
      this.text.push({ x: e.x, y: Math.min(HEIGHT - 15, e.y - 7), age: 0, label: `−${e.size} HP`, color: '#fff1ce' })
      return
    }
    if (e.type === 'destroy') {
      // A tank that falls out of the arena sends its plume up from the bottom edge.
      const y = Math.min(e.y, HEIGHT - 2)
      this.explosions.push({ x: e.x, y, age: 0, side: e.side, smoke: [] })
      this.rings.push({ x: e.x, y, age: 0, size: e.size, color: '#ffe5a0' })
      this.shakeTime = 0.26
      const debris = [tint.main, tint.dark, '#605564', '#ffc769', tint.light]
      const count = 20
      for (let i = 0; i < count; i++) {
        const angle = (i + Math.random()) * Math.PI / count
        const speed = 28 + Math.random() * 58
        this.particles.push({
          x: e.x + (Math.random() - 0.5) * 14, y,
          vx: Math.cos(angle) * speed, vy: -Math.sin(angle) * speed - 22,
          life: 0.45 + Math.random() * 0.5, color: debris[i % debris.length], size: 1 + i % 4, gravity: 150,
        })
      }
      return
    }
    if (e.type === 'fire') this.recoil[e.side] = 3
    if (e.type === 'break') this.text.push({ x: e.x, y: e.y - 26, age: 0, label: 'BLOCKED', color: tint.light })
    if (e.type === 'miss') return
    const dirt = ['#ffd592', '#e7a16c', '#ac6c5b', '#7b4b4d', '#60404b']
    const flash = ['#fff1b8', '#ffcf79', '#ff9c67', '#ed725a']
    const chips = [tint.light, tint.main, '#daeddd', '#88a5c5']
    const breakShield = e.type === 'break'
    const blast = e.type === 'burst'
    const count = blast ? 32 : breakShield ? 24 : 10
    if (blast || breakShield || e.type === 'split' || e.type === 'defense') {
      this.rings.push({ x: e.x, y: e.y, age: 0, size: Math.max(10, e.size * 1.3), color: breakShield || e.type === 'defense' ? tint.light : '#ffdfa0' })
    }
    if (blast) this.shakeTime = Math.min(0.24, e.size * 0.009)
    for (let i = 0; i < count; i++) {
      const angle = breakShield ? i * Math.PI * 2 / count : Math.random() * Math.PI * 2
      const speed = (blast ? 19 : 9) + Math.random() * (blast || breakShield ? 48 : 31)
      const colors = breakShield ? chips : (blast && i > 6) || e.type === 'drill' ? dirt : flash
      this.particles.push({ x: e.x, y: e.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - (blast ? 22 : 5), life: 0.20 + Math.random() * 0.53, color: colors[i % colors.length], size: i % 4 === 0 ? 2 : 1, gravity: blast ? 106 : 38 })
    }
  }

  tick(dt: number) {
    this.sampleTime += dt
    if (this.sampleTime >= 0.022) {
      this.sampleTime = 0
      for (const p of this.game.shells) this.trail.push({ x: p.x, y: p.y, life: 0.36, color: p.drillLeft === null ? '#ffe7bf' : '#ffc580' })
    }
    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.gravity * dt; p.life -= dt }
    for (const p of this.trail) p.life -= dt
    for (const r of this.rings) r.age += dt
    for (const explosion of this.explosions) {
      explosion.age += dt
      const born = SMOKE_START + explosion.smoke.length * SMOKE_INTERVAL
      if (explosion.age >= born && born + SMOKE_LIFETIME <= DESTRUCTION_DURATION) {
        const wreck = this.game.cannons[explosion.side]
        explosion.smoke.push({ x: wreck.x, y: Math.min(wreck.y - 6, HEIGHT - 2), born })
      }
    }
    for (const label of this.text) label.age += dt
    this.particles = this.particles.filter(p => p.life > 0)
    this.trail = this.trail.filter(p => p.life > 0)
    this.rings = this.rings.filter(r => r.age < 0.32)
    this.explosions = this.explosions.filter(e => e.age < DESTRUCTION_DURATION)
    this.text = this.text.filter(t => t.age < 1.05)
    this.shakeTime = Math.max(0, this.shakeTime - dt)
    this.recoil = this.recoil.map(r => Math.max(0, r - dt * 15))
  }

  draw(action: Action, site: WallSite | null, legal: WallSite[]) {
    const { ctx, game } = this
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    this.world.style.transform = this.shakeEnabled && this.shakeTime > 0 ? `translate(${Math.round(Math.sin(this.shakeTime * 170) * this.shakeTime * 13)}px, ${Math.round(Math.cos(this.shakeTime * 134) * this.shakeTime * 9)}px)` : ''
    this.ground.paint(ctx)
    if (game.phase === 'aiming' && action !== 'shield' && action !== 'wall') this.guide()
    if (game.phase === 'aiming' && action === 'wall') this.wallPreview(site, legal)
    for (const c of game.cannons) {
      if (c.y > HEIGHT + 3) continue
      if (c.hp === 0) {
        drawWreck(ctx, c.x, c.y, c.id)
        continue
      }
      if (c.shield) {
        ctx.fillStyle = c.id === 0 ? '#9affa826' : '#ffa78130'
        ctx.strokeStyle = TEAM[c.id].light
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(c.x, c.y - 7, 23, Math.PI, Math.PI * 2)
        ctx.lineTo(c.x + 23, c.y)
        ctx.lineTo(c.x - 23, c.y)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
      }
      drawCannon(ctx, c.x, c.y, c.id, c.angle, this.recoil[c.id])
    }
    for (const t of this.trail) {
      ctx.globalAlpha = t.life * 1.8
      ctx.fillStyle = t.color
      ctx.fillRect(Math.round(t.x), Math.round(t.y), 2, 1)
    }
    ctx.globalAlpha = 1
    for (const p of game.shells) {
      const x = Math.round(p.x)
      const y = Math.round(p.y)
      ctx.fillStyle = '#493047'
      ctx.fillRect(x - 2, y - 1, 5, 3)
      ctx.fillRect(x - 1, y - 2, 3, 5)
      ctx.fillStyle = p.kind === 'burrow' ? '#edb4cf' : '#ffc277'
      ctx.fillRect(x - 1, y - 1, 3, 3)
      ctx.fillStyle = '#fff2c5'
      ctx.fillRect(x, y - 1, 2, 1)
    }
    for (const e of this.explosions) {
      for (const [i, puff] of e.smoke.entries()) {
        const progress = (e.age - puff.born) / SMOKE_LIFETIME
        if (progress < 1) drawSmokePuff(ctx, puff.x, puff.y, progress, i, game.wind)
      }
      if (e.age < FIREBALL_DURATION) drawTankExplosion(ctx, e.x, e.y, e.age / FIREBALL_DURATION)
    }
    for (const r of this.rings) {
      ctx.strokeStyle = r.color
      ctx.lineWidth = r.age < 0.06 ? 2 : 1
      ctx.globalAlpha = 1 - r.age / 0.32
      ctx.beginPath()
      ctx.arc(r.x, r.y, 1 + r.size * r.age / 0.32, 0, 2 * Math.PI)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    for (const p of this.particles) { ctx.fillStyle = p.color; ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size) }
    for (const t of this.text) {
      ctx.font = 'bold 7px monospace'
      ctx.textAlign = 'center'
      ctx.lineWidth = 2
      ctx.strokeStyle = '#342536'
      ctx.fillStyle = t.color
      const y = Math.round(t.y - t.age * 11)
      ctx.strokeText(t.label, t.x, y)
      ctx.fillText(t.label, t.x, y)
    }
  }

  private guide() {
    const { ctx, game } = this
    const p = launch(game.current)
    for (let i = 1; i <= 7; i++) {
      const point = flightPoint(p, game.windAcceleration, i * 0.038)
      const x = Math.round(point.x)
      const y = Math.round(point.y)
      if (game.terrain.solid(x, y)) break
      const size = i < 5 ? 2 : 1
      ctx.fillStyle = '#40304488'
      ctx.fillRect(x, y + 1, size, size)
      ctx.fillStyle = i < 5 ? '#fff5d5' : '#ffe9c4bd'
      ctx.fillRect(x, y, size, size)
    }
  }

  private wallPreview(site: WallSite | null, legal: WallSite[]) {
    const { ctx, game } = this
    const color = TEAM[game.active].main
    ctx.fillStyle = color
    for (const point of legal) {
      if (point.x % 4 === 0) ctx.fillRect(point.x, game.terrain.surface(point.x) - 2, 2, 1)
    }
    if (!site) return
    const left = site.x - WALL_HALF
    ctx.globalAlpha = 0.35
    ctx.fillRect(left, site.top, WALL_HALF * 2 + 1, site.bottom - site.top)
    ctx.globalAlpha = 1
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.setLineDash([2, 2])
    ctx.strokeRect(left + 0.5, site.top + 0.5, WALL_HALF * 2, site.bottom - site.top)
    ctx.setLineDash([])
  }
}
