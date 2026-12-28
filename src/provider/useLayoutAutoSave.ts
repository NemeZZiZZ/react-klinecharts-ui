import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ResolvedStorage } from "../storage";
import {
  claimAutoSaveSlot,
  createLayoutBackend,
  createLayoutEntry,
  generateLayoutId,
  holdAutoSaveSlot,
  layoutContentSignature,
  readLayoutEntry,
  releaseAutoSaveSlot,
  serializeChartLayout,
  writeLayoutEntry,
  type LayoutEntry,
} from "./layouts";
import { createSharedState } from "./sharedState";
import type { KlinechartsUIState } from "./types";

interface LayoutAutoSaveParams {
  chart: KlinechartsUIState["chart"];
  getState: () => KlinechartsUIState;
  storage: ResolvedStorage | null;
}

/**
 * Shared list of layouts and the auto-save sweep.
 *
 * Both are a property of the provider (one storage key), not of a hook: with
 * hook-local state two useLayoutManager() consumers hydrated two lists and
 * each ran its own 5s auto-save sweep against the same key.
 */
export function useLayoutAutoSave({
  chart,
  getState,
  storage,
}: LayoutAutoSaveParams) {
  const layoutStore = useMemo(
    () => createSharedState<unknown>([] as LayoutEntry[]),
    [],
  );
  const layoutAutoSaveStore = useMemo(() => createSharedState(false), []);
  const layoutBackend = useMemo(
    () => createLayoutBackend(storage),
    [storage],
  );
  const autoSaveIdRef = useRef<string | null>(null);
  const autoSaveSignatureRef = useRef<string | null>(null);

  // Auto-save flag for layouts, mirrored from the shared store so the sweep
  // below re-runs when any useLayoutManager instance toggles it.
  const layoutAutoSaveEnabled = useSyncExternalStore(
    layoutAutoSaveStore.subscribe,
    layoutAutoSaveStore.get,
    layoutAutoSaveStore.get,
  );

  // A periodic sweep (every 5s) instead of a deps-driven debounce: the debounce
  // could only observe the state slices in its dependency array, so drawing
  // edits — which live inside klinecharts, have no provider state and no change
  // event — never re-armed it and were never auto-saved, while an untouched
  // chart still got an "Auto-save" entry 5s after enabling.
  //
  // The sweep serializes the chart on an interval and writes only when the
  // layout content actually differs from the last written one. State is read
  // through `getState` (not deps) so a symbol/period/axis change does not
  // restart the 5s window — only a chart swap or a toggle does.
  useEffect(() => {
    // Persistence disabled (storage configured without the "layouts"
    // namespace, or no chart): running the timer would only churn no-op writes.
    if (!layoutBackend || !layoutAutoSaveEnabled || !chart) {
      // Re-baseline on the next enable so a re-enable does not diff against a
      // stale snapshot from a previous session of the flag.
      autoSaveSignatureRef.current = null;
      return;
    }

    const serialize = () => {
      const current = getState();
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
    chart,
    getState,
    // `state.symbol`/`state.period` are intentionally NOT deps (read through
    // getState) — including them would restart the 5s window on every symbol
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

  return { layoutStore, layoutAutoSaveStore };
}
