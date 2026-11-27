import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

let browser
let server
before(async () => {
  server = await preview({ base: '/crater-duel/', logLevel: 'error', preview: { host: '127.0.0.1', port: 0 } })
  browser = await chromium.launch()
})
after(async () => { await browser?.close(); await server?.close() })

async function openMenu(t, options, initialSeed, manualClock = false) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`) })
  t.after(async () => { await context.close(); assert.deepEqual(errors, []) })
  if (manualClock) {
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'))
  }
  if (initialSeed !== undefined) {
    await page.addInitScript(seed => {
      const randomValues = crypto.getRandomValues.bind(crypto)
      crypto.getRandomValues = values => {
        if (values instanceof Uint32Array && values.length === 1) {
          crypto.getRandomValues = randomValues
          values[0] = seed
          return values
        }
        return randomValues(values)
      }
    }, initialSeed)
  }
  await page.goto(new URL('/crater-duel/', server.resolvedUrls.local[0]).href)
  await page.getByRole('dialog', { name: 'Choose your opponent' }).waitFor()
  return page
}

const button = (page, name) => page.getByRole('button', { name, exact: true })

async function openGame(...args) {
  const page = await openMenu(...args)
  await button(page, 'Two players').click()
  return page
}

async function loadedBackdrop(page) {
  return page.locator('#backdrop').evaluate(async image => {
    await image.decode()
    return new URL(image.currentSrc).pathname
  })
}

async function groundOutline(page) {
  return page.locator('#field').evaluate(async canvas => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const { width, height } = canvas
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
    const outline = []
    // Read the continuous solid foreground from below, clear of cannons and aim markers.
    for (let x = 128; x < width - 128; x += 4) {
      let y = height
      while (y > 0 && data[((y - 1) * width + x) * 4 + 3]) y--
      outline.push(y)
    }
    return outline
  })
}

async function waitForKnockoutStage(page, stage) {
  await page.waitForFunction(stage => {
    if (document.getElementById('hp-1').textContent !== '0' || !document.getElementById('stage-overlay').hidden) return false
    const field = document.getElementById('field')
    // The backdrop is a separate layer. Sample the canvas around the right-hand tank.
    const width = field.width / 4
    const { data } = field.getContext('2d').getImageData(field.width - width, 0, width, field.height)
    let fire = 0
    let smoke = 0
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2], alpha = data[i + 3]
      if (alpha === 255 && r > 250 && g > 150 && b < 195) fire++
      if (alpha > 32 && alpha < 255 && Math.max(r, g, b) - Math.min(r, g, b) < 30) smoke++
    }
    return stage === 'blast' ? fire > 150 : smoke > 150 && fire < 40
  }, stage, { timeout: 7000 })
}

async function nextPlayer(page, side) {
  await page.locator('.scoreboard').getByText(`Player ${side}’s turn`, { exact: true }).waitFor({ timeout: 10000 })
  const activeCard = page.locator('.scoreboard [aria-current="true"]')
  assert.equal(await activeCard.count(), 1)
  assert.equal(await activeCard.getByRole('heading').textContent(), `Player ${side}`)
  const pointer = page.locator('#cannon-turn')
  assert.ok(await pointer.isVisible())
  assert.equal(await pointer.textContent(), `P${side}`)
  const field = await page.locator('#field').boundingBox()
  const marker = await pointer.boundingBox()
  assert.ok(marker.y >= field.y && marker.y + marker.height <= field.y + field.height)
  assert.equal(marker.x + marker.width / 2 < field.x + field.width / 2 ? 1 : 2, side)
  assert.ok(await button(page, 'Fire').isEnabled())
  assert.ok(await page.locator('#stage-overlay').isHidden())
}

test('the handoff notice is centered, leaves the field interactive, and fades on its own', async t => {
  const page = await openGame(t, { viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference' })
  const notice = page.locator('#turn-notice > span')
  await button(page, 'Fire').click()
  await page.locator('#turn-notice').getByText('Player 2’s turn', { exact: true }).waitFor({ timeout: 10000 })
  const placement = await notice.evaluate(label => {
    const box = label.getBoundingClientRect()
    const field = document.getElementById('field').getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    return {
      centered: Math.abs(x - (field.left + field.width / 2)) <= 1 && Math.abs(y - (field.top + field.height / 2)) <= 1,
      hitTarget: document.elementFromPoint(x, y)?.id,
    }
  })
  assert.deepEqual(placement, { centered: true, hitTarget: 'field' })
  assert.ok(await button(page, 'Fire').isEnabled())
  await page.keyboard.press('ArrowUp')
  assert.equal(await page.locator('#angle').inputValue(), '46')
  await page.waitForFunction(() => {
    const label = document.querySelector('#turn-notice > span')
    const opacity = label && Number(getComputedStyle(label).opacity)
    return opacity > 0 && opacity < 1
  }, undefined, { timeout: 3000 })
  await notice.waitFor({ state: 'detached', timeout: 3000 })
  await page.keyboard.press('1')
  assert.equal(await notice.count(), 0)
})

test('startup waits for an explicit opponent choice, including on a returning visit', async t => {
  const page = await openMenu(t, { viewport: { width: 1024, height: 768 } }, 42, true)
  await page.evaluate(() => localStorage.setItem('crater-duel-solo', 'on'))
  await page.reload()
  const chooser = page.getByRole('dialog', { name: 'Choose your opponent' })
  await chooser.waitFor()
  await page.keyboard.press('Escape')
  await page.mouse.click(3, 3)
  await page.keyboard.press('ArrowRight')
  await page.clock.runFor(6000)
  assert.ok(await chooser.isVisible())
  assert.ok(await button(page, 'Keep playing').isHidden())
  assert.ok(await button(page, 'Fire').isHidden())
  assert.equal(await page.locator('#turn-notice').textContent(), '')
  await button(page, 'Two players').press('Enter')
  await nextPlayer(page, 1)
  assert.ok(await chooser.isHidden())
  assert.equal(await page.locator('header').getByRole('button', { name: /Two players|Play vs CPU/ }).count(), 0)
})

test('desktop players adjust to the wind, complete a knockout, and rematch on new terrain', async t => {
  const page = await openGame(t, { viewport: { width: 1280, height: 800 } }, 42)
  await nextPlayer(page, 1)
  const start = await page.evaluate(() => performance.timeOrigin)
  const initialTerrain = await groundOutline(page)
  const initialBackdrop = await loadedBackdrop(page)
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight')
  assert.equal(await page.locator('#angle').inputValue(), '30')
  assert.equal(await page.locator('#power').inputValue(), '80')
  const rounds = [
    { power: 80, arrow: '→', wind: 'Wind blowing right, strength 2 of 3' },
    { power: 82, arrow: '↔', wind: 'No wind' },
    { power: 84, arrow: '←', wind: 'Wind blowing left, strength 3 of 3' },
    { power: 80, arrow: '←', wind: 'Wind blowing left, strength 1 of 3' },
  ]
  for (const [i, { power, arrow, wind }] of rounds.entries()) {
    assert.ok(await page.locator('#wind-arrow').isVisible())
    assert.equal(await page.locator('#wind-arrow').textContent(), arrow)
    assert.equal(await page.locator('#wind').getAttribute('aria-label'), wind)
    const previous = Number(await page.locator('#power').inputValue())
    for (let n = 0; n < Math.abs(power - previous); n++) await page.keyboard.press(power > previous ? 'ArrowRight' : 'ArrowLeft')
    await page.keyboard.press('Space')
    if (i === 0) {
      assert.ok(await page.locator('#cannon-turn').isHidden())
      assert.equal(await page.locator('#turn-label').textContent(), 'Player 1’s turn')
    }
    if (i === rounds.length - 1) break
    await nextPlayer(page, 2)
    assert.equal(await page.locator('#arena .impact-marker').count(), 0)
    assert.equal(await page.locator('#wind').getAttribute('aria-label'), wind)
    assert.equal(await page.locator('#hp-1').textContent(), String(100 - (i + 1) * 30))
    // The other player chooses a high lob that exits the field.
    await page.locator('#angle').press('End')
    await page.locator('#power').press('End')
    await button(page, 'Fire').click()
    await nextPlayer(page, 1)
    assert.equal(await page.locator('#angle').inputValue(), '30')
    assert.equal(await page.locator('#power').inputValue(), String(power))
  }
  await waitForKnockoutStage(page, 'blast')
  await waitForKnockoutStage(page, 'smoke')
  await page.getByRole('heading', { name: 'Player 1 wins!' }).waitFor()
  assert.equal(await page.locator('#wins-0').textContent(), '1')
  assert.equal(await page.locator('#turn-notice > span').count(), 0)
  assert.equal(await page.locator('.scoreboard [aria-current="true"]').count(), 0)
  assert.equal(await page.locator('#turn-label').textContent(), 'Match complete')
  assert.ok(await page.locator('#cannon-turn').isHidden())
  assert.equal(await loadedBackdrop(page), initialBackdrop)
  await button(page, 'Play rematch').click()
  assert.equal(await page.locator('#turn-notice').textContent(), 'Player 2’s turn')
  assert.notEqual(await loadedBackdrop(page), initialBackdrop)
  await nextPlayer(page, 2)
  assert.equal(await page.locator('#wins-0').textContent(), '1')
  assert.equal(await page.locator('#round-number').textContent(), '01')
  assert.equal(await page.locator('#hp-1').textContent(), '100')
  assert.equal(await page.evaluate(() => performance.timeOrigin), start)
  assert.notDeepEqual(await groundOutline(page), initialTerrain)
})

test('a double-click buys one split shot and hands off exactly once', async t => {
  const page = await openGame(t, { viewport: { width: 1024, height: 768 } })
  for (let i = 0; i < 2; i++) {
    await button(page, 'Fire').click()
    await nextPlayer(page, i === 0 ? 2 : 1)
  }
  await page.keyboard.press('2')
  await button(page, 'Fire').dblclick()
  await nextPlayer(page, 2)
  assert.equal(await page.locator('#round-number').textContent(), '02')
  assert.equal(await page.locator('#turn-label').textContent(), 'Player 2’s turn')
  assert.equal(await page.locator('#wallet-0').getAttribute('aria-label'), '0 credits')
  assert.equal(await page.locator('#wallet-1').getAttribute('aria-label'), '2 credits')
  assert.ok(await page.locator('#fire').isEnabled())
})

test('touch input adjusts aim, inspects gear and fires only with the separate button', async t => {
  const page = await openGame(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  assert.ok(await page.evaluate(() => navigator.maxTouchPoints > 0))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))
  const angle = page.getByRole('slider', { name: 'Angle', exact: true })
  const angleBox = await angle.boundingBox()
  await angle.tap({ position: { x: Math.round(angleBox.width * 0.74), y: Math.round(angleBox.height / 2) } })
  assert.ok(Number(await angle.inputValue()) > 45)
  const startAngle = Number(await angle.inputValue())
  const touch = await page.context().newCDPSession(page)
  const origin = { x: angleBox.x + angleBox.width / 2, y: angleBox.y + angleBox.height / 2 }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [origin] })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...origin, y: origin.y - 26 }] })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  assert.ok(Number(await angle.inputValue()) > startAngle)
  const range = page.getByRole('slider', { name: 'Power', exact: true })
  const box = await range.boundingBox()
  await range.tap({ position: { x: Math.round(box.width * 0.8), y: Math.round(box.height / 2) } })
  assert.ok(Number(await range.inputValue()) > 65)
  await page.getByRole('button', { name: /^Burrow shot, 3 credits/ }).tap()
  assert.ok(await button(page, '2 credits short').isDisabled())
  assert.equal(await page.locator('#turn-label').textContent(), 'Player 1’s turn')
  await page.getByRole('button', { name: /^Basic shot, free/ }).tap()
  await button(page, 'How to play').tap()
  await page.getByRole('dialog', { name: 'How to play' }).waitFor()
  await button(page, 'Got it').tap()
  await button(page, 'Settings').tap()
  await page.getByRole('switch', { name: 'Screen shake' }).uncheck()
  await button(page, 'Done').tap()
  await button(page, 'Fire').tap()
  await nextPlayer(page, 2)
  assert.equal(await page.locator('#turn-label').textContent(), 'Player 2’s turn')
})

test('the arena, both sliders and Fire fit desktop, split-window and phone viewports', async t => {
  const page = await openGame(t, { viewport: { width: 1280, height: 800 } })
  assert.equal(await button(page, 'Fire').innerText(), 'Fire')
  await page.evaluate(() => document.fonts.ready)
  const groundJoins = await page.locator('#field').evaluate(field => {
    const column = (canvas, x) => canvas.getContext('2d').getImageData(x, 0, 1, canvas.height).data
    return ['left', 'right'].every(side => {
      const edge = document.querySelector(`.terrain-edge.${side}`)
      const ground = column(field, side === 'left' ? 0 : field.width - 1)
      const scenery = column(edge, side === 'left' ? edge.width - 1 : 0)
      return ground.at(-1) === 255 && ground.every((value, i) => value === scenery[i])
    })
  })
  assert.ok(groundJoins, 'scenery must join the terrain at both ends of the arena')
  for (const [width, height] of [[2560, 720], [1440, 900], [1280, 720], [1024, 600], [661, 960], [610, 520], [390, 844], [320, 568], [844, 390], [667, 375]]) {
    await page.setViewportSize({ width, height })
    const fit = await page.evaluate(() => {
      const rect = id => document.getElementById(id).getBoundingClientRect()
      const turn = rect('turn-label')
      const field = document.getElementById('field')
      const play = rect('field')
      const arena = rect('arena')
      const backdrop = rect('backdrop')
      const left = document.querySelector('.terrain-edge.left').getBoundingClientRect()
      const right = document.querySelector('.terrain-edge.right').getBoundingClientRect()
      return {
        backdropFills: Math.abs(backdrop.left - arena.left) < 1 && Math.abs(backdrop.right - arena.right) < 1,
        groundFills: left.left <= arena.left && Math.abs(left.right - play.left) < 1 &&
          Math.abs(right.left - play.right) < 1 && right.right >= arena.right,
        uniformScale: Math.abs(play.width / field.width - play.height / field.height) < 0.001,
        fieldFits: play.left >= arena.left - 1 && play.right <= arena.right + 1 && play.top >= arena.top - 1 && play.bottom <= arena.bottom + 1,
        turnFits: rect('player-0').right <= turn.left && turn.right <= rect('player-1').left,
        scoresFit: [...document.querySelectorAll('.player')].every(card => {
          const bounds = card.getBoundingClientRect()
          return [...card.querySelectorAll('.player-name, .wallet, .hp-readout')].every(item => {
            const r = item.getBoundingClientRect()
            return r.left >= bounds.left && r.right <= bounds.right
          })
        }),
        controlsInView: ['angle', 'power', 'fire'].every(id => {
          const r = rect(id)
          return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && r.width > 25
        }),
        pageWidth: document.documentElement.scrollWidth,
        arenaHeight: rect('arena').height,
      }
    })
    assert.ok(fit.backdropFills && fit.groundFills, `gap in the arena scenery at ${width}×${height}`)
    assert.ok(fit.turnFits && fit.scoresFit, `scoreboard clipped at ${width}×${height}`)
    assert.ok(fit.uniformScale && fit.fieldFits, `distorted or clipped playfield at ${width}×${height}`)
    assert.ok(fit.controlsInView, `controls clipped at ${width}×${height}`)
    assert.ok(fit.pageWidth <= width, `horizontal overflow at ${width}×${height}`)
    assert.ok(fit.arenaHeight > 120, `arena collapsed at ${width}×${height}`)
  }
})

test('a solo match plays its own turns, keeps its series, and lets the CPU open a rematch', async t => {
  const page = await openMenu(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, 42, true)
  await button(page, 'Play vs CPU').tap()
  assert.equal(await page.locator('#player-name-1').textContent(), 'CPU')
  assert.equal(await page.locator('#turn-label').textContent(), 'Your turn')
  await page.locator('#angle').press('End')
  await page.locator('#power').press('End')
  await button(page, 'Fire').tap()
  await page.clock.runFor(1800)
  assert.equal(await page.locator('#turn-label').textContent(), 'CPU’s turn')
  assert.ok(await button(page, 'CPU turn').isDisabled())
  assert.ok(await page.locator('#angle').isDisabled())
  const aim = await page.locator('#angle').inputValue()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('2')
  await page.keyboard.press('Space')
  assert.equal(await page.locator('#angle').inputValue(), aim)
  assert.equal(await page.locator('[aria-pressed="true"][data-action]').getAttribute('data-action'), 'basic')
  await button(page, 'Settings').tap()
  await page.clock.runFor(5000)
  assert.equal(await page.locator('#turn-label').textContent(), 'CPU’s turn')
  await button(page, 'Done').tap()
  await page.clock.runFor(9000)
  assert.ok(await button(page, 'Fire').isEnabled())
  assert.equal(await page.locator('#round-number').textContent(), '02')
  for (let i = 0; i < 11 && await page.locator('#stage-overlay').isHidden(); i++) {
    await button(page, 'Fire').tap()
    await page.clock.runFor(10000)
  }
  assert.ok(await button(page, 'Play rematch').isVisible())
  const totals = await page.locator('#series-score').getAttribute('aria-label')
  assert.match(totals, /You 1, CPU 0, draws 0|You 0, CPU 1, draws 0|You 0, CPU 0, draws 1/)
  await button(page, 'Play rematch').tap()
  assert.equal(await page.locator('#turn-label').textContent(), 'CPU’s turn')
  await page.clock.runFor(9000)
  assert.ok(await button(page, 'Fire').isEnabled())
  await button(page, 'Restart match').tap()
  await button(page, 'Keep playing').tap()
  assert.equal(await page.locator('#player-name-1').textContent(), 'CPU')
  await button(page, 'Restart match').tap()
  await button(page, 'Two players').tap()
  assert.equal(await page.locator('#wins-0').textContent(), '0')
  assert.equal(await page.locator('#wins-1').textContent(), '0')
  await page.reload()
  await page.getByRole('dialog', { name: 'Choose your opponent' }).waitFor()
  await page.clock.runFor(5000)
  await button(page, 'Play vs CPU').tap()
  assert.equal(await page.locator('#series-score').getAttribute('aria-label'), totals)
  assert.equal(await page.locator('#turn-label').textContent(), 'CPU’s turn')
})

test('a draw adds one to the series and an unfinished restart adds nothing', async t => {
  const page = await openGame(t, { viewport: { width: 1024, height: 768 } }, 5, true)
  for (let turn = 0; turn < 24; turn++) {
    if (turn < 2) {
      await page.locator('#angle').press('End')
      await page.locator('#power').press('End')
    }
    await button(page, 'Fire').click()
    await page.clock.runFor(2300)
  }
  assert.ok(await page.getByRole('heading', { name: 'It’s a draw!' }).isVisible())
  assert.equal(await page.locator('#series-draws').textContent(), '· 1 draw')
  await button(page, 'Play rematch').click()
  await button(page, 'Fire').click()
  await button(page, 'Restart match').click()
  await button(page, 'Two players').click()
  assert.equal(await page.locator('#series-score').getAttribute('aria-label'), 'Series score. Player 1 0, Player 2 0, draws 1.')
})

test('full screen toggles and Restart Match regenerates a fresh landscape', async t => {
  const page = await openGame(t, { viewport: { width: 1000, height: 700 } })
  assert.equal(await page.locator('#arena #expand').count(), 0)
  const enter = page.getByRole('navigation', { name: 'Game options' }).getByRole('button', { name: 'Enter full screen', exact: true })
  assert.equal(await enter.innerText(), '')
  assert.ok(await enter.locator('canvas').isVisible())
  await enter.click()
  assert.equal(await button(page, 'Exit full screen').innerText(), '')
  assert.ok(await page.evaluate(() => !!document.fullscreenElement || document.querySelector('main').classList.contains('expanded')))
  await page.keyboard.press('f')
  await button(page, 'Enter full screen').waitFor()
  const before = await groundOutline(page)
  await button(page, 'Restart match').click()
  await button(page, 'Two players').click()
  assert.equal(await page.locator('#turn-notice').textContent(), 'Player 1’s turn')
  await nextPlayer(page, 1)
  assert.notDeepEqual(await groundOutline(page), before)
  assert.equal(await page.locator('#round-number').textContent(), '01')
  assert.equal(await page.locator('#hp-0').textContent(), '100')
})

test('each rotation loads every backdrop and consecutive matches have different scenery', async t => {
  const page = await openGame(t, { viewport: { width: 390, height: 844 } })
  const expected = new Set([
    '/crater-duel/assets/copper-canyon.jpg',
    '/crater-duel/assets/aurora-fjord.webp',
    '/crater-duel/assets/ember-caldera.webp',
    '/crater-duel/assets/sporewood-basin.webp',
  ])
  let previous
  for (let rotation = 0; rotation < 2; rotation++) {
    const seen = new Set()
    for (let match = 0; match < expected.size; match++) {
      if (previous) {
        await button(page, 'Restart match').click()
        await button(page, 'Two players').click()
      }
      const backdrop = await loadedBackdrop(page)
      assert.notEqual(backdrop, previous)
      seen.add(backdrop)
      previous = backdrop
    }
    assert.deepEqual(seen, expected)
  }
})
