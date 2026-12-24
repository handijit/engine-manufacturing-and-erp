/** What stands on the shelf of something that is wanted: a lot, or the goods themselves without one. */
type Shelf = {
  readonly key: string;
  /** What it is of: a product, or an order's material. */
  readonly of: string;
  /** The most that is offered by itself. */
  readonly most: number;
  /** The goods themselves, when more than one shelf may take them: a lot two operations use. */
  readonly stock?: string | null;
};
type Wanted = { readonly of: string; readonly quantity: number };

/**
 * How much of each shelf goes when nobody says otherwise: what is wanted, less what goes in boxes
 * and what was typed, from the shelves in their order (the nearest date first). Goods that stand on
 * more than one shelf are given out once.
 */
const shareOut = (
  shelves: readonly Shelf[],
  {
    boxed,
    typed,
    wanted,
  }: {
    readonly wanted: readonly Wanted[];
    readonly boxed: readonly Wanted[];
    readonly typed: Readonly<Record<string, number>>;
  }
): Readonly<Record<string, number>> => {
  const left = new Map<string, number>();
  const add = (of: string, quantity: number): void => {
    left.set(of, (left.get(of) ?? 0) + quantity);
  };
  for (const { of, quantity } of wanted) add(of, quantity);
  for (const { of, quantity } of boxed) add(of, -quantity);
  for (const { key, of } of shelves) add(of, -(typed[key] ?? 0));
  const there = new Map<string, number>();
  for (const { key, most, stock } of shelves)
    if (stock) there.set(stock, (there.get(stock) ?? most) - (typed[key] ?? 0));
  const shares: Record<string, number> = {};
  for (const { key, most, of, stock } of shelves) {
    if (key in typed) {
      shares[key] = typed[key] as number;
      continue;
    }
    const rest = stock ? (there.get(stock) as number) : most;
    const share = Math.max(0, Math.min(most, rest, left.get(of) ?? 0));
    shares[key] = share;
    add(of, -share);
    if (stock) there.set(stock, rest - share);
  }
  return shares;
};

const shelfKey = (of: string, lot: string | null): string =>
  lot === null ? of : `${of}|${lot}`;

/**
 * What the goods in the hand give to each that still needs them, in their order. Where they go, they
 * take the place of what was offered; what was typed there stays.
 */
const handOut = (
  { lot, there }: { readonly lot: string | null; readonly there: number },
  {
    shelves,
    typed,
    wanted,
  }: {
    readonly shelves: readonly Shelf[];
    readonly typed: Readonly<Record<string, number>>;
    readonly wanted: readonly Wanted[];
  }
): {
  readonly typed: Readonly<Record<string, number>>;
  /** Those that got some of it. */
  readonly given: readonly string[];
} => {
  // Goods without a lot may go below what is recorded; the engine says so.
  let rest = lot === null ? Infinity : there;
  const next: Record<string, number> = { ...typed };
  const given: string[] = [];
  for (const { of, quantity } of wanted) {
    const key = shelfKey(of, lot);
    const beside = shelves.filter((each) => each.of === of && each.key !== key);
    const already = beside.reduce(
      (sum, each) => sum + (typed[each.key] ?? 0),
      0
    );
    const share = Math.max(0, Math.min(rest, quantity - already));
    if (share === 0) {
      if (key in next) next[key] = 0;
      continue;
    }
    for (const each of beside) next[each.key] ??= 0;
    next[key] = share;
    rest -= share;
    given.push(of);
  }
  return { typed: next, given };
};

export type { Shelf, Wanted };
export { handOut, shareOut, shelfKey };
