import { randomBytes } from 'node:crypto';

/** Short, URL-safe, collision-resistant id with a type prefix: `t_3kf9x2m1q8zw`. */
export function newId(
  prefix: 't' | 's' | 'f' | 'w' | 'p' | 'd' | 'x' | 'n' | 'l' | 'a' | 'e' | 'c',
): string {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}
