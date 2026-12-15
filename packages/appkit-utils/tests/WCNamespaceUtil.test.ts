import { describe, expect, it } from 'vitest'

import type { CaipNetwork } from '@reown/appkit-common'

import { createNamespaces } from '../src/WCNamespaceUtil.js'

const stellarPubnet = {
  id: 'stellar-pubnet',
  chainNamespace: 'stellar',
  caipNetworkId: 'stellar:pubnet',
  name: 'Stellar',
  nativeCurrency: { name: 'Lumens', decimals: 7, symbol: 'XLM' },
  rpcUrls: { default: { http: ['https://horizon.stellar.org'] } }
} as CaipNetwork

describe('createNamespaces', () => {
  it('uses caipNetworkId when the network id is a different alias', () => {
    const namespaces = createNamespaces([stellarPubnet])

    expect(namespaces.stellar?.chains).toEqual(['stellar:pubnet'])
    expect(namespaces.stellar?.rpcMap).toEqual({
      'stellar-pubnet': 'https://horizon.stellar.org'
    })
  })
})
