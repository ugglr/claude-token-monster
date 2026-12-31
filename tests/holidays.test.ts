import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { outfitOn, seasonOn } from '../hooks/holidays'
import { createScene, OUTFITS as WARDROBES, paint, step } from '../hooks/paint'
import type { Outfit, Season } from '../hooks/paint'
import { pane, run, text } from './harness'

const OUTFITS = Object.keys(WARDROBES) as Outfit[]
const MONSTERS = ['cookie', 'slime', 'ghost', 'gremlin', 'crab']

// Noon on a local day.
const noon = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12)

const drawn = (outfit: Outfit | null, { monster = 'slime', rank = 1, width = 56, height = 40, percent = 0, season = 'summer' as Season } = {}) => {
  const s = createScene({ monster, color: 'blue' })

  s.rank = rank
  s.outfit = outfit
  s.season = season
  s.belly = { percent, tokens: 0, window: 200_000, ate: 0, fedAt: 0, burpAt: null, known: true, compactAt: null, fill: percent }
  for (let i = 0; i < 40; i++) step(s, width, height)
  s.hour = 12

  return paint(s, width, height)
}

test('each special day has its clothes, by the local date, and an ordinary day has none', () => {
  expect(outfitOn(noon(2026, 12, 31))).toBe('newYear')
  expect(outfitOn(noon(2027, 1, 1))).toBe('newYear')
  expect(outfitOn(noon(2027, 1, 2))).toBeNull()
  expect(outfitOn(noon(2027, 10, 31))).toBe('halloween')
  expect(outfitOn(noon(2028, 12, 23))).toBeNull()
  expect(outfitOn(new Date(2027, 11, 24, 0, 0))).toBe('christmas')
  expect(outfitOn(new Date(2027, 11, 26, 23, 59))).toBe('christmas')
  expect(outfitOn(noon(2028, 12, 27))).toBeNull()
})

test('Lunar New Year runs from its eve to the third day, on the official dates', () => {
  // 2027 and 2030 are the years a computed Chinese calendar can get wrong.
  for (const [year, month, day] of [[2027, 2, 6], [2028, 1, 26], [2033, 1, 31], [2040, 2, 12]] as const) {
    expect([-2, -1, 0, 2, 3].map(days => outfitOn(noon(year, month, day + days)))).toEqual([null, 'lunarNewYear', 'lunarNewYear', 'lunarNewYear', null])
  }
  expect([1, 2, 3].map(day => outfitOn(noon(2030, 2, day)))).toEqual([null, 'lunarNewYear', 'lunarNewYear'])
})

test('every monster can wear every outfit, from level 1 and at every pane size', () => {
  for (const monster of MONSTERS) {
    for (const [width, height] of [[16, 12], [40, 40], [64, 44]] as const) {
      const bare = drawn(null, { monster, width, height })

      for (const outfit of OUTFITS) {
        const changed = drawn(outfit, { monster, width, height }).filter((color, i) => color !== bare[i]).length

        expect(changed).toBeGreaterThan(8)
      }
    }
  }
})

test('the days that move, and the days either side', () => {
  const stretch = (year: number, month: number, day: number, days: number) =>
    Array.from({ length: days }, (_, i) => outfitOn(noon(year, month, day + i)))

  expect(stretch(2027, 9, 14, 3)).toEqual([null, 'midAutumn', null])
  expect(stretch(2027, 6, 24, 4)).toEqual([null, 'midsummer', 'midsummer', null])
  expect(stretch(2027, 10, 27, 5)).toEqual([null, 'diwali', 'diwali', null, 'halloween'])
  expect(stretch(2028, 3, 19, 4)).toEqual([null, 'nowruz', 'nowruz', null])
  expect(stretch(2027, 3, 8, 5)).toEqual([null, 'eid', 'eid', 'eid', null])
  expect(stretch(2028, 12, 11, 10)).toEqual([null, ...Array(8).fill('hanukkah'), null])
})

test('where two holidays meet the shorter one wins, and every holiday gets a day every year', () => {
  // Hanukkah 2027 spans Christmas and New Year.
  expect([24, 26, 27, 30, 31].map(day => outfitOn(noon(2027, 12, day)))).toEqual(['christmas', 'christmas', 'hanukkah', 'hanukkah', 'newYear'])
  // Eid 2029 begins on the second day of Lunar New Year.
  expect([13, 14, 16].map(day => outfitOn(noon(2029, 2, day)))).toEqual(['lunarNewYear', 'eid', 'eid'])

  for (let year = 2027; year <= 2040; year++) {
    const worn = new Set(Array.from({ length: 366 }, (_, i) => outfitOn(noon(year, 1, 1 + i))))

    expect(OUTFITS.filter(outfit => !worn.has(outfit))).toEqual([])
  }
})

test("a holiday's hat takes the crown's place for the day; clothes without a hat leave it on", () => {
  const points = (outfit: Outfit | null) => drawn(outfit, { rank: 10 }).filter(color => color === 0xfff8e8).length

  expect(points(null)).toBe(3)
  for (const outfit of OUTFITS) expect(points(outfit)).toBe(WARDROBES[outfit].hat === null ? 3 : 0)
})

test('however full the context, a hat never runs off the top of the pane', () => {
  // The crown's three white points are its top row.
  for (const monster of MONSTERS) {
    for (const [width, height] of [[46, 44], [56, 40], [64, 44]] as const) {
      for (const percent of [0, 50, 75, 89]) {
        const top = drawn(null, { monster, width, height, percent, rank: 10 })

        expect([monster, width, percent, top.filter(color => color === 0xfff8e8).length]).toEqual([monster, width, percent, 3])
      }
    }
  }
})

test('in a short pane the propeller and the halo stay on screen too', () => {
  const crab = { monster: 'crab', width: 40, height: 28, percent: 89 }
  const [plain, haloed] = [drawn(null, { ...crab, rank: 24 }), drawn(null, { ...crab, rank: 25 })]

  // The propeller's blue blade, and the light the halo adds.
  expect(drawn(null, { ...crab, rank: 6 })).toContain(0x5cc8ff)
  expect(haloed.filter((color, i) => i >= 40 * 8 ? false : color !== plain[i]).length).toBeGreaterThan(12)
})

test('at night it chases a firefly in summer only', () => {
  const chased = (season: Season) => {
    const s = createScene({ monster: 'slime', color: 'blue' })

    s.season = season
    s.hour = 23
    for (let i = 0; i < 40; i++) step(s, 56, 40)
    s.antic = { kind: 'chase', at: s.tick - 30, len: 60, seed: 0.3 }

    return paint(s, 56, 40)
  }

  expect(chased('summer')).toContain(0xf4ffc8)
  for (const season of ['winter', 'spring', 'autumn'] as const) expect(chased(season)).not.toContain(0xf4ffc8)
})

test('the seasons: three months each, and each draws its own world', () => {
  expect([12, 1, 2, 3, 5, 6, 8, 9, 11].map(month => seasonOn(noon(2027, month, 15)))).toEqual([
    'winter', 'winter', 'winter', 'spring', 'spring', 'summer', 'summer', 'autumn', 'autumn',
  ])

  const ground = (season: Season) => drawn(null, { season }).at(-1)!
  const isWhite = (color: number) => [16, 8, 0].every(shift => ((color >> shift) & 255) > 180)

  expect(isWhite(ground('winter'))).toBe(true)
  expect(new Set((['winter', 'spring', 'summer', 'autumn'] as const).map(ground)).size).toBe(4)
})

// The world on `now`: what is saved, and every frame the pane is sent.
const world = (on: On, now: Date, stored: Record<string, unknown> = {}) => {
  const saved: Record<string, unknown> = {}
  const frames: string[] = []

  on('store.set', { key: 'holidays' }, (_, e, next) => {
    saved[e.key] = e.value

    return next(e)
  })
  mock.store(on, stored)
  on('env.get', () => ({ value: 'truecolor' }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('ui.close', () => ({ value: {} }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.blit', (_, e) => {
    if ('cells' in e) frames.push(e.cells)

    return { value: {} }
  })

  return { clock: mock.clock(on, { now: now.getTime() }), saved, frames }
}

// Whether a frame sent to the pane has the white fur of the Christmas coat in it.
const isFurry = (frame: string | undefined) => {
  const bytes = Uint8Array.from(atob(frame ?? ''), one => one.charCodeAt(0))

  return new Uint32Array(bytes.buffer).includes(0xf6f4ff)
}

test('on the day the pane shows it dressed up; saved off, it wears the usual', async ($, on) => {
  const { clock, frames } = world(on, noon(2027, 12, 25))

  await $.session.start({ source: 'startup', cwd: '/w', isInteractive: true } as never)
  await pane($, 'terminal')
  await clock.advance(6000)
  expect(isFurry(frames.at(-1))).toBe(true)
  await run($, 'holidays off')
  await clock.advance(1000)
  expect(isFurry(frames.at(-1))).toBe(false)
})

test('a choice of off saved earlier holds in a new session', async ($, on) => {
  const { clock, frames } = world(on, noon(2027, 12, 25), { holidays: false })

  await $.session.start({ source: 'startup', cwd: '/w', isInteractive: true } as never)
  await pane($, 'terminal')
  await clock.advance(6000)
  expect(frames.length).toBeGreaterThan(0)
  expect(isFurry(frames.at(-1))).toBe(false)
})

test('outside the terminal the text monster wears a hat too, and none on an ordinary day', async ($, on) => {
  const { clock } = world(on, noon(2027, 12, 25))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true } as never)
  await clock.advance(6000)
  const ui = await pane($, 'desktop')

  expect(await ui.find(text(/\/__\\o/))).toBeDefined()
  await run($, 'holidays off')
  expect(await ui.find(text(/\/__\\o/))).toBeUndefined()
})

test('on Eid the text monster has nothing on its head', async ($, on) => {
  const { clock } = world(on, noon(2027, 3, 9))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true } as never)
  await clock.advance(6000)
  const ui = await pane($, 'desktop')

  expect(await ui.find(text(/\.-\.  \.-\./))).toBeDefined()
  expect(await ui.find(text(/\(  \*/))).toBeUndefined()
})

test('left open past midnight, it dresses up', async ($, on) => {
  const { clock, frames } = world(on, new Date(2027, 11, 23, 23, 59, 30))

  await $.session.start({ source: 'startup', cwd: '/w', isInteractive: true } as never)
  await pane($, 'terminal')
  await clock.advance(6000)
  expect(isFurry(frames.at(-1))).toBe(false)
  await clock.advance(90_000)
  expect(isFurry(frames.at(-1))).toBe(true)
})

test('holidays off is saved and turns the clothes off; on brings them back; a wrong word gets the usage', async ($, on) => {
  const { saved } = world(on, noon(2027, 12, 25))

  await pane($, 'terminal')
  expect((await run($, 'holidays off')).text).toBe('Holidays off. Me wear the usual.')
  expect(saved).toEqual({ holidays: false })
  expect((await run($, 'holidays')).text).toBe('Holidays on. Me dress up on special days.')
  expect(saved).toEqual({ holidays: true })
  expect((await run($, 'holidays maybe')).text).toBe('Usage: /token-monster holidays on|off')
})
