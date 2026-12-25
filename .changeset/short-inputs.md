---
'@afahy/fluent-measures': patch
---

Speed up parsing of short measurements with full-width characters or non-breaking spaces. Reject entries such as `N/A` as soon as the parser recognizes an unknown first token.
