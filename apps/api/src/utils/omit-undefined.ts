type WithoutUndefined<T> =
  T extends readonly unknown[]
    ? { [K in keyof T]: WithoutUndefined<T[K]> }
    : T extends Date
      ? T
      : T extends { readonly _bsontype: string }
        ? T
        : T extends object
        ? {
            [K in keyof T as undefined extends T[K] ? never : K]: WithoutUndefined<T[K]>;
          } & {
            [K in keyof T as undefined extends T[K] ? K : never]?: WithoutUndefined<Exclude<T[K], undefined>>;
          }
        : T;

/**
 * Recursively removes undefined object properties before passing parsed input
 * to Mongoose. This keeps exactOptionalPropertyTypes enabled without sending
 * explicitly-undefined values into Mongoose's create() overloads.
 */
export function omitUndefined<T>(value: T): WithoutUndefined<T> {
  if (Array.isArray(value)) {
    return value.map((item) => omitUndefined(item)) as WithoutUndefined<T>;
  }

  if (value === null || typeof value !== "object" || value instanceof Date || "_bsontype" in value) {
    return value as WithoutUndefined<T>;
  }

  const entries = Object.entries(value).filter(([, item]) => item !== undefined);
  return Object.fromEntries(entries.map(([key, item]) => [key, omitUndefined(item)])) as WithoutUndefined<T>;
}
