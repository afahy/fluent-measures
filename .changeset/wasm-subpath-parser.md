---
'@afahy/fluent-measures': minor
---

Add opt-in `@afahy/fluent-measures/wasm` subpath with a deterministic pure-TypeScript WebAssembly parser (`parseMeasurementWasm`, `parseMeasurementsWasm`, `parseMeasurementsColumnarWasm`, `isWasmSupported`, and `getWasmBinary`) using bounded 320 KiB linear memory and automatic strict-CSP fallback, while keeping the main `@afahy/fluent-measures` bundle untouched.
