import {
  ACTIONS, ANGLE_MAX, ANGLE_MIN, DEFAULT_SEED, DESTRUCTION_DURATION, GRAVITY, HEIGHT, LAST_ROUND, MAX_WIND, POWER_MAX,
  POWER_MIN, STEP, WIDTH, clamp, direction, hitBody, launch, opponent, playerName,
  type Action, type Cannon, type GameMode, type Phase, type Point, type Side,
} from './rules.ts'
import { Terrain, freshTerrainSeed, seededRandom, type WallSite } from './terrain.ts'

export type ShellType = 'basic' | 'split' | 'fragment' | 'burrow'
export interface Shell extends Point {
  kind: ShellType
  owner: Side
  vx: number
  vy: number
  age: number
  drillLeft: number | null
  nextCut: number
}
export interface GameEvent extends Point {
  type: 'fire' | 'burst' | 'split' | 'break' | 'damage' | 'fall' | 'destroy' | 'defense' | 'drill' | 'miss'
  side: Side
  size: number
}
export interface Outcome { winner: Side | 'draw'; reason: 'knockout' | 'round-limit' }

const blastStats = {
  basic: { damage: 30, reach: 34, crater: 16 },
  split: { damage: 15, reach: 26, crater: 11 },
  fragment: { damage: 15, reach: 26, crater: 11 },
  burrow: { damage: 20, reach: 39, crater: 29 },
}

export class Duel {
  readonly seed: number
  readonly opener: Side
  readonly mode: GameMode
  terrain: Terrain
  cannons: [Cannon, Cannon]
  active: Side
  phase: Phase = 'aiming'
  round = 1
  wind: number
  turnInRound = 0
  shells: Shell[] = []
  events: GameEvent[] = []
  outcome: Outcome | null = null
  lastReport = ''
  lastImpacts: [Point | null, Point | null] = [null, null]
  private readonly windRandom: () => number
  private action: Action = 'basic'
  private turnDamage = [0, 0]
  private fallDamage = [0, 0]
  private shieldBlocked = false
  private impacts = 0
  private fallStart = [0, 0]
  private fallSpeed = [0, 0]
  private settleTime = 0
  private hitStop = 0
  private destructionTimeLeft = 0

  constructor(seed = DEFAULT_SEED, opener: Side = 0, mode: GameMode = 'local') {
    this.seed = seed
    this.mode = mode
    this.opener = this.active = opener
    this.terrain = new Terrain(seed)
    this.windRandom = seededRandom(seed ^ 0x85ebca6b)
    this.wind = Math.floor(this.windRandom() * (2 * MAX_WIND + 1)) - MAX_WIND
    const cannon = (id: Side): Cannon => {
      return { id, ...this.terrain.starts[id], hp: 100, credits: 1, angle: 45, power: 65, shield: false }
    }
    this.cannons = [cannon(0), cannon(1)]
  }

  get current() { return this.cannons[this.active] }
  get cpuTurn() { return this.mode === 'cpu' && this.active === 1 }
  get windAcceleration() { return this.wind * 2.4 }

  aim(angle: number, power: number) {
    if (this.phase !== 'aiming' || !Number.isFinite(angle) || !Number.isFinite(power)) return
    this.current.angle = clamp(Math.round(angle), ANGLE_MIN, ANGLE_MAX)
    this.current.power = clamp(Math.round(power), POWER_MIN, POWER_MAX)
  }

  wallSites(): WallSite[] {
    const sites: WallSite[] = []
    for (let x = this.current.x - 72; x <= this.current.x + 72; x++) {
      const site = this.terrain.wallSite(x, this.current, this.cannons)
      if (site) sites.push(site)
    }
    return sites
  }

  commit(action: Action, wallX = this.current.x + direction(this.active) * 38) {
    if (this.phase !== 'aiming' || this.current.credits < ACTIONS[action].cost) return false
    const site = action === 'wall' ? this.terrain.wallSite(wallX, this.current, this.cannons) : null
    if (action === 'wall' && !site) return false
    this.action = action
    this.turnDamage = [0, 0]
    this.fallDamage = [0, 0]
    this.shieldBlocked = false
    this.impacts = 0
    this.current.credits -= ACTIONS[action].cost
    if (action === 'shield' || action === 'wall') {
      if (site) this.terrain.buildWall(site)
      if (action === 'shield') this.current.shield = true
      this.emit('defense', site?.x ?? this.current.x, site?.top ?? this.current.y - 11, this.active, action === 'shield' ? 1 : 2)
      this.startSettling()
    } else {
      this.lastImpacts[this.active] = null
      const shot = launch(this.current)
      this.shells.push({ ...shot, kind: action, owner: this.active, age: 0, drillLeft: null, nextCut: 0 })
      this.emit('fire', shot.x, shot.y, this.active, 1)
      this.phase = 'flight'
    }
    return true
  }

  restart() { return new Duel(freshTerrainSeed(this.seed), this.opener, this.mode) }
  rematch() { return new Duel(freshTerrainSeed(this.seed), opponent(this.opener), this.mode) }

  private emit(type: GameEvent['type'], x: number, y: number, side: Side, size: number) {
    this.events.push({ type, x, y, side, size })
  }

  step() {
    if (this.destructionTimeLeft > 0) this.destructionTimeLeft -= STEP
    if (this.hitStop > 0) { this.hitStop -= STEP; return }
    if (this.phase === 'flight') {
      const next: Shell[] = []
      for (const shell of this.shells) this.advanceShell(shell, next)
      this.shells = next
      if (!next.length) this.startSettling()
    } else if (this.phase === 'settling') this.settle()
  }

  private advanceShell(shell: Shell, next: Shell[]) {
    shell.age += STEP
    if (shell.age > 5) {
      this.emit('miss', shell.x, shell.y, shell.owner, 0)
      return
    }
    const drilling = shell.drillLeft !== null
    const wind = drilling ? 0 : this.windAcceleration
    const dx = shell.vx * STEP + wind * STEP * STEP / 2
    const dy = shell.vy * STEP + (drilling ? 0 : GRAVITY * STEP * STEP / 2)
    if (!drilling) {
      shell.vx += wind * STEP
      shell.vy += GRAVITY * STEP
    }
    const distance = Math.hypot(dx, dy)
    // A cell-wide wall must be hittable even at maximum speed.
    const samples = Math.max(1, Math.ceil(distance / 0.45))
    for (let i = 0; i < samples; i++) {
      shell.x += dx / samples
      shell.y += dy / samples
      if (shell.x < 0 || shell.x >= WIDTH || shell.y < 0 || shell.y >= HEIGHT) {
        if (shell.drillLeft !== null) {
          shell.x = clamp(shell.x, 0, WIDTH - 0.01)
          shell.y = clamp(shell.y, 0, HEIGHT - 0.01)
          this.explode(shell)
        } else this.emit('miss', shell.x, shell.y, shell.owner, 0)
        return
      }
      const direct = this.cannons.find(c => hitBody(c, shell.x, shell.y))
      if (direct) { this.explode(shell, direct.id); return }
      if (shell.drillLeft !== null) {
        shell.drillLeft -= distance / samples
        shell.nextCut -= distance / samples
        if (shell.nextCut <= 0) {
          this.terrain.carve(shell.x, shell.y, 2.4)
          shell.nextCut = 2
        }
        if (shell.drillLeft <= 0) { this.explode(shell); return }
      } else if (this.terrain.solid(shell.x, shell.y)) {
        if (shell.kind !== 'burrow') { this.explode(shell); return }
        const speed = Math.hypot(shell.vx, shell.vy)
        shell.vx = shell.vx / speed * 74
        shell.vy = shell.vy / speed * 74
        shell.drillLeft = 27
        this.emit('drill', shell.x, shell.y, shell.owner, 0)
        next.push(shell)
        return
      }
    }
    if (shell.kind === 'split' && shell.vy >= 0) {
      this.emit('split', shell.x, shell.y, shell.owner, 1)
      for (const spread of [-1, 0, 1]) {
        next.push({ ...shell, kind: 'fragment', vx: shell.vx * (1 + spread * 0.19), vy: 8 - spread * 3 })
      }
    } else next.push(shell)
  }

  private explode(shell: Shell, direct?: Side) {
    const stats = blastStats[shell.kind]
    this.impacts++
    this.lastImpacts[shell.owner] = { x: shell.x, y: shell.y }
    this.terrain.carve(shell.x, shell.y, stats.crater)
    this.emit('burst', shell.x, shell.y, shell.owner, stats.crater)
    for (const cannon of this.cannons) {
      const distance = Math.hypot(cannon.x - shell.x, cannon.y - 7 - shell.y)
      const damage = direct === cannon.id ? stats.damage : Math.round(stats.damage * Math.max(0, 1 - distance / stats.reach))
      if (!damage) continue
      if (cannon.shield && cannon.id !== shell.owner) {
        cannon.shield = false
        this.shieldBlocked = true
        this.emit('break', cannon.x, cannon.y - 10, cannon.id, 20)
      } else {
        this.hurt(cannon, damage, 'damage')
        if (damage >= 20) this.hitStop = 0.1
      }
    }
  }

  private hurt(cannon: Cannon, amount: number, type: 'damage' | 'fall') {
    const lost = Math.min(cannon.hp, amount)
    if (!lost) return
    cannon.hp -= lost
    this.turnDamage[cannon.id] += lost
    if (type === 'fall') this.fallDamage[cannon.id] += lost
    this.emit(type, cannon.x, cannon.y - 15, cannon.id, lost)
    if (cannon.hp === 0) {
      this.emit('destroy', cannon.x, cannon.y - 7, cannon.id, 38)
      this.destructionTimeLeft = DESTRUCTION_DURATION
    }
  }

  private startSettling() {
    this.phase = 'settling'
    if (this.impacts) this.terrain.releaseUnsupported()
    this.settleTime = 0
    this.fallSpeed = [0, 0]
    this.fallStart = this.cannons.map(c => c.y)
  }

  private settle() {
    this.settleTime += STEP
    let moving = false
    for (const cannon of this.cannons) {
      if (cannon.y > HEIGHT + 12) continue
      const ground = this.terrain.support(cannon.x, cannon.y)
      const unsupported = ground === HEIGHT
      if (!unsupported && cannon.y >= ground) continue
      this.fallSpeed[cannon.id] += 210 * STEP
      const nextY = cannon.y + this.fallSpeed[cannon.id] * STEP
      cannon.y = unsupported ? nextY : Math.min(nextY, ground)
      if (!unsupported && cannon.y === ground) {
        const damage = Math.max(0, Math.floor((cannon.y - this.fallStart[cannon.id] - 10) * 0.9))
        this.hurt(cannon, damage, 'fall')
      } else if (cannon.y > HEIGHT + 12) this.hurt(cannon, cannon.hp, 'fall')
      else moving = true
    }
    if (!moving && this.settleTime >= 0.72 && this.destructionTimeLeft <= 0) this.finishTurn()
  }

  private report() {
    const messages: string[] = []
    if (this.action === 'shield') messages.push('Shield deployed.')
    if (this.action === 'wall') messages.push('Dirt wall built.')
    if (this.shieldBlocked) messages.push('Shield blocked the hit.')
    for (const c of this.cannons) {
      const damage = this.turnDamage[c.id]
      if (damage) {
        const fall = this.fallDamage[c.id]
        messages.push(`${playerName(c.id, this.mode)} lost ${damage} HP${fall ? ` (${fall} from falling)` : ''}.`)
      }
    }
    if (messages.length) return messages.join(' ')
    const impact = this.lastImpacts[this.active]
    if (!impact) return 'Shot missed the arena.'
    const gap = (this.cannons[opponent(this.active)].x - impact.x) * direction(this.active)
    if (Math.abs(gap) <= 10) return 'Shot landed beneath the target.'
    return gap > 0 ? 'Shot landed short.' : 'Shot went long.'
  }

  private finishTurn() {
    this.lastReport = this.report()
    const [left, right] = this.cannons
    const knockout = left.hp === 0 || right.hp === 0
    if (knockout || (this.round === LAST_ROUND && this.turnInRound === 1)) {
      this.outcome = { winner: left.hp === right.hp ? 'draw' : left.hp > right.hp ? 0 : 1, reason: knockout ? 'knockout' : 'round-limit' }
      this.phase = 'finished'
      return
    }
    this.active = opponent(this.active)
    this.turnInRound = 1 - this.turnInRound
    if (this.turnInRound === 0) {
      this.round++
      // Draw uniformly from the six other wind settings.
      const roll = Math.floor(this.windRandom() * (2 * MAX_WIND)) - MAX_WIND
      this.wind = roll < this.wind ? roll : roll + 1
      for (const cannon of this.cannons) cannon.credits++
    }
    this.current.shield = false
    this.phase = 'aiming'
  }
}
