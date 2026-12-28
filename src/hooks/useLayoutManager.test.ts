import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { act, waitFor } from "@testing-library/react";
import { renderHookWithProvider } from "../../test/renderHook";
import { useLayoutManager, type LayoutEntry } from "./useLayoutManager";
import {
  useKlinechartsUI,
  useKlinechartsUIDispatch,
} from "../provider/ChartTerminalContext";
import type { StorageAdapter } from "../storage";

/** In-memory StorageAdapter with an inspectable backing map. */
function memoryAdapter(): StorageAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => (store.has(k) ? store.get(k)! : null),
    setItem: (k, v) => void store.set(k, v),
    removeItem: (k) => void store.delete(k),
  };
}

function seedEntry(id: string, name: string): LayoutEntry {
  return {
    id,
    name,
    symbol: "TESTUSDT",
    period: "1h",
    timestamp: 1,
    lastModified: 1,
    state: {
      version: "1.0",
      meta: { symbol: "TESTUSDT", period: "1h", timestamp: 1, lastModified: 1 },
      indicators: [],
      drawings: [],
    },
  };
}

describe("useLayoutManager persistence routing", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("falls back to legacy localStorage keys when no storage is configured", () => {
    const { result } = renderHookWithProvider(() => useLayoutManager());

    let id: string | null = null;
    act(() => {
      id = result.current.saveLayout("Legacy");
    });

    expect(id).toBeTypeOf("string");
    // Historical keys, so layouts saved by pre-2.0.4 versions stay visible.
    expect(localStorage.getItem("klinecharts_layout_index")).toBeTruthy();
    expect(localStorage.getItem(`klinecharts_layout:${id}`)).toBeTruthy();
    expect(result.current.layouts).toHaveLength(1);
  });

  it("routes reads and writes through the provider storage adapter", () => {
    const adapter = memoryAdapter();
    const { result } = renderHookWithProvider(() => useLayoutManager(), {
      storage: { adapter },
    });

    let id: string | null = null;
    act(() => {
      id = result.current.saveLayout("Adapted");
    });

    expect(id).toBeTypeOf("string");
    expect(adapter.store.get("rkui:layout_index")).toBeTruthy();
    expect(adapter.store.get(`rkui:layout:${id}`)).toBeTruthy();
    // Nothing leaks into the legacy keys when an adapter is configured.
    expect(localStorage.getItem("klinecharts_layout_index")).toBeNull();
    expect(result.current.layouts).toHaveLength(1);
  });

  it("disables persistence when the layouts namespace is excluded", () => {
    const adapter = memoryAdapter();
    const { result } = renderHookWithProvider(() => useLayoutManager(), {
      storage: { adapter, namespaces: ["alerts"] },
    });

    let id: string | null = null;
    act(() => {
      id = result.current.saveLayout("Denied");
    });

    expect(id).toBeNull();
    // "alerts" is persisted by the provider itself, so only assert that no
    // layout keys were touched.
    expect([...adapter.store.keys()]).not.toContain("rkui:layout_index");
    expect(localStorage.getItem("klinecharts_layout_index")).toBeNull();
    expect(result.current.layouts).toHaveLength(0);
  });

  it("merges legacy localStorage layouts into a configured adapter once", async () => {
    // Pre-2.0.4 state: layouts lived in raw localStorage even when a storage
    // adapter was configured for the other slices.
    const legacy = seedEntry("legacy-1", "Old Layout");
    localStorage.setItem(
      "klinecharts_layout_index",
      JSON.stringify(["legacy-1"]),
    );
    localStorage.setItem(
      "klinecharts_layout:legacy-1",
      JSON.stringify(legacy),
    );

    const adapter = memoryAdapter();
    adapter.store.set("rkui:layout_index", JSON.stringify(["adapter-1"]));
    adapter.store.set(
      "rkui:layout:adapter-1",
      JSON.stringify(seedEntry("adapter-1", "New Layout")),
    );

    const { result } = renderHookWithProvider(() => useLayoutManager(), {
      storage: { adapter },
    });

    await waitFor(() => {
      expect(result.current.layouts).toHaveLength(2);
    });
    // Existing adapter entries keep their order; migrated ids append.
    expect(JSON.parse(adapter.store.get("rkui:layout_index")!)).toEqual([
      "adapter-1",
      "legacy-1",
    ]);
    expect(adapter.store.get("rkui:layout:legacy-1")).toBeTruthy();
    // Legacy keys are cleaned up after a successful copy.
    expect(localStorage.getItem("klinecharts_layout_index")).toBeNull();
    expect(localStorage.getItem("klinecharts_layout:legacy-1")).toBeNull();
  });

  it("never throws when the adapter write fails (quota/private mode)", () => {
    const adapter = memoryAdapter();
    adapter.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    const { result } = renderHookWithProvider(() => useLayoutManager(), {
      storage: { adapter },
    });

    expect(() =>
      act(() => {
        result.current.saveLayout("Quota");
      }),
    ).not.toThrow();
  });

  it("renames and deletes through the adapter", () => {
    const adapter = memoryAdapter();
    const { result } = renderHookWithProvider(() => useLayoutManager(), {
      storage: { adapter },
    });

    let id: string | null = null;
    act(() => {
      id = result.current.saveLayout("Original");
    });
    const entryKey = `rkui:layout:${id}`;

    act(() => {
      result.current.renameLayout(id!, "Renamed");
    });
    const renamed = JSON.parse(adapter.store.get(entryKey)!) as LayoutEntry;
    expect(renamed.name).toBe("Renamed");
    expect(result.current.layouts[0]?.name).toBe("Renamed");

    act(() => {
      result.current.deleteLayout(id!);
    });
    expect(adapter.store.get(entryKey)).toBeUndefined();
    expect(JSON.parse(adapter.store.get("rkui:layout_index")!)).toEqual([]);
    expect(result.current.layouts).toHaveLength(0);
  });

  it("persists and restores drawing lock/visible/mode (R6)", async () => {
    const adapter = memoryAdapter();
    const { result, chart } = renderHookWithProvider(
      () => useLayoutManager(),
      { storage: { adapter } },
    );

    // Seed a drawing whose flags differ from the defaults.
    (chart.createOverlay as (cfg: Record<string, unknown>) => unknown)({
      name: "segment",
      groupId: "drawing_tools",
      points: [
        { timestamp: 1000, value: 1 },
        { timestamp: 1060, value: 2 },
      ],
      lock: true,
      visible: false,
      mode: "strong_magnet",
    });

    let id: string | null = null;
    act(() => {
      id = result.current.saveLayout("Flags");
    });

    const stored = JSON.parse(
      adapter.store.get(`rkui:layout:${id}`)!,
    ) as LayoutEntry;
    expect(stored.state.drawings[0]).toMatchObject({
      name: "segment",
      lock: true,
      visible: false,
      mode: "strong_magnet",
    });

    // Wipe the chart and reload: the flags must be passed to createOverlay.
    act(() =>
      (chart.removeOverlay as (filter: Record<string, unknown>) => unknown)(
        {},
      ),
    );
    chart.createOverlay.mockClear();
    let ok = false;
    act(() => {
      ok = result.current.loadLayout(id!);
    });
    expect(ok).toBe(true);
    const restored = chart.createOverlay.mock.calls
      .map((c) => c[0] as Record<string, unknown>)
      .find((cfg) => cfg.name === "segment");
    expect(restored).toMatchObject({
      groupId: "drawing_tools",
      lock: true,
      visible: false,
      mode: "strong_magnet",
    });
  });

  it("loads pre-seeded entries from the adapter after mount", async () => {
    const adapter = memoryAdapter();
    adapter.store.set("rkui:layout_index", JSON.stringify(["seed-1"]));
    adapter.store.set(
      "rkui:layout:seed-1",
      JSON.stringify(seedEntry("seed-1", "Seeded")),
    );

    const { result } = renderHookWithProvider(() => useLayoutManager(), {
      storage: { adapter },
    });

    await waitFor(() => expect(result.current.layouts).toHaveLength(1));
    expect(result.current.layouts[0]?.name).toBe("Seeded");
  });
});

describe("useLayoutManager — общее состояние провайдера", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("два экземпляра хука видят ОДИН список layouts", async () => {
    // Регрессия: список жил в useState хука, поэтому два компонента
    // (панель layouts + тулбар) показывали разные копии и каждый держал
    // свой таймер автосохранения на один и тот же ключ хранилища.
    const { result } = renderHookWithProvider(() => ({
      a: useLayoutManager(),
      b: useLayoutManager(),
    }));

    act(() => {
      result.current.a.saveLayout("Shared");
    });

    await waitFor(() => expect(result.current.b.layouts).toHaveLength(1));
    expect(result.current.b.layouts[0]?.name).toBe("Shared");

    act(() => {
      result.current.b.deleteLayout(result.current.b.layouts[0]!.id);
    });
    expect(result.current.a.layouts).toHaveLength(0);
  });

  it("флаг автосохранения общий для всех экземпляров", () => {
    const { result } = renderHookWithProvider(() => ({
      a: useLayoutManager(),
      b: useLayoutManager(),
    }));
    expect(result.current.b.autoSaveEnabled).toBe(false);
    act(() => {
      result.current.a.setAutoSaveEnabled(true);
    });
    expect(result.current.b.autoSaveEnabled).toBe(true);
  });
});

describe("useLayoutManager — auto-save sweep", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("recreates the 'Auto-save' slot after the entry is deleted externally", () => {
    // Regression: the provider sweep kept a stale autoSaveIdRef after
    // deleteLayout removed the entry; the signature was consumed before the
    // write attempt, so every later 5s sweep silently skipped — auto-save
    // never persisted again for the rest of the session.
    const adapter = memoryAdapter();
    const { result } = renderHookWithProvider(
      () => ({ lm: useLayoutManager(), dispatch: useKlinechartsUIDispatch().dispatch }),
      { storage: { adapter } },
    );
    act(() => result.current.lm.setAutoSaveEnabled(true));

    // A signature-visible change (symbol is part of layoutContentSignature) →
    // the next sweep creates the auto-save slot.
    act(() => {
      result.current.dispatch({ type: "SET_SYMBOL", symbol: { ticker: "AAA" } });
      vi.advanceTimersByTime(5000);
    });
    const created = result.current.lm.layouts.find((l) => l.name === "Auto-save");
    expect(created).toBeTruthy();

    act(() => result.current.lm.deleteLayout(created!.id));
    expect(result.current.lm.layouts.some((l) => l.name === "Auto-save")).toBe(false);

    // Another change + sweep: the slot must be recreated under a fresh id.
    act(() => {
      result.current.dispatch({ type: "SET_SYMBOL", symbol: { ticker: "BBB" } });
      vi.advanceTimersByTime(5000);
    });
    const recreated = result.current.lm.layouts.filter((l) => l.name === "Auto-save");
    expect(recreated).toHaveLength(1);
    expect(recreated[0]!.id).not.toBe(created!.id);
    expect(recreated[0]!.state.meta.symbol).toBe("BBB");
  });
});

describe("useLayoutManager write failures", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("reports a failed save instead of returning an id that points at nothing", () => {
    const adapter = memoryAdapter();
    adapter.setItem = () => {
      throw new Error("quota");
    };
    const { result } = renderHookWithProvider(() => useLayoutManager(), {
      storage: { adapter },
    });

    let id: string | null = "unset";
    act(() => {
      id = result.current.saveLayout("Lost");
    });

    expect(id).toBeNull();
    expect(result.current.layouts).toHaveLength(0);
  });

  it("detects an adapter that silently drops writes", () => {
    const adapter = memoryAdapter();
    adapter.setItem = () => {};
    const { result } = renderHookWithProvider(() => useLayoutManager(), {
      storage: { adapter },
    });

    let id: string | null = "unset";
    act(() => {
      id = result.current.saveLayout("Lost");
    });

    expect(id).toBeNull();
  });

  it("leaves no orphan entry behind when only the index write fails", () => {
    const adapter = memoryAdapter();
    const write = adapter.setItem;
    adapter.setItem = (k, v) => {
      if (k.endsWith("layout_index")) throw new Error("quota");
      write(k, v);
    };
    const { result } = renderHookWithProvider(() => useLayoutManager(), {
      storage: { adapter },
    });

    let id: string | null = "unset";
    act(() => {
      id = result.current.saveLayout("Half");
    });

    expect(id).toBeNull();
    expect([...adapter.store.keys()].filter((k) => k.includes("layout:"))).toEqual([]);
  });

  it("returns null for a chart state that cannot be serialized", () => {
    const { result, chart } = renderHookWithProvider(() => useLayoutManager());
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    chart.createOverlay({
      name: "segment",
      groupId: "drawing_tools",
      points: [],
      extendData: cyclic,
    } as never);

    let id: string | null = "unset";
    act(() => {
      id = result.current.saveLayout("Cyclic");
    });

    expect(id).toBeNull();
  });

  it("reports a failed rename and keeps the old name in the list", () => {
    const adapter = memoryAdapter();
    adapter.store.set("rkui:layout_index", JSON.stringify(["a"]));
    adapter.store.set("rkui:layout:a", JSON.stringify(seedEntry("a", "Old")));
    const { result } = renderHookWithProvider(() => useLayoutManager(), {
      storage: { adapter },
    });
    adapter.setItem = () => {
      throw new Error("quota");
    };

    let ok = true;
    act(() => {
      ok = result.current.renameLayout("a", "New");
    });

    expect(ok).toBe(false);
    expect(result.current.layouts[0].name).toBe("Old");
  });

  it("keeps legacy layouts when the migration cannot write them", () => {
    localStorage.setItem("klinecharts_layout_index", JSON.stringify(["l1"]));
    localStorage.setItem(
      "klinecharts_layout:l1",
      JSON.stringify(seedEntry("l1", "Legacy")),
    );
    const adapter = memoryAdapter();
    adapter.setItem = () => {
      throw new Error("quota");
    };

    renderHookWithProvider(() => useLayoutManager(), { storage: { adapter } });

    expect(localStorage.getItem("klinecharts_layout:l1")).toBeTruthy();
    expect(localStorage.getItem("klinecharts_layout_index")).toBeTruthy();
  });

  it("migrates what it can and keeps the legacy copy of the rest", () => {
    localStorage.setItem("klinecharts_layout_index", JSON.stringify(["ok", "big"]));
    for (const id of ["ok", "big"]) {
      localStorage.setItem(
        `klinecharts_layout:${id}`,
        JSON.stringify(seedEntry(id, id)),
      );
    }
    const adapter = memoryAdapter();
    const write = adapter.setItem;
    adapter.setItem = (k, v) => {
      if (k.endsWith("layout:big")) throw new Error("quota");
      write(k, v);
    };

    renderHookWithProvider(() => useLayoutManager(), { storage: { adapter } });

    expect(JSON.parse(adapter.store.get("rkui:layout_index")!)).toEqual(["ok"]);
    expect(localStorage.getItem("klinecharts_layout:ok")).toBeNull();
    expect(localStorage.getItem("klinecharts_layout:big")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("klinecharts_layout_index")!)).toEqual([
      "big",
    ]);
  });
});

describe("useLayoutManager full snapshot restore", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const setup = () =>
    renderHookWithProvider(() => ({
      layout: useLayoutManager(),
      ui: useKlinechartsUI(),
      internals: useKlinechartsUIDispatch(),
    }));

  const store = (entry: LayoutEntry) => {
    localStorage.setItem("klinecharts_layout_index", JSON.stringify([entry.id]));
    localStorage.setItem(`klinecharts_layout:${entry.id}`, JSON.stringify(entry));
  };

  it("restores the saved symbol and period", () => {
    const { result } = setup();
    const [first, second] = result.current.ui.state.periods;
    act(() => {
      result.current.ui.dispatch({
        type: "SET_SYMBOL",
        symbol: { ticker: "AAA", pricePrecision: 3, exchange: "X" },
      });
      result.current.ui.dispatch({ type: "SET_PERIOD", period: first });
    });
    let id: string | null = null;
    act(() => {
      id = result.current.layout.saveLayout("Snap");
    });
    act(() => {
      result.current.ui.dispatch({ type: "SET_SYMBOL", symbol: { ticker: "BBB" } });
      result.current.ui.dispatch({ type: "SET_PERIOD", period: second });
    });

    act(() => {
      result.current.layout.loadLayout(id!);
    });

    expect(result.current.ui.state.symbol).toMatchObject({
      ticker: "AAA",
      pricePrecision: 3,
      exchange: "X",
    });
    expect(result.current.ui.state.period.label).toBe(first.label);
  });

  it("clears the undo history, whose ids no longer exist on the chart", () => {
    const { result } = setup();
    store(seedEntry("a", "A"));
    act(() => {
      result.current.ui.dispatch({ type: "SET_SYMBOL", symbol: { ticker: "TESTUSDT" } });
    });
    const undo = result.current.internals.undoRedoStoreRef.current;
    act(() => {
      undo.pushAction({ type: "overlay_added", data: {} } as never);
    });
    expect(undo.getUndoStack()).toHaveLength(1);

    act(() => {
      result.current.layout.loadLayout("a");
    });

    expect(undo.getUndoStack()).toHaveLength(0);
  });

  it("does not list an indicator the chart refused to create", () => {
    const { result, chart } = setup();
    const entry = seedEntry("a", "A");
    entry.state.indicators = [
      { paneId: "candle_pane", name: "GONE", calcParams: [], visible: true },
    ];
    store(entry);
    vi.mocked(chart.createIndicator).mockReturnValueOnce(null);

    act(() => {
      result.current.layout.loadLayout("a");
    });

    expect(result.current.ui.state.mainIndicators).toEqual([]);
  });

  it("rejects a corrupted layout before touching the chart", () => {
    const { result, chart } = setup();
    chart.createOverlay({
      name: "segment",
      groupId: "drawing_tools",
      points: [],
    } as never);
    const entry = seedEntry("a", "A");
    (entry.state as unknown as Record<string, unknown>).indicators = [null];
    store(entry);

    let ok = true;
    act(() => {
      ok = result.current.layout.loadLayout("a");
    });

    expect(ok).toBe(false);
    expect(chart.getOverlays({ groupId: "drawing_tools" })).toHaveLength(1);
  });

  it("restores an indicator-pane drawing onto the recreated pane", () => {
    const { result, chart } = setup();
    const paneId = "old_pane";
    chart.createIndicator({ name: "RSI", id: "sub_RSI", paneId } as never, false);
    chart.createOverlay({
      name: "segment",
      groupId: "drawing_tools",
      paneId,
      points: [{ timestamp: 1, value: 50 }],
    } as never);
    let id: string | null = null;
    act(() => {
      id = result.current.layout.saveLayout("Panes");
    });

    act(() => {
      result.current.layout.loadLayout(id!);
    });

    const newPane = chart.getIndicators({ id: "sub_RSI" })[0].paneId;
    expect(newPane).not.toBe(paneId);
    expect(chart.getOverlays({ groupId: "drawing_tools" })[0].paneId).toBe(newPane);
  });

  it("does not save a drawing the user has not finished", () => {
    const { result, chart } = setup();
    chart.createOverlay({
      name: "segment",
      groupId: "drawing_tools",
      points: [{ timestamp: 1, value: 1 }],
      currentStep: 2,
    } as never);

    act(() => {
      result.current.layout.saveLayout("Draft");
    });

    expect(result.current.layout.layouts[0].state.drawings).toEqual([]);
  });

  it("neither saves nor removes helper indicators owned by other hooks", () => {
    const { result, chart } = setup();
    chart.createIndicator(
      { name: "__cmp_x_ETH", id: "helper", paneId: "candle_pane" } as never,
      true,
    );
    let id: string | null = null;
    act(() => {
      id = result.current.layout.saveLayout("Clean");
    });

    expect(
      result.current.layout.layouts[0].state.indicators.map((i) => i.name),
    ).not.toContain("__cmp_x_ETH");

    act(() => {
      result.current.layout.loadLayout(id!);
    });
    expect(chart.getIndicators({ id: "helper" })).toHaveLength(1);
  });
});

describe("useLayoutManager auto-save slot", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = (adapter: StorageAdapter) =>
    renderHookWithProvider(
      () => ({
        layout: useLayoutManager(),
        ui: useKlinechartsUI(),
      }),
      { storage: { adapter } },
    );
  type Rendered = ReturnType<typeof setup>;
  const setTicker = (r: Rendered, ticker: string) =>
    act(() => {
      r.result.current.ui.dispatch({ type: "SET_SYMBOL", symbol: { ticker } });
    });
  const sweep = () => act(() => void vi.advanceTimersByTime(5000));
  const enable = (r: Rendered) =>
    act(() => r.result.current.layout.setAutoSaveEnabled(true));

  it("reuses the existing slot after a reload", () => {
    const adapter = memoryAdapter();
    const first = setup(adapter);
    enable(first);
    setTicker(first, "AAA");
    sweep();
    expect(first.result.current.layout.layouts).toHaveLength(1);
    first.unmount();

    const second = setup(adapter);
    enable(second);
    setTicker(second, "BBB");
    sweep();

    expect(JSON.parse(adapter.store.get("rkui:layout_index")!)).toHaveLength(1);
    expect(second.result.current.layout.layouts[0].symbol).toBe("BBB");
  });

  it("retries on the next sweep when the write failed", () => {
    const adapter = memoryAdapter();
    const write = adapter.setItem;
    const r = setup(adapter);
    enable(r);
    adapter.setItem = () => {
      throw new Error("quota");
    };
    setTicker(r, "AAA");
    sweep();
    expect(r.result.current.layout.layouts).toHaveLength(0);

    adapter.setItem = write;
    sweep();

    expect(r.result.current.layout.layouts).toHaveLength(1);
  });
});
