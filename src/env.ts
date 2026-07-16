import { EnvVarSource, type EnvSource, type ResolvedBinding } from './source.js'
import { REGISTRY, type CapabilityClients, type CapabilityName } from './registry.js'
import { createKvClient } from './kv.js'

export class BindingError extends Error {
  constructor(
    readonly binding: string,
    message: string,
  ) {
    super(message)
    this.name = 'BindingError'
  }
}

export interface CreateEnvOptions {
  /** Explicit per-service URL overrides — highest precedence. */
  services?: Record<string, string>
  /** Default bearer token for outbound service calls. */
  token?: string
  /** Fail-fast at construction if any of these capabilities is unresolved. */
  require?: CapabilityName[]
  /** Injectable source (tests / flect manifest / Consul). Defaults to env vars. */
  source?: EnvSource
  /** Injectable process.env (tests). */
  env?: Record<string, string | undefined>
}

/**
 * The unified binding surface. `service(name)` resolves an HTTP sibling to a
 * typed client (foldbase, org, …); `db`/`storage` resolve driver bindings;
 * `var` reads plain config. Resolution is lazy — an unresolved capability only
 * throws when it is actually used (unless listed in `require`).
 */
export interface Env {
  service<K extends CapabilityName>(name: K): CapabilityClients[K]
  /** Driver binding descriptors — the caller constructs the driver (layer discipline). */
  db(name: string): ResolvedBinding
  storage(name: string): ResolvedBinding
  /**
   * Resolve a KV binding to its **raw driver client** (e.g. `ioredis`). The SDK
   * writes no get/set wrapper and adds no dependency — it picks a driver by URL
   * scheme (`redis://`/`rediss://` → `ioredis`, an optional peer) and hands the
   * client back untouched. Cached per name (one connection). Async because the
   * driver is dynamically imported; only throws when actually called.
   */
  kv<T = unknown>(name: string): Promise<T>
  var(key: string): string | undefined
  has(name: CapabilityName): boolean
  require(names: CapabilityName[]): void
}

export function createEnv(opts: CreateEnvOptions = {}): Env {
  const source =
    opts.source ??
    new EnvVarSource(opts.env ?? process.env, {
      ...(opts.services ? { services: opts.services } : {}),
      ...(opts.token ? { token: opts.token } : {}),
    })

  const cache = new Map<string, unknown>()
  const kvCache = new Map<string, Promise<unknown>>()

  function resolveOrThrow(kind: 'service' | 'db' | 'storage' | 'kv', name: string): ResolvedBinding {
    const b = source.resolve(kind, name)
    if (!b) {
      const N = name.toUpperCase()
      const hint =
        kind === 'service'
          ? `set ${N}_SERVICE_URL or BASEWORKS_GATEWAY`
          : kind === 'kv'
            ? `set KV_${N}_URL or ${N}_URL`
            : `set ${N}_URL`
      throw new BindingError(name, `${kind} "${name}" not configured — ${hint}`)
    }
    return b
  }

  const env: Env = {
    service(name) {
      const hit = cache.get(name)
      if (hit) return hit as CapabilityClients[typeof name]
      const b = resolveOrThrow('service', name)
      const client = REGISTRY[name](b)
      cache.set(name, client)
      return client
    },
    db: (name) => resolveOrThrow('db', name),
    storage: (name) => resolveOrThrow('storage', name),
    kv<T = unknown>(name: string): Promise<T> {
      const hit = kvCache.get(name)
      if (hit) return hit as Promise<T>
      // Build lazily; on failure don't poison the cache so a later call retries.
      const p = (async () => createKvClient(resolveOrThrow('kv', name)))()
      p.catch(() => kvCache.delete(name))
      kvCache.set(name, p)
      return p as Promise<T>
    },
    var: (key) => source.get(key),
    has: (name) => source.resolve('service', name) !== null,
    require(names) {
      const missing = names.filter((n) => !env.has(n))
      if (missing.length) {
        throw new BindingError(missing.join(','), `required capabilities not configured: ${missing.join(', ')}`)
      }
    },
  }

  if (opts.require) env.require(opts.require)
  return env
}
