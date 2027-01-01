import type { Check, Json } from './config-check.ts';

/** Schema callbacks keep the loader's field lists available to its static readers. */
export type ObjectReaders<Field extends string> = {
  [K in Field]: (c: Check, path: string, value: Json) => ReturnType<Check['object']>;
};
