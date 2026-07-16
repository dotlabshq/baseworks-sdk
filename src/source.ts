/**
 * Binding resolution — a logical name resolves to an address, re-pointable
 * without app changes (flect's binding model). The mechanism is pluggable via
 * `EnvSource`: today it reads `process.env`; a future flect-manifest or
 * Consul/DNS source drops in without touching call sites.
 */

export type BindingKind = 'service' | 'db' | 'storage' | 'kv'

export interface ResolvedBinding {
  name: string
  kind: BindingKind
  /** Base URL for a service, or connection URL for a driver binding. */
  url: string
  /** Optional access token / auth token carried alongside the address. */
  token?: string
  /** Extra resolved settings (e.g. foldbase tenant). */
  extra: Record<string, string>
}

export interface EnvSource {
  /** Resolve a binding, or return null if this source cannot. */
  resolve(kind: BindingKind, name: string): ResolvedBinding | null
  /** Read a plain variable. */
  get(key: string): string | undefined
}

const up = (s: string) => s.replace(/[^a-z0-9]+/gi, '_').toUpperCase()

/**
 * The default source: `process.env` + the resolution ladder.
 *
 *   1. explicit overrides (passed to createEnv)
 *   2. `<NAME>_SERVICE_URL`  (services) / `<KIND>_<NAME>_URL` → `<NAME>_URL`  (drivers)
 *   3. `BASEWORKS_GATEWAY` + `/<name>`  (services only)
 *
 * Driver bindings try a kind-prefixed var first (`KV_CACHE_URL`,
 * `STORAGE_FILES_URL`) then the bare `<NAME>_URL`, so a name can be reused
 * across kinds without collision while the short form keeps working.
 *
 * Tokens/tenant come from `<NAME>_TOKEN` / `<NAME>_TENANT` (or a default
 * `BASEWORKS_TOKEN`). Adding Consul/DNS later = another EnvSource, same API.
 */
export class EnvVarSource implements EnvSource {
  constructor(
    private readonly env: Record<string, string | undefined> = process.env,
    private readonly overrides: { services?: Record<string, string>; token?: string } = {},
  ) {}

  get(key: string): string | undefined {
    return this.env[key]
  }

  resolve(kind: BindingKind, name: string): ResolvedBinding | null {
    const N = up(name)
    const token = this.env[`${N}_TOKEN`] ?? this.overrides.token ?? this.env['BASEWORKS_TOKEN']
    const extra: Record<string, string> = {}
    const tenant = this.env[`${N}_TENANT`]
    if (tenant) extra['tenant'] = tenant

    // 1. explicit override (services)
    const override = this.overrides.services?.[name]
    if (override) return { name, kind, url: override, token, extra }

    // 2. per-binding env var (drivers: kind-prefixed first, then bare <NAME>_URL)
    const direct =
      kind === 'service'
        ? this.env[`${N}_SERVICE_URL`] ?? this.env[`${N}_URL`]
        : this.env[`${up(kind)}_${N}_URL`] ?? this.env[`${N}_URL`]
    if (direct) return { name, kind, url: direct, token, extra }

    // 3. gateway convention (services only)
    if (kind === 'service') {
      const gw = this.env['BASEWORKS_GATEWAY']
      if (gw) return { name, kind, url: `${gw.replace(/\/$/, '')}/${name}`, token, extra }
    }

    return null
  }
}
