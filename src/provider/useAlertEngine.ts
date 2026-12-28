import { useEffect, useRef, type MutableRefObject } from "react";
import { ensureAlertLineRegistered } from "../extensions";
import { getOverlaysScoped } from "../utils/overlays";
import { checkAlert, isAlertInContext, type AlertCheckpoint } from "./alerts";
import type { Alert } from "./featureTypes";
import type { KlinechartsUIAction, KlinechartsUIState } from "./types";

interface AlertEngineParams {
  state: KlinechartsUIState;
  getState: () => KlinechartsUIState;
  dispatch: (action: KlinechartsUIAction) => void;
  replayActiveRef: MutableRefObject<boolean>;
}

/** Draws the alert lines of the open symbol and checks the alerts for crossings. */
export function useAlertEngine({
  state,
  getState,
  dispatch,
  replayActiveRef,
}: AlertEngineParams) {
  // Multi-listener: several components (toolbar, status bar, sound trigger) can
  // observe alert firings without one overwriting the other.
  const alertTriggeredListenersRef = useRef<Set<(alert: Alert) => void>>(
    new Set(),
  );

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
        if (getState().isLoading) return;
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
      for (const alert of getState().alerts) {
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
      dispatch({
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
    getState,
    dispatch,
    replayActiveRef,
  ]);

  return alertTriggeredListenersRef;
}
