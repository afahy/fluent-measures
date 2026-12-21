import { getSharedSource, sharedSource, STATIC_EXPORT } from './other';

let source = '^a';
export const setSource = (next: string): void => {
  source = next;
};
const state = { src: '^a' };
export const setState = (next: string): void => {
  state.src = next;
};
const parts = ['^a'];
export const pushPart = (next: string): void => {
  parts.push(next);
};
class Holder {
  static pattern = '^a';
  value = 1;
}
export const setHolder = (next: string): void => {
  Holder.pattern = next;
};
export const SAFE_OUTER = '^a';
const helperFromLet = (): string => source;
function helperDefaultParam(x = source): string {
  return x;
}

let cached: RegExp | undefined;
export function lazySuperLinear(): RegExp {
  if (!cached) cached = new RegExp(`${STATIC_EXPORT}$`);
  return cached;
}
export function lazyUnused(): RegExp {
  return new RegExp(';+$');
}
export function lazyFromLet(): RegExp {
  const copy = source;
  return new RegExp(copy);
}
export function lazyFromHelper(): RegExp {
  return new RegExp(helperFromLet());
}
export function lazyFromDefaultParam(): RegExp {
  return new RegExp(helperDefaultParam());
}
export function lazyFromConstObject(): RegExp {
  return new RegExp(state.src);
}
export function lazyFromConstArray(): RegExp {
  return new RegExp(parts.join('|'));
}
export function lazyFromClassStatic(): RegExp {
  return new RegExp(Holder.pattern);
}
export function lazyFromImportedLet(): RegExp {
  return new RegExp(sharedSource);
}
export function lazyFromImportedHelper(): RegExp {
  return new RegExp(getSharedSource());
}
export function lazyFromArrayDestructure(): RegExp {
  const [copy] = [source];
  return new RegExp(copy);
}
export function lazyFromShadowedDestructure(): RegExp {
  const { SAFE_OUTER } = { SAFE_OUTER: source };
  return new RegExp(SAFE_OUTER);
}
export function lazyFromForOf(): RegExp {
  for (const copy of [source]) return new RegExp(copy);
  return /^a/;
}
export function lazyFromForLet(): RegExp {
  for (let SAFE_OUTER = source; SAFE_OUTER; ) return new RegExp(SAFE_OUTER);
  return /^a/;
}
export function lazyFromSwitchLet(): RegExp {
  switch (source.length) {
    default: {
      const copy = source;
      return new RegExp(copy);
    }
  }
}
export function lazyFromSwitchClauseVar(): RegExp {
  switch (source.length) {
    default:
      var copy = source;
      return new RegExp(copy);
  }
}
export function lazyFromHoistedVar(): RegExp {
  if (source.length > 0) {
    var SAFE_OUTER = source;
  } else {
    SAFE_OUTER = '^a';
  }
  return new RegExp(SAFE_OUTER);
}
export function lazyFromGlobal(): RegExp {
  const globalPattern = (globalThis as Record<string, unknown>).__probe;
  return new RegExp(typeof globalPattern === 'string' ? globalPattern : '^a');
}
export function lazyFromEnv(): RegExp {
  return new RegExp(process.env.__PROBE ?? '^a');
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
export function computedConstructor(): RegExp {
  const Ctor = (globalThis as unknown as Record<string, typeof RegExp>)['RegExp'];
  return new Ctor(';+$');
}
