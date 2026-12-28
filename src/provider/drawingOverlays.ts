import type { Chart } from "klinecharts";

/**
 * Group id shared by `useDrawingTools`, `useUndoRedo` and layout
 * serialization. Only overlays in this group are user drawings — alert lines
 * ("price_alerts"), order lines, annotations and the depth overlay live in
 * their own subsystems and must never be listed, overridden or wiped as
 * drawings.
 */
export const DRAWING_GROUP_ID = "drawing_tools";

/**
 * Reactive snapshot of one drawing from the `drawing_tools` group.
 * Fields mirror the public properties of klinecharts v10 `Overlay`.
 */
export interface DrawingOverlayInfo {
  /** Stable id from klinecharts (chart.getOverlays()[].id). */
  id: string;
  /** Overlay name, e.g. "segment", "fibonacciLine", "arrow". */
  name: string;
  /** Pane id the drawing lives on. */
  paneId: string;
  /** Current lock state. */
  locked: boolean;
  /** Current visibility. */
  visible: boolean;
}

/** klinecharts' `currentStep` of a drawing that has all its points. */
const OVERLAY_STEP_FINISHED = -1;

/**
 * `getOverlays()` also returns the drawing the user is still placing. It must
 * not be saved or put into history: re-created from its partial points it
 * would count as finished.
 */
export function isFinishedDrawing(overlay: {
  currentStep?: number | null;
}): boolean {
  return (
    overlay.currentStep == null || overlay.currentStep === OVERLAY_STEP_FINISHED
  );
}

/**
 * Everything undo/redo needs to re-create a drawing as it was: its flags, its
 * pane (without it an indicator-pane drawing comes back on the candle pane)
 * and its id (later history entries refer to the drawing by it).
 */
export function snapshotDrawing(overlay: any) {
  return {
    id: overlay.id as string,
    name: overlay.name,
    points: overlay.points,
    styles: overlay.styles,
    extendData: overlay.extendData,
    lock: overlay.lock,
    visible: overlay.visible,
    mode: overlay.mode,
    ...(overlay.paneId ? { paneId: overlay.paneId as string } : {}),
  };
}

let removalRecordingPaused = false;

export function isRemovalRecordingPaused(): boolean {
  return removalRecordingPaused;
}

/**
 * klinecharts fires `onRemoved` for every removal, whoever asked for it. Code
 * that removes drawings and handles history itself runs inside this wrapper,
 * so only removals made elsewhere (a right click, a direct chart call) are
 * recorded by the `onRemoved` handler.
 */
export function withoutRemovalRecording<T>(remove: () => T): T {
  const previous = removalRecordingPaused;
  removalRecordingPaused = true;
  try {
    return remove();
  } finally {
    removalRecordingPaused = previous;
  }
}

/**
 * Read the current list of drawings in the `drawing_tools` group.
 * Returns `[]` when there is no chart — callers (provider polling, refresh
 * after mutation) should not have to branch on null.
 */
export function readDrawingOverlays(
  chart: Chart | null | undefined,
): DrawingOverlayInfo[] {
  if (!chart) return [];
  const list = chart.getOverlays({ groupId: DRAWING_GROUP_ID }) as any[];
  if (!list) return [];
  return list.map((o) => ({
    id: o.id,
    name: o.name,
    paneId: o.paneId,
    locked: !!o.lock,
    visible: o.visible !== false, // klinecharts default = true
  }));
}

/**
 * Compare two snapshots over the fields a consumer can see.
 * Polling ticks once per second: without this comparison every tick would
 * swap in a new array and re-render the tree even when nothing changed.
 */
export function drawingOverlaysEqual(
  a: DrawingOverlayInfo[],
  b: DrawingOverlayInfo[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.name !== y.name ||
      x.paneId !== y.paneId ||
      x.locked !== y.locked ||
      x.visible !== y.visible
    ) {
      return false;
    }
  }
  return true;
}
