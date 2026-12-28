import { useCallback, useSyncExternalStore } from "react";
import {
  registerHotkey as registerHotkeyGlobal,
  getHotkey as getHotkeyGlobal,
  getSupportedHotkeys,
} from "klinecharts";
import type { HotkeyTemplate, Hotkey } from "klinecharts";
import { useKlinechartsUIState } from "../provider/ChartTerminalContext";

export type { HotkeyTemplate, Hotkey } from "klinecharts";
export type { HotkeyActionParams } from "klinecharts";

export interface UseHotkeysReturn {
  /**
   * Register a custom hotkey globally. Idempotent per `template.name` — calling
   * again with the same name replaces the previous handler. The `action`
   * callback receives the chart instance, the keyboard event and the matched
   * hotkey template (see klinecharts `HotkeyActionParams`).
   */
  registerHotkey: (template: HotkeyTemplate) => void;
  /** Look up a registered hotkey template by name (built-in or custom). */
  getHotkey: (name: string) => HotkeyTemplate | null;
  /** Names of every registered hotkey (built-in + custom). */
  supportedHotkeys: string[];
  /**
   * Enable or disable hotkey handling for the current chart. Pass `exclude`
   * to keep hotkeys on but silence specific ones by name.
   */
  setHotkeysEnabled: (enabled: boolean, exclude?: string[]) => void;
  /** The current hotkey config (`{ enabled, exclude }`) for the chart, or null. */
  getHotkeysConfig: () => Hotkey | null;
}

// klinecharts keeps one global hotkey registry and does not announce changes,
// so registrations made through the hook are broadcast to every consumer here.
const listeners = new Set<() => void>();
let supportedSnapshot: string[] = [];

function subscribeToHotkeys(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function readSupportedHotkeys(): string[] {
  const current = getSupportedHotkeys();
  const changed =
    current.length !== supportedSnapshot.length ||
    current.some((name, i) => name !== supportedSnapshot[i]);
  if (changed) supportedSnapshot = [...current];
  return supportedSnapshot;
}

/**
 * Headless hook for klinecharts v10 keyboard shortcuts (added in
 * klinecharts 10.0.0-beta3).
 *
 * Custom hotkeys are registered **globally** via klinecharts `registerHotkey`,
 * so a shortcut defined here is shared by every chart in the page; the
 * per-chart enable/exclude switches operate on the provider's chart instance.
 */
export function useHotkeys(): UseHotkeysReturn {
  const state = useKlinechartsUIState("chart");

  const registerHotkey = useCallback((template: HotkeyTemplate) => {
    registerHotkeyGlobal(template);
    listeners.forEach((listener) => listener());
  }, []);

  const supportedHotkeys = useSyncExternalStore(
    subscribeToHotkeys,
    readSupportedHotkeys,
    readSupportedHotkeys,
  );

  const getHotkey = useCallback(
    (name: string) => getHotkeyGlobal(name) ?? null,
    [],
  );

  const setHotkeysEnabled = useCallback(
    (enabled: boolean, exclude?: string[]) => {
      state.chart?.setHotkey(
        exclude ? { enabled, exclude } : { enabled },
      );
    },
    [state.chart],
  );

  const getHotkeysConfig = useCallback(
    () => state.chart?.getHotkey() ?? null,
    [state.chart],
  );

  return {
    registerHotkey,
    getHotkey,
    supportedHotkeys,
    setHotkeysEnabled,
    getHotkeysConfig,
  };
}
