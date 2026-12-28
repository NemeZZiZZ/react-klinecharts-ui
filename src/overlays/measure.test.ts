import { describe, it, expect } from "vitest";
import measure from "./measure";

describe("measure overlay", () => {
  it("shows the price change with the symbol's precision", () => {
    const createPointFigures = measure.createPointFigures as unknown as (
      params: unknown,
    ) => Array<{ type: string; attrs: { text?: string } }>;
    const figures = createPointFigures({
      chart: { getSymbol: () => ({ ticker: "PEPE", pricePrecision: 6 }) },
      overlay: {
        points: [
          { value: 0.00012, dataIndex: 0, timestamp: 0 },
          { value: 0.00015, dataIndex: 1, timestamp: 60_000 },
        ],
      },
      coordinates: [
        { x: 0, y: 10 },
        { x: 10, y: 0 },
      ],
      yAxis: {},
    }).flat();
    const texts = figures.map((f) => f.attrs.text ?? "");
    expect(texts.some((t) => t.includes("0.000030"))).toBe(true);
  });
});
