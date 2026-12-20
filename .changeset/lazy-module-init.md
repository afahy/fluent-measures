---
'@afahy/fluent-measures': patch
---

Defer internal regular expression and lookup table initialization until each parser path runs, reducing module import and cold-start latency.
