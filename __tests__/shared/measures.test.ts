import { measureText } from "@handijitcom/engine-manufacturing-and-erp";
import { expect, it } from "vitest";

it.each([
  [
    [179_910, 180_000, 180_090],
    ["17,991", "18,000", "18,009"],
  ],
  [
    [180_000, 170_000],
    ["18", "17"],
  ],
  [
    [0, 5_000, -12_345],
    ["0,0000", "0,5000", "-1,2345"],
  ],
])("writes %j with the same decimals", (values, texts) => {
  expect(values.map(measureText([...values, null]))).toEqual(texts);
});
