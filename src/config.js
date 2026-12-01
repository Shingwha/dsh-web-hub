import z from '@deepseek-ai/schemastery'
import { BUILTINS } from './builtin.js'
import { providers, publicName } from './providers/index.js'

/**
 * Settings applied when a provider omits them.
 *
 * `maxResults: 0` means "do not ask for a count" — every provider then answers
 * with its own default, which is what the model should see unless the user
 * deliberately pins a number.
 */
export const DEFAULTS = {
  maxResults: 0,
  timeoutMs: 30_000,
}

/**
 * One provider's connection fields, defaulted from its registry entry.
 *
 * The object default keeps an absent provider materialized: an older profile
 * override that never mentioned this provider still resolves to these values,
 * so the panel and the runtime agree on what exists.
 */
function providerSchema(provider) {
  const defaults = provider.defaults ?? {}
  return z.object({
    title: z.string().default(provider.title),
    baseURL: z.string().default(defaults.baseURL ?? ''),
    keyRef: z.string().default(defaults.keyRef ?? ''),
    consoleURL: z.string().default(defaults.consoleURL ?? ''),
    maxResults: z.number().min(0).default(DEFAULTS.maxResults).description('Results to request; 0 lets the provider use its own default.'),
    timeoutMs: z.number().default(defaults.timeoutMs ?? DEFAULTS.timeoutMs),
  }).default({})
}

/**
 * Every switch the registry declares: the built-ins stay on, provider tools are
 * opt-in.
 *
 * Declaring them here instead of in the bundle patch is what lets a newer
 * release reach an already-saved profile: the schema fills the keys an older
 * profile override left out, where a `dict` could not.
 */
function switchSchema() {
  const switches = {}
  for (const name of BUILTINS) switches[name] = z.boolean().default(true)
  for (const provider of Object.values(providers)) {
    for (const key of Object.keys(provider.tools)) {
      switches[publicName(provider, key)] = z.boolean().default(false)
    }
  }
  return switches
}

/**
 * Two mappings, nothing else:
 *
 * - `providers` — per-service connection and credential settings, never secrets
 * - `tools`    — one switch per model-facing tool, built-ins included
 *
 * Both are generated from `src/providers`, so the schema — not a saved patch —
 * is the single place that decides which providers and tools exist. A profile
 * override only restates the fields it means to change; everything it omits
 * falls back to the registry default, which is why upgrading the plugin adds a
 * provider to existing profiles instead of hiding it behind an old snapshot.
 *
 * A tool is visible exactly when its switch is on, so the panel and the runtime
 * share one rule. Both fields are volatile: the settings service only projects
 * volatile fields, and a saved switch must apply on the next model step.
 */
export const Config = z.object({
  providers: z.object(Object.fromEntries(
    Object.values(providers).map(provider => [provider.id, providerSchema(provider)]),
  )).default({}).volatile().description(
    'Per-service settings keyed by provider id.',
  ),
  tools: z.object(switchSchema()).default({}).volatile().description(
    'One switch per tool, keyed by its model-facing name (web_search, exa_search, …).',
  ),
})

/**
 * Read one field, which is a live reference for a volatile field and a plain
 * value when the plugin is composed outside the settings layer.
 */
function read(field, fallback) {
  const value = field !== null && typeof field === 'object' && typeof field.get === 'function'
    ? field.get()
    : field
  return value === undefined || value === null ? fallback : value
}

/** Fresh readers over the row config; nothing is snapshotted. */
export function readers(config) {
  const value = config ?? {}
  return {
    providers: () => {
      const providers = read(value.providers, {})
      return typeof providers === 'object' ? providers : {}
    },
    tools: () => {
      const switches = read(value.tools, {})
      return typeof switches === 'object' ? switches : {}
    },
  }
}
