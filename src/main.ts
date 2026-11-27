import './style.css'
import { icon, mountArt, wordmark } from './art.ts'
import { nextBackdrop } from './backdrops.ts'
import { chooseCpuMove } from './game/cpu.ts'
import { Duel } from './game/duel.ts'
import { ACTIONS, HEIGHT, MAX_WIND, STEP, WIDTH, actionOrder, clamp, direction, playerName, type Action, type GameMode, type Side } from './game/rules.ts'
import { freshTerrainSeed, type WallSite } from './game/terrain.ts'
import { Renderer } from './renderer.ts'
import { Series } from './series.ts'
import { GameSound } from './sound.ts'

function element<T extends HTMLElement = HTMLElement>(id: string) { return document.getElementById(id) as T }
const art = (name: string, classes = '') => `<canvas data-art="${name}" class="${classes}" aria-hidden="true"></canvas>`
const coin = art('coin', 'coin-icon')
const creditText = (n: number) => `${n} credit${n === 1 ? '' : 's'}`
const windText = (wind: number) => wind === 0 ? 'No wind' : `Wind blowing ${wind < 0 ? 'left' : 'right'}, strength ${Math.abs(wind)} of ${MAX_WIND}`
const field = element<HTMLCanvasElement>('field')
const turnNotice = element('turn-notice')
const commitButton = element<HTMLButtonElement>('fire')
const overlayButton = element<HTMLButtonElement>('overlay-action')
const angleInput = element<HTMLInputElement>('angle')
const powerInput = element<HTMLInputElement>('power')
const placement = element<HTMLInputElement>('placement')
const soundSetting = element<HTMLInputElement>('sound-setting')
const shakeSetting = element<HTMLInputElement>('shake-setting')
const cabinet = element('game')
const modeDialog = element<HTMLDialogElement>('mode-dialog')
const dialogs = [...document.querySelectorAll<HTMLDialogElement>('dialog')]
const sound = new GameSound()
const series = { local: new Series('local'), cpu: new Series('cpu') }
let game: Duel
let renderer: Renderer
let chosen: Action = 'basic'
let sites: WallSite[] = []
let siteIndex = 0
let needsPaint = true
let animationTail = 0
let cpuThinkingTime = 0
let cpuReady = false
let last = 0
let accumulator = 0

const nameOf = (side: Side) => playerName(side, game.mode)
const shortName = (side: Side) => game.mode === 'local' ? `P${side + 1}` : nameOf(side)
const turnTitle = () => game.mode === 'cpu' && game.active === 0 ? 'Your turn' : `${nameOf(game.active)}’s turn`

function changeBackdrop() {
  const scene = nextBackdrop()
  const backdrop = element<HTMLImageElement>('backdrop')
  backdrop.style.objectPosition = `${scene.focus}% center`
  backdrop.src = `${import.meta.env.BASE_URL}assets/${scene.file}`
  cabinet.style.setProperty('--scene', `url("${backdrop.src}")`)
  cabinet.style.setProperty('--scene-focus', `${scene.focus}%`)
  field.setAttribute('aria-label', `${scene.name} battlefield`)
}

function readPreference(name: string, fallback: boolean) {
  try {
    const stored = localStorage.getItem(`crater-duel-${name}`)
    return stored === null ? fallback : stored === 'on'
  } catch { return fallback }
}

function storePreference(name: string, value: boolean) {
  try { localStorage.setItem(`crater-duel-${name}`, value ? 'on' : 'off') } catch { /* Preferences are optional. */ }
}

function buildControls() {
  for (const side of [0, 1] as const) {
    element(`player-${side}`).innerHTML = `
      <div class="avatar">${art(`avatar${side}`)}</div>
      <div class="player-details">
        <div class="player-line"><h2 id="player-name-${side}" class="player-name">Player ${side + 1}</h2><span class="wallet" id="wallet-${side}">${coin}<span>1</span></span><span id="shield-${side}" class="shield-status" hidden>Shielded</span></div>
        <div class="hp-line"><div class="hp-track" id="health-${side}" role="meter" aria-label="Player ${side + 1} health" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><i></i></div><span class="hp-readout"><span id="hp-${side}">100</span> <small>HP</small></span></div>
      </div>`
  }
  element('loadout').innerHTML = actionOrder.map((key, i) => {
    const a = ACTIONS[key]
    const price = a.cost ? `${coin}<span class="price-long">${creditText(a.cost)}</span><span class="price-short">${a.cost} cr</span>` : 'Free'
    return `<button type="button" class="action-card" data-action="${key}" aria-pressed="${i === 0}" title="${a.name} · ${a.description}" aria-label="${a.name}, ${a.cost ? creditText(a.cost) : 'free'}. ${a.description}">
      ${art(key, 'action-art')}<span class="action-copy"><span class="action-title">${a.name}</span><span class="price${a.cost ? '' : ' free'}">${price}</span></span></button>`
  }).join('')
  element('help-loadout').innerHTML = actionOrder.map(key => {
    const a = ACTIONS[key]
    return `<div class="help-item">${art(key)}<div><strong>${a.name}</strong><small>${a.cost ? creditText(a.cost) : 'Free'}</small><p>${a.description}</p></div></div>`
  }).join('')
  wordmark(element<HTMLCanvasElement>('wordmark'))
  mountArt()
}

function updateMatchInfo() {
  const score = series[game.mode]
  for (const side of [0, 1] as const) {
    const name = nameOf(side)
    element(`player-name-${side}`).textContent = name
    element(`health-${side}`).setAttribute('aria-label', name === 'You' ? 'Your health' : `${name} health`)
    element(`wins-${side}`).textContent = String(score.wins[side])
  }
  const draws = element('series-draws')
  draws.hidden = score.draws === 0
  draws.textContent = `· ${score.draws} draw${score.draws === 1 ? '' : 's'}`
  const summary = `Series score. ${nameOf(0)} ${score.wins[0]}, ${nameOf(1)} ${score.wins[1]}, draws ${score.draws}.`
  element('series-score').setAttribute('aria-label', summary)
  element('series-score').title = summary
}

function refreshPreferences() {
  const soundButton = element<HTMLButtonElement>('sound')
  const label = sound.enabled ? 'Turn sound off' : 'Turn sound on'
  soundButton.setAttribute('aria-label', label)
  soundButton.setAttribute('aria-pressed', String(sound.enabled))
  soundButton.title = label
  const speaker = soundButton.querySelector('canvas')!
  speaker.dataset.art = sound.enabled ? 'sound' : 'mute'
  icon(speaker.getContext('2d')!, speaker.dataset.art)
  soundSetting.checked = sound.enabled
}

function changeSound(enabled: boolean) {
  sound.enabled = enabled
  storePreference('sound', enabled)
  sound.unlock()
  sound.select()
  refreshPreferences()
}

function meter(input: HTMLInputElement, value: number) {
  input.value = String(value)
  const span = Number(input.max) - Number(input.min)
  input.style.setProperty('--fill', `${span ? 100 * (value - Number(input.min)) / span : 0}%`)
}

function updateAim() {
  meter(angleInput, game.current.angle)
  meter(powerInput, game.current.power)
  angleInput.setAttribute('aria-valuetext', `${game.current.angle} degrees`)
  powerInput.setAttribute('aria-valuetext', `${game.current.power} percent`)
  element('angle-value').textContent = `${game.current.angle}°`
  element('power-value').textContent = `${game.current.power}%`
  needsPaint = true
}

function updateSite() {
  placement.max = String(Math.max(0, sites.length - 1))
  meter(placement, siteIndex)
  const delta = (sites[siteIndex]?.x ?? game.current.x) - game.current.x
  const label = sites.length ? `${Math.abs(delta)} ${delta < 0 ? 'left' : 'right'}` : 'No supported site'
  element('wall-value').textContent = label
  placement.setAttribute('aria-valuetext', label)
  needsPaint = true
}

function select(key: Action, playSound = true, wallX = game.current.x + direction(game.active) * 38) {
  if (game.phase !== 'aiming') return
  chosen = key
  if (key === 'wall') {
    sites = game.wallSites()
    siteIndex = sites.reduce((best, site, i) => Math.abs(site.x - wallX) < Math.abs(sites[best].x - wallX) ? i : best, 0)
    updateSite()
  }
  if (playSound) { sound.unlock(); sound.select() }
  sync()
}

const hints: Record<Action, string> = {
  basic: 'Adjust your aim, then fire.',
  split: 'Three shells spread at the top of the arc.',
  burrow: 'Drills into terrain before bursting.',
  shield: 'Absorb one enemy hit. Deploying ends your turn.',
  wall: 'Choose supported ground near your cannon.',
}

const terrainHints = {
  open: hints.basic,
  ridge: 'A high ridge blocks low shots.',
  shelves: 'The rock shelves can collapse if their supports break.',
}

function turnHint() {
  const action = ACTIONS[chosen].name.toLowerCase()
  if (game.phase === 'flight') return `${nameOf(game.active)} fired ${action}.`
  if (game.phase === 'settling') return 'Letting the battlefield settle.'
  if (game.phase === 'finished') return game.lastReport
  if (game.cpuTurn) return cpuReady ? `CPU selected ${action}.` : 'CPU is choosing a move.'
  return chosen === 'basic' ? game.lastReport || terrainHints[game.terrain.kind] : hints[chosen]
}

function fireButtonLabel(missing: number, invalidWall: boolean) {
  if (game.phase === 'finished') return 'Match over'
  if (game.phase !== 'aiming') return 'Resolving…'
  if (game.cpuTurn) return 'CPU turn'
  if (missing) return `${creditText(missing)} short`
  if (chosen === 'wall') return invalidWall ? 'No legal site' : 'Build wall'
  return chosen === 'shield' ? 'Deploy shield' : 'Fire'
}

function sync() {
  needsPaint = true
  const isAiming = game.phase === 'aiming'
  const canPlay = isAiming && !game.cpuTurn
  const defense = chosen === 'shield' || chosen === 'wall'
  const finished = game.phase === 'finished'
  const action = ACTIONS[chosen]
  const missing = Math.max(0, action.cost - game.current.credits)
  element('game').dataset.side = String(game.active)
  element('turn-label').textContent = finished ? 'Match complete' : turnTitle()
  const pointer = element('cannon-turn')
  pointer.hidden = !isAiming
  if (isAiming) {
    pointer.textContent = shortName(game.active)
    pointer.style.left = `${100 * game.current.x / WIDTH}%`
    pointer.style.top = `${100 * (game.current.y - 32) / HEIGHT}%`
  }
  element('round-number').textContent = String(game.round).padStart(2, '0')
  element('wind-arrow').textContent = game.wind === 0 ? '↔' : game.wind < 0 ? '←' : '→'
  element('wind-label').textContent = game.wind === 0 ? 'No wind' : `Wind ${Math.abs(game.wind)}/${MAX_WIND}`
  element('wind').setAttribute('aria-label', windText(game.wind))
  element('wind').title = windText(game.wind)
  for (const c of game.cannons) {
    element(`player-${c.id}`).setAttribute('aria-current', String(c.id === game.active && !finished))
    const hp = element(`health-${c.id}`)
    hp.querySelector('i')!.style.width = `${c.hp}%`
    hp.setAttribute('aria-valuenow', String(c.hp))
    element(`hp-${c.id}`).textContent = String(c.hp)
    const wallet = element(`wallet-${c.id}`)
    wallet.querySelector('span')!.textContent = String(c.credits)
    wallet.setAttribute('aria-label', creditText(c.credits))
    element(`shield-${c.id}`).hidden = !c.shield
  }
  element('balance').textContent = `${creditText(game.current.credits)} available`
  document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.action === chosen))
    button.disabled = !canPlay
  })
  element('aim-controls').hidden = defense
  element('wall-controls').hidden = chosen !== 'wall'
  element('shield-controls').hidden = chosen !== 'shield'
  angleInput.disabled = powerInput.disabled = !canPlay || defense
  placement.disabled = !canPlay || !sites.length
  element<HTMLButtonElement>('wall-left').disabled = !canPlay || siteIndex <= 0
  element<HTMLButtonElement>('wall-right').disabled = !canPlay || siteIndex >= sites.length - 1
  updateAim()
  element('turn-hint').textContent = turnHint()
  const invalidWall = chosen === 'wall' && !sites.length
  commitButton.disabled = !canPlay || missing > 0 || invalidWall
  const fireLabel = fireButtonLabel(missing, invalidWall)
  element('fire-label').textContent = fireLabel
  commitButton.setAttribute('aria-label', defense && !commitButton.disabled ? `${fireLabel} · ${action.name}` : fireLabel)
  commitButton.title = missing ? `${action.name} costs ${creditText(action.cost)}. You have ${game.current.credits}.` : `${action.name}. ${action.description}`
  const fireIcon = element<HTMLCanvasElement>('fire-symbol')
  icon(fireIcon.getContext('2d')!, defense ? chosen : 'target')
  field.style.cursor = canPlay && chosen === 'wall' ? 'crosshair' : ''
  const overlay = element('stage-overlay')
  const wasHidden = overlay.hidden
  overlay.hidden = !finished
  if (finished && game.outcome) {
    element('overlay-label').textContent = `Round ${game.round} · Final`
    const winner = game.outcome.winner
    element('overlay-title').textContent = winner === 'draw' ? 'It’s a draw!' : nameOf(winner) === 'You' ? 'You win!' : `${nameOf(winner)} wins!`
    const reason = game.outcome.reason === 'round-limit' ? 'Round limit' : winner === 'draw' ? 'Double knockout' : 'Knockout'
    element('overlay-copy').textContent = `${reason} · ${shortName(0)} ${game.cannons[0].hp} HP / ${shortName(1)} ${game.cannons[1].hp} HP`
    if (wasHidden && !dialogs.some(dialog => dialog.open)) overlayButton.focus({ preventScroll: true })
  }
}

function announce(text: string) { element('announcer').textContent = text }

function showTurnNotice() {
  const label = document.createElement('span')
  label.textContent = turnTitle()
  label.addEventListener('animationend', () => label.remove(), { once: true })
  turnNotice.replaceChildren(label)
}

function reset(next: Duel) {
  const firstMatch = !game
  if (!firstMatch) changeBackdrop()
  game = next
  renderer = new Renderer(element('arena-world'), game)
  renderer.shakeEnabled = shakeSetting.checked
  sites = []
  siteIndex = 0
  animationTail = 0
  cpuThinkingTime = 0
  cpuReady = false
  last = performance.now()
  accumulator = 0
  delete cabinet.dataset.startup
  updateMatchInfo()
  select('basic', false)
  renderer.draw(chosen, null, sites)
  showTurnNotice()
  announce(`Round 1. ${windText(game.wind)}. ${turnTitle()}. Both players have 100 HP and 1 credit.`)
  if (!game.cpuTurn) commitButton.focus({ preventScroll: true })
  if (firstMatch) requestAnimationFrame(frame)
}

function commitSelection() {
  if (game.commit(chosen, sites[siteIndex]?.x)) {
    turnNotice.replaceChildren()
    sync()
    announce(`${nameOf(game.active)} used ${ACTIONS[chosen].name}.`)
  }
}

function act() {
  if (game.phase !== 'aiming' || game.cpuTurn) return
  sound.unlock()
  commitSelection()
}

function advanceCpu(elapsed: number) {
  if (!game.cpuTurn || game.phase !== 'aiming') return
  cpuThinkingTime += elapsed
  if (!cpuReady && cpuThinkingTime >= 0.45) {
    const move = chooseCpuMove(game)
    cpuReady = true
    game.aim(move.angle, move.power)
    select(move.action, false, move.wallX)
  }
  if (cpuReady && cpuThinkingTime >= 1.25) commitSelection()
}

function chooseOpponent() {
  element('restart-note').hidden = !game
  element('mode-cancel').hidden = !game
  modeDialog.showModal()
}

function startMode(mode: GameMode) {
  if (!modeDialog.open) return
  const next = game?.mode === mode ? game.restart() : new Duel(freshTerrainSeed(game?.seed), series[mode].nextOpener, mode)
  modeDialog.close()
  reset(next)
}

function rematch() {
  if (game.phase === 'finished') { sound.unlock(); reset(game.rematch()) }
}

function adjust(angle: number, power: number) {
  if (game.cpuTurn || chosen === 'wall' || chosen === 'shield') return
  game.aim(angle, power)
  updateAim()
}

function moveSite(index: number) {
  if (game.cpuTurn || game.phase !== 'aiming' || chosen !== 'wall' || !sites.length) return
  siteIndex = clamp(index, 0, sites.length - 1)
  updateSite()
  sync()
}

function bindAngleSlider() {
  // Horizontal scrubbing sets an absolute angle. A vertical gesture raises or lowers the barrel.
  let drag: { id: number; x: number; y: number; angle: number; axis?: 'x' | 'y' } | null = null
  const applyPointer = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    if (!drag.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= 4) drag.axis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x'
    if (!drag.axis && e.type !== 'pointerup') return
    const rect = angleInput.getBoundingClientRect()
    const fraction = clamp((e.clientX - rect.left - 5) / Math.max(1, rect.width - 10), 0, 1)
    const value = drag.axis === 'y' ? drag.angle - dy / 2 : Number(angleInput.min) + fraction * (Number(angleInput.max) - Number(angleInput.min))
    adjust(value, game.current.power)
  }
  angleInput.addEventListener('pointerdown', e => {
    if (e.button !== 0 || drag || angleInput.disabled) return
    e.preventDefault()
    angleInput.focus({ preventScroll: true })
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, angle: game.current.angle }
    angleInput.setPointerCapture(e.pointerId)
  })
  angleInput.addEventListener('pointermove', applyPointer)
  angleInput.addEventListener('pointerup', e => { applyPointer(e); drag = null })
  angleInput.addEventListener('lostpointercapture', () => { drag = null })
}

function bind() {
  bindAngleSlider()
  document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(b => b.addEventListener('click', () => {
    if (!game.cpuTurn) select(b.dataset.action as Action)
  }))
  angleInput.addEventListener('input', () => adjust(Number(angleInput.value), game.current.power))
  powerInput.addEventListener('input', () => adjust(game.current.angle, Number(powerInput.value)))
  placement.addEventListener('input', () => moveSite(Number(placement.value)))
  element('wall-left').addEventListener('click', () => moveSite(siteIndex - 1))
  element('wall-right').addEventListener('click', () => moveSite(siteIndex + 1))
  field.addEventListener('pointerdown', event => {
    if (game.cpuTurn || game.phase !== 'aiming' || chosen !== 'wall' || !sites.length) return
    const bounds = field.getBoundingClientRect()
    const x = (event.clientX - bounds.left) / bounds.width * WIDTH
    const nearest = sites.reduce((best, site, i) => Math.abs(site.x - x) < Math.abs(sites[best].x - x) ? i : best, 0)
    if (Math.abs(sites[nearest].x - x) <= 7) moveSite(nearest)
  })
  commitButton.addEventListener('click', act)
  overlayButton.addEventListener('click', rematch)
  element('sound').addEventListener('click', () => changeSound(!sound.enabled))
  soundSetting.addEventListener('change', () => changeSound(soundSetting.checked))
  shakeSetting.addEventListener('change', () => {
    renderer.shakeEnabled = shakeSetting.checked
    storePreference('shake', renderer.shakeEnabled)
    needsPaint = true
  })
  for (const name of ['help', 'settings']) {
    element(name).addEventListener('click', () => element<HTMLDialogElement>(`${name}-dialog`).showModal())
  }
  element('restart').addEventListener('click', chooseOpponent)
  element('mode-local').addEventListener('click', () => startMode('local'))
  element('mode-cpu').addEventListener('click', () => startMode('cpu'))
  modeDialog.addEventListener('cancel', event => { if (!game) event.preventDefault() })
  document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog')!.close()))
  for (const dialog of dialogs) dialog.addEventListener('click', e => {
    if (e.target !== dialog || (dialog === modeDialog && !game)) return
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close()
  })
  element('expand').addEventListener('click', toggleFullscreen)
  document.addEventListener('fullscreenchange', fullscreenLabel)
  document.addEventListener('keydown', keyboard)
}

function fullscreenLabel() {
  const expanded = !!document.fullscreenElement || element('game').classList.contains('expanded')
  const button = element<HTMLButtonElement>('expand')
  button.setAttribute('aria-label', expanded ? 'Exit full screen' : 'Enter full screen')
  button.setAttribute('aria-pressed', String(expanded))
  button.title = `${button.getAttribute('aria-label')} (F)`
}

async function toggleFullscreen() {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
  else if (cabinet.classList.contains('expanded')) cabinet.classList.remove('expanded')
  else {
    try { await cabinet.requestFullscreen() } catch { cabinet.classList.add('expanded') }
  }
  fullscreenLabel()
}

function keyboard(e: KeyboardEvent) {
  if (!game || e.metaKey || e.ctrlKey || e.altKey || dialogs.some(d => d.open)) return
  const key = e.key
  if (key.toLowerCase() === 'f') {
    e.preventDefault()
    if (!e.repeat) void toggleFullscreen()
    return
  }
  if (key === 'Enter' && e.repeat) { e.preventDefault(); return }
  if (key === 'Escape' && element('game').classList.contains('expanded')) { void toggleFullscreen(); return }
  if (e.code === 'Space') {
    // Let utility buttons retain their native keyboard activation.
    const target = e.target as HTMLElement
    if (target.closest('.utilities, .game-footer')) return
    e.preventDefault()
    if (e.repeat) return
    if (game.phase === 'finished') rematch()
    else act()
    return
  }
  if (game.phase !== 'aiming' || game.cpuTurn) return
  if (/^[1-5]$/.test(key)) { e.preventDefault(); select(actionOrder[Number(key) - 1]); return }
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return
  e.preventDefault()
  const delta = e.shiftKey ? 5 : 1
  if (chosen === 'wall') {
    if (key === 'ArrowLeft' || key === 'ArrowRight') moveSite(siteIndex + (key === 'ArrowLeft' ? -delta : delta))
  } else {
    adjust(game.current.angle + (key === 'ArrowDown' ? -delta : key === 'ArrowUp' ? delta : 0),
      game.current.power + (key === 'ArrowLeft' ? -delta : key === 'ArrowRight' ? delta : 0))
  }
}

buildControls()
sound.enabled = readPreference('sound', false)
shakeSetting.checked = readPreference('shake', !matchMedia('(prefers-reduced-motion: reduce)').matches)
refreshPreferences()
bind()
changeBackdrop()
chooseOpponent()

function frame(now: number) {
  const elapsed = Math.min(0.1, (now - last) / 1000)
  last = now
  if (document.hidden || dialogs.some(dialog => dialog.open)) {
    accumulator = 0
  } else {
    advanceCpu(elapsed)
    const before = game.phase
    const resolving = before === 'flight' || before === 'settling'
    if (resolving || animationTail > 0 || game.events.length) {
      accumulator += elapsed
      while (accumulator >= STEP) {
        game.step()
        for (const event of game.events.splice(0)) {
          renderer.effect(event)
          sound.event(event)
          animationTail = 1.1
          if (event.type === 'damage' || event.type === 'fall' || event.type === 'break') sync()
        }
        renderer.tick(STEP)
        animationTail = Math.max(0, animationTail - STEP)
        accumulator -= STEP
      }
      needsPaint = true
    } else accumulator = 0
    if (game.phase !== before) {
      if (game.phase === 'aiming' || game.phase === 'finished') {
        chosen = 'basic'
        sites = []
        cpuThinkingTime = 0
        cpuReady = false
      }
      if (game.phase === 'finished' && game.outcome) {
        series[game.mode].record(game.outcome.winner)
        updateMatchInfo()
      }
      sync()
      if (game.phase === 'aiming') {
        showTurnNotice()
        announce(`${game.lastReport} ${turnTitle()}. Round ${game.round}. ${windText(game.wind)}. ${creditText(game.current.credits)} available.`)
      } else if (game.phase === 'finished') {
        announce(`${element('overlay-title').textContent} ${element('overlay-copy').textContent} ${overlayButton.textContent}.`)
      }
    }
    if (needsPaint) { renderer.draw(chosen, sites[siteIndex] ?? null, sites); needsPaint = false }
  }
  requestAnimationFrame(frame)
}
