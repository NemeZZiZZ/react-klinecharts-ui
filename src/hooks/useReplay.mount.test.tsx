import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render } from "@testing-library/react";
import { useEffect, type MutableRefObject } from "react";
import type { KLineData } from "klinecharts";
import { KlinechartsUIProvider } from "../provider/ChartTerminalProvider";
import { useKlinechartsUI } from "../provider/ChartTerminalContext";
import { fakeDatafeed } from "../../test/renderHook";
import { createMockChart } from "../../test/mockChart";
import { useReplay } from "./useReplay";

const data: KLineData[] = Array.from({ length: 10 }, (_, i) => ({
  timestamp: 1_700_000_000_000 + i * 60_000,
  open: 100 + i,
  high: 101 + i,
  low: 99 + i,
  close: 100.5 + i,
}));
const feed = fakeDatafeed(data);
const chart = createMockChart(data);

type Box<T> = MutableRefObject<T | null>;

function UISlot({ boxRef }: { boxRef: Box<ReturnType<typeof useKlinechartsUI>> }) {
  const ui = useKlinechartsUI();
  const { dispatch } = ui;
  useEffect(() => {
    dispatch({ type: "SET_CHART", chart: chart as never });
  }, [dispatch]);
  useEffect(() => {
    boxRef.current = ui;
  }, [boxRef, ui]);
  return null;
}

function ReplaySlot({ boxRef }: { boxRef: Box<ReturnType<typeof useReplay>> }) {
  const replay = useReplay();
  useEffect(() => {
    boxRef.current = replay;
  }, [boxRef, replay]);
  return null;
}

describe("replay session without a mounted useReplay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("still ends when the symbol changes", () => {
    const ui: Box<ReturnType<typeof useKlinechartsUI>> = { current: null };
    const replay: Box<ReturnType<typeof useReplay>> = { current: null };
    const tree = (withReplay: boolean) => (
      <KlinechartsUIProvider datafeed={feed}>
        <UISlot boxRef={ui} />
        {withReplay && <ReplaySlot boxRef={replay} />}
      </KlinechartsUIProvider>
    );
    const { rerender } = render(tree(true));
    act(() => replay.current!.startReplay());
    expect(ui.current!.state.replay.isReplaying).toBe(true);

    rerender(tree(false));
    act(() =>
      ui.current!.dispatch({ type: "SET_SYMBOL", symbol: { ticker: "BBB" } }),
    );

    expect(ui.current!.state.replay.isReplaying).toBe(false);
  });
});
