let source = '^a';
export const setSource = (next: string): void => {
  source = next;
};
let cached: RegExp | undefined;
export function lazySuperLinear(): RegExp {
  if (!cached) cached = new RegExp('\\.+$');
  return cached;
}
export function lazyUnused(): RegExp {
  return new RegExp(';+$');
}
export function lazyFromLet(): RegExp {
  const copy = source;
  return new RegExp(copy);
}
const helperFromLet = (): string => source;
export function lazyFromHelper(): RegExp {
  return new RegExp(helperFromLet());
}
export function nestedParam(part: string): () => RegExp {
  return () => new RegExp(`${part}+$`);
}
export const lazyThis = {
  source: '^a',
  build(): RegExp {
    return new RegExp(this.source);
  },
};
