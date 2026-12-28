import { act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHookWithProvider } from "../../test/renderHook";
import { useFullscreen } from "./useFullscreen";

const setFullscreenElement = (element: Element | null) => {
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    value: element,
  });
  document.dispatchEvent(new Event("fullscreenchange"));
};

const setup = () => {
  const container = document.createElement("div");
  const requestFullscreen = vi.fn(async () => {});
  const exitFullscreen = vi.fn(async () => {});
  Object.assign(container, { requestFullscreen });
  Object.defineProperty(document, "exitFullscreen", {
    configurable: true,
    value: exitFullscreen,
  });
  const view = renderHookWithProvider(() => useFullscreen());
  view.result.current.containerRef.current = container;
  return { ...view, container, requestFullscreen, exitFullscreen };
};

describe("useFullscreen", () => {
  afterEach(() => {
    Reflect.deleteProperty(document, "fullscreenElement");
    Reflect.deleteProperty(document, "exitFullscreen");
  });

  it("reports fullscreen for its own container", () => {
    const { result, container } = setup();
    act(() => setFullscreenElement(container));
    expect(result.current.isFullscreen).toBe(true);
    act(() => setFullscreenElement(null));
    expect(result.current.isFullscreen).toBe(false);
  });

  it("ignores another element going fullscreen", () => {
    const { result, requestFullscreen, exitFullscreen } = setup();
    act(() => setFullscreenElement(document.createElement("video")));
    expect(result.current.isFullscreen).toBe(false);

    act(() => result.current.toggle());
    expect(exitFullscreen).not.toHaveBeenCalled();
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
  });
});
