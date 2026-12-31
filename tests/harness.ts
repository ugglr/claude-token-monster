import type { Engine } from 'claude-code/testing'

// What every test file needs to drive the monster: its pane, the command, a tool call.

export const SURFACES = ['terminal', 'desktop'] as const

// The monster's pane as a surface draws it, docked and holding the keyboard.
export const pane = ($: Engine, surface: (typeof SURFACES)[number] = 'desktop', { bodyColumns = 46, bodyRows = 40 } = {}) =>
  $.ui.mount({
    plugin: 'token-monster',
    surface,
    component: 'Pane',
    requestId: 'token-monster',
    props: { title: 'Token Monster', isFocused: true, bodyColumns, placement: 'dock', scroll: { offset: 0, bodyRows }, view: {} },
  })

export const text = (value: string | RegExp) => ({ type: 'Text', text: value })

// `/token-monster <args>`, as typed.
export const run = ($: Engine, args: string) =>
  $.command.run({ command: 'token-monster', args, origin: 'user', presentation: { layout: 'fullscreen', columns: 200 } } as never)

// $.tool.call's overloads are too deep for tsc over a loose argument; one plain signature.
type Caller = { call: (input: Record<string, unknown>) => Promise<unknown> }

export const call = ($: Engine, input: Record<string, unknown>) => ($.tool as unknown as Caller).call(input)

// A main turn that finished normally.
export const done = { answer: '', durationMs: 1, isAborted: false, reason: 'answer' as const }

// Calls a test holds, by command, file or tool: whether a permission dialog opens for
// them, the person's answer, a gate to let them finish, and marks once each is under way.
type Held = { isAsked: boolean; answer: Promise<void>; gate: Promise<void>; reached: () => void; ran: () => void }

const held = new Map<string, Held>()
// Each held call's id, as the engine gave it, by command, file or tool.
export const ids = new Map<string, string>()
// The engine the held calls raise their dialogs on.
let world: Engine

const key = (input: Record<string, unknown>) => String(input.command ?? input.file_path ?? input.tool)

// For the test's own tool.check, where the engine asks the person, before tool.run: a
// held call opens its dialog, if asked, and waits there for the answer.
export const asking = async (e: unknown) => {
  const { tool, input, tool_use_id, agentId } = e as { tool: string; input: Record<string, unknown>; tool_use_id: string; agentId?: string }
  const hold = held.get(key({ tool, ...input }))

  if (hold !== undefined) {
    ids.set(key({ tool, ...input }), tool_use_id)
    if (hold.isAsked) await world.classic.PermissionRequest({ tool_name: tool, tool_input: input, agent_id: agentId } as never)
    hold.reached()
    if (hold.isAsked) await hold.answer
  }

  return { decision: 'allow' as const }
}

// For the test's own tool.call, the tool itself, reached once tool.run passed: a held
// call runs until let go.
export const holding = async (e: unknown) => {
  const hold = held.get(key(e as Record<string, unknown>))

  hold?.ran()
  await hold?.gate
}

const latch = () => {
  let open = () => {}
  const shut = new Promise<void>(resolve => (open = resolve))

  return [shut, open] as const
}

// Starts `input` and holds it, a dialog open for it unless `isAsked` is false; resolves
// to a function that answers yes, lets it finish and waits for that. Its `approve`
// only answers, and resolves with the call running.
export const hold = async ($: Engine, input: Record<string, unknown>, isAsked = true) => {
  const [answer, approve] = latch()
  const [gate, finish] = latch()
  const [reached, there] = latch()
  const [ran, running] = latch()

  world = $
  held.set(key(input), { isAsked, answer, gate, reached: there, ran: running })

  const done = call($, input)

  await reached

  const release = async () => {
    approve()
    finish()
    await done
    held.delete(key(input))
  }

  return Object.assign(release, {
    approve: async () => {
      approve()
      await ran
    },
  })
}
