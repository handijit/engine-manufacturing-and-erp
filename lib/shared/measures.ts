/** A measure is kept in ten thousandths (`Qty4`). */
const ONE = 10_000;
const MOST = 4;

const decimalsOf = (value: number): number => {
  let places = MOST;
  for (let rest = value; places > 0 && rest % 10 === 0; rest /= 10) places -= 1;
  return places;
};

/**
 * Writes the readings of one property with the same decimals, the most any of `values` (the
 * readings and the limits) needs: 17,991 · 18,000 · 18,009.
 */
const measureText = (
  values: readonly (number | null)[]
): ((value: number) => string) => {
  const places = Math.max(
    0,
    ...values.map((value) => (value === null ? 0 : decimalsOf(value)))
  );
  const format = new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  });
  return (value) => format.format(value / ONE);
};

export { measureText };
