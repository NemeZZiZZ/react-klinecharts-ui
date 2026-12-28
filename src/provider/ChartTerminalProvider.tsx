import {
  useReducer,
  useMemo,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  useSyncExternalStore,
  type ReactElement,
} from "react";
import type {
  Datafeed,
  KlinechartsUIOptions,
  KlinechartsUIState,
  KlinechartsUIAction,
} from "./types";
import {
  KlinechartsUIStateContext,
  KlinechartsUIDispatchContext,
} from "./ChartTerminalContext";
import { DEFAULT_PERIODS, type TerminalPeriod } from "../data/periods";
import { registerExtensions, ensureAlertLineRegistered } from "../extensions";
import { getOverlaysScoped } from "../utils/overlays";
import {
  registerOverlay,
  type KLineData,
  type SymbolInfo,
} from "klinecharts";
import { resolveStorage, type ResolvedStorage, type StorageOptions } from "../storage";
import { createUndoRedoStore } from "./undoRedoStore";
import {
  activateHotkeyTarget,
  hotkeyLetter,
  isHotkeyTarget,
  registerHotkeyTarget,
  type HotkeyTarget,
} from "./hotkeyTarget";
import { createSharedState } from "./sharedState";
import { readStoredSettings } from "./settings";
import { SettingsOwner } from "./SettingsOwner";
import {
  readDrawingOverlays,
  drawingOverlaysEqual,
  isFinishedDrawing,
  isRemovalRecordingPaused,
  snapshotDrawing,
  type DrawingOverlayInfo,
} from "./drawingOverlays";
import {
  claimAutoSaveSlot,
  createLayoutBackend,
  createLayoutEntry,
  holdAutoSaveSlot,
  releaseAutoSaveSlot,
  readLayoutEntry,
  writeLayoutEntry,
  serializeChartLayout,
  layoutContentSignature,
  generateLayoutId,
  type LayoutEntry,
} from "./layouts";
import type { Alert } from "./featureTypes";
import { checkAlert, isAlertInContext, type AlertCheckpoint } from "./alerts";
import type { ReplayRestoreData } from "../utils/createDataLoader";
import {
  applyWatchlistTick,
  blankWatchlistItem,
  type WatchlistItem,
} from "./watchlist";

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

export function KlinechartsUIProvider({
  datafeed,
  defaultSymbol,
  defaultPeriod,
  defaultTheme = "light",
  defaultTimezone = "Asia/Shanghai",
  // NOTE: no destructuring default here — the init function must distinguish
  // "consumer passed default*" (wins) from "use stored value" (hydrate).
  defaultMainIndicators,
  defaultSubIndicators,
  defaultLocale = "en-US",
  periods,
  styles,
  registerExtensions: shouldRegister = true,
  overlays: extraOverlays,
  storage: storageOptions,
  children,
  onStateChange,
  onSymbolChange,
  onPeriodChange,
  onThemeChange,
  onTimezoneChange,
  onMainIndicatorsChange,
  onSubIndicatorsChange,
  onSettingsChange,
}: KlinechartsUIOptions): ReactElement {
  // Resolve storage once for the lifetime of the provider. `storageOptions` is
  // captured by value (not reference) so an inline consumer prop won't churn
  // the resolved object. `null` when persistence is disabled.
  const resolvedStorage = useMemo<ResolvedStorage | null>(
    () => (storageOptions ? resolveStorage(storageOptions as StorageOptions) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Lazy initializer — runs only once, avoiding a new object on every render.
  const [reducerState, dispatch] = useReducer(
    reducer,
    {
      datafeed,
      defaultSymbol,
      defaultPeriod,
      defaultTheme,
      defaultTimezone,
      defaultMainIndicators,
      defaultSubIndicators,
      defaultLocale,
      periods,
      styles,
      storage: resolvedStorage,
    },
    (opts) => {
      const s = opts.storage as ResolvedStorage | null;
      const read = <T,>(ns: "alerts" | "settings" | "indicators", fallback: T): T => {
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
    },
  );

  // The datafeed is a prop and can be swapped at runtime, so the public state
  // mirrors the live one instead of the feed captured by the initializer.
  const state = useMemo<KlinechartsUIState>(
    () =>
      reducerState.datafeed === datafeed
        ? reducerState
        : { ...reducerState, datafeed },
    [reducerState, datafeed],
  );

  const fullscreenContainerRef = useRef<HTMLElement | null>(null);
  const undoRedoListenerRef = useRef<import("./types").UndoRedoListener | null>(null);
  const undoRedoInstancesRef = useRef<import("./types").UndoRedoInstance[]>([]);
  // Shared undo/redo history (see createUndoRedoStore). One store per provider
  // so independent charts keep separate histories, while every useUndoRedo
  // instance of a chart sees the same one.
  const undoRedoStore = useMemo(() => createUndoRedoStore(), []);
  const undoRedoStoreRef = useRef(undoRedoStore);
  // Shared chart settings (see createSharedState), applied by SettingsOwner.
  const settingsStore = useMemo(
    () => createSharedState<unknown>(readStoredSettings(resolvedStorage)),
    [resolvedStorage],
  );

  // --- Shared drawing-overlay snapshot + single poller ----------------------
  // klinecharts v10 has no overlay add/remove event, so the drawing list has to
  // be polled. The provider owns the snapshot and ONE interval (started at the
  // first useDrawingTools subscriber, stopped at the last unsubscribe) instead
  // of one interval per hook instance — N toolbars used to mean N getOverlays()
  // calls per second, each allocating a fresh array.
  const drawingOverlaysStore = useMemo(
    () => createSharedState<unknown>([] as DrawingOverlayInfo[]),
    [],
  );
  const drawingPollCountRef = useRef(0);
  const drawingPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // --- Shared layouts list + auto-save --------------------------------------
  // Both are a property of the provider (one storage key), not of a hook: with
  // hook-local state two useLayoutManager() consumers hydrated two lists and
  // each ran its own 5s auto-save sweep against the same key.
  const layoutStore = useMemo(
    () => createSharedState<unknown>([] as LayoutEntry[]),
    [],
  );
  const layoutAutoSaveStore = useMemo(() => createSharedState(false), []);
  const layoutBackend = useMemo(
    () => createLayoutBackend(resolvedStorage),
    [resolvedStorage],
  );
  const autoSaveIdRef = useRef<string | null>(null);
  const autoSaveSignatureRef = useRef<string | null>(null);

  // --- Shared watchlist + quote subscriptions -------------------------------
  // Both the rows and the datafeed subscriptions are a property of the
  // provider, not of a hook: with hook-local state two useWatchlist()
  // consumers each subscribed to the same tickers (double quotes per tick)
  // and rendered two independent lists. The provider owns ONE subscription
  // per ticker and one shared row list.
  const watchlistStore = useMemo(
    () => createSharedState<unknown>([] as WatchlistItem[]),
    [],
  );
  const watchlistSubsRef = useRef(
    new Map<
      string,
      {
        symbolInfo: SymbolInfo;
        period: TerminalPeriod;
        feed: Datafeed;
        callback: (bar: KLineData) => void;
      }
    >(),
  );

  // Provider-owned feature resources (single owner across all hook instances).
  // Multi-listener: several components (toolbar, status bar, sound trigger) can
  // observe alert firings without one overwriting the other.
  const alertTriggeredListenersRef = useRef<
    Set<(alert: import("./featureTypes").Alert) => void>
  >(new Set());
  const replayIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const replaySavedDataRef = useRef<import("klinecharts").KLineData[]>([]);
  const replayIndexRef = useRef<number>(0);
  // Mirror of `state.replay.isReplaying` read by the replay-aware DataLoader
  // intercept (in createDataLoader, wired by ChartCanvas). A ref (not state) so
  // the loader — created once per chart — always sees the current flag.
  const replayActiveRef = useRef(false);
  const replayRestoreRef = useRef<ReplayRestoreData | null>(null);

  // Tracks the current state so enhancedDispatch can compute the new state
  // synchronously (reducer is pure, so we can call it before dispatch).
  // `enhancedDispatch` keeps this ref in sync on every dispatched action; the
  // effect below catches any state change that bypasses enhancedDispatch (e.g.
  // SET_CHART registered from a hook). Mutating a ref during render is not
  // allowed by React 19, so we defer to a commit-phase effect.
  const stateRef = useRef(state);
  const getState = useCallback(() => stateRef.current, []);

  // Keep latest callbacks in a ref so enhancedDispatch closure never goes stale.
  const callbacksRef = useRef({
    onStateChange,
    onSymbolChange,
    onPeriodChange,
    onThemeChange,
    onTimezoneChange,
    onMainIndicatorsChange,
    onSubIndicatorsChange,
  });

  useEffect(() => {
    stateRef.current = state;
    // One-way propagation: stopReplay clears the ref EARLY (before its
    // dispatched state commits), so blindly mirroring `state.replay.
    // isReplaying` here would transiently RE-ARM the ref from the stale
    // state of the same commit (a getBars entering that window would be
    // served the old replay slice). startReplay sets the ref itself.
    if (!state.replay.isReplaying) {
      replayActiveRef.current = false;
    }
    callbacksRef.current = {
      onStateChange,
      onSymbolChange,
      onPeriodChange,
      onThemeChange,
      onTimezoneChange,
      onMainIndicatorsChange,
      onSubIndicatorsChange,
    };
  });

  // --- Shared drawing-overlay polling (one interval per provider) -----------
  const refreshDrawingOverlays = useCallback(() => {
    const next = readDrawingOverlays(stateRef.current.chart);
    const prev = drawingOverlaysStore.get() as DrawingOverlayInfo[];
    // Equality check: the interval ticks every second, and an unconditional
    // `set` would re-render every subscriber with a fresh array even when no
    // drawing changed.
    if (!drawingOverlaysEqual(prev, next)) drawingOverlaysStore.set(next);
  }, [drawingOverlaysStore]);

  const handleDrawingRemoved = useCallback(
    (event: { overlay: unknown }) => {
      const overlay = event.overlay as { currentStep?: number };
      if (isRemovalRecordingPaused() || !isFinishedDrawing(overlay)) return;
      undoRedoListenerRef.current?.({
        type: "overlays_removed",
        data: { overlays: [snapshotDrawing(overlay)] },
      });
      // klinecharts calls this before the overlay leaves its list.
      queueMicrotask(refreshDrawingOverlays);
    },
    [refreshDrawingOverlays],
  );

  const stopDrawingPoll = useCallback(() => {
    if (drawingPollTimerRef.current !== null) {
      clearInterval(drawingPollTimerRef.current);
      drawingPollTimerRef.current = null;
    }
  }, []);

  const startDrawingPoll = useCallback(() => {
    if (drawingPollTimerRef.current !== null) return;
    // No subscribers (no useDrawingTools mounted) or no chart yet — nothing to
    // poll. The effect below starts it as soon as both exist.
    if (drawingPollCountRef.current === 0) return;
    if (!stateRef.current.chart) return;
    drawingPollTimerRef.current = setInterval(() => {
      refreshDrawingOverlays();
    }, 1000);
  }, [refreshDrawingOverlays]);

  const subscribeDrawingOverlays = useCallback(() => {
    drawingPollCountRef.current += 1;
    startDrawingPoll();
    return () => {
      drawingPollCountRef.current -= 1;
      if (drawingPollCountRef.current <= 0) stopDrawingPoll();
    };
  }, [startDrawingPoll, stopDrawingPoll]);

  // (Re)start the single poller when the chart instance changes, and refresh
  // immediately so the shared snapshot never shows the previous chart's
  // drawings (a new chart starts with none).
  useEffect(() => {
    stopDrawingPoll();
    refreshDrawingOverlays();
    startDrawingPoll();
    return stopDrawingPoll;
  }, [state.chart, startDrawingPoll, stopDrawingPoll, refreshDrawingOverlays]);

  // --- Shared watchlist subscriptions (one per ticker per provider) ---------
  // Opens the subscription and records it. Returns false (and leaves no record)
  // when the feed throws, so a later attempt is not blocked by a stale entry.
  const openWatchlistSub = useCallback(
    (ticker: string, period: TerminalPeriod): boolean => {
      const subs = watchlistSubsRef.current;
      // The feed is stored PER SUB: a datafeed swap must unsubscribe from the
      // feed the sub was opened on, never from the new one.
      const sub = {
        symbolInfo: { ticker } as SymbolInfo,
        period,
        feed: datafeed,
        callback: (bar: KLineData) => {
          // A feed can still deliver ticks after unsubscribe (or never honour
          // it); only the current sub of the ticker may touch the row.
          if (subs.get(ticker) !== sub) return;
          watchlistStore.set(
            applyWatchlistTick(
              watchlistStore.get() as WatchlistItem[],
              ticker,
              bar,
            ),
          );
        },
      };
      // Recorded BEFORE subscribing: a feed may emit its first quote
      // synchronously, and a concurrent unsubscribe must see the sub.
      subs.set(ticker, sub);
      try {
        datafeed.subscribe(sub.symbolInfo, period, sub.callback);
        return true;
      } catch {
        subs.delete(ticker);
        return false;
      }
    },
    [datafeed, watchlistStore],
  );

  const subscribeWatchlist = useCallback(
    (ticker: string) => {
      if (watchlistSubsRef.current.has(ticker)) return;
      // Add the row BEFORE subscribing: a feed that emits its first quote
      // synchronously inside subscribe() would otherwise find no row to
      // update and the snapshot would be lost.
      const prev = watchlistStore.get() as WatchlistItem[];
      const addedRow = !prev.some((item) => item.ticker === ticker);
      if (addedRow) {
        watchlistStore.set([...prev, blankWatchlistItem(ticker)]);
      }
      if (!openWatchlistSub(ticker, stateRef.current.period) && addedRow) {
        const cur = watchlistStore.get() as WatchlistItem[];
        watchlistStore.set(cur.filter((item) => item.ticker !== ticker));
      }
    },
    [openWatchlistSub, watchlistStore],
  );

  const unsubscribeWatchlist = useCallback(
    (ticker: string) => {
      const sub = watchlistSubsRef.current.get(ticker);
      if (sub) {
        try {
          sub.feed.unsubscribe(sub.symbolInfo, sub.period, sub.callback);
        } catch {
          // a failing feed must not break list management
        }
        watchlistSubsRef.current.delete(ticker);
      }
      const prev = watchlistStore.get() as WatchlistItem[];
      if (prev.some((item) => item.ticker === ticker)) {
        watchlistStore.set(prev.filter((item) => item.ticker !== ticker));
      }
    },
    [watchlistStore],
  );

  // Re-subscribe every watchlist ticker when the period changes: subscriptions
  // are pinned to the period captured at add-time, and without this the rows
  // kept quoting the old timeframe after a period switch. Periods are compared
  // by value (span/type) so a mere object-identity churn does not churn
  // subscriptions. A datafeed swap re-opens the subs on the new feed while
  // unsubscribing from the one they were opened on (tracked PER SUB — a shared
  // feed ref raced when a new ticker subscribed between the swap and this
  // reconciliation).
  useEffect(() => {
    const period = state.period;
    watchlistSubsRef.current.forEach((sub, ticker) => {
      const samePeriod =
        sub.period.span === period.span && sub.period.type === period.type;
      const sameFeed = sub.feed === datafeed;
      if (samePeriod && sameFeed) return;
      try {
        sub.feed.unsubscribe(sub.symbolInfo, sub.period, sub.callback);
      } catch {
        // ignore — the row below re-subscribes either way
      }
      openWatchlistSub(ticker, period);
    });
  }, [state.period, datafeed, openWatchlistSub]);

  // Unsubscribe everything on provider unmount (the hook no longer owns any
  // subscription, so a shared per-ticker sub must not outlive the provider).
  // Each sub carries the feed it was opened on — a runtime datafeed swap must
  // never unsubscribe from (or leak on) the wrong feed.
  useEffect(() => {
    const subs = watchlistSubsRef.current;
    return () => {
      subs.forEach((sub) => {
        try {
          sub.feed.unsubscribe(sub.symbolInfo, sub.period, sub.callback);
        } catch {
          // teardown must not throw
        }
      });
      subs.clear();
    };
  }, []);

  /**
   * Wraps dispatch so that per-action callbacks are called synchronously.
   * Because React's dispatch is async, we pre-compute the new state by
   * calling reducer() directly (it is pure) — this gives onStateChange the
   * correct post-action state without any useEffect delay.
   */
  const enhancedDispatch = useCallback((action: KlinechartsUIAction) => {
    const prevState = stateRef.current;
    const newState = reducer(prevState, action);
    stateRef.current = newState; // Update immediately so sequential sync dispatches see the new state
    dispatch(action);
    const cbs = callbacksRef.current;
    cbs.onStateChange?.(action, newState, prevState);
    switch (action.type) {
      case "SET_SYMBOL":
        cbs.onSymbolChange?.(action.symbol);
        break;
      case "SET_PERIOD":
        cbs.onPeriodChange?.(action.period);
        break;
      case "SET_THEME":
        cbs.onThemeChange?.(action.theme);
        break;
      case "SET_TIMEZONE":
        cbs.onTimezoneChange?.(action.timezone);
        break;
      case "SET_MAIN_INDICATORS":
        cbs.onMainIndicatorsChange?.(action.indicators);
        break;
      case "SET_SUB_INDICATORS":
        cbs.onSubIndicatorsChange?.(action.indicators);
        break;
    }
  }, []);

  // Capture initial overlays in a ref so the effect doesn't re-run when the
  // consumer passes an inline array (which would be a new reference each render).
  const extraOverlaysRef = useRef(extraOverlays);

  // datafeed and onSettingsChange are NOT mirrored into refs for the dispatch
  // context: a ref read inside useMemo would go stale when the consumer swaps
  // the prop at runtime (e.g. authenticated feed after login), silently leaving
  // useCompare / useSymbolSearch / useWatchlist / ChartCanvas on the old feed.
  // Instead they are included in the useMemo deps below so the context — and its
  // consumers — update when the prop reference changes. Consumers that pass an
  // inline datafeed object / arrow callback every render should memoize it.

  // A layout effect: react-klinecharts creates the chart (and with it the
  // default indicators) in a child's passive effect, which runs before the
  // provider's own passive effects. Registering there would be too late.
  useLayoutEffect(() => {
    if (shouldRegister) {
      registerExtensions();
    }
    extraOverlaysRef.current?.forEach((overlay) => registerOverlay(overlay));
  }, [shouldRegister]);

  useEffect(() => {
    if (state.chart && state.styles) {
      state.chart.setStyles(state.styles);
    }
  }, [state.chart, state.styles]);

  // Ticker the chart shows. The chart's own symbol covers consumers that set it
  // directly instead of through the provider.
  const alertSymbol = state.symbol?.ticker ?? state.chart?.getSymbol()?.ticker;
  const alertPeriod = state.period?.label;

  // Keep the alert lines on the chart equal to the alerts of the open symbol.
  // Alerts hydrate from storage without lines, a chart remount drops them, and
  // a symbol change makes the drawn ones foreign.
  useEffect(() => {
    const chart = state.chart;
    if (!chart) return;
    const context = { symbol: alertSymbol, period: alertPeriod };
    const visible = state.alerts.filter((a) => isAlertInContext(a, context));
    const visibleIds = new Set(visible.map((a) => a.id));
    for (const line of chart.getOverlays({ groupId: "price_alerts" })) {
      if (!visibleIds.has(line.id)) chart.removeOverlay({ id: line.id });
    }
    if (visible.length === 0) return;
    ensureAlertLineRegistered();
    for (const alert of visible) {
      // Guard against duplicates: addAlert already creates the overlay on the
      // happy path, and re-running this effect must not stack a second line.
      // Scoped lookup: a valid id ignores groupId in klinecharts v10.
      if (getOverlaysScoped(chart, { id: alert.id, groupId: "price_alerts" }).length > 0)
        continue;
      chart.createOverlay({
        name: "alertLine",
        id: alert.id,
        groupId: "price_alerts",
        points: [{ value: alert.price }],
        extendData: alert.extendData,
        lock: true,
      });
    }
  }, [state.chart, state.alerts, alertSymbol, alertPeriod]);

  // Provider-owned alert poller (single owner). Runs one 1s interval, only
  // while there is a chart and at least one alert, so multiple useAlerts
  // instances never spawn their own.
  const hasAlerts = state.alerts.length > 0;
  const isReplaying = state.replay.isReplaying;
  useEffect(() => {
    const chart = state.chart;
    // Replayed bars are history: alerts neither fire nor observe them.
    if (!chart || !hasAlerts || isReplaying) return;

    const checkpoints = new Map<string, AlertCheckpoint>();
    const context = { symbol: alertSymbol, period: alertPeriod };
    // After a symbol, period or replay change the chart keeps the previous bars
    // until the reload settles. Later loads only prepend history.
    let settled = false;

    const interval = setInterval(() => {
      if (!settled) {
        if (stateRef.current.isLoading) return;
        settled = true;
      }
      // Set before the state commits when a replay starts.
      if (replayActiveRef.current) return;
      const dataList = chart.getDataList();
      if (!dataList || dataList.length === 0) return;

      // Several alerts may watch the same indicator; query the chart once.
      const resultCache = new Map<string, unknown[]>();
      const readResult = (indicatorId: string): unknown[] => {
        const cached = resultCache.get(indicatorId);
        if (cached) return cached;
        let result: unknown[] = [];
        try {
          let indicators = chart.getIndicators({ id: indicatorId });
          if (!indicators || indicators.length === 0) {
            // Tolerate a bare indicator NAME: canonical ids here are
            // `main_<name>`/`sub_<name>`, but AlertTarget.indicatorId is an
            // unconstrained string and v10's filter ignores `name` next to a
            // valid id — an alert on "RSI" would otherwise sit armed forever.
            indicators = chart.getIndicators({ name: indicatorId });
          }
          const raw = indicators?.[0]?.result;
          if (Array.isArray(raw)) result = raw;
        } catch {
          // Unreadable indicator: same as one without values.
        }
        resultCache.set(indicatorId, result);
        return result;
      };

      const fired: Alert[] = [];
      for (const alert of stateRef.current.alerts) {
        if (alert.triggered || !isAlertInContext(alert, context)) continue;
        const { target } = alert;
        const { triggered, checkpoint } = checkAlert(
          alert,
          dataList,
          checkpoints.get(alert.id),
          (index) => {
            if (target?.type !== "indicator") return null;
            const row = readResult(target.indicatorId)[index];
            if (!row || typeof row !== "object") return null;
            const value = (row as Record<string, unknown>)[target.figureKey];
            return typeof value === "number" ? value : null;
          },
        );
        if (checkpoint) checkpoints.set(alert.id, checkpoint);
        if (triggered) fired.push({ ...alert, triggered: true });
      }
      if (fired.length === 0) return;

      // Marked before notifying, so a failing listener cannot make the alert
      // fire again every second. MARK_ALERT_TRIGGERED (not SET_ALERTS) only
      // flips the listed ids and composes with a concurrent add/remove.
      enhancedDispatch({
        type: "MARK_ALERT_TRIGGERED",
        ids: fired.map((a) => a.id),
      });
      for (const alert of fired) {
        for (const listener of [...alertTriggeredListenersRef.current]) {
          try {
            listener(alert);
          } catch (error) {
            console.error("onAlertTriggered listener failed:", error);
          }
        }
      }
    }, 1000);

    return () => clearInterval(interval);
    // The KLineChart component is not remounted when the data is replaced, so
    // the context deps are what drops the checkpoints of the previous data.
  }, [
    state.chart,
    alertSymbol,
    alertPeriod,
    hasAlerts,
    isReplaying,
    enhancedDispatch,
  ]);

  // Auto-save flag for layouts, mirrored from the shared store so the sweep
  // below re-runs when any useLayoutManager instance toggles it.
  const layoutAutoSaveEnabled = useSyncExternalStore(
    layoutAutoSaveStore.subscribe,
    layoutAutoSaveStore.get,
    layoutAutoSaveStore.get,
  );

  // --- Persistence write-back ------------------------------------------------
  // Each persisted slice is written through its own effect on the relevant
  // state field. Effects (not enhancedDispatch interception) so raw `dispatch`
  // calls and reducer state changes are covered uniformly, and the writes stay
  // in the commit phase (React 19 compliant). All writes are guarded by the
  // resolved storage config and swallow adapter errors so a failing backend
  // never breaks the chart.
  const writeNs = useCallback(
    (ns: "alerts" | "indicators", value: unknown) => {
      if (!resolvedStorage || !resolvedStorage.persists(ns)) return;
      try {
        resolvedStorage.adapter.setItem(
          resolvedStorage.key(ns),
          JSON.stringify(value),
        );
      } catch {
        // adapter failure (quota, serialization) is non-fatal for the chart
      }
    },
    [resolvedStorage],
  );

  useEffect(() => {
    writeNs("alerts", state.alerts);
  }, [state.alerts, writeNs]);

  useEffect(() => {
    writeNs("indicators", {
      main: state.mainIndicators,
      sub: state.subIndicators,
      axes: state.indicatorAxes,
      visibility: state.indicatorVisibility,
      params: state.indicatorParams,
    });
  }, [
    state.mainIndicators,
    state.subIndicators,
    state.indicatorAxes,
    state.indicatorVisibility,
    state.indicatorParams,
    writeNs,
  ]);

  // --- Layout auto-save sweep (one timer per provider) -----------------------
  //
  // A periodic sweep (every 5s) instead of a deps-driven debounce: the debounce
  // could only observe the state slices in its dependency array, so drawing
  // edits — which live inside klinecharts, have no provider state and no change
  // event — never re-armed it and were never auto-saved, while an untouched
  // chart still got an "Auto-save" entry 5s after enabling.
  //
  // The sweep serializes the chart on an interval and writes only when the
  // layout content actually differs from the last written one. State is read
  // through `stateRef` (not deps) so a symbol/period/axis change does not
  // restart the 5s window — only a chart swap or a toggle does.
  useEffect(() => {
    // Persistence disabled (storage configured without the "layouts"
    // namespace, or no chart): running the timer would only churn no-op writes.
    if (!layoutBackend || !layoutAutoSaveEnabled || !state.chart) {
      // Re-baseline on the next enable so a re-enable does not diff against a
      // stale snapshot from a previous session of the flag.
      autoSaveSignatureRef.current = null;
      return;
    }

    const serialize = () => {
      const current = stateRef.current;
      return serializeChartLayout({
        chart: current.chart,
        symbol: current.symbol,
        period: current.period?.label ?? "",
        indicatorAxes: current.indicatorAxes,
      });
    };

    const upsertEntry = (entry: LayoutEntry) => {
      const prev = layoutStore.get() as LayoutEntry[];
      const index = prev.findIndex((e) => e.id === entry.id);
      if (index === -1) {
        layoutStore.set([...prev, entry]);
        return;
      }
      const next = prev.slice();
      next[index] = entry;
      layoutStore.set(next);
    };

    // Baseline: remember what is already on the chart, so merely enabling
    // auto-save (or this effect re-running) does not write an unchanged copy.
    if (autoSaveSignatureRef.current === null) {
      autoSaveSignatureRef.current = (() => {
        const chartState = serialize();
        return chartState ? layoutContentSignature(chartState) : null;
      })();
    }

    const timer = setInterval(() => {
      const chartState = serialize();
      if (!chartState) return;
      const signature = layoutContentSignature(chartState);
      if (signature === null || signature === autoSaveSignatureRef.current) {
        return;
      }

      const now = Date.now();
      autoSaveIdRef.current ??= claimAutoSaveSlot(layoutBackend);
      const slotId = autoSaveIdRef.current;
      const existing = slotId ? readLayoutEntry(layoutBackend, slotId) : null;
      const entry: LayoutEntry = {
        // A slot deleted externally (layout manager) is replaced by a new one.
        id: existing?.id ?? generateLayoutId(),
        name: existing?.name ?? "Auto-save",
        timestamp: existing?.timestamp ?? now,
        symbol: chartState.meta.symbol,
        period: chartState.meta.period,
        lastModified: now,
        autoSave: true,
        state: chartState,
      };
      const saved = existing
        ? writeLayoutEntry(layoutBackend, entry.id, entry)
        : createLayoutEntry(layoutBackend, entry);
      // The signature is consumed only by a successful write, so a failed one
      // is retried on the next sweep.
      if (!saved) return;
      autoSaveSignatureRef.current = signature;
      if (slotId && slotId !== entry.id) releaseAutoSaveSlot(slotId);
      holdAutoSaveSlot(entry.id);
      autoSaveIdRef.current = entry.id;
      upsertEntry(entry);
    }, 5000);

    return () => clearInterval(timer);
  }, [
    layoutBackend,
    layoutStore,
    layoutAutoSaveEnabled,
    state.chart,
    // `state.symbol`/`state.period` are intentionally NOT deps (read through
    // stateRef) — including them would restart the 5s window on every symbol
    // switch and delay the first auto-save after it.
  ]);

  // Give the slot back on unmount so the next mount can pick it up again.
  useEffect(
    () => () => {
      if (autoSaveIdRef.current) releaseAutoSaveSlot(autoSaveIdRef.current);
      autoSaveIdRef.current = null;
    },
    [],
  );

  // Provider owns the undo/redo hotkeys: one window listener for the whole
  // chart, driving the owning useUndoRedo instance (registry[0]). Previously
  // every instance added its own listener and all but the owner bailed out at
  // the top of the handler — N listeners doing one instance's worth of work,
  // and a single Ctrl+Z was one keystroke away from being applied twice if the
  // ownership guard ever slipped.
  // With several charts on the page only the one last clicked or edited reacts.
  useEffect(() => {
    const hotkeyTarget: HotkeyTarget = {
      canHandle: () => undoRedoInstancesRef.current.length > 0,
    };
    const unregister = registerHotkeyTarget(hotkeyTarget);

    const handlePointerDown = (e: PointerEvent) => {
      const node = e.target as Node | null;
      if (
        fullscreenContainerRef.current?.contains(node) ||
        stateRef.current.chart?.getDom()?.contains(node)
      ) {
        activateHotkeyTarget(hotkeyTarget);
      }
    };

    // An emptied history (symbol change, layout load) is not a user edit.
    const unsubscribe = undoRedoStore.subscribe(() => {
      if (
        undoRedoStore.getUndoStack().length > 0 ||
        undoRedoStore.getRedoStack().length > 0
      ) {
        activateHotkeyTarget(hotkeyTarget);
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (!e.ctrlKey && !e.metaKey) return;

      const owner = undoRedoInstancesRef.current[0];
      if (!owner || !isHotkeyTarget(hotkeyTarget)) return;

      // Don't hijack native text undo/redo: typing in a symbol search, layout
      // rename, indicator params or the script editor must keep the browser's
      // own Ctrl+Z/Ctrl+Y instead of removing drawings from the chart.
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      const letter = hotkeyLetter(e);
      if (letter === "z" && !e.shiftKey) {
        e.preventDefault();
        owner.undo();
      } else if (letter === "y" || letter === "z") {
        e.preventDefault();
        owner.redo();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    // Capture: chart and overlay handlers may stop propagation.
    window.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown, true);
      unsubscribe();
      unregister();
    };
  }, [undoRedoInstancesRef, undoRedoStore]);

  // Invalidate undo/redo history once its targets are gone: recorded actions
  // carry overlay ids (and indicator pane ids) that only exist on the chart
  // instance / symbol / period they were recorded against. Undoing them later
  // no-ops silently — or hits an unrelated overlay whose id was recycled.
  // Owned by the provider: N useUndoRedo instances must clear the shared store
  // once, not once per instance (a mount-time clear in the hook would wipe the
  // history every time a modal with useUndoRedo() opens).
  // Keyed by what the chart shows, not by object identity: re-selecting the
  // same ticker or filling in its precision replaces the symbol object only.
  const shownTicker = state.symbol?.ticker;
  const shownSpan = state.period?.span;
  const shownPeriodType = state.period?.type;
  useEffect(() => {
    undoRedoStore.clear();
  }, [undoRedoStore, state.chart, shownTicker, shownSpan, shownPeriodType]);

  // A captured screenshot depicts one chart/symbol/period. The chart is not
  // remounted on symbol/period change, so the picture has to be dropped here;
  // doing it in useScreenshot would wipe it whenever another consumer mounts.
  useEffect(() => {
    if (stateRef.current.screenshotUrl === null) return;
    enhancedDispatch({ type: "SET_SCREENSHOT_URL", url: null });
  }, [
    enhancedDispatch,
    state.chart,
    shownTicker,
    shownSpan,
    shownPeriodType,
  ]);

  const endReplay = useCallback(
    (keepBuffer: boolean) => {
      if (replayIntervalRef.current !== null) {
        clearInterval(replayIntervalRef.current);
        replayIntervalRef.current = null;
      }
      const chart = stateRef.current.chart;
      const bars = replaySavedDataRef.current;
      const symbol = chart?.getSymbol();
      const period = chart?.getPeriod();
      replayRestoreRef.current =
        keepBuffer && symbol && period
          ? {
              ticker: symbol.ticker,
              span: period.span,
              type: period.type,
              bars,
            }
          : null;
      replaySavedDataRef.current = [];
      replayIndexRef.current = 0;
      // Flip the flag BEFORE resetData() so the replay-aware DataLoader
      // delegates to the live datafeed (the state-sync effect runs too late).
      replayActiveRef.current = false;
      if (chart && bars.length > 0) chart.resetData();
      enhancedDispatch({
        type: "SET_REPLAY",
        replay: {
          isReplaying: false,
          isPaused: false,
          barIndex: 0,
          totalBars: 0,
        },
      });
    },
    [enhancedDispatch],
  );
  const stopReplay = useCallback(() => endReplay(true), [endReplay]);

  // A session replays the bars of one chart/symbol/period. Without this guard
  // the interval would keep playing the OLD series on top of the new one. Owned
  // by the provider, like the interval itself: the session may outlive every
  // mounted useReplay.
  useEffect(() => {
    if (!stateRef.current.replay.isReplaying) return;
    endReplay(false);
  }, [endReplay, state.chart, shownTicker, shownSpan, shownPeriodType]);

  // Provider owns the replay playback interval — clear it if the provider
  // unmounts (the hook no longer clears it on its own unmount, since the timer
  // is shared across instances).
  useEffect(() => {
    return () => {
      if (replayIntervalRef.current !== null) {
        clearInterval(replayIntervalRef.current);
        replayIntervalRef.current = null;
      }
    };
  }, []);

  // Dispatch context is stable across renders: it only depends on
  // `enhancedDispatch` (which is itself a stable useCallback with []). datafeed
  // and onSettingsChange are read through refs so inline consumer props don't
  // recreate this object — every useKlinechartsUI() consumer would otherwise
  // re-render on each provider render.
  const dispatchValue = useMemo(
    () => ({
      dispatch: enhancedDispatch,
      datafeed,
      onSettingsChange,
      fullscreenContainerRef,
      getState,
      undoRedoListenerRef,
      undoRedoInstancesRef,
      undoRedoStoreRef,
      settingsStore,
      drawingOverlaysStore,
      subscribeDrawingOverlays,
      refreshDrawingOverlays,
      handleDrawingRemoved,
      layoutStore,
      layoutAutoSaveStore,
      watchlistStore,
      subscribeWatchlist,
      unsubscribeWatchlist,
      alertTriggeredListenersRef,
      replayIntervalRef,
      replaySavedDataRef,
      replayIndexRef,
      replayActiveRef,
      replayRestoreRef,
      stopReplay,
      storage: resolvedStorage,
    }),
    [
      enhancedDispatch,
      getState,
      stopReplay,
      resolvedStorage,
      datafeed,
      onSettingsChange,
      settingsStore,
      drawingOverlaysStore,
      subscribeDrawingOverlays,
      refreshDrawingOverlays,
      handleDrawingRemoved,
      layoutStore,
      layoutAutoSaveStore,
      watchlistStore,
      subscribeWatchlist,
      unsubscribeWatchlist,
    ],
  );

  return (
    <KlinechartsUIStateContext.Provider value={state}>
      <KlinechartsUIDispatchContext.Provider value={dispatchValue}>
        {children}
        <SettingsOwner />
      </KlinechartsUIDispatchContext.Provider>
    </KlinechartsUIStateContext.Provider>
  );
}
