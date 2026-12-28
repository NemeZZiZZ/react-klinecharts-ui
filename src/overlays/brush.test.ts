import { describe, it, expect } from "vitest";
import brush from "./brush";

const axis = {
  convertTimestampToPixel: (t: number) => t - 1e12,
  convertTimestampFromPixel: (x: number) => x + 1e12,
  convertToPixel: (v: number) => v,
  convertFromPixel: (y: number) => y,
};
const chart = {
  getDataList: () => [],
  getStyles: () => ({ overlay: { line: { color: "#fff", size: 1 } } }),
};

function render(overlay: unknown) {
  return (brush.createPointFigures as (params: unknown) => unknown)({
    chart,
    overlay,
    xAxis: axis,
    yAxis: axis,
  });
}

interface Stroke {
  currentStep: number;
  extendData?: { points: unknown[] };
}

/** Draw a straight stroke, rendering after every mouse move as the chart does. */
function drawStroke(overlay: Stroke) {
  for (let i = 0; i <= 20; i++) {
    (brush.onDrawing as (params: unknown) => unknown)({
      overlay,
      x: i * 10,
      y: 50,
    });
    render(overlay);
  }
}

describe("brush simplification", () => {
  it("simplifies a finished stroke even when the caller replaced onDrawEnd", () => {
    const overlay: Stroke = { currentStep: 2 };
    drawStroke(overlay);

    overlay.currentStep = -1;
    render(overlay);

    expect(overlay.extendData?.points).toHaveLength(2);
  });

  it("keeps every point while the stroke is still being drawn", () => {
    const overlay: Stroke = { currentStep: 2 };
    drawStroke(overlay);

    expect(overlay.extendData?.points).toHaveLength(21);
  });
});
