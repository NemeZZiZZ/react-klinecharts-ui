import { DEFAULT_PERIODS } from "../data/periods";
import type { ResolvedStorage } from "../storage";
import type { Alert } from "./featureTypes";
import type { KlinechartsUIOptions, KlinechartsUIState } from "./types";

export type InitialStateOptions = Pick<
  KlinechartsUIOptions,
  | "datafeed"
  | "defaultSymbol"
  | "defaultPeriod"
  | "defaultTheme"
  | "defaultTimezone"
  | "defaultMainIndicators"
  | "defaultSubIndicators"
  | "defaultLocale"
  | "periods"
  | "styles"
> & { storage: ResolvedStorage | null };

export function createInitialState(
  opts: InitialStateOptions,
): KlinechartsUIState {
  const s = opts.storage;
  const read = <T,>(ns: "alerts" | "indicators", fallback: T): T => {
    if (!s || !s.persists(ns)) return fallback;
    try {
      const raw = s.adapter.getItem(s.key(ns));
      if (!raw) return fallback;
      const parsed: unknown = JSON.parse(raw);
      // Shape check, not just syntax: a stored "null", a string where an
      // array is expected, etc. parses fine but crashes at first use
      // (storedIndicators.main, state.alerts.length, ...). Fall back on
      // any structural mismatch.
      if (parsed === null || typeof parsed !== typeof fallback) {
        return fallback;
      }
      // Symmetric array check: [] for an object fallback (or an object for
      // an array fallback) is the same structural mismatch as a wrong
      // primitive and must fall back too.
      if (Array.isArray(parsed) !== Array.isArray(fallback)) {
        return fallback;
      }
      return parsed as T;
    } catch {
      return fallback;
    }
  };

  // Hydrate indicators. Stored shape: { main: string[], sub: Record<string,string>, axes, visibility }.
  // read() validates only the ROOT shape — a corrupt nested payload like
  // { main: "MA" } would hydrate a string into mainIndicators and crash
  // ChartCanvas' forEach at chart-ready. Validate every field we use.
  const storedIndicators = read<{
    main?: string[];
    sub?: Record<string, string>;
    axes?: Record<string, string>;
    visibility?: Record<string, boolean>;
    params?: Record<string, number[]>;
  }>("indicators", {});
  const isStringRecord = (
    v: unknown,
  ): v is Record<string, string> =>
    v !== null &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.values(v).every((x) => typeof x === "string");
  const hydratedMain =
    Array.isArray(storedIndicators.main) &&
    storedIndicators.main.every((v) => typeof v === "string")
      ? storedIndicators.main
      : undefined;
  const hydratedSub = isStringRecord(storedIndicators.sub)
    ? storedIndicators.sub
    : undefined;
  const hydratedAxes = isStringRecord(storedIndicators.axes)
    ? storedIndicators.axes
    : {};
  const hydratedVisibility =
    storedIndicators.visibility !== null &&
    typeof storedIndicators.visibility === "object" &&
    !Array.isArray(storedIndicators.visibility) &&
    Object.values(storedIndicators.visibility).every(
      (x) => typeof x === "boolean",
    )
      ? storedIndicators.visibility
      : {};
  const storedParams = storedIndicators.params;
  const hydratedParams =
    storedParams !== null &&
    typeof storedParams === "object" &&
    !Array.isArray(storedParams) &&
    Object.values(storedParams).every(
      (x) => Array.isArray(x) && x.every((n) => Number.isFinite(n)),
    )
      ? storedParams
      : {};

  // Same nested-shape guard for alerts: a corrupt element ("garbage")
  // would reconcile into a ghost overlay with id undefined that
  // removeAlert could never target.
  const storedAlerts = read<Alert[]>("alerts", []);
  const hydratedAlerts = storedAlerts.filter(
    (a): a is Alert =>
      a !== null &&
      typeof a === "object" &&
      typeof (a as Alert).id === "string" &&
      typeof (a as Alert).price === "number" &&
      Number.isFinite((a as Alert).price) &&
      ((a as Alert).condition === "crossing_up" ||
        (a as Alert).condition === "crossing_down" ||
        (a as Alert).condition === "crossing"),
  );

  return {
    chart: null,
    datafeed: opts.datafeed,
    symbol: opts.defaultSymbol ?? null,
    period: opts.defaultPeriod ?? (opts.periods ?? DEFAULT_PERIODS)[0],
    theme: opts.defaultTheme ?? "light",
    timezone: opts.defaultTimezone ?? "Asia/Shanghai",
    isLoading: false,
    locale: opts.defaultLocale ?? "en-US",
    periods: opts.periods ?? DEFAULT_PERIODS,
    // Persistence semantics: STORED values win over `default*` props —
    // the user's saved configuration should survive reload even when the
    // app passes defaults. Only when storage is empty/unconfigured do the
    // `default*` props apply, falling back to the built-ins last.
    // (Settings live in their own store, see readStoredSettings.)
    mainIndicators:
      hydratedMain ?? opts.defaultMainIndicators ?? ["MA"],
    subIndicators: hydratedSub ??
      (opts.defaultSubIndicators
        ? opts.defaultSubIndicators.reduce(
            (acc, name) => ({ ...acc, [name]: "" }),
            {} as Record<string, string>,
          )
        : { VOL: "" }),
    indicatorAxes: hydratedAxes,
    indicatorVisibility: hydratedVisibility,
    indicatorParams: hydratedParams,
    collapsedPanes: {},
    alerts: hydratedAlerts,
    measure: { isActive: false, fromPoint: null, result: null },
    replay: {
      isReplaying: false,
      isPaused: false,
      speed: 1 as const,
      barIndex: 0,
      totalBars: 0,
    },
    styles: opts.styles,
    screenshotUrl: null,
  };
}
