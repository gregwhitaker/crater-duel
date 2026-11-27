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

async function openGame(t, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`) })
  t.after(async () => { await context.close(); assert.deepEqual(errors, []) })
  await page.goto(new URL('/crater-duel/', server.resolvedUrls.local[0]).href)
  await page.getByRole('button', { name: 'Fire shot · Basic shot', exact: true }).waitFor()
  return page
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
async function nextPlayer(page, side) {
  await page.getByText(`Player ${side}’s turn`, { exact: true }).waitFor({ timeout: 10000 })
  assert.ok(await button(page, 'Fire shot · Basic shot').isEnabled())
  assert.ok(await page.locator('#stage-overlay').isHidden())
}

test('desktop players complete a knockout, then rematch on the same page with a new opener', async t => {
  const page = await openGame(t, { viewport: { width: 1280, height: 800 } })
  const start = await page.evaluate(() => performance.timeOrigin)
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight')
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight')
  assert.equal(await page.locator('#angle').inputValue(), '30')
  assert.equal(await page.locator('#power').inputValue(), '82')
  for (let shot = 1; shot <= 4; shot++) {
    await page.keyboard.press('Space')
    if (shot === 4) break
    await nextPlayer(page, 2)
    assert.equal(await page.locator('#hp-1').textContent(), String(100 - shot * 30))
    // The other player chooses a high lob that exits the field.
    await page.locator('#angle').press('End')
    await page.locator('#power').press('End')
    await button(page, 'Fire shot · Basic shot').click()
    await nextPlayer(page, 1)
    assert.equal(await page.locator('#angle').inputValue(), '30')
    assert.equal(await page.locator('#power').inputValue(), '82')
  }
  await page.getByRole('heading', { name: 'Player 1 wins!' }).waitFor()
  await button(page, 'Play rematch').click()
  assert.equal(await page.locator('#turn-label').textContent(), 'Player 2’s turn')
  assert.equal(await page.locator('#round-number').textContent(), '01')
  assert.equal(await page.locator('#hp-1').textContent(), '100')
  assert.equal(await page.evaluate(() => performance.timeOrigin), start)
})

test('a double-click buys one split shot and hands off exactly once', async t => {
  const page = await openGame(t, { viewport: { width: 1024, height: 768 } })
  for (let i = 0; i < 2; i++) {
    await button(page, 'Fire shot · Basic shot').click()
    await nextPlayer(page, i === 0 ? 2 : 1)
  }
  await page.keyboard.press('2')
  await button(page, 'Fire shot · Split shot').dblclick()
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
  await button(page, 'Fire shot · Basic shot').tap()
  await nextPlayer(page, 2)
  assert.equal(await page.locator('#turn-label').textContent(), 'Player 2’s turn')
})

test('the arena, both sliders and Fire fit desktop, split-window and phone viewports', async t => {
  const page = await openGame(t, { viewport: { width: 1280, height: 800 } })
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [[1440, 900], [1280, 720], [1024, 600], [661, 960], [610, 520], [390, 844], [320, 568], [844, 390]]) {
    await page.setViewportSize({ width, height })
    const fit = await page.evaluate(() => {
      const rect = id => document.getElementById(id).getBoundingClientRect()
      return {
        controlsInView: ['angle', 'power', 'fire'].every(id => {
          const r = rect(id)
          return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && r.width > 25
        }),
        pageWidth: document.documentElement.scrollWidth,
        arenaHeight: rect('arena').height,
      }
    })
    assert.ok(fit.controlsInView, `controls clipped at ${width}×${height}`)
    assert.ok(fit.pageWidth <= width, `horizontal overflow at ${width}×${height}`)
    assert.ok(fit.arenaHeight > 120, `arena collapsed at ${width}×${height}`)
  }
})

test('full screen toggles and Restart Match regenerates a fresh landscape', async t => {
  const page = await openGame(t, { viewport: { width: 1000, height: 700 } })
  assert.equal(await page.locator('#arena #expand').count(), 0)
  await page.getByRole('navigation', { name: 'Game options' }).getByRole('button', { name: 'Enter full screen', exact: true }).click()
  await button(page, 'Exit full screen').waitFor()
  assert.ok(await page.evaluate(() => !!document.fullscreenElement || document.querySelector('main').classList.contains('expanded')))
  await page.keyboard.press('f')
  await button(page, 'Enter full screen').waitFor()
  const terrain = () => page.locator('#field').evaluate(canvas => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    const heights = []
    for (let x = 170; x < 420; x += 5) {
      let y = 0
      while (y < canvas.height && !data[(y * canvas.width + x) * 4 + 3]) y++
      heights.push(y)
    }
    return heights
  })
  const before = await terrain()
  await button(page, 'Restart match').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restart match', exact: true }).click()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.notDeepEqual(await terrain(), before)
  assert.equal(await page.locator('#round-number').textContent(), '01')
  assert.equal(await page.locator('#hp-0').textContent(), '100')
})
