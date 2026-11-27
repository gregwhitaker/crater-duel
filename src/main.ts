import './style.css'
import { icon, mountArt, wordmark } from './art.ts'
import { nextBackdrop } from './backdrops.ts'
import { Duel } from './game/duel.ts'
import { ACTIONS, HEIGHT, MAX_WIND, STEP, WIDTH, actionOrder, clamp, direction, playerName, type Action } from './game/rules.ts'
import { freshTerrainSeed, type WallSite } from './game/terrain.ts'
import { Renderer } from './renderer.ts'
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
const dialogs = [...document.querySelectorAll<HTMLDialogElement>('dialog')]
const sound = new GameSound()
let game = new Duel(freshTerrainSeed())
let renderer = prepareArena(game)
let chosen: Action = 'basic'
let sites: WallSite[] = []
let siteIndex = 0
let needsPaint = true
let animationTail = 0

function prepareArena(match: Duel) {
  const scene = nextBackdrop()
  const backdrop = element<HTMLImageElement>('backdrop')
  backdrop.style.objectPosition = `${scene.focus}% center`
  backdrop.src = `${import.meta.env.BASE_URL}assets/${scene.file}`
  field.setAttribute('aria-label', `${scene.name} battlefield`)
  return new Renderer(field, match)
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
  shakeSetting.checked = renderer.shakeEnabled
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

function select(key: Action, playSound = true) {
  if (game.phase !== 'aiming') return
  chosen = key
  if (key === 'wall') {
    sites = game.wallSites()
    const preferred = game.current.x + direction(game.active) * 38
    siteIndex = sites.reduce((best, site, i) => Math.abs(site.x - preferred) < Math.abs(sites[best].x - preferred) ? i : best, 0)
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

function sync() {
  needsPaint = true
  const isAiming = game.phase === 'aiming'
  const defense = chosen === 'shield' || chosen === 'wall'
  const finished = game.phase === 'finished'
  const p = playerName(game.active)
  const action = ACTIONS[chosen]
  const missing = Math.max(0, action.cost - game.current.credits)
  element('game').dataset.side = String(game.active)
  element('turn-label').textContent = finished ? 'Match complete' : `${p}’s turn`
  const pointer = element('cannon-turn')
  pointer.hidden = !isAiming
  if (isAiming) {
    pointer.textContent = `P${game.active + 1}`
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
    button.disabled = !isAiming
  })
  element('aim-controls').hidden = defense
  element('wall-controls').hidden = chosen !== 'wall'
  element('shield-controls').hidden = chosen !== 'shield'
  angleInput.disabled = powerInput.disabled = !isAiming || defense
  placement.disabled = !isAiming || !sites.length
  element<HTMLButtonElement>('wall-left').disabled = !isAiming || siteIndex <= 0
  element<HTMLButtonElement>('wall-right').disabled = !isAiming || siteIndex >= sites.length - 1
  updateAim()
  const aimHint = chosen === 'basic' && game.lastReport ? game.lastReport : hints[chosen]
  const hint = isAiming ? aimHint : finished ? game.lastReport : game.phase === 'flight' ? `${p} fired ${action.name.toLowerCase()}.` : 'Letting the battlefield settle.'
  element('turn-hint').textContent = hint
  const invalidWall = chosen === 'wall' && !sites.length
  commitButton.disabled = !isAiming || missing > 0 || invalidWall
  const fireLabel = !isAiming ? (finished ? 'Match over' : 'Resolving…') : missing ? `${creditText(missing)} short` : invalidWall ? 'No legal site' : chosen === 'wall' ? 'Build wall' : chosen === 'shield' ? 'Deploy shield' : 'Fire'
  element('fire-label').textContent = fireLabel
  commitButton.setAttribute('aria-label', defense && !commitButton.disabled ? `${fireLabel} · ${action.name}` : fireLabel)
  commitButton.title = missing ? `${action.name} costs ${creditText(action.cost)}. You have ${game.current.credits}.` : `${action.name}. ${action.description}`
  const fireIcon = element<HTMLCanvasElement>('fire-symbol')
  icon(fireIcon.getContext('2d')!, defense ? chosen : 'target')
  field.style.cursor = isAiming && chosen === 'wall' ? 'crosshair' : ''
  const overlay = element('stage-overlay')
  const wasHidden = overlay.hidden
  overlay.hidden = !finished
  if (finished && game.outcome) {
    element('overlay-label').textContent = `Round ${game.round} · Final`
    const winner = game.outcome.winner
    element('overlay-title').textContent = winner === 'draw' ? 'It’s a draw!' : `${playerName(winner)} wins!`
    const reason = game.outcome.reason === 'round-limit' ? 'Round limit' : winner === 'draw' ? 'Double knockout' : 'Knockout'
    element('overlay-copy').textContent = `${reason} · P1 ${game.cannons[0].hp} HP / P2 ${game.cannons[1].hp} HP`
    if (wasHidden && !dialogs.some(dialog => dialog.open)) overlayButton.focus({ preventScroll: true })
  }
}

function announce(text: string) { element('announcer').textContent = text }

function showTurnNotice() {
  const label = document.createElement('span')
  label.textContent = `${playerName(game.active)}’s turn`
  label.addEventListener('animationend', () => label.remove(), { once: true })
  turnNotice.replaceChildren(label)
}

function reset(next: Duel) {
  const shake = renderer.shakeEnabled
  game = next
  renderer = prepareArena(game)
  renderer.shakeEnabled = shake
  sites = []
  siteIndex = 0
  animationTail = 0
  select('basic', false)
  showTurnNotice()
  announce(`Round 1. ${windText(game.wind)}. ${playerName(game.active)} opens. Both players have 100 HP and 1 credit.`)
  commitButton.focus({ preventScroll: true })
}

function act() {
  if (game.phase !== 'aiming') return
  sound.unlock()
  if (game.commit(chosen, sites[siteIndex]?.x)) {
    turnNotice.replaceChildren()
    sync()
    announce(`${playerName(game.active)} used ${ACTIONS[chosen].name}.`)
  }
}

function rematch() {
  if (game.phase === 'finished') { sound.unlock(); reset(game.rematch()) }
}

function adjust(angle: number, power: number) {
  if (chosen === 'wall' || chosen === 'shield') return
  game.aim(angle, power)
  updateAim()
}

function moveSite(index: number) {
  if (game.phase !== 'aiming' || chosen !== 'wall' || !sites.length) return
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
  document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(b => b.addEventListener('click', () => select(b.dataset.action as Action)))
  angleInput.addEventListener('input', () => adjust(Number(angleInput.value), game.current.power))
  powerInput.addEventListener('input', () => adjust(game.current.angle, Number(powerInput.value)))
  placement.addEventListener('input', () => moveSite(Number(placement.value)))
  element('wall-left').addEventListener('click', () => moveSite(siteIndex - 1))
  element('wall-right').addEventListener('click', () => moveSite(siteIndex + 1))
  field.addEventListener('pointerdown', event => {
    if (game.phase !== 'aiming' || chosen !== 'wall' || !sites.length) return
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
  for (const name of ['help', 'settings', 'restart']) {
    element(name).addEventListener('click', () => element<HTMLDialogElement>(`${name}-dialog`).showModal())
  }
  document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog')!.close()))
  for (const dialog of dialogs) dialog.addEventListener('click', e => {
    if (e.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close()
  })
  element('confirm-restart').addEventListener('click', () => {
    element<HTMLDialogElement>('restart-dialog').close()
    reset(game.restart())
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
  const cabinet = element('game')
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
  else if (cabinet.classList.contains('expanded')) cabinet.classList.remove('expanded')
  else {
    try { await cabinet.requestFullscreen() } catch { cabinet.classList.add('expanded') }
  }
  fullscreenLabel()
}

function keyboard(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || dialogs.some(d => d.open)) return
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
  if (game.phase !== 'aiming') return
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
renderer.shakeEnabled = readPreference('shake', !matchMedia('(prefers-reduced-motion: reduce)').matches)
refreshPreferences()
bind()
sync()
showTurnNotice()
renderer.draw(chosen, null, sites)

let last = performance.now()
let accumulator = 0
function frame(now: number) {
  const elapsed = Math.min(0.1, (now - last) / 1000)
  last = now
  if (document.hidden || dialogs.some(dialog => dialog.open)) {
    accumulator = 0
  } else {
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
      if (game.phase === 'aiming' || game.phase === 'finished') { chosen = 'basic'; sites = [] }
      sync()
      if (game.phase === 'aiming') {
        showTurnNotice()
        announce(`${game.lastReport} ${playerName(game.active)}’s turn. Round ${game.round}. ${windText(game.wind)}. ${creditText(game.current.credits)} available.`)
      } else if (game.phase === 'finished') {
        announce(`${element('overlay-title').textContent} ${element('overlay-copy').textContent} ${overlayButton.textContent}.`)
      }
    }
    if (needsPaint) { renderer.draw(chosen, sites[siteIndex] ?? null, sites); needsPaint = false }
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
