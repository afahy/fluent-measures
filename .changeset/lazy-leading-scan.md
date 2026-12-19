---
'@afahy/fluent-measures': patch
---

Reject invalid leading inputs before tokenizing and scan remaining tokens lazily on demand so prose, quote-wrapped strings, negative numbers and long invalid inputs return `null` faster. Results are unchanged.
