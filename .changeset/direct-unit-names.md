---
'@afahy/fluent-measures': patch
---

Speed up parsing written units such as `70 kilograms`, symbols such as `180㎝`, and metric heights such as `1 m 80 cm`. Reduce temporary allocations when converting columns of inches, centimeters, pounds or kilograms.

Skip unnecessary Unicode normalization while still processing long runs of letters, numbers and combining marks one match at a time.
