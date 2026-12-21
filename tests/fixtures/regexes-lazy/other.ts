export let sharedSource = '^a';
export const setSharedSource = (next: string): void => {
  sharedSource = next;
};
export const getSharedSource = (): string => sharedSource;
export const STATIC_EXPORT = '\\.+';
