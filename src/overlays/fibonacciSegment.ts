import type { OverlayTemplate, LineAttrs, TextAttrs } from "klinecharts";

const fibonacciSegment: OverlayTemplate = {
  name: "fibonacciSegment",
  totalStep: 3,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ coordinates, overlay, chart }) => {
    const precision = chart.getSymbol()?.pricePrecision ?? 2;
    const lines: LineAttrs[] = [];
    const texts: TextAttrs[] = [];
    if (coordinates.length > 1) {
      const textX =
        coordinates[1].x > coordinates[0].x
          ? coordinates[0].x
          : coordinates[1].x;
      const percents = [1, 0.786, 0.618, 0.5, 0.382, 0.236, 0];
      const yDif = coordinates[0].y - coordinates[1].y;
      const values = overlay.points.map((point) => point.value ?? 0);
      const valueDif = values[0] - values[1];
      percents.forEach((percent) => {
        const y = coordinates[1].y + yDif * percent;
        const price = (values[1] + valueDif * percent).toFixed(precision);
        lines.push({
          coordinates: [
            { x: coordinates[0].x, y },
            { x: coordinates[1].x, y },
          ],
        });
        texts.push({
          x: textX,
          y,
          text: `${price} (${(percent * 100).toFixed(1)}%)`,
          baseline: "bottom",
        });
      });
    }
    return [
      { type: "line", attrs: lines },
      { type: "text", ignoreEvent: true, attrs: texts },
    ];
  },
};

export default fibonacciSegment;
