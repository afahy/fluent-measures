const MARKS = '.;';

export const LITERAL = /\.+$/;
export const CONSTRUCTED = new RegExp(`[${MARKS}]+$`);
export const LOOKBEHIND = /(?<![\w-])(?=[a-z]+-)(?<=(\S*)\s*)([a-z]+)-(?=\.?\d)/g;
export const LINEAR = /^\.+/;
const ending = (mark: string): RegExp => new RegExp(`${mark}$`);
export const COMMA = ending(',');
export const qualified = (mark: string): RegExp => new globalThis.RegExp(`${mark}+$`);
export const PICKED = MARKS ? new RegExp('^;') : new RegExp(';+$');
export const CALLED = RegExp(',+$');
