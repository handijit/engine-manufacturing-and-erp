/** What stands on the shelf of something that is wanted: a lot, or the goods themselves without one. */
type Shelf = {
  readonly key: string;
  /** What it is of: a product, or an order's material. */
  readonly of: string;
  /** The most that is offered by itself. */
  readonly most: number;
};
type Wanted = { readonly of: string; readonly quantity: number };

/**
 * How much of each shelf goes when nobody says otherwise: what is wanted, less what goes in boxes
 * and what was typed, from the shelves in their order (the nearest date first).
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
  const shares: Record<string, number> = {};
  for (const { key, most, of } of shelves) {
    if (key in typed) {
      shares[key] = typed[key] as number;
      continue;
    }
    const share = Math.max(0, Math.min(most, left.get(of) ?? 0));
    shares[key] = share;
    add(of, -share);
  }
  return shares;
};

export type { Shelf, Wanted };
export { shareOut };
