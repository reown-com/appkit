import { BitcoinNetworkType } from 'sats-connect'
import { describe, expect, it } from 'vitest'

import { bitcoin, bitcoinRegtest, bitcoinSignet, bitcoinTestnet } from '@reown/appkit/networks'

import { mapCaipNetworkToXverseName, mapXverseNameToCaipNetwork } from '../../src/utils/HelperUtil'

describe('HelperUtil', () => {
  describe('mapCaipNetworkToXverseName', () => {
    it.each([
      [bitcoin.caipNetworkId, BitcoinNetworkType.Mainnet],
      [bitcoinTestnet.caipNetworkId, BitcoinNetworkType.Testnet4],
      [bitcoinRegtest.caipNetworkId, BitcoinNetworkType.Regtest]
    ])('should map %s to %s', (caipNetworkId, expected) => {
      expect(mapCaipNetworkToXverseName(caipNetworkId)).toBe(expected)
    })

    it('should throw if caipNetworkId is not provided', () => {
      expect(() => mapCaipNetworkToXverseName(undefined)).toThrow(
        'mapCaipNetworkToXverseName: Invalid caipNetworkId provided'
      )
    })

    it('should throw for networks not supported by Xverse', () => {
      expect(() => mapCaipNetworkToXverseName(bitcoinSignet.caipNetworkId)).toThrow(
        `Network ${bitcoinSignet.caipNetworkId} not supported by Xverse wallet`
      )
    })
  })

  describe('mapXverseNameToCaipNetwork', () => {
    it.each([
      [BitcoinNetworkType.Mainnet, bitcoin.caipNetworkId],
      [BitcoinNetworkType.Testnet4, bitcoinTestnet.caipNetworkId],
      [BitcoinNetworkType.Regtest, bitcoinRegtest.caipNetworkId]
    ])('should map %s to %s', (network, expected) => {
      expect(mapXverseNameToCaipNetwork(network)).toBe(expected)
    })

    it('should throw for networks not supported by Xverse', () => {
      expect(() => mapXverseNameToCaipNetwork(BitcoinNetworkType.Signet)).toThrow(
        `Network ${BitcoinNetworkType.Signet} not supported by Xverse wallet`
      )
    })
  })
})
