// The tool calls in flight, who waits on the person, and each loop's last failure.
// Plain data: register.tsx tells it what happened and shows what it says.

// Its loop is '' for the main one, else the subagent's id. A call starts, is checked for
// permission, may be asked about, runs once allowed, and ends.
export type Call = { tool: string; label: string; input: Record<string, unknown>; loop: string }
const calls = new Map<string, Call & { state: 'started' | 'asked' | 'ran'; isChecked: boolean }>()
// The last call that failed in each loop: the same one failing again, with no success
// between, makes it fed up.
const failed = new Map<string, string>()

// Whether a dialog's arguments are this call's.
const same = (args: unknown, call: Call) =>
  Object.entries((args ?? {}) as Record<string, unknown>).every(([key, value]) => JSON.stringify(value) === JSON.stringify(call.input[key]))

// A call as fed up counts it: its tool and all its arguments, never its label, kept as
// a short hash rather than the arguments themselves.
const identity = ({ tool, input }: Call) => {
  const { tool_use_id, agentId, consent, ...args } = input
  let h = 5381

  for (const char of `${tool} ${JSON.stringify(args)}`) h = (Math.imul(h, 33) ^ char.codePointAt(0)!) >>> 0

  return h.toString(36)
}

export const start = (id: string, call: Call) => void calls.set(id, { ...call, state: 'started', isChecked: false })

// Its permission is being decided. A call with a bad input fails before this.
export const check = (id: string) => {
  const call = calls.get(id)
  if (call !== undefined) call.isChecked = true
}

// A dialog carries no call id: it goes to the call in flight in its loop, not yet
// asked about, with the same tool and arguments.
export const ask = (tool: string, input: unknown, loop: string) => {
  const found = [...calls.values()].find(call => call.state === 'started' && call.tool === tool && call.loop === loop && same(input, call))

  if (found !== undefined) found.state = 'asked'
}

// It was allowed and is running: nobody waits on the person for it.
export const run = (id: string) => {
  const call = calls.get(id)
  if (call !== undefined) call.state = 'ran'
}

// It ended: true when it failed just as its loop's last failure did. A refusal (checked
// and never run, or a hook's deny) neither counts as a failure nor clears one.
export const end = (id: string, result?: { isError?: boolean; deny?: unknown }) => {
  const call = calls.get(id)
  calls.delete(id)
  if (call === undefined || result === undefined || result.deny !== undefined) return false
  if (call.isChecked && call.state !== 'ran') return false
  if (result.isError !== true) {
    failed.delete(call.loop)
    return false
  }

  const key = identity(call)
  const isAgain = failed.get(call.loop) === key
  failed.set(call.loop, key)

  return isAgain
}

// A loop's turn ended: none of its calls waits any more.
export const endTurn = (loop: string) => {
  for (const call of calls.values()) if (call.loop === loop && call.state === 'asked') call.state = 'started'
}

export const reset = () => {
  calls.clear()
  failed.clear()
}

// What the person is waited on for: the call's label, how many when more than one, or null.
export const waitingFor = () => {
  const asked = [...calls.values()].filter(call => call.state === 'asked')
  return asked.length > 1 ? `${asked.length} calls` : (asked[0]?.label ?? null)
}
