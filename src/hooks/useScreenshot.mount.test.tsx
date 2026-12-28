import { useEffect, type MutableRefObject } from "react";
import { act, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { createMockChart } from "../../test/mockChart";
import { fakeDatafeed } from "../../test/renderHook";
import { useKlinechartsUI } from "../provider/ChartTerminalContext";
import { KlinechartsUIProvider } from "../provider/ChartTerminalProvider";
import { useScreenshot } from "./useScreenshot";

type UI = ReturnType<typeof useKlinechartsUI>;

const datafeed = fakeDatafeed([]);

function UISlot({ uiRef }: { uiRef: MutableRefObject<UI | null> }) {
  const ui = useKlinechartsUI();
  useEffect(() => {
    uiRef.current = ui;
  }, [ui, uiRef]);
  return null;
}

function ScreenshotSlot() {
  useScreenshot();
  return null;
}

it("mounting a screenshot consumer keeps the captured picture", () => {
  const uiRef: MutableRefObject<UI | null> = { current: null };
  const tree = (withConsumer: boolean) => (
    <KlinechartsUIProvider datafeed={datafeed}>
      <UISlot uiRef={uiRef} />
      {withConsumer ? <ScreenshotSlot /> : null}
    </KlinechartsUIProvider>
  );
  const { rerender } = render(tree(false));
  act(() =>
    uiRef.current!.dispatch({
      type: "SET_CHART",
      chart: createMockChart() as never,
    }),
  );
  act(() =>
    uiRef.current!.dispatch({ type: "SET_SCREENSHOT_URL", url: "data:kept" }),
  );

  rerender(tree(true));

  expect(uiRef.current!.state.screenshotUrl).toBe("data:kept");
});
