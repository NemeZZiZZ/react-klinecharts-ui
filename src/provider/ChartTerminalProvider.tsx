import {
  useState,
  useSyncExternalStore,
  useMemo,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  type ReactElement,
} from "react";
import { registerOverlay } from "klinecharts";
import type {
  KlinechartsUIOptions,
  KlinechartsUIState,
  KlinechartsUIAction,
  UndoRedoInstance,
  UndoRedoListener,
} from "./types";
import {
  KlinechartsUIStateContext,
  KlinechartsUIDispatchContext,
} from "./ChartTerminalContext";
import { registerExtensions } from "../extensions";
import { resolveStorage, type ResolvedStorage } from "../storage";
import { createInitialState } from "./initialState";
import { reducer } from "./reducer";
import { readStoredSettings } from "./settings";
import { SettingsOwner } from "./SettingsOwner";
import { createSharedState } from "./sharedState";
import { createUndoRedoStore } from "./undoRedoStore";
import { useAlertEngine } from "./useAlertEngine";
import { useDrawingRegistry } from "./useDrawingRegistry";
import { useLayoutAutoSave } from "./useLayoutAutoSave";
import { usePersistence } from "./usePersistence";
import { useReplaySession } from "./useReplaySession";
import { useUndoRedoHotkeys } from "./useUndoRedoHotkeys";
import { useWatchlistFeed } from "./useWatchlistFeed";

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
    () => (storageOptions ? resolveStorage(storageOptions) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // The single source of truth. The provider and every hook subscribe to it, so
  // they always render the same state, and `getState` never lags a dispatch.
  const [stateStore] = useState(() =>
    createSharedState(
      createInitialState({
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
      }),
    ),
  );
  const getState = stateStore.get;
  const storedState = useSyncExternalStore(
    stateStore.subscribe,
    getState,
    getState,
  );

  // The datafeed is a prop and can be swapped at runtime, so the public state
  // mirrors the live one; the store follows in the layout effect below.
  const state = useMemo<KlinechartsUIState>(
    () =>
      storedState.datafeed === datafeed
        ? storedState
        : { ...storedState, datafeed },
    [storedState, datafeed],
  );

  const fullscreenContainerRef = useRef<HTMLElement | null>(null);
  const undoRedoListenerRef = useRef<UndoRedoListener | null>(null);
  const undoRedoInstancesRef = useRef<UndoRedoInstance[]>([]);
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

  // Mirror of `state.replay.isReplaying` read by the replay-aware DataLoader
  // intercept (in createDataLoader, wired by ChartCanvas). A ref (not state) so
  // the loader — created once per chart — always sees the current flag.
  const replayActiveRef = useRef(false);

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

  // Layout effects run before every passive effect of the commit, so a child
  // that dispatches from its mount effect meets up-to-date refs.
  useLayoutEffect(() => {
    if (getState().datafeed !== datafeed) {
      stateStore.set((prev) => ({ ...prev, datafeed }));
    }
    // One-way propagation: stopReplay clears the ref EARLY (before its
    // dispatched state commits), so blindly mirroring `state.replay.
    // isReplaying` here would transiently RE-ARM the ref from the stale
    // state of the same commit (a getBars entering that window would be
    // served the old replay slice). startReplay sets the ref itself.
    if (!getState().replay.isReplaying) {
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

  /**
   * Applies the action to the store and calls the per-action callbacks
   * synchronously, so onStateChange gets the post-action state and sequential
   * dispatches in one tick build on each other.
   */
  const enhancedDispatch = useCallback((action: KlinechartsUIAction) => {
    const prevState = stateStore.get();
    const newState = reducer(prevState, action);
    stateStore.set(() => newState);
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
  }, [stateStore]);

  const {
    drawingOverlaysStore,
    subscribeDrawingOverlays,
    refreshDrawingOverlays,
    handleDrawingRemoved,
  } = useDrawingRegistry({ chart: state.chart, getState, undoRedoListenerRef });

  const { watchlistStore, subscribeWatchlist, unsubscribeWatchlist } =
    useWatchlistFeed({ datafeed, period: state.period, getState });

  // Capture initial overlays in a ref so the effect doesn't re-run when the
  // consumer passes an inline array (which would be a new reference each render).
  const extraOverlaysRef = useRef(extraOverlays);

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

  const alertTriggeredListenersRef = useAlertEngine({
    state,
    getState,
    dispatch: enhancedDispatch,
    replayActiveRef,
  });

  usePersistence(state, resolvedStorage);

  const { layoutStore, layoutAutoSaveStore } = useLayoutAutoSave({
    chart: state.chart,
    getState,
    storage: resolvedStorage,
  });

  useUndoRedoHotkeys({
    getState,
    fullscreenContainerRef,
    undoRedoInstancesRef,
    undoRedoStore,
  });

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
    if (getState().screenshotUrl === null) return;
    enhancedDispatch({ type: "SET_SCREENSHOT_URL", url: null });
  }, [
    enhancedDispatch,
    getState,
    state.chart,
    shownTicker,
    shownSpan,
    shownPeriodType,
  ]);

  const {
    replayIntervalRef,
    replaySavedDataRef,
    replayIndexRef,
    replayRestoreRef,
    stopReplay,
  } = useReplaySession({
    chart: state.chart,
    shownTicker,
    shownSpan,
    shownPeriodType,
    getState,
    dispatch: enhancedDispatch,
    replayActiveRef,
  });

  // Stable across renders except when the consumer swaps `datafeed` or
  // `onSettingsChange`: neither is mirrored into a ref, because a ref read in
  // this memo would leave useCompare / useSymbolSearch / useWatchlist /
  // ChartCanvas on the old feed after e.g. a login. Consumers that build them
  // inline on every render should memoize them.
  const dispatchValue = useMemo(
    () => ({
      dispatch: enhancedDispatch,
      datafeed,
      onSettingsChange,
      fullscreenContainerRef,
      getState,
      stateStore,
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
      stateStore,
      alertTriggeredListenersRef,
      replayIntervalRef,
      replaySavedDataRef,
      replayIndexRef,
      replayRestoreRef,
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
