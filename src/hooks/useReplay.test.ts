import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "@testing-library/react";
import { renderHookWithProvider } from "../../test/renderHook";
import { useReplay } from "./useReplay";
import { useKlinechartsUI } from "../provider/ChartTerminalContext";
import type { KLineData } from "klinecharts";

const data: KLineData[] = Array.from({ length: 10 }, (_, i) => ({
  timestamp: 1_700_000_000_000 + i * 60_000,
  open: 100 + i,
  high: 101 + i,
  low: 99 + i,
  close: 100.5 + i,
  volume: 1000,
}));

describe("useReplay", () => {
  it("is idle initially", () => {
    const { result } = renderHookWithProvider(() => useReplay(), { initialData: data });
    expect(result.current.isReplaying).toBe(false);
    expect(result.current.barIndex).toBe(0);
    expect(result.current.totalBars).toBe(0);
  });

  it("startReplay captures totalBars and switches to replaying", () => {
    const { result } = renderHookWithProvider(() => useReplay(), { initialData: data });
    act(() => result.current.startReplay());
    expect(result.current.isReplaying).toBe(true);
    expect(result.current.totalBars).toBe(10);
  });

  it("startReplay is a no-op when already replaying (regression: data truncation)", () => {
    const { result, chart } = renderHookWithProvider(() => useReplay(), {
      initialData: data,
    });
    act(() => result.current.startReplay());
    // simulate a few bars replayed → chart data shorter now
    chart.__data.length = 3;
    // calling startReplay again must NOT overwrite the saved buffer with the
    // truncated data; it should bail out.
    act(() => result.current.startReplay());
    // totalBars stays at the original 10, not the truncated 3
    expect(result.current.totalBars).toBe(10);
  });

  it("stopReplay restores the original data and resets state", () => {
    const { result } = renderHookWithProvider(() => useReplay(), { initialData: data });
    act(() => result.current.startReplay());
    act(() => result.current.stopReplay());
    expect(result.current.isReplaying).toBe(false);
    expect(result.current.barIndex).toBe(0);
    expect(result.current.totalBars).toBe(0);
  });

  it("changing symbol mid-replay auto-stops the session (regression: data corruption)", () => {
    // Combine useReplay with the dispatch to change symbol in one hook.
    const { result } = renderHookWithProvider(() => {
      const replay = useReplay();
      const { dispatch } = useKlinechartsUI();
      return { replay, dispatch };
    }, { initialData: data });

    act(() => result.current.replay.startReplay());
    expect(result.current.replay.isReplaying).toBe(true);

    // Change the symbol — the auto-stop effect should fire.
    act(() => {
      result.current.dispatch({
        type: "SET_SYMBOL",
        symbol: { ticker: "ETHUSDT", pricePrecision: 2, volumePrecision: 8 },
      });
    });
    expect(result.current.replay.isReplaying).toBe(false);
  });

  it("seekTo pauses and jumps to the target bar", () => {
    const { result } = renderHookWithProvider(() => useReplay(), { initialData: data });
    act(() => result.current.startReplay());
    act(() => result.current.seekTo(5));
    expect(result.current.isPaused).toBe(true);
    expect(result.current.barIndex).toBe(5);
  });
});

describe("useReplay — grouped playback + maxBars", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("maxBars ограничивает буфер последними N барами", () => {
    const { result } = renderHookWithProvider(() => useReplay({ maxBars: 4 }), {
      initialData: data,
    });
    act(() => result.current.startReplay());
    expect(result.current.totalBars).toBe(4);
    act(() => result.current.stopReplay());
    expect(result.current.totalBars).toBe(0);
  });

  it("без maxBars буфер остаётся полным", () => {
    const { result } = renderHookWithProvider(() => useReplay(), {
      initialData: data,
    });
    act(() => result.current.startReplay());
    expect(result.current.totalBars).toBe(10);
    act(() => result.current.stopReplay());
  });

  it("скорость 10: один тик продвигает 2 бара (одна перезагрузка на группу)", () => {
    const { result, chart } = renderHookWithProvider(() => useReplay(), {
      initialData: data,
    });
    act(() => result.current.startReplay());
    act(() => result.current.setSpeed(10));
    const before = chart.resetData.mock.calls.length;
    // barsPerTick = ceil(10 / MAX_RELOADS_PER_SECOND = 6) = 2 → тик раз в 200мс
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current.barIndex).toBe(2);
    expect(chart.resetData.mock.calls.length).toBe(before + 1);
    act(() => result.current.stopReplay());
  });

  it("скорость 1: по-прежнему один бар на тик", () => {
    const { result } = renderHookWithProvider(() => useReplay(), {
      initialData: data,
    });
    act(() => result.current.startReplay());
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.barIndex).toBe(1);
    act(() => result.current.stopReplay());
  });
});

describe("useReplay — session ownership", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const useReplayWithUI = () => ({
    replay: useReplay(),
    ui: useKlinechartsUI(),
  });

  it("stopReplay ends the session even when the chart is gone", () => {
    const { result } = renderHookWithProvider(useReplayWithUI, {
      initialData: data,
    });
    act(() => result.current.replay.startReplay());
    act(() => result.current.ui.dispatch({ type: "SET_CHART", chart: null }));
    act(() => result.current.replay.stopReplay());

    expect(result.current.replay.isReplaying).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the session when the same ticker is selected again", () => {
    const { result } = renderHookWithProvider(useReplayWithUI, {
      initialData: data,
    });
    act(() =>
      result.current.ui.dispatch({
        type: "SET_SYMBOL",
        symbol: { ticker: "AAA" },
      }),
    );
    act(() => result.current.replay.startReplay());
    act(() =>
      result.current.ui.dispatch({
        type: "SET_SYMBOL",
        symbol: { ticker: "AAA", pricePrecision: 4 },
      }),
    );

    expect(result.current.replay.isReplaying).toBe(true);
  });

  it("steps back from the first bar to the empty start", () => {
    const { result } = renderHookWithProvider(useReplayWithUI, {
      initialData: data,
    });
    act(() => result.current.replay.startReplay());
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => result.current.replay.togglePause());
    expect(result.current.replay.barIndex).toBe(1);
    act(() => result.current.replay.stepBackward());

    expect(result.current.replay.barIndex).toBe(0);
  });
});
