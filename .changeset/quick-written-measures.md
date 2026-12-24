---
'@afahy/fluent-measures': patch
---

Speed up parsing written measurements and entries containing both height and weight. The parser scans the text by position without slicing off the remaining text for each token.
