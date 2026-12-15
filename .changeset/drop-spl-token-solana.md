---
'@reown/appkit-adapter-solana': patch
---

Removed the `@solana/spl-token` dependency from the Solana adapter. SPL token transfers on the web3.js path now use `@solana-program/token`, so installing the adapter no longer pulls in `bigint-buffer` (GHSA-3gc7-fjrx-p6mg). Token and Token-2022 transfers build the same instructions as before.
