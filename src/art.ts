import type { Side } from './game/rules.ts'

type Ink = CanvasRenderingContext2D
type Palette = Record<string, string>

function stamp(ctx: Ink, rows: string[], palette: Palette, x = 0, y = 0) {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const color = palette[row[dx]]
      if (color) { ctx.fillStyle = color; ctx.fillRect(x + dx, y + dy, 1, 1) }
    }
  })
}

export const TEAM = [
  { light: '#c0ffdf', main: '#74dfc4', mid: '#45b5a6', dark: '#2d777e', low: '#254755' },
  { light: '#ffe1b0', main: '#ffa37f', mid: '#ed8069', dark: '#ab5560', low: '#643f52' },
]

const outline = '#2a2136'
const metal = { X: outline, H: '#fff0cd', L: '#cbd1ce', M: '#9fa8ad', D: '#62697a', S: '#454458', A: '#ffd088', B: '#e79b60', C: '#ad6555', R: '#ee856c', P: '#e6b5ce' }
const shellArt = [
  '             XXX', '           XXHHX', '          XHAAAX', '         XHAABAX',
  '        XLHABBX ', '       XHLLHCX  ', '      XHLLLDDX  ', '     XHLLLDDX   ',
  '    XHLLLDDX    ', '   XBMLLDDX     ', '   XABMDDSX     ', '  XBAABDSX      ',
  '  XHBAABX       ', '   XHBCX        ', '    XXX         ',
]

const drillArt = [
  '               XX', '              XHX', '            XXLMX', '           XHLDX ',
  '          XSMDX  ', '         XHLMMX  ', '        XHLDDX   ', '       XSSMMX    ',
  '      XHLLMDX    ', '     XHLLDDX     ', '    XASSSMX      ', '   XAAABDX       ',
  '  XABBBCX        ', '  XHABBCX        ', ' XABHACX         ', '  XABXX          ',
  '   XX            ',
]

const shieldArt = [
  '        XX        ', '      XXHHXX      ', '   XXXHLLMDDXXX   ', ' XXHLLLLLMDDDDDSX ',
  ' XHLLHHHHHMMMMDSX ', ' XHLHLLLLLMMMMDSX ', ' XHLHLLLHLMMMDDSX ', ' XHLHLLHHHMMDDSX  ',
  ' XHLHLLLHLMMDDDSX ', '  XHLHLLLLMMDDDSX ', '  XHLLLHLLMMDDDX  ', '   XHLLLHLMDDDSX  ',
  '   XHLLLLMDDDSX   ', '    XHLLLMDDDSX   ', '     XHLLMDDSX    ', '      XHLMDX      ',
  '       XHDX       ', '        XX        ',
]

const wallArt = [
  '   XXXXXXX XXXXXXX    ', '   XHHAAAX XHAAABX    ', '  XAAABBBX XABBBCX    ',
  '  XABBBCCX XBBCCCX    ', ' XXXXXXXXXXXXXXXXXXX  ', ' XHAAAX XHAAAAX XHABX ',
  ' XABBAX XAABBBX XABCX ', ' XBBBCX XBBBBCX XCCCX ', 'XXXXXXXXXXXXXXXXXXXXXX',
  'XHAAAAAAX XHAAAAABBBBX', 'XAABBBBCX XAABBBBBBBCX', 'XBBBBCCCX XBBBCCCCCCCX',
  'XXXXXXXXXXXXXXXXXXXXXX',
]

const miniShell = ['    XX', '   XHX', '  XHAX', ' XLAX ', 'XLMX  ', 'XBX   ', 'XX    ']
const bombArt = [
  '                a   a ', '              a ab a  ', '                bb  aa', '              aabbba  ',
  '             hh ab  a ', '            khk  a    ', '          kkhk        ', '        kkLLkk        ',
  '       kLLMMkk        ', '       kMMDDkk        ', '     kkRRrrrrkk       ', '   kkHAAArrrrddkk     ',
  '   kHHAARRrrrdddk     ', '  kHHAARRrrrrddddk    ', '  kHAARRrrrrrddddk    ', '  kARRrrrrrrdddddsk   ',
  '  kARrrrrrrddddddsk   ', '  kRrrrrrrddddddssk   ', '   krrrrrddddddssk    ', '   krrrdddddddsssk    ',
  '    kdddddddssssk     ', '     kkddssssskk      ', '       kkkkkkk        ',
]

export function portrait(ctx: Ink, side: Side) {
  const team = TEAM[side]
  const rows = [
    '        xxxx       ', '      xxhlmmxx     ', '    xxhhlllmmmx    ', '   xhhlhlmmmmmdx   ',
    '   xhllhlmmmmmdx   ', '  xhlllhllllmmdxx  ', '  xllhhhhhhhlmdmx  ', ' xdddkkkkkkkkddmdx ',
    ' xdkbbaahaaabkdkdx ', '  xkbaaaabaaakkkx  ', '  xkbwkkabwkkbkkx  ', '  xkbaaaababbkddx  ',
    '   xkbbaaaabkddx   ', '    xkbbbcckkdx    ', '     xkkccckkx     ', '   xxmdkkkkllmxx   ',
    '  xmlhllmdhllmmdx  ', ' xlmhhhlmdhllmmmdx ', ' xllmhllddhllmdmdx ',
  ]
  stamp(ctx, rows, { x: '#1b1a2a', k: '#35303f', h: team.light, l: team.main, m: team.mid, d: team.dark, a: '#f2b889', b: '#d58c72', c: '#a66059', w: '#fff1cf' }, 2, 3)
}

export function icon(ctx: Ink, name: string) {
  ctx.clearRect(0, 0, 24, 24)
  if (name === 'avatar0' || name === 'avatar1') { portrait(ctx, name === 'avatar0' ? 0 : 1); return }
  switch (name) {
    case 'basic': stamp(ctx, shellArt, metal, 4, 4); break
    case 'split':
      stamp(ctx, miniShell, { ...metal, A: '#f5bdcb', B: '#bd7293' }, 3, 8)
      stamp(ctx, miniShell, { ...metal, A: '#ffe6a5', B: '#efa876' }, 10, 2)
      stamp(ctx, miniShell, { ...metal, A: '#ec9eb6', B: '#bf718f' }, 14, 11)
      stamp(ctx, ['  L ', ' L  ', 'L   '], metal, 2, 16)
      stamp(ctx, ['  L ', ' L  ', 'L   '], metal, 9, 18)
      break
    case 'burrow': stamp(ctx, drillArt, { ...metal, H: '#ffe9c6', L: '#e6cace', M: '#b794ad', D: '#786278' }, 3, 3); break
    case 'shield': stamp(ctx, shieldArt, { X: outline, H: '#c3f9e7', L: '#77d7c7', M: '#52a9ac', D: '#397885', S: '#305564' }, 3, 3); break
    case 'wall': stamp(ctx, wallArt, { X: '#493140', H: '#ffd199', A: '#eaa16e', B: '#bf765d', C: '#985650' }, 1, 6); break
    case 'bomb': stamp(ctx, bombArt, { ...metal, k: '#332536', h: '#f9c895', a: '#ffd58b', b: '#fb985d', r: '#f18864', d: '#c15f52', s: '#974453' }); break
    case 'coin': stamp(ctx, ['  XXXX  ', ' XHAAAX ', 'XHAHBBCX', 'XHAHBBCX', 'XHAHBBCX', 'XHAHBBCX', ' XABB CX', '  XXXX  '], { ...metal, X: '#9d673f', H: '#ffe7a0', A: '#fbd17c', B: '#efb363', C: '#ca8a4e' }, 0, 0); break
    default: interfaceIcon(ctx, name)
  }
}

function interfaceIcon(ctx: Ink, name: string) {
  const ink = getComputedStyle(ctx.canvas).color || '#e6deda'
  ctx.fillStyle = ctx.strokeStyle = ink
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const line = (...xy: number[]) => {
    ctx.beginPath()
    ctx.moveTo(xy[0], xy[1])
    for (let i = 2; i < xy.length; i += 2) ctx.lineTo(xy[i], xy[i + 1])
    ctx.stroke()
  }
  const circle = (x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.stroke() }
  switch (name) {
    case 'target':
      circle(12, 12, 7); line(12, 1, 12, 6); line(12, 18, 12, 23); line(1, 12, 6, 12); line(18, 12, 23, 12); ctx.fillRect(10.5, 10.5, 3, 3); break
    case 'angle':
      line(3, 4, 3, 20, 21, 20); line(4, 19, 17, 6); line(10, 19, 9, 15); break
    case 'power':
      ctx.beginPath(); ctx.moveTo(14, 1); ctx.lineTo(4, 14); ctx.lineTo(10, 14); ctx.lineTo(8, 23); ctx.lineTo(20, 9); ctx.lineTo(13, 9); ctx.closePath(); ctx.fill(); break
    case 'arsenal':
      line(3, 13, 3, 19, 21, 19, 21, 13); for (const x of [5, 10, 15]) { ctx.fillRect(x, 7, 3, 8); ctx.fillRect(x + 1, 5, 1, 2) } break
    case 'players':
      circle(8, 8, 3); line(2, 19, 2, 16, 5, 13, 11, 13, 14, 16, 14, 19); line(15, 5, 17, 5, 19, 7, 19, 9, 17, 11); line(17, 14, 20, 14, 22, 17, 22, 19); break
    case 'sound': case 'mute':
      line(3, 9, 7, 9, 12, 5, 12, 19, 7, 15, 3, 15, 3, 9)
      if (name === 'sound') { line(16, 8, 18, 10, 18, 14, 16, 16); line(19, 5, 22, 9, 22, 15, 19, 19) }
      else { line(16, 9, 21, 15); line(21, 9, 16, 15) }
      break
    case 'settings':
      for (const [x, y] of [[5, 8], [12, 15], [19, 9]]) { line(x, 3, x, y - 3); line(x, y + 3, x, 21); ctx.strokeRect(x - 2, y - 2, 4, 4) } break
    case 'book':
      line(2, 5, 6, 4, 10, 5, 12, 7, 14, 5, 18, 4, 22, 5, 22, 19, 18, 18, 14, 19, 12, 21, 10, 19, 6, 18, 2, 19, 2, 5); line(12, 7, 12, 20); break
    case 'expand':
      line(3, 9, 3, 3, 9, 3); line(15, 3, 21, 3, 21, 9); line(21, 15, 21, 21, 15, 21); line(9, 21, 3, 21, 3, 15); break
    case 'wind':
      line(2, 9, 14, 9, 16, 7, 16, 5, 14, 4, 12, 5); line(4, 13, 20, 13, 22, 11, 21, 9); line(2, 17, 13, 17, 15, 19, 14, 21, 12, 21); break
    case 'keyboard':
      ctx.strokeRect(2, 5, 20, 14); for (let x = 5; x < 21; x += 4) { ctx.fillRect(x, 8, 2, 2); ctx.fillRect(x, 12, 2, 2) } ctx.fillRect(8, 16, 8, 1); break
    case 'restart':
      line(4, 4, 4, 10, 10, 10); line(5, 9, 8, 5, 14, 4, 18, 6, 21, 10, 21, 14, 18, 18, 14, 20, 9, 19, 6, 17); break
    case 'trophy':
      line(7, 3, 17, 3, 17, 10, 15, 14, 12, 16, 9, 14, 7, 10, 7, 3); line(7, 5, 3, 5, 3, 9, 7, 12); line(17, 5, 21, 5, 21, 9, 17, 12); line(12, 16, 12, 20); line(7, 21, 17, 21); break
  }
}

const letters: Record<string, string[]> = {
  A: ['01110','11011','11011','11111','11011','11011','11011'],
  C: ['01111','11000','11000','11000','11000','11000','01111'],
  D: ['11110','11011','11011','11011','11011','11011','11110'],
  E: ['11111','11000','11000','11110','11000','11000','11111'],
  L: ['11000','11000','11000','11000','11000','11000','11111'],
  R: ['11110','11011','11011','11110','11100','11010','11011'],
  T: ['11111','01110','00100','00100','00100','00100','00100'],
  U: ['11011','11011','11011','11011','11011','11011','01110'],
}

export function wordmark(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  const title = 'CRATER DUEL'
  canvas.width = 64
  canvas.height = 9
  for (const shadow of [true, false]) {
    let x = 0
    for (const c of title) {
      if (c === ' ') { x += 4; continue }
      const glyph = letters[c]
      glyph.forEach((row, y) => {
        ctx.fillStyle = shadow ? (x < 36 ? '#625663' : '#965340') : x < 36 ? '#fff0da' : '#ff9e70'
        for (let i = 0; i < row.length; i++) if (row[i] === '1') ctx.fillRect(x + i, y + (shadow ? 1 : 0), 1, 1)
      })
      x += 6
    }
  }
}

function box(ctx: Ink, color: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, h)
}

export function drawCannon(ctx: Ink, x: number, feet: number, side: Side, angle: number, recoil: number) {
  const team = TEAM[side]
  const px = Math.round(x)
  const py = Math.round(feet)
  ctx.save()
  ctx.translate(px, py)
  ctx.scale(side === 0 ? 1 : -1, 1)
  // A stepped barrel keeps the muzzle and the collision pivot aligned at every angle.
  const a = angle * Math.PI / 180
  const along = (d: number) => ({ x: Math.round(Math.cos(a) * (d - recoil)), y: Math.round(-Math.sin(a) * (d - recoil)) - 11 })
  for (let d = 2; d <= 17; d += 0.45) {
    const p = along(d)
    const cuff = d > 12.5
    box(ctx, outline, p.x - 2, p.y - 2, cuff ? 6 : 5, cuff ? 6 : 5)
  }
  for (let d = 2; d < 17; d += 0.45) {
    const p = along(d)
    box(ctx, d >= 13 ? team.mid : '#818899', p.x - 1, p.y - 1, 3, 3)
    box(ctx, d >= 13 ? team.light : '#d4d6ce', p.x - 1, p.y - 1, 2, 1)
  }
  const body = [
    '        XXXXXXX        ', '      XXHLLLMMMX       ', '     XHLLLLLMMMDX      ',
    '     XLLLMMLMDDDX      ', '    XXLLLHMDDDDDX      ', '   XHLLLLLLMMMMDDXX    ',
    ' XXXHLLLLLLMMMMMMDXXX  ', 'XLLHHHHHHHLLLLLMMMMMDX ', 'XMMMLLMMMLMMMMMMMDDDDX ',
    ' XDDDDDDDDDDDDDDDDDDX  ', ' XkkXXkkkXXkkkXXkkkX   ', '  XkswkkswkkkswkkkX    ',
    '   XskkksskkksskkX     ', '    XXXXXXXXXXXX       ',
  ]
  stamp(ctx, body, { X: outline, k: '#45404e', s: '#66616b', w: '#989096', H: team.light, L: team.main, M: team.mid, D: team.dark }, -11, -14)
  // Tiny turret port and warm rivets give the two vehicles a readable front.
  box(ctx, '#32404b', 0, -12, 4, 2)
  box(ctx, '#f5cf95', 3, -12, 1, 1)
  box(ctx, '#fff0c3', -7, -6, 2, 1)
  ctx.restore()
}

export function mountArt(root: ParentNode = document) {
  root.querySelectorAll<HTMLCanvasElement>('canvas[data-art]').forEach(canvas => {
    canvas.width = canvas.dataset.art === 'coin' ? 8 : 24
    canvas.height = canvas.width
    icon(canvas.getContext('2d')!, canvas.dataset.art!)
  })
}
