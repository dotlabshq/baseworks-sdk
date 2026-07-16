/**
 * KV driver dispatch. The SDK writes no get/set wrapper — it resolves the URL,
 * picks a driver by scheme, and hands back the driver's **own client instance**
 * untouched. Callers use the native driver API (`env.kv<Redis>('CACHE')`).
 *
 * The driver package is an **optional peer**: dynamically imported, never a hard
 * dependency of `@baseworks/sdk`. An app installs `ioredis` only if it binds a
 * `redis://` KV. Absent binding → the caller simply never calls `kv`; absent
 * driver → a clear "install it" error at first use.
 */
import type { ResolvedBinding } from './source.js'

function schemeOf(url: string): string {
  const i = url.indexOf(':')
  return i < 0 ? '' : url.slice(0, i).toLowerCase()
}

async function importOptional(pkg: string, binding: string, scheme: string): Promise<Record<string, unknown>> {
  try {
    // Variable specifier keeps bundlers from resolving this at build time —
    // the driver stays an optional runtime peer, not a bundled dependency.
    return (await import(/* @vite-ignore */ pkg)) as Record<string, unknown>
  } catch {
    throw new Error(`kv "${binding}" needs the ${scheme} driver "${pkg}" — pnpm add ${pkg}`)
  }
}

/**
 * Build the raw driver client for a resolved KV binding. Returns `unknown`; the
 * caller supplies the concrete type via `env.kv<T>()`.
 */
export async function createKvClient(b: ResolvedBinding): Promise<unknown> {
  const scheme = schemeOf(b.url)
  switch (scheme) {
    case 'redis':
    case 'rediss': {
      const mod = await importOptional('ioredis', b.name, `${scheme}://`)
      const Redis = (mod['default'] ?? mod['Redis'] ?? mod) as new (url: string) => unknown
      return new Redis(b.url)
    }
    default:
      throw new Error(`kv "${b.name}": unsupported scheme "${scheme}://" — want redis:// or rediss://`)
  }
}
