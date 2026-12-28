import { describe, it, expect, vi } from "vitest";
import { createDataLoader, type ReplayRestoreData } from "./createDataLoader";
import type { KLineData } from "klinecharts";
import type { Datafeed, KlinechartsUIAction } from "../provider/types";

const bars = (n: number): KLineData[] =>
  Array.from({ length: n }, (_, i) => ({
    timestamp: 1_700_000_000_000 + i * 60_000,
    open: 100,
    high: 101,
    low: 99,
    close: 100.5,
    volume: 1000,
  }));

function makeDatafeed(history: KLineData[]): Datafeed {
  return {
    searchSymbols: async () => [],
    getHistoryKLineData: async () => history,
    subscribe: () => {},
    unsubscribe: () => {},
  };
}

describe("createDataLoader", () => {
  it("returns a DataLoader with getBars / subscribeBar / unsubscribeBar", () => {
    const dispatch = vi.fn();
    const loader = createDataLoader(makeDatafeed([]), dispatch);
    expect(typeof loader.getBars).toBe("function");
    expect(typeof loader.subscribeBar).toBe("function");
    expect(typeof loader.unsubscribeBar).toBe("function");
  });

  it("init load applies the data via the klinecharts callback and sets loading", async () => {
    const dispatch = vi.fn();
    const history = bars(5);
    const loader = createDataLoader(makeDatafeed(history), dispatch);
    const cb = vi.fn();

    await loader.getBars({
      // klinecharts getBars params shape
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: cb,
    } as never);

    // The datafeed's history is handed to the klinecharts callback.
    expect(cb).toHaveBeenCalledTimes(1);
    const [data, more] = cb.mock.calls[0];
    expect(data).toHaveLength(5);
    expect(more).toEqual({ forward: true, backward: false });
    // SET_LOADING dispatched at start (true) and end (false).
    const types = dispatch.mock.calls.map((c) => (c[0] as KlinechartsUIAction).type);
    expect(types).toContain("SET_LOADING");
    const loadingFlags = dispatch.mock.calls
      .filter((c) => (c[0] as KlinechartsUIAction).type === "SET_LOADING")
      .map((c) => (c[0] as { isLoading: boolean }).isLoading);
    expect(loadingFlags).toEqual([true, false]);
  });

  it("empty history triggers the callback with forward:false", async () => {
    const dispatch = vi.fn();
    const loader = createDataLoader(makeDatafeed([]), dispatch);
    const cb = vi.fn();
    await loader.getBars({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: cb,
    } as never);
    const [, more] = cb.mock.calls[0];
    expect(more).toEqual({ forward: false, backward: false });
  });

  it("subscribeBar wires the datafeed.subscribe → callback for realtime ticks", () => {
    const dispatch = vi.fn();
    let subscribed: ((bar: KLineData) => void) | null = null;
    const feed: Datafeed = {
      searchSymbols: async () => [],
      getHistoryKLineData: async () => [],
      subscribe: (_s, _p, cb) => {
        subscribed = cb;
      },
      unsubscribe: () => {},
    };
    const loader = createDataLoader(feed, dispatch);
    const cb = vi.fn();
    loader.subscribeBar!({
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: cb,
    } as never);
    expect(subscribed).not.toBeNull();
    const tick = bars(1)[0]!;
    subscribed!(tick);
    expect(cb).toHaveBeenCalledWith(tick);
  });

  it("getBars swallows datafeed errors and still calls the callback", async () => {
    const dispatch = vi.fn();
    const feed: Datafeed = {
      searchSymbols: async () => [],
      getHistoryKLineData: async () => {
        throw new Error("network");
      },
      subscribe: () => {},
      unsubscribe: () => {},
    };
    const loader = createDataLoader(feed, dispatch);
    const cb = vi.fn();
    await loader.getBars({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: cb,
    } as never);
    // Recovery path calls back with empty data so klinecharts closes the request.
    expect(cb).toHaveBeenCalledWith([], expect.anything());
  });

  it("forward before any init still invokes the callback (loading flag must not wedge)", async () => {
    const dispatch = vi.fn();
    const loader = createDataLoader(makeDatafeed(bars(5)), dispatch);
    const cb = vi.fn();
    // klinecharts clears its internal loading flag ONLY inside the callback —
    // a bare resolve would block every future load until the next resetData.
    await loader.getBars({
      type: "forward",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: cb,
    } as never);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith([], { forward: false, backward: false });
  });

  it("keeps isLoading true while any concurrent request is still in flight", async () => {
    const dispatch = vi.fn();
    let resolveForwardA!: (data: KLineData[]) => void;
    let resolveForwardB!: (data: KLineData[]) => void;
    const feed: Datafeed = {
      searchSymbols: async () => [],
      getHistoryKLineData: vi
        .fn()
        .mockImplementationOnce(async () => bars(5)) // init
        .mockImplementationOnce(
          () => new Promise<KLineData[]>((r) => (resolveForwardA = r)),
        )
        .mockImplementationOnce(
          () => new Promise<KLineData[]>((r) => (resolveForwardB = r)),
        ),
      subscribe: () => {},
      unsubscribe: () => {},
    };
    const loader = createDataLoader(feed, dispatch);
    const loadingFlags = () =>
      dispatch.mock.calls
        .filter((c) => (c[0] as KlinechartsUIAction).type === "SET_LOADING")
        .map((c) => (c[0] as { isLoading: boolean }).isLoading);

    // Init completes first so forward requests have an oldestTimestamp anchor.
    await loader.getBars({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    } as never);
    expect(loadingFlags()).toEqual([true, false]);

    // Two overlapping forwards (fast scroll): the first to settle must NOT
    // clear the flag while the second is still loading.
    const forwardA = loader.getBars({
      type: "forward",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    } as never);
    const forwardB = loader.getBars({
      type: "forward",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    } as never);
    await Promise.resolve();
    expect(loadingFlags()).toEqual([true, false, true, true]);

    resolveForwardA(bars(2));
    await forwardA;
    expect(loadingFlags()).toEqual([true, false, true, true, true]);

    resolveForwardB(bars(2));
    await forwardB;
    expect(loadingFlags()).toEqual([true, false, true, true, true, false]);
  });

  it("forward load drops bars not strictly older than the anchor (inclusive-to feeds)", async () => {
    // A feed that treats `to` as INCLUSIVE (Binance-style endTime) re-returns
    // the oldest loaded bar; klinecharts prepends verbatim — without the
    // filter the anchor bar would duplicate on the chart.
    const dispatch = vi.fn();
    const history = bars(5); // oldest timestamp: 1_700_000_000_000
    const anchorDuplicate = bars(1)[0]!;
    const olderBar = { ...anchorDuplicate, timestamp: 1_700_000_000_000 - 60_000 };
    const feed: Datafeed = {
      searchSymbols: async () => [],
      getHistoryKLineData: vi
        .fn()
        .mockImplementationOnce(async () => history) // init
        .mockImplementationOnce(async () => [anchorDuplicate, olderBar]), // forward
      subscribe: () => {},
      unsubscribe: () => {},
    };
    const loader = createDataLoader(feed, dispatch);
    await loader.getBars({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    } as never);

    const fwdCb = vi.fn();
    await loader.getBars({
      type: "forward",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: fwdCb,
    } as never);

    const [data, more] = fwdCb.mock.calls[0];
    expect(data).toHaveLength(1);
    expect(data[0].timestamp).toBe(1_700_000_000_000 - 60_000);
    expect(more).toEqual({ forward: true, backward: false });
  });

  it("forward load reports forward:false when everything returned was the duplicate anchor", async () => {
    const dispatch = vi.fn();
    const history = bars(5);
    const feed: Datafeed = {
      searchSymbols: async () => [],
      getHistoryKLineData: vi
        .fn()
        .mockImplementationOnce(async () => history)
        .mockImplementationOnce(async () => [bars(1)[0]]), // only the anchor
      subscribe: () => {},
      unsubscribe: () => {},
    };
    const loader = createDataLoader(feed, dispatch);
    await loader.getBars({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    } as never);
    const fwdCb = vi.fn();
    await loader.getBars({
      type: "forward",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: fwdCb,
    } as never);
    expect(fwdCb).toHaveBeenCalledWith([], { forward: false, backward: false });
  });

  it("a shared genRef discards a stale init in flight on a previous loader instance", async () => {
    const dispatch = vi.fn();
    const genRef = { current: 0 };
    let resolveOld!: (data: KLineData[]) => void;
    const oldFeed: Datafeed = {
      searchSymbols: async () => [],
      getHistoryKLineData: () =>
        new Promise<KLineData[]>((r) => (resolveOld = r)),
      subscribe: () => {},
      unsubscribe: () => {},
    };
    const oldLoader = createDataLoader(oldFeed, dispatch, undefined, genRef);
    const oldCb = vi.fn();
    const oldDone = oldLoader.getBars({
      type: "init",
      symbol: { ticker: "OLD" },
      period: { span: 1, type: "minute" },
      callback: oldCb,
    } as never);
    await Promise.resolve();

    // Datafeed swap: a new loader on the SAME chart (shared ref) starts init.
    const newLoader = createDataLoader(
      makeDatafeed(bars(3)),
      dispatch,
      undefined,
      genRef,
    );
    const newCb = vi.fn();
    await newLoader.getBars({
      type: "init",
      symbol: { ticker: "NEW" },
      period: { span: 1, type: "minute" },
      callback: newCb,
    } as never);
    expect(newCb).toHaveBeenCalledTimes(1);

    // The old loader's init finally resolves — it must be discarded.
    resolveOld(bars(10));
    await oldDone;
    expect(oldCb).not.toHaveBeenCalled();
  });
});

describe("createDataLoader — price precision auto-detection", () => {
  const pepeBars = (): KLineData[] =>
    Array.from({ length: 5 }, (_, i) => {
      const close = 0.00000498 + i * 1e-8;
      return {
        timestamp: 1_700_000_000_000 + i * 60_000,
        open: i === 0 ? 0.00000498 : 0.00000498 + (i - 1) * 1e-8,
        high: close + 1e-8,
        low: close - 1e-8,
        close,
        volume: 1e12,
      };
    });

  it("dispatches ENSURE_PRICE_PRECISION on init for sub-cent price scales", async () => {
    const dispatch = vi.fn();
    const loader = createDataLoader(makeDatafeed(pepeBars()), dispatch);
    await loader.getBars({
      type: "init",
      symbol: { ticker: "PEPE" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    } as never);

    const ensure = dispatch.mock.calls.find(
      (c) => (c[0] as KlinechartsUIAction).type === "ENSURE_PRICE_PRECISION",
    );
    expect(ensure).toBeDefined();
    expect(ensure![0]).toMatchObject({ ticker: "PEPE", pricePrecision: 8 });
  });

  it("never dispatches ENSURE_PRICE_PRECISION for default-scale data", async () => {
    const dispatch = vi.fn();
    const loader = createDataLoader(makeDatafeed(bars(5)), dispatch);
    await loader.getBars({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    } as never);

    const types = dispatch.mock.calls.map((c) => (c[0] as KlinechartsUIAction).type);
    expect(types).not.toContain("ENSURE_PRICE_PRECISION");
  });

  it("does not dispatch on forward loads (init already ensured the symbol)", async () => {
    const dispatch = vi.fn();
    const loader = createDataLoader(makeDatafeed(pepeBars()), dispatch);
    await loader.getBars({
      type: "init",
      symbol: { ticker: "PEPE" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    } as never);
    expect(
      dispatch.mock.calls.some((c) => (c[0] as KlinechartsUIAction).type === "ENSURE_PRICE_PRECISION"),
    ).toBe(true);
    dispatch.mockClear();
    await loader.getBars({
      type: "forward",
      symbol: { ticker: "PEPE" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    } as never);
    const types = dispatch.mock.calls.map((c) => (c[0] as KlinechartsUIAction).type);
    expect(types).not.toContain("ENSURE_PRICE_PRECISION");
  });
});

describe("createDataLoader — replay intercept", () => {
  it("serves the saved buffer truncated to the replay index while active", async () => {
    const dispatch = vi.fn();
    const history = bars(10);
    // The live datafeed must NEVER be hit during replay.
    const feed: Datafeed = {
      searchSymbols: async () => [],
      getHistoryKLineData: vi.fn().mockResolvedValue(history),
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
    };
    const saved = bars(10);
    const replay = {
      active: { current: true },
      savedData: { current: saved },
      index: { current: 4 },
    };
    const loader = createDataLoader(feed, dispatch, replay);
    const cb = vi.fn();
    await loader.getBars({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: cb,
    } as never);

    expect(feed.getHistoryKLineData).not.toHaveBeenCalled();
    const [data] = cb.mock.calls[0];
    expect(data).toHaveLength(4);
    expect(data).toEqual(saved.slice(0, 4));
  });

  it("delegates to the live datafeed when replay is inactive", async () => {
    const dispatch = vi.fn();
    const history = bars(5);
    const feed: Datafeed = {
      searchSymbols: async () => [],
      getHistoryKLineData: vi.fn().mockResolvedValue(history),
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
    };
    const replay = {
      active: { current: false },
      savedData: { current: [] },
      index: { current: 0 },
    };
    const loader = createDataLoader(feed, dispatch, replay);
    const cb = vi.fn();
    await loader.getBars({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: cb,
    } as never);

    expect(feed.getHistoryKLineData).toHaveBeenCalledTimes(1);
    const [data] = cb.mock.calls[0];
    expect(data).toHaveLength(5);
  });

  it("discards a live init that settles after the replay started", async () => {
    const dispatch = vi.fn();
    let resolveLive!: (data: KLineData[]) => void;
    const feed: Datafeed = {
      searchSymbols: async () => [],
      getHistoryKLineData: () =>
        new Promise<KLineData[]>((r) => (resolveLive = r)),
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
    };
    const replay = {
      active: { current: false },
      savedData: { current: bars(10) },
      index: { current: 5 },
    };
    const loader = createDataLoader(feed, dispatch, replay);

    // A live init is in flight when the replay starts (startReplay flips the
    // flag BEFORE calling resetData, so the replayed init must invalidate it).
    const liveCb = vi.fn();
    const liveDone = loader.getBars({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: liveCb,
    } as never);
    await Promise.resolve();

    replay.active.current = true;
    const replayCb = vi.fn();
    await loader.getBars({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: replayCb,
    } as never);
    expect(replayCb).toHaveBeenCalledTimes(1);
    const [data] = replayCb.mock.calls[0];
    expect(data).toHaveLength(5);

    // The live init resolves late — it must NOT wipe the replayed prefix.
    resolveLive(bars(20));
    await liveDone;
    expect(liveCb).not.toHaveBeenCalled();
  });

  it("subscribeBar is a no-op while replay is active", () => {
    const dispatch = vi.fn();
    const feed: Datafeed = {
      searchSymbols: async () => [],
      getHistoryKLineData: async () => [],
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
    };
    const replay = {
      active: { current: true },
      savedData: { current: [] },
      index: { current: 0 },
    };
    const loader = createDataLoader(feed, dispatch, replay);
    loader.subscribeBar!({
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    } as never);
    expect(feed.subscribe).not.toHaveBeenCalled();
  });
});

describe("createDataLoader — isLoading ownership", () => {
  const params = (type: string) =>
    ({
      type,
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback: vi.fn(),
    }) as never;
  const lastFlag = (dispatch: ReturnType<typeof vi.fn>) =>
    dispatch.mock.calls
      .map((c) => c[0] as KlinechartsUIAction)
      .filter((a) => a.type === "SET_LOADING")
      .map((a) => (a as { isLoading: boolean }).isLoading)
      .at(-1);

  it("a stale request of a swapped-out loader does not clear the flag of the current init", async () => {
    const dispatch = vi.fn();
    const genRef = { current: 0 };
    let resolveOld!: (data: KLineData[]) => void;
    let resolveNew!: (data: KLineData[]) => void;
    const oldLoader = createDataLoader(
      {
        ...makeDatafeed([]),
        getHistoryKLineData: () => new Promise((r) => (resolveOld = r)),
      },
      dispatch,
      undefined,
      genRef,
    );
    const newLoader = createDataLoader(
      {
        ...makeDatafeed([]),
        getHistoryKLineData: () => new Promise((r) => (resolveNew = r)),
      },
      dispatch,
      undefined,
      genRef,
    );
    const oldInit = oldLoader.getBars(params("init"));
    const newInit = newLoader.getBars(params("init"));

    resolveOld(bars(2));
    await oldInit;
    expect(lastFlag(dispatch)).toBe(true);

    resolveNew(bars(2));
    await newInit;
    expect(lastFlag(dispatch)).toBe(false);
  });

  it("a superseded request that never settles does not keep the flag on", async () => {
    const dispatch = vi.fn();
    const loader = createDataLoader(
      {
        ...makeDatafeed([]),
        getHistoryKLineData: vi
          .fn()
          .mockImplementationOnce(() => new Promise(() => {}))
          .mockImplementationOnce(async () => bars(3)),
      },
      dispatch,
    );
    void loader.getBars(params("init"));
    await loader.getBars(params("init"));
    expect(lastFlag(dispatch)).toBe(false);
  });
});

describe("createDataLoader — return from replay", () => {
  const init = (callback: unknown) =>
    ({
      type: "init",
      symbol: { ticker: "T" },
      period: { span: 1, type: "minute" },
      callback,
    }) as never;

  const endedReplay = () => ({
    active: { current: false },
    savedData: { current: [] as KLineData[] },
    index: { current: 0 },
    restoreData: {
      current: { ticker: "T", span: 1, type: "minute", bars: bars(4) },
    } as { current: ReplayRestoreData | null },
  });

  it("falls back to the replayed bars when the live reload fails", async () => {
    const feed = makeDatafeed([]);
    feed.getHistoryKLineData = vi.fn().mockRejectedValue(new Error("offline"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const cb = vi.fn();

    await createDataLoader(feed, vi.fn(), endedReplay()).getBars(init(cb));

    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0][0]).toHaveLength(4);
    error.mockRestore();
  });

  it("drops the replayed bars once the live reload succeeds", async () => {
    const replay = endedReplay();
    const cb = vi.fn();

    await createDataLoader(makeDatafeed(bars(6)), vi.fn(), replay).getBars(
      init(cb),
    );

    expect(cb.mock.calls[0][0]).toHaveLength(6);
    expect(replay.restoreData.current).toBeNull();
  });

  it("never shows the replayed bars of another series", async () => {
    const feed = makeDatafeed([]);
    feed.getHistoryKLineData = vi.fn().mockRejectedValue(new Error("offline"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const replay = endedReplay();
    replay.restoreData.current!.ticker = "OTHER";
    const cb = vi.fn();

    await createDataLoader(feed, vi.fn(), replay).getBars(init(cb));

    expect(cb.mock.calls[0][0]).toHaveLength(0);
    error.mockRestore();
  });
});

describe("realtime subscription ownership", () => {
  const series = {
    symbol: { ticker: "T" },
    period: { span: 1, type: "minute" },
  };

  it("unsubscribes with the same callback it subscribed with", () => {
    const feed = makeDatafeed([]);
    feed.subscribe = vi.fn();
    feed.unsubscribe = vi.fn();
    const loader = createDataLoader(feed, vi.fn());

    loader.subscribeBar!({ ...series, callback: vi.fn() } as never);
    loader.unsubscribeBar!(series as never);

    const callback = vi.mocked(feed.subscribe).mock.calls[0][2];
    expect(feed.unsubscribe).toHaveBeenCalledTimes(1);
    expect(vi.mocked(feed.unsubscribe).mock.calls[0][2]).toBe(callback);
  });

  it("does not unsubscribe a series it never subscribed to", () => {
    const feed = makeDatafeed([]);
    feed.unsubscribe = vi.fn();
    const loader = createDataLoader(feed, vi.fn());

    loader.unsubscribeBar!(series as never);

    expect(feed.unsubscribe).not.toHaveBeenCalled();
  });
});
