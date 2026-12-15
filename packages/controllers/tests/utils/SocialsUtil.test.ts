import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ConnectorController } from '../../src/controllers/ConnectorController.js'
import { EventsController } from '../../src/controllers/EventsController.js'
import { SnackController } from '../../src/controllers/SnackController.js'
import { CoreHelperUtil } from '../../src/utils/CoreHelperUtil.js'
import { connectSocial } from '../../src/utils/SocialsUtil.js'
import { StorageUtil } from '../../src/utils/StorageUtil.js'

vi.mock('../../src/controllers/ChainController.js', () => ({
  ChainController: { setAccountProp: vi.fn(), state: { activeChain: 'eip155' } }
}))
vi.mock('../../src/controllers/ConnectorController.js', () => ({
  ConnectorController: { getAuthConnector: vi.fn() }
}))
vi.mock('../../src/controllers/EventsController.js', () => ({
  EventsController: { sendEvent: vi.fn() }
}))
vi.mock('../../src/controllers/RouterController.js', () => ({
  RouterController: { push: vi.fn() }
}))
vi.mock('../../src/controllers/SnackController.js', () => ({
  SnackController: { showError: vi.fn() }
}))
vi.mock('../../src/utils/CoreHelperUtil.js', () => ({
  CoreHelperUtil: {
    returnOpenHref: vi.fn(),
    isTelegram: vi.fn(),
    parseError: (error: Error) => error.message,
    formatTelegramSocialLoginUrl: vi.fn(),
    openHref: vi.fn()
  }
}))
vi.mock('../../src/utils/StorageUtil.js', () => ({
  StorageUtil: { setTelegramSocialProvider: vi.fn() }
}))

describe('connectSocial redirect URI', () => {
  const uri = 'https://example.invalid/redirect'
  const timeoutError = 'Social login timed out. Please try again.'
  const getSocialRedirectUri = vi.fn<(options: { provider: string }) => Promise<{ uri: string }>>()
  const popup = { close: vi.fn(), location: { href: '' } }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    popup.location.href = ''
    vi.mocked(ConnectorController.getAuthConnector).mockReturnValue({
      provider: { getSocialRedirectUri }
    } as unknown as NonNullable<ReturnType<typeof ConnectorController.getAuthConnector>>)
    vi.mocked(CoreHelperUtil.isTelegram).mockReturnValue(false)
    vi.mocked(CoreHelperUtil.returnOpenHref).mockReturnValue(popup as unknown as Window)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('closes the popup and reports one timeout without navigating on a late response', async () => {
    let resolveUri: (value: { uri: string }) => void = () => {}
    getSocialRedirectUri.mockReturnValueOnce(
      new Promise(resolve => {
        resolveUri = resolve
      })
    )
    const connection = connectSocial('google')
    await vi.advanceTimersByTimeAsync(44_999)
    expect(SnackController.showError).not.toHaveBeenCalled()
    expect(popup.close).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await connection
    expect(popup.close).toHaveBeenCalledTimes(1)
    expect(SnackController.showError).toHaveBeenCalledWith(timeoutError)
    expect(EventsController.sendEvent).toHaveBeenCalledWith({
      type: 'track',
      event: 'SOCIAL_LOGIN_ERROR',
      properties: { provider: 'google', message: timeoutError }
    })

    resolveUri({ uri })
    await vi.advanceTimersByTimeAsync(45_000)
    expect(popup.location.href).toBe('')
    expect(popup.close).toHaveBeenCalledTimes(1)
    expect(SnackController.showError).toHaveBeenCalledTimes(1)
    expect(EventsController.sendEvent).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not report a second error if the provider rejects after the timeout', async () => {
    let rejectUri: (error: Error) => void = () => {}
    getSocialRedirectUri.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectUri = reject
      })
    )
    const connection = connectSocial('google')
    await vi.advanceTimersByTimeAsync(45_000)
    await connection

    rejectUri(new Error('Late provider rejection'))
    await vi.advanceTimersByTimeAsync(45_000)
    expect(popup.close).toHaveBeenCalledTimes(1)
    expect(SnackController.showError).toHaveBeenCalledTimes(1)
    expect(SnackController.showError).toHaveBeenCalledWith(timeoutError)
    expect(EventsController.sendEvent).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('navigates the popup on success and clears the timer', async () => {
    getSocialRedirectUri.mockResolvedValueOnce({ uri })
    await connectSocial('google')

    expect(getSocialRedirectUri).toHaveBeenCalledWith({ provider: 'google' })
    expect(popup.location.href).toBe(uri)
    expect(popup.close).not.toHaveBeenCalled()
    expect(SnackController.showError).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('handles early provider rejection with no leftover timer', async () => {
    getSocialRedirectUri.mockRejectedValueOnce(new Error('Provider unavailable'))
    await connectSocial('google')

    expect(popup.close).toHaveBeenCalledTimes(1)
    expect(SnackController.showError).toHaveBeenCalledWith('Provider unavailable')
    expect(EventsController.sendEvent).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('closes the popup only once when the provider returns no URI', async () => {
    getSocialRedirectUri.mockResolvedValueOnce({ uri: '' })
    await connectSocial('google')

    expect(popup.close).toHaveBeenCalledTimes(1)
    expect(SnackController.showError).toHaveBeenCalledWith(
      'Could not fetch the social redirect uri'
    )
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not start the URI request or a timer if the popup cannot open', async () => {
    vi.mocked(CoreHelperUtil.returnOpenHref).mockReturnValueOnce(null)
    await connectSocial('google')

    expect(SnackController.showError).toHaveBeenCalledWith('Could not create social popup')
    expect(getSocialRedirectUri).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not start a timer without an auth connector', async () => {
    vi.mocked(ConnectorController.getAuthConnector).mockReturnValueOnce(undefined)
    await connectSocial('google')

    expect(CoreHelperUtil.returnOpenHref).not.toHaveBeenCalled()
    expect(getSocialRedirectUri).not.toHaveBeenCalled()
    expect(SnackController.showError).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps Telegram top-level navigation without opening a popup', async () => {
    vi.mocked(CoreHelperUtil.isTelegram).mockReturnValue(true)
    vi.mocked(CoreHelperUtil.formatTelegramSocialLoginUrl).mockReturnValue(uri)
    getSocialRedirectUri.mockResolvedValueOnce({ uri })
    await connectSocial('google')

    expect(CoreHelperUtil.returnOpenHref).not.toHaveBeenCalled()
    expect(StorageUtil.setTelegramSocialProvider).toHaveBeenCalledWith('google')
    expect(CoreHelperUtil.formatTelegramSocialLoginUrl).toHaveBeenCalledWith(uri)
    expect(CoreHelperUtil.openHref).toHaveBeenCalledWith(uri, '_top')
    expect(SnackController.showError).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})
