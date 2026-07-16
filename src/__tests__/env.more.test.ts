import { describe, it, expect } from 'vitest'
import { createEnv, BindingError, EnvVarSource } from '../index.js'

// Complements env.test.ts — covers has/require runtime, storage + db kind-prefix,
// token precedence, gateway normalisation, and BindingError shape.

describe('EnvVarSource — driver kind prefixes', () => {
  it('storage: STORAGE_<NAME>_URL wins over bare <NAME>_URL', () => {
    const s = new EnvVarSource({ STORAGE_FILES_URL: 's3://a', FILES_URL: 's3://b' })
    expect(s.resolve('storage', 'files')?.url).toBe('s3://a')
    expect(new EnvVarSource({ FILES_URL: 's3://b' }).resolve('storage', 'files')?.url).toBe('s3://b')
  })

  it('db: DB_<NAME>_URL wins over bare <NAME>_URL', () => {
    const s = new EnvVarSource({ DB_MAIN_URL: 'libsql://a', MAIN_URL: 'libsql://b' })
    expect(s.resolve('db', 'main')?.url).toBe('libsql://a')
  })

  it('names with non-alphanumerics normalise to <NAME>_URL', () => {
    // "read-model" → READ_MODEL_URL
    expect(new EnvVarSource({ READ_MODEL_URL: 'libsql://x' }).resolve('db', 'read-model')?.url).toBe('libsql://x')
  })
})

describe('EnvVarSource — token precedence', () => {
  it('<NAME>_TOKEN beats the default BASEWORKS_TOKEN', () => {
    const s = new EnvVarSource({ ORG_SERVICE_URL: 'http://o', ORG_TOKEN: 'named', BASEWORKS_TOKEN: 'default' })
    expect(s.resolve('service', 'org')?.token).toBe('named')
  })

  it('createEnv({ token }) beats BASEWORKS_TOKEN but loses to <NAME>_TOKEN', () => {
    const optToken = new EnvVarSource({ ORG_SERVICE_URL: 'http://o', BASEWORKS_TOKEN: 'default' }, { token: 'opt' })
    expect(optToken.resolve('service', 'org')?.token).toBe('opt')
    const named = new EnvVarSource({ ORG_SERVICE_URL: 'http://o', ORG_TOKEN: 'named' }, { token: 'opt' })
    expect(named.resolve('service', 'org')?.token).toBe('named')
  })

  it('falls back to BASEWORKS_TOKEN when nothing else is set', () => {
    const s = new EnvVarSource({ ORG_SERVICE_URL: 'http://o', BASEWORKS_TOKEN: 'default' })
    expect(s.resolve('service', 'org')?.token).toBe('default')
  })
})

describe('EnvVarSource — gateway normalisation', () => {
  it('strips a single trailing slash before appending the name', () => {
    expect(new EnvVarSource({ BASEWORKS_GATEWAY: 'http://gw/' }).resolve('service', 'org')?.url).toBe('http://gw/org')
    expect(new EnvVarSource({ BASEWORKS_GATEWAY: 'http://gw' }).resolve('service', 'iam')?.url).toBe('http://gw/iam')
  })
})

describe('createEnv — has / require / var', () => {
  it('has() is true for a resolvable capability, false otherwise', () => {
    const env = createEnv({ env: { ORG_SERVICE_URL: 'http://o' } })
    expect(env.has('org')).toBe(true)
    expect(env.has('iam')).toBe(false)
  })

  it('require() lists every unresolved capability in the error', () => {
    const env = createEnv({ env: { ORG_SERVICE_URL: 'http://o' } })
    expect(() => env.require(['org', 'iam', 'foldbase'])).toThrow(/iam, foldbase/)
    expect(() => env.require(['org'])).not.toThrow()
  })

  it('var() returns undefined for a missing key', () => {
    expect(createEnv({ env: {} }).var('NOPE')).toBeUndefined()
  })
})

describe('createEnv — storage descriptor', () => {
  it('storage() returns a driver binding descriptor', () => {
    const env = createEnv({ env: { STORAGE_FILES_URL: 's3://bucket' } })
    expect(env.storage('files')).toMatchObject({ kind: 'storage', name: 'files', url: 's3://bucket' })
  })

  it('storage() throws BindingError when unconfigured', () => {
    expect(() => createEnv({ env: {} }).storage('files')).toThrow(BindingError)
  })
})

describe('BindingError shape', () => {
  it('carries the binding name and a name property', () => {
    try {
      createEnv({ env: {} }).service('org')
      throw new Error('expected throw')
    } catch (e) {
      expect(e).toBeInstanceOf(BindingError)
      expect((e as BindingError).binding).toBe('org')
      expect((e as BindingError).name).toBe('BindingError')
    }
  })

  it('service() error hint mentions the gateway fallback', () => {
    expect(() => createEnv({ env: {} }).service('org')).toThrow(/BASEWORKS_GATEWAY/)
  })
})
