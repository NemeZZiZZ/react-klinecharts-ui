import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { useEffect } from "react";
import { getSupportedOverlays, type OverlayTemplate } from "klinecharts";
import { KlinechartsUIProvider } from "./ChartTerminalProvider";
import { fakeDatafeed } from "../../test/renderHook";

const overlay: OverlayTemplate = {
  name: "registrationOrderProbe",
  totalStep: 2,
  createPointFigures: () => [],
};

/** Stands in for the chart, which react-klinecharts creates in an effect. */
function ChartStandIn({ onMount }: { onMount: (names: string[]) => void }) {
  useEffect(() => {
    onMount(getSupportedOverlays());
  }, [onMount]);
  return null;
}

describe("extension registration", () => {
  it("happens before a child creates its chart", () => {
    const seen: string[][] = [];
    const onMount = (names: string[]) => void seen.push([...names]);
    render(
      <KlinechartsUIProvider datafeed={fakeDatafeed()} overlays={[overlay]}>
        <ChartStandIn onMount={onMount} />
      </KlinechartsUIProvider>,
    );
    expect(seen[0]).toContain("registrationOrderProbe");
  });
});
