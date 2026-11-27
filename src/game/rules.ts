export const WIDTH = 600
export const HEIGHT = 288
export const STARTING_RIDGE = 204
export const STEP = 1 / 120
export const DESTRUCTION_DURATION = 2
export const GRAVITY = 116
export const MAX_WIND = 3
export const DEFAULT_SEED = 7153
export const LAST_ROUND = 12
export const ANGLE_MIN = 5
export const ANGLE_MAX = 85
export const POWER_MIN = 10
export const POWER_MAX = 100
export const WALL_HEIGHT = 25
export const WALL_HALF = 5

export type Side = 0 | 1
export type GameMode = 'local' | 'cpu'
export type Action = 'basic' | 'split' | 'burrow' | 'shield' | 'wall'
export type Phase = 'aiming' | 'flight' | 'settling' | 'finished'
export interface Point { x: number; y: number }
export interface Cannon extends Point {
  id: Side
  hp: number
  credits: number
  angle: number
  power: number
  shield: boolean
}

export const ACTIONS: Record<Action, { name: string; cost: number; description: string }> = {
  basic: { name: 'Basic shot', cost: 0, description: 'One shell. A direct hit deals 30 HP and leaves a crater.' },
  split: { name: 'Split shot', cost: 2, description: 'Splits into three smaller shells at the top of the arc. Covers a wider area.' },
  burrow: { name: 'Burrow shot', cost: 3, description: 'Drills into the first patch of ground it hits and bursts below the surface.' },
  shield: { name: 'Shield', cost: 2, description: 'Blocks one enemy blast until your next turn. Craters and falls still count.' },
  wall: { name: 'Dirt wall', cost: 2, description: 'Builds a destructible wall on supported ground near your cannon.' },
}

export const actionOrder = Object.keys(ACTIONS) as Action[]
export function playerName(side: Side, mode: GameMode = 'local') {
  if (mode === 'cpu') return side === 0 ? 'You' : 'CPU'
  return `Player ${side + 1}`
}
export const opponent = (side: Side) => (1 - side) as Side
export const direction = (side: Side) => side === 0 ? 1 : -1
export const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))

export function launch(cannon: Cannon) {
  const angle = cannon.angle * Math.PI / 180
  const dx = Math.cos(angle) * direction(cannon.id)
  const dy = -Math.sin(angle)
  const speed = 50 + 2.16 * cannon.power
  return { x: cannon.x + 19 * dx, y: cannon.y - 11 + 19 * dy, vx: speed * dx, vy: speed * dy }
}

export function flightPoint(shot: ReturnType<typeof launch>, wind: number, time: number): Point {
  return {
    x: shot.x + shot.vx * time + wind * time * time / 2,
    y: shot.y + shot.vy * time + GRAVITY * time * time / 2,
  }
}

export function hitBody(cannon: Cannon, x: number, y: number) {
  if (cannon.hp === 0 && cannon.y > HEIGHT) return false
  if (Math.abs(x - cannon.x) <= 10 && y >= cannon.y - 9 && y <= cannon.y) return true
  const px = x - cannon.x
  const py = y - (cannon.y - 11)
  if (px * px + py * py <= 25) return true
  const angle = cannon.angle * Math.PI / 180
  const dx = Math.cos(angle) * direction(cannon.id)
  const dy = -Math.sin(angle)
  const along = clamp(px * dx + py * dy, 0, 16)
  return (px - along * dx) ** 2 + (py - along * dy) ** 2 <= 2.2 ** 2
}
