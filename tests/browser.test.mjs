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

async function openGame(t, options, initialSeed) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`) })
  t.after(async () => { await context.close(); assert.deepEqual(errors, []) })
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
  await page.getByRole('button', { name: 'Fire', exact: true }).waitFor()
  return page
}

const button = (page, name) => page.getByRole('button', { name, exact: true })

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
  await page.getByRole('heading', { name: 'Player 1 wins!' }).waitFor()
  assert.equal(await page.locator('#turn-notice > span').count(), 0)
  assert.equal(await page.locator('.scoreboard [aria-current="true"]').count(), 0)
  assert.equal(await page.locator('#turn-label').textContent(), 'Match complete')
  assert.ok(await page.locator('#cannon-turn').isHidden())
  assert.equal(await loadedBackdrop(page), initialBackdrop)
  await button(page, 'Play rematch').click()
  assert.equal(await page.locator('#turn-notice').textContent(), 'Player 2’s turn')
  assert.notEqual(await loadedBackdrop(page), initialBackdrop)
  await nextPlayer(page, 2)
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
  for (const [width, height] of [[1440, 900], [1280, 720], [1024, 600], [661, 960], [610, 520], [390, 844], [320, 568], [844, 390]]) {
    await page.setViewportSize({ width, height })
    const fit = await page.evaluate(() => {
      const rect = id => document.getElementById(id).getBoundingClientRect()
      const turn = rect('turn-label')
      return {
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
    assert.ok(fit.turnFits && fit.scoresFit, `scoreboard clipped at ${width}×${height}`)
    assert.ok(fit.controlsInView, `controls clipped at ${width}×${height}`)
    assert.ok(fit.pageWidth <= width, `horizontal overflow at ${width}×${height}`)
    assert.ok(fit.arenaHeight > 120, `arena collapsed at ${width}×${height}`)
  }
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
  await page.getByRole('dialog').getByRole('button', { name: 'Restart match', exact: true }).click()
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
        await page.getByRole('dialog').getByRole('button', { name: 'Restart match', exact: true }).click()
      }
      const backdrop = await loadedBackdrop(page)
      assert.notEqual(backdrop, previous)
      seen.add(backdrop)
      previous = backdrop
    }
    assert.deepEqual(seen, expected)
  }
})
