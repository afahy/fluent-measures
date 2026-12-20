# WebAssembly subpath

## What it does

The opt-in `@afahy/fluent-measures/wasm` subpath provides single-call (`parseMeasurementWasm`),
batch object-array (`parseMeasurementsWasm`), and columnar typed-array
(`parseMeasurementsColumnarWasm`) measurement parsing backed by a compiled WebAssembly MVP module
with exact parity to `parseMeasurement`, plus `isWasmSupported` and `getWasmBinary`.

## How a user reaches it

- Importing `@afahy/fluent-measures/wasm` via ESM `import` or CommonJS `require`.
- Single-call parsing via `parseMeasurementWasm(input, options?)`.
- Linear-memory batch parsing via `parseMeasurementsWasm(inputs, options?)` and columnar output via
  `parseMeasurementsColumnarWasm(inputs, options?)`, decoded with `CODE_TO_UNIT` and `CODE_TO_TYPE`.
- Runtime and Content Security Policy capability detection via `isWasmSupported()` and module byte
  inspection via `getWasmBinary()`.

## Where the rules are

- README.md, "WebAssembly subpath (`@afahy/fluent-measures/wasm`)"
- PARSING.md, "WebAssembly Subpath"

## How to verify it

- Source: `src/wasm.ts`, `src/wasmEmitter.ts`
- Tests: `tests/wasm.test.ts`, `tests/wasmEmitter.test.ts`, `tests/wasmCsp.test.ts`,
  `tests/wasmParity.test.ts`
