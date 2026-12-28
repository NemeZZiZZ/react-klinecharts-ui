import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  useKlinechartsUIDispatch,
  useKlinechartsUIState,
} from "./ChartTerminalContext";
import {
  buildStyles,
  overrideCandleAxis,
  type KlinechartsUISettingsState,
} from "./settings";
import type { SharedState } from "./types";

/**
 * Applies the shared settings to the chart, persists them and reports changes.
 * Rendered once by the provider, so the work happens once per change no matter
 * how many components call `useKlinechartsUISettings`, and also when none does.
 */
export function SettingsOwner(): null {
  const state = useKlinechartsUIState("chart", "theme");
  const { onSettingsChange } = useKlinechartsUIDispatch();
  const { storage, settingsStore } = useKlinechartsUIDispatch();
  const store = settingsStore as unknown as SharedState<
    KlinechartsUISettingsState | null
  >;
  // null: nothing was stored and no consumer asked for settings yet.
  const settings = useSyncExternalStore(store.subscribe, store.get, store.get);

  const lastNotifiedRef = useRef<string | null>(null);
  // Values read from storage must not be written straight back.
  const lastPersistedRef = useRef<string | null>(
    settings === null ? null : JSON.stringify(settings),
  );

  // Consumer notification. The callback is read through a ref so an inline
  // (unstable) `onSettingsChange` prop does not re-fire on every render — the
  // old version had the callback in its dep array and spammed the consumer.
  const onSettingsChangeRef = useRef(onSettingsChange);
  useEffect(() => {
    onSettingsChangeRef.current = onSettingsChange;
  });
  useEffect(() => {
    if (settings === null) return;
    const json = JSON.stringify(settings);
    if (lastNotifiedRef.current === null) {
      // The first snapshot (stored values or defaults) is not a user change.
      lastNotifiedRef.current = json;
      return;
    }
    if (lastNotifiedRef.current === json) return;
    lastNotifiedRef.current = json;
    onSettingsChangeRef.current?.({ ...settings });
  }, [settings]);

  // Write the settings slice back through the storage adapter whenever it
  // changes. Content-compared, so hydrating from storage does not immediately
  // write the same value back. Guarded by the resolved storage config.
  useEffect(() => {
    if (!storage || !storage.persists("settings")) return;
    if (settings === null) return;
    const json = JSON.stringify(settings);
    if (lastPersistedRef.current === json) return;
    lastPersistedRef.current = json;
    try {
      storage.adapter.setItem(storage.key("settings"), json);
    } catch {
      // adapter failure is non-fatal
    }
  }, [settings, storage]);

  // Single owner of the chart's style state. Re-applies whenever the chart
  // instance, the theme OR the settings change — the old one-shot
  // `appliedChartRef` guard left the chart at stale styles in three cases:
  // (a) settings changed after the first apply (no re-apply at all),
  // (b) a theme toggle: setTheme merges the full built-in preset over the
  //     current styles, permanently clobbering custom colors — settings are
  //     the persisted source of truth, so they re-apply ON TOP of the new
  //     theme preset, and
  // (c) a late-mounted first consumer whose bootstrap ran with pre-hydration
  //     defaults.
  const settingsJson = JSON.stringify(settings);
  const lastAppliedRef = useRef<{
    chart: unknown;
    theme: string;
    json: string;
  } | null>(null);
  useEffect(() => {
    const chart = state.chart;
    if (!chart || settings === null) return;
    const prev = lastAppliedRef.current;
    const themeChanged = !prev || prev.chart !== chart || prev.theme !== state.theme;
    const settingsChanged = !prev || prev.json !== settingsJson;
    if (!themeChanged && !settingsChanged) return;
    lastAppliedRef.current = { chart, theme: state.theme, json: settingsJson };

    // Rebase the preset only on theme change / fresh chart: re-applying the
    // theme on every settings change would clobber unrelated `styles`-prop
    // customizations the provider applies on its own effect.
    if (themeChanged) {
      chart.setStyles(state.theme);
    }
    // Everything expressible as styles, in one call.
    chart.setStyles(buildStyles(settings));

    // Sync axis settings via overrideYAxis (klinecharts v10: setPaneOptions no
    // longer handles axis configuration).
    const needsAxisOverride =
      settings.reverseCoordinate ||
      settings.priceAxisType !== "normal" ||
      settings.yAxisPosition !== "right" ||
      settings.yAxisInside;
    if (needsAxisOverride) {
      overrideCandleAxis(chart, {
        ...(settings.priceAxisType !== "normal" && { name: settings.priceAxisType }),
        ...(settings.reverseCoordinate && { reverse: true }),
        ...(settings.yAxisPosition !== "right" && { position: settings.yAxisPosition }),
        ...(settings.yAxisInside && { inside: true }),
      });
    }
    // settingsJson covers `settings`; buildStyles(settings) is derived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.chart, state.theme, settingsJson]);

  return null;
}
