---
'@afahy/fluent-measures': patch
---

Lower the bundle size limits from 9.0 kB to 5.0 kB for ESM and 5.1 kB for CommonJS. Size Limit measures the output after esbuild bundling and minification followed by Brotli compression. Documented results and exported types don't change.

Parsing takes longer than in 0.4.0. A plain entry such as `180 lbs` and a phrase such as `five foot eleven` still take less than a microsecond on a recent laptop. The cost rises more for fractions, for marks such as `′` in `5½′`, and most of all for long text that isn't a measurement and has letters outside ASCII, which 0.4.0 rejected at once.

With `fuzzy: true`, `İ` written as `I` and a combining dot in an inch name after a closing quote now reads as the single character does. Such an entry gave `null` before. With `maxLength: Infinity`, a fraction with millions of digits no longer throws a `RangeError`.
