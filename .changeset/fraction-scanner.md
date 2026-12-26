---
'@afahy/fluent-measures': patch
---

Speed up parsing fractions such as `5½ ft` and `5 1/2 ft` by skipping unrelated text rewrites. Stop scanning as soon as the parser reaches the end of the input.
