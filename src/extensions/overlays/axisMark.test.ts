import { describe, it, expect } from "vitest";
import orderLine from "./orderLine";
import alertLine from "./alertLine";

describe.each([
  ["orderLine", orderLine],
  ["alertLine", alertLine],
])("%s axis mark", (_, template) => {
  const markFor = (fromZero: boolean) => {
    const create = template.createYAxisFigures as unknown as (
      params: unknown,
    ) => Array<{ attrs: { x: number; align: string } }>;
    return create({
      chart: { getSymbol: () => ({ pricePrecision: 2 }) },
      overlay: { points: [{ value: 100 }] },
      coordinates: [{ x: 0, y: 50 }],
      bounding: { width: 60, height: 200, left: 0 },
      yAxis: { isFromZero: () => fromZero },
    })[0].attrs;
  };

  it("sticks to the left edge when the axis grows from zero", () => {
    expect(markFor(true)).toMatchObject({ x: 0, align: "left" });
  });

  it("sticks to the right edge when the axis grows towards zero", () => {
    expect(markFor(false)).toMatchObject({ x: 60, align: "right" });
  });
});
