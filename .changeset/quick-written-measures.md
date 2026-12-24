---
'@afahy/fluent-measures': patch
---

Speed up parsing written measurements and entries containing both height and weight. The parser scans by position and releases large normalized inputs after parsing when you raise the default length limit.
