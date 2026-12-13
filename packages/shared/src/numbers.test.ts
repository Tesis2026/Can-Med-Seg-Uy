import { describe, expect, it } from "vitest";

import { formatDecimalText, parseDecimalText } from "./numbers";

describe("parseDecimalText", () => {
  it.each([
    ["7", 7],
    ["7,5", 7.5],
    ["0,07", 0.07],
    ["7.5", 7.5],
    ["1234.567", 1234.567],
    ["0.125", 0.125],
    ["0.500", 0.5],
    ["1.000,5", 1000.5],
    ["1.000.000", 1000000],
    [" 12 ", 12],
  ])("lee «%s» como %s", (raw, value) => {
    expect(parseDecimalText(raw)).toEqual({ value });
  });

  it.each(["1.000", "12.345"])("rechaza «%s» por ambiguo", (raw) => {
    expect(parseDecimalText(raw)).toEqual({ error: "ambiguous" });
  });

  it.each(["", "-1", "0x10", "1e2", "Infinity", "1,000,5", "1.00.0", "0.125.000", "alto", "3 %"])(
    "rechaza «%s»",
    (raw) => {
      expect(parseDecimalText(raw)).toEqual({ error: "invalid" });
    },
  );

  it("vuelve a leer lo que muestra", () => {
    for (const value of [7, 7.5, 1000, 1.125, 0.07]) {
      expect(parseDecimalText(formatDecimalText(value))).toEqual({ value });
    }
  });
});
