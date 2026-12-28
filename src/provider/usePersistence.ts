import { useCallback, useEffect } from "react";
import type { ResolvedStorage } from "../storage";
import type { KlinechartsUIState } from "./types";

/**
 * Writes alerts and indicators back to storage.
 *
 * Each persisted slice is written through its own effect on the relevant
 * state field. Effects (not enhancedDispatch interception) so raw `dispatch`
 * calls and reducer state changes are covered uniformly, and the writes stay
 * in the commit phase (React 19 compliant). All writes are guarded by the
 * resolved storage config and swallow adapter errors so a failing backend
 * never breaks the chart.
 */
export function usePersistence(
  state: KlinechartsUIState,
  storage: ResolvedStorage | null,
): void {
  const writeNs = useCallback(
    (ns: "alerts" | "indicators", value: unknown) => {
      if (!storage || !storage.persists(ns)) return;
      try {
        storage.adapter.setItem(
          storage.key(ns),
          JSON.stringify(value),
        );
      } catch {
        // adapter failure (quota, serialization) is non-fatal for the chart
      }
    },
    [storage],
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
}
