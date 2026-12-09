import {
  SolanaSignAndSendTransaction,
  SolanaSignMessage,
  SolanaSignTransaction
} from '@solana/wallet-standard-features'
import { PublicKey } from '@solana/web3.js'
import type { WalletAccount } from '@wallet-standard/base'
import { StandardConnect, StandardDisconnect } from '@wallet-standard/features'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ConnectorController } from '@reown/appkit-controllers'

import { WalletStandardProvider } from '../providers/WalletStandardProvider.js'
import { WalletStandardFeatureNotSupportedError } from '../providers/shared/Errors.js'
import {
  decodeSolanaKitTransaction,
  encodeSolanaKitTransaction
} from '../providers/shared/SolanaKitTransaction.js'
import { solanaChains } from '../utils/chains'
import {
  mockLegacyTransaction,
  mockSolanaKitTransaction,
  mockVersionedTransaction
} from './mocks/Transaction.js'
import { mockWalletStandard } from './mocks/WalletStandard'
import { TestConstants } from './util/TestConstants'

describe('WalletStandardProvider specific tests', () => {
  let wallet = mockWalletStandard()
  let getActiveChain = vi.fn(() => TestConstants.chains[0])
  let requestedChains = vi.mocked(structuredClone(TestConstants.chains))
  let walletStandardProvider: WalletStandardProvider
  let emitSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    wallet = mockWalletStandard()
    walletStandardProvider = new WalletStandardProvider({
      wallet,
      getActiveChain,
      requestedChains
    })
    emitSpy = vi.spyOn(walletStandardProvider, 'emit' as any)
  })

  it('should call connect', async () => {
    await walletStandardProvider.connect()

    expect(wallet.features[StandardConnect].connect).toHaveBeenCalled()
  })

  it('should call disconnect', async () => {
    await walletStandardProvider.disconnect()

    expect(wallet.features[StandardDisconnect].disconnect).toHaveBeenCalled()
  })

  it('should call signMessage with correct params', async () => {
    const message = new Uint8Array([1, 2, 3, 4, 5])
    await walletStandardProvider.signMessage(message)

    expect(wallet.features[SolanaSignMessage].signMessage).toHaveBeenCalledWith({
      message,
      account: wallet.accounts[0]
    })
  })

  it('should call signTransaction with correct params and emit pendingTransaction', async () => {
    const transaction = mockLegacyTransaction()
    await walletStandardProvider.signTransaction(transaction)

    expect(wallet.features[SolanaSignTransaction].signTransaction).toHaveBeenCalledWith({
      transaction: new Uint8Array(transaction.serialize({ verifySignatures: false })),
      account: wallet.accounts[0],
      chain: 'solana:mainnet'
    })
    expect(emitSpy).toHaveBeenCalledWith('pendingTransaction', undefined)
  })

  it('should call signTransaction with correct params for VersionedTransaction', async () => {
    const transaction = mockVersionedTransaction()
    await walletStandardProvider.signTransaction(transaction)

    expect(wallet.features[SolanaSignTransaction].signTransaction).toHaveBeenCalledWith({
      transaction: new Uint8Array(transaction.serialize()),
      account: wallet.accounts[0],
      chain: 'solana:mainnet'
    })
  })

  it('should call signTransaction with correct params and decode the result for a solana-kit transaction', async () => {
    const transaction = mockSolanaKitTransaction()
    const result = await walletStandardProvider.signTransaction(transaction)

    expect(wallet.features[SolanaSignTransaction].signTransaction).toHaveBeenCalledWith({
      transaction: encodeSolanaKitTransaction(transaction),
      account: wallet.accounts[0],
      chain: 'solana:mainnet'
    })

    const [{ signedTransaction }] =
      await wallet.features[SolanaSignTransaction].signTransaction.mock.results[0]!.value

    expect(result).toEqual(decodeSolanaKitTransaction(signedTransaction))
  })

  it('should call signAndSendTransaction with correct params and emit pendingTransaction', async () => {
    const transaction = mockLegacyTransaction()

    await walletStandardProvider.signAndSendTransaction(transaction)
    expect(
      wallet.features[SolanaSignAndSendTransaction].signAndSendTransaction
    ).toHaveBeenCalledWith({
      transaction: new Uint8Array(transaction.serialize({ verifySignatures: false })),
      account: wallet.accounts[0],
      chain: 'solana:mainnet',
      options: { preflightCommitment: undefined }
    })
    expect(emitSpy).toHaveBeenCalledWith('pendingTransaction', undefined)

    await walletStandardProvider.signAndSendTransaction(transaction, {
      preflightCommitment: 'singleGossip',
      maxRetries: 1,
      minContextSlot: 1,
      skipPreflight: true
    })
    expect(
      wallet.features[SolanaSignAndSendTransaction].signAndSendTransaction
    ).toHaveBeenCalledWith({
      transaction: new Uint8Array(transaction.serialize({ verifySignatures: false })),
      account: wallet.accounts[0],
      chain: 'solana:mainnet',
      options: {
        preflightCommitment: 'confirmed',
        maxRetries: 1,
        minContextSlot: 1,
        skipPreflight: true
      }
    })
    expect(emitSpy).toHaveBeenCalledWith('pendingTransaction', undefined)
  })

  it('should call signAndSendTransaction with correct params for a solana-kit transaction', async () => {
    const transaction = mockSolanaKitTransaction()

    await walletStandardProvider.signAndSendTransaction(transaction)

    expect(
      wallet.features[SolanaSignAndSendTransaction].signAndSendTransaction
    ).toHaveBeenCalledWith({
      transaction: encodeSolanaKitTransaction(transaction),
      account: wallet.accounts[0],
      chain: 'solana:mainnet',
      options: { preflightCommitment: undefined }
    })
    expect(emitSpy).toHaveBeenCalledWith('pendingTransaction', undefined)
  })

  it('should throw if features are not available', async () => {
    // @ts-expect-error
    wallet.features = {}

    await expect(walletStandardProvider.connect()).rejects.toThrowError(
      WalletStandardFeatureNotSupportedError
    )
    await expect(walletStandardProvider.disconnect()).rejects.toThrowError(
      WalletStandardFeatureNotSupportedError
    )
    await expect(
      walletStandardProvider.signTransaction(mockLegacyTransaction())
    ).rejects.toThrowError(WalletStandardFeatureNotSupportedError)
    await expect(walletStandardProvider.signMessage(new Uint8Array())).rejects.toThrowError(
      WalletStandardFeatureNotSupportedError
    )
    await expect(
      walletStandardProvider.signAndSendTransaction(mockLegacyTransaction())
    ).rejects.toThrowError(WalletStandardFeatureNotSupportedError)
  })

  it('should call signAllTransactions with correct params and emit pendingTransaction', async () => {
    const transactions = [mockLegacyTransaction(), mockVersionedTransaction()]
    await walletStandardProvider.signAllTransactions(transactions)

    expect(wallet.features[SolanaSignTransaction].signTransaction).toHaveBeenCalledWith(
      ...transactions.map(transaction => ({
        transaction: new Uint8Array(transaction.serialize({ verifySignatures: false })),
        account: wallet.accounts[0],
        chain: 'solana:mainnet'
      }))
    )
    transactions.forEach(() => {
      expect(emitSpy).toHaveBeenCalledWith('pendingTransaction', undefined)
    })
  })

  it('should call signAllTransactions with correct params for a mix of legacy and solana-kit transactions', async () => {
    const legacyTransaction = mockLegacyTransaction()
    const kitTransaction = mockSolanaKitTransaction()
    const transactions = [legacyTransaction, kitTransaction]
    const results = await walletStandardProvider.signAllTransactions(transactions)

    expect(wallet.features[SolanaSignTransaction].signTransaction).toHaveBeenCalledWith(
      {
        transaction: new Uint8Array(legacyTransaction.serialize({ verifySignatures: false })),
        account: wallet.accounts[0],
        chain: 'solana:mainnet'
      },
      {
        transaction: encodeSolanaKitTransaction(kitTransaction),
        account: wallet.accounts[0],
        chain: 'solana:mainnet'
      }
    )

    const signTransactionResults = (await wallet.features[SolanaSignTransaction].signTransaction
      .mock.results[0]!.value) as { signedTransaction: Uint8Array }[]

    expect(results[1]).toEqual(
      decodeSolanaKitTransaction(signTransactionResults[1]!.signedTransaction)
    )
  })

  it('should use the same requestedChains to return chains', () => {
    const testingChainIndex = 2
    const chainId = Object.keys(solanaChains)[testingChainIndex] as `solana:${string}`

    vi.spyOn(wallet, 'chains', 'get').mockReturnValue([chainId])

    expect(walletStandardProvider.chains).toHaveLength(1)
    // should be the exact same object guaranteeing usage of requestedChains object
    expect(walletStandardProvider.chains[0]).toBe(requestedChains[testingChainIndex])
  })

  it('emits disconnect once when the active wallet reports no accounts', () => {
    vi.spyOn(ConnectorController, 'getConnectorId').mockReturnValue(walletStandardProvider.id)
    const onChange = changeListener(wallet)

    onChange({ accounts: [] })
    onChange({ accounts: [] })

    expect(emitSpy).toHaveBeenCalledTimes(1)
    expect(emitSpy).toHaveBeenCalledWith('disconnect', undefined)

    onChange({ accounts: wallet.accounts })
    onChange({ accounts: [] })

    const disconnectEmits = emitSpy.mock.calls.filter(call => call[0] === 'disconnect')
    expect(disconnectEmits).toHaveLength(2)
  })

  it('does not disconnect when the change still has an account', () => {
    vi.spyOn(ConnectorController, 'getConnectorId').mockReturnValue(walletStandardProvider.id)
    const onChange = changeListener(wallet)

    onChange({ accounts: wallet.accounts })

    expect(emitSpy).toHaveBeenCalledWith(
      'accountsChanged',
      new PublicKey(wallet.accounts[0].publicKey)
    )
    expect(emitSpy).not.toHaveBeenCalledWith('disconnect', undefined)
  })

  it('ignores an empty account list from a wallet that is not the active session', () => {
    vi.spyOn(ConnectorController, 'getConnectorId').mockReturnValue('other-wallet')
    const onChange = changeListener(wallet)

    onChange({ accounts: [] })

    expect(emitSpy).not.toHaveBeenCalled()
  })

  it('emits disconnect once when switching wallets clears accounts inside disconnect()', async () => {
    vi.spyOn(ConnectorController, 'getConnectorId').mockReturnValue(walletStandardProvider.id)
    const onChange = changeListener(wallet)
    vi.mocked(wallet.features[StandardDisconnect].disconnect).mockImplementation(async () => {
      onChange({ accounts: [] })
    })

    await walletStandardProvider.disconnect()

    const disconnectEmits = emitSpy.mock.calls.filter(call => call[0] === 'disconnect')
    expect(disconnectEmits).toHaveLength(1)
    expect(disconnectEmits[0]).toEqual(['disconnect', undefined])
  })
})

function changeListener(wallet: ReturnType<typeof mockWalletStandard>) {
  const on = vi.mocked(wallet.features['standard:events'].on)
  const registration = on.mock.calls.find(call => call[0] === 'change')
  if (!registration?.[1]) {
    throw new Error('standard:events change listener was not registered')
  }

  return registration[1] as (params: { accounts: readonly WalletAccount[] }) => void
}
