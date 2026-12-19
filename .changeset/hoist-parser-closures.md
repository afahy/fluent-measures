---
'@afahy/fluent-measures': patch
---

Speed up `parseMeasurement` by hoisting per-call helper closures to module scope, skipping options validation when options are omitted, and replacing the retired-options allocation loop with direct property checks. Results and thrown errors are unchanged.
