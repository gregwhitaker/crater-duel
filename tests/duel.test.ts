import test from 'node:test'
import assert from 'node:assert/strict'
import { Duel } from '../src/game/duel.ts'
import { chooseCpuMove } from '../src/game/cpu.ts'
import { seededRandom } from '../src/game/terrain.ts'
import { DEFAULT_SEED, DESTRUCTION_DURATION, HEIGHT, LAST_ROUND, MAX_WIND, STARTING_RIDGE, STEP, WIDTH, type Action, type Side } from '../src/game/rules.ts'

function resolve(game: Duel) {
  let ticks = 0
  while (game.phase === 'flight' || game.phase === 'settling') {
    game.step()
    assert.ok(++ticks < 900, 'A committed action must finish within 7.5 simulated seconds')
  }
  return ticks
}

function miss(game: Duel) {
  game.aim(85, 100)
  assert.ok(game.commit('basic'))
  resolve(game)
}

function savedCredits(opener: Side, rounds = 2) {
  const game = new Duel(DEFAULT_SEED, opener)
  for (let i = 0; i < rounds * 2; i++) miss(game)
  game.events.length = 0
  return game
}

test('a seed reproduces the terrain and starting positions regardless of the opener', () => {
  const a = new Duel()
  const b = new Duel(DEFAULT_SEED, 1)
  assert.deepEqual(a.terrain.cells, b.terrain.cells)
  const newMap = new Duel(42)
  const otherOpener = new Duel(42, 1)
  assert.deepEqual(newMap.terrain.cells, otherOpener.terrain.cells)
  assert.deepEqual(newMap.cannons, otherOpener.cannons)
  const altered = a.terrain.originalSurface.filter((y, x) => Math.abs(y - newMap.terrain.originalSurface[x]) > 5)
  assert.ok(altered.length > WIDTH / 4, 'a fresh seed must change the hills, not just surface noise')
  assert.notEqual(newMap.cannons[0].x, WIDTH - 1 - newMap.cannons[1].x)
  assert.notEqual(newMap.cannons[0].y, newMap.cannons[1].y)
  assert.deepEqual(a.cannons.map(c => [c.hp, c.credits, c.y]), [[100, 1, STARTING_RIDGE], [100, 1, STARTING_RIDGE]])
  assert.equal(b.active, 1)
})

test('either side can start higher, with flat ledges and open air over the valley', () => {
  const heightDifferences: number[] = []
  for (const seed of [0, 1, 2, 3, 42, DEFAULT_SEED, 0xffffffff]) {
    const game = new Duel(seed)
    const [left, right] = game.cannons
    heightDifferences.push(left.y - right.y)
    for (const cannon of game.cannons) {
      for (let x = cannon.x - 10; x <= cannon.x + 10; x++) assert.equal(game.terrain.surface(x), cannon.y)
    }
    for (let x = left.x; x <= right.x; x++) {
      const grade = left.y + (right.y - left.y) * (x - left.x) / (right.x - left.x)
      assert.ok(game.terrain.originalSurface[x] >= grade - 4)
    }
  }
  assert.ok(Math.min(...heightDifferences) < 0 && Math.max(...heightDifferences) > 0)
})

test('rolling valleys can have one broad knoll or two low hills', () => {
  for (const [seed, hills] of [[2, [[0.25, 0.56, 0.76]]], [3, [[0.16, 0.32, 0.49], [0.57, 0.73, 0.88]]]] as const) {
    const game = new Duel(seed)
    const [left, right] = game.cannons
    const surfaceAt = (t: number) => game.terrain.surface(left.x + 27 + (right.x - left.x - 54) * t)
    for (const [before, crest, after] of hills) {
      const floor = Math.min(surfaceAt(before), surfaceAt(after))
      for (const t of [crest - 0.025, crest, crest + 0.025]) assert.ok(surfaceAt(t) < floor - 9)
    }
  }
})

test('both turns share one wind and every new round gets a different seeded wind', () => {
  function play(opener: Side) {
    const game = new Duel(42, opener)
    const winds = []
    for (let round = 1; round <= LAST_ROUND; round++) {
      assert.equal(game.round, round)
      const wind = game.wind
      winds.push(wind)
      assert.ok(Number.isInteger(wind) && Math.abs(wind) <= MAX_WIND)
      miss(game)
      assert.equal(game.wind, wind)
      miss(game)
      if (round < LAST_ROUND) assert.notEqual(game.wind, wind)
      else assert.equal(game.wind, wind)
    }
    return winds
  }
  const winds = play(0)
  assert.deepEqual(winds, play(1))
  assert.ok(winds.includes(0) && Math.min(...winds) < 0 && Math.max(...winds) > 0)
})

test('wind pushes airborne shells in the same world direction for either shooter', () => {
  for (const side of [0, 1] as const) {
    for (const strength of [-MAX_WIND, 0, MAX_WIND]) {
      const game = new Duel(DEFAULT_SEED, side)
      game.wind = strength
      game.commit('basic')
      const { x, vx } = game.shells[0]
      for (let i = 0; i < 120; i++) game.step()
      const drift = game.shells[0].x - (x + vx)
      if (strength === 0) assert.ok(Math.abs(drift) < 1e-8)
      else assert.ok(drift * Math.sign(strength) > 3)
      assert.ok(Math.abs(drift - game.windAcceleration / 2) < 1e-8)
    }
  }
})

test('identical shots give identical impact, damage, settling and terrain across frame cadences', () => {
  function replay(cadence: number[]) {
    const game = new Duel()
    game.aim(30, 82)
    game.commit('basic')
    let frame = 0
    let remainder = 0
    while (game.phase !== 'aiming') {
      remainder += cadence[frame++ % cadence.length]
      while (remainder >= STEP) { game.step(); remainder -= STEP }
      assert.ok(frame < 800)
    }
    return { events: game.events, cannons: game.cannons, terrain: game.terrain.cells }
  }
  const first = replay([1 / 60])
  assert.equal(first.cannons[1].hp, 70)
  assert.ok(first.events.some(e => e.type === 'burst'))
  assert.ok(first.events.every(e => e.type !== 'destroy'))
  assert.deepEqual(first, replay([1 / 30, 1 / 144, 1 / 52]))
})

test('a second click cannot spend or fire twice, and unaffordable actions spend nothing', () => {
  const game = new Duel()
  assert.equal(game.commit('split'), false)
  assert.equal(game.current.credits, 1)
  miss(game)
  assert.equal(game.phase, 'aiming')
  assert.equal(game.active, 1)
  miss(game)
  assert.equal(game.round, 2)
  assert.deepEqual(game.cannons.map(c => c.credits), [2, 2])
  game.aim(35, 62)
  assert.ok(game.commit('split'))
  assert.equal(game.commit('split'), false)
  assert.equal(game.commit('basic'), false)
  assert.equal(game.shells.length, 1)
  assert.equal(game.phase, 'flight')
  assert.equal(game.current.credits, 0)
  game.aim(10, 10)
  assert.equal(game.current.angle, 35)
  resolve(game)
  assert.equal(game.active, 1)
  assert.equal(game.cannons[1].credits, 2)
  assert.equal(game.events.filter(e => e.type === 'split').length, 1)
  assert.equal(game.events.filter(e => e.type === 'burst').length, 3)
  assert.equal(game.phase, 'aiming')
  assert.equal(game.current.angle, 85)
  miss(game)
  assert.deepEqual([game.current.angle, game.current.power, game.current.credits], [35, 62, 1])
})

test('an off-screen shot and a timed-out projectile both hand control over', () => {
  const game = new Duel()
  miss(game)
  assert.equal(game.phase, 'aiming')
  assert.equal(game.active, 1)
  assert.match(game.lastReport, /missed/)
  game.commit('basic')
  game.shells[0].age = 5
  resolve(game)
  assert.equal(game.active, 0)
  assert.equal(game.round, 2)
  assert.match(game.lastReport, /missed/)
})

test('high lobs travel through the additional airspace and return to the terrain', () => {
  const game = new Duel()
  game.aim(60, 75)
  game.commit('basic')
  let apex = STARTING_RIDGE
  let ticks = 0
  while (game.phase === 'flight') {
    apex = Math.min(apex, game.shells[0].y)
    game.step()
    assert.ok(++ticks < 900)
  }
  assert.ok(apex >= 0 && apex < STARTING_RIDGE - 125)
  assert.ok(game.events.some(e => e.type === 'burst'))
})

test('a high-speed shell hits a one-cell wall between consecutive positions', () => {
  const game = new Duel()
  for (let y = 50; y < 140; y++) game.terrain.cells[y * WIDTH + 100] = 2
  game.commit('basic')
  Object.assign(game.shells[0], { x: 99.3, y: 72, vx: 265, vy: 0 })
  assert.equal(game.terrain.solid(99.3, 72), false)
  assert.equal(game.terrain.solid(99.3 + 265 * STEP, 72), false)
  game.step()
  const hit = game.events.find(e => e.type === 'burst')!
  assert.ok(hit.x >= 100 && hit.x < 101)
  assert.equal(game.terrain.solid(100, 72), false)
  assert.equal(game.commit('basic'), false)
})

test('walls need supported nearby ground, exclude both cannons and end the turn', () => {
  const game = savedCredits(0, 1)
  for (const x of [game.current.x, game.cannons[1].x, game.current.x + 73, -100, NaN]) {
    assert.equal(game.commit('wall', x), false)
  }
  const x = game.current.x + 32
  const missing = (HEIGHT - 1) * WIDTH + x
  const column = game.terrain.cells.slice()
  for (let i = x; i <= missing; i += WIDTH) game.terrain.cells[i] = 0
  assert.equal(game.commit('wall', x), false)
  assert.equal(game.current.credits, 2)
  game.terrain.cells.set(column)
  const site = game.terrain.wallSite(x, game.current, game.cannons)!
  assert.ok(game.commit('wall', x))
  assert.ok(game.terrain.solid(x, site.top))
  assert.equal(game.commit('basic'), false)
  assert.equal(game.current.credits, 0)
  resolve(game)
  assert.equal(game.active, 1)
  assert.equal(game.events.some(e => e.type === 'fire'), false)
  for (let dx = -5; dx <= 5; dx++) {
    const ground = game.terrain.surface(x + dx)
    for (let y = ground; y < HEIGHT; y++) assert.ok(game.terrain.solid(x + dx, y))
  }
  // Sever the entire base of the wall. The remaining cap must not float.
  game.terrain.carve(x, site.top + 24, 20)
  assert.ok(game.terrain.solid(x, site.top))
  game.terrain.releaseUnsupported()
  assert.equal(game.terrain.solid(x, site.top), false)
})

function attack(defense: 'wall' | 'shield' | null, shot: Action) {
  const game = savedCredits(1)
  if (defense === null) miss(game)
  else {
    assert.ok(game.commit(defense, game.current.x - 28))
    resolve(game)
  }
  game.events.length = 0
  game.aim(30, 83)
  assert.ok(game.commit(shot))
  resolve(game)
  return game
}

test('an opponent’s wall stops a direct shot and gives a burrow shot a tactical use', () => {
  const open = attack(null, 'basic')
  const covered = attack('wall', 'basic')
  const drilled = attack('wall', 'burrow')
  assert.equal(open.cannons[1].hp, 70)
  assert.equal(covered.cannons[1].hp, 100)
  assert.equal(covered.cannons[1].y, STARTING_RIDGE)
  const entry = drilled.events.find(e => e.type === 'drill')!
  const burst = drilled.events.find(e => e.type === 'burst')!
  assert.ok(burst.x > entry.x + 15)
  assert.ok(burst.y > entry.y)
  assert.ok(drilled.cannons[1].y > covered.cannons[1].y + 10)
  assert.ok(drilled.events.some(e => e.type === 'fall' && e.side === 1))
  assert.ok(drilled.cannons[1].hp < covered.cannons[1].hp)
})

test('a shield cancels one enemy hit, preserves the crater and allows fall damage', () => {
  const unshielded = attack(null, 'burrow')
  const shielded = attack('shield', 'burrow')
  assert.deepEqual(shielded.terrain.cells, unshielded.terrain.cells)
  assert.equal(shielded.cannons[1].y, unshielded.cannons[1].y)
  assert.equal(shielded.events.filter(e => e.type === 'break').length, 1)
  assert.equal(shielded.events.filter(e => e.type === 'damage' && e.side === 1).length, 0)
  assert.ok(shielded.events.some(e => e.type === 'fall'))
  assert.ok(shielded.cannons[1].hp < 100)
  assert.ok(shielded.cannons[1].hp > unshielded.cannons[1].hp)
  assert.equal(shielded.cannons[1].shield, false)
})

test('a shield expires at its owner’s next turn or on the first damaging fragment', () => {
  const game = savedCredits(0, 1)
  game.commit('shield')
  resolve(game)
  assert.equal(game.cannons[0].shield, true)
  miss(game)
  assert.equal(game.cannons[0].shield, false)
  const group = savedCredits(1)
  group.commit('shield')
  resolve(group)
  group.commit('split')
  Object.assign(group.shells[0], { x: group.cannons[1].x - 11, y: group.cannons[1].y - 5, vx: 200, vy: 0, kind: 'fragment' })
  group.shells.push({ ...group.shells[0] })
  resolve(group)
  assert.equal(group.events.filter(e => e.type === 'break').length, 1)
  assert.ok(group.events.some(e => e.type === 'damage' && e.side === 1))
})

test('self-damage is possible and a small drop is harmless', () => {
  const game = new Duel()
  game.aim(85, 10)
  game.commit('basic')
  resolve(game)
  assert.ok(game.cannons[0].hp < 100)
  assert.equal(game.cannons[1].hp, 100)
  const settling = new Duel()
  const c = settling.cannons[0]
  const start = c.y
  for (let y = start; y < start + 7; y++) settling.terrain.cells.fill(0, y * WIDTH + c.x - 12, y * WIDTH + c.x + 13)
  miss(settling)
  assert.equal(c.y, start + 7)
  assert.equal(c.hp, 100)
})

test('lethal fragments trigger one destruction at the hull', () => {
  const game = new Duel()
  const target = game.cannons[1]
  target.hp = 10
  game.commit('basic')
  const fragment = game.shells[0]
  Object.assign(fragment, { kind: 'fragment', x: target.x, y: target.y - 5, vx: 0, vy: 0 })
  game.shells.push({ ...fragment })
  game.step()
  const destroyed = game.events.filter(e => e.type === 'destroy')
  assert.deepEqual(destroyed.map(e => [e.side, e.x, e.y]), [[target.id, target.x, target.y - 7]])
  assert.equal(target.hp, 0)
  assert.ok(resolve(game) * STEP >= DESTRUCTION_DURATION)
  assert.deepEqual(game.outcome, { reason: 'knockout', winner: 0 })
})

test('falling out of the arena causes a knockout and simultaneous losses draw', () => {
  for (const both of [false, true]) {
    const game = new Duel()
    const falling = both ? game.cannons : [game.cannons[1]]
    for (const c of falling) {
      for (let y = c.y; y < HEIGHT; y++) game.terrain.cells.fill(0, y * WIDTH + c.x - 12, y * WIDTH + c.x + 13)
    }
    game.aim(85, 100)
    game.commit('basic')
    for (let tick = 0; tick < 900 && falling.some(c => c.hp > 0); tick++) game.step()
    assert.deepEqual(game.events.filter(e => e.type === 'destroy').map(e => e.side), falling.map(c => c.id))
    assert.ok(resolve(game) * STEP >= DESTRUCTION_DURATION)
    assert.equal(game.phase, 'finished')
    assert.deepEqual(game.outcome, { reason: 'knockout', winner: both ? 'draw' : 0 })
    assert.equal(game.commit('basic'), false)
  }
})

test('a 12-round match uses both final turns, compares HP and alternates the rematch opener', () => {
  for (const tied of [false, true]) {
    const game = new Duel()
    let turns = 0
    while (game.phase !== 'finished') {
      if (turns === 0 && !tied) { game.aim(85, 10); game.commit('basic'); resolve(game) }
      else miss(game)
      turns++
      assert.ok(turns <= 24)
    }
    assert.equal(turns, 24)
    assert.equal(game.round, 12)
    assert.deepEqual(game.outcome, { reason: 'round-limit', winner: tied ? 'draw' : 1 })
    assert.ok(game.events.every(e => e.type !== 'destroy'))
    const next = game.rematch()
    assert.equal(next.active, 1)
    assert.equal(next.phase, 'aiming')
    assert.equal(next.round, 1)
    assert.deepEqual(next.cannons.map(c => [c.hp, c.credits, c.angle, c.power]), [[100, 1, 45, 65], [100, 1, 45, 65]])
    assert.notDeepEqual(next.terrain.originalSurface, game.terrain.originalSurface)
    assert.deepEqual(next.terrain.cells, new Duel(next.seed).terrain.cells)
    assert.equal(next.rematch().active, 0)
  }
})

test('a repeated random seed still gives restarts and rematches distinct valleys', t => {
  const roll = 0xffffffff
  t.mock.method(crypto, 'getRandomValues', (values: Uint32Array) => { values[0] = roll; return values })
  const first = new Duel(roll, 1)
  const restarted = first.restart()
  const rematched = restarted.rematch()
  assert.equal(restarted.opener, first.opener)
  assert.equal(rematched.opener, 0)
  for (const [before, after] of [[first, restarted], [restarted, rematched]]) {
    assert.notEqual(after.terrain.kind, before.terrain.kind)
    const delta = after.terrain.originalSurface.map((height, x) => height - before.terrain.originalSurface[x])
    assert.ok(Math.max(...delta) - Math.min(...delta) > 20, 'the slopes must visibly change shape')
    for (const cannon of after.cannons) assert.equal(cannon.y, after.terrain.support(cannon.x, 0))
    assert.deepEqual(after.terrain.cells, new Duel(after.seed).terrain.cells)
  }
})

test('a central ridge intercepts a low shot and a higher arc can clear it', () => {
  function fire(angle: number, power: number) {
    const game = new Duel(4)
    game.aim(angle, power)
    game.commit('basic')
    resolve(game)
    return game
  }
  const low = fire(30, 80)
  assert.equal(low.terrain.kind, 'ridge')
  assert.ok(low.lastImpacts[0]!.x < WIDTH / 2)
  assert.equal(low.cannons[1].hp, 100)
  const high = fire(40, 77)
  assert.equal(high.cannons[1].hp, 70)
})

test('a burrow shot can break the shelf support and drop the opposing cannon', () => {
  const game = new Duel(5)
  const target = game.cannons[1]
  const start = target.y
  assert.equal(game.terrain.kind, 'shelves')
  assert.equal(game.terrain.support(target.x, 0), start)
  assert.ok(game.terrain.solid(target.x, start + 23))
  game.current.credits = 3
  game.aim(28, 70)
  assert.ok(game.commit('burrow'))
  resolve(game)
  assert.equal(game.terrain.solid(target.x, start + 23), false)
  assert.ok(target.y - start > 35)
  assert.ok(game.events.some(e => e.type === 'fall' && e.side === 1))
  assert.equal(game.cannons[0].y, game.terrain.starts[0].y)
})

test('the CPU can recall each side’s last landing through defensive turns', () => {
  const game = new Duel(42)
  game.commit('basic')
  resolve(game)
  const first = game.lastImpacts[0]
  assert.ok(first)
  game.commit('basic')
  resolve(game)
  assert.ok(game.lastImpacts[1])
  assert.equal(game.lastImpacts[0], first)
  assert.ok(game.commit('shield'))
  resolve(game)
  assert.equal(game.lastImpacts[0], first)
  game.events.length = 0
  assert.ok(game.commit('split'))
  resolve(game)
  const bursts = game.events.filter(e => e.type === 'burst')
  assert.ok(bursts.length > 1)
  const last = bursts.at(-1)!
  assert.deepEqual(game.lastImpacts[1], { x: last.x, y: last.y })
  miss(game)
  assert.equal(game.lastImpacts[0], null)
  assert.ok(game.lastImpacts[1])
  assert.deepEqual(game.rematch().lastImpacts, [null, null])
})

test('CPU plans legal moves against the current field without spending credits during planning', () => {
  const random = seededRandom(7741)
  const actions = new Set<Action>()
  for (let seed = 0; seed < 18; seed++) {
    const game = new Duel(seed, 1, 'cpu')
    assert.equal(game.cpuTurn, true)
    let turns = 0
    while (game.phase !== 'finished') {
      const before = { ...game.current }
      const revision = game.terrain.revision
      const move = chooseCpuMove(game, random)
      assert.deepEqual(game.current, before)
      assert.equal(game.terrain.revision, revision)
      game.aim(move.angle, move.power)
      assert.ok(game.commit(move.action, move.wallX))
      actions.add(move.action)
      resolve(game)
      assert.ok(++turns <= 24)
    }
    assert.equal(game.restart().mode, 'cpu')
    assert.equal(game.rematch().cpuTurn, false)
  }
  assert.deepEqual([...actions].sort(), ['basic', 'burrow', 'shield', 'split', 'wall'])
})
