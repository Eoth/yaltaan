// The fewest moves that put the elements of a list in another order: those of a longest increasing subsequence stay,
// each of the others moves once, in O(n log n) all together.

/** Which positions of `order`, numbers all different, make up a longest increasing subsequence of it. */
function staying(order: readonly number[]): ReadonlySet<number> {
  // By length, the position that ends a subsequence of this length with the smallest number.
  const ends: number[] = [];
  const before: (number | undefined)[] = [];
  for (const [position, rank] of order.entries()) {
    let [from, to] = [0, ends.length];
    while (from < to) {
      const middle = (from + to) >> 1;
      if (order[ends[middle]!]! < rank) {
        from = middle + 1;
      } else {
        to = middle;
      }
    }
    before.push(ends[from - 1]);
    ends[from] = position;
  }
  const stay = new Set<number>();
  for (let position = ends[ends.length - 1]; position !== undefined; position = before[position]) {
    stay.add(position);
  }
  return stay;
}

/**
 * Calls `move` for each element that has to leave its place, in turn: `order` holds the present index of each element,
 * in the order wanted. `from` is the index of the element once the moves before it are done, `to` the one it goes to,
 * once it has left.
 */
export function moves(order: readonly number[], move: (position: number, from: number, to: number) => void): void {
  const stay = staying(order);
  // How many elements stand at each present index, summed by a binary indexed tree (Fenwick, 1994). An element that
  // moves goes to stand with the last one before it that stays; the index 0 is for a first one that is not in the list,
  // which stays before them all.
  const counts = Array.from({ length: order.length + 2 }, (_, node) => node & -node);
  const add = (index: number, count: number): void => {
    for (let node = index + 1; node < counts.length; node += node & -node) {
      counts[node]! += count;
    }
  };
  /** How many elements stand at an index up to this one, but for the first. */
  const upTo = (index: number): number => {
    let sum = -1;
    for (let node = index + 1; node > 0; node -= node & -node) {
      sum += counts[node]!;
    }
    return sum;
  };
  let last = 0;
  for (const [position, rank] of order.entries()) {
    const index = rank + 1;
    if (stay.has(position)) {
      last = index;
    } else {
      const from = upTo(index - 1);
      add(index, -1);
      move(position, from, upTo(last));
      add(last, 1);
    }
  }
}
