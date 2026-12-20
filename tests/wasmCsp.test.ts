import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadFreshWasm(): Promise<typeof import('../src/wasm')> {
  vi.resetModules();
  return import('../src/wasm');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('WASM CSP and runtime unavailability fallback', () => {
  it('detects strict-CSP CompileError cleanly and falls back to JS with exact parity', async () => {
    const CompileError = WebAssembly.CompileError;
    vi.stubGlobal('WebAssembly', {
      ...WebAssembly,
      Module: function blockedModule(): never {
        throw new CompileError('Wasm code generation disallowed by embedder');
      },
    });

    const wasm = await loadFreshWasm();
    expect(wasm.isWasmSupported()).toBe(false);
    expect(wasm.isWasmSupported()).toBe(false);
    expect(wasm.getWasmBinary().byteLength).toBeLessThan(4096);

    expect(wasm.parseMeasurementWasm('175 cm')).toEqual({
      value: 175,
      unit: 'cm',
      type: 'height',
      raw: '175 cm',
      matches: [{ value: 175, unit: 'cm' }],
    });
    expect(wasm.parseMeasurementWasm('hello')).toBeNull();

    const inputs = ['175 cm', '180 lbs', '5\'11"', 'invalid'];
    expect(wasm.parseMeasurementsWasm(inputs)).toEqual([
      {
        value: 175,
        unit: 'cm',
        type: 'height',
        raw: '175 cm',
        matches: [{ value: 175, unit: 'cm' }],
      },
      {
        value: 180,
        unit: 'lb',
        type: 'weight',
        raw: '180 lbs',
        matches: [{ value: 180, unit: 'lb' }],
      },
      {
        value: 71,
        unit: 'in',
        type: 'height',
        raw: '5\'11"',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      },
      null,
    ]);

    const parser = await import('../src/parseMeasurement');
    const parseSpy = vi.spyOn(parser, 'parseMeasurement');
    const columnar = wasm.parseMeasurementsColumnarWasm(inputs);
    expect(parseSpy).toHaveBeenCalledTimes(4);
    parseSpy.mockRestore();
    expect(columnar.length).toBe(4);
    expect(columnar.values[0]).toBe(175);
    expect(columnar.values[1]).toBe(180);
    expect(columnar.values[2]).toBe(71);
    expect(Number.isNaN(columnar.values[3])).toBe(true);
    expect(Array.from(columnar.units)).toEqual([3, 5, 2, 0]);
    expect(Array.from(columnar.types)).toEqual([1, 2, 1, 0]);
    expect(Array.from(columnar.valid)).toEqual([1, 1, 1, 0]);
  });

  it('detects missing WebAssembly global without throwing', async () => {
    vi.stubGlobal('WebAssembly', undefined);

    const wasm = await loadFreshWasm();
    expect(wasm.isWasmSupported()).toBe(false);
    expect(wasm.parseMeasurementWasm('72.5 kg')).toEqual({
      value: 72.5,
      unit: 'kg',
      type: 'weight',
      raw: '72.5 kg',
      matches: [{ value: 72.5, unit: 'kg' }],
    });
  });

  it('degrades cleanly to JavaScript on big-endian hosts', async () => {
    const viewSpy = vi.spyOn(DataView.prototype, 'getUint32').mockReturnValueOnce(0x01000000);
    try {
      const wasm = await loadFreshWasm();
      expect(wasm.isWasmSupported()).toBe(false);
      expect(wasm.parseMeasurementWasm('175 cm')).toEqual({
        value: 175,
        unit: 'cm',
        type: 'height',
        raw: '175 cm',
        matches: [{ value: 175, unit: 'cm' }],
      });
      const batch = wasm.parseMeasurementsWasm(['175 cm', '180 lbs']);
      expect(batch.map(item => item?.value)).toEqual([175, 180]);
      const col = wasm.parseMeasurementsColumnarWasm(['175 cm', 'invalid']);
      expect(col.values[0]).toBe(175);
      expect(Number.isNaN(col.values[1])).toBe(true);
      expect(Array.from(col.valid)).toEqual([1, 0]);
    } finally {
      viewSpy.mockRestore();
    }
  });
});
