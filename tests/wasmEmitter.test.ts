import { describe, expect, it } from 'vitest';
import {
  CHUNK_ITEMS,
  DATA_CAPACITY,
  DATA_OFFSET,
  FALLBACK_OFFSET,
  MEMORY_BYTES,
  MEMORY_PAGES,
  OFFSETS_OFFSET,
  OUT_STATUS_OFFSET,
  OUT_TYPE_OFFSET,
  OUT_U1_OFFSET,
  OUT_U2_OFFSET,
  OUT_UNIT_OFFSET,
  OUT_V1_OFFSET,
  OUT_V2_OFFSET,
  OUT_VALID_OFFSET,
  OUT_VALUES_OFFSET,
  STATUS_COMPOUND,
  STATUS_FALLBACK,
  STATUS_NULL,
  STATUS_SCALAR,
  emitParserWasm,
} from '../src/wasmEmitter';

interface DirectWasmExports {
  memory: WebAssembly.Memory;
  parseOne: (len: number, onlyType: number, defaultUnit: number, normalizedUnit: number) => number;
  parseBatch: (
    count: number,
    onlyType: number,
    defaultUnit: number,
    normalizedUnit: number
  ) => number;
}

function instantiateDirect(): {
  exports: DirectWasmExports;
  memU8: Uint8Array;
  offsets: Uint32Array;
  outValues: Float64Array;
  outV1: Float64Array;
  outV2: Float64Array;
  fallbacks: Uint32Array;
  outStatus: Uint8Array;
  outUnit: Uint8Array;
  outType: Uint8Array;
  outValid: Uint8Array;
  outU1: Uint8Array;
  outU2: Uint8Array;
} {
  const bytes = emitParserWasm();
  const mod = new WebAssembly.Module(bytes);
  const instance = new WebAssembly.Instance(mod);
  const exports = instance.exports as unknown as DirectWasmExports;
  const buf = exports.memory.buffer;
  return {
    exports,
    memU8: new Uint8Array(buf),
    offsets: new Uint32Array(buf, OFFSETS_OFFSET, CHUNK_ITEMS + 1),
    outValues: new Float64Array(buf, OUT_VALUES_OFFSET, CHUNK_ITEMS),
    outV1: new Float64Array(buf, OUT_V1_OFFSET, CHUNK_ITEMS),
    outV2: new Float64Array(buf, OUT_V2_OFFSET, CHUNK_ITEMS),
    fallbacks: new Uint32Array(buf, FALLBACK_OFFSET, CHUNK_ITEMS),
    outStatus: new Uint8Array(buf, OUT_STATUS_OFFSET, CHUNK_ITEMS),
    outUnit: new Uint8Array(buf, OUT_UNIT_OFFSET, CHUNK_ITEMS),
    outType: new Uint8Array(buf, OUT_TYPE_OFFSET, CHUNK_ITEMS),
    outValid: new Uint8Array(buf, OUT_VALID_OFFSET, CHUNK_ITEMS),
    outU1: new Uint8Array(buf, OUT_U1_OFFSET, CHUNK_ITEMS),
    outU2: new Uint8Array(buf, OUT_U2_OFFSET, CHUNK_ITEMS),
  };
}

function writeAscii(memU8: Uint8Array, offset: number, text: string): number {
  for (let i = 0; i < text.length; i++) memU8[offset + i] = text.charCodeAt(i);
  return text.length;
}

describe('emitParserWasm direct WebAssembly module verification', () => {
  it('lays out non-overlapping, properly aligned memory regions within fixed pages', () => {
    expect(MEMORY_BYTES).toBe(MEMORY_PAGES * 65536);
    expect(OFFSETS_OFFSET).toBe(256);
    expect(OUT_VALUES_OFFSET).toBe(OFFSETS_OFFSET + (CHUNK_ITEMS + 2) * 4);
    expect(OUT_VALUES_OFFSET % 8).toBe(0);
    expect(OUT_V1_OFFSET).toBe(OUT_VALUES_OFFSET + CHUNK_ITEMS * 8);
    expect(OUT_V2_OFFSET).toBe(OUT_V1_OFFSET + CHUNK_ITEMS * 8);
    expect(FALLBACK_OFFSET).toBe(OUT_V2_OFFSET + CHUNK_ITEMS * 8);
    expect(OUT_STATUS_OFFSET).toBe(FALLBACK_OFFSET + CHUNK_ITEMS * 4);
    expect(OUT_UNIT_OFFSET).toBe(OUT_STATUS_OFFSET + CHUNK_ITEMS);
    expect(OUT_TYPE_OFFSET).toBe(OUT_UNIT_OFFSET + CHUNK_ITEMS);
    expect(OUT_VALID_OFFSET).toBe(OUT_TYPE_OFFSET + CHUNK_ITEMS);
    expect(OUT_U1_OFFSET).toBe(OUT_VALID_OFFSET + CHUNK_ITEMS);
    expect(OUT_U2_OFFSET).toBe(OUT_U1_OFFSET + CHUNK_ITEMS);
    expect(DATA_OFFSET).toBe(OUT_U2_OFFSET + CHUNK_ITEMS);
    expect(DATA_CAPACITY).toBe(MEMORY_BYTES - DATA_OFFSET);
  });

  it('populates the static data table with only >= 4-letter unit aliases before OFFSETS_OFFSET', () => {
    const vm = instantiateDirect();
    const entries: { len: number; code: number }[] = [];
    let ptr = 0;
    while (vm.memU8[ptr] !== 0) {
      const len = vm.memU8[ptr];
      const code = vm.memU8[ptr + 1];
      entries.push({ len, code });
      ptr += len + 2;
    }
    expect(ptr).toBeLessThan(OFFSETS_OFFSET);
    expect(entries.length).toBe(20);
    expect(entries.every(entry => entry.len >= 4)).toBe(true);
  });

  it('executes parseOne directly for short/long units, compounds, bare defaults, nulls, and fallbacks', () => {
    const vm = instantiateDirect();

    const len1 = writeAscii(vm.memU8, DATA_OFFSET, '175 centimeters');
    expect(vm.exports.parseOne(len1, 0, 0, 0)).toBe(STATUS_SCALAR);
    expect(vm.outValues[0]).toBe(175);
    expect(vm.outV1[0]).toBe(175);
    expect(vm.outUnit[0]).toBe(3);
    expect(vm.outType[0]).toBe(1);
    expect(vm.outValid[0]).toBe(1);
    expect(vm.outU1[0]).toBe(3);

    const len2 = writeAscii(vm.memU8, DATA_OFFSET, '70 kilogrammes');
    expect(vm.exports.parseOne(len2, 0, 0, 5)).toBe(STATUS_SCALAR);
    expect(vm.outValues[0]).toBe(70 / 0.45359237);
    expect(vm.outUnit[0]).toBe(5);
    expect(vm.outType[0]).toBe(2);
    expect(vm.outU1[0]).toBe(6);

    const len3 = writeAscii(vm.memU8, DATA_OFFSET, '6 foot');
    expect(vm.exports.parseOne(len3, 0, 0, 0)).toBe(STATUS_SCALAR);
    expect(vm.outValues[0]).toBe(6);
    expect(vm.outUnit[0]).toBe(1);

    const len4 = writeAscii(vm.memU8, DATA_OFFSET, '5 feet 11 inches');
    expect(vm.exports.parseOne(len4, 0, 0, 3)).toBe(STATUS_COMPOUND);
    expect(vm.outValues[0]).toBe(5 * 12 * 2.54 + 11 * 2.54);
    expect(vm.outV1[0]).toBe(5);
    expect(vm.outV2[0]).toBe(11);
    expect(vm.outU1[0]).toBe(1);
    expect(vm.outU2[0]).toBe(2);

    const len5 = writeAscii(vm.memU8, DATA_OFFSET, '72');
    expect(vm.exports.parseOne(len5, 0, 2, 3)).toBe(STATUS_SCALAR);
    expect(vm.outValues[0]).toBe(72 * 2.54);
    expect(vm.outUnit[0]).toBe(3);
    expect(vm.outU1[0]).toBe(2);

    const len6 = writeAscii(vm.memU8, DATA_OFFSET, '5 ft 12');
    expect(vm.exports.parseOne(len6, 0, 0, 0)).toBe(STATUS_NULL);
    expect(vm.outValid[0]).toBe(0);
    expect(Number.isNaN(vm.outValues[0])).toBe(true);

    const len7 = writeAscii(vm.memU8, DATA_OFFSET, '180 unknown');
    expect(vm.exports.parseOne(len7, 0, 0, 0)).toBe(STATUS_FALLBACK);
    expect(vm.outStatus[0]).toBe(STATUS_FALLBACK);

    const len8 = writeAscii(vm.memU8, DATA_OFFSET, '180 lb');
    expect(vm.exports.parseOne(len8, 0, 0, 0)).toBe(STATUS_SCALAR);
    expect(vm.outValues[0]).toBe(180);
    expect(vm.outUnit[0]).toBe(5);
  });

  it('executes parseBatch directly across all 4,096 slots including boundary offsets and fallbacks', () => {
    const vm = instantiateDirect();
    let pos = DATA_OFFSET;
    vm.offsets[0] = pos;
    for (let slot = 0; slot < CHUNK_ITEMS; slot++) {
      const text =
        slot === CHUNK_ITEMS - 1
          ? '5 ft 11 in'
          : slot === CHUNK_ITEMS - 2
            ? 'bad'
            : slot % 2 === 0
              ? '175 cm'
              : '180 lbs';
      pos += writeAscii(vm.memU8, pos, text);
      vm.offsets[slot + 1] = pos;
    }

    const fbCount = vm.exports.parseBatch(CHUNK_ITEMS, 0, 0, 0);
    expect(fbCount).toBe(1);
    expect(vm.fallbacks[0]).toBe(CHUNK_ITEMS - 2);
    expect(vm.outStatus[0]).toBe(STATUS_SCALAR);
    expect(vm.outValues[0]).toBe(175);
    expect(vm.outStatus[CHUNK_ITEMS - 2]).toBe(STATUS_FALLBACK);
    expect(vm.outStatus[CHUNK_ITEMS - 1]).toBe(STATUS_COMPOUND);
    expect(vm.outValues[CHUNK_ITEMS - 1]).toBe(71);
    expect(vm.outU1[CHUNK_ITEMS - 1]).toBe(1);
    expect(vm.outU2[CHUNK_ITEMS - 1]).toBe(2);
  });
});
