---
'@afahy/fluent-measures': patch
---

Speed up large batches on Node.js and reuse the parser across rows, including numbers with a default unit. Skip the ratio pattern for inputs without a slash and read Unicode fractions without creating a split array. Batch results keep their own entries even when a numeric property is inherited.
