import { expect, mock, test } from 'claude-code/testing'

import * as calls from '../hooks/calls'
import { choke, createScene, fedUp, lively, paint, step, wait } from '../hooks/paint'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { asking, call, done, hold, holding, pane, text } from './harness'

// The four signals: it calls you, its cache goes cold, it chokes, it is fed up.

// Whether missing.ts turned up.
let found = false
// The prompt cache as the engine reports it just now.
let promptCache: { isWarm: boolean; ttl: '5m' | '1h'; expiresAt?: number; recacheTokens?: number } | undefined

// Holds back what $.session.usage() answers until it resolves.
let usageGate: Promise<void> | undefined

const engine = (on: On) => {
  promptCache = undefined
  usageGate = undefined
  on('classic.PermissionRequest', () => ({}))
  on('classic.SessionStart', () => ({}))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.usage', async () => {
    await usageGate

    return { value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], promptCache } } as never
  })
  on('ui.blit', () => ({ value: {} }))
  on('agent.list', () => ({ value: [] }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  // A `refused` command is refused at the permission step (the dialog or a rule), so it
  // never runs.
  on('tool.check', async (_, e) => {
    const answer = await asking(e)

    return String((e.input as { command?: string }).command).startsWith('refused') ? ({ decision: 'deny', reason: "touch in '/x' needs approval" } as never) : answer
  })
  // huge.json is 25k tokens; missing.ts fails until it is `found`; a hook denies a
  // `blocked` command.
  on('tool.call', async (_, e) => {
    const args = e as unknown as Record<string, unknown>

    await holding(e)

    if (String(args.command).startsWith('blocked')) return { deny: 'a hook said no' } as never

    return { result: {}, text: 'x'.repeat(String(args.file_path).endsWith('huge.json') ? 100_000 : 400), isError: args.file_path === 'missing.ts' && !found } as never
  })

  clock = mock.clock(on)

  return clock
}

let clock: ReturnType<typeof mock.clock>

const fed = { percent: 30, fill: 30, tokens: 1, window: 1, ate: 0, fedAt: 0, burpAt: null, known: true, compactAt: null }

test('an approved call stops the wait as it starts to run, long before it finishes', async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')
  const query = await hold($, { tool: 'mcp__lab__query' })

  expect(await ui.find(text('> waiting for you: mcp__lab__query'))).toBeDefined()
  await query.approve()
  expect(await ui.find(text(/waiting/))).toBeUndefined()

  await query()
})

test('waits go by call, not label; with more than one waiting the readout counts them', async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')
  // Two calls with the same label; only the first is asked about.
  const first = await hold($, { tool: 'Bash', command: 'npm run a', description: 'build' })
  const second = await hold($, { tool: 'Bash', command: 'npm run b', description: 'build' }, false)

  await second()
  expect(await ui.find(text('> waiting for you: Bash build'))).toBeDefined()

  const later = await hold($, { tool: 'Read', file_path: 'b.ts' })

  expect(await ui.find(text('> waiting for you: 2 calls'))).toBeDefined()
  await later()
  expect(await ui.find(text('> waiting for you: Bash build'))).toBeDefined()

  await first()
  expect(await ui.find(text(/waiting/))).toBeUndefined()
})

test('a question is a wait from its dialog until it is answered', async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')
  const question = await hold($, { tool: 'AskUserQuestion', questions: [{ question: 'Which?' }] })

  expect(await ui.find(text('> waiting for you: AskUserQuestion'))).toBeDefined()
  // It runs once answered.
  await question.approve()
  expect(await ui.find(text(/waiting/))).toBeUndefined()
  await question()
})

test("a subagent's dialog outlasts the main turn and a prompt, and ends with its own call", async ($, on) => {
  engine(on)
  on('prompt.submit', (_, e) => ({ text: e.text }) as never)
  const ui = await pane($, 'desktop')

  await $.turn.start({ text: 'go', turnId: 't1' })
  const helper = await hold($, { tool: 'Bash', command: 'npm test', agentId: 'a1' })

  await $.turn.complete({ ...done, turnId: 't1' })
  await $.prompt.submit({ text: 'meanwhile' } as never)
  expect(await ui.find(text('> waiting for you: Bash npm test'))).toBeDefined()

  await helper()
  expect(await ui.find(text(/waiting/))).toBeUndefined()
})

test('a few seconds into a wait, it paints at the idle rate', () => {
  const s = createScene({ monster: 'cookie', color: 'blue' })

  s.belly = fed
  for (let i = 0; i < 40; i++) step(s, 46, 40)
  wait(s, true)
  step(s, 46, 40)
  expect(lively(s)).toBe(true)
  for (let i = 0; i < 40; i++) step(s, 46, 40)
  expect(lively(s)).toBe(false)
})

test('calling, it waves both hands, hops, and a ! blinks beside its head, at every size', () => {
  for (const [width, height] of [[16, 12], [46, 40], [64, 44]] as const) {
    const s = createScene({ monster: 'cookie', color: 'blue' })

    s.belly = fed
    for (let i = 0; i < 20; i++) step(s, width, height)
    wait(s, true)

    let shouted = false

    for (let i = 0; i < 20; i++) {
      step(s, width, height)
      shouted ||= paint(s, width, height).includes(0xffe04d)
    }
    expect(shouted).toBe(true)
    expect(s.antic).toBeNull()

    wait(s, false)
    step(s, width, height)
    expect(paint(s, width, height).includes(0xffe04d)).toBe(false)
  }
})

const MINUTE = 60_000

// The engine's figures for a cache expiring `ms` from now.
const cacheFor = (ms: number, tokens = 120_000) => {
  promptCache = { isWarm: true, ttl: ms > 5 * MINUTE ? '1h' : '5m', expiresAt: clock.now() + ms, recacheTokens: tokens }
}

// The engine measures: the context, and the prompt cache moved.
const measure = ($: Engine) =>
  $.session.measure({ context: { tokens: 60_000, window: 200_000, percent: 30 }, rateLimits: [], changed: ['context', 'promptCache'], promptCache } as never)

const cached = async ($: Engine, ms = 5 * MINUTE) => {
  cacheFor(ms)
  await measure($)
}

test('the bowl shows the moment the cache expires, and the readout says what the next prompt re-reads', async ($, on) => {
  const clock = engine(on)
  const ui = await pane($, 'desktop')

  await cached($)
  await clock.advance(5 * MINUTE - 1000)
  expect(await ui.find(text(/cold cache/))).toBeUndefined()

  // No measurement in between: its own timer wakes the readout.
  await clock.advance(2000)
  expect(await ui.find(text('cold cache: next prompt re-reads ~120k uncached'))).toBeDefined()

  await cached($)
  expect(await ui.find(text(/cold cache/))).toBeUndefined()
})

test('a one-hour cache is not cold at 30 minutes, and is at its expiry', async ($, on) => {
  const clock = engine(on)
  const ui = await pane($, 'desktop')

  await cached($, 60 * MINUTE)
  await clock.advance(30 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeUndefined()

  await clock.advance(30 * MINUTE + 1000)
  expect(await ui.find(text(/cold cache/))).toBeDefined()
})

test('an expiry another request moved later does not show the bowl at the old time', async ($, on) => {
  const clock = engine(on)
  const ui = await pane($, 'desktop')

  await cached($)
  // A request with nothing measured: only $.session.usage() knows.
  cacheFor(10 * MINUTE)
  await clock.advance(6 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeUndefined()

  await clock.advance(5 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeDefined()
})

test('with no size to re-read, or no expiry, there is nothing to go cold', async ($, on) => {
  const clock = engine(on)
  const ui = await pane($, 'desktop')

  await cached($)
  await clock.advance(6 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeDefined()

  await cached($)
  promptCache = { isWarm: false, ttl: '5m', expiresAt: clock.now() + MINUTE }
  await measure($)
  await clock.advance(6 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeUndefined()

  await cached($)
  promptCache = { isWarm: false, ttl: '5m', recacheTokens: 5 }
  await measure($)
  await clock.advance(6 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeUndefined()
})

test('a session starting reads the cache it already has', async ($, on) => {
  const clock = engine(on)

  mock.env(on, {})
  mock.store(on)
  on('session.start', () => ({ cwd: '/' }))
  on('command.register', () => ({ value: {} }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: {} }) as never)
  cacheFor(5 * MINUTE)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true } as never)

  const ui = await pane($, 'desktop')

  await clock.advance(6 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeDefined()
})

test('idle and warm, the readout says how long the cache has left, if the line fits', async ($, on) => {
  const clock = engine(on)
  const ui = await pane($, 'desktop')

  await cached($, 57 * MINUTE - 30_000)
  expect(await ui.find(text('fed 0m ago, cache warm 57m'))).toBeDefined()
  await ui.unmount()

  const narrow = await pane($, 'desktop', { bodyColumns: 20 })

  expect(await narrow.find(text('fed 0m ago'))).toBeDefined()
  expect(await narrow.find(text(/cache warm/))).toBeUndefined()
  await narrow.unmount()

  // Cold, the line is the warning.
  await clock.advance(58 * MINUTE)
  expect(await (await pane($, 'desktop')).find(text(/cache warm/))).toBeUndefined()
})

test('/clear and /compact leave nothing cached to go cold', async ($, on) => {
  const clock = engine(on)
  on('session.compact', () => ({ messages: [{ role: 'user', text: 'summary', toolUses: [] }] }))
  const ui = await pane($, 'desktop')

  await cached($)
  await clock.advance(6 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeDefined()
  await $.classic.SessionStart({ source: 'clear' } as never)
  expect(await ui.find(text(/cold cache/))).toBeUndefined()

  await cached($)
  await clock.advance(6 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeDefined()
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'long story', toolUses: [] }] })
  expect(await ui.find(text(/cold cache/))).toBeUndefined()
})

test('a reading that was under way when /clear came does not bring the old cache back', async ($, on) => {
  const clock = engine(on)
  const ui = await pane($, 'desktop')
  let go = () => {}

  usageGate = new Promise<void>(resolve => (go = resolve))
  const reading = cached($)

  await $.classic.SessionStart({ source: 'clear' } as never)
  go()
  await reading
  await clock.advance(6 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeUndefined()
})

test('a background agent working while Claude is idle does not leave it thinking', async ($, on) => {
  const clock = engine(on)
  const ui = await pane($, 'desktop')

  await cached($)
  await $.turn.start({ text: 'dig', turnId: 'a1-turn', agentId: 'a1' })
  expect(await ui.find(text(/thinking/))).toBeUndefined()
  await $.turn.complete({ ...done, turnId: 'a1-turn', agentId: 'a1' })
  await clock.advance(6 * MINUTE)
  expect(await ui.find(text(/cold cache/))).toBeDefined()
})

test('cold, a frosted bowl of leftovers sits beside it, at every size; busy, it is gone', () => {
  for (const [width, height] of [[16, 12], [46, 40], [64, 44]] as const) {
    const s = createScene({ monster: 'crab', color: 'amber' })

    s.belly = fed
    s.at = 10 * 60_000
    s.cache = { expiresAt: 5 * 60_000, tokens: 120_000 }
    for (let i = 0; i < 20; i++) step(s, width, height)
    expect(paint(s, width, height).includes(0x5b8bd6)).toBe(true)

    s.cache.expiresAt = 13 * 60_000
    expect(paint(s, width, height).includes(0x5b8bd6)).toBe(false)

    s.cache.expiresAt = 5 * 60_000
    s.busy = true
    expect(paint(s, width, height).includes(0x5b8bd6)).toBe(false)
  }
})

test('a huge tool result makes it gag, naming the call and pointing at the diet', async ($, on) => {
  const clock = engine(on)
  const ui = await pane($, 'desktop')

  await call($, { tool: 'Read', file_path: 'notes.md' })
  expect(await ui.find(text(/gag/))).toBeUndefined()

  await call($, { tool: 'Read', file_path: 'huge.json' })
  expect(await ui.find(text('*gag* Read huge.json ~25k! d: diet'))).toBeDefined()

  await clock.advance(5000)
  expect(await ui.find(text(/gag/))).toBeUndefined()

  // A subagent's huge result too, with no diet to point at: it lists the main conversation only.
  await call($, { tool: 'Read', file_path: 'huge.json', agentId: 'a1' })
  expect(await ui.find(text('*gag* Read huge.json ~25k!'))).toBeDefined()
  expect(await ui.find(text(/d: diet/))).toBeUndefined()
})

test('gagging, it turns green and coughs, then gets over it', () => {
  const s = createScene({ monster: 'cookie', color: 'blue' })

  s.belly = fed
  for (let i = 0; i < 20; i++) step(s, 46, 40)
  const before = paint(s, 46, 40)

  choke(s)
  for (let i = 0; i < 4; i++) step(s, 46, 40)
  expect(s.bits.some(bit => bit.kind === 'puff')).toBe(true)
  // Its body in colors it never wore before: green-tinged.
  expect(paint(s, 46, 40).filter(color => !before.includes(color)).length).toBeGreaterThan(50)

  for (let i = 0; i < 40; i++) step(s, 46, 40)
  expect(s.bits.some(bit => bit.kind === 'puff')).toBe(false)
})

test('the same call failing twice in a row makes it fed up for a moment', async ($, on) => {
  const clock = engine(on)
  const ui = await pane($, 'desktop')

  // Two different calls failing, or one failing with a success between, is no loop.
  await call($, { tool: 'Read', file_path: 'missing.ts' })
  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  found = true
  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  found = false
  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  expect(await ui.find(text(/failed again/))).toBeUndefined()

  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  expect(await ui.find(text('ugh. Bash missing.ts failed again'))).toBeDefined()

  await clock.advance(5000)
  expect(await ui.find(text(/failed again/))).toBeUndefined()
})

test('fed up, it crosses its arms under a throbbing anger mark, then lets it go', () => {
  for (const [width, height] of [[46, 40], [64, 44]] as const) {
    const s = createScene({ monster: 'gremlin', color: 'blue' })

    s.belly = fed
    for (let i = 0; i < 20; i++) step(s, width, height)
    expect(paint(s, width, height).includes(0xff3b3b)).toBe(false)

    fedUp(s)
    step(s, width, height)
    expect(paint(s, width, height).includes(0xff3b3b)).toBe(true)
    expect(s.antic).toBeNull()

    for (let i = 0; i < 60; i++) step(s, width, height)
    expect(paint(s, width, height).includes(0xff3b3b)).toBe(false)
  }
})

test('a refused call is no failure: refused twice, it is not fed up', async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')

  for (let i = 0; i < 2; i++) await (await hold($, { tool: 'Bash', command: 'refused rm -rf build' }))()
  expect(await ui.find(text(/failed again/))).toBeUndefined()
})

test('a call that errors before the permission check failed; one refused at it neither counts nor clears', () => {
  // An Edit whose text is not in the file never reaches the check.
  const edit = (id: string, isRefused = false) => {
    calls.start(id, { tool: 'Edit', label: 'Edit a.ts', input: { file_path: 'a.ts', old_string: 'gone' }, loop: '' })
    if (isRefused) calls.check(id)

    return calls.end(id, { isError: true })
  }

  calls.reset()
  expect(edit('1')).toBe(false)
  expect(edit('2', true)).toBe(false)
  expect(edit('3')).toBe(true)
})

test('any success between two failures resets it, in its own loop only', async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')

  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  await call($, { tool: 'Read', file_path: 'a.ts' })
  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  expect(await ui.find(text(/failed again/))).toBeUndefined()

  // A subagent failing the same way is its own loop, and its success is not the main loop's.
  await call($, { tool: 'Bash', file_path: 'missing.ts', agentId: 'a1' })
  expect(await ui.find(text(/failed again/))).toBeUndefined()
  await call($, { tool: 'Read', file_path: 'a.ts', agentId: 'a1' })
  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  expect(await ui.find(text('ugh. Bash missing.ts failed again'))).toBeDefined()
})

test('/clear forgets the last failure', async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')

  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  await $.classic.SessionStart({ source: 'clear' } as never)
  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  expect(await ui.find(text(/failed again/))).toBeUndefined()
})

test('a call approved at its dialog and failing, twice, is fed up', async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')

  for (let i = 0; i < 2; i++) await (await hold($, { tool: 'Bash', file_path: 'missing.ts' }))()
  expect(await ui.find(text('ugh. Bash missing.ts failed again'))).toBeDefined()
})

test("a hook's refusal neither counts nor clears the last failure", async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')

  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  await call($, { tool: 'Bash', command: 'blocked rm -rf /' })
  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  expect(await ui.find(text('ugh. Bash missing.ts failed again'))).toBeDefined()
})

test('a failure is the same call by tool and arguments, not by label', async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')

  await call($, { tool: 'Bash', file_path: 'missing.ts', description: 'build', command: 'npm run a' })
  await call($, { tool: 'Bash', file_path: 'missing.ts', description: 'build', command: 'npm run b' })
  await call($, { tool: 'Bash', file_path: 'missing.ts', command: 'cat 😀' })
  await call($, { tool: 'Bash', file_path: 'missing.ts', command: 'cat 😁' })
  expect(await ui.find(text(/failed again/))).toBeUndefined()
})

test('/clear ends every wait', async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')
  const pending = await hold($, { tool: 'Bash', command: 'npm test' })

  await $.classic.SessionStart({ source: 'clear' } as never)
  expect(await ui.find(text(/waiting/))).toBeUndefined()
  await pending()
})

test('resuming another conversation starts its waits, failures and cache over', async ($, on) => {
  engine(on)
  const ui = await pane($, 'desktop')
  const pending = await hold($, { tool: 'Bash', command: 'npm test' })

  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  await cached($)
  await clock.advance(6 * 60_000)
  await $.classic.SessionStart({ source: 'resume' } as never)
  expect(await ui.find(text(/waiting/))).toBeUndefined()
  expect(await ui.find(text(/cold cache/))).toBeUndefined()

  await call($, { tool: 'Bash', file_path: 'missing.ts' })
  expect(await ui.find(text(/failed again/))).toBeUndefined()
  await pending()
})

test('a gag line too long for a narrow readout beside the sprite counts as the two rows it takes', async ($, on) => {
  engine(on)
  await measure($)
  const ui = await pane($, 'terminal', { bodyColumns: 53, bodyRows: 10 })

  expect((await ui.find({ type: 'Raster' }))?.props).toMatchObject({ rows: 6 })
  await call($, { tool: 'Read', file_path: 'src/fixtures/recorded/huge.json' })
  expect((await ui.find({ type: 'Raster' }))?.props).toMatchObject({ rows: 7 })
})
