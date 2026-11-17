/**
 * Numbers that say where each tab of a list is.
 *
 * Where an ordinary tab is in the sidebar is kept by the browser with the tab
 * itself (see `host/tabs.ts`): its space, and a number for its place there.
 * The numbers only have to grow down the list. So when a tab is moved, or
 * one is added, only that tab's number changes: it gets one between its
 * neighbours'. The browser is then told about one tab, not about every tab
 * below it.
 */

/** Which of these numbers are part of the longest run that grows from front to back. */
function longestGrowing(numbers: readonly (number | undefined)[]): boolean[] {
  // For each length of run, the place of the smallest number such a run can end on.
  const ends: number[] = [];
  const before: number[] = new Array(numbers.length).fill(-1);
  for (let at = 0; at < numbers.length; at += 1) {
    const value = numbers[at];
    if (value === undefined || !Number.isFinite(value)) continue;
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((numbers[ends[middle] as number] as number) < value) low = middle + 1;
      else high = middle;
    }
    before[at] = low > 0 ? (ends[low - 1] as number) : -1;
    ends[low] = at;
  }
  const kept: boolean[] = new Array(numbers.length).fill(false);
  for (let at = ends.at(-1) ?? -1; at >= 0; at = before[at] as number) kept[at] = true;
  return kept;
}

/**
 * Gives every tab of `list` a number in `keys` so that the numbers grow down
 * the list, changing as few of the numbers that are there as it can. Tabs
 * that are not in the list are left alone.
 */
export function orderKeys(list: readonly string[], keys: Map<string, number>): void {
  const have = list.map((id) => keys.get(id));
  const kept = longestGrowing(have);
  for (let at = 0; at < list.length; at += 1) {
    if (kept[at]) continue;
    const above = at > 0 ? keys.get(list[at - 1] as string) : undefined;
    let below: number | undefined;
    for (let next = at + 1; next < list.length; next += 1) {
      if (kept[next]) {
        below = have[next];
        break;
      }
    }
    const key =
      above === undefined
        ? below === undefined
          ? 0
          : below - 1
        : below === undefined
          ? above + 1
          : (above + below) / 2;
    keys.set(list[at] as string, key);
  }
  // Between two numbers there is not always room for another: after very many
  // moves into the same gap they run together. Then the list is numbered anew.
  for (let at = 1; at < list.length; at += 1) {
    const above = keys.get(list[at - 1] as string) as number;
    const here = keys.get(list[at] as string) as number;
    if (!(here > above)) {
      list.forEach((id, place) => void keys.set(id, place));
      return;
    }
  }
}

/** Where in `list` a tab with the number `key` goes: before the first tab that is further down. */
export function placeFor(list: readonly string[], keys: Map<string, number>, key: number): number {
  const index = list.findIndex((id) => (keys.get(id) ?? Number.NEGATIVE_INFINITY) > key);
  return index < 0 ? list.length : index;
}
