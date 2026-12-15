import {
  TOKEN_PROGRAM_ADDRESS,
  findAssociatedTokenPda,
  getCreateAssociatedTokenInstruction,
  getMintDecoder,
  getMintSize,
  getTokenDecoder,
  getTokenSize,
  getTransferCheckedInstruction
} from '@solana-program/token'
import {
  type Address,
  type Instruction,
  address,
  createNoopSigner,
  isSignerRole,
  isWritableRole
} from '@solana/kit'
import {
  type AccountInfo,
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction
} from '@solana/web3.js'

import { SPL_COMPUTE_BUDGET_CONSTANTS } from '@reown/appkit-utils/solana'
import type { SPLTokenTransactionArgs } from '@reown/appkit-utils/solana'

import { resolveComputeBudgetInstructions } from './resolveComputeBudgetInstructions.js'

/*
 * Token-2022 accounts keep the base layout of the Token program and append extensions after a
 * one-byte account type stored at offset getTokenSize(). Multisig accounts are 355 bytes, so any
 * account of that size is rejected to avoid confusing it with an extended mint or token account.
 * These are the same checks @solana/spl-token applies in unpackMint and unpackAccount.
 */
const TOKEN_2022_PROGRAM_ADDRESS = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' as Address
const MULTISIG_SIZE = 355
const ACCOUNT_TYPE_MINT = 1
const ACCOUNT_TYPE_ACCOUNT = 2

function toTransactionInstruction(instruction: Instruction): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(instruction.programAddress),
    keys: (instruction.accounts ?? []).map(account => ({
      pubkey: new PublicKey(account.address),
      isSigner: isSignerRole(account.role),
      isWritable: isWritableRole(account.role)
    })),
    data: Buffer.from(instruction.data ?? new Uint8Array())
  })
}

function getTokenProgramAddress(mintInfo: AccountInfo<Buffer>): Address {
  const owner = mintInfo.owner.toBase58()

  if (owner === TOKEN_PROGRAM_ADDRESS || owner === TOKEN_2022_PROGRAM_ADDRESS) {
    return address(owner)
  }

  throw new Error('Unknown mint owner program')
}

function decodeMintDecimals(data: Buffer): number {
  const mintSize = getMintSize()
  const accountSize = getTokenSize()

  if (data.length < mintSize) {
    throw new Error('Invalid mint account size')
  }
  if (data.length > mintSize) {
    if (data.length <= accountSize || data.length === MULTISIG_SIZE) {
      throw new Error('Invalid mint account size')
    }
    if (data[accountSize] !== ACCOUNT_TYPE_MINT) {
      throw new Error('Invalid mint account')
    }
  }

  return getMintDecoder().decode(data).decimals
}

/**
 * Returns the token balance of a token account, or null when the account does not exist.
 * Throws when the account exists but is not a token account of the given token program.
 */
async function getTokenAccountAmount(
  connection: Connection,
  tokenAccount: Address,
  programAddress: Address
): Promise<bigint | null> {
  const info = await connection.getAccountInfo(new PublicKey(tokenAccount))

  if (!info) {
    return null
  }

  const accountSize = getTokenSize()

  if (info.owner.toBase58() !== programAddress) {
    throw new Error('Token account is not owned by the token program')
  }
  if (info.data.length < accountSize) {
    throw new Error('Invalid token account size')
  }
  if (info.data.length > accountSize) {
    if (info.data.length === MULTISIG_SIZE) {
      throw new Error('Invalid token account size')
    }
    if (info.data[accountSize] !== ACCOUNT_TYPE_ACCOUNT) {
      throw new Error('Invalid token account')
    }
  }

  return getTokenDecoder().decode(info.data).amount
}

async function getAssociatedTokenAddress(
  owner: PublicKey,
  mint: Address,
  tokenProgram: Address
): Promise<Address> {
  // Associated token accounts can only be derived for wallet addresses, not for PDAs.
  if (!PublicKey.isOnCurve(owner.toBytes())) {
    throw new Error('Token owner is not a wallet address')
  }

  const [ata] = await findAssociatedTokenPda({
    owner: address(owner.toBase58()),
    mint,
    tokenProgram
  })

  return ata
}

export async function createSPLTokenTransaction({
  provider,
  to,
  amount,
  tokenMint,
  connection
}: SPLTokenTransactionArgs): Promise<Transaction> {
  if (!provider.publicKey) {
    throw new Error('No public key found')
  }
  if (amount <= 0) {
    throw new Error('Amount must be greater than 0')
  }
  try {
    const fromPubkey = provider.publicKey
    const toPubkey = new PublicKey(to)
    const mintPubkey = new PublicKey(tokenMint)
    const mint = address(mintPubkey.toBase58())

    const mintInfo = await connection.getAccountInfo(mintPubkey)
    if (!mintInfo) {
      throw new Error('Mint account not found')
    }

    const tokenProgram = getTokenProgramAddress(mintInfo)
    const decimals = decodeMintDecimals(mintInfo.data)
    if (decimals < 0) {
      throw new Error('Invalid token decimals')
    }

    const tokenAmount = Math.floor(amount * 10 ** decimals)

    const fromTokenAccount = await getAssociatedTokenAddress(fromPubkey, mint, tokenProgram)
    const toTokenAccount = await getAssociatedTokenAddress(toPubkey, mint, tokenProgram)

    const fromBalance = await getTokenAccountAmount(connection, fromTokenAccount, tokenProgram)
    if (fromBalance === null) {
      throw new Error('Sender does not have a token account for this mint')
    }
    if (fromBalance < BigInt(tokenAmount)) {
      throw new Error('Insufficient token balance')
    }

    const shouldCreateATA =
      (await getTokenAccountAmount(connection, toTokenAccount, tokenProgram)) === null

    const signer = createNoopSigner(address(fromPubkey.toBase58()))
    const transferInstructions: TransactionInstruction[] = []

    if (shouldCreateATA) {
      transferInstructions.push(
        toTransactionInstruction(
          getCreateAssociatedTokenInstruction({
            payer: signer,
            ata: toTokenAccount,
            owner: address(toPubkey.toBase58()),
            mint,
            tokenProgram
          })
        )
      )
    }

    transferInstructions.push(
      toTransactionInstruction(
        getTransferCheckedInstruction(
          {
            source: fromTokenAccount,
            mint,
            destination: toTokenAccount,
            authority: signer,
            amount: BigInt(tokenAmount),
            decimals
          },
          { programAddress: tokenProgram }
        )
      )
    )

    const computeBudgetInstructions = await resolveComputeBudgetInstructions({
      connection,
      instructions: transferInstructions,
      feePayer: fromPubkey,
      fallbackUnitLimit: shouldCreateATA
        ? SPL_COMPUTE_BUDGET_CONSTANTS.FALLBACK_UNIT_LIMIT_WITH_ATA_CREATION
        : SPL_COMPUTE_BUDGET_CONSTANTS.FALLBACK_UNIT_LIMIT_TRANSFER_ONLY
    })

    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash()

    return new Transaction({
      feePayer: fromPubkey,
      blockhash,
      lastValidBlockHeight
    }).add(...computeBudgetInstructions, ...transferInstructions)
  } catch (error) {
    throw new Error(
      `Failed to create SPL token transaction: ${error instanceof Error ? error.message : 'Unknown error'}`
    )
  }
}
