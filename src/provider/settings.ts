import type { Chart } from "klinecharts";
import type {
  PriceAxisType,
  YAxisPosition,
  CompareRule,
  TooltipShowRule,
} from "../data/candle-types";
import type { ResolvedStorage } from "../storage";

export interface KlinechartsUISettingsState {
  // Candle
  candleType: string;
  candleUpColor: string;
  candleDownColor: string;
  compareRule: CompareRule;
  // Price marks
  showLastPrice: boolean;
  showLastPriceLine: boolean;
  showHighPrice: boolean;
  showLowPrice: boolean;
  showIndicatorLastValue: boolean;
  // Axis
  priceAxisType: PriceAxisType;
  yAxisPosition: YAxisPosition;
  yAxisInside: boolean;
  reverseCoordinate: boolean;
  showTimeAxis: boolean;
  // Chart elements
  showGrid: boolean;
  showCrosshair: boolean;
  // Tooltips
  showCandleTooltip: boolean;
  showIndicatorTooltip: boolean;
  tooltipShowRule: TooltipShowRule;
}

export const defaultSettings: KlinechartsUISettingsState = {
  candleType: "candle_solid",
  candleUpColor: "#2DC08E",
  candleDownColor: "#F92855",
  compareRule: "current_open",
  showLastPrice: true,
  showLastPriceLine: true,
  showHighPrice: true,
  showLowPrice: true,
  showIndicatorLastValue: true,
  priceAxisType: "normal",
  yAxisPosition: "right",
  yAxisInside: false,
  reverseCoordinate: false,
  showTimeAxis: true,
  showGrid: true,
  showCrosshair: true,
  showCandleTooltip: true,
  showIndicatorTooltip: true,
  tooltipShowRule: "always",
};

/**
 * klinecharts decides whether to draw a tooltip from `showRule` alone; the
 * `tooltip.show` flag of older versions is no longer read.
 */
export function tooltipRule(
  show: boolean,
  rule: TooltipShowRule,
): TooltipShowRule | "none" {
  return show ? rule : "none";
}

/**
 * Every setting that maps onto a klinecharts style, as one nested object.
 * Used when a fresh chart instance appears: the per-setting setters only ever
 * touch the chart they were called on, so without this a recreated chart would
 * silently keep the library defaults (colors, grid, tooltips, price marks…).
 */
export function buildStyles(settings: KlinechartsUISettingsState): Record<string, unknown> {
  return {
    candle: {
      type: settings.candleType,
      bar: {
        upColor: settings.candleUpColor,
        upBorderColor: settings.candleUpColor,
        upWickColor: settings.candleUpColor,
        downColor: settings.candleDownColor,
        downBorderColor: settings.candleDownColor,
        downWickColor: settings.candleDownColor,
        compareRule: settings.compareRule,
      },
      priceMark: {
        last: {
          show: settings.showLastPrice,
          line: { show: settings.showLastPriceLine },
        },
        high: { show: settings.showHighPrice },
        low: { show: settings.showLowPrice },
      },
      tooltip: {
        showRule: tooltipRule(
          settings.showCandleTooltip,
          settings.tooltipShowRule,
        ),
      },
    },
    indicator: {
      // klinecharts defaults lastValueMark.show to false, while our default
      // settings keep it on — the explicit write keeps chart and UI in sync.
      lastValueMark: { show: settings.showIndicatorLastValue },
      tooltip: {
        showRule: tooltipRule(
          settings.showIndicatorTooltip,
          settings.tooltipShowRule,
        ),
      },
    },
    grid: { show: settings.showGrid },
    xAxis: { show: settings.showTimeAxis },
    crosshair: { show: settings.showCrosshair },
  };
}

/** Settings saved by a previous session, or null when there are none. */
export function readStoredSettings(
  storage: ResolvedStorage | null,
): KlinechartsUISettingsState | null {
  if (!storage?.persists("settings")) return null;
  try {
    const raw = storage.adapter.getItem(storage.key("settings"));
    return raw ? { ...defaultSettings, ...JSON.parse(raw) } : null;
  } catch {
    // corrupt entry: same as nothing stored
    return null;
  }
}

/** Apply price-axis options to the main pane. */
export function overrideCandleAxis(
  chart: Chart | null,
  axis: Record<string, unknown>,
): void {
  // klinecharts types the parameter of `overrideYAxis` as `XAxisOverride`,
  // while the runtime applies these fields to the price axis, hence the cast.
  (
    chart as unknown as {
      overrideYAxis?: (axis: Record<string, unknown>) => void;
    } | null
  )?.overrideYAxis?.({ paneId: "candle_pane", ...axis });
}
