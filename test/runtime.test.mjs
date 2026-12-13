/**
 * Host-side runtime integration tests: DSH 0.3.0 composable tool registry
 * (`ctx.tools.include`), legacy `register(def, { when })` fallback, tool
 * metadata (`host`, `isConcurrencySafe`), and built-in tool + prompt masking.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBuiltinSwitches } from '../src/builtin.js'
import { mountProviderTools } from '../src/tools.js'

function createBus() {
  const listeners = new Map()
  return {
    on(event, fn) {
      const set = listeners.get(event) ?? new Set()
      listeners.set(event, set)
      set.add(fn)
      return () => { set.delete(fn) }
    },
    emit(event, ...args) {
      for (const fn of [...(listeners.get(event) ?? [])]) fn(...args)
    },
    count(event) {
      return listeners.get(event)?.size ?? 0
    },
  }
}

function makeSettings(initialTools = {}) {
  let tools = { ...initialTools }
  return {
    setTools(next) { tools = { ...next } },
    settings: {
      tools: () => tools,
      providers: () => ({}),
    },
  }
}

test('0.3.0+ uses ctx.tools.include with live per-agent filtering and full unscoped catalog', () => {
  const bus = createBus()
  let included
  let guard
  let includeDisposed = false
  let guardDisposed = false
  let changeEvents = 0
  bus.on('tools/change', () => { changeEvents += 1 })

  const ctx = {
    tools: {
      include(source) {
        included = source
        return () => { includeDisposed = true }
      },
      guard(fn) {
        guard = fn
        return () => { guardDisposed = true }
      },
      register() {
        throw new Error('should not call legacy register when include exists')
      },
    },
    on: bus.on,
    emit: bus.emit,
  }

  const { settings, setTools } = makeSettings({ anysearch_search: true, exa_search: false })
  const dispose = mountProviderTools(ctx, settings)

  assert.ok(included, 'mounted a ToolSource via ctx.tools.include')

  // Unscoped queries see the full catalog so conflict checks & toolOrder work.
  const all = included.getAll()
  assert.ok(all.length >= 15)
  for (const def of all) {
    assert.equal(def.host, 'independent', `${def.name} declares host: independent`)
    assert.equal(def.isConcurrencySafe?.({}), true, `${def.name} is concurrency-safe`)
    assert.equal(included.get(def.name), def, `${def.name} unscoped lookup keeps identity`)
  }

  // Scoped (Agent) queries only see enabled tools.
  const agent = { id: 'session-1' }
  assert.deepEqual(included.getAll(agent).map(d => d.name), ['anysearch_search'])
  assert.ok(included.get('anysearch_search', agent))
  assert.equal(included.get('exa_search', agent), undefined)
  assert.equal(included.get('anysearch_search', agent), included.getAll(agent)[0], 'stable definition identity for ToolStep')

  // Guard denies disabled provider tools and allows enabled or foreign ones.
  assert.equal(guard({ name: 'anysearch_search' }), undefined)
  assert.equal(guard({ name: 'bash' }), undefined)
  assert.match(guard({ name: 'exa_search' }), /turned off/)

  // Live switch flip takes effect immediately without re-mounting.
  setTools({ anysearch_search: false, exa_search: true, yuanbao_search: true })
  assert.deepEqual(included.getAll(agent).map(d => d.name).sort(), ['exa_search', 'yuanbao_search'])
  assert.equal(included.get('anysearch_search', agent), undefined)
  assert.equal(guard({ name: 'exa_search' }), undefined)
  assert.match(guard({ name: 'anysearch_search' }), /turned off/)

  // Settings & reload events notify tools/change.
  bus.emit('settings/document-updated', 'other-plugin')
  assert.equal(changeEvents, 0)
  bus.emit('settings/document-updated', 'web-hub')
  bus.emit('app-boot/config-reload')
  assert.equal(changeEvents, 2)

  dispose()
  assert.equal(includeDisposed, true)
  assert.equal(guardDisposed, true)
  assert.equal(bus.count('app-boot/config-reload'), 0)
  assert.equal(bus.count('settings/document-updated'), 0)
})

test('legacy DSH without ctx.tools.include falls back to register(def, { when })', () => {
  const registered = []
  let disposedCount = 0
  const ctx = {
    tools: {
      register(def, opts) {
        registered.push({ def, opts })
        return () => { disposedCount += 1 }
      },
    },
  }
  const { settings, setTools } = makeSettings({ exa_search: true })
  const dispose = mountProviderTools(ctx, settings)

  assert.ok(registered.length >= 15)
  const exa = registered.find(r => r.def.name === 'exa_search')
  const tavily = registered.find(r => r.def.name === 'tavily_search')
  assert.equal(exa.opts.when(), true)
  assert.equal(tavily.opts.when(), false)

  setTools({ exa_search: false, tavily_search: true })
  assert.equal(exa.opts.when(), false)
  assert.equal(tavily.opts.when(), true)

  dispose()
  assert.equal(disposedCount, registered.length)
})

test('applyBuiltinSwitches restricts denied built-ins and suppresses their system prompt sections', () => {
  const bus = createBus()
  const restrictions = []
  const sections = []
  const agent = {
    id: 's1',
    ctx: {
      tools: {
        restrict(filter) {
          const entry = { filter, active: true }
          restrictions.push(entry)
          return () => { entry.active = false }
        },
      },
      systemPrompt: {
        getSectionOrder: key => (key === 'TOOL_WEB_SEARCH' ? 2000 : 2100),
        section(spec) {
          const entry = { spec, active: true }
          sections.push(entry)
          return () => { entry.active = false }
        },
      },
    },
  }

  let guard
  const liveAgents = new Map([['s1', agent]])
  const ctx = {
    tools: {
      guard(fn) {
        guard = fn
        return () => {}
      },
    },
    agents: {
      list: () => [...liveAgents.values()],
      get: id => liveAgents.get(id),
    },
    on: bus.on,
  }

  const { settings, setTools } = makeSettings({ web_search: false, web_fetch: false })
  const dispose = applyBuiltinSwitches(ctx, settings)

  assert.deepEqual(restrictions.filter(r => r.active).map(r => r.filter), [{ deny: ['web_search', 'web_fetch'] }])
  const activeSections = sections.filter(s => s.active)
  assert.deepEqual(activeSections.map(s => s.spec.name), ['tool:web_search', 'tool:web_fetch'])
  assert.deepEqual(activeSections.map(s => s.spec.text), ['', ''])
  assert.ok(guard({ name: 'web_search' }))
  assert.ok(guard({ name: 'web_fetch' }))

  // Re-enabling web_fetch lifts its restriction and restores its prompt section.
  setTools({ web_search: false, web_fetch: true })
  bus.emit('settings/document-updated', 'web-hub')
  assert.deepEqual(restrictions.filter(r => r.active).map(r => r.filter), [{ deny: ['web_search'] }])
  assert.deepEqual(sections.filter(s => s.active).map(s => s.spec.name), ['tool:web_search'])
  assert.equal(guard({ name: 'web_fetch' }), undefined)

  // Re-enabling all built-ins lifts every restriction and prompt shadow.
  setTools({ web_search: true, web_fetch: true })
  bus.emit('agent-preset/selected', 's1', 'standard')
  assert.equal(restrictions.filter(r => r.active).length, 0)
  assert.equal(sections.filter(s => s.active).length, 0)

  dispose()
})

test('applyBuiltinSwitches retries when older DSH throws unknown global/inherited tool', () => {
  const bus = createBus()
  let calls = 0
  const agent = {
    id: 'legacy',
    ctx: {
      tools: {
        restrict() {
          calls += 1
          if (calls === 1) throw new Error('tools.restrict() names unknown global tool "web_search"')
          return () => {}
        },
      },
    },
  }
  const ctx = {
    tools: { guard: () => () => {} },
    agents: { list: () => [agent] },
    on: bus.on,
  }
  const { settings } = makeSettings({ web_search: false })
  const dispose = applyBuiltinSwitches(ctx, settings)
  assert.equal(calls, 1)
  bus.emit('tools/change')
  assert.equal(calls, 2)
  dispose()
})
