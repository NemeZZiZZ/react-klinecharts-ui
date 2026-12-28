import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { KlinechartsUIProvider } from "../provider/ChartTerminalProvider";
import { renderHookWithProvider } from "../../test/renderHook";
import { fakeDatafeed } from "../../test/renderHook";
import type { MockChart } from "../../test/mockChart";
import { useDrawingTools, drawingLabel } from "./useDrawingTools";
import { useUndoRedo } from "./useUndoRedo";

// Fake timers: per-drawing API запускает polling-fallback (setInterval 1s),
// который вне act() вызывает React-варнинги. Замораживаем таймеры, чтобы
// snapshot обновлялся только через явные операции (точечный апдейт).
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * Симулировать завершение рисования: достаёт onDrawEnd из последнего вызова
 * `chart.createOverlay` и вызывает его с синтетическим event'ом. mock сам не
 * эмитит onDrawEnd (это делают клики пользователя на канвасе).
 */
function finishDrawing(
  chart: ReturnType<typeof renderHookWithProvider>["chart"],
  overlay: { id: string; name: string; points?: unknown[]; styles?: unknown; extendData?: unknown },
) {
  // createOverlay принимает один аргумент (cfg), поэтому calls[i][0] — это cfg.
  const calls = chart.createOverlay.mock.calls as unknown as Array<
    [{ onDrawEnd?: (event: { overlay: Record<string, unknown> }) => void }]
  >;
  const last = [...calls].reverse().find((c) => typeof c[0]?.onDrawEnd === "function");
  if (!last || !last[0].onDrawEnd) {
    throw new Error("finishDrawing: не найден onDrawEnd в createOverlay calls");
  }
  act(() => {
    last[0].onDrawEnd!({
      overlay: {
        id: overlay.id,
        name: overlay.name,
        points: overlay.points ?? [],
        styles: overlay.styles ?? {},
        extendData: overlay.extendData ?? null,
      },
    });
  });
}

describe("useDrawingTools — per-drawing API", () => {
  it("overlays пуст после mount (нет рисунков в группе)", () => {
    const { result } = renderHookWithProvider(() => useDrawingTools());
    expect(result.current.overlays).toEqual([]);
  });

  it("после создания рисунка (selectTool + onDrawEnd) overlays содержит один элемент", () => {
    const { result, chart } = renderHookWithProvider(() => useDrawingTools());

    // Отключаем auto-retrigger, чтобы onDrawEnd не запустил ещё один overlay.
    act(() => result.current.setAutoRetrigger(false));
    act(() => result.current.selectTool("segment"));

    // mock createOverlay возвращает сгенерированный id (ovl_1).
    const id = chart.createOverlay.mock.results[0].value as string;
    finishDrawing(chart, { id, name: "segment" });

    expect(result.current.overlays).toHaveLength(1);
    expect(result.current.overlays[0]).toMatchObject({
      id,
      name: "segment",
      locked: false,
      visible: true,
    });
  });

  it("removeDrawing(id) удаляет элемент из overlays и вызывает chart.removeOverlay", () => {
    const { result, chart } = renderHookWithProvider(() => useDrawingTools());
    act(() => result.current.setAutoRetrigger(false));
    act(() => result.current.selectTool("segment"));
    const id = chart.createOverlay.mock.results[0].value as string;
    finishDrawing(chart, { id, name: "segment" });
    expect(result.current.overlays).toHaveLength(1);

    chart.removeOverlay.mockClear();
    act(() => result.current.removeDrawing(id));

    expect(result.current.overlays).toHaveLength(0);
    // Scoped helper: сначала getOverlays({id}) с проверкой groupId, затем
    // удаление строго по id (groupId в removeOverlay в v10 игнорируется).
    expect(chart.removeOverlay).toHaveBeenCalledWith({ id });
  });

  it("setDrawingVisible(id, false) прячет overlay и вызывает overrideOverlay", () => {
    const { result, chart } = renderHookWithProvider(() => useDrawingTools());
    act(() => result.current.setAutoRetrigger(false));
    act(() => result.current.selectTool("circle"));
    const id = chart.createOverlay.mock.results[0].value as string;
    finishDrawing(chart, { id, name: "circle" });

    chart.overrideOverlay.mockClear();
    act(() => result.current.setDrawingVisible(id, false));

    const target = result.current.overlays.find((o) => o.id === id);
    expect(target?.visible).toBe(false);
    // Scoped override: groupId проверяется до вызова и НЕ уходит в payload
    // (klinecharts v10 смержил бы его в чужой overlay при коллизии id).
    expect(chart.overrideOverlay).toHaveBeenCalledWith({
      id,
      visible: false,
    });
  });

  it("setDrawingLocked(id, true) блокирует overlay и вызывает overrideOverlay", () => {
    const { result, chart } = renderHookWithProvider(() => useDrawingTools());
    act(() => result.current.setAutoRetrigger(false));
    act(() => result.current.selectTool("arrow"));
    const id = chart.createOverlay.mock.results[0].value as string;
    finishDrawing(chart, { id, name: "arrow" });

    chart.overrideOverlay.mockClear();
    act(() => result.current.setDrawingLocked(id, true));

    const target = result.current.overlays.find((o) => o.id === id);
    expect(target?.locked).toBe(true);
    expect(chart.overrideOverlay).toHaveBeenCalledWith({
      id,
      lock: true,
    });
  });

  it("изоляция группы: overlay с другим groupId не появляется в overlays и не удаляется removeDrawing", () => {
    const { result, chart } = renderHookWithProvider(() => useDrawingTools());

    // Создаём чужой overlay напрямую через mock chart (имитация orderLine).
    // Приводим к any — MockChart.createOverlay это vitest Mock, но хук
    // рассматривает его как метод Chart; в тестах нам нужен прямой вызов.
    const chartAny = chart as any;
    act(() => {
      chartAny.createOverlay({
        name: "orderLine",
        id: "foreign_1",
        groupId: "order_lines",
        lock: false,
        visible: true,
      });
    });

    // Наш рисунок.
    act(() => result.current.setAutoRetrigger(false));
    act(() => result.current.selectTool("segment"));
    // Идём от последнего результата (selectTool только что создал overlay).
    const results = chart.createOverlay.mock.results;
    const ourId = results[results.length - 1].value as string;
    finishDrawing(chart, { id: ourId, name: "segment" });

    // В overlays только наш рисунок, чужого нет.
    expect(result.current.overlays).toHaveLength(1);
    expect(result.current.overlays[0].id).toBe(ourId);

    // removeDrawing(наш id) не должен трогать чужой.
    const foreignBefore = chartAny.getOverlays({ groupId: "order_lines" });
    expect(foreignBefore).toHaveLength(1);
    act(() => result.current.removeDrawing(ourId));
    const foreignAfter = chartAny.getOverlays({ groupId: "order_lines" });
    expect(foreignAfter).toHaveLength(1);
    expect(foreignAfter[0].id).toBe("foreign_1");
  });

  it("коллизия id: removeDrawing/override НЕ трогают чужой overlay с тем же id в другой группе", () => {
    // klinecharts v10 игнорирует groupId при валидном id — регрессионный тест
    // на scoped-хелпер (utils/overlays).
    const { result, chart } = renderHookWithProvider(() => useDrawingTools());
    const chartAny = chart as any;
    act(() => {
      chartAny.createOverlay({
        name: "orderLine",
        id: "shared_id",
        groupId: "order_lines",
        lock: false,
        visible: true,
      });
    });

    act(() => result.current.removeDrawing("shared_id"));
    expect(chartAny.getOverlays({ id: "shared_id" })).toHaveLength(1);
    expect(chart.removeOverlay).not.toHaveBeenCalled();

    act(() => result.current.setDrawingVisible("shared_id", false));
    act(() => result.current.setDrawingLocked("shared_id", true));
    expect(chart.overrideOverlay).not.toHaveBeenCalled();
    const foreign = chartAny.getOverlays({ id: "shared_id" })[0];
    expect(foreign.visible).toBe(true);
    expect(foreign.groupId).toBe("order_lines");
  });

  it("removeDrawing записывает undo-экшен: undo() восстанавливает рисунок", () => {
    const { result, chart } = renderHookWithProvider(() => ({
      tools: useDrawingTools(),
      undoApi: useUndoRedo(),
    }));
    act(() => result.current.tools.setAutoRetrigger(false));
    act(() => result.current.tools.selectTool("segment"));
    const id = chart.createOverlay.mock.results[0].value as string;
    finishDrawing(chart, { id, name: "segment" });

    // Сбрасываем историю: onDrawEnd уже записал overlay_added.
    act(() => result.current.undoApi.clear());
    act(() => result.current.tools.removeDrawing(id));
    expect(result.current.tools.overlays).toHaveLength(0);
    expect(result.current.undoApi.canUndo).toBe(true);

    act(() => result.current.undoApi.undo());
    const restored = (chart as any).getOverlays({ groupId: "drawing_tools" });
    expect(restored).toHaveLength(1);
    expect(restored[0].name).toBe("segment");
  });

  it("no-op при state.chart === null: 3 операции не throw", () => {    // Кастомный рендер без регистрации mock chart → state.chart остаётся null.
    const wrapper = ({ children }: { children: ReactNode }) => (
      <KlinechartsUIProvider datafeed={fakeDatafeed([])}>
        {children}
      </KlinechartsUIProvider>
    );
    const { result } = renderHook(() => useDrawingTools(), { wrapper });

    expect(() => {
      act(() => result.current.removeDrawing("any"));
    }).not.toThrow();
    expect(() => {
      act(() => result.current.setDrawingVisible("any", false));
    }).not.toThrow();
    expect(() => {
      act(() => result.current.setDrawingLocked("any", true));
    }).not.toThrow();
    expect(result.current.overlays).toEqual([]);
  });
});

describe("drawingLabel", () => {
  it("возвращает localeKey для известного имени инструмента", () => {
    expect(drawingLabel("segment")).toBe("segment");
    expect(drawingLabel("fibonacciLine")).toBe("fibonacci_line");
    expect(drawingLabel("horizontalStraightLine")).toBe("horizontal_straight_line");
  });

  it("fallback на само имя для неизвестного инструмента", () => {
    expect(drawingLabel("unknown_tool")).toBe("unknown_tool");
  });
});

describe("useDrawingTools — общее состояние провайдера", () => {
  it("два экземпляра хука видят ОДИН список overlays", () => {
    // Регрессия: список и его setInterval(1s)-polling жили в хуке, поэтому
    // N тулбаров = N опросов getOverlays() в секунду и N расходящихся копий.
    const { result, chart } = renderHookWithProvider(() => ({
      a: useDrawingTools(),
      b: useDrawingTools(),
    }));

    act(() => {
      result.current.a.selectTool("segment");
    });
    finishDrawing(chart, { id: "ov-1", name: "segment" });

    expect(result.current.b.overlays).toHaveLength(1);
    const id = result.current.a.overlays[0]!.id;
    expect(result.current.b.overlays[0]?.id).toBe(id);

    act(() => {
      result.current.b.removeDrawing(id);
    });
    expect(result.current.a.overlays).toHaveLength(0);
  });
});

describe("useDrawingTools — history covers every way a drawing goes away", () => {
  const useBoth = () => ({ tools: useDrawingTools(), history: useUndoRedo() });

  /** Draw one finished segment through the hook and return its id. */
  function draw(
    {
      result,
      chart,
    }: { result: { current: ReturnType<typeof useBoth> }; chart: MockChart },
    overrides: Record<string, unknown> = {},
  ) {
    act(() => result.current.tools.setAutoRetrigger(false));
    act(() => result.current.tools.selectTool("segment"));
    const id = chart.createOverlay.mock.results.at(-1)!.value as string;
    chart.overrideOverlay({
      id,
      points: [{ timestamp: 1, value: 10 }],
      paneId: "candle_pane",
      ...overrides,
    });
    finishDrawing(chart, { id, name: "segment" });
    return id;
  }

  it("records a drawing removed by the chart itself (right click)", () => {
    const view = renderHookWithProvider(useBoth);
    const id = draw(view);

    // klinecharts removes the figure directly, bypassing the hook.
    act(() => view.chart.removeOverlay({ id }));
    expect(view.chart.getOverlays({ id })).toHaveLength(0);

    act(() => view.result.current.history.undo());
    expect(view.chart.getOverlays({ id })).toHaveLength(1);
  });

  it("refreshes the drawing list after the chart removed a drawing", async () => {
    const view = renderHookWithProvider(useBoth);
    const id = draw(view);
    expect(view.result.current.tools.overlays).toHaveLength(1);

    await act(async () => view.chart.removeOverlay({ id }));
    expect(view.result.current.tools.overlays).toHaveLength(0);
  });

  it("records a removal made through the hook exactly once", () => {
    const view = renderHookWithProvider(useBoth);
    const id = draw(view);

    act(() => view.result.current.tools.removeDrawing(id));
    act(() => view.result.current.history.undo());
    expect(view.chart.getOverlays({ id })).toHaveLength(1);
    // The next step back is the drawing itself, not a second removal.
    act(() => view.result.current.history.undo());
    expect(view.chart.getOverlays({ id })).toHaveLength(0);
    expect(view.result.current.history.canUndo).toBe(false);
  });

  it("still records a right click on a drawing that undo brought back", () => {
    const view = renderHookWithProvider(useBoth);
    const id = draw(view);
    act(() => view.result.current.tools.removeDrawing(id));
    act(() => view.result.current.history.undo());

    act(() => view.chart.removeOverlay({ id }));
    act(() => view.result.current.history.undo());
    expect(view.chart.getOverlays({ id })).toHaveLength(1);
  });

  it("restores a drawing onto the pane it was drawn on", () => {
    const view = renderHookWithProvider(useBoth);
    const id = draw(view, { paneId: "pane_rsi" });

    act(() => view.result.current.tools.removeAllDrawings());
    act(() => view.result.current.history.undo());
    expect(view.chart.getOverlays({ id })[0]).toMatchObject({ paneId: "pane_rsi" });
  });

  it("does not record the unfinished drawing dropped by removeAllDrawings", () => {
    const view = renderHookWithProvider(useBoth);
    act(() => view.result.current.tools.selectTool("segment"));
    const id = view.chart.createOverlay.mock.results.at(-1)!.value as string;
    view.chart.overrideOverlay({ id, currentStep: 1 });

    act(() => view.result.current.tools.removeAllDrawings());
    expect(view.chart.getOverlays({ id })).toHaveLength(0);
    expect(view.result.current.history.canUndo).toBe(false);
  });

  it("redo keeps the drawing's id, so a later redo of its removal finds it", () => {
    const view = renderHookWithProvider(useBoth);
    const id = draw(view);
    act(() => view.result.current.tools.removeDrawing(id));
    act(() => view.result.current.history.undo());
    act(() => view.result.current.history.undo());

    act(() => view.result.current.history.redo());
    expect(view.chart.getOverlays({ id })).toHaveLength(1);
    act(() => view.result.current.history.redo());
    expect(view.chart.getOverlays({ groupId: "drawing_tools" })).toHaveLength(0);
  });
});

describe("useDrawingTools — no ghost drawings", () => {
  function drawWithRetrigger() {
    const view = renderHookWithProvider(() => useDrawingTools());
    act(() => view.result.current.selectTool("segment"));
    const id = view.chart.createOverlay.mock.results[0].value as string;
    finishDrawing(view.chart, { id, name: "segment" });
    view.chart.createOverlay.mockClear();
    return view;
  }

  it("clearActiveTool drops the drawing that was still in progress", () => {
    const { result, chart } = renderHookWithProvider(() => useDrawingTools());
    act(() => result.current.selectTool("segment"));
    const id = chart.createOverlay.mock.results[0].value as string;
    chart.overrideOverlay({ id, currentStep: 1 });

    act(() => result.current.clearActiveTool());
    expect(chart.getOverlays({ id })).toHaveLength(0);
  });

  it("clearActiveTool keeps finished drawings", () => {
    const { result, chart } = renderHookWithProvider(() => useDrawingTools());
    act(() => result.current.selectTool("segment"));
    const id = chart.createOverlay.mock.results[0].value as string;
    chart.overrideOverlay({ id, currentStep: -1 });

    act(() => result.current.clearActiveTool());
    expect(chart.getOverlays({ id })).toHaveLength(1);
  });

  it("removeAllDrawings cancels the queued re-trigger", () => {
    const { result, chart } = drawWithRetrigger();
    act(() => result.current.removeAllDrawings());
    act(() => void vi.advanceTimersByTime(100));
    expect(chart.createOverlay).not.toHaveBeenCalled();
  });

  it("turning auto-retrigger off cancels the queued re-trigger", () => {
    const { result, chart } = drawWithRetrigger();
    act(() => result.current.setAutoRetrigger(false));
    act(() => void vi.advanceTimersByTime(100));
    expect(chart.createOverlay).not.toHaveBeenCalled();
  });

  it("switching tools leaves only the new tool in progress", () => {
    const { result, chart } = drawWithRetrigger();
    act(() => result.current.selectTool("arrow"));
    act(() => void vi.advanceTimersByTime(100));
    expect(chart.createOverlay.mock.calls.map(([cfg]) => cfg.name)).toEqual(["arrow"]);
  });
});
