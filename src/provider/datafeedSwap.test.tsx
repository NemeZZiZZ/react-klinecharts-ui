import { describe, it, expect } from "vitest";
import { useEffect } from "react";
import { render } from "@testing-library/react";
import { KlinechartsUIProvider } from "./ChartTerminalProvider";
import { useKlinechartsUI } from "./ChartTerminalContext";
import { fakeDatafeed } from "../../test/renderHook";

describe("KlinechartsUIProvider — runtime datafeed swap", () => {
  it("state.datafeed follows the datafeed prop", () => {
    const first = fakeDatafeed();
    const second = fakeDatafeed();
    const seen: { ctx: ReturnType<typeof useKlinechartsUI> | null } = {
      ctx: null,
    };
    function Probe() {
      const ctx = useKlinechartsUI();
      useEffect(() => {
        seen.ctx = ctx;
      });
      return null;
    }
    const view = (feed: typeof first) => (
      <KlinechartsUIProvider datafeed={feed}>
        <Probe />
      </KlinechartsUIProvider>
    );
    const { rerender } = render(view(first));
    rerender(view(second));
    expect(seen.ctx!.datafeed).toBe(second);
    expect(seen.ctx!.state.datafeed).toBe(second);
  });
});
