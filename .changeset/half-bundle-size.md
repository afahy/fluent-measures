---
'@afahy/fluent-measures': patch
---

Reduce the bundle from 9.0 kB to 4.5 kB, minified and compressed with Brotli, with a smaller parser. Documented results and exported types don't change. Parsing takes longer than in 0.4.0: about 0.1 µs for a plain entry such as `180 lbs`, which took about 0.03 µs.
