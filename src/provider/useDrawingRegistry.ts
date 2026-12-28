import { useCallback, useEffect, useMemo, useRef, type MutableRefObject } from "react";
import {
  readDrawingOverlays,
  drawingOverlaysEqual,
  isFinishedDrawing,
  isRemovalRecordingPaused,
  snapshotDrawing,
  type DrawingOverlayInfo,
} from "./drawingOverlays";
import { createSharedState } from "./sharedState";
import type { KlinechartsUIState, UndoRedoListener } from "./types";

interface DrawingRegistryParams {
  chart: KlinechartsUIState["chart"];
  getState: () => KlinechartsUIState;
  undoRedoListenerRef: MutableRefObject<UndoRedoListener | null>;
}

/**
 * Shared list of drawings, kept fresh by one poller per provider.
 *
 * klinecharts v10 has no overlay add/remove event, so the drawing list has to
 * be polled. The provider owns the snapshot and ONE interval (started at the
 * first useDrawingTools subscriber, stopped at the last unsubscribe) instead
 * of one interval per hook instance — N toolbars used to mean N getOverlays()
 * calls per second, each allocating a fresh array.
 */
export function useDrawingRegistry({
  chart,
  getState,
  undoRedoListenerRef,
}: DrawingRegistryParams) {
  const drawingOverlaysStore = useMemo(
    () => createSharedState<unknown>([] as DrawingOverlayInfo[]),
    [],
  );
  const drawingPollCountRef = useRef(0);
  const drawingPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refreshDrawingOverlays = useCallback(() => {
    const next = readDrawingOverlays(getState().chart);
    const prev = drawingOverlaysStore.get() as DrawingOverlayInfo[];
    // Equality check: the interval ticks every second, and an unconditional
    // `set` would re-render every subscriber with a fresh array even when no
    // drawing changed.
    if (!drawingOverlaysEqual(prev, next)) drawingOverlaysStore.set(next);
  }, [drawingOverlaysStore, getState]);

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
    [refreshDrawingOverlays, undoRedoListenerRef],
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
    if (!getState().chart) return;
    drawingPollTimerRef.current = setInterval(() => {
      refreshDrawingOverlays();
    }, 1000);
  }, [getState, refreshDrawingOverlays]);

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
  }, [chart, startDrawingPoll, stopDrawingPoll, refreshDrawingOverlays]);

  return {
    drawingOverlaysStore,
    subscribeDrawingOverlays,
    refreshDrawingOverlays,
    handleDrawingRemoved,
  };
}
