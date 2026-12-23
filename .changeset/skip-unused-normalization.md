---
'@afahy/fluent-measures': patch
---

Speed up height and weight parsing by skipping unnecessary text normalization and filling the value, unit and type columns in one pass. Keep each match in place when instrumentation starts a nested parse. The accepted input formats and bundle size limits stay the same.
