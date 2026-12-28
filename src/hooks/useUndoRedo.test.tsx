import { describe, it, expect, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { useEffect, type MutableRefObject, type ReactNode } from "react";
import { renderHookWithProvider } from "../../test/renderHook";
import { useUndoRedo } from "./useUndoRedo";
import { useIndicators } from "./useIndicators";
import { KlinechartsUIProvider } from "../provider/ChartTerminalProvider";
import { useKlinechartsUIDispatch } from "../provider/ChartTerminalContext";
import type { UndoRedoListener } from "../provider/types";
import type { Datafeed, KlinechartsUIAction } from "../provider/types";
import { createMockChart } from "../../test/mockChart";

const idleDatafeed: Datafeed = {
  searchSymbols: async () => [],
  getHistoryKLineData: async () => [],
  subscribe: () => {},
  unsubscribe: () => {},
};

/** Registers a mock chart with the provider (mirrors test/renderHook wiring). */
function ChartSlot() {
  const { dispatch } = useKlinechartsUIDispatch();
  useEffect(() => {
    dispatch({ type: "SET_CHART", chart: createMockChart([]) as never } as KlinechartsUIAction);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/** Child that mounts one useUndoRedo instance and mirrors its result into a ref. */
function UndoRedoSlot({ resultRef }: { resultRef: MutableRefObject<ReturnType<typeof useUndoRedo> | null> }) {
  const value = useUndoRedo();
  useEffect(() => {
    resultRef.current = value;
  });
  return null;
}

/** Child exposing the provider's current undo/redo listener slot into a ref. */
function ListenerProbe({ listenerRef }: { listenerRef: MutableRefObject<UndoRedoListener | null> }) {
  const { undoRedoListenerRef } = useKlinechartsUIDispatch();
  useEffect(() => {
    listenerRef.current = undoRedoListenerRef.current;
  });
  return null;
}

describe("useUndoRedo — multi-instance", () => {
  it("shares ONE history: a non-owner instance sees the owner's actions", () => {
    const aRef: MutableRefObject<ReturnType<typeof useUndoRedo> | null> = { current: null };
    const bRef: MutableRefObject<ReturnType<typeof useUndoRedo> | null> = { current: null };
    const feed = idleDatafeed;
    render(
      <KlinechartsUIProvider datafeed={feed}>
        <ChartSlot />
        <UndoRedoSlot resultRef={aRef} />
        <UndoRedoSlot resultRef={bRef} />
      </KlinechartsUIProvider>,
    );

    const action = { type: "overlay_added" as const, data: { id: "x" } };
    act(() => bRef.current!.pushAction(action));
    // Regression: every instance used to own a private stack, so only the
    // instance that recorded the action could see it — B reported
    // canUndo === false and its undo() popped nothing.
    expect(aRef.current!.canUndo).toBe(true);
    expect(bRef.current!.canUndo).toBe(true);
    act(() => aRef.current!.clear());
    expect(bRef.current!.canUndo).toBe(false);
  });

  it("one Ctrl+Z pops exactly ONE action from the shared history", () => {
    const aRef: MutableRefObject<ReturnType<typeof useUndoRedo> | null> = { current: null };
    const bRef: MutableRefObject<ReturnType<typeof useUndoRedo> | null> = { current: null };
    const feed = idleDatafeed;
    render(
      <KlinechartsUIProvider datafeed={feed}>
        <ChartSlot />
        <UndoRedoSlot resultRef={aRef} />
        <UndoRedoSlot resultRef={bRef} />
      </KlinechartsUIProvider>,
    );

    act(() => {
      aRef.current!.pushAction({ type: "overlay_added", data: { id: "1" } });
      aRef.current!.pushAction({ type: "overlay_added", data: { id: "2" } });
    });

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }),
      );
    });
    // Two entries in, one out — a single keystroke must never drain two.
    expect(aRef.current!.canUndo).toBe(true);
    expect(bRef.current!.canUndo).toBe(true);
    expect(aRef.current!.canRedo).toBe(true);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }),
      );
    });
    expect(aRef.current!.canUndo).toBe(false);
    expect(bRef.current!.canUndo).toBe(false);
  });

  it("promotes the next instance to the listener slot when the owner unmounts", () => {
    const aRef: MutableRefObject<ReturnType<typeof useUndoRedo> | null> = { current: null };
    const bRef: MutableRefObject<ReturnType<typeof useUndoRedo> | null> = { current: null };
    const listenerRef: MutableRefObject<UndoRedoListener | null> = { current: null };
    const feed = idleDatafeed;

    const view = ({ showA }: { showA: boolean }): ReactNode => (
      <KlinechartsUIProvider datafeed={feed}>
        {showA ? <UndoRedoSlot resultRef={aRef} /> : null}
        <UndoRedoSlot resultRef={bRef} />
        <ListenerProbe listenerRef={listenerRef} />
      </KlinechartsUIProvider>
    );

    const { rerender } = render(view({ showA: true }));
    expect(bRef.current!.canUndo).toBe(false);

    // Unmount the owning instance — the survivor must take over the slot
    // instead of being left with recording silently dead.
    rerender(view({ showA: false }));
    act(() => {
      listenerRef.current?.({ type: "overlay_added", data: { id: "y" } });
    });
    expect(bRef.current!.canUndo).toBe(true);
  });
});

describe("useUndoRedo", () => {
  it("starts empty (nothing to undo/redo)", () => {
    const { result } = renderHookWithProvider(() => useUndoRedo());
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });

  it("pushAction makes canUndo true and clears redo", () => {
    const { result } = renderHookWithProvider(() => useUndoRedo());
    act(() => {
      result.current.pushAction({
        type: "overlay_added",
        data: { id: "x", overlayData: { name: "segment", points: [] } },
      });
    });
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);
  });

  it("clear empties both stacks", () => {
    const { result } = renderHookWithProvider(() => useUndoRedo());
    act(() => {
      result.current.pushAction({
        type: "overlay_added",
        data: { id: "x", overlayData: { name: "segment", points: [] } },
      });
      result.current.clear();
    });
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });

  it("clears the history when the symbol changes (#20)", () => {
    const { result } = renderHookWithProvider(() => {
      const undoRedo = useUndoRedo();
      const { dispatch } = useKlinechartsUIDispatch();
      return { ...undoRedo, dispatch };
    });
    act(() => {
      result.current.pushAction({
        type: "overlay_added",
        data: { id: "x", overlayData: { name: "segment", points: [] } },
      });
    });
    expect(result.current.canUndo).toBe(true);

    // A symbol switch invalidates every recorded entry: the overlays they
    // reference are gone with the reloaded data, so undo would remove nothing
    // (or, worse, a same-id overlay of the new symbol).
    act(() => {
      result.current.dispatch({
        type: "SET_SYMBOL",
        symbol: { ticker: "BTCUSDT" },
      } as unknown as KlinechartsUIAction);
    });
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });

  it("redo of overlay_added restores lock/visible/mode (#21)", () => {
    const { result, chart } = renderHookWithProvider(() => useUndoRedo());
    act(() => {
      result.current.pushAction({
        type: "overlay_added",
        data: {
          id: "x",
          overlayData: {
            name: "segment",
            points: [],
            lock: true,
            visible: false,
            mode: "strong_magnet",
          },
        },
      });
      result.current.undo();
    });
    expect(result.current.canRedo).toBe(true);

    act(() => {
      result.current.redo();
    });

    // Regression: only name/points/styles survived, so the recreated drawing
    // came back unlocked and visible even though the user had locked/hidden it.
    const payload = (chart.createOverlay as ReturnType<typeof vi.fn>).mock
      .calls.at(-1)![0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      lock: true,
      visible: false,
      mode: "strong_magnet",
    });
  });

  it("pushing multiple actions keeps them in order", () => {
    const { result } = renderHookWithProvider(() => useUndoRedo());
    act(() => {
      result.current.pushAction({ type: "overlay_added", data: { id: "1" } });
      result.current.pushAction({ type: "overlay_added", data: { id: "2" } });
      result.current.pushAction({ type: "overlay_added", data: { id: "3" } });
    });
    expect(result.current.canUndo).toBe(true);
    // undo all three
    act(() => {
      result.current.undo();
      result.current.undo();
      result.current.undo();
    });
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
  });
});

describe("useUndoRedo — several steps in one tick", () => {
  it("undoes and redoes two indicator additions", () => {
    const { result } = renderHookWithProvider(() => ({
      history: useUndoRedo(),
      indicators: useIndicators(),
    }));
    act(() => result.current.indicators.addMainIndicator("EMA"));
    act(() => result.current.indicators.addMainIndicator("SMA"));

    act(() => {
      result.current.history.undo();
      result.current.history.undo();
    });
    expect(result.current.indicators.activeMainIndicators).toEqual(["MA"]);

    act(() => {
      result.current.history.redo();
      result.current.history.redo();
    });
    expect(result.current.indicators.activeMainIndicators).toEqual([
      "MA",
      "EMA",
      "SMA",
    ]);
  });
});

type UndoRedoRef = MutableRefObject<ReturnType<typeof useUndoRedo> | null>;
type DispatchRef = MutableRefObject<((action: KlinechartsUIAction) => void) | null>;

function DispatchSlot({ dispatchRef }: { dispatchRef: DispatchRef }) {
  const { dispatch } = useKlinechartsUIDispatch();
  useEffect(() => {
    dispatchRef.current = dispatch;
  }, [dispatch, dispatchRef]);
  return null;
}

/** Registers a mock chart that reports `dom` as its container. */
function DomChartSlot({ dom }: { dom: HTMLElement }) {
  const { dispatch } = useKlinechartsUIDispatch();
  useEffect(() => {
    const chart = createMockChart([]);
    chart.getDom.mockReturnValue(dom);
    dispatch({ type: "SET_CHART", chart: chart as never } as KlinechartsUIAction);
  }, [dispatch, dom]);
  return null;
}

const press = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent("keydown", {
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
};

describe("undo/redo hotkeys: keyboard layouts", () => {
  const setup = () => {
    const ref: UndoRedoRef = { current: null };
    render(
      <KlinechartsUIProvider datafeed={idleDatafeed}>
        <ChartSlot />
        <UndoRedoSlot resultRef={ref} />
      </KlinechartsUIProvider>,
    );
    act(() => ref.current!.pushAction({ type: "overlay_added", data: { id: "1" } }));
    return ref;
  };

  it("undoes with CapsLock on", () => {
    const ref = setup();
    press({ key: "Z", code: "KeyZ" });
    expect(ref.current!.canUndo).toBe(false);
  });

  it("redoes on Ctrl+Shift+Z, which browsers report as an uppercase key", () => {
    const ref = setup();
    press({ key: "z", code: "KeyZ" });
    expect(ref.current!.canRedo).toBe(true);
    press({ key: "Z", code: "KeyZ", shiftKey: true });
    expect(ref.current!.canRedo).toBe(false);
  });

  it("falls back to the physical key on a non-Latin layout", () => {
    const ref = setup();
    press({ key: "я", code: "KeyZ" });
    expect(ref.current!.canUndo).toBe(false);
    press({ key: "н", code: "KeyY" });
    expect(ref.current!.canUndo).toBe(true);
  });

  it("follows the letter, not the position, on a QWERTZ layout", () => {
    const ref = setup();
    press({ key: "z", code: "KeyY" });
    expect(ref.current!.canUndo).toBe(false);
  });

  it("leaves a keystroke alone when the app already handled it", () => {
    const ref = setup();
    const event = new KeyboardEvent("keydown", {
      key: "z",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    event.preventDefault();
    act(() => {
      window.dispatchEvent(event);
    });
    expect(ref.current!.canUndo).toBe(true);
  });
});

describe("undo/redo hotkeys: several charts on a page", () => {
  const setup = () => {
    const a: UndoRedoRef = { current: null };
    const b: UndoRedoRef = { current: null };
    const domA = document.createElement("div");
    const domB = document.createElement("div");
    document.body.append(domA, domB);
    const view = render(
      <>
        <KlinechartsUIProvider key="a" datafeed={idleDatafeed}>
          <DomChartSlot dom={domA} />
          <UndoRedoSlot resultRef={a} />
        </KlinechartsUIProvider>
        <KlinechartsUIProvider key="b" datafeed={idleDatafeed}>
          <DomChartSlot dom={domB} />
          <UndoRedoSlot resultRef={b} />
        </KlinechartsUIProvider>
      </>,
    );
    act(() => a.current!.pushAction({ type: "overlay_added", data: { id: "a" } }));
    act(() => b.current!.pushAction({ type: "overlay_added", data: { id: "b" } }));
    return { a, b, domA, view };
  };

  it("undoes only in the chart that was edited last", () => {
    const { a, b } = setup();
    press({ key: "z", code: "KeyZ" });
    expect(b.current!.canUndo).toBe(false);
    expect(a.current!.canUndo).toBe(true);
  });

  it("undoes in the chart the user clicked last", () => {
    const { a, b, domA } = setup();
    act(() => {
      domA.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    press({ key: "z", code: "KeyZ" });
    expect(a.current!.canUndo).toBe(false);
    expect(b.current!.canUndo).toBe(true);
  });

  it("falls back to a remaining chart once the active one unmounts", () => {
    const { a, view } = setup();
    view.rerender(
      <>
        <KlinechartsUIProvider key="a" datafeed={idleDatafeed}>
          <UndoRedoSlot resultRef={a} />
        </KlinechartsUIProvider>
      </>,
    );
    press({ key: "z", code: "KeyZ" });
    expect(a.current!.canUndo).toBe(false);
  });
});

describe("undo history lifetime", () => {
  const setup = () => {
    const ref: UndoRedoRef = { current: null };
    const dispatchRef: DispatchRef = { current: null };
    render(
      <KlinechartsUIProvider datafeed={idleDatafeed}>
        <ChartSlot />
        <UndoRedoSlot resultRef={ref} />
        <DispatchSlot dispatchRef={dispatchRef} />
      </KlinechartsUIProvider>,
    );
    act(() => dispatchRef.current!({ type: "SET_SYMBOL", symbol: { ticker: "AAA" } }));
    act(() => ref.current!.pushAction({ type: "overlay_added", data: { id: "1" } }));
    return { ref, dispatchRef };
  };

  it("survives re-selecting the same symbol", () => {
    const { ref, dispatchRef } = setup();
    act(() =>
      dispatchRef.current!({
        type: "SET_SYMBOL",
        symbol: { ticker: "AAA", pricePrecision: 4 },
      }),
    );
    expect(ref.current!.canUndo).toBe(true);
  });

  it("is dropped on a real symbol change", () => {
    const { ref, dispatchRef } = setup();
    act(() => dispatchRef.current!({ type: "SET_SYMBOL", symbol: { ticker: "BBB" } }));
    expect(ref.current!.canUndo).toBe(false);
  });
});
