import { describe, it, expect } from "vitest";
import { act, render } from "@testing-library/react";
import { useEffect, type MutableRefObject } from "react";
import { KlinechartsUIProvider } from "../provider/ChartTerminalProvider";
import { useKlinechartsUI } from "../provider/ChartTerminalContext";
import { fakeDatafeed } from "../../test/renderHook";
import { createMockChart, type MockChart } from "../../test/mockChart";
import { useMeasure } from "./useMeasure";

const feed = fakeDatafeed([]);
const LINE = { id: "__measure_line__" };

type Box<T> = MutableRefObject<T | null>;
type UI = ReturnType<typeof useKlinechartsUI>;
type Measure = ReturnType<typeof useMeasure>;

function UISlot({ boxRef, chart }: { boxRef: Box<UI>; chart: MockChart }) {
  const ui = useKlinechartsUI();
  const { dispatch } = ui;
  useEffect(() => {
    dispatch({ type: "SET_CHART", chart: chart as never });
  }, [dispatch, chart]);
  useEffect(() => {
    boxRef.current = ui;
  }, [boxRef, ui]);
  return null;
}

function MeasureSlot({ boxRef }: { boxRef?: Box<Measure> }) {
  const measure = useMeasure();
  useEffect(() => {
    if (boxRef) boxRef.current = measure;
  }, [boxRef, measure]);
  return null;
}

function setup() {
  const ui: Box<UI> = { current: null };
  const measure: Box<Measure> = { current: null };
  const tree = (chart: MockChart, toolbar: boolean, panel: boolean) => (
    <KlinechartsUIProvider datafeed={feed}>
      <UISlot boxRef={ui} chart={chart} />
      {toolbar && <MeasureSlot key="toolbar" boxRef={measure} />}
      {panel && <MeasureSlot key="panel" />}
    </KlinechartsUIProvider>
  );
  const chart = createMockChart([]);
  const { rerender } = render(tree(chart, true, true));
  act(() => measure.current!.startMeasure());
  expect(chart.getOverlays(LINE)).toHaveLength(1);
  return { ui, chart, rerender, tree };
}

describe("useMeasure: shared measurement", () => {
  it("keeps the line while another consumer is mounted", () => {
    const { ui, chart, rerender, tree } = setup();
    rerender(tree(chart, true, false));

    expect(chart.getOverlays(LINE)).toHaveLength(1);
    expect(ui.current!.state.measure.isActive).toBe(true);
  });

  it("ends the measurement with its last consumer", () => {
    const { ui, chart, rerender, tree } = setup();
    rerender(tree(chart, false, false));

    expect(chart.getOverlays(LINE)).toHaveLength(0);
    expect(ui.current!.state.measure.isActive).toBe(false);
  });

  it("ends the measurement when the chart is replaced", () => {
    const { ui, rerender, tree } = setup();
    rerender(tree(createMockChart([]), true, true));

    expect(ui.current!.state.measure.isActive).toBe(false);
  });
});
