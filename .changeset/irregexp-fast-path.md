---
'@afahy/fluent-measures': patch
---

Speed up `parseMeasurement` with a lazily compiled linear-time regular-expression fast path for measurements with introducers, qualifiers, comma decimals, Unicode quote and prime marks, hyphenated or comma-joined compounds, and trailing `tall` or periods. Results are unchanged.
