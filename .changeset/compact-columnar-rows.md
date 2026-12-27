---
'@afahy/fluent-measures': patch
---

Speed up columnar imports by skipping unused matches for plain measurements. Read a number and its unit together in longer phrases, avoid repeated reads of number words and reject unsupported units earlier. Reusable parsers release the caller's options after validation, even when caching is enabled.
