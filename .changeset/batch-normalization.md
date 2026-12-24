---
'@afahy/fluent-measures': patch
---

Speed up batch and columnar parsing, especially for large arrays. Skip the ratio pattern when a measurement contains no slash, and read Unicode fractions with fewer allocations. Batch results keep their own entries even when a numeric property is inherited.
