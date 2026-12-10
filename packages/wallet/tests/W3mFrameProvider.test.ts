import * as logger from '@walletconnect/logger'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  type CaipNetworkId,
  type ChainNamespace,
  ConstantsUtil,
  type EmbeddedWalletTimeoutReason
} from '@reown/appkit-common'

import { W3mFrameConstants } from '../src/W3mFrameConstants.js'
import { W3mFrameProvider } from '../src/W3mFrameProvider.js'
import { W3mFrameStorage } from '../src/W3mFrameStorage.js'
import { SecureSiteMock } from './mocks/SecureSite.mock.js'
// Mocks
import { W3mFrameHelpers } from './mocks/W3mFrameHelpers.mock.js'

const getActiveCaipNetwork = () => ({
  name: 'Ethereum',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.ankr.com/eth'] } },
  id: '1',
  chainNamespace: ConstantsUtil.CHAIN.EVM,
  caipNetworkId: 'eip155:1' as CaipNetworkId
})

const getCaipNetworks = () => [getActiveCaipNetwork()]

describe('W3mFrameProvider', () => {
  const mockTimeout = vi.fn<(reason: EmbeddedWalletTimeoutReason) => void>()

  const projectId = 'test-project-id'
  let provider: W3mFrameProvider
  let abortController: AbortController

  beforeEach(() => {
    abortController = new AbortController()
    provider = new W3mFrameProvider({
      projectId,
      abortController,
      onTimeout: mockTimeout,
      getActiveCaipNetwork,
      getCaipNetworks
    })
    window.postMessage = vi.fn()
    mockTimeout.mockClear()
  })

  it('should connect email', async () => {
    provider['w3mFrame'].frameLoadPromise = Promise.resolve()
    provider['isInitialized'] = true
    const payload = { email: 'test@example.com' }
    W3mFrameHelpers.checkIfAllowedToTriggerEmail.mockReturnValue(true)
    const responsePayload = { action: 'VERIFY_OTP' }

    // Fire secure site approval from postAppEvent since we need an ID to approve the request
    const postAppEventSpy = vi
      .spyOn(provider['w3mFrame'].events, 'postAppEvent')
      .mockImplementation(({ id }) => {
        SecureSiteMock.approveRequest({
          id: id as string,
          type: 'CONNECT_EMAIL',
          response: responsePayload
        })
      })

    const response = await provider.connectEmail(payload)

    expect(response).toEqual(responsePayload)
    expect(postAppEventSpy).toHaveBeenCalled()

    const lastLoginTime = W3mFrameStorage.get(W3mFrameConstants.LAST_EMAIL_LOGIN_TIME)
    expect(lastLoginTime).toBeDefined()
  })

  it('should connect otp', async () => {
    provider['w3mFrame'].frameLoadPromise = Promise.resolve()
    provider['isInitialized'] = true
    const payload = { otp: '123456' }
    const postAppEventSpy = vi
      .spyOn(provider['w3mFrame'].events, 'postAppEvent')
      .mockImplementation(({ id }) => {
        SecureSiteMock.approveRequest({
          id: id as string,
          type: 'CONNECT_OTP',
          response: undefined
        })
      })

    const response = await provider.connectOtp(payload)

    expect(response).toEqual(undefined)
    expect(postAppEventSpy).toHaveBeenCalled()
  })

  it('should connect', async () => {
    provider['w3mFrame'].frameLoadPromise = Promise.resolve()
    provider['isInitialized'] = true
    const payload = { chainId: 1 }
    const responsePayload = { address: '0xd34db33f', chainId: 1, email: 'test@walletconnect.com' }
    const appEventSpy = vi.spyOn(provider as any, 'appEvent')

    const postAppEventSpy = vi
      .spyOn(provider['w3mFrame'].events, 'postAppEvent')
      .mockImplementation(({ id }) => {
        SecureSiteMock.approveRequest({
          id: id as string,
          type: 'GET_USER',
          response: responsePayload
        })
      })

    const response = await provider.connect(payload)

    expect(response).toEqual(responsePayload)
    expect(postAppEventSpy).toHaveBeenCalled()
    expect(appEventSpy).toHaveBeenCalledWith({
      type: '@w3m-app/GET_USER',
      payload: {
        chainId: 1,
        rpcUrl: 'https://rpc.ankr.com/eth',
        preferredAccountType: undefined,
        siwxMessage: undefined
      }
    })
  })

  it('should connect social', async () => {
    provider['w3mFrame'].frameLoadPromise = Promise.resolve()
    provider['isInitialized'] = true
    const payload = { chainId: 1, socialUri: '?auth=12345678' }
    const responsePayload = {
      address: '0xd34db33f',
      chainId: 1,
      email: 'test@walletconnect.com',
      preferredAccountType: 'eoa',
      accounts: [
        {
          type: 'eoa',
          address: '0xd34db33f'
        }
      ]
    }

    const postAppEventSpy = vi
      .spyOn(provider['w3mFrame'].events, 'postAppEvent')
      .mockImplementation(({ id }) => {
        SecureSiteMock.approveRequest({
          id: id as string,
          type: 'CONNECT_SOCIAL',
          response: responsePayload
        })
      })

    const response = await provider.connect(payload)

    expect(response).toEqual(responsePayload)
    expect(postAppEventSpy).toHaveBeenCalled()
  })

  it('should switch network', async () => {
    provider['w3mFrame'].frameLoadPromise = Promise.resolve()
    const chainId = 42
    const responsePayload = { chainId: 42 }

    const postAppEventSpy = vi
      .spyOn(provider['w3mFrame'].events, 'postAppEvent')
      .mockImplementation(({ id }) => {
        SecureSiteMock.approveRequest({
          id: id as string,
          type: 'SWITCH_NETWORK',
          response: responsePayload
        })
      })

    const response = await provider.switchNetwork({ chainId })

    expect(response).toEqual(responsePayload)
    expect(postAppEventSpy).toHaveBeenCalled()
  })

  it('should approve rpc request', async () => {
    provider['w3mFrame'].frameLoadPromise = Promise.resolve()
    const responsePayload = '0xdeadbeef'
    const request = {
      method: 'personal_sign',
      params: []
    } as any

    const postAppEventSpy = vi
      .spyOn(provider['w3mFrame'].events, 'postAppEvent')
      .mockImplementation(async ({ id }) => {
        await new Promise(resolve => setTimeout(resolve, 1000))
        // @ts-expect-error - openRpcRequests is private
        expect(provider.openRpcRequests.size).toBe(1)
        // @ts-expect-error - openRpcRequests is private
        const openRequest = Array.from(provider.openRpcRequests.values())[0]
        if (!openRequest) {
          throw new Error('No open request found, expected 1')
        }
        expect(openRequest.method).toEqual(request.method)
        expect((openRequest as any).params).toEqual(request.params)
        SecureSiteMock.approveRequest({
          id: id as string,
          type: 'RPC_REQUEST',
          response: responsePayload
        })
      })

    const response = await provider.request(request)

    // @ts-expect-error - openRpcRequests is private
    expect(provider.openRpcRequests.size).toBe(0)

    expect(response).toEqual(responsePayload)
    expect(postAppEventSpy).toHaveBeenCalled()
  })

  describe('eth_chainId', () => {
    const request = { method: 'eth_chainId' } as any

    afterEach(() => {
      W3mFrameStorage.delete(W3mFrameConstants.LAST_USED_CHAIN_KEY)
    })

    it.each([
      ['eip155:4663', '0x1237'],
      ['eip155:1', '0x1'],
      ['4663', '0x1237'],
      ['1', '0x1']
    ])('should return a hex quantity when the stored chain id is %s', async (stored, expected) => {
      W3mFrameStorage.set(W3mFrameConstants.LAST_USED_CHAIN_KEY, stored)
      const postAppEventSpy = vi.spyOn(provider['w3mFrame'].events, 'postAppEvent')

      const response = await provider.request(request)

      expect(response).toBe(expected)
      expect(postAppEventSpy).not.toHaveBeenCalled()
    })

    it('should leave a non-EVM stored chain id untouched', async () => {
      const solanaChainId = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'
      W3mFrameStorage.set(W3mFrameConstants.LAST_USED_CHAIN_KEY, solanaChainId)

      const response = await provider.request(request)

      expect(response).toBe(solanaChainId)
    })

    it('should leave an unset chain id untouched', async () => {
      const response = await provider.request(request)

      expect(response).toBeUndefined()
    })
  })

  it('should reject the request after 2 minutes of no response, without aborting the shared controller', async () => {
    vi.useFakeTimers()
    const onTimeoutMock = vi.fn<(reason: EmbeddedWalletTimeoutReason) => void>()
    const sharedAbortController = new AbortController()

    const testProvider = new W3mFrameProvider({
      projectId,
      onTimeout: onTimeoutMock,
      abortController: sharedAbortController,
      getActiveCaipNetwork,
      getCaipNetworks
    })

    vi.spyOn(testProvider['w3mFrame'].events, 'postAppEvent').mockImplementation(() => {})

    testProvider['isInitialized'] = true
    testProvider['w3mFrame'].iframeIsReady = true
    testProvider['w3mFrame'].frameLoadPromise = Promise.resolve()

    const request = testProvider.connectEmail({ email: 'test@example.com' })
    const rejection = expect(request).rejects.toThrow('The embedded wallet request timed out')

    // The request timeout is only scheduled once the iframe is known to be ready.
    await vi.advanceTimersByTimeAsync(121_000)

    await rejection
    expect(onTimeoutMock).toHaveBeenCalledWith('iframe_request_timeout')
    // A timed out request must not take down the embedded wallet for the rest of the session.
    expect(sharedAbortController.signal.aborted).toBe(false)

    vi.useRealTimers()
  })

  it('should create logger if enableLogger is undefined', async () => {
    const generateChildLoggerSpy = vi.spyOn(logger, 'generateChildLogger')

    provider = new W3mFrameProvider({
      projectId,
      enableLogger: true,
      abortController,
      getActiveCaipNetwork,
      getCaipNetworks
    })
    provider['w3mFrame'].frameLoadPromise = Promise.resolve()
    expect(generateChildLoggerSpy).toHaveBeenCalled()
  })

  it('should create logger if enableLogger is true', async () => {
    const generatePlatformLoggerSpy = vi.spyOn(logger, 'generatePlatformLogger')

    provider = new W3mFrameProvider({
      projectId,
      enableLogger: true,
      abortController,
      getActiveCaipNetwork,
      getCaipNetworks
    })
    provider['w3mFrame'].frameLoadPromise = Promise.resolve()
    expect(generatePlatformLoggerSpy).toHaveBeenCalled()
  })

  it('should not create logger if enableLogger is false', async () => {
    const generatePlatformLoggerSpy = vi.spyOn(logger, 'generatePlatformLogger')

    provider = new W3mFrameProvider({
      projectId,
      enableLogger: false,
      abortController,
      getActiveCaipNetwork,
      getCaipNetworks
    })
    provider['w3mFrame'].frameLoadPromise = Promise.resolve()
    expect(generatePlatformLoggerSpy).not.toHaveBeenCalled()
  })

  it('should reject the request if the frame is not ready within 20 seconds, without aborting the shared controller', async () => {
    vi.useFakeTimers()
    const onTimeoutMock = vi.fn<(reason: EmbeddedWalletTimeoutReason) => void>()
    const sharedAbortController = new AbortController()

    const testProvider = new W3mFrameProvider({
      projectId,
      onTimeout: onTimeoutMock,
      abortController: sharedAbortController,
      getActiveCaipNetwork,
      getCaipNetworks
    })

    testProvider['isInitialized'] = true
    // The iframe never becomes ready, so the load promise never resolves.
    testProvider['w3mFrame'].frameLoadPromise = new Promise<void>(() => {})

    const request = testProvider.connectEmail({ email: 'test@example.com' })

    await Promise.resolve()
    await Promise.resolve()

    vi.advanceTimersByTime(20_000)

    await expect(request).rejects.toThrow('The embedded wallet could not be loaded in time')
    expect(onTimeoutMock).toHaveBeenCalledWith('iframe_load_failed')
    expect(sharedAbortController.signal.aborted).toBe(false)

    vi.useRealTimers()
  })

  it('should still reject pending requests when the shared controller is aborted', async () => {
    const sharedAbortController = new AbortController()

    const testProvider = new W3mFrameProvider({
      projectId,
      onTimeout: vi.fn(),
      abortController: sharedAbortController,
      getActiveCaipNetwork,
      getCaipNetworks
    })

    vi.spyOn(testProvider['w3mFrame'].events, 'postAppEvent').mockImplementation(() => {})

    testProvider['isInitialized'] = true
    testProvider['w3mFrame'].iframeIsReady = true
    testProvider['w3mFrame'].frameLoadPromise = Promise.resolve()

    const request = testProvider.connectEmail({ email: 'test@example.com' })

    await Promise.resolve()
    await Promise.resolve()

    sharedAbortController.abort()

    await expect(request).rejects.toThrow()
  })

  it('should return correct rpc url based on chainId parameter in getRpcUrl', () => {
    const eip155RpcUrl = 'https://rpc.ankr.com/eth'
    const solanaRpcUrl = 'https://api.mainnet-beta.solana.com'

    const customEip155 = {
      name: 'Ethereum',
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrls: { default: { http: [eip155RpcUrl] } },
      id: '1',
      chainNamespace: ConstantsUtil.CHAIN.EVM,
      caipNetworkId: 'eip155:1' as CaipNetworkId
    }
    const customSolana = {
      name: 'Solana',
      nativeCurrency: { name: 'Sol', symbol: 'SOL', decimals: 9 },
      rpcUrls: { default: { http: [solanaRpcUrl] } },
      id: 'AzDjsjkalwnalsdnj2kh',
      chainNamespace: ConstantsUtil.CHAIN.SOLANA,
      caipNetworkId: 'solana:1' as CaipNetworkId
    }

    const customGetActiveCaipNetwork = (namespace?: ChainNamespace) => {
      if (namespace === 'solana') {
        return customSolana
      }

      return customEip155
    }

    const rpcProvider = new W3mFrameProvider({
      projectId,
      enableLogger: false,
      abortController: new AbortController(),
      getActiveCaipNetwork: customGetActiveCaipNetwork,
      getCaipNetworks: namespace => [customGetActiveCaipNetwork(namespace)]
    })

    expect(rpcProvider['getRpcUrl']()).toBe(eip155RpcUrl)
    expect(rpcProvider['getRpcUrl'](1)).toBe(eip155RpcUrl)
    expect(rpcProvider['getRpcUrl']('eip155:1')).toBe(eip155RpcUrl)
    expect(rpcProvider['getRpcUrl']('1')).toBe(eip155RpcUrl)
    expect(rpcProvider['getRpcUrl']('AzDjsjkalwnalsdnj2kh')).toBe(solanaRpcUrl)
  })
})
