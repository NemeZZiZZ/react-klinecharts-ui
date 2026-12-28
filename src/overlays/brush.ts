import type { OverlayTemplate } from "klinecharts";
import { registerFigure } from "klinecharts";

function getSqSegDist(
  p: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
) {
  let x = p1.x;
  let y = p1.y;
  let dx = p2.x - x;
  let dy = p2.y - y;

  if (dx !== 0 || dy !== 0) {
    const t = ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = p2.x;
      y = p2.y;
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }

  dx = p.x - x;
  dy = p.y - y;
  return dx * dx + dy * dy;
}

function rdp(points: { x: number; y: number }[], epsilon: number) {
  const len = points.length;
  if (len <= 2) return points;

  const sqEpsilon = epsilon * epsilon;
  const markers = new Uint8Array(len);
  markers[0] = markers[len - 1] = 1;

  const stack: [number, number][] = [[0, len - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let maxSqDist = 0;
    let index = 0;

    for (let i = first + 1; i < last; i++) {
      const sqDist = getSqSegDist(points[i], points[first], points[last]);
      if (sqDist > maxSqDist) {
        maxSqDist = sqDist;
        index = i;
      }
    }

    if (maxSqDist > sqEpsilon) {
      markers[index] = 1;
      stack.push([first, index]);
      stack.push([index, last]);
    }
  }

  const result: { x: number; y: number }[] = [];
  for (let i = 0; i < len; i++) {
    if (markers[i]) result.push(points[i]);
  }
  return result;
}

interface BrushPathAttrs {
  coordinates: { x: number; y: number }[];
}

interface BrushPathStyles {
  color?: string;
  size?: number;
}

registerFigure<BrushPathAttrs, BrushPathStyles>({
  name: "brush_path",
  draw: (ctx, attrs, styles) => {
    const { coordinates } = attrs;
    if (coordinates.length < 2) return;

    ctx.save();
    ctx.setLineDash([]);
    ctx.strokeStyle = styles.color || "#f00";
    ctx.lineWidth = styles.size || 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.beginPath();
    ctx.moveTo(coordinates[0].x, coordinates[0].y);

    if (coordinates.length === 2) {
      ctx.lineTo(coordinates[1].x, coordinates[1].y);
    } else {
      for (let i = 1; i < coordinates.length - 2; i++) {
        const xc = (coordinates[i].x + coordinates[i + 1].x) / 2;
        const yc = (coordinates[i].y + coordinates[i + 1].y) / 2;
        ctx.quadraticCurveTo(coordinates[i].x, coordinates[i].y, xc, yc);
      }
      const last = coordinates.length - 2;
      ctx.quadraticCurveTo(
        coordinates[last].x,
        coordinates[last].y,
        coordinates[last + 1].x,
        coordinates[last + 1].y,
      );
    }

    ctx.stroke();
    ctx.restore();
  },
  checkEventOn: (coordinate, attrs, styles) => {
    const { coordinates } = attrs;
    if (!coordinates || coordinates.length < 2) return false;

    const radius = (styles?.size ?? 2) / 2 + 4;
    const sqRadius = radius * radius;

    for (let i = 0; i < coordinates.length - 1; i++) {
      const sqDist = getSqSegDist(
        coordinate,
        coordinates[i],
        coordinates[i + 1],
      );
      if (sqDist <= sqRadius) return true;
    }
    return false;
  },
});

interface BrushDataPoint {
  /**
   * Bar TIMESTAMP anchoring the stroke point. Despite the name, this used to
   * store the result of `xAxis.convertFromPixel(x)` — a data INDEX (klinecharts
   * axis-level conversion never returns a timestamp), so the stroke drifted
   * whenever history was prepended and serialized layouts anchored to bar
   * numbers. A legacy index value is repaired on first render below.
   */
  timestamp: number;
  value: number;
}

interface BrushData {
  pixels: Array<{ x: number; y: number }>;
  points: BrushDataPoint[];
  isDirty: boolean;
  /**
   * Data-list length at the last legacy-index repair attempt. The repair
   * needs a retry only when pagination changes the data (indices shift) —
   * without this guard an unresolvable point re-ran getDataList() on EVERY
   * animation frame (scroll/zoom/crosshair) forever.
   */
  legacyRepairDataLen?: number;
  // NOTE: a legacy `paneId` field may still exist in persisted extendData
  // from older versions; it is inert (see the onDrawing note below).
}

// This template intentionally REPLACES klinecharts' built-in "brush" overlay
// (`registerOverlay` overwrites by name). The built-in draws in continuous
// mode (press-drag-release); this variant uses the standard click-drag-click
// flow, stores the stroke in data coordinates (so it survives resizes and
// zooms), simplifies it with Ramer-Douglas-Peucker on draw end and renders
// with quadratic-curve smoothing. Renaming the template would break saved
// layouts and the drawing menu, so the shadowing is deliberate.
const brush: OverlayTemplate = {
  name: "brush",
  totalStep: 3,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  onDrawing: (params) => {
    const { overlay, x, y } = params;
    if (x === undefined || y === undefined) return true;
    if (overlay.currentStep !== 2) return true;

    if (!overlay.extendData) {
      overlay.extendData = {
        pixels: [],
        points: [],
        isDirty: false,
      } as BrushData;
    }

    const data = overlay.extendData as BrushData;

    const lastPixel = data.pixels[data.pixels.length - 1];
    if (lastPixel) {
      const dx = x - lastPixel.x;
      const dy = y - lastPixel.y;
      if (dx * dx + dy * dy < 4) return true;
    }

    data.pixels.push({ x, y });
    return true;
  },
  createPointFigures: ({ chart, overlay, xAxis, yAxis }) => {
    const data = overlay.extendData as BrushData | undefined;
    if (!data || !xAxis || !yAxis) return [];

    // Rendering must go through convertTimestampToPixel: convertToPixel on
    // the x-axis takes a data INDEX, which is only incidentally equal to the
    // nearest timestamp's index for in-range values and wrong for anything
    // else (it would hand the numeric timestamp back out as a pixel).
    const toPixelX =
      typeof xAxis.convertTimestampToPixel === "function"
        ? (t: number): number => xAxis.convertTimestampToPixel(t)
        : (t: number): number => t;
    const pixelXToTimestamp =
      typeof xAxis.convertTimestampFromPixel === "function"
        ? (x: number): number => xAxis.convertTimestampFromPixel(x) ?? 0
        : (x: number): number => {
            const list = chart?.getDataList() as
              | { timestamp: number }[]
              | undefined;
            return list?.[Math.round(xAxis.convertFromPixel(x))]?.timestamp ?? 0;
          };

    if (data.pixels.length > 0) {
      // convertTimestampFromPixel runs through the store, so it also
      // EXTRAPOLATES indices beyond the data range into future timestamps.
      for (const p of data.pixels) {
        data.points.push({
          timestamp: pixelXToTimestamp(p.x),
          value: yAxis.convertFromPixel(p.y),
        });
      }
      data.pixels = [];
      data.isDirty = true;
    }

    // Repair legacy strokes whose `timestamp` holds a bar INDEX (see
    // BrushDataPoint): a plausible timestamp is far larger than any data
    // index, so a small value is unambiguous. Retry only when the data list
    // length changed (pagination shifts indices) — not on every frame.
    const dataList = chart?.getDataList() as { timestamp: number }[] | undefined;
    const dataLen = dataList?.length ?? 0;
    if (data.legacyRepairDataLen !== dataLen) {
      data.legacyRepairDataLen = dataLen;
      for (const p of data.points) {
        if (p.timestamp < 1e8) {
          const index = Math.round(p.timestamp);
          p.timestamp = dataList?.[index]?.timestamp ?? p.timestamp;
        }
      }
    }

    let { points } = data;

    // Keyed on the overlay's own step, not on `onDrawEnd`: a handler passed to
    // createOverlay (useDrawingTools does) replaces the template's one.
    if (data.isDirty && overlay.currentStep === -1 && points.length > 2) {
      const pixelPoints = points.map((p) => ({
        x: toPixelX(p.timestamp),
        y: yAxis.convertToPixel(p.value),
      }));

      const simplified = rdp(pixelPoints, 1.5);

      data.points = simplified.map((p) => ({
        timestamp: pixelXToTimestamp(p.x),
        value: yAxis.convertFromPixel(p.y),
      }));
      points = data.points;
      data.isDirty = false;
    }

    // Always derive the stroke from data.points: the simplify frame must
    // render the same quantized positions as every later frame — reusing the
    // raw RDP pixels here made the stroke snap by up to half a bar width on
    // the frame right after draw end.
    const coordinates = points.map((p) => ({
      x: toPixelX(p.timestamp),
      y: yAxis.convertToPixel(p.value),
    }));

    if (points.length < 2) return [];

    // Theme fallback: `defaultStyles` is NOT part of the v10 figure-creator
    // params ({ chart, overlay, coordinates, bounding, xAxis, yAxis }) — it
    // was silently undefined, hardcoding the stroke to a fixed blue in every
    // theme. Read the active theme through the chart instead.
    const themeLine = chart?.getStyles()?.overlay?.line;

    return [
      {
        type: "brush_path",
        attrs: { coordinates },
        styles: {
          color: overlay.styles?.line?.color ?? themeLine?.color,
          size: overlay.styles?.line?.size ?? themeLine?.size ?? 2,
        },
      },
    ];
  },
};

export default brush;
