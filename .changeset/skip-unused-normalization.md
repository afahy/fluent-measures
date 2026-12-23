---
'@afahy/fluent-measures': patch
---

Speed up height and weight parsing by skipping unnecessary text normalization and filling the value, unit and type columns in one pass. The accepted input formats and bundle size limits stay the same.
