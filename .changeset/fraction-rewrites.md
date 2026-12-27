---
'@afahy/fluent-measures': patch
---

Speed up parsing fractions such as `5½ ft` and `5 11/16 in` by skipping unrelated rewrites and processing each fraction once per scan. Stop looking for a second part or suffix once a measurement reaches the end of the input.
