/**
 * The built-in web tools belong to the agent preset, so this plugin cannot
 * unregister them. It masks each one per agent while its switch is off, and
 * keeps a guard as a backstop for the registration window.
 *
 * They share the same switch map as provider tools, so the panel needs no
 * special case: `web_search: false` means the model does not see it.
 */

/** The preset's web tools, which this plugin masks rather than registers. */
export const BUILTINS = ['web_search', 'web_fetch']

/**
 * Matching system-prompt sections contributed by `@deepseek-ai/dsh-tool-web`.
 * Since DSH 0.2.3-alpha.2 `dsh-tool-web` checks its own `AgentToolRegistry`
 * rather than `ctx.tools.get()`, so restricting the tool leaves its prompt
 * section behind unless shadowed in the agent's scope.
 */
const BUILTIN_SECTIONS = {
  web_search: { name: 'tool:web_search', orderKey: 'TOOL_WEB_SEARCH', fallbackOrder: 2000 },
  web_fetch: { name: 'tool:web_fetch', orderKey: 'TOOL_WEB_FETCH', fallbackOrder: 2100 },
}

const RETRY_LIMIT = 40

const REASON =
  'This built-in web tool is turned off in dsh-web-hub. '
  + 'Use one of the enabled provider tools instead, or switch it back on under Plugins → dsh-web-hub.'

/** Suppress residual built-in web prompt sections in one agent's scope. */
function suppressPromptSections(agent, deny) {
  let prompt
  try {
    prompt = agent?.ctx?.get?.('systemPrompt') ?? agent?.ctx?.systemPrompt
  } catch {
    return []
  }
  if (typeof prompt?.section !== 'function') return []
  const disposers = []
  for (const toolName of deny) {
    const spec = BUILTIN_SECTIONS[toolName]
    if (spec === undefined) continue
    const order = typeof prompt.getSectionOrder === 'function'
      ? (prompt.getSectionOrder(spec.orderKey) ?? spec.fallbackOrder)
      : spec.fallbackOrder
    try {
      const dispose = prompt.section({
        name: spec.name,
        order,
        interpolate: false,
        text: '',
        replacement: `The ${toolName} tool is no longer available. Its guidance no longer applies.`,
      })
      if (typeof dispose === 'function') disposers.push(dispose)
    } catch {}
  }
  return disposers
}

/** @returns a disposer that lifts the guard and every mask. */
export function applyBuiltinSwitches(ctx, settings) {
  // Built-ins are the opposite default: on unless the user switched one off, so
  // installing this plugin never removes a tool that already worked.
  const enabled = (name) => settings.tools()[name] !== false
  const denied = () => BUILTINS.filter((name) => !enabled(name))

  const stopGuard = ctx.tools.guard((exec) => (denied().includes(exec.name) ? REASON : undefined))
  const agents = new Map()

  const clearRecord = (record) => {
    record.stopRetry?.()
    record.stopRetry = undefined
    if (record.release !== undefined) {
      try {
        record.release()
      } catch {}
      record.release = undefined
    }
    for (const dispose of record.releasePrompts) {
      try {
        dispose()
      } catch {}
    }
    record.releasePrompts = []
  }

  /** Release the previous mask and apply the one the current switches describe. */
  const reconcile = (agent, record) => {
    if (agents.get(agent) !== record) return true

    clearRecord(record)

    const deny = denied()
    if (deny.length === 0) return true

    try {
      record.release = agent.ctx.tools.restrict({ deny })
      record.releasePrompts = suppressPromptSections(agent, deny)
      return true
    } catch (error) {
      if (!/unknown (?:global|inherited) tool/.test(String(error))) {
        ctx.logger?.warn?.(`dsh-web-hub: cannot mask the built-in web tools: ${String(error)}`)
        return true
      }
      // The preset registers these tools while the agent is assembled, so an
      // unknown name retries on the next registry change.
      let attempts = 0
      record.stopRetry = ctx.on('tools/change', () => {
        attempts += 1
        if (agents.get(agent) !== record || attempts > RETRY_LIMIT || reconcile(agent, record)) {
          record.stopRetry?.()
          record.stopRetry = undefined
        }
      })
      return false
    }
  }

  const track = (agent) => {
    if (agents.has(agent)) return
    const record = { release: undefined, releasePrompts: [], stopRetry: undefined }
    agents.set(agent, record)
    reconcile(agent, record)
  }

  const forget = (agent) => {
    const record = agents.get(agent)
    if (record === undefined) return
    clearRecord(record)
    agents.delete(agent)
  }

  const resync = () => {
    for (const [agent, record] of agents) reconcile(agent, record)
  }

  const listens = [
    ctx.on('agent/created', ({ agent }) => track(agent)),
    ctx.on('agent/disposed', ({ agent }) => forget(agent)),
    ctx.on('agent-preset/selected', (sessionId) => {
      const agent = ctx.agents.get?.(sessionId)
      if (agent === undefined) return
      const record = agents.get(agent)
      if (record !== undefined) reconcile(agent, record)
    }),
    ctx.on('app-boot/config-reload', resync),
    ctx.on('settings/document-updated', (ns) => {
      if (String(ns).includes('web-hub')) resync()
    }),
  ]

  for (const agent of ctx.agents.list()) track(agent)

  return () => {
    for (const dispose of listens) {
      try {
        dispose()
      } catch {}
    }
    stopGuard()
    for (const record of agents.values()) {
      clearRecord(record)
    }
    agents.clear()
  }
}
