---
'@afahy/fluent-measures': patch
---

Speed up tokenization by skipping full-width and unit-symbol form normalization on inputs without form characters and handling ASCII whitespace without falling through to the Unicode piece matcher. Results are unchanged.
