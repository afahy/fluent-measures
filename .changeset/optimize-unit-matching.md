---
'@afahy/fluent-measures': patch
---

Speed up unit matching by replacing linear alias scanning and DP-allocating fuzzy distance checks with precomputed `Map` lookups, first-character fuzzy bucketing, and zero-allocation 1-edit matching. Results are unchanged.
