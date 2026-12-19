---
'@afahy/fluent-measures': patch
---

Speed up number parsing in `parseMeasurement` by reading number tokens in a single pass without intermediate array/object allocations and adding a zero-allocation fast path for standalone numeric digit tokens.
