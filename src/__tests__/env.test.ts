import { describe, it, expect, vi } from 'vitest'
import { createEnv, BindingError, EnvVarSource } from '../index.js'

// ioredis is an OPTIONAL peer of @baseworks/sdk — never a dependency. Force its
// dynamic import to fail so the "driver absent" path is deterministic regardless
// of whether the surrounding workspace happens to hoist ioredis into node_modules
// (the monorepo does; a standalone install of this package does not).
vi.mock('ioredis', () => {
  throw new Error('Cannot find package ioredis')
})

describe('EnvVarSource resolution ladder', () => {
  it('1. explicit override wins', () => {
    const s = new EnvVarSource({ ORG_SERVICE_URL: 'http://env' }, { services: { org: 'http://explicit' } })
    expect(s.resolve('service', 'org')?.url).toBe('http://explicit')
  })

  it('2. <NAME>_SERVICE_URL then <NAME>_URL', () => {
    expect(new EnvVarSource({ ORG_SERVICE_URL: 'http://a' }).resolve('service', 'org')?.url).toBe('http://a')
    expect(new EnvVarSource({ ORG_URL: 'http://b' }).resolve('service', 'org')?.url).toBe('http://b')
  })

  it('3. gateway convention', () => {
    const s = new EnvVarSource({ BASEWORKS_GATEWAY: 'http://gw' })
    expect(s.resolve('service', 'org')?.url).toBe('http://gw/org')
  })

  it('4. unresolved → null', () => {
    expect(new EnvVarSource({}).resolve('service', 'org')).toBeNull()
  })

  it('carries token and tenant', () => {
    const s = new EnvVarSource({ FOLDBASE_URL: 'http://fb', FOLDBASE_TOKEN: 'tok', FOLDBASE_TENANT: 'platform' })
    const b = s.resolve('service', 'foldbase')
    expect(b).toMatchObject({ url: 'http://fb', token: 'tok', extra: { tenant: 'platform' } })
  })

  it('driver bindings do not use the gateway', () => {
    const s = new EnvVarSource({ BASEWORKS_GATEWAY: 'http://gw' })
    expect(s.resolve('db', 'main')).toBeNull()
    expect(s.resolve('db', 'main')).toBeNull()
    expect(new EnvVarSource({ MAIN_URL: 'libsql://x' }).resolve('db', 'main')?.url).toBe('libsql://x')
  })

  it('kv: kind-prefixed KV_<NAME>_URL wins over bare <NAME>_URL', () => {
    const s = new EnvVarSource({ KV_CACHE_URL: 'redis://a', CACHE_URL: 'redis://b' })
    expect(s.resolve('kv', 'cache')?.url).toBe('redis://a')
  })

  it('kv: bare <NAME>_URL still resolves', () => {
    expect(new EnvVarSource({ CACHE_URL: 'redis://b' }).resolve('kv', 'cache')?.url).toBe('redis://b')
  })

  it('kv: unresolved → null', () => {
    expect(new EnvVarSource({}).resolve('kv', 'cache')).toBeNull()
  })
})

describe('createEnv', () => {
  it('builds a typed client when configured', () => {
    const env = createEnv({ env: { ORG_SERVICE_URL: 'http://org' } })
    const org = env.service('org')
    expect(org).toBeTruthy()
    expect(typeof org.listOrgs).toBe('function')
  })

  it('builds a foldbase client with tenant default platform', () => {
    const env = createEnv({ env: { FOLDBASE_URL: 'http://fb' } })
    expect(env.service('foldbase')).toBeTruthy()
  })

  it('is lazy — unconfigured capability only throws on use', () => {
    const env = createEnv({ env: {} })
    expect(env.has('org')).toBe(false)
    expect(() => env.service('org')).toThrow(BindingError)
  })

  it('require() fails fast at construction', () => {
    expect(() => createEnv({ env: {}, require: ['org'] })).toThrow(BindingError)
    expect(() => createEnv({ env: { ORG_SERVICE_URL: 'http://org' }, require: ['org'] })).not.toThrow()
  })

  it('caches the built client per capability', () => {
    const env = createEnv({ env: { ORG_SERVICE_URL: 'http://org' } })
    expect(env.service('org')).toBe(env.service('org'))
  })

  it('db() returns a driver binding descriptor', () => {
    const env = createEnv({ env: { MAIN_URL: 'libsql://x' } })
    expect(env.db('main')).toMatchObject({ kind: 'db', url: 'libsql://x' })
  })

  it('var() reads plain config', () => {
    expect(createEnv({ env: { PORT: '8080' } }).var('PORT')).toBe('8080')
  })

  it('kv() rejects when unconfigured (lazy — no throw until called)', async () => {
    const env = createEnv({ env: {} })
    await expect(env.kv('CACHE')).rejects.toThrow(BindingError)
  })

  it('kv() rejects with an install hint when the driver is absent', async () => {
    // ioredis is not a dependency of @baseworks/sdk — the import fails and the
    // SDK surfaces an actionable message rather than a bare module-not-found.
    const env = createEnv({ env: { KV_CACHE_URL: 'redis://localhost:6379' } })
    await expect(env.kv('CACHE')).rejects.toThrow(/pnpm add ioredis/)
  })

  it('kv() rejects on an unsupported scheme', async () => {
    const env = createEnv({ env: { KV_CACHE_URL: 'memcached://x' } })
    await expect(env.kv('CACHE')).rejects.toThrow(/unsupported scheme/)
  })

  it('kv() caches the promise per name', () => {
    const env = createEnv({ env: { KV_CACHE_URL: 'redis://localhost:6379' } })
    const a = env.kv('CACHE')
    const b = env.kv('CACHE')
    expect(a).toBe(b)
    a.catch(() => {}) // driver absent → swallow the rejection in this unit test
  })
})
