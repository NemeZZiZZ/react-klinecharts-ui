import { useEffect, type MutableRefObject } from "react";
import { describe, it, expect } from "vitest";
import { act, render } from "@testing-library/react";
import { KlinechartsUIProvider } from "./ChartTerminalProvider";
import { useKlinechartsUIDispatch } from "./ChartTerminalContext";
import type { KlinechartsUIDispatchValue } from "./types";
import { useTimezone } from "../hooks/useTimezone";
import { fakeDatafeed } from "../../test/renderHook";

type Internals = MutableRefObject<KlinechartsUIDispatchValue | null>;

function Access({ internalsRef }: { internalsRef: Internals }) {
  const value = useKlinechartsUIDispatch();
  useEffect(() => {
    internalsRef.current = value;
  }, [internalsRef, value]);
  return null;
}

function TimezoneLabel({ onRender }: { onRender: (timezone: string) => void }) {
  const { activeTimezone } = useTimezone();
  // No deps: runs after every render, which is what the test counts.
  useEffect(() => {
    onRender(activeTimezone);
  });
  return null;
}

function setup() {
  const internals: Internals = { current: null };
  const renders: string[] = [];
  render(
    <KlinechartsUIProvider datafeed={fakeDatafeed([])} defaultTimezone="UTC">
      <Access internalsRef={internals} />
      <TimezoneLabel onRender={(timezone) => renders.push(timezone)} />
    </KlinechartsUIProvider>,
  );
  renders.length = 0;
  return { internals, renders };
}

describe("state selection", () => {
  it("a hook does not re-render when state it does not read changes", () => {
    const { internals, renders } = setup();
    act(() => internals.current!.dispatch({ type: "SET_LOADING", isLoading: true }));
    expect(renders).toEqual([]);
  });

  it("a hook re-renders when the state it reads changes", () => {
    const { internals, renders } = setup();
    act(() => internals.current!.dispatch({ type: "SET_TIMEZONE", timezone: "Europe/Belgrade" }));
    expect(renders).toEqual(["Europe/Belgrade"]);
  });

  it("an action dispatched from a child's mount effect is visible at once", () => {
    const internals: Internals = { current: null };
    const seen: boolean[] = [];
    function Loader() {
      const { dispatch } = useKlinechartsUIDispatch();
      useEffect(() => {
        dispatch({ type: "SET_LOADING", isLoading: true });
      }, [dispatch]);
      return null;
    }
    // Effects run child first, so this one follows the provider's own effects
    // of the same commit.
    function Page() {
      useEffect(() => {
        seen.push(internals.current!.getState().isLoading);
      }, []);
      return (
        <KlinechartsUIProvider datafeed={fakeDatafeed([])}>
          <Access internalsRef={internals} />
          <Loader />
        </KlinechartsUIProvider>
      );
    }
    render(<Page />);
    expect(seen).toEqual([true]);
  });
});
