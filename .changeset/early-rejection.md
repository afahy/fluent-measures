---
'@afahy/fluent-measures': patch
---

Reject missing values such as `N/A` and quoted entries such as `“180 cm”` before tokenizing them. Reuse the prefix check across rows and skip unnecessary normalization for invalid fields such as `0x10`.
