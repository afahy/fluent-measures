---
'@afahy/fluent-measures': patch
---

Add a single-pass ASCII fast path in `parseMeasurement` for common plain-ASCII scalar, compound, and bare-number inputs without allocating intermediate tokens or invoking regular expressions.
