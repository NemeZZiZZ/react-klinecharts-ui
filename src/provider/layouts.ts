import type { Chart } from "klinecharts";
import { DRAWING_GROUP_ID } from "./drawingOverlays";
import type { ResolvedStorage } from "../storage";
import type { PartialSymbolInfo } from "./types";

export const STORAGE_KEY_PREFIX = "klinecharts_layout:";
export const INDEX_KEY = "klinecharts_layout_index";
export const STATE_VERSION = "1.0";

/** Name prefix of the indicators `useCompare` registers for its lines. */
export const COMPARE_INDICATOR_PREFIX = "__cmp_";
/** Name prefix of the indicator `useScriptEditor` registers for a script. */
export const SCRIPT_INDICATOR_PREFIX = "_custom_script_active_";

/**
 * Indicators another hook owns and recreates itself. A layout must neither
 * save them (their names are per-instance, so they cannot be restored) nor
 * remove them (the owning hook would keep pointing at a missing line).
 */
export function isHelperIndicator(name: string): boolean {
  return (
    name.startsWith(COMPARE_INDICATOR_PREFIX) ||
    name.startsWith(SCRIPT_INDICATOR_PREFIX)
  );
}

export interface ChartLayoutState {
  version: string;
  meta: {
    symbol: string;
    /** Full symbol info, so a restore keeps precision and custom fields. */
    symbolInfo?: PartialSymbolInfo;
    period: string;
    timestamp: number;
    lastModified: number;
  };
  indicators: Array<{
    paneId: string;
    name: string;
    calcParams: any[];
    visible: boolean;
    styles?: any;
    /** Custom Y-axis the indicator is bound to (klinecharts v10 multiple y-axes). */
    yAxisId?: string;
  }>;
  drawings: Array<{
    name: string;
    points: any[];
    styles?: any;
    extendData?: any;
    /** Drawing flags — a locked/hidden drawing must survive a layout reload. */
    lock?: boolean;
    visible?: boolean;
    mode?: string;
    /** Pane the drawing belongs to. Absent in layouts saved before 3.0. */
    paneId?: string;
  }>;
}

export interface LayoutEntry {
  id: string;
  name: string;
  symbol: string;
  period: string;
  timestamp: number;
  lastModified: number;
  /** Set on the slot owned by auto-save, so it is found again after a reload. */
  autoSave?: boolean;
  state: ChartLayoutState;
}

/**
 * Storage access for layouts: adapter-backed when the consumer configured
 * `storage`, legacy raw `localStorage` otherwise. `null` when the consumer
 * explicitly excluded "layouts" from `storage.namespaces` — persistence
 * disabled, mirroring the opt-out semantics of the other slices. Every write
 * is guarded: a failing backend (quota exceeded, private mode, remote hiccup)
 * must never crash the chart, same contract as the provider's `writeNs`.
 * Reads are guarded and SSR-safe.
 */
export interface LayoutBackend {
  /** Adapter-backed storage (legacy keys live in raw localStorage). */
  isAdapter: boolean;
  indexKey: string;
  entryPrefix: string;
  getItem: (key: string) => string | null;
  /**
   * Returns whether the value was really stored. Verified by reading it back:
   * an adapter may swallow its own failures (the default one does when
   * localStorage is unavailable).
   */
  setItem: (key: string, value: string) => boolean;
  removeItem: (key: string) => void;
}

export function createLayoutBackend(
  storage: ResolvedStorage | null,
): LayoutBackend | null {
  if (storage) {
    if (!storage.persists("layouts")) return null;
    return {
      isAdapter: true,
      indexKey: `${storage.keyPrefix}layout_index`,
      entryPrefix: `${storage.keyPrefix}layout:`,
      getItem: (key: string) => {
        try {
          return storage.adapter.getItem(key);
        } catch {
          return null;
        }
      },
      setItem: (key: string, value: string) => {
        try {
          storage.adapter.setItem(key, value);
          return storage.adapter.getItem(key) === value;
        } catch {
          // non-fatal: quota / remote hiccup
          return false;
        }
      },
      removeItem: (key: string) => {
        try {
          storage.adapter.removeItem(key);
        } catch {
          // non-fatal
        }
      },
    };
  }
  return {
    isAdapter: false,
    indexKey: INDEX_KEY,
    entryPrefix: STORAGE_KEY_PREFIX,
    getItem: (key: string) => {
      if (typeof localStorage === "undefined") return null;
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key: string, value: string) => {
      if (typeof localStorage === "undefined") return false;
      try {
        localStorage.setItem(key, value);
        return localStorage.getItem(key) === value;
      } catch {
        // non-fatal: quota/private-mode
        return false;
      }
    },
    removeItem: (key: string) => {
      if (typeof localStorage === "undefined") return;
      try {
        localStorage.removeItem(key);
      } catch {
        // non-fatal
      }
    },
  };
}

export function readLayoutIds(backend: LayoutBackend | null): string[] {
  if (!backend) return [];
  try {
    const raw = backend.getItem(backend.indexKey);
    const parsed = raw ? JSON.parse(raw) : [];
    // Shape check: a corrupted index must degrade to "no layouts", not crash
    // every later .map/.filter on a non-array.
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

export function readLayoutEntry(
  backend: LayoutBackend | null,
  id: string,
): LayoutEntry | null {
  if (!backend) return null;
  try {
    const raw = backend.getItem(backend.entryPrefix + id);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    // Shape check, not just syntax: a truncated/hand-edited entry ("{}", or
    // no `state`) must degrade to null — loadLayout would otherwise throw
    // reading `entry.state.version` off undefined.
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      !("state" in parsed) ||
      (parsed as LayoutEntry).state === null ||
      typeof (parsed as LayoutEntry).state !== "object"
    ) {
      return null;
    }
    return parsed as LayoutEntry;
  } catch {
    return null;
  }
}

export function readAllLayoutEntries(
  backend: LayoutBackend | null,
): LayoutEntry[] {
  return readLayoutIds(backend)
    .map((id) => readLayoutEntry(backend, id))
    .filter((e): e is LayoutEntry => e !== null);
}

export function writeLayoutEntry(
  backend: LayoutBackend | null,
  id: string,
  entry: LayoutEntry,
): boolean {
  if (!backend) return false;
  try {
    return backend.setItem(backend.entryPrefix + id, JSON.stringify(entry));
  } catch {
    // Not serializable (cyclic extendData, BigInt).
    return false;
  }
}

export function writeLayoutIndex(
  backend: LayoutBackend | null,
  ids: string[],
): boolean {
  if (!backend) return false;
  // Dedupe on write: concurrent providers sharing one backend race the
  // read-modify-write on this index (no locking possible), and a duplicated
  // id is the mildest corruption — cheap insurance.
  return backend.setItem(backend.indexKey, JSON.stringify([...new Set(ids)]));
}

/**
 * Store a new layout and list it in the index. All or nothing: when the index
 * cannot be written the entry is removed again, since nothing would ever find it.
 */
export function createLayoutEntry(
  backend: LayoutBackend | null,
  entry: LayoutEntry,
): boolean {
  if (!writeLayoutEntry(backend, entry.id, entry)) {
    // A write that failed halfway may still have left something behind.
    deleteLayoutEntry(backend, entry.id);
    return false;
  }
  if (!writeLayoutIndex(backend, [...readLayoutIds(backend), entry.id])) {
    deleteLayoutEntry(backend, entry.id);
    return false;
  }
  return true;
}

/**
 * Whether every nested item of a stored state can be applied. Checked before
 * the chart is cleared, so a corrupted layout never costs the current one.
 */
export function isRestorableLayoutState(state: ChartLayoutState): boolean {
  const { indicators = [], drawings = [] } = state;
  return (
    Array.isArray(indicators) &&
    indicators.every(
      (i) =>
        typeof i?.name === "string" &&
        typeof i.paneId === "string" &&
        (i.calcParams == null || Array.isArray(i.calcParams)),
    ) &&
    Array.isArray(drawings) &&
    drawings.every((d) => typeof d?.name === "string" && Array.isArray(d.points))
  );
}

export function deleteLayoutEntry(
  backend: LayoutBackend | null,
  id: string,
): void {
  backend?.removeItem(backend.entryPrefix + id);
}

export function generateLayoutId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** klinecharts' `currentStep` of a drawing that has all its points. */
const OVERLAY_STEP_FINISHED = -1;

export interface SerializeChartLayoutParams {
  chart: Chart | null;
  symbol: PartialSymbolInfo | null;
  period: string;
  /** Custom Y-axis bindings (indicator id -> axis id) tracked by the provider. */
  indicatorAxes: Record<string, string>;
}

/**
 * Snapshot the current chart state for saving into a layout.
 * Lives outside the hook: used identically by `saveLayout` and by the
 * provider-owned auto-save sweep.
 */
export function serializeChartLayout({
  chart,
  symbol,
  period,
  indicatorAxes,
}: SerializeChartLayoutParams): ChartLayoutState | null {
  if (!chart) return null;

  const indicators: ChartLayoutState["indicators"] = [];
  // Use the public `getIndicators()` API (returns a flat Indicator[]). The
  // previous code called `getIndicatorByPaneId()`, which is not part of the
  // klinecharts public API, so its body never ran and indicators were never
  // serialized.
  // They come in creation order; a reorder only moves panes, so sort by pane.
  const paneOrder = (paneId: string) => {
    const options = chart.getPaneOptions(paneId);
    return Array.isArray(options) ? 0 : (options?.order ?? 0);
  };
  const allIndicators = [...chart.getIndicators()].sort(
    (a, b) => paneOrder(a.paneId) - paneOrder(b.paneId),
  );
  for (const indicator of allIndicators) {
    if (isHelperIndicator(indicator.name)) continue;
    // Persist a custom axis binding only when it was explicitly tracked
    // (avoids serializing the pane's default axis id).
    const yAxisId = indicatorAxes[indicator.id];
    indicators.push({
      paneId: indicator.paneId,
      name: indicator.name,
      calcParams: indicator.calcParams,
      visible: indicator.visible,
      ...(indicator.styles ? { styles: indicator.styles } : {}),
      ...(yAxisId ? { yAxisId } : {}),
    });
  }

  const drawings: ChartLayoutState["drawings"] = [];
  // Only drawing-tools overlays. Serializing everything here previously
  // captured alert/order lines too, and loadLayout then recreated them
  // without id/groupId/lock — breaking the alert line↔state pairing and
  // duplicating them as plain drawings on every save.
  const allOverlays = chart.getOverlays({ groupId: DRAWING_GROUP_ID });
  if (allOverlays) {
    for (const overlay of allOverlays) {
      // getOverlays() also returns the drawing the user is still placing.
      // Restored from its partial points it would count as finished.
      if (
        overlay.currentStep != null &&
        overlay.currentStep !== OVERLAY_STEP_FINISHED
      ) {
        continue;
      }
      drawings.push({
        name: overlay.name,
        points: overlay.points,
        styles: overlay.styles,
        extendData: overlay.extendData,
        // Undo/redo payloads already carry these; layouts must too — a locked
        // or hidden drawing used to reload unlocked and visible.
        ...(overlay.lock != null ? { lock: overlay.lock } : {}),
        ...(overlay.visible != null ? { visible: overlay.visible } : {}),
        ...(overlay.mode != null ? { mode: overlay.mode } : {}),
        ...(overlay.paneId ? { paneId: overlay.paneId } : {}),
      });
    }
  }

  return {
    version: STATE_VERSION,
    meta: {
      symbol: symbol?.ticker ?? "",
      ...(symbol ? { symbolInfo: symbol } : {}),
      period,
      timestamp: Date.now(),
      lastModified: Date.now(),
    },
    indicators,
    drawings,
  };
}

/**
 * Content signature of a layout — persisted fields only: meta.timestamp /
 * lastModified are `Date.now()` stamps and would differ on every sweep,
 * making auto-save rewrite an unchanged layout forever. `null` when the state
 * cannot be serialized, and so cannot be saved either.
 */
export function layoutContentSignature(state: ChartLayoutState): string | null {
  try {
    return JSON.stringify({
      symbol: state.meta.symbol,
      period: state.meta.period,
      indicators: state.indicators,
      drawings: state.drawings,
    });
  } catch {
    return null;
  }
}

/** Auto-save slots in use by a mounted provider (ids are unique UUIDs). */
const claimedAutoSaveIds = new Set<string>();

/**
 * Take over the auto-save slot a previous session left behind. Slots of other
 * mounted providers are skipped: charts sharing one storage must not overwrite
 * each other's auto-save.
 */
export function claimAutoSaveSlot(backend: LayoutBackend | null): string | null {
  const slot = readAllLayoutEntries(backend).find(
    (entry) => entry.autoSave && !claimedAutoSaveIds.has(entry.id),
  );
  if (!slot) return null;
  claimedAutoSaveIds.add(slot.id);
  return slot.id;
}

export function holdAutoSaveSlot(id: string): void {
  claimedAutoSaveIds.add(id);
}

export function releaseAutoSaveSlot(id: string): void {
  claimedAutoSaveIds.delete(id);
}
