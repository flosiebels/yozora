import { describe, expect, it } from 'vitest';
import { orderKeys, placeFor } from './order';

const grows = (list: string[], keys: Map<string, number>) =>
  list.every(
    (id, at) => at === 0 || (keys.get(id) as number) > (keys.get(list[at - 1] as string) as number),
  );

describe('orderKeys', () => {
  it('numbers a list that has no numbers, growing down it', () => {
    const keys = new Map<string, number>();
    orderKeys(['a', 'b', 'c'], keys);
    expect(grows(['a', 'b', 'c'], keys)).toBe(true);
  });

  it('gives a tab added at the top a number of its own and changes no other', () => {
    const keys = new Map([
      ['a', 0],
      ['b', 1],
    ]);
    orderKeys(['new', 'a', 'b'], keys);
    expect(keys.get('a')).toBe(0);
    expect(keys.get('b')).toBe(1);
    expect(keys.get('new')).toBeLessThan(0);
  });

  it('changes only the number of a tab that was moved, wherever it went', () => {
    const start = (): Map<string, number> =>
      new Map(['a', 'b', 'c', 'd', 'e'].map((id, at) => [id, at]));
    for (const moved of [
      ['e', 'a', 'b', 'c', 'd'],
      ['b', 'c', 'd', 'e', 'a'],
      ['a', 'd', 'b', 'c', 'e'],
    ]) {
      const keys = start();
      orderKeys(moved, keys);
      expect(grows(moved, keys)).toBe(true);
      const changed = [...keys].filter(([id, key]) => key !== start().get(id));
      expect(changed).toHaveLength(1);
    }
  });

  it('numbers the list anew when there is no room left between two numbers', () => {
    const keys = new Map([
      ['a', 1],
      ['b', 1 + Number.EPSILON],
    ]);
    orderKeys(['a', 'new', 'b'], keys);
    expect(grows(['a', 'new', 'b'], keys)).toBe(true);
  });

  it('leaves tabs that are not in the list alone', () => {
    const keys = new Map([['elsewhere', 42]]);
    orderKeys(['a'], keys);
    expect(keys.get('elsewhere')).toBe(42);
  });
});

describe('placeFor', () => {
  it('is before the first tab that is further down, or at the end', () => {
    const keys = new Map([
      ['a', 0],
      ['b', 10],
    ]);
    expect(placeFor(['a', 'b'], keys, -5)).toBe(0);
    expect(placeFor(['a', 'b'], keys, 5)).toBe(1);
    expect(placeFor(['a', 'b'], keys, 50)).toBe(2);
    expect(placeFor([], keys, 1)).toBe(0);
  });
});
