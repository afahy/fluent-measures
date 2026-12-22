---
'@afahy/fluent-measures': patch
---

Reduce the bundle from 9.0 kB to 4.5 kB, minified and compressed with Brotli, with a smaller parser. Documented results and exported types don't change. Parsing takes longer than in 0.4.0: about 0.1 µs for a plain entry such as `180 lbs`, which took about 0.05 µs, and 0.5 to 0.9 µs for a phrase such as `five foot eleven`, which took 0.3 to 0.5 µs.

With `fuzzy: true`, `İ` written as `I` and a combining dot in an inch name after a closing quote now reads as the single character does. Such an entry gave `null` before. With `maxLength: Infinity`, a fraction with millions of digits before a curly mark no longer throws a `RangeError`.
