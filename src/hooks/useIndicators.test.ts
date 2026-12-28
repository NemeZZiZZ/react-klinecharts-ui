import { describe, it, expect } from "vitest";
import { act } from "@testing-library/react";
import { renderHookWithProvider } from "../../test/renderHook";
import { useIndicators } from "./useIndicators";
import { serializeChartLayout } from "../provider/layouts";

describe("useIndicators — catalog & state", () => {
  it("exposes the available indicator lists", () => {
    const { result } = renderHookWithProvider(() => useIndicators());
    expect(result.current.availableMainIndicators.length).toBeGreaterThan(0);
    expect(result.current.availableSubIndicators.length).toBeGreaterThan(0);
    expect(result.current.availableMainIndicators).toContain("MA");
    expect(result.current.availableSubIndicators).toContain("VOL");
  });

  it("MA is active by default (provider defaultMainIndicators), EMA is not", () => {
    const { result } = renderHookWithProvider(() => useIndicators());
    expect(result.current.isMainIndicatorActive("MA")).toBe(true);
    expect(result.current.isMainIndicatorActive("EMA")).toBe(false);
  });

  it("mainIndicators list marks the default MA as active", () => {
    const { result } = renderHookWithProvider(() => useIndicators());
    const ma = result.current.mainIndicators.find((i) => i.name === "MA");
    expect(ma?.isActive).toBe(true);
  });

  it("getIndicatorParams returns the configured params for MACD", () => {
    const { result } = renderHookWithProvider(() => useIndicators());
    const params = result.current.getIndicatorParams("MACD");
    expect(params.map((p) => p.defaultValue)).toEqual([12, 26, 9]);
  });

  it("getIndicatorParams returns [] for an unknown indicator", () => {
    const { result } = renderHookWithProvider(() => useIndicators());
    expect(result.current.getIndicatorParams("NOPE")).toEqual([]);
  });

  it("isIndicatorVisible defaults to true", () => {
    const { result } = renderHookWithProvider(() => useIndicators());
    expect(result.current.isIndicatorVisible("MA", true)).toBe(true);
    expect(result.current.isIndicatorVisible("VOL", false)).toBe(true);
  });

  it("addMainIndicator creates the chart indicator and tracks it", () => {
    const { result, chart } = renderHookWithProvider(() => useIndicators());
    act(() => result.current.addMainIndicator("EMA"));
    expect(chart.createIndicator).toHaveBeenCalled();
    expect(result.current.isMainIndicatorActive("EMA")).toBe(true);
    expect(result.current.activeMainIndicators).toContain("EMA");
  });

  it("removeMainIndicator clears it", () => {
    const { result } = renderHookWithProvider(() => useIndicators());
    // MA is active by default; remove it.
    act(() => result.current.removeMainIndicator("MA"));
    expect(result.current.isMainIndicatorActive("MA")).toBe(false);
  });

  it("addMainIndicator twice is idempotent (no duplicate)", () => {
    const { result } = renderHookWithProvider(() => useIndicators());
    act(() => result.current.addMainIndicator("EMA"));
    act(() => result.current.addMainIndicator("EMA"));
    expect(result.current.activeMainIndicators.filter((n) => n === "EMA")).toHaveLength(1);
  });

  it("toggleMainIndicator flips state", () => {
    const { result } = renderHookWithProvider(() => useIndicators());
    // MA is on by default → toggle off → on
    act(() => result.current.toggleMainIndicator("MA"));
    expect(result.current.isMainIndicatorActive("MA")).toBe(false);
    act(() => result.current.toggleMainIndicator("MA"));
    expect(result.current.isMainIndicatorActive("MA")).toBe(true);
  });

  describe("klinecharts v10 createIndicator(value, isStack) signature", () => {
    it("addMainIndicator passes paneId on the value and stacks (isStack=true)", () => {
      const { result, chart } = renderHookWithProvider(() => useIndicators());
      act(() => result.current.addMainIndicator("EMA"));
      // v10: createIndicator(value, isStack) — paneId lives on the value, 2nd
      // arg is a boolean.
      const calls = chart.createIndicator.mock.calls;
      const call = calls[calls.length - 1];
      const [value, isStack] = call as [Record<string, unknown>, boolean];
      expect(isStack).toBe(true);
      expect(value.name).toBe("EMA");
      expect(value.id).toBe("main_EMA");
      expect(value.paneId).toBe("candle_pane");
    });

    it("addSubIndicator passes isStack=false and resolves paneId from getIndicators", () => {
      const { result, chart } = renderHookWithProvider(() => useIndicators());
      act(() => result.current.addSubIndicator("MACD"));
      const calls = chart.createIndicator.mock.calls;
      const call = calls[calls.length - 1];
      const [value, isStack] = call as [Record<string, unknown>, boolean];
      expect(isStack).toBe(false);
      expect(value.name).toBe("MACD");
      expect(value.id).toBe("sub_MACD");
      // The sub indicator's pane id is tracked in activeSubIndicators.
      expect(result.current.activeSubIndicators.MACD).toBeDefined();
    });

    it("addMainIndicator with yAxis binds via yAxisId on the value", () => {
      const { result, chart } = renderHookWithProvider(() => useIndicators());
      act(() =>
        result.current.addMainIndicator("EMA", {
          yAxis: { id: "rsi_axis", position: "left" },
        }),
      );
      const calls = chart.createIndicator.mock.calls;
      const call = calls[calls.length - 1];
      const [value] = call as [Record<string, unknown>, boolean];
      expect(value.yAxisId).toBe("rsi_axis");
      expect(result.current.getIndicatorAxis("EMA", true)).toBe("rsi_axis");
    });

    it("applies the remaining yAxis options to the axis it creates", () => {
      const { result, chart } = renderHookWithProvider(() => useIndicators());
      const yAxis = { id: "left_axis", position: "left" as const };

      act(() => result.current.addMainIndicator("EMA", { yAxis }));
      expect(chart.overrideYAxis).toHaveBeenLastCalledWith({
        ...yAxis,
        paneId: "candle_pane",
      });

      act(() => result.current.addSubIndicator("MACD", { yAxis }));
      const paneId = result.current.activeSubIndicators.MACD;
      expect(chart.overrideYAxis).toHaveBeenLastCalledWith({ ...yAxis, paneId });

      act(() =>
        result.current.bindIndicatorToNewAxis("MACD", false, {
          id: "other_axis",
          reverse: true,
        }),
      );
      expect(chart.overrideYAxis).toHaveBeenLastCalledWith({
        id: "other_axis",
        reverse: true,
        paneId,
      });
    });
  });

  describe("several calls in one tick", () => {
    it("keeps every main and sub indicator added back to back", () => {
      const { result } = renderHookWithProvider(() => useIndicators());
      act(() => {
        result.current.addMainIndicator("EMA");
        result.current.addMainIndicator("SMA");
        result.current.addSubIndicator("MACD");
        result.current.addSubIndicator("RSI");
      });
      expect(result.current.activeMainIndicators).toEqual(
        expect.arrayContaining(["MA", "EMA", "SMA"]),
      );
      expect(Object.keys(result.current.activeSubIndicators)).toEqual(
        expect.arrayContaining(["MACD", "RSI"]),
      );
    });

    it("keeps both visibility changes", () => {
      const { result } = renderHookWithProvider(() => useIndicators());
      act(() => result.current.addMainIndicator("EMA"));
      act(() => {
        result.current.setIndicatorVisible("MA", true, false);
        result.current.setIndicatorVisible("EMA", true, false);
      });
      expect(result.current.isIndicatorVisible("MA", true)).toBe(false);
      expect(result.current.isIndicatorVisible("EMA", true)).toBe(false);
    });
  });

  describe("reorderSubIndicator", () => {
    it("moves the pane without recreating it", () => {
      const { result, chart } = renderHookWithProvider(() => useIndicators());
      act(() => result.current.addSubIndicator("MACD"));
      act(() => result.current.addSubIndicator("RSI"));
      const names = Object.keys(result.current.activeSubIndicators);
      const panes = { ...result.current.activeSubIndicators };
      chart.createIndicator.mockClear();
      chart.removeIndicator.mockClear();

      act(() => result.current.reorderSubIndicator("RSI", "up"));

      const after = result.current.activeSubIndicators;
      expect(chart.removeIndicator).not.toHaveBeenCalled();
      expect(chart.createIndicator).not.toHaveBeenCalled();
      expect(after).toEqual(panes);
      expect(Object.keys(after).indexOf("RSI")).toBe(names.indexOf("RSI") - 1);

      const order = (id: string) => chart.getPaneOptions(id).order as number;
      expect(order("candle_pane")).toBeLessThan(order(panes.RSI));
      expect(order(panes.RSI)).toBeLessThan(order(panes.MACD));
      // Panes added later keep klinecharts' default order of 0 and go last.
      expect(order(panes.MACD)).toBeLessThan(0);
    });

    it("is what a saved layout records", () => {
      const { result, chart } = renderHookWithProvider(() => useIndicators());
      act(() => result.current.addSubIndicator("MACD"));
      act(() => result.current.addSubIndicator("RSI"));
      act(() => result.current.reorderSubIndicator("RSI", "up"));
      const saved = serializeChartLayout({
        chart: chart as never,
        symbol: null,
        period: "",
        indicatorAxes: {},
      });
      const names = saved!.indicators.map((i) => i.name);
      expect(names.indexOf("RSI")).toBeLessThan(names.indexOf("MACD"));
    });
  });
});
