// A decimal option may spell the same number differently. Prefer an exact match anywhere in the list.
export function numericChoice(options: ArrayLike<{ readonly value: string }>, raw: number): number {
  const text = String(raw);
  let first = -1;
  for (let i = 0, n = options.length; i < n; i++) {
    const { value } = options[i]!;
    if (value === text) return i;
    if (first < 0 && value !== '' && Number(value) === raw) first = i;
  }
  return first;
}
