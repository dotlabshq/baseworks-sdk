import { FoldBase } from '@baseworks/foldbase'
import { OrgClient } from '@baseworks/org'
import { IamClient } from '@baseworks/iam'
import type { ResolvedBinding } from './source.js'

/**
 * Capability registry — maps a logical service name to a typed-client factory.
 * `env.service('org')` returns an `OrgClient` because the registry pins the
 * name to its factory. New capabilities (billing, …) register here.
 */
export interface CapabilityClients {
  foldbase: FoldBase
  org: OrgClient
  iam: IamClient
}

export type CapabilityName = keyof CapabilityClients

type Factory<K extends CapabilityName> = (b: ResolvedBinding) => CapabilityClients[K]

export const REGISTRY: { [K in CapabilityName]: Factory<K> } = {
  foldbase: (b) =>
    new FoldBase({
      baseUrl: b.url,
      ...(b.token ? { token: b.token } : {}),
      // org-service pins tenant 'platform' via FOLDBASE_TENANT; others use org id.
      tenant: b.extra['tenant'] ?? 'platform',
    }),
  org: (b) =>
    new OrgClient({
      baseUrl: b.url,
      ...(b.token ? { token: b.token } : {}),
    }),
  iam: (b) =>
    new IamClient({
      baseUrl: b.url,
      ...(b.token ? { token: b.token } : {}),
    }),
}
