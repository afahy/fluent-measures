---
'@afahy/fluent-measures': patch
---

Speed up large batch and columnar parses on Node.js. Skip the ratio pattern when a measurement contains no slash, and read Unicode fractions with fewer allocations. Batch results keep their own entries even when a numeric property is inherited.
