---
'@reown/appkit-controllers': patch
---

Fixed swaps from a token without a USD price showing "Insufficient balance". The price impact calculation divided by zero and the error was reported as an insufficient balance; price impact is now left empty when a token has no USD price.
