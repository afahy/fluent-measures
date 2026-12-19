const MARKS = '.;';

export const LITERAL = /\.+$/;
export const CONSTRUCTED = new RegExp(`[${MARKS}]+$`);
export const LOOKBEHIND = /(?<![\w-])(?=[a-z]+-)(?<=(\S*)\s*)([a-z]+)-(?=\.?\d)/g;
export const LINEAR = /^\.+/;
export const builtOnFirstUse = (mark: string): RegExp => new RegExp(`^${mark}`);
