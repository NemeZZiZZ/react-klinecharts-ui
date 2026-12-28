import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render } from "@testing-library/react";
import { useEffect, type MutableRefObject } from "react";
import type { KLineData } from "klinecharts";
import { KlinechartsUIProvider } from "./ChartTerminalProvider";
import {
  useKlinechartsUI,
  useKlinechartsUIDispatch,
} from "./ChartTerminalContext";
import type { Alert } from "./featureTypes";
import type { Datafeed, KlinechartsUIAction, KlinechartsUIState } from "./types";
import { createMockChart } from "../../test/mockChart";

const idleDatafeed: Datafeed = {
  searchSymbols: async () => [],
  getHistoryKLineData: async () => [],
  subscribe: () => {},
  unsubscribe: () => {},
};

function bar(
  timestamp: number,
  close: number,
  high = close,
  low = close,
): KLineData {
  return { timestamp, open: close, close, high, low, volume: 1 } as KLineData;
}

/** Mirrors the provider state into a ref so the test can assert on alerts. */
function StateProbe({
  stateRef,
}: {
  stateRef: MutableRefObject<KlinechartsUIState | null>;
}) {
  const { state } = useKlinechartsUI();
  useEffect(() => {
    stateRef.current = state;
  });
  return null;
}

function Harness({
  data,
  price,
  condition = "crossing_up",
  stateRef,
}: {
  data: KLineData[];
  price: number;
  condition?: "crossing_up" | "crossing_down" | "crossing";
  stateRef: MutableRefObject<KlinechartsUIState | null>;
}) {
  const { dispatch } = useKlinechartsUI();
  useEffect(() => {
    dispatch({
      type: "SET_CHART",
      chart: createMockChart(data) as never,
    } as KlinechartsUIAction);
    dispatch({
      type: "ADD_ALERT",
      alert: {
        id: "a1",
        price,
        condition,
        triggered: false,
        symbol: "TESTUSDT",
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <StateProbe stateRef={stateRef} />;
}

function renderPoller(
  data: KLineData[],
  price: number,
  condition?: "crossing_up" | "crossing_down" | "crossing",
) {
  const stateRef: MutableRefObject<KlinechartsUIState | null> = { current: null };
  render(
    <KlinechartsUIProvider datafeed={idleDatafeed}>
      <Harness data={data} price={price} condition={condition} stateRef={stateRef} />
    </KlinechartsUIProvider>,
  );
  return stateRef;
}

describe("provider alert poller", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires when the wick touched the level but the close came back below it", () => {
    vi.useFakeTimers();
    // Previous (final) bar closed at 99 — below the 100 level. The forming bar
    // wicked up to 102 and is currently printing 98: the level WAS crossed
    // inside the bar. Regression: the poller only sampled `close`, so 98 < 100
    // read as "never crossed" and the alert stayed silent forever.
    const state = renderPoller(
      [bar(1, 99), bar(2, 98, 102, 97)],
      100,
      "crossing_up",
    );

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(state.current!.alerts[0]!.triggered).toBe(true);
  });

  it("fires on a crossing_down when the wick dipped under the level", () => {
    vi.useFakeTimers();
    const state = renderPoller(
      [bar(1, 101), bar(2, 103, 104, 97)],
      100,
      "crossing_down",
    );

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(state.current!.alerts[0]!.triggered).toBe(true);
  });

  it("does not fire when the level was never reached", () => {
    vi.useFakeTimers();
    const state = renderPoller([bar(1, 99), bar(2, 98, 102, 97)], 500);

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(state.current!.alerts[0]!.triggered).toBe(false);
  });

  it("does not fire when the price stayed on the same side of the level", () => {
    vi.useFakeTimers();
    // Both the baseline (99) and the current bar (98, high 99.5) are below the
    // 100 level — no crossing happened, only proximity.
    const state = renderPoller([bar(1, 99), bar(2, 98, 99.5, 97)], 100);

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(state.current!.alerts[0]!.triggered).toBe(false);
  });

  it("alert created mid-bar does NOT fire on a wick that predates its creation", () => {
    vi.useFakeTimers();
    // The forming bar (timestamp 2) opened long before "now" — and the alert
    // carries createdAt = now. The wick to 102 happened before arming, so the
    // alert must stay silent even though prevBarClose 99 < 100 < 102.
    const stateRef: MutableRefObject<KlinechartsUIState | null> = { current: null };
    render(
      <KlinechartsUIProvider datafeed={idleDatafeed}>
        <HarnessWithCreatedAt
          data={[bar(1, 99), bar(2, 98, 102, 97)]}
          price={100}
          stateRef={stateRef}
        />
      </KlinechartsUIProvider>,
    );

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(stateRef.current!.alerts[0]!.triggered).toBe(false);
  });

  it("alert created mid-bar DOES fire on a bar that opened after arming", () => {
    vi.useFakeTimers();
    // The forming bar opened at "now" — NOT before the alert's createdAt —
    // so full detection applies (prev close 99 < 100, current close 101).
    const now = Date.now();
    const stateRef: MutableRefObject<KlinechartsUIState | null> = { current: null };
    render(
      <KlinechartsUIProvider datafeed={idleDatafeed}>
        <HarnessWithCreatedAt
          data={[bar(now - 60_000, 99), bar(now, 101, 102, 99)]}
          price={100}
          stateRef={stateRef}
        />
      </KlinechartsUIProvider>,
    );

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(stateRef.current!.alerts[0]!.triggered).toBe(true);
  });
});

/** Same as Harness, but the alert carries createdAt=now (armed mid-bar). */
function HarnessWithCreatedAt({
  data,
  price,
  stateRef,
}: {
  data: KLineData[];
  price: number;
  stateRef: MutableRefObject<KlinechartsUIState | null>;
}) {
  const { dispatch } = useKlinechartsUI();
  useEffect(() => {
    dispatch({
      type: "SET_CHART",
      chart: createMockChart(data) as never,
    } as KlinechartsUIAction);
    dispatch({
      type: "ADD_ALERT",
      alert: {
        id: "a1",
        price,
        condition: "crossing_up",
        triggered: false,
        symbol: "TESTUSDT",
        createdAt: Date.now(),
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <StateProbe stateRef={stateRef} />;
}

describe("provider alert poller: context", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const crossed = [bar(1, 99), bar(2, 101)];

  function setup(data: KLineData[], alerts: Partial<Alert>[]) {
    vi.useFakeTimers();
    const chart = createMockChart(data);
    const ctx: {
      ui: ReturnType<typeof useKlinechartsUI> | null;
      internals: ReturnType<typeof useKlinechartsUIDispatch> | null;
    } = { ui: null, internals: null };
    function Probe() {
      const ui = useKlinechartsUI();
      const internals = useKlinechartsUIDispatch();
      useEffect(() => {
        ctx.ui = ui;
        ctx.internals = internals;
      });
      return null;
    }
    render(
      <KlinechartsUIProvider datafeed={idleDatafeed}>
        <Probe />
      </KlinechartsUIProvider>,
    );
    const dispatch = (action: KlinechartsUIAction) =>
      act(() => ctx.ui!.dispatch(action));
    dispatch({ type: "SET_SYMBOL", symbol: { ticker: "AAA" } });
    dispatch({ type: "SET_CHART", chart: chart as never });
    alerts.forEach((alert, i) =>
      dispatch({
        type: "ADD_ALERT",
        alert: {
          id: `a${i + 1}`,
          price: 100,
          condition: "crossing_up",
          triggered: false,
          ...alert,
        },
      }),
    );
    return {
      chart,
      ctx,
      dispatch,
      tick: (ms = 1000) => act(() => vi.advanceTimersByTime(ms)),
      triggered: () =>
        ctx.ui!.state.alerts.filter((a) => a.triggered).map((a) => a.id),
      lines: () =>
        chart.getOverlays({ groupId: "price_alerts" }).map((o: { id: string }) => o.id),
    };
  }

  it("fires only alerts bound to the open symbol", () => {
    const t = setup(crossed, [{ symbol: "AAA" }, { symbol: "BBB" }]);
    t.tick();
    expect(t.triggered()).toEqual(["a1"]);
  });

  it("keeps an alert without a symbol silent", () => {
    const t = setup(crossed, [{}]);
    t.tick(3000);
    expect(t.triggered()).toEqual([]);
    expect(t.ctx.ui!.state.alerts).toHaveLength(1);
  });

  it("fires an indicator alert only on the period it was created for", () => {
    const target = {
      type: "indicator",
      indicatorId: "sub_RSI",
      figureKey: "rsi",
    } as const;
    const t = setup(crossed, [
      { symbol: "AAA", period: "1m", target },
      { symbol: "AAA", period: "1H", target },
      { symbol: "AAA", target },
    ]);
    const rsi = (value: number) =>
      t.chart.getIndicators.mockReturnValue([
        { id: "sub_RSI", name: "RSI", result: [{}, { rsi: value }] },
      ]);
    rsi(90);
    t.tick();
    rsi(110);
    t.tick();
    expect(t.triggered()).toEqual(["a1"]);
  });

  it("draws lines only for the open symbol and swaps them on a symbol change", () => {
    const t = setup([bar(1, 50)], [{ symbol: "AAA" }, { symbol: "BBB" }, {}]);
    expect(t.lines()).toEqual(["a1"]);
    t.dispatch({ type: "SET_SYMBOL", symbol: { ticker: "BBB" } });
    expect(t.lines()).toEqual(["a2"]);
  });

  it("removes the line of an alert dropped through the store", () => {
    const t = setup([bar(1, 50)], [{ symbol: "AAA" }]);
    t.dispatch({ type: "SET_ALERTS", alerts: [] });
    expect(t.lines()).toEqual([]);
  });

  it("neither fires nor marks alerts during replay", () => {
    const t = setup(crossed, [{ symbol: "AAA" }]);
    const listener = vi.fn();
    t.ctx.internals!.alertTriggeredListenersRef.current.add(listener);
    t.dispatch({ type: "SET_REPLAY", replay: { isReplaying: true } });
    t.tick(3000);
    expect(listener).not.toHaveBeenCalled();
    expect(t.triggered()).toEqual([]);
  });

  it("does not use a replayed price as the baseline after replay ends", () => {
    const t = setup([bar(1, 50)], []);
    t.dispatch({ type: "SET_REPLAY", replay: { isReplaying: true } });
    t.dispatch({
      type: "ADD_ALERT",
      alert: {
        id: "live",
        price: 100,
        condition: "crossing_up",
        triggered: false,
        symbol: "AAA",
        createdAt: Date.now(),
      },
    });
    t.tick();
    // Replay is over, but the chart still shows its bars until the feed answers.
    t.dispatch({ type: "SET_REPLAY", replay: { isReplaying: false } });
    t.dispatch({ type: "SET_LOADING", isLoading: true });
    t.tick();
    t.chart.__setData([bar(1, 120), bar(2, 120)]);
    t.dispatch({ type: "SET_LOADING", isLoading: false });
    t.tick(2000);
    expect(t.triggered()).toEqual([]);
  });

  it("does not check a new symbol against the previous symbol's bars", () => {
    const t = setup(crossed, [{ symbol: "BBB" }]);
    t.dispatch({ type: "SET_SYMBOL", symbol: { ticker: "BBB" } });
    t.dispatch({ type: "SET_LOADING", isLoading: true });
    t.tick();
    expect(t.triggered()).toEqual([]);
  });

  it("a throwing listener blocks neither the others nor the triggered mark", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = setup(crossed, [{ symbol: "AAA" }]);
    const second = vi.fn();
    const listeners = t.ctx.internals!.alertTriggeredListenersRef.current;
    listeners.add(() => {
      throw new Error("listener failed");
    });
    listeners.add(second);
    t.tick(3000);
    expect(second).toHaveBeenCalledTimes(1);
    expect(t.triggered()).toEqual(["a1"]);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("catches a crossing in a bar that closed between two checks", () => {
    const t = setup([bar(1, 90), bar(2, 91)], [{ symbol: "AAA" }]);
    t.tick();
    // A throttled background tab: bar 3 spiked over the level and closed back
    // under it, and bar 4 is already forming by the next check.
    t.chart.__setData([
      bar(1, 90),
      bar(2, 91),
      bar(3, 92, 105, 90),
      bar(4, 93),
    ]);
    t.tick();
    expect(t.triggered()).toEqual(["a1"]);
  });

  it("catches an indicator crossing in a bar that closed between two checks", () => {
    const t = setup(
      [bar(1, 1), bar(2, 1)],
      [
        {
          symbol: "AAA",
          period: "1m",
          target: { type: "indicator", indicatorId: "sub_RSI", figureKey: "rsi" },
        },
      ],
    );
    const result = (values: number[]) =>
      t.chart.getIndicators.mockReturnValue([
        { id: "sub_RSI", name: "RSI", result: values.map((rsi) => ({ rsi })) },
      ]);
    result([90, 91]);
    t.tick();
    t.chart.__setData([bar(1, 1), bar(2, 1), bar(3, 1), bar(4, 1)]);
    result([90, 91, 110, 92]);
    t.tick();
    expect(t.triggered()).toEqual(["a1"]);
  });
});
