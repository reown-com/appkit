---
'@reown/appkit': minor
---

Added an `appSignature` option to `createAppKit` for Verify v4 App Signatures. Pass `{ callback }` that returns the App Signature JWT (usually from your backend) and AppKit's WalletConnect connection signs the session proposal and every request, so wallets can show your app's verified domain. Needs a `@walletconnect/universal-provider` release with `appSignature` support; ignored when you pass your own `universalProvider`.
