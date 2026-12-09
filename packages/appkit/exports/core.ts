import { AppKit } from '../src/client/appkit-core.js'
import type {
  AppKitOptions,
  AppSignatureOptions,
  AppSignatureParams
} from '../src/utils/TypesUtil.js'
import { PACKAGE_VERSION } from './constants.js'

// -- Utils & Other -----------------------------------------------------
export type * from '@reown/appkit-controllers'
export type {
  CaipNetwork,
  CaipAddress,
  CaipNetworkId,
  CustomCaipNetwork,
  InferredCaipNetwork
} from '@reown/appkit-common'

export type CreateAppKit = Omit<AppKitOptions, 'sdkType' | 'sdkVersion' | 'basic'>

export function createAppKit(options: CreateAppKit) {
  return new AppKit({
    ...options,
    basic: true,
    sdkVersion: `html-core-${PACKAGE_VERSION}`
  })
}

export { AppKit }
export type { AppKitOptions, AppSignatureOptions, AppSignatureParams }
