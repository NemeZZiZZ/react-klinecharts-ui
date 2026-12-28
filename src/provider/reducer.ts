import type { KlinechartsUIAction, KlinechartsUIState } from "./types";

/** Drop the params of indicators that are no longer active. */
function pruneIndicatorParams(state: KlinechartsUIState): KlinechartsUIState {
  const ids = Object.keys(state.indicatorParams);
  const kept = ids.filter((id) =>
    id.startsWith("main_")
      ? state.mainIndicators.includes(id.slice("main_".length))
      : id.slice("sub_".length) in state.subIndicators,
  );
  if (kept.length === ids.length) return state;
  return {
    ...state,
    indicatorParams: Object.fromEntries(
      kept.map((id) => [id, state.indicatorParams[id]]),
    ),
  };
}

export function reducer(
  state: KlinechartsUIState,
  action: KlinechartsUIAction,
): KlinechartsUIState {
  switch (action.type) {
    case "SET_CHART":
      // A fresh chart mints fresh pane ids, so any recorded collapsed pane
      // (and the height it should expand back to) belongs to the old instance.
      return { ...state, chart: action.chart, collapsedPanes: {} };
    case "SET_SYMBOL":
      return { ...state, symbol: action.symbol };
    case "ENSURE_PRICE_PRECISION":
      // Auto-detected from loaded bars (see detectPricePrecision). Guards:
      // an explicit pricePrecision always wins; without a symbol there is
      // nothing to fill; a STALE init resolving after a symbol switch must not
      // stamp the old symbol's precision onto the new one (the loader's gen
      // counter only bumps once the new symbol's init starts, so the ticker
      // check is the only guard in that window). Same-reference return lets
      // React bail out of the re-render, keeping repeat dispatches free.
      if (
        state.symbol == null ||
        state.symbol.ticker !== action.ticker ||
        state.symbol.pricePrecision !== undefined
      ) {
        return state;
      }
      return {
        ...state,
        symbol: { ...state.symbol, pricePrecision: action.pricePrecision },
      };
    case "SET_PERIOD":
      return { ...state, period: action.period };
    case "SET_THEME":
      return { ...state, theme: action.theme };
    case "SET_TIMEZONE":
      return { ...state, timezone: action.timezone };
    case "SET_LOADING":
      // Identity guard (same rationale as SET_SCREENSHOT_URL): the loader
      // dispatches on every request start/settle, and with overlapping
      // init+forward requests the boolean is often unchanged — without this
      // each scroll page pays a full provider re-render + onStateChange.
      if (state.isLoading === action.isLoading) return state;
      return { ...state, isLoading: action.isLoading };
    case "SET_MAIN_INDICATORS":
      return pruneIndicatorParams({
        ...state,
        mainIndicators: action.indicators,
      });
    case "SET_SUB_INDICATORS":
      return pruneIndicatorParams({
        ...state,
        subIndicators: action.indicators,
      });
    case "SET_INDICATOR_AXES":
      return { ...state, indicatorAxes: action.axes };
    case "SET_INDICATOR_VISIBILITY":
      return { ...state, indicatorVisibility: action.visibility };
    case "SET_INDICATOR_PARAMS": {
      const indicatorParams = { ...state.indicatorParams };
      if (action.params) indicatorParams[action.id] = action.params;
      else delete indicatorParams[action.id];
      return { ...state, indicatorParams };
    }
    case "SET_COLLAPSED_PANES":
      return { ...state, collapsedPanes: action.panes };
    case "SET_ALERTS":
      return { ...state, alerts: action.alerts };
    case "ADD_ALERT":
      return { ...state, alerts: [...state.alerts, action.alert] };
    case "REMOVE_ALERT":
      return {
        ...state,
        alerts: state.alerts.filter((a) => a.id !== action.id),
      };
    case "CLEAR_ALERTS":
      return { ...state, alerts: [] };
    case "ASSIGN_ALERT":
      return {
        ...state,
        alerts: state.alerts.map((a) =>
          a.id === action.id ? { ...a, ...action.binding } : a,
        ),
      };
    case "MARK_ALERT_TRIGGERED": {
      if (action.ids.length === 0) return state;
      const triggered = new Set(action.ids);
      return {
        ...state,
        alerts: state.alerts.map((a) =>
          triggered.has(a.id) ? { ...a, triggered: true } : a,
        ),
      };
    }
    case "SET_MEASURE":
      return { ...state, measure: { ...state.measure, ...action.measure } };
    case "SET_REPLAY":
      return { ...state, replay: { ...state.replay, ...action.replay } };
    case "SET_STYLES":
      return { ...state, styles: action.styles };
    case "SET_LOCALE":
      return { ...state, locale: action.locale };
    case "SET_SCREENSHOT_URL":
      // Identity guard: the reset effect in useScreenshot fires on mount with
      // url null while the state is already null — without this every mount
      // pays a gratuitous re-render of the whole terminal.
      if (state.screenshotUrl === action.url) return state;
      return { ...state, screenshotUrl: action.url };
    default:
      return state;
  }
}
