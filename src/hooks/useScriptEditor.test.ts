import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "@testing-library/react";
import type { KLineData } from "klinecharts";
import { renderHookWithProvider } from "../../test/renderHook";
import { useKlinechartsUI } from "../provider/ChartTerminalContext";
import { createMockChart } from "../../test/mockChart";
import { useScriptEditor } from "./useScriptEditor";

const BARS: KLineData[] = Array.from({ length: 30 }, (_, i) => ({
  timestamp: 1000 + i * 60,
  open: 100 + i,
  high: 102 + i,
  low: 99 + i,
  close: 101 + i,
  volume: 10,
}));

function useEditorWithDispatch() {
  const editor = useScriptEditor();
  const { dispatch } = useKlinechartsUI();
  return { ...editor, dispatch };
}

describe("useScriptEditor — chart-bound active script", () => {
  it("runScript marks a script active on the current chart", () => {
    const { result, chart } = renderHookWithProvider(
      () => useScriptEditor(),
      { initialData: BARS },
    );
    expect(result.current.hasActiveScript).toBe(false);
    act(() => result.current.runScript());
    expect(result.current.error).toBe("");
    expect(result.current.hasActiveScript).toBe(true);
    expect(chart.createIndicator).toHaveBeenCalled();
  });

  it("a chart swap deactivates the script (ids pointed at the old chart)", () => {
    const { result } = renderHookWithProvider(() => useEditorWithDispatch(), {
      initialData: BARS,
    });
    act(() => result.current.runScript());
    expect(result.current.hasActiveScript).toBe(true);
    act(() =>
      result.current.dispatch({
        type: "SET_CHART",
        chart: createMockChart(BARS) as never,
      } as never),
    );
    // The new chart instance has none of our indicators — the UI must not
    // claim a live script whose id belongs to the discarded chart.
    expect(result.current.hasActiveScript).toBe(false);
  });

  it("removeScript after a swap does not touch the new chart", () => {
    const { result } = renderHookWithProvider(() => useEditorWithDispatch(), {
      initialData: BARS,
    });
    act(() => result.current.runScript());
    const next = createMockChart(BARS);
    act(() =>
      result.current.dispatch({
        type: "SET_CHART",
        chart: next as never,
      } as never),
    );
    expect(() => act(() => result.current.removeScript())).not.toThrow();
    expect(next.removeIndicator).not.toHaveBeenCalled();
  });

  it("re-running removes the previous indicator from the same chart", () => {
    const { result, chart } = renderHookWithProvider(
      () => useScriptEditor(),
      { initialData: BARS },
    );
    act(() => result.current.runScript());
    act(() => result.current.runScript());
    // Second run tears down the first run's indicator before re-adding.
    expect(chart.removeIndicator).toHaveBeenCalled();
    expect(result.current.hasActiveScript).toBe(true);
  });
});

describe("useScriptEditor — importScript", () => {
  /** FileReader whose loads settle only when the test says so. */
  class ManualReader {
    static instances: ManualReader[] = [];
    onload: ((e: { target: { result: string } }) => void) | null = null;
    onerror: (() => void) | null = null;
    result: string | null = null;
    constructor() {
      ManualReader.instances.push(this);
    }
    readAsText() {}
    settle(text: string) {
      this.result = text;
      this.onload?.({ target: { result: text } });
    }
  }
  beforeEach(() => {
    ManualReader.instances = [];
    vi.stubGlobal("FileReader", ManualReader);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("the latest import wins when an earlier file finishes reading later", () => {
    const { result } = renderHookWithProvider(() => useScriptEditor(), {
      initialData: BARS,
    });
    act(() => {
      result.current.importScript(new File([], "first.js"));
      result.current.importScript(new File([], "second.js"));
    });
    const [first, second] = ManualReader.instances;
    act(() => second.settle("return 2"));
    act(() => first.settle("return 1"));
    expect(result.current.code).toBe("return 2");
  });

  it("keeps a script name typed while the file is still being read", () => {
    const { result } = renderHookWithProvider(() => useScriptEditor(), {
      initialData: BARS,
    });
    act(() => result.current.setScriptName(""));
    act(() => result.current.importScript(new File([], "file.js")));
    act(() => result.current.setScriptName("Typed"));
    act(() => ManualReader.instances[0].settle("return 1"));
    expect(result.current.scriptName).toBe("Typed");
  });
});
