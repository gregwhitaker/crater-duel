import type { GameEvent } from './game/duel.ts'

export class GameSound {
  enabled = false
  private context?: AudioContext

  unlock() {
    if (!this.enabled || !window.AudioContext) return
    try {
      this.context ??= new AudioContext()
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {})
    } catch { /* The game can run with audio unavailable. */ }
  }

  private tone(from: number, to: number, duration: number, type: OscillatorType, level = 0.045, delay = 0) {
    const ctx = this.context
    if (!this.enabled || !ctx || ctx.state !== 'running') return
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const t = ctx.currentTime + delay
    osc.type = type
    osc.frequency.setValueAtTime(from, t)
    osc.frequency.exponentialRampToValueAtTime(to, t + duration)
    gain.gain.setValueAtTime(0.001, t)
    gain.gain.exponentialRampToValueAtTime(level, t + 0.009)
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t)
    osc.stop(t + duration + 0.01)
    osc.onended = () => { osc.disconnect(); gain.disconnect() }
  }

  select() { this.tone(440, 570, 0.06, 'triangle', 0.035) }
  event(event: GameEvent) {
    if (event.type === 'fire') this.tone(245, 48, 0.24, 'sawtooth')
    if (event.type === 'burst') { this.tone(106, 24, 0.30, 'sawtooth', 0.06); this.tone(172, 40, 0.12, 'triangle') }
    if (event.type === 'split') this.tone(520, 870, 0.14, 'triangle')
    if (event.type === 'drill') this.tone(128, 56, 0.29, 'square', 0.017)
    if (event.type === 'break') { this.tone(990, 225, 0.20, 'square', 0.028); this.tone(1500, 470, 0.22, 'triangle', 0.04, 0.06) }
    if (event.type === 'defense') this.tone(240, 580, 0.24, 'triangle')
    if (event.type === 'fall') this.tone(120, 45, 0.15, 'triangle')
  }
}
