import { act } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderHookWithProvider } from "../../test/renderHook";
import { useHotkeys } from "./useHotkeys";

it("supportedHotkeys lists a new hotkey in every consumer", () => {
  const first = renderHookWithProvider(() => useHotkeys());
  const second = renderHookWithProvider(() => useHotkeys());
  expect(first.result.current.supportedHotkeys).not.toContain("test_hotkey");

  act(() =>
    first.result.current.registerHotkey({
      name: "test_hotkey",
      keys: "k",
      action: () => {},
    }),
  );

  expect(first.result.current.supportedHotkeys).toContain("test_hotkey");
  expect(second.result.current.supportedHotkeys).toContain("test_hotkey");
});
