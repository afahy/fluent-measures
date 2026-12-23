---
'@afahy/fluent-measures': patch
---

Parse common numeric heights and weights with fewer temporary allocations. Skip long runs of digits and padded inches after validation, and avoid scanning runs of spaces twice. Batches without options reuse the default parser. Each result still has its own matches.
