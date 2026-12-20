import { UNIT_ALIASES } from './units';
import type { Unit } from './types';

export const MEMORY_PAGES = 5;
export const MEMORY_BYTES = MEMORY_PAGES * 65536;
export const CHUNK_ITEMS = 4096;

export const OFFSETS_OFFSET = 256;
export const OUT_VALUES_OFFSET = OFFSETS_OFFSET + (CHUNK_ITEMS + 2) * 4;
export const OUT_V1_OFFSET = OUT_VALUES_OFFSET + CHUNK_ITEMS * 8;
export const OUT_V2_OFFSET = OUT_V1_OFFSET + CHUNK_ITEMS * 8;
export const FALLBACK_OFFSET = OUT_V2_OFFSET + CHUNK_ITEMS * 8;
export const OUT_STATUS_OFFSET = FALLBACK_OFFSET + CHUNK_ITEMS * 4;
export const OUT_UNIT_OFFSET = OUT_STATUS_OFFSET + CHUNK_ITEMS;
export const OUT_TYPE_OFFSET = OUT_UNIT_OFFSET + CHUNK_ITEMS;
export const OUT_VALID_OFFSET = OUT_TYPE_OFFSET + CHUNK_ITEMS;
export const OUT_U1_OFFSET = OUT_VALID_OFFSET + CHUNK_ITEMS;
export const OUT_U2_OFFSET = OUT_U1_OFFSET + CHUNK_ITEMS;
export const DATA_OFFSET = OUT_U2_OFFSET + CHUNK_ITEMS;
export const DATA_CAPACITY = MEMORY_BYTES - DATA_OFFSET;

export const STATUS_NULL = 0;
export const STATUS_SCALAR = 1;
export const STATUS_COMPOUND = 2;
export const STATUS_FALLBACK = 3;

export const UNIT_CODE_BY_NAME: Readonly<Record<Unit, 1 | 2 | 3 | 4 | 5 | 6>> = Object.assign(
  Object.create(null) as object,
  { ft: 1, in: 2, cm: 3, m: 4, lb: 5, kg: 6 } as const
);

const I32 = 0x7f;
const F64 = 0x7c;
const VOID = 0x40;

const OP_BLOCK = 0x02;
const OP_LOOP = 0x03;
const OP_IF = 0x04;
const OP_ELSE = 0x05;
const OP_END = 0x0b;
const OP_BR = 0x0c;
const OP_BR_IF = 0x0d;
const OP_RETURN = 0x0f;
const OP_CALL = 0x10;
const OP_SELECT = 0x1b;

const OP_LOCAL_GET = 0x20;
const OP_LOCAL_SET = 0x21;
const OP_LOCAL_TEE = 0x22;
const OP_GLOBAL_GET = 0x23;
const OP_GLOBAL_SET = 0x24;

const OP_I32_LOAD = 0x28;
const OP_I32_LOAD8_U = 0x2d;
const OP_I32_STORE = 0x36;
const OP_F64_STORE = 0x39;
const OP_I32_STORE8 = 0x3a;

const OP_I32_CONST = 0x41;
const OP_F64_CONST = 0x44;

const OP_I32_EQZ = 0x45;
const OP_I32_EQ = 0x46;
const OP_I32_NE = 0x47;
const OP_I32_LT_U = 0x49;
const OP_I32_GT_U = 0x4b;
const OP_I32_LE_U = 0x4d;
const OP_I32_GE_U = 0x4f;

const OP_F64_EQ = 0x61;
const OP_F64_NE = 0x62;
const OP_F64_GT = 0x64;
const OP_F64_GE = 0x66;

const OP_I32_ADD = 0x6a;
const OP_I32_SUB = 0x6b;
const OP_I32_OR = 0x72;
const OP_I32_SHL = 0x74;

const OP_F64_TRUNC = 0x9d;
const OP_F64_ADD = 0xa0;
const OP_F64_MUL = 0xa2;
const OP_F64_DIV = 0xa3;
const OP_F64_CONVERT_I32_U = 0xb8;

const FN_SKIP_SPACES = 0;
const FN_SCAN_NUMBER = 1;
const FN_SCAN_UNIT = 2;
const FN_CONVERT = 3;
const FN_WRITE_EMPTY = 4;
const FN_PARSE_ENTRY = 5;
const FN_PARSE_ONE = 6;
const FN_PARSE_BATCH = 7;

const F64_BUF = new ArrayBuffer(8);
const F64_VIEW = new DataView(F64_BUF);
const F64_BYTES = new Uint8Array(F64_BUF);

function uleb(out: number[], value: number): void {
  let v = value;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) byte |= 0x80;
    out.push(byte);
  } while (v !== 0);
}

function slebNonNegative(out: number[], value: number): void {
  let v = value;
  for (;;) {
    const byte = v & 0x7f;
    v >>>= 7;
    if (v === 0 && (byte & 0x40) === 0) {
      out.push(byte);
      return;
    }
    out.push(byte | 0x80);
  }
}

function section(id: number, payload: number[]): number[] {
  const out = [id];
  uleb(out, payload.length);
  out.push(...payload);
  return out;
}

function vec(items: number[][]): number[] {
  const out: number[] = [];
  uleb(out, items.length);
  for (const item of items) out.push(...item);
  return out;
}

function asciiBytes(text: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) bytes.push(text.charCodeAt(i));
  return bytes;
}

function i32Const(value: number): number[] {
  const out = [OP_I32_CONST];
  slebNonNegative(out, value);
  return out;
}

function f64Const(value: number): number[] {
  F64_VIEW.setFloat64(0, value, true);
  return [OP_F64_CONST, ...F64_BYTES];
}

function memOp(opcode: number, align: number, offset: number): number[] {
  const out = [opcode, align];
  uleb(out, offset);
  return out;
}

function funcBody(locals: [count: number, type: number][], code: number[]): number[] {
  const body: number[] = [];
  uleb(body, locals.length);
  for (const [count, type] of locals) {
    uleb(body, count);
    body.push(type);
  }
  body.push(...code, OP_END);
  const out: number[] = [];
  uleb(out, body.length);
  out.push(...body);
  return out;
}

function buildLongUnitTable(): number[] {
  const data: number[] = [];
  for (const group of [UNIT_ALIASES.height, UNIT_ALIASES.weight]) {
    for (const aliases of group) {
      const code = UNIT_CODE_BY_NAME[aliases[0]];
      for (const alias of aliases) {
        if (alias.length >= 4) {
          data.push(alias.length, code, ...asciiBytes(alias));
        }
      }
    }
  }
  return data;
}

function emitIsAsciiLetter(codeLocal: number): number[] {
  return [
    OP_LOCAL_GET,
    codeLocal,
    ...i32Const(32),
    OP_I32_OR,
    ...i32Const(97),
    OP_I32_SUB,
    ...i32Const(25),
    OP_I32_LE_U,
  ];
}

function emitSkipSpaces(): number[] {
  const pos = 0;
  const end = 1;
  const ch = 2;
  return funcBody(
    [[1, I32]],
    [
      OP_BLOCK,
      VOID,
      OP_LOOP,
      VOID,
      OP_LOCAL_GET,
      pos,
      OP_LOCAL_GET,
      end,
      OP_I32_GE_U,
      OP_BR_IF,
      1,
      OP_LOCAL_GET,
      pos,
      ...memOp(OP_I32_LOAD8_U, 0, 0),
      OP_LOCAL_TEE,
      ch,
      ...i32Const(32),
      OP_I32_NE,
      OP_LOCAL_GET,
      ch,
      ...i32Const(9),
      OP_I32_SUB,
      ...i32Const(4),
      OP_I32_GT_U,
      OP_I32_ADD,
      ...i32Const(2),
      OP_I32_EQ,
      OP_BR_IF,
      1,
      OP_LOCAL_GET,
      pos,
      ...i32Const(1),
      OP_I32_ADD,
      OP_LOCAL_SET,
      pos,
      OP_BR,
      0,
      OP_END,
      OP_END,
      OP_LOCAL_GET,
      pos,
    ]
  );
}

function emitScanNumber(): number[] {
  const pos = 0;
  const end = 1;
  const ch = 2;
  const digits = 3;
  const mantissa = 4;
  const scale = 5;
  return funcBody(
    [
      [2, I32],
      [2, F64],
    ],
    [
      OP_BLOCK,
      VOID,
      OP_LOOP,
      VOID,
      OP_LOCAL_GET,
      pos,
      OP_LOCAL_GET,
      end,
      OP_I32_GE_U,
      OP_BR_IF,
      1,
      OP_LOCAL_GET,
      pos,
      ...memOp(OP_I32_LOAD8_U, 0, 0),
      OP_LOCAL_TEE,
      ch,
      ...i32Const(48),
      OP_I32_SUB,
      ...i32Const(9),
      OP_I32_LE_U,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      digits,
      ...i32Const(1),
      OP_I32_ADD,
      OP_LOCAL_TEE,
      digits,
      ...i32Const(15),
      OP_I32_GT_U,
      OP_IF,
      VOID,
      ...f64Const(NaN),
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      mantissa,
      ...f64Const(10),
      OP_F64_MUL,
      OP_LOCAL_GET,
      ch,
      ...i32Const(48),
      OP_I32_SUB,
      OP_F64_CONVERT_I32_U,
      OP_F64_ADD,
      OP_LOCAL_SET,
      mantissa,
      OP_LOCAL_GET,
      scale,
      ...f64Const(10),
      OP_F64_MUL,
      OP_LOCAL_SET,
      scale,
      OP_LOCAL_GET,
      pos,
      ...i32Const(1),
      OP_I32_ADD,
      OP_LOCAL_SET,
      pos,
      OP_BR,
      1,
      OP_END,
      OP_LOCAL_GET,
      ch,
      ...i32Const(46),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      scale,
      ...f64Const(0),
      OP_F64_EQ,
      OP_IF,
      VOID,
      ...f64Const(1),
      OP_LOCAL_SET,
      scale,
      OP_LOCAL_GET,
      pos,
      ...i32Const(1),
      OP_I32_ADD,
      OP_LOCAL_SET,
      pos,
      OP_BR,
      2,
      OP_END,
      OP_END,
      OP_END,
      OP_END,
      OP_LOCAL_GET,
      digits,
      OP_I32_EQZ,
      OP_LOCAL_GET,
      scale,
      ...f64Const(1),
      OP_F64_EQ,
      OP_I32_OR,
      OP_IF,
      VOID,
      ...f64Const(NaN),
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      pos,
      OP_GLOBAL_SET,
      0,
      OP_LOCAL_GET,
      scale,
      ...f64Const(0),
      OP_F64_NE,
      OP_IF,
      F64,
      OP_LOCAL_GET,
      mantissa,
      OP_LOCAL_GET,
      scale,
      OP_F64_DIV,
      OP_ELSE,
      OP_LOCAL_GET,
      mantissa,
      OP_END,
    ]
  );
}

function emitScanUnit(): number[] {
  const pos = 0;
  const end = 1;
  const hadSpace = 2;
  const ch = 3;
  const uEnd = 4;
  const uLen = 5;
  const pair = 6;
  const ptr = 7;
  const entryLen = 8;
  const k = 9;
  const chTmp = 10;

  return funcBody(
    [[8, I32]],
    [
      OP_LOCAL_GET,
      pos,
      ...memOp(OP_I32_LOAD8_U, 0, 0),
      OP_LOCAL_TEE,
      ch,
      ...i32Const(39),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      pos,
      ...i32Const(1),
      OP_I32_ADD,
      OP_LOCAL_TEE,
      uEnd,
      OP_LOCAL_GET,
      end,
      OP_I32_LT_U,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      uEnd,
      ...memOp(OP_I32_LOAD8_U, 0, 0),
      ...i32Const(39),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      hadSpace,
      OP_IF,
      VOID,
      ...i32Const(0),
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      pos,
      ...i32Const(2),
      OP_I32_ADD,
      OP_GLOBAL_SET,
      0,
      ...i32Const(2),
      OP_RETURN,
      OP_END,
      OP_END,
      OP_LOCAL_GET,
      uEnd,
      OP_GLOBAL_SET,
      0,
      ...i32Const(1),
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      ch,
      ...i32Const(34),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      pos,
      ...i32Const(1),
      OP_I32_ADD,
      OP_GLOBAL_SET,
      0,
      ...i32Const(2),
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      ch,
      ...i32Const(35),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      hadSpace,
      OP_IF,
      VOID,
      ...i32Const(0),
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      pos,
      ...i32Const(1),
      OP_I32_ADD,
      OP_GLOBAL_SET,
      0,
      ...i32Const(5),
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      pos,
      OP_LOCAL_SET,
      uEnd,
      OP_BLOCK,
      VOID,
      OP_LOOP,
      VOID,
      OP_LOCAL_GET,
      uEnd,
      OP_LOCAL_GET,
      end,
      OP_I32_GE_U,
      OP_BR_IF,
      1,
      OP_LOCAL_GET,
      uEnd,
      ...memOp(OP_I32_LOAD8_U, 0, 0),
      OP_LOCAL_SET,
      chTmp,
      ...emitIsAsciiLetter(chTmp),
      OP_I32_EQZ,
      OP_BR_IF,
      1,
      OP_LOCAL_GET,
      uEnd,
      ...i32Const(1),
      OP_I32_ADD,
      OP_LOCAL_SET,
      uEnd,
      OP_BR,
      0,
      OP_END,
      OP_END,

      OP_LOCAL_GET,
      uEnd,
      OP_LOCAL_GET,
      pos,
      OP_I32_SUB,
      OP_LOCAL_TEE,
      uLen,
      OP_I32_EQZ,
      OP_IF,
      VOID,
      ...i32Const(0),
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      uEnd,
      OP_GLOBAL_SET,
      0,

      OP_LOCAL_GET,
      uLen,
      ...i32Const(1),
      OP_I32_EQ,
      OP_IF,
      VOID,
      ...i32Const(4),
      ...i32Const(0),
      OP_LOCAL_GET,
      ch,
      ...i32Const(32),
      OP_I32_OR,
      ...i32Const(109),
      OP_I32_EQ,
      OP_SELECT,
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      uLen,
      ...i32Const(3),
      OP_I32_LE_U,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      uLen,
      ...i32Const(3),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      pos,
      ...memOp(OP_I32_LOAD8_U, 0, 2),
      ...i32Const(32),
      OP_I32_OR,
      ...i32Const(115),
      OP_I32_NE,
      OP_IF,
      VOID,
      ...i32Const(0),
      OP_RETURN,
      OP_END,
      OP_END,
      OP_LOCAL_GET,
      ch,
      ...i32Const(32),
      OP_I32_OR,
      ...i32Const(8),
      OP_I32_SHL,
      OP_LOCAL_GET,
      pos,
      ...memOp(OP_I32_LOAD8_U, 0, 1),
      ...i32Const(32),
      OP_I32_OR,
      OP_I32_OR,
      OP_LOCAL_TEE,
      pair,
      ...i32Const(0x6c62),
      OP_I32_EQ,
      OP_IF,
      VOID,
      ...i32Const(5),
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      pair,
      ...i32Const(0x636d),
      OP_I32_EQ,
      OP_IF,
      VOID,
      ...i32Const(3),
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      pair,
      ...i32Const(0x6b67),
      OP_I32_EQ,
      OP_IF,
      VOID,
      ...i32Const(6),
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      uLen,
      ...i32Const(2),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      pair,
      ...i32Const(0x6674),
      OP_I32_EQ,
      OP_IF,
      VOID,
      ...i32Const(1),
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      pair,
      ...i32Const(0x696e),
      OP_I32_EQ,
      OP_IF,
      VOID,
      ...i32Const(2),
      OP_RETURN,
      OP_END,
      OP_END,
      ...i32Const(0),
      OP_RETURN,
      OP_END,

      OP_BLOCK,
      VOID,
      OP_LOOP,
      VOID,
      OP_LOCAL_GET,
      ptr,
      ...memOp(OP_I32_LOAD8_U, 0, 0),
      OP_LOCAL_TEE,
      entryLen,
      OP_I32_EQZ,
      OP_BR_IF,
      1,
      OP_LOCAL_GET,
      entryLen,
      OP_LOCAL_GET,
      uLen,
      OP_I32_EQ,
      OP_IF,
      VOID,
      ...i32Const(0),
      OP_LOCAL_SET,
      k,
      OP_BLOCK,
      VOID,
      OP_LOOP,
      VOID,
      OP_LOCAL_GET,
      k,
      OP_LOCAL_GET,
      uLen,
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      ptr,
      ...memOp(OP_I32_LOAD8_U, 0, 1),
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      pos,
      OP_LOCAL_GET,
      k,
      OP_I32_ADD,
      ...memOp(OP_I32_LOAD8_U, 0, 0),
      ...i32Const(32),
      OP_I32_OR,
      OP_LOCAL_GET,
      ptr,
      OP_LOCAL_GET,
      k,
      OP_I32_ADD,
      ...memOp(OP_I32_LOAD8_U, 0, 2),
      OP_I32_NE,
      OP_BR_IF,
      1,
      OP_LOCAL_GET,
      k,
      ...i32Const(1),
      OP_I32_ADD,
      OP_LOCAL_SET,
      k,
      OP_BR,
      0,
      OP_END,
      OP_END,
      OP_END,
      OP_LOCAL_GET,
      ptr,
      OP_LOCAL_GET,
      entryLen,
      OP_I32_ADD,
      ...i32Const(2),
      OP_I32_ADD,
      OP_LOCAL_SET,
      ptr,
      OP_BR,
      0,
      OP_END,
      OP_END,
      ...i32Const(0),
    ]
  );
}

function emitConvert(): number[] {
  const val = 0;
  const from = 1;
  const to = 2;
  return funcBody(
    [],
    [
      OP_LOCAL_GET,
      from,
      OP_LOCAL_GET,
      to,
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      from,
      ...i32Const(5),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      ...f64Const(0.45359237),
      OP_F64_MUL,
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      from,
      ...i32Const(6),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      ...f64Const(0.45359237),
      OP_F64_DIV,
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      from,
      ...i32Const(1),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      ...f64Const(12),
      OP_F64_MUL,
      OP_LOCAL_SET,
      val,
      OP_LOCAL_GET,
      to,
      ...i32Const(2),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      val,
      ...f64Const(2.54),
      OP_F64_MUL,
      OP_LOCAL_SET,
      val,
      OP_LOCAL_GET,
      to,
      ...i32Const(3),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      val,
      ...f64Const(100),
      OP_F64_DIV,
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      from,
      ...i32Const(2),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      to,
      ...i32Const(1),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      ...f64Const(12),
      OP_F64_DIV,
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      val,
      ...f64Const(2.54),
      OP_F64_MUL,
      OP_LOCAL_SET,
      val,
      OP_LOCAL_GET,
      to,
      ...i32Const(3),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      val,
      ...f64Const(100),
      OP_F64_DIV,
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      from,
      ...i32Const(3),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      to,
      ...i32Const(1),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      ...f64Const(30.48),
      OP_F64_DIV,
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      to,
      ...i32Const(2),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      ...f64Const(2.54),
      OP_F64_DIV,
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      val,
      ...f64Const(100),
      OP_F64_DIV,
      OP_RETURN,
      OP_END,

      OP_LOCAL_GET,
      val,
      ...f64Const(100),
      OP_F64_MUL,
      OP_LOCAL_SET,
      val,
      OP_LOCAL_GET,
      to,
      ...i32Const(3),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      to,
      ...i32Const(2),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      ...f64Const(2.54),
      OP_F64_DIV,
      OP_RETURN,
      OP_END,
      OP_LOCAL_GET,
      val,
      ...f64Const(30.48),
      OP_F64_DIV,
    ]
  );
}

function emitWriteEmpty(): number[] {
  const slot = 0;
  const status = 1;
  return funcBody(
    [],
    [
      OP_LOCAL_GET,
      slot,
      ...i32Const(3),
      OP_I32_SHL,
      ...f64Const(NaN),
      ...memOp(OP_F64_STORE, 3, OUT_VALUES_OFFSET),
      OP_LOCAL_GET,
      slot,
      ...i32Const(0),
      ...memOp(OP_I32_STORE8, 0, OUT_UNIT_OFFSET),
      OP_LOCAL_GET,
      slot,
      ...i32Const(0),
      ...memOp(OP_I32_STORE8, 0, OUT_TYPE_OFFSET),
      OP_LOCAL_GET,
      slot,
      ...i32Const(0),
      ...memOp(OP_I32_STORE8, 0, OUT_VALID_OFFSET),
      OP_LOCAL_GET,
      slot,
      OP_LOCAL_GET,
      status,
      ...memOp(OP_I32_STORE8, 0, OUT_STATUS_OFFSET),
      OP_LOCAL_GET,
      status,
    ]
  );
}

function emitReturnEmpty(slot: number, status: number): number[] {
  return [OP_LOCAL_GET, slot, ...i32Const(status), OP_CALL, FN_WRITE_EMPTY, OP_RETURN];
}

function emitWriteScalar(
  slot: number,
  slot8: number,
  val: number,
  v1: number,
  outUnit: number,
  uType: number,
  u1: number
): number[] {
  return [
    OP_LOCAL_GET,
    slot,
    ...i32Const(3),
    OP_I32_SHL,
    OP_LOCAL_TEE,
    slot8,
    OP_LOCAL_GET,
    val,
    ...memOp(OP_F64_STORE, 3, OUT_VALUES_OFFSET),
    OP_LOCAL_GET,
    slot8,
    OP_LOCAL_GET,
    v1,
    ...memOp(OP_F64_STORE, 3, OUT_V1_OFFSET),
    OP_LOCAL_GET,
    slot,
    OP_LOCAL_GET,
    outUnit,
    ...memOp(OP_I32_STORE8, 0, OUT_UNIT_OFFSET),
    OP_LOCAL_GET,
    slot,
    OP_LOCAL_GET,
    uType,
    ...memOp(OP_I32_STORE8, 0, OUT_TYPE_OFFSET),
    OP_LOCAL_GET,
    slot,
    ...i32Const(1),
    ...memOp(OP_I32_STORE8, 0, OUT_VALID_OFFSET),
    OP_LOCAL_GET,
    slot,
    OP_LOCAL_GET,
    u1,
    ...memOp(OP_I32_STORE8, 0, OUT_U1_OFFSET),
    OP_LOCAL_GET,
    slot,
    ...i32Const(STATUS_SCALAR),
    ...memOp(OP_I32_STORE8, 0, OUT_STATUS_OFFSET),
    ...i32Const(STATUS_SCALAR),
    OP_RETURN,
  ];
}

function emitParseEntry(): number[] {
  const ptr = 0;
  const len = 1;
  const slot = 2;
  const onlyType = 3;
  const defaultUnit = 4;
  const normalizedUnit = 5;

  const end = 6;
  const pos = 7;
  const spaceStart = 8;
  const u1Start = 9;
  const u1 = 10;
  const uType = 11;
  const outUnit = 12;
  const nextUnit = 13;
  const explicit2 = 14;
  const u2 = 15;
  const slot8 = 16;
  const chTmp = 17;

  const v1 = 18;
  const v2 = 19;
  const val = 20;

  return funcBody(
    [
      [12, I32],
      [3, F64],
    ],
    [
      OP_LOCAL_GET,
      ptr,
      OP_LOCAL_GET,
      len,
      OP_I32_ADD,
      OP_LOCAL_SET,
      end,

      OP_LOCAL_GET,
      ptr,
      OP_LOCAL_GET,
      end,
      OP_CALL,
      FN_SKIP_SPACES,
      OP_LOCAL_TEE,
      pos,
      OP_LOCAL_GET,
      end,
      OP_I32_EQ,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_NULL),
      OP_END,

      OP_LOCAL_GET,
      pos,
      OP_LOCAL_GET,
      end,
      OP_CALL,
      FN_SCAN_NUMBER,
      OP_LOCAL_TEE,
      v1,
      OP_LOCAL_GET,
      v1,
      OP_F64_NE,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_FALLBACK),
      OP_END,

      OP_GLOBAL_GET,
      0,
      OP_LOCAL_TEE,
      spaceStart,
      OP_LOCAL_GET,
      end,
      OP_CALL,
      FN_SKIP_SPACES,
      OP_LOCAL_TEE,
      pos,
      OP_LOCAL_GET,
      end,
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      defaultUnit,
      OP_I32_EQZ,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_NULL),
      OP_END,
      OP_LOCAL_GET,
      normalizedUnit,
      OP_LOCAL_GET,
      defaultUnit,
      OP_LOCAL_GET,
      normalizedUnit,
      OP_SELECT,
      OP_LOCAL_SET,
      outUnit,
      OP_LOCAL_GET,
      v1,
      OP_LOCAL_GET,
      defaultUnit,
      OP_LOCAL_GET,
      outUnit,
      OP_CALL,
      FN_CONVERT,
      OP_LOCAL_TEE,
      val,
      ...f64Const(0),
      OP_F64_GT,
      OP_I32_EQZ,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_NULL),
      OP_END,
      ...i32Const(2),
      ...i32Const(1),
      OP_LOCAL_GET,
      defaultUnit,
      ...i32Const(5),
      OP_I32_GE_U,
      OP_SELECT,
      OP_LOCAL_SET,
      uType,
      ...emitWriteScalar(slot, slot8, val, v1, outUnit, uType, defaultUnit),
      OP_END,

      OP_LOCAL_GET,
      pos,
      OP_LOCAL_TEE,
      u1Start,
      OP_LOCAL_GET,
      end,
      OP_LOCAL_GET,
      pos,
      OP_LOCAL_GET,
      spaceStart,
      OP_I32_GT_U,
      OP_CALL,
      FN_SCAN_UNIT,
      OP_LOCAL_TEE,
      u1,
      OP_I32_EQZ,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_FALLBACK),
      OP_END,

      OP_GLOBAL_GET,
      0,
      OP_LOCAL_TEE,
      spaceStart,
      OP_LOCAL_GET,
      end,
      OP_CALL,
      FN_SKIP_SPACES,
      OP_LOCAL_TEE,
      pos,
      OP_LOCAL_GET,
      end,
      OP_I32_EQ,
      OP_IF,
      VOID,
      ...i32Const(2),
      ...i32Const(1),
      OP_LOCAL_GET,
      u1,
      ...i32Const(5),
      OP_I32_GE_U,
      OP_SELECT,
      OP_LOCAL_SET,
      uType,
      OP_LOCAL_GET,
      onlyType,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      uType,
      OP_LOCAL_GET,
      onlyType,
      OP_I32_NE,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_NULL),
      OP_END,
      OP_END,
      OP_LOCAL_GET,
      normalizedUnit,
      OP_LOCAL_GET,
      u1,
      OP_LOCAL_GET,
      normalizedUnit,
      OP_SELECT,
      OP_LOCAL_SET,
      outUnit,
      OP_LOCAL_GET,
      v1,
      OP_LOCAL_GET,
      u1,
      OP_LOCAL_GET,
      outUnit,
      OP_CALL,
      FN_CONVERT,
      OP_LOCAL_TEE,
      val,
      ...f64Const(0),
      OP_F64_GT,
      OP_I32_EQZ,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_NULL),
      OP_END,
      ...emitWriteScalar(slot, slot8, val, v1, outUnit, uType, u1),
      OP_END,

      ...i32Const(2),
      ...i32Const(3),
      ...i32Const(0),
      OP_LOCAL_GET,
      u1,
      ...i32Const(4),
      OP_I32_EQ,
      OP_SELECT,
      OP_LOCAL_GET,
      u1,
      ...i32Const(1),
      OP_I32_EQ,
      OP_SELECT,
      OP_LOCAL_TEE,
      nextUnit,
      OP_I32_EQZ,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_FALLBACK),
      OP_END,

      OP_LOCAL_GET,
      pos,
      OP_LOCAL_GET,
      spaceStart,
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      u1Start,
      ...memOp(OP_I32_LOAD8_U, 0, 0),
      OP_LOCAL_SET,
      chTmp,
      ...emitIsAsciiLetter(chTmp),
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      pos,
      ...memOp(OP_I32_LOAD8_U, 0, 0),
      ...i32Const(46),
      OP_I32_EQ,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_FALLBACK),
      OP_END,
      OP_END,
      OP_END,

      OP_LOCAL_GET,
      pos,
      OP_LOCAL_GET,
      end,
      OP_CALL,
      FN_SCAN_NUMBER,
      OP_LOCAL_TEE,
      v2,
      OP_LOCAL_GET,
      v2,
      OP_F64_NE,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_FALLBACK),
      OP_END,

      OP_GLOBAL_GET,
      0,
      OP_LOCAL_TEE,
      spaceStart,
      OP_LOCAL_GET,
      end,
      OP_CALL,
      FN_SKIP_SPACES,
      OP_LOCAL_TEE,
      pos,
      OP_LOCAL_GET,
      end,
      OP_I32_LT_U,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      pos,
      OP_LOCAL_GET,
      end,
      OP_LOCAL_GET,
      pos,
      OP_LOCAL_GET,
      spaceStart,
      OP_I32_GT_U,
      OP_CALL,
      FN_SCAN_UNIT,
      OP_LOCAL_TEE,
      u2,
      OP_LOCAL_GET,
      nextUnit,
      OP_I32_NE,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_FALLBACK),
      OP_END,
      OP_GLOBAL_GET,
      0,
      OP_LOCAL_GET,
      end,
      OP_CALL,
      FN_SKIP_SPACES,
      OP_LOCAL_GET,
      end,
      OP_I32_NE,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_FALLBACK),
      OP_END,
      ...i32Const(1),
      OP_LOCAL_SET,
      explicit2,
      OP_END,

      OP_LOCAL_GET,
      onlyType,
      ...i32Const(2),
      OP_I32_EQ,
      OP_LOCAL_GET,
      v1,
      OP_F64_TRUNC,
      OP_LOCAL_GET,
      v1,
      OP_F64_NE,
      OP_I32_OR,
      OP_LOCAL_GET,
      v2,
      ...f64Const(12),
      ...f64Const(100),
      OP_LOCAL_GET,
      u1,
      ...i32Const(1),
      OP_I32_EQ,
      OP_SELECT,
      OP_F64_GE,
      OP_I32_OR,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_NULL),
      OP_END,

      OP_LOCAL_GET,
      explicit2,
      OP_I32_EQZ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      v2,
      ...f64Const(0),
      OP_F64_EQ,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_NULL),
      OP_END,
      OP_END,

      OP_LOCAL_GET,
      normalizedUnit,
      OP_LOCAL_GET,
      nextUnit,
      OP_LOCAL_GET,
      normalizedUnit,
      OP_SELECT,
      OP_LOCAL_SET,
      outUnit,

      OP_LOCAL_GET,
      v1,
      ...f64Const(0),
      OP_F64_NE,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      v1,
      OP_LOCAL_GET,
      u1,
      OP_LOCAL_GET,
      outUnit,
      OP_CALL,
      FN_CONVERT,
      OP_LOCAL_SET,
      val,
      OP_END,

      OP_LOCAL_GET,
      v2,
      ...f64Const(0),
      OP_F64_NE,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      val,
      OP_LOCAL_GET,
      v2,
      OP_LOCAL_GET,
      nextUnit,
      OP_LOCAL_GET,
      outUnit,
      OP_CALL,
      FN_CONVERT,
      OP_F64_ADD,
      OP_LOCAL_SET,
      val,
      OP_END,

      OP_LOCAL_GET,
      val,
      ...f64Const(0),
      OP_F64_GT,
      OP_I32_EQZ,
      OP_IF,
      VOID,
      ...emitReturnEmpty(slot, STATUS_NULL),
      OP_END,

      OP_LOCAL_GET,
      slot,
      ...i32Const(3),
      OP_I32_SHL,
      OP_LOCAL_TEE,
      slot8,
      OP_LOCAL_GET,
      val,
      ...memOp(OP_F64_STORE, 3, OUT_VALUES_OFFSET),
      OP_LOCAL_GET,
      slot8,
      OP_LOCAL_GET,
      v1,
      ...memOp(OP_F64_STORE, 3, OUT_V1_OFFSET),
      OP_LOCAL_GET,
      slot8,
      OP_LOCAL_GET,
      v2,
      ...memOp(OP_F64_STORE, 3, OUT_V2_OFFSET),
      OP_LOCAL_GET,
      slot,
      OP_LOCAL_GET,
      outUnit,
      ...memOp(OP_I32_STORE8, 0, OUT_UNIT_OFFSET),
      OP_LOCAL_GET,
      slot,
      ...i32Const(1),
      ...memOp(OP_I32_STORE8, 0, OUT_TYPE_OFFSET),
      OP_LOCAL_GET,
      slot,
      ...i32Const(1),
      ...memOp(OP_I32_STORE8, 0, OUT_VALID_OFFSET),
      OP_LOCAL_GET,
      slot,
      OP_LOCAL_GET,
      u1,
      ...memOp(OP_I32_STORE8, 0, OUT_U1_OFFSET),
      OP_LOCAL_GET,
      slot,
      OP_LOCAL_GET,
      nextUnit,
      ...memOp(OP_I32_STORE8, 0, OUT_U2_OFFSET),
      OP_LOCAL_GET,
      slot,
      ...i32Const(STATUS_COMPOUND),
      ...memOp(OP_I32_STORE8, 0, OUT_STATUS_OFFSET),
      ...i32Const(STATUS_COMPOUND),
    ]
  );
}

function emitParseOne(): number[] {
  return funcBody(
    [],
    [
      ...i32Const(DATA_OFFSET),
      OP_LOCAL_GET,
      0,
      ...i32Const(0),
      OP_LOCAL_GET,
      1,
      OP_LOCAL_GET,
      2,
      OP_LOCAL_GET,
      3,
      OP_CALL,
      FN_PARSE_ENTRY,
    ]
  );
}

function emitParseBatch(): number[] {
  const count = 0;
  const onlyType = 1;
  const defaultUnit = 2;
  const normalizedUnit = 3;
  const slot = 4;
  const fallbacks = 5;
  const start = 6;
  const offAddr = 7;

  return funcBody(
    [[4, I32]],
    [
      OP_BLOCK,
      VOID,
      OP_LOOP,
      VOID,
      OP_LOCAL_GET,
      slot,
      OP_LOCAL_GET,
      count,
      OP_I32_GE_U,
      OP_BR_IF,
      1,
      OP_LOCAL_GET,
      slot,
      ...i32Const(2),
      OP_I32_SHL,
      OP_LOCAL_TEE,
      offAddr,
      ...memOp(OP_I32_LOAD, 2, OFFSETS_OFFSET),
      OP_LOCAL_TEE,
      start,
      OP_LOCAL_GET,
      offAddr,
      ...memOp(OP_I32_LOAD, 2, OFFSETS_OFFSET + 4),
      OP_LOCAL_GET,
      start,
      OP_I32_SUB,
      OP_LOCAL_GET,
      slot,
      OP_LOCAL_GET,
      onlyType,
      OP_LOCAL_GET,
      defaultUnit,
      OP_LOCAL_GET,
      normalizedUnit,
      OP_CALL,
      FN_PARSE_ENTRY,
      ...i32Const(STATUS_FALLBACK),
      OP_I32_EQ,
      OP_IF,
      VOID,
      OP_LOCAL_GET,
      fallbacks,
      ...i32Const(2),
      OP_I32_SHL,
      OP_LOCAL_GET,
      slot,
      ...memOp(OP_I32_STORE, 2, FALLBACK_OFFSET),
      OP_LOCAL_GET,
      fallbacks,
      ...i32Const(1),
      OP_I32_ADD,
      OP_LOCAL_SET,
      fallbacks,
      OP_END,
      OP_LOCAL_GET,
      slot,
      ...i32Const(1),
      OP_I32_ADD,
      OP_LOCAL_SET,
      slot,
      OP_BR,
      0,
      OP_END,
      OP_END,
      OP_LOCAL_GET,
      fallbacks,
    ]
  );
}

function funcType(params: number[], results: number[]): number[] {
  return [0x60, params.length, ...params, results.length, ...results];
}

function exportEntry(name: string, kind: number, index: number): number[] {
  const bytes = asciiBytes(name);
  const out = [bytes.length, ...bytes, kind];
  uleb(out, index);
  return out;
}

export function emitParserWasm(): Uint8Array<ArrayBuffer> {
  const types = [
    funcType([I32, I32], [I32]),
    funcType([I32, I32], [F64]),
    funcType([I32, I32, I32], [I32]),
    funcType([F64, I32, I32], [F64]),
    funcType([I32, I32, I32, I32, I32, I32], [I32]),
    funcType([I32, I32, I32, I32], [I32]),
  ];

  const funcTypeIndices = [0, 1, 2, 3, 0, 4, 5, 5];

  const memoryPayload = [1, 0x01, MEMORY_PAGES, MEMORY_PAGES];
  const globalPayload = [1, I32, 0x01, OP_I32_CONST, 0, OP_END];
  const exportPayload = vec([
    exportEntry('memory', 0x02, 0),
    exportEntry('parseOne', 0x00, FN_PARSE_ONE),
    exportEntry('parseBatch', 0x00, FN_PARSE_BATCH),
  ]);

  const codePayload = vec([
    emitSkipSpaces(),
    emitScanNumber(),
    emitScanUnit(),
    emitConvert(),
    emitWriteEmpty(),
    emitParseEntry(),
    emitParseOne(),
    emitParseBatch(),
  ]);

  const table = buildLongUnitTable();
  const dataSegment = [0x00, OP_I32_CONST, 0, OP_END];
  uleb(dataSegment, table.length);
  dataSegment.push(...table);
  const dataPayload = [1, ...dataSegment];

  const bytes = [
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    ...section(1, vec(types)),
    ...section(3, [funcTypeIndices.length, ...funcTypeIndices]),
    ...section(5, memoryPayload),
    ...section(6, globalPayload),
    ...section(7, exportPayload),
    ...section(10, codePayload),
    ...section(11, dataPayload),
  ];

  return new Uint8Array(bytes);
}
