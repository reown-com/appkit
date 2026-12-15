import { AccountState, getMintEncoder, getTokenEncoder } from '@solana-program/token'
import { address } from '@solana/kit'
import {
  type AccountInfo,
  ComputeBudgetProgram,
  PublicKey,
  type TransactionInstruction
} from '@solana/web3.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Provider } from '@reown/appkit-utils/solana'

import { createSPLTokenTransaction } from '../utils/createSPLTokenTransaction'
import { mockConnection } from './mocks/Connection'
import { TestConstants } from './util/TestConstants'

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')
const ASSOCIATED_TOKEN_PROGRAM_ID = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'
const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111'

// On-curve wallets derived from fixed seeds, so the associated token accounts below are stable.
const SENDER = new PublicKey('AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9')
const RECIPIENT = new PublicKey('9hSR6S7WPtxmTojgo6GG3k4yDPecgJY292j7xrsUGWBu')

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const USDC_SENDER_ATA = '3wvJdyFnGvaMWpbq93NU91SggiVRveULUXL6iX5VZDGP'
const USDC_RECIPIENT_ATA = 'ASZ2TDDNJG2n42TxAezqNNzwWipykHrENDKMCoLKgzup'

const PYUSD_MINT = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'
const PYUSD_SENDER_ATA = 'HDtE5uRmcouuTaFRh9ayzDiGAZ3mRo9vu8kZ5vM13W4j'
const PYUSD_RECIPIENT_ATA = '71GsRSpusM5S9e2B8GZ8GLKvLTMGRQxUNEbkTTzHoMrD'

const BASE_ACCOUNT_SIZE = 165

const mockProvider = () => {
  return {
    publicKey: new PublicKey(TestConstants.accounts[0].address)
  } as unknown as Provider
}

const mockTokenMint = USDC_MINT

function accountInfo(data: Uint8Array, owner: PublicKey): AccountInfo<Buffer> {
  return { data: Buffer.from(data), owner, lamports: 1, executable: false, rentEpoch: 0 }
}

/*
 * Token-2022 accounts with extensions are padded to the base token account size, followed by an
 * account type byte (1 = mint, 2 = token account) and the TLV-encoded extensions.
 */
function withExtensions(base: Uint8Array, accountType: number, tlv: Uint8Array) {
  const data = new Uint8Array(BASE_ACCOUNT_SIZE + 1 + tlv.length)
  data.set(base)
  data[BASE_ACCOUNT_SIZE] = accountType
  data.set(tlv, BASE_ACCOUNT_SIZE + 1)

  return data
}

function buildMintData(decimals: number, { extensions = false } = {}) {
  const base = getMintEncoder().encode({
    mintAuthority: null,
    supply: BigInt(1_000_000_000),
    decimals,
    isInitialized: true,
    freezeAuthority: null
  }) as Uint8Array

  // Mint with a 64-byte TLV entry (type 3, length 64)
  return extensions
    ? withExtensions(base, 1, new Uint8Array([3, 0, 64, 0, ...new Array(64).fill(0)]))
    : base
}

function buildTokenData(
  mint: string,
  owner: PublicKey,
  amount: bigint,
  { extensions = false } = {}
) {
  const base = getTokenEncoder().encode({
    mint: address(mint),
    owner: address(owner.toBase58()),
    amount,
    delegate: null,
    state: AccountState.Initialized,
    isNative: null,
    delegatedAmount: BigInt(0),
    closeAuthority: null
  }) as Uint8Array

  // Token account with the ImmutableOwner extension (type 7, length 0)
  return extensions ? withExtensions(base, 2, new Uint8Array([7, 0, 0, 0])) : base
}

function mockAccounts(accounts: Record<string, AccountInfo<Buffer> | null>) {
  return vi
    .fn()
    .mockImplementation(async (pubkey: PublicKey) => accounts[pubkey.toBase58()] ?? null)
}

function serialize(instruction: TransactionInstruction | undefined) {
  return {
    programId: instruction?.programId.toBase58(),
    keys: instruction?.keys.map(key => [key.pubkey.toBase58(), key.isSigner, key.isWritable]),
    data: instruction?.data.toString('hex')
  }
}

function expectedCreateAta(ata: string, mint: string, tokenProgram: PublicKey) {
  return {
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      [SENDER.toBase58(), true, true],
      [ata, false, true],
      [RECIPIENT.toBase58(), false, false],
      [mint, false, false],
      [SYSTEM_PROGRAM_ID, false, false],
      [tokenProgram.toBase58(), false, false]
    ],
    // Explicit `Create` discriminator. The ATA program treats it the same as empty data.
    data: '00'
  }
}

function expectedTransferChecked(
  source: string,
  mint: string,
  destination: string,
  tokenProgram: PublicKey,
  data: string
) {
  return {
    programId: tokenProgram.toBase58(),
    keys: [
      [source, false, true],
      [mint, false, false],
      [destination, false, true],
      [SENDER.toBase58(), true, false]
    ],
    data
  }
}

let provider = mockProvider()
let connection = mockConnection()

describe('createSPLTokenTransaction', () => {
  beforeEach(() => {
    provider = mockProvider()
    connection = mockConnection()
  })

  it('should throw error when provider has no public key', async () => {
    const providerWithoutKey = { publicKey: null } as unknown as Provider

    await expect(
      createSPLTokenTransaction({
        provider: providerWithoutKey,
        connection,
        to: TestConstants.accounts[1].address,
        amount: 10,
        tokenMint: mockTokenMint
      })
    ).rejects.toThrow('No public key found')
  })

  it('should throw error when amount is zero or negative', async () => {
    await expect(
      createSPLTokenTransaction({
        provider,
        connection,
        to: TestConstants.accounts[1].address,
        amount: 0,
        tokenMint: mockTokenMint
      })
    ).rejects.toThrow('Amount must be greater than 0')

    await expect(
      createSPLTokenTransaction({
        provider,
        connection,
        to: TestConstants.accounts[1].address,
        amount: -5,
        tokenMint: mockTokenMint
      })
    ).rejects.toThrow('Amount must be greater than 0')
  })

  it('should throw error for invalid recipient address format', async () => {
    await expect(
      createSPLTokenTransaction({
        provider,
        connection,
        to: 'invalid-address',
        amount: 10,
        tokenMint: mockTokenMint
      })
    ).rejects.toThrow('Failed to create SPL token transaction')
  })

  it('should throw error for invalid token mint format', async () => {
    await expect(
      createSPLTokenTransaction({
        provider,
        connection,
        to: TestConstants.accounts[1].address,
        amount: 10,
        tokenMint: 'invalid-mint'
      })
    ).rejects.toThrow('Failed to create SPL token transaction')
  })

  it('should throw error for empty recipient address', async () => {
    await expect(
      createSPLTokenTransaction({
        provider,
        connection,
        to: '',
        amount: 10,
        tokenMint: mockTokenMint
      })
    ).rejects.toThrow('Invalid public key input')
  })

  it('should throw error for null recipient address', async () => {
    await expect(
      createSPLTokenTransaction({
        provider,
        connection,
        to: null as any,
        amount: 10,
        tokenMint: mockTokenMint
      })
    ).rejects.toThrow('Failed to create SPL token transaction')
  })

  it('should throw error for empty token mint', async () => {
    await expect(
      createSPLTokenTransaction({
        provider,
        connection,
        to: TestConstants.accounts[1].address,
        amount: 10,
        tokenMint: ''
      })
    ).rejects.toThrow('Invalid public key input')
  })

  it('should throw error for null token mint', async () => {
    await expect(
      createSPLTokenTransaction({
        provider,
        connection,
        to: TestConstants.accounts[1].address,
        amount: 10,
        tokenMint: null as any
      })
    ).rejects.toThrow('Failed to create SPL token transaction')
  })

  it('should build a compute-budget-first transaction sized from simulation when the recipient already has a token account', async () => {
    connection.getAccountInfo = mockAccounts({
      [USDC_MINT]: accountInfo(buildMintData(6), TOKEN_PROGRAM_ID),
      [USDC_SENDER_ATA]: accountInfo(
        buildTokenData(USDC_MINT, SENDER, BigInt(1_000_000)),
        TOKEN_PROGRAM_ID
      ),
      [USDC_RECIPIENT_ATA]: accountInfo(
        buildTokenData(USDC_MINT, RECIPIENT, BigInt(0)),
        TOKEN_PROGRAM_ID
      )
    })
    connection.simulateTransaction = vi.fn().mockResolvedValue({
      value: { err: null, unitsConsumed: 405 }
    })

    const transaction = await createSPLTokenTransaction({
      provider: { publicKey: SENDER } as unknown as Provider,
      connection,
      to: RECIPIENT.toBase58(),
      amount: 0.05,
      tokenMint: USDC_MINT
    })

    expect(connection.simulateTransaction).toHaveBeenCalledTimes(1)
    expect(transaction.feePayer?.equals(SENDER)).toBe(true)
    expect(transaction.instructions).toHaveLength(3)
    expect(transaction.instructions[0]?.programId.equals(ComputeBudgetProgram.programId)).toBe(true)
    expect(transaction.instructions[1]?.programId.equals(ComputeBudgetProgram.programId)).toBe(true)

    const limitInstruction = ComputeBudgetProgram.setComputeUnitLimit({
      units: Math.ceil(405 * 1.3)
    })
    expect(transaction.instructions[1]?.data.equals(limitInstruction.data)).toBe(true)

    // 0.05 * 10^6 = 50000 (0xc350) base units, 6 decimals
    expect(serialize(transaction.instructions[2])).toEqual(
      expectedTransferChecked(
        USDC_SENDER_ATA,
        USDC_MINT,
        USDC_RECIPIENT_ATA,
        TOKEN_PROGRAM_ID,
        '0c50c300000000000006'
      )
    )
  })

  it('should include an ATA-creation instruction and size from simulation when the recipient has no token account yet', async () => {
    connection.getAccountInfo = mockAccounts({
      [USDC_MINT]: accountInfo(buildMintData(6), TOKEN_PROGRAM_ID),
      [USDC_SENDER_ATA]: accountInfo(
        buildTokenData(USDC_MINT, SENDER, BigInt(1_000_000)),
        TOKEN_PROGRAM_ID
      )
    })
    connection.simulateTransaction = vi.fn().mockResolvedValue({
      value: { err: null, unitsConsumed: 18000 }
    })

    const transaction = await createSPLTokenTransaction({
      provider: { publicKey: SENDER } as unknown as Provider,
      connection,
      to: RECIPIENT.toBase58(),
      amount: 0.05,
      tokenMint: USDC_MINT
    })

    expect(connection.simulateTransaction).toHaveBeenCalledTimes(1)
    expect(transaction.instructions).toHaveLength(4)
    expect(transaction.instructions[0]?.programId.equals(ComputeBudgetProgram.programId)).toBe(true)
    expect(transaction.instructions[1]?.programId.equals(ComputeBudgetProgram.programId)).toBe(true)

    const limitInstruction = ComputeBudgetProgram.setComputeUnitLimit({
      units: Math.ceil(18000 * 1.3)
    })
    expect(transaction.instructions[1]?.data.equals(limitInstruction.data)).toBe(true)

    expect(serialize(transaction.instructions[2])).toEqual(
      expectedCreateAta(USDC_RECIPIENT_ATA, USDC_MINT, TOKEN_PROGRAM_ID)
    )
    expect(serialize(transaction.instructions[3])).toEqual(
      expectedTransferChecked(
        USDC_SENDER_ATA,
        USDC_MINT,
        USDC_RECIPIENT_ATA,
        TOKEN_PROGRAM_ID,
        '0c50c300000000000006'
      )
    )
  })

  describe('Token-2022', () => {
    beforeEach(() => {
      connection.simulateTransaction = vi.fn().mockResolvedValue({
        value: { err: null, unitsConsumed: 1000 }
      })
    })

    it('should transfer to an existing token account of a mint with extensions', async () => {
      connection.getAccountInfo = mockAccounts({
        [PYUSD_MINT]: accountInfo(buildMintData(6, { extensions: true }), TOKEN_2022_PROGRAM_ID),
        [PYUSD_SENDER_ATA]: accountInfo(
          buildTokenData(PYUSD_MINT, SENDER, BigInt(2_000_000), { extensions: true }),
          TOKEN_2022_PROGRAM_ID
        ),
        [PYUSD_RECIPIENT_ATA]: accountInfo(
          buildTokenData(PYUSD_MINT, RECIPIENT, BigInt(0), { extensions: true }),
          TOKEN_2022_PROGRAM_ID
        )
      })

      const transaction = await createSPLTokenTransaction({
        provider: { publicKey: SENDER } as unknown as Provider,
        connection,
        to: RECIPIENT.toBase58(),
        amount: 1.5,
        tokenMint: PYUSD_MINT
      })

      expect(transaction.instructions).toHaveLength(3)
      // 1.5 * 10^6 = 1500000 (0x16e360) base units, 6 decimals
      expect(serialize(transaction.instructions[2])).toEqual(
        expectedTransferChecked(
          PYUSD_SENDER_ATA,
          PYUSD_MINT,
          PYUSD_RECIPIENT_ATA,
          TOKEN_2022_PROGRAM_ID,
          '0c60e316000000000006'
        )
      )
    })

    it('should create the recipient token account under the Token-2022 program', async () => {
      connection.getAccountInfo = mockAccounts({
        [PYUSD_MINT]: accountInfo(buildMintData(6, { extensions: true }), TOKEN_2022_PROGRAM_ID),
        [PYUSD_SENDER_ATA]: accountInfo(
          buildTokenData(PYUSD_MINT, SENDER, BigInt(2_000_000), { extensions: true }),
          TOKEN_2022_PROGRAM_ID
        )
      })

      const transaction = await createSPLTokenTransaction({
        provider: { publicKey: SENDER } as unknown as Provider,
        connection,
        to: RECIPIENT.toBase58(),
        amount: 1.5,
        tokenMint: PYUSD_MINT
      })

      expect(transaction.instructions).toHaveLength(4)
      expect(serialize(transaction.instructions[2])).toEqual(
        expectedCreateAta(PYUSD_RECIPIENT_ATA, PYUSD_MINT, TOKEN_2022_PROGRAM_ID)
      )
      expect(serialize(transaction.instructions[3])).toEqual(
        expectedTransferChecked(
          PYUSD_SENDER_ATA,
          PYUSD_MINT,
          PYUSD_RECIPIENT_ATA,
          TOKEN_2022_PROGRAM_ID,
          '0c60e316000000000006'
        )
      )
    })

    it('should decode a Token-2022 mint without extensions', async () => {
      connection.getAccountInfo = mockAccounts({
        [PYUSD_MINT]: accountInfo(buildMintData(6), TOKEN_2022_PROGRAM_ID),
        [PYUSD_SENDER_ATA]: accountInfo(
          buildTokenData(PYUSD_MINT, SENDER, BigInt(2_000_000)),
          TOKEN_2022_PROGRAM_ID
        ),
        [PYUSD_RECIPIENT_ATA]: accountInfo(
          buildTokenData(PYUSD_MINT, RECIPIENT, BigInt(0)),
          TOKEN_2022_PROGRAM_ID
        )
      })

      const transaction = await createSPLTokenTransaction({
        provider: { publicKey: SENDER } as unknown as Provider,
        connection,
        to: RECIPIENT.toBase58(),
        amount: 0.05,
        tokenMint: PYUSD_MINT
      })

      expect(serialize(transaction.instructions[2])).toEqual(
        expectedTransferChecked(
          PYUSD_SENDER_ATA,
          PYUSD_MINT,
          PYUSD_RECIPIENT_ATA,
          TOKEN_2022_PROGRAM_ID,
          '0c50c300000000000006'
        )
      )
    })
  })

  describe('account validation', () => {
    const validAccounts = (): Record<string, AccountInfo<Buffer> | null> => ({
      [USDC_MINT]: accountInfo(buildMintData(6), TOKEN_PROGRAM_ID),
      [USDC_SENDER_ATA]: accountInfo(
        buildTokenData(USDC_MINT, SENDER, BigInt(2_000_000)),
        TOKEN_PROGRAM_ID
      ),
      [USDC_RECIPIENT_ATA]: accountInfo(
        buildTokenData(USDC_MINT, RECIPIENT, BigInt(0)),
        TOKEN_PROGRAM_ID
      )
    })

    async function transfer(
      accounts: Record<string, AccountInfo<Buffer> | null>,
      { amount = 0.05, to = RECIPIENT.toBase58() } = {}
    ) {
      connection.getAccountInfo = mockAccounts(accounts)
      connection.simulateTransaction = vi.fn().mockResolvedValue({
        value: { err: null, unitsConsumed: 1000 }
      })

      return createSPLTokenTransaction({
        provider: { publicKey: SENDER } as unknown as Provider,
        connection,
        to,
        amount,
        tokenMint: USDC_MINT
      })
    }

    it('should reject a missing mint', async () => {
      await expect(transfer({ ...validAccounts(), [USDC_MINT]: null })).rejects.toThrow(
        'Failed to create SPL token transaction: Mint account not found'
      )
    })

    it('should reject a mint not owned by a token program', async () => {
      await expect(
        transfer({ ...validAccounts(), [USDC_MINT]: accountInfo(buildMintData(6), SENDER) })
      ).rejects.toThrow('Failed to create SPL token transaction: Unknown mint owner program')
    })

    it('should reject a mint account that is too short', async () => {
      await expect(
        transfer({
          ...validAccounts(),
          [USDC_MINT]: accountInfo(new Uint8Array(40), TOKEN_PROGRAM_ID)
        })
      ).rejects.toThrow('Failed to create SPL token transaction: Invalid mint account size')
    })

    it('should reject an extended mint whose account type is not a mint', async () => {
      const data = buildMintData(6, { extensions: true })
      data[BASE_ACCOUNT_SIZE] = 2

      await expect(
        transfer({ ...validAccounts(), [USDC_MINT]: accountInfo(data, TOKEN_PROGRAM_ID) })
      ).rejects.toThrow('Failed to create SPL token transaction: Invalid mint account')
    })

    it('should reject a sender without a token account', async () => {
      await expect(transfer({ ...validAccounts(), [USDC_SENDER_ATA]: null })).rejects.toThrow(
        'Failed to create SPL token transaction: Sender does not have a token account for this mint'
      )
    })

    it('should reject a transfer larger than the sender balance', async () => {
      await expect(transfer(validAccounts(), { amount: 3 })).rejects.toThrow(
        'Failed to create SPL token transaction: Insufficient token balance'
      )
    })

    it('should allow a transfer of the full sender balance', async () => {
      const transaction = await transfer(validAccounts(), { amount: 2 })

      expect(serialize(transaction.instructions[2])?.data).toBe('0c80841e000000000006')
    })

    it('should reject a sender token account owned by another program', async () => {
      await expect(
        transfer({
          ...validAccounts(),
          [USDC_SENDER_ATA]: accountInfo(
            buildTokenData(USDC_MINT, SENDER, BigInt(2_000_000)),
            TOKEN_2022_PROGRAM_ID
          )
        })
      ).rejects.toThrow(
        'Failed to create SPL token transaction: Token account is not owned by the token program'
      )
    })

    it('should reject an existing recipient account owned by another program instead of creating one', async () => {
      await expect(
        transfer({
          ...validAccounts(),
          [USDC_RECIPIENT_ATA]: accountInfo(buildTokenData(USDC_MINT, RECIPIENT, BigInt(0)), SENDER)
        })
      ).rejects.toThrow(
        'Failed to create SPL token transaction: Token account is not owned by the token program'
      )
    })

    it('should reject a recipient that is not a wallet address', async () => {
      const [pda] = PublicKey.findProgramAddressSync([Buffer.from('pda')], TOKEN_PROGRAM_ID)

      await expect(transfer(validAccounts(), { to: pda.toBase58() })).rejects.toThrow(
        'Failed to create SPL token transaction: Token owner is not a wallet address'
      )
    })
  })
})
