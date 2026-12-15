import { fromLegacyPublicKey } from '@solana/compat'
import {
  WalletAccountError,
  WalletSendTransactionError,
  WalletSignMessageError,
  WalletSignTransactionError,
  isVersionedTransaction
} from '@solana/wallet-adapter-base'
import {
  SolanaSignAndSendTransaction,
  type SolanaSignAndSendTransactionFeature,
  type SolanaSignInFeature,
  SolanaSignMessage,
  type SolanaSignMessageFeature,
  SolanaSignTransaction,
  type SolanaSignTransactionFeature
} from '@solana/wallet-standard-features'
import { getCommitment } from '@solana/wallet-standard-util'
import type { Connection, SendOptions } from '@solana/web3.js'
import { PublicKey, Transaction, VersionedTransaction } from '@solana/web3.js'
import type { Wallet, WalletAccount, WalletWithFeatures } from '@wallet-standard/base'
import {
  StandardConnect,
  type StandardConnectFeature,
  StandardDisconnect,
  type StandardDisconnectFeature,
  StandardEvents,
  type StandardEventsFeature
} from '@wallet-standard/features'
import base58 from 'bs58'

import {
  type CaipNetwork,
  ConstantsUtil,
  PresetsUtil,
  UserRejectedRequestError
} from '@reown/appkit-common'
import { ConnectorController, type RequestArguments } from '@reown/appkit-controllers'
import type { Provider as CoreProvider } from '@reown/appkit-controllers'
import type {
  AnySolanaKitTransaction,
  AnyTransaction,
  GetActiveChain,
  Provider as SolanaProvider
} from '@reown/appkit-utils/solana'

import { solanaChains } from '../utils/chains.js'
import { WalletStandardFeatureNotSupportedError } from './shared/Errors.js'
import { ProviderEventEmitter } from './shared/ProviderEventEmitter.js'
import {
  decodeSolanaKitTransaction,
  encodeSolanaKitTransaction,
  isAnySolanaKitTransaction
} from './shared/SolanaKitTransaction.js'

export interface WalletStandardProviderConfig {
  wallet: Wallet
  getActiveChain: GetActiveChain
  requestedChains: CaipNetwork[]
}

type AvailableFeatures = StandardConnectFeature &
  SolanaSignAndSendTransactionFeature &
  SolanaSignTransactionFeature &
  StandardDisconnectFeature &
  SolanaSignMessageFeature &
  SolanaSignInFeature &
  StandardEventsFeature

export class WalletStandardProvider extends ProviderEventEmitter implements SolanaProvider {
  readonly type = 'ANNOUNCED' as const
  readonly id: string
  readonly explorerId?: string
  readonly wallet: Wallet
  readonly getActiveChain: WalletStandardProviderConfig['getActiveChain']
  readonly name: string
  readonly chain = ConstantsUtil.CHAIN.SOLANA
  readonly imageUrl: string
  public readonly provider = this as CoreProvider

  private readonly requestedChains: WalletStandardProviderConfig['requestedChains']
  private emittedSessionDisconnect = false
  private handlingOwnDisconnect = false

  constructor({ wallet, getActiveChain, requestedChains }: WalletStandardProviderConfig) {
    super()

    this.wallet = wallet
    this.getActiveChain = getActiveChain
    this.requestedChains = requestedChains
    this.name = ConnectorController.getConnectorName(wallet.name) || wallet.name
    this.id = PresetsUtil.ConnectorExplorerIds[this.name] || this.name
    this.explorerId = PresetsUtil.ConnectorExplorerIds[this.name]

    this.imageUrl = this.wallet.icon
    this.bindEvents()
  }

  // -- Public ------------------------------------------- //
  public get chains() {
    return this.wallet.chains
      .map(chainId =>
        this.requestedChains.find(
          chain => chain.id === chainId || chain.id === solanaChains[chainId]?.id
        )
      )
      .filter(Boolean) as CaipNetwork[]
  }

  public get publicKey() {
    const account = this.getAccount(false)

    if (account) {
      return new PublicKey(account.publicKey)
    }

    return undefined
  }

  public get address() {
    return this.publicKey ? fromLegacyPublicKey(this.publicKey) : undefined
  }

  public async connect(): Promise<string> {
    const feature = this.getWalletFeature(StandardConnect)
    await feature.connect().catch(err => {
      throw new UserRejectedRequestError(err)
    })

    const account = this.getAccount(true)
    const publicKey = new PublicKey(account.publicKey)
    this.emittedSessionDisconnect = false
    this.emit('connect', publicKey)

    return account.address
  }

  public async disconnect() {
    const feature = this.getWalletFeature(StandardDisconnect)

    this.handlingOwnDisconnect = true
    try {
      await feature.disconnect()
    } finally {
      this.handlingOwnDisconnect = false
    }

    this.emittedSessionDisconnect = true
    this.emit('disconnect', undefined)
  }

  public async signMessage(message: Uint8Array) {
    const feature = this.getWalletFeature(SolanaSignMessage)
    const account = this.getAccount(true)

    const [result] = await feature.signMessage({ message, account })
    if (!result) {
      throw new WalletSignMessageError('Empty result')
    }

    return result.signature
  }

  public async signTransaction<T extends AnyTransaction | AnySolanaKitTransaction>(transaction: T) {
    const feature = this.getWalletFeature(SolanaSignTransaction)
    const account = this.getAccount(true)

    const [result] = await feature.signTransaction({
      account,
      transaction: new Uint8Array(this.serializeTransaction(transaction)),
      chain: this.getActiveChainName()
    })

    if (!result) {
      throw new WalletSignTransactionError('Empty result')
    }

    this.emit('pendingTransaction', undefined)

    return this.deserializeTransaction(transaction, result.signedTransaction) as T
  }

  public async signAndSendTransaction<T extends AnyTransaction | AnySolanaKitTransaction>(
    transaction: T,
    sendOptions?: SendOptions
  ) {
    const feature = this.getWalletFeature(SolanaSignAndSendTransaction)
    const account = this.getAccount(true)

    const [result] = await feature.signAndSendTransaction({
      account,
      transaction: new Uint8Array(this.serializeTransaction(transaction)),
      options: {
        ...sendOptions,
        preflightCommitment: getCommitment(sendOptions?.preflightCommitment)
      },
      chain: this.getActiveChainName()
    })

    if (!result) {
      throw new WalletSendTransactionError('Empty result')
    }

    this.emit('pendingTransaction', undefined)

    return base58.encode(result.signature)
  }

  public async sendTransaction(
    transaction: AnyTransaction | AnySolanaKitTransaction,
    connection: Connection,
    options?: SendOptions
  ) {
    const signedTransaction = await this.signTransaction(transaction)
    const rawTransaction = isAnySolanaKitTransaction(signedTransaction)
      ? encodeSolanaKitTransaction(signedTransaction)
      : signedTransaction.serialize()
    const signature = await connection.sendRawTransaction(rawTransaction, options)

    return signature
  }

  public async signAllTransactions<T extends (AnyTransaction | AnySolanaKitTransaction)[]>(
    transactions: T
  ): Promise<T> {
    const feature = this.getWalletFeature(SolanaSignTransaction)

    const account = this.getAccount(true)
    const chain = this.getActiveChainName()

    const result = await feature.signTransaction(
      ...transactions.map(transaction => ({
        transaction: new Uint8Array(this.serializeTransaction(transaction)),
        account,
        chain
      }))
    )

    return result.map(({ signedTransaction }, index) => {
      const transaction = transactions[index]

      if (!transaction) {
        throw new WalletSignTransactionError('Invalid transaction signature response')
      }

      this.emit('pendingTransaction', undefined)

      return this.deserializeTransaction(transaction, signedTransaction)
    }) as T
  }

  public async request<T>(_args: RequestArguments): Promise<T> {
    return Promise.reject(new WalletStandardFeatureNotSupportedError('request'))
  }

  public async getAccounts() {
    return Promise.resolve(
      this.wallet.accounts.map(account => ({
        namespace: this.chain,
        address: account.address,
        type: 'eoa' as const
      }))
    )
  }

  // -- Private ------------------------------------------- //
  private serializeTransaction(transaction: AnyTransaction | AnySolanaKitTransaction) {
    if (isAnySolanaKitTransaction(transaction)) {
      return encodeSolanaKitTransaction(transaction)
    }

    return transaction.serialize({ verifySignatures: false })
  }

  private deserializeTransaction(
    originalTransaction: AnyTransaction | AnySolanaKitTransaction,
    signedTransaction: Uint8Array
  ) {
    if (isAnySolanaKitTransaction(originalTransaction)) {
      return decodeSolanaKitTransaction(signedTransaction)
    }

    if (isVersionedTransaction(originalTransaction)) {
      return VersionedTransaction.deserialize(signedTransaction)
    }

    return Transaction.from(signedTransaction)
  }

  private getAccount<Required extends boolean>(
    required?: Required
  ): Required extends true ? WalletAccount : WalletAccount | undefined {
    const account = this.wallet.accounts[0]
    if (required && !account) {
      throw new WalletAccountError()
    }

    return account as Required extends true ? WalletAccount : WalletAccount | undefined
  }

  private getWalletFeature<Name extends keyof AvailableFeatures>(feature: Name) {
    if (!(feature in this.wallet.features)) {
      throw new WalletStandardFeatureNotSupportedError(feature)
    }

    return this.wallet.features[feature] as WalletWithFeatures<
      Record<Name, AvailableFeatures[Name]>
    >['features'][Name]
  }

  private getActiveChainName() {
    const entry = Object.entries(solanaChains).find(
      ([, chain]) => chain.id === this.getActiveChain()?.id
    )

    if (!entry) {
      throw new Error('Invalid chain id')
    }

    return entry[0] as `${string}:${string}`
  }

  private bindEvents() {
    const features = this.getWalletFeature(StandardEvents)

    features.on('change', params => {
      if (!params.accounts) {
        return
      }

      const account = params.accounts[0]

      if (account) {
        this.emittedSessionDisconnect = false
        this.emit('accountsChanged', new PublicKey(account.publicKey))

        return
      }

      // Empty accounts disconnect the selected session once. disconnect() already covers a wallet switch.
      if (params.accounts.length > 0 || this.handlingOwnDisconnect) {
        return
      }

      this.emitSessionDisconnect()
    })
  }

  private emitSessionDisconnect() {
    if (this.emittedSessionDisconnect) {
      return
    }

    if (ConnectorController.getConnectorId(this.chain) !== this.id) {
      return
    }

    this.emittedSessionDisconnect = true
    this.emit('disconnect', undefined)
  }
}
