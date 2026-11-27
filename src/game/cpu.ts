import type { Duel } from './duel.ts'
import { ACTIONS, HEIGHT, WIDTH, direction, flightPoint, hitBody, launch, opponent, type Action, type Point } from './rules.ts'

export interface CpuMove {
  action: Action
  angle: number
  power: number
  wallX?: number
}

// The CPU estimates a few arcs against the terrain it can see. Impacts, damage
// and credit purchases are resolved only when it commits through the normal turn.
function estimateImpact(game: Duel, angle: number, power: number): Point | null {
  const shot = launch({ ...game.current, angle, power })
  for (let tick = 1; tick <= 150; tick++) {
    const p = flightPoint(shot, game.windAcceleration, tick / 30)
    if (p.x < 0 || p.x >= WIDTH || p.y < 0 || p.y >= HEIGHT) return null
    if (game.terrain.solid(p.x, p.y) || game.cannons.some(c => hitBody(c, p.x, p.y))) return p
  }
  return null
}

export function chooseCpuMove(game: Duel, random = Math.random): CpuMove {
  const cannon = game.current
  const target = game.cannons[opponent(game.active)]
  const move: CpuMove = { action: 'basic', angle: cannon.angle, power: cannon.power }
  const incoming = game.lastImpacts[target.id]
  const underFire = incoming && Math.abs(incoming.x - cannon.x) < 45
  if (underFire && !target.shield && cannon.credits >= ACTIONS.shield.cost && random() < 0.22) {
    if (random() < 0.5 && cannon.credits >= ACTIONS.wall.cost) {
      const forward = direction(game.active)
      const site = game.wallSites().find(s => (s.x - cannon.x) * forward >= 28 && (s.x - cannon.x) * forward <= 38)
      if (site) return { ...move, action: 'wall', wallX: site.x }
    }
    return { ...move, action: 'shield' }
  }

  // An opening range estimate is deliberately rough. A previous landing gives
  // the CPU a better reference, even after the wind or the ground has changed.
  const previous = game.lastImpacts[cannon.id]
  const error = previous ? 44 : 76
  const targetX = target.x + (random() - 0.5) * error
  let closest = Infinity
  function tryAim(angle: number, power: number) {
    const hit = estimateImpact(game, angle, power)
    if (!hit) return
    const distance = Math.hypot(hit.x - targetX, hit.y - (target.y - 7))
    if (distance < closest) {
      closest = distance
      move.angle = angle
      move.power = power
    }
  }
  tryAim(cannon.angle, cannon.power)
  const angleOffset = Math.floor(random() * 5)
  const powerOffset = Math.floor(random() * 5)
  for (let angle = 23 + angleOffset; angle <= 68; angle += 8) {
    for (let power = 66 + powerOffset; power <= 100; power += 6) tryAim(angle, power)
  }

  const choice = random()
  if (cannon.credits >= ACTIONS.burrow.cost && (game.terrain.kind === 'shelves' || closest > 30 || choice < 0.18)) {
    move.action = 'burrow'
  } else if (cannon.credits >= ACTIONS.split.cost && (target.shield || choice > 0.68)) {
    move.action = 'split'
  }
  return move
}
