import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { outfitOn } from '../hooks/holidays'
import { createScene, paint, step } from '../hooks/paint'
import type { Outfit } from '../hooks/paint'
import { pane, run } from './harness'

const OUTFITS: Outfit[] = ['newYear', 'lunarNewYear', 'halloween', 'christmas']

// Noon on a local day.
const noon = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12)

const drawn = (outfit: Outfit | null, { monster = 'slime', rank = 1, width = 56, height = 40 } = {}) => {
  const s = createScene({ monster, color: 'blue' })

  s.rank = rank
  s.outfit = outfit
  for (let i = 0; i < 40; i++) step(s, width, height)
  s.hour = 12

  return paint(s, width, height)
}

test('each special day has its clothes, by the local date, and an ordinary day has none', () => {
  expect(outfitOn(noon(2026, 12, 31))).toBe('newYear')
  expect(outfitOn(noon(2027, 1, 1))).toBe('newYear')
  expect(outfitOn(noon(2027, 1, 2))).toBeNull()
  expect(outfitOn(noon(2027, 10, 31))).toBe('halloween')
  expect(outfitOn(noon(2027, 12, 23))).toBeNull()
  expect(outfitOn(new Date(2027, 11, 24, 0, 0))).toBe('christmas')
  expect(outfitOn(new Date(2027, 11, 26, 23, 59))).toBe('christmas')
  expect(outfitOn(noon(2027, 12, 27))).toBeNull()
})

test('Lunar New Year runs from its eve to the third day, on the official dates', () => {
  // 2027 and 2030 are the years a computed Chinese calendar can get wrong.
  for (const [year, month, day] of [[2027, 2, 6], [2028, 1, 26], [2030, 2, 3], [2040, 2, 12]] as const) {
    expect([-2, -1, 0, 2, 3].map(days => outfitOn(noon(year, month, day + days)))).toEqual([null, 'lunarNewYear', 'lunarNewYear', 'lunarNewYear', null])
  }
})

test('every monster can wear every outfit, from level 1 and at every pane size', () => {
  for (const monster of ['cookie', 'slime', 'ghost', 'gremlin', 'crab']) {
    for (const [width, height] of [[16, 12], [40, 40], [64, 44]] as const) {
      const bare = drawn(null, { monster, width, height })

      for (const outfit of OUTFITS) {
        const changed = drawn(outfit, { monster, width, height }).filter((color, i) => color !== bare[i]).length

        expect(changed).toBeGreaterThan(8)
      }
    }
  }
})

test("a holiday's hat takes the crown's place for the day", () => {
  const points = (outfit: Outfit | null) => drawn(outfit, { rank: 10 }).filter(color => color === 0xfff8e8).length

  expect(points(null)).toBe(3)
  for (const outfit of OUTFITS) expect(points(outfit)).toBe(0)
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
