import type { GameMode, Side } from './game/rules.ts'

export class Series {
  wins: [number, number] = [0, 0]
  draws = 0
  private readonly key: string

  constructor(mode: GameMode) {
    this.key = `crater-duel-series-${mode}`
    try {
      const saved = JSON.parse(sessionStorage.getItem(this.key) ?? 'null')
      if (Array.isArray(saved) && saved.length === 3 && saved.every(n => Number.isSafeInteger(n) && n >= 0)) {
        this.wins = [saved[0], saved[1]]
        this.draws = saved[2]
      }
    } catch { /* The score still works for the current page. */ }
  }

  get nextOpener(): Side {
    return (this.wins[0] + this.wins[1] + this.draws) % 2 === 0 ? 0 : 1
  }

  record(winner: Side | 'draw') {
    if (winner === 'draw') this.draws++
    else this.wins[winner]++
    try { sessionStorage.setItem(this.key, JSON.stringify([...this.wins, this.draws])) } catch { /* The in-memory score is sufficient. */ }
  }
}
