import {
  useCallback,
  useMemo,
  useEffect,
  useSyncExternalStore,
} from "react";
import {
  useKlinechartsUIDispatch,
  useKlinechartsUIState,
} from "../provider/ChartTerminalContext";
import type { SharedState } from "../provider/types";
import {
  defaultSettings,
  overrideCandleAxis,
  tooltipRule,
  type KlinechartsUISettingsState,
} from "../provider/settings";
import {
  CANDLE_TYPES,
  PRICE_AXIS_TYPES,
  YAXIS_POSITIONS,
  COMPARE_RULES,
  TOOLTIP_SHOW_RULES,
  type PriceAxisType,
  type YAxisPosition,
  type CompareRule,
  type TooltipShowRule,
} from "../data/candle-types";

export type { KlinechartsUISettingsState };

export interface CandleTypeItem {
  key: string;
  localeKey: string;
}

export interface UseKlinechartsUISettingsReturn extends KlinechartsUISettingsState {
  candleTypes: CandleTypeItem[];
  priceAxisTypes: { key: PriceAxisType; localeKey: string }[];
  yAxisPositions: { key: YAxisPosition; localeKey: string }[];
  compareRules: { key: CompareRule; localeKey: string }[];
  tooltipShowRules: { key: TooltipShowRule; localeKey: string }[];
  setCandleType: (type: string) => void;
  setCandleUpColor: (color: string) => void;
  setCandleDownColor: (color: string) => void;
  setCompareRule: (rule: CompareRule) => void;
  setShowLastPrice: (show: boolean) => void;
  setShowLastPriceLine: (show: boolean) => void;
  setShowHighPrice: (show: boolean) => void;
  setShowLowPrice: (show: boolean) => void;
  setShowIndicatorLastValue: (show: boolean) => void;
  setPriceAxisType: (type: PriceAxisType) => void;
  setYAxisPosition: (position: YAxisPosition) => void;
  setYAxisInside: (inside: boolean) => void;
  setReverseCoordinate: (reverse: boolean) => void;
  setShowTimeAxis: (show: boolean) => void;
  setShowGrid: (show: boolean) => void;
  setShowCrosshair: (show: boolean) => void;
  setShowCandleTooltip: (show: boolean) => void;
  setShowIndicatorTooltip: (show: boolean) => void;
  setTooltipShowRule: (rule: TooltipShowRule) => void;
  resetToDefaults: () => void;
}

export function useKlinechartsUISettings(): UseKlinechartsUISettingsReturn {
  const state = useKlinechartsUIState("chart", "theme");
  const { settingsStore } = useKlinechartsUIDispatch();

  // Settings live in a provider-owned store, NOT in this hook's useState: two
  // components calling the hook used to get two independent copies, each
  // writing the whole slice to the same storage key, so a change made in one
  // panel was invisible to (and eventually overwritten by) the other.
  const store = settingsStore as unknown as SharedState<
    KlinechartsUISettingsState | null
  >;
  const stored = useSyncExternalStore(store.subscribe, store.get, store.get);
  const settings = stored ?? defaultSettings;

  const setSettings = useCallback(
    (updater: (prev: KlinechartsUISettingsState) => KlinechartsUISettingsState) => {
      store.set((prev) => updater(prev ?? defaultSettings));
    },
    [store],
  );

  // Persisted settings are read by the provider. With nothing stored, the first
  // consumer brings in the defaults; without one the chart keeps its own look.
  useEffect(() => {
    if (store.get() === null) store.set(defaultSettings);
  }, [store]);

  const candleTypes = useMemo(
    () =>
      CANDLE_TYPES.map((ct) => ({
        key: ct.key,
        localeKey: ct.localeKey,
      })),
    []
  );

  const priceAxisTypes = useMemo(
    () => PRICE_AXIS_TYPES.map((pat) => ({ key: pat, localeKey: pat })),
    []
  );

  const yAxisPositions = useMemo(
    () => YAXIS_POSITIONS.map((p) => ({ key: p, localeKey: p })),
    []
  );

  const compareRules = useMemo(
    () => COMPARE_RULES.map((r) => ({ key: r, localeKey: r })),
    []
  );

  const tooltipShowRules = useMemo(
    () => TOOLTIP_SHOW_RULES.map((r) => ({ key: r, localeKey: r })),
    []
  );

  const applyPaneAxis = useCallback(
    (axis: Record<string, unknown>) => overrideCandleAxis(state.chart, axis),
    [state.chart]
  );

  const applyStyle = useCallback(
    (path: string, value: unknown) => {
      const parts = path.split(".");
      const styleObj: Record<string, unknown> = {};
      let current: Record<string, unknown> = styleObj;
      for (let i = 0; i < parts.length - 1; i++) {
        current[parts[i]] = {};
        current = current[parts[i]] as Record<string, unknown>;
      }
      current[parts[parts.length - 1]] = value;
      state.chart?.setStyles(styleObj);
    },
    [state.chart]
  );

  const setCandleType = useCallback(
    (type: string) => {
      applyStyle("candle.type", type);
      setSettings((s) => ({ ...s, candleType: type }));
    },
    [applyStyle, setSettings]
  );

  const setCandleUpColor = useCallback(
    (color: string) => {
      state.chart?.setStyles({
        candle: {
          bar: { upColor: color, upBorderColor: color, upWickColor: color },
        },
      });
      setSettings((s) => ({ ...s, candleUpColor: color }));
    },
    [state.chart, setSettings]
  );

  const setCandleDownColor = useCallback(
    (color: string) => {
      state.chart?.setStyles({
        candle: {
          bar: { downColor: color, downBorderColor: color, downWickColor: color },
        },
      });
      setSettings((s) => ({ ...s, candleDownColor: color }));
    },
    [state.chart, setSettings]
  );

  const setCompareRule = useCallback(
    (rule: CompareRule) => {
      applyStyle("candle.bar.compareRule", rule);
      setSettings((s) => ({ ...s, compareRule: rule }));
    },
    [applyStyle, setSettings]
  );

  const setShowLastPrice = useCallback(
    (show: boolean) => {
      applyStyle("candle.priceMark.last.show", show);
      setSettings((s) => ({ ...s, showLastPrice: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowLastPriceLine = useCallback(
    (show: boolean) => {
      applyStyle("candle.priceMark.last.line.show", show);
      setSettings((s) => ({ ...s, showLastPriceLine: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowHighPrice = useCallback(
    (show: boolean) => {
      applyStyle("candle.priceMark.high.show", show);
      setSettings((s) => ({ ...s, showHighPrice: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowLowPrice = useCallback(
    (show: boolean) => {
      applyStyle("candle.priceMark.low.show", show);
      setSettings((s) => ({ ...s, showLowPrice: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowIndicatorLastValue = useCallback(
    (show: boolean) => {
      applyStyle("indicator.lastValueMark.show", show);
      setSettings((s) => ({ ...s, showIndicatorLastValue: show }));
    },
    [applyStyle, setSettings]
  );

  const setPriceAxisType = useCallback(
    (type: PriceAxisType) => {
      applyPaneAxis({ name: type });
      setSettings((s) => ({ ...s, priceAxisType: type }));
    },
    [applyPaneAxis, setSettings]
  );

  const setYAxisPosition = useCallback(
    (position: YAxisPosition) => {
      applyPaneAxis({ position });
      setSettings((s) => ({ ...s, yAxisPosition: position }));
    },
    [applyPaneAxis, setSettings]
  );

  const setYAxisInside = useCallback(
    (inside: boolean) => {
      applyPaneAxis({ inside });
      setSettings((s) => ({ ...s, yAxisInside: inside }));
    },
    [applyPaneAxis, setSettings]
  );

  const setReverseCoordinate = useCallback(
    (reverse: boolean) => {
      applyPaneAxis({ reverse });
      setSettings((s) => ({ ...s, reverseCoordinate: reverse }));
    },
    [applyPaneAxis, setSettings]
  );

  const setShowGrid = useCallback(
    (show: boolean) => {
      applyStyle("grid.show", show);
      setSettings((s) => ({ ...s, showGrid: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowTimeAxis = useCallback(
    (show: boolean) => {
      applyStyle("xAxis.show", show);
      setSettings((s) => ({ ...s, showTimeAxis: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowCrosshair = useCallback(
    (show: boolean) => {
      applyStyle("crosshair.show", show);
      setSettings((s) => ({ ...s, showCrosshair: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowCandleTooltip = useCallback(
    (show: boolean) => {
      applyStyle(
        "candle.tooltip.showRule",
        tooltipRule(show, settings.tooltipShowRule),
      );
      setSettings((s) => ({ ...s, showCandleTooltip: show }));
    },
    [applyStyle, settings.tooltipShowRule, setSettings]
  );

  const setShowIndicatorTooltip = useCallback(
    (show: boolean) => {
      applyStyle(
        "indicator.tooltip.showRule",
        tooltipRule(show, settings.tooltipShowRule),
      );
      setSettings((s) => ({ ...s, showIndicatorTooltip: show }));
    },
    [applyStyle, settings.tooltipShowRule, setSettings]
  );

  const setTooltipShowRule = useCallback(
    (rule: TooltipShowRule) => {
      state.chart?.setStyles({
        candle: {
          tooltip: { showRule: tooltipRule(settings.showCandleTooltip, rule) },
        },
        indicator: {
          tooltip: {
            showRule: tooltipRule(settings.showIndicatorTooltip, rule),
          },
        },
      });
      setSettings((s) => ({ ...s, tooltipShowRule: rule }));
    },
    [
      state.chart,
      settings.showCandleTooltip,
      settings.showIndicatorTooltip,
      setSettings,
    ]
  );

  const resetToDefaults = useCallback(() => {
    setSettings(() => defaultSettings);
    state.chart?.setStyles(state.theme);
    // setStyles(theme) restores klinecharts' built-in lastValueMark.show:
    // false, while defaultSettings.showIndicatorLastValue is true (the
    // bootstrap effect above exists for the same reason). Re-apply the
    // library default so the UI toggle and the chart stay in sync.
    if (defaultSettings.showIndicatorLastValue) {
      state.chart?.setStyles({
        indicator: { lastValueMark: { show: true } },
      });
    }
    // Reset axis options to defaults
    applyPaneAxis({ name: "normal", reverse: false, position: "right", inside: false });
  }, [state.chart, state.theme, applyPaneAxis, setSettings]);

  return {
    ...settings,
    candleTypes,
    priceAxisTypes,
    yAxisPositions,
    compareRules,
    tooltipShowRules,
    setCandleType,
    setCandleUpColor,
    setCandleDownColor,
    setCompareRule,
    setShowLastPrice,
    setShowLastPriceLine,
    setShowHighPrice,
    setShowLowPrice,
    setShowIndicatorLastValue,
    setPriceAxisType,
    setYAxisPosition,
    setYAxisInside,
    setReverseCoordinate,
    setShowTimeAxis,
    setShowGrid,
    setShowCrosshair,
    setShowCandleTooltip,
    setShowIndicatorTooltip,
    setTooltipShowRule,
    resetToDefaults,
  };
}
