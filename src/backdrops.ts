const backdrops = [
  { name: 'Copper Canyon', file: 'copper-canyon.jpg', focus: 74 },
  { name: 'Aurora Fjord', file: 'aurora-fjord.webp', focus: 64 },
  { name: 'Ember Caldera', file: 'ember-caldera.webp', focus: 68 },
  { name: 'Sporewood Basin', file: 'sporewood-basin.webp', focus: 13 },
]

let remaining = [...backdrops]
let previous: (typeof backdrops)[number] | undefined

export function nextBackdrop() {
  if (!remaining.length) remaining = [...backdrops]
  // Excluding the last scene also keeps two rotations from meeting on the same backdrop.
  const choices = remaining.length > 1 ? remaining.filter(scene => scene !== previous) : remaining
  const next = choices[Math.floor(Math.random() * choices.length)]
  remaining.splice(remaining.indexOf(next), 1)
  previous = next
  return next
}
