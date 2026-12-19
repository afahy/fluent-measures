---
'@afahy/fluent-measures': patch
---

Speed up tokenization on plain ASCII numbers, lowercase words, and pair-separating commas and slashes by replacing hot-path regular expressions with character-code checks while keeping parser output unchanged.
