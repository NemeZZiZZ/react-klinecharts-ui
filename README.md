# react-klinecharts-ui — Library Reference

**react-klinecharts-ui** is a headless React library for building financial trading terminals on top of [klinecharts](https://github.com/liihuu/KLineChart). It provides a state provider, a set of hooks, and overlay templates. No UI components are included — use any UI framework you prefer.

**[Live Demo](https://nemezzizz.github.io/tradedash/)** · **[Examples](https://nemezzizz.github.io/react-klinecharts-ui/examples/)**

### Acknowledgments

Many features in this library — including 11 TradingView-style indicators, 9 drawing overlays, the TA math library, undo/redo, layout manager, and script editor — were ported from the [QUANTIX Extended Edition](https://github.com/dsavenk0/KLineChart-Pro) fork of KLineChart-Pro by [@dsavenk0](https://github.com/dsavenk0). The original fork implements these as a tightly-coupled Vue 3 application; this library re-implements them as headless React hooks following the composable, framework-agnostic architecture.

---

## Table of Contents

1. [Installation](#installation)
2. [Concept](#concept)
3. [KlinechartsUIProvider](#klinechartsui-provider)
4. [Types](#types)
   - [Datafeed](#datafeed)
   - [PartialSymbolInfo](#partialsymbolinfo)
   - [KlinechartsUIState](#klinechartsuistate)
   - [KlinechartsUIAction](#klinechartsuiaction)
5. [Hooks](#hooks)
   - [useKlinechartsUI](#useklinechartsui)
   - [useKlinechartsUITheme](#useklinechartsui-theme)
   - [useKlinechartsUILoading](#useklinechartsui-loading)
   - [usePeriods](#useperiods)
   - [useTimezone](#usetimezone)
   - [useSymbolSearch](#usesymbolsearch)
   - [useIndicators](#useindicators)
   - [useDrawingTools](#usedrawingtools)
   - [useKlinechartsUISettings](#useklinechartsuisettings)
   - [useScreenshot](#usescreenshot)
   - [useFullscreen](#usefullscreen)
   - [useOrderLines](#useorderlines)
   - [useUndoRedo](#useundoredo)
   - [useLayoutManager](#uselayoutmanager)
   - [useScriptEditor](#usescripteditor)
   - [useWatchlist](#usewatchlist)
   - [useCompare](#usecompare)
   - [useMeasure](#usemeasure)
   - [useAnnotations](#useannotations)
   - [useReplay](#usereplay)
   - [useAlerts](#usealerts)
   - [useCrosshair](#usecrosshair)
   - [useDataExport](#usedataexport)
   - [useHotkeys](#usehotkeys)
   - [useChartAxes](#usechartaxes)
6. [Utilities](#utilities)
   - [createDataLoader](#createdataloader)
   - [TA (Technical Analysis)](#ta-technical-analysis)
7. [Data & Constants](#data--constants)
8. [Custom Indicator Templates](#custom-indicator-templates)
9. [Drawing Overlays](#drawing-overlays)
10. [Extensions](#extensions)
11. [State Callbacks](#state-callbacks)
12. [Backend Signals & Notifications](#backend-signals--notifications)
13. [Full Export List](#full-export-list)

---

## Installation

```bash
npm install react-klinecharts-ui klinecharts react-klinecharts
# or with pnpm
pnpm add react-klinecharts-ui klinecharts react-klinecharts
# or with yarn
yarn add react-klinecharts-ui klinecharts react-klinecharts
```

> **Why three packages?** `react-klinecharts-ui` is headless — it owns state
> and drives a klinecharts `Chart` instance, but does not render the canvas.
> `klinecharts` is the charting core, and `react-klinecharts` provides the
> `<KLineChart>` React renderer used by the `ChartCanvas` wrapper
> (`react-klinecharts-ui/chart`). Both are peer dependencies — npm 7+ and pnpm
> install them automatically. Building a fully custom renderer with
> `klinecharts.init()`? The headless core never imports `react-klinecharts` —
> see [Renderer-agnostic](#renderer-agnostic).

Requirements: React 18+, `klinecharts` 10.0.3+, `react-klinecharts` 1.0+ (only
for `ChartCanvas`), Node 18+ for your build tooling.

### Next.js and server rendering

The package is **client-only**: `klinecharts` reads `window` as soon as it is
imported, so importing this library on a server throws
`ReferenceError: window is not defined`. There is no server entry point.

In Next.js load the component that uses the library with `ssr: false`. That
option works only inside a Client Component, and a `"use client"` directive
alone is not enough, because client components are still rendered on the server:

```tsx
// app/chart/ChartLoader.tsx
"use client";

import dynamic from "next/dynamic";

const TradingChart = dynamic(() => import("./TradingChart"), { ssr: false });

export default function ChartLoader() {
  return <TradingChart />;
}
```

```tsx
// app/chart/TradingChart.tsx: the only file that imports the library
import { KlinechartsUIProvider } from "react-klinecharts-ui";
import { ChartCanvas } from "react-klinecharts-ui/chart";
import { datafeed } from "./datafeed";

export default function TradingChart() {
  return (
    <KlinechartsUIProvider datafeed={datafeed} defaultSymbol={{ ticker: "BTCUSDT" }}>
      <ChartCanvas style={{ height: 500 }} />
    </KlinechartsUIProvider>
  );
}
```

Render `<ChartLoader />` from any page.

---

## Concept

The library follows a **headless** pattern — all UI is written by the consumer. The library is responsible for:

- **State management** — current symbol, period, theme, indicators, timezone, screenshots
- **Datafeed integration** — abstract interface for loading historical data and subscribing to real-time updates
- **klinecharts overlay management** — indicators, drawing tools, order lines
- **Utilities** — `createDataLoader`, overlay templates

All hooks must be called inside `<KlinechartsUIProvider>`.

### Renderer-agnostic

`react-klinecharts-ui` is **headless** — it owns state (symbol, period, indicators, alerts, replay, …) and drives a klinecharts `Chart` instance, but it does **not** render the canvas. The only bridge between a renderer and the provider is a single dispatch:

```ts
dispatch({ type: "SET_CHART", chart });
```

Once the chart instance is registered, every hook (`useIndicators`, `useAlerts`, `useReplay`, …) reads and mutates it via `state.chart.*`. You can initialise that instance **three ways**:

**1. `ChartCanvas` (fastest)** — the thin wrapper shipped at `react-klinecharts-ui/chart` wires the `<KLineChart>` renderer, builds the data loader, forwards symbol/period/theme from provider state, and dispatches `SET_CHART` for you. It accepts a `ref` to the `Chart` instance:

```tsx
import { useRef } from "react";
import { KlinechartsUIProvider } from "react-klinecharts-ui";
import { ChartCanvas } from "react-klinecharts-ui/chart";
import type { Chart } from "klinecharts";

const chartRef = useRef<Chart>(null);

<KlinechartsUIProvider datafeed={datafeed} defaultSymbol={symbol} defaultTheme="dark">
  <ChartCanvas ref={chartRef} style={{ height: 500 }} />
</KlinechartsUIProvider>;
```

**2. `<KLineChart>` from `react-klinecharts` directly** — full control over props, at the cost of writing the `onReady` bridge yourself:

```tsx
import { useMemo } from "react";
import { KLineChart } from "react-klinecharts";
import { useKlinechartsUI, createDataLoader } from "react-klinecharts-ui";

function ChartView() {
  const { state, dispatch, datafeed } = useKlinechartsUI();
  const dataLoader = useMemo(() => createDataLoader(datafeed, dispatch), [datafeed, dispatch]);
  return (
    <KLineChart
      dataLoader={dataLoader}
      symbol={state.symbol ?? undefined}
      period={state.period}
      styles={state.theme}
      onReady={(chart) => dispatch({ type: "SET_CHART", chart })}
    />
  );
}
```

**3. Direct `klinecharts.init()` (no `react-klinecharts` at all)** — for custom lifecycles, or when you want zero extra dependencies:

```tsx
import { useEffect, useRef } from "react";
import { init, dispose } from "klinecharts";
import { useKlinechartsUI, createDataLoader } from "react-klinecharts-ui";

function ChartView() {
  const { state, dispatch, datafeed } = useKlinechartsUI();
  const { chart, symbol, period, theme } = state;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = ref.current!;
    dispatch({ type: "SET_CHART", chart: init(container) }); // the bridge
    return () => {
      dispatch({ type: "SET_CHART", chart: null });
      dispose(container);
    };
  }, [dispatch]);

  // klinecharts loads data once it has a loader, a symbol and a period.
  useEffect(() => {
    chart?.setDataLoader(createDataLoader(datafeed, dispatch));
  }, [chart, datafeed, dispatch]);
  useEffect(() => {
    if (symbol) chart?.setSymbol(symbol);
  }, [chart, symbol]);
  useEffect(() => chart?.setPeriod(period), [chart, period]);
  useEffect(() => chart?.setStyles(theme), [chart, theme]);

  return <div ref={ref} style={{ height: 500 }} />;
}
```

Whatever route you pick, the hooks work the same — they only care about the `Chart` instance in the store.

### Chart sizing

`ChartCanvas` (like `<KLineChart>` and `klinecharts.init()`) renders the chart inside a plain container `<div>` that has **no default size** — klinecharts fills whatever space that div gets. If the div's height resolves to `0`, the canvas is created at zero height and stays blank, without any error. Give the container a height one of three ways:

```tsx
// 1. Inline style (forwarded straight to the container div)
<ChartCanvas style={{ height: 500 }} />

// 2. A className that sets a height (e.g. Tailwind)
<ChartCanvas className="h-[500px]" />

// 3. A parent with a constrained height — the div fills it (100%)
<div style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
  <Toolbar />
  <div style={{ flex: 1, minHeight: 0 }}>
    <ChartCanvas />
  </div>
</div>
```

Common pitfall: `height: 100%` only works when the **parent** already has a definite height. In dock-style layouts (dockview, flex/grid dashboards) make sure every ancestor up to a sized root contributes height — including `min-height: 0` on flex children — or the chain collapses to 0 and the chart renders as an empty stripe. The height must land on the `ChartCanvas` container div itself; `height: 100%` on distant wrappers does nothing if some intermediate element still has `height: auto`.

Late sizing is fine: klinecharts observes the container with a `ResizeObserver`, so a chart that mounts at zero size (hidden tab, panel sized on a later frame) redraws automatically once it gets real dimensions. In development builds `ChartCanvas` logs a console warning if the container still has zero height ~1.5s after mount.

### Persistence

By default, user-facing state (alerts, chart settings, the active indicator
set) lives only in memory and is **lost on page reload**. Pass a `storage`
option to the provider to hydrate it on mount and write it back on every
change. The adapter mirrors the Web Storage API, so `localStorage` works out
of the box:

```tsx
<KlinechartsUIProvider datafeed={datafeed} storage={{}}>
  {/* alerts / settings / indicators now survive refresh */}
</KlinechartsUIProvider>
```

`storage={{}}` uses the defaults: `localStorage` adapter, the `alerts` /
`settings` / `indicators` / `layouts` namespaces, and a `"rkui:"` key prefix. You can
override any of them — e.g. plug in a remote or IndexedDB-backed adapter:

```tsx
import type { StorageAdapter } from "react-klinecharts-ui";

const remoteAdapter: StorageAdapter = {
  getItem: (key) => mySyncCache.get(key) ?? null,
  setItem: (key, value) => {
    mySyncCache.set(key, value);
    flushToServer(key, value); // async, fire-and-forget
  },
  removeItem: (key) => { mySyncCache.delete(key); deleteFromServer(key); },
};

<KlinechartsUIProvider datafeed={datafeed} storage={{ adapter: remoteAdapter }}>
```

**Scope.** The adapter covers the reducer store today: `alerts`, `settings`
(`useKlinechartsUISettings`), `indicators` (the active lists, pane ids,
axis bindings, and visibility), and named chart layouts (`useLayoutManager`,
the `layouts` namespace — layouts saved with 2.0.3 and earlier in raw
`localStorage` keys are migrated automatically on first use). Per-hook
`useState` values — script code (`useScriptEditor`), compared symbols
(`useCompare`), watchlist, annotations — are not yet covered by the adapter
and remain in memory.

The adapter contract is **synchronous** (matching the Web Storage API). For
async backends, keep a synchronous in-memory cache and flush in the
background — the provider reads/writes through `getItem`/`setItem` only.

---

### Workspace & multi-chart

`KlinechartsUIProvider` owns exactly one chart. To render a **grid** of charts
that share crosshair / scroll / zoom / symbol / period, wrap several providers
in a `WorkspaceProvider` and drop a `useChartSync` bridge inside each:

```tsx
import {
  KlinechartsUIProvider,
  WorkspaceProvider,
  useChartSync,
  useWorkspace,
} from "react-klinecharts-ui";

const cells = [
  { id: "a", symbol: { ticker: "BTCUSDT" }, period: { span: 1, type: "minute", label: "1m" } },
  { id: "b", symbol: { ticker: "ETHUSDT" }, period: { span: 1, type: "minute", label: "1m" } },
];

// Rendered inside each KlinechartsUIProvider — registers its chart with the
// workspace and mirrors viewport events to siblings.
function ChartSyncBridge({ cellId }: { cellId: string }) {
  useChartSync({ cellId });
  return null;
}

<WorkspaceProvider defaultCells={cells}>
  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
    {cells.map((c) => (
      <KlinechartsUIProvider key={c.id} datafeed={datafeed} defaultSymbol={c.symbol} defaultPeriod={c.period}>
        <ChartSyncBridge cellId={c.id} />
        <ChartCanvas />
      </KlinechartsUIProvider>
    ))}
  </div>
</WorkspaceProvider>
```

`useChartSync` mirrors crosshair / scroll / zoom between the registered charts
using only the **public** klinecharts API (`executeAction`,
`convertFromPixel` / `convertToPixel`, `scrollToTimestamp`, `setBarSpace`) — no
internal `_chartStore`. A re-entrancy guard prevents feedback loops.
Per-channel sync can be disabled via the `sync` prop (`{ scroll: false }`).
`symbol` / `period` gate each cell's *outward* report into the workspace
cells list (`useWorkspace().state.cells`) — linking symbols/periods *across*
cells remains the consumer's job (read the cells list and dispatch
`SET_SYMBOL`/`SET_PERIOD` into the per-cell provider).

Both X-axis channels are mirrored through **time**, not through pixels: the
source converts its pixel (or bar index) to a timestamp and every sibling maps
that timestamp back onto its own scale. That is what keeps four charts on the
same moment even when they differ in scroll position, zoom, timeframe or
symbol — forwarding the raw crosshair `x` would mirror a screen offset and
land each chart on a different bar.

> **Scope of this foundation.** Each cell keeps its own alerts, replay, and
> drawings (per-provider). Hoisting shared alerts/replay/drawings to the
> workspace level, plus tabbed layouts and server-persisted workspaces, is
> planned. Read the
> [multi-chart example](https://nemezzizz.github.io/react-klinecharts-ui/examples/multi-chart/)
> for a runnable 2×2 grid.

---

## KlinechartsUIProvider

The root provider. Wraps the application and supplies the context.

```tsx
import { KlinechartsUIProvider } from "react-klinecharts-ui";

<KlinechartsUIProvider
  datafeed={myDatafeed}
  defaultSymbol={{ ticker: "BTCUSDT", pricePrecision: 2 }}
  defaultTheme="dark"
  overlays={[orderLine]}
  onSymbolChange={(symbol) => saveToStorage("symbol", symbol)}
>
  <App />
</KlinechartsUIProvider>;
```

### Props

| Prop                     | Type                                           | Default            | Description                                                      |
| ------------------------ | ---------------------------------------------- | ------------------ | ---------------------------------------------------------------- |
| `datafeed`               | `Datafeed`                                     | —                  | **Required.** Datafeed interface implementation                  |
| `defaultSymbol`          | `PartialSymbolInfo`                            | `null`             | Initial trading instrument                                       |
| `defaultPeriod`          | `TerminalPeriod`                               | First in `periods` | Initial timeframe                                                |
| `defaultTheme`           | `string`                                       | `"light"`          | Initial theme (`"light"` or `"dark"`)                            |
| `defaultTimezone`        | `string`                                       | `"Asia/Shanghai"`  | Initial timezone (IANA)                                          |
| `defaultMainIndicators`  | `string[]`                                     | `["MA"]`           | Indicators on the main chart at startup                          |
| `defaultSubIndicators`   | `string[]`                                     | `["VOL"]`          | Indicators on sub-panels at startup                              |
| `defaultLocale`          | `string`                                       | `"en-US"`          | Locale passed to klinecharts                                     |
| `periods`                | `TerminalPeriod[]`                             | `DEFAULT_PERIODS`  | List of available timeframes                                     |
| `styles`                 | `DeepPartial<Styles>`                          | —                  | Custom klinecharts styles (applied when the chart is ready)      |
| `registerExtensions`     | `boolean`                                      | `true`             | Whether to register built-in drawing overlays                    |
| `overlays`               | `OverlayTemplate[]`                            | —                  | Additional overlay templates (e.g. `orderLine`, custom overlays) |
| `onStateChange`          | `(action, nextState, prevState) => void`       | —                  | Called synchronously on every dispatched action                  |
| `onSymbolChange`         | `(symbol) => void`                             | —                  | Called when the symbol changes                                   |
| `onPeriodChange`         | `(period) => void`                             | —                  | Called when the period changes                                   |
| `onThemeChange`          | `(theme) => void`                              | —                  | Called when the theme changes                                    |
| `onTimezoneChange`       | `(timezone) => void`                           | —                  | Called when the timezone changes                                 |
| `onMainIndicatorsChange` | `(indicators: string[]) => void`               | —                  | Called when main indicators change                               |
| `onSubIndicatorsChange`  | `(indicators: Record<string, string>) => void` | —                  | Called when sub-indicators change                                |
| `onSettingsChange`       | `(settings: Record<string, unknown>) => void`  | —                  | Called when settings change via `useKlinechartsUISettings`       |

### Overlay registration

The provider registers overlays once on mount via `useRef` — passing an inline array is safe and does not cause re-registration:

```tsx
// Safe — does not re-register on every render
<KlinechartsUIProvider overlays={[orderLine, myCustomOverlay]}>
```

---

## Types

### Datafeed

Data interface implemented by the consumer.

```typescript
interface Datafeed {
  /**
   * Search symbols by a query string. Optional — when omitted,
   * useSymbolSearch simply returns no results.
   * signal — AbortSignal to cancel the request when a newer query is typed.
   */
  searchSymbols?(
    search: string,
    signal?: AbortSignal,
  ): Promise<PartialSymbolInfo[]>;

  /**
   * Load historical bars.
   * from/to — timestamps in milliseconds.
   * When from=0, load the most recent available data.
   */
  getHistoryKLineData(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    from: number,
    to: number,
  ): Promise<KLineData[]>;

  /**
   * Subscribe to real-time updates.
   * callback is called for every new bar.
   */
  subscribe(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    callback: (data: KLineData) => void,
  ): void;

  /**
   * Unsubscribe from real-time updates. `callback` is the function that was
   * passed to `subscribe`: the chart and the watchlist can follow the same
   * symbol and period, so drop only this callback and close the stream when
   * none are left.
   */
  unsubscribe(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    callback?: (data: KLineData) => void,
  ): void;
}
```

### PartialSymbolInfo

Minimal description of a trading instrument.

```typescript
interface PartialSymbolInfo {
  ticker: string; // e.g. "BTCUSDT", "AAPL", "EUR/USD"
  pricePrecision?: number; // Decimal places for price display
  volumePrecision?: number; // Decimal places for volume display
  [key: string]: unknown; // Any additional fields
}
```

**Price precision auto-detection.** When a symbol carries no explicit
`pricePrecision`, the terminal inspects the bars returned by the first
`getHistoryKLineData` load and, for sub-cent price scales (e.g. PEPE at
`0.000005` with `1e-8` ticks), fills the precision in automatically (up to 12
decimal places). Without this, klinecharts falls back to its default of 2
decimals, clamping the Y axis to a `0.01` minimum span — sub-cent candles
squash into a flat line and every axis label reads `0.00`. Data implying the
default scale never triggers a refresh, and an explicit `pricePrecision`
always wins over the detected value.

### KlinechartsUIState

Complete provider state. Accessible via `useKlinechartsUI().state`.

```typescript
interface KlinechartsUIState {
  chart: Chart | null; // klinecharts Chart instance (null before onReady)
  datafeed: Datafeed; // The datafeed passed to the provider
  symbol: PartialSymbolInfo | null; // Current symbol
  period: TerminalPeriod; // Current timeframe
  theme: string; // Current theme: "light" | "dark"
  timezone: string; // Current timezone (IANA)
  isLoading: boolean; // true while data is loading
  locale: string; // klinecharts locale ("en-US")
  periods: TerminalPeriod[]; // List of available timeframes
  mainIndicators: string[]; // Active main chart indicators
  subIndicators: Record<string, string>; // Active sub-indicators: { name → paneId }
  indicatorAxes: Record<string, string>; // Custom Y-axis bindings: { indicatorId → yAxisId }
  indicatorVisibility: Record<string, boolean>; // Visibility overrides: { indicatorId → false } (sparse)
  alerts: Alert[]; // Price alerts (useAlerts) — shared across all consumers
  measure: MeasureState; // Measure-tool state (useMeasure): { isActive, fromPoint, result }
  replay: ReplayState; // Replay control state (useReplay): { isReplaying, isPaused, speed, barIndex, totalBars }
  styles: DeepPartial<Styles> | undefined; // Custom klinecharts styles
  screenshotUrl: string | null; // URL of the last screenshot
}
```

### KlinechartsUIAction

Union type of all possible actions for `dispatch`.

```typescript
type KlinechartsUIAction =
  | { type: "SET_CHART"; chart: Chart }
  | { type: "SET_SYMBOL"; symbol: PartialSymbolInfo }
  | { type: "SET_PERIOD"; period: TerminalPeriod }
  | { type: "SET_THEME"; theme: string }
  | { type: "SET_TIMEZONE"; timezone: string }
  | { type: "SET_LOADING"; isLoading: boolean }
  | { type: "SET_MAIN_INDICATORS"; indicators: string[] }
  | { type: "SET_SUB_INDICATORS"; indicators: Record<string, string> }
  | { type: "SET_INDICATOR_AXES"; axes: Record<string, string> }
  | { type: "SET_INDICATOR_VISIBILITY"; visibility: Record<string, boolean> }
  | { type: "SET_INDICATOR_PARAMS"; id: string; params?: number[] }
  | { type: "SET_ALERTS"; alerts: Alert[] }
  | { type: "ASSIGN_ALERT"; id: string; binding: Pick<Alert, "symbol" | "period" | "createdAt"> }
  | { type: "SET_MEASURE"; measure: Partial<MeasureState> }
  | { type: "SET_REPLAY"; replay: Partial<ReplayState> }
  | { type: "SET_STYLES"; styles: DeepPartial<Styles> | undefined }
  | { type: "SET_LOCALE"; locale: string }
  | { type: "SET_SCREENSHOT_URL"; url: string | null };
```

---

## Hooks

### useKlinechartsUI

The primary hook — returns the full context: state, dispatch, datafeed, and fullscreen ref.

```typescript
const { state, dispatch, datafeed, onSettingsChange, fullscreenContainerRef } =
  useKlinechartsUI();
```

Return value:

```typescript
interface KlinechartsUIContextValue {
  state: KlinechartsUIState;
  dispatch: Dispatch<KlinechartsUIAction>; // enhancedDispatch with synchronous callbacks
  datafeed: Datafeed;
  onSettingsChange?: (settings: Record<string, unknown>) => void;
  fullscreenContainerRef: RefObject<HTMLElement | null>;
}
```

> **Note:** `dispatch` is `enhancedDispatch`. It synchronously computes the new state by calling the pure reducer directly and immediately invokes `onStateChange` / individual callbacks — without waiting for a React re-render.

---

### useKlinechartsUITheme

Manage the chart theme.

```typescript
const { theme, setTheme, toggleTheme } = useKlinechartsUITheme();
```

| Field         | Type                      | Description                           |
| ------------- | ------------------------- | ------------------------------------- |
| `theme`       | `string`                  | Current theme: `"light"` or `"dark"`  |
| `setTheme`    | `(theme: string) => void` | Set a specific theme                  |
| `toggleTheme` | `() => void`              | Toggle between `"light"` and `"dark"` |

```tsx
const { theme, toggleTheme } = useKlinechartsUITheme();

<button onClick={toggleTheme}>
  {theme === "dark" ? <SunIcon /> : <MoonIcon />}
</button>;
```

---

### useKlinechartsUILoading

Loading state of chart data.

```typescript
const { isLoading } = useKlinechartsUILoading();
```

| Field       | Type      | Description                                      |
| ----------- | --------- | ------------------------------------------------ |
| `isLoading` | `boolean` | `true` while `createDataLoader` is fetching bars |

```tsx
const { isLoading } = useKlinechartsUILoading();

{
  isLoading && <div className="spinner" />;
}
```

---

### usePeriods

Manage timeframes.

```typescript
const { periods, activePeriod, setPeriod } = usePeriods();
```

| Field          | Type                               | Description                       |
| -------------- | ---------------------------------- | --------------------------------- |
| `periods`      | `TerminalPeriod[]`                 | Full list of available timeframes |
| `activePeriod` | `TerminalPeriod`                   | Currently selected timeframe      |
| `setPeriod`    | `(period: TerminalPeriod) => void` | Change the timeframe              |

`TerminalPeriod` extends `KlinechartsPeriod` with a `label: string` field.

**Default timeframes:** 1m, 5m, 15m, 1H, 2H, 4H, D, W, M, Y

```tsx
const { periods, activePeriod, setPeriod } = usePeriods();

<div className="flex gap-1">
  {periods.map((p) => (
    <button
      key={p.label}
      onClick={() => setPeriod(p)}
      className={activePeriod.label === p.label ? "active" : ""}
    >
      {p.label}
    </button>
  ))}
</div>;
```

---

### useTimezone

Manage the chart timezone.

```typescript
const { timezones, activeTimezone, setTimezone } = useTimezone();
```

| Field            | Type                         | Description                               |
| ---------------- | ---------------------------- | ---------------------------------------- |
| `timezones`      | `TimezoneItem[]`             | Timezones with their current UTC offsets |
| `activeTimezone` | `string`                     | Current IANA timezone key                |
| `setTimezone`    | `(timezone: string) => void` | Change the timezone                      |

```typescript
interface TimezoneItem {
  key: string; // IANA: "Europe/London", "America/New_York", "UTC"
  localeKey: string; // Short name: "london", "new_york", "utc"
  offset: string; // Current UTC offset: "UTC+2", "UTC-8", "UTC+5:30"
}
```

Each `offset` is resolved once, when the provider mounts, from the zone's own DST rules through `Intl` — no hardcoded table — so `Europe/Berlin` reads `UTC+1` in winter and `UTC+2` in summer. The list is referentially stable between renders, so it is safe in dependency arrays.

**Available timezones:**
`UTC`, `Pacific/Honolulu`, `America/Juneau`, `America/Los_Angeles`, `America/Chicago`, `America/Toronto`, `America/Sao_Paulo`, `Europe/London`, `Europe/Berlin`, `Asia/Bahrain`, `Asia/Dubai`, `Asia/Ashkhabad`, `Asia/Almaty`, `Asia/Bangkok`, `Asia/Shanghai`, `Asia/Tokyo`, `Australia/Sydney`, `Pacific/Norfolk`

```tsx
const { timezones, activeTimezone, setTimezone } = useTimezone();

<select value={activeTimezone} onChange={(e) => setTimezone(e.target.value)}>
  {timezones.map((tz) => (
    <option key={tz.key} value={tz.key}>
      {tz.key} ({tz.offset})
    </option>
  ))}
</select>;
```

---

### useSymbolSearch

Search and select a trading instrument.

```typescript
const {
  query,
  results,
  isSearching,
  activeSymbol,
  setQuery,
  selectSymbol,
  clearResults,
} = useSymbolSearch(debounceMs);
```

| Parameter    | Type     | Default | Description                                   |
| ------------ | -------- | ------- | --------------------------------------------- |
| `debounceMs` | `number` | `300`   | Delay before calling `datafeed.searchSymbols` |

| Field          | Type                                  | Description                                   |
| -------------- | ------------------------------------- | --------------------------------------------- |
| `query`        | `string`                              | Current search query                          |
| `results`      | `PartialSymbolInfo[]`                 | Results from the last search                  |
| `isSearching`  | `boolean`                             | `true` while the request is in flight         |
| `activeSymbol` | `PartialSymbolInfo \| null`           | Currently selected symbol from `state.symbol` |
| `setQuery`     | `(q: string) => void`                 | Update the query (triggers debounced search)  |
| `selectSymbol` | `(symbol: PartialSymbolInfo) => void` | Select a symbol — dispatches `SET_SYMBOL`     |
| `clearResults` | `() => void`                          | Clear search results                          |

The hook automatically cancels in-flight requests via `AbortController` on every new keystroke and on unmount. If your datafeed does not implement the optional `searchSymbols` method, the search resolves to an empty result list.

```tsx
const { query, results, isSearching, selectSymbol, setQuery } =
  useSymbolSearch(300);

<input
  value={query}
  onChange={(e) => setQuery(e.target.value)}
  placeholder="Search..."
/>;
{
  isSearching && <Spinner />;
}
{
  results.map((sym) => (
    <button key={sym.ticker} onClick={() => selectSymbol(sym)}>
      {sym.ticker}
    </button>
  ));
}
```

---

### useIndicators

Full indicator management: add/remove, visibility, parameters, move between panes.

```typescript
const {
  mainIndicators,
  subIndicators,
  activeMainIndicators,
  activeSubIndicators,
  availableMainIndicators,
  availableSubIndicators,
  addMainIndicator,
  removeMainIndicator,
  addSubIndicator,
  removeSubIndicator,
  toggleMainIndicator,
  toggleSubIndicator,
  moveToMain,
  moveToSub,
  setIndicatorVisible,
  isIndicatorVisible,
  updateIndicatorParams,
  getIndicatorParams,
  isMainIndicatorActive,
  isSubIndicatorActive,
  indicatorAxes,
  getIndicatorAxis,
  indicatorVisibility,
  bindIndicatorToNewAxis,
} = useIndicators();
```

#### Fields

| Field                     | Type                     | Description                                |
| ------------------------- | ------------------------ | ------------------------------------------ |
| `mainIndicators`          | `IndicatorInfo[]`        | All main indicators with `isActive` + `visible` flags |
| `subIndicators`           | `IndicatorInfo[]`        | All sub-indicators with `isActive` + `visible` flags  |
| `activeMainIndicators`    | `string[]`               | Active main indicator names only           |
| `activeSubIndicators`     | `Record<string, string>` | Active sub-indicators: `{ name → paneId }` |
| `availableMainIndicators` | `string[]`               | Full list from `MAIN_INDICATORS`           |
| `availableSubIndicators`  | `string[]`               | Full list from `SUB_INDICATORS`            |
| `indicatorAxes`           | `Record<string, string>` | Custom Y-axis bindings: `{ indicatorId → yAxisId }` |
| `indicatorVisibility`     | `Record<string, boolean>`| Visibility overrides: `{ indicatorId → false }` (sparse — only hidden indicators; absent means visible) |

```typescript
interface IndicatorInfo {
  name: string; // "MA", "MACD", "RSI", etc.
  isActive: boolean; // Whether it is currently on the chart
  visible: boolean; // Whether it is currently shown (vs hidden); true when inactive
}
```

#### Methods

| Method                                        | Description                                                   |
| --------------------------------------------- | ------------------------------------------------------------- |
| `addMainIndicator(name, options?)`            | Creates the indicator on `candle_pane` with id `main_${name}`. Pass `{ yAxis }` to bind it to a secondary axis (see below) |
| `removeMainIndicator(name)`                   | Removes the indicator and updates state                       |
| `addSubIndicator(name, options?)`             | Creates the indicator on a new sub-pane with id `sub_${name}`. Also accepts `{ yAxis }` |
| `removeSubIndicator(name)`                    | Removes the sub-indicator and its pane                        |
| `toggleMainIndicator(name)`                   | `add` if inactive, `remove` if active                         |
| `toggleSubIndicator(name)`                    | Same for sub-indicators                                       |
| `moveToMain(name)`                            | Moves from sub-pane to `candle_pane`                          |
| `moveToSub(name)`                             | Moves from `candle_pane` to a new sub-pane                    |
| `setIndicatorVisible(name, isMain, visible)`  | Show/hide indicator via `chart.overrideIndicator`; mirrors the flag into `indicatorVisibility` |
| `isIndicatorVisible(name, isMain)`            | Reactive read counterpart to `setIndicatorVisible`; returns `true` for the default/inactive state |
| `updateIndicatorParams(name, paneId, params)` | Update `calcParams` via `chart.overrideIndicator`             |
| `getIndicatorParams(name)`                    | Returns `[{ label, defaultValue }]` or `[]` if no parameters  |
| `isMainIndicatorActive(name)`                 | Quick active check                                            |
| `isSubIndicatorActive(name)`                  | Quick active check                                            |
| `collapseSubIndicator(name)`                  | Collapse a sub-indicator pane to minimal height (30px)        |
| `expandSubIndicator(name)`                    | Expand a previously collapsed sub-indicator pane              |
| `isSubIndicatorCollapsed(name)`               | Whether the given sub-indicator pane is currently collapsed   |
| `reorderSubIndicator(name, direction)`        | Reorder a sub-indicator pane `"up"` or `"down"`               |
| `getIndicatorAxis(name, isMain)`              | Returns the custom `yAxisId` an indicator is bound to, or `undefined` for the default axis |
| `bindIndicatorToNewAxis(name, isMain, yAxis?)`| Rebinds an existing indicator to a different Y-axis (omit `yAxis` to return it to the default axis) |

#### Secondary Y-axis binding (multiple Y-axes)

klinecharts v10 supports several independent Y-axes on one pane, so an indicator whose value range differs sharply from price (RSI 0–100, volume, …) can get its own scale instead of distorting the shared price axis or being forced into a separate sub-pane.

```typescript
// Add RSI on the main pane, on its own left axis (price scale stays intact)
addMainIndicator("RSI", { yAxis: { id: "rsi_axis", position: "left" } });

// Later: move it back to the shared price axis
bindIndicatorToNewAxis("RSI", true);

// Or move an indicator already on the chart onto a dedicated right axis
bindIndicatorToNewAxis("VOL", true, { id: "vol_axis", position: "right" });
```

`yAxis` is a klinecharts `YAxisOverride`; the key field is **`id`** — indicators sharing the same `id` share one axis. Useful extras: `position` (`"left" | "right"`), `name` (scale type: `"normal" | "percentage" | "log"`), `inside`, and `needWidget` (set `false` for an invisible axis — own scale, no labels).

This binding is a **persistent property, not a one-shot action**. It is tracked in provider state (`indicatorAxes`, keyed by indicator id) and preserved across:

- **undo/redo** — toggling an indicator off and back on (`useUndoRedo`) restores it on the same axis, not the price axis;
- **layout presets** — `useLayoutManager` save/load reproduces each indicator's axis 1:1.

> Note: `bindIndicatorToNewAxis` removes and recreates the indicator (v10 `overrideIndicator` cannot rebind an axis), preserving calc params, styles and visibility. The rebind action itself is not pushed onto the undo stack.

#### Available indicators

**Main chart (`MAIN_INDICATORS`):** MA, EMA, SMA, BOLL, SAR, BBI

**Sub-panes (`SUB_INDICATORS`):** MA, EMA, VOL, MACD, BOLL, KDJ, RSI, BIAS, BRAR, CCI, DMI, CR, PSY, DMA, TRIX, OBV, VR, WR, MTM, EMV, SAR, SMA, ROC, PVT, BBI, AO

**Indicators with configurable parameters:** SMA, BOLL, SAR, BBI, MACD, KDJ, BRAR, CCI, DMI, CR, PSY, DMA, TRIX, OBV, VR, MTM, EMV, ROC, AO and others.

---

### useDrawingTools

Manage drawing tools (chart overlays).

```typescript
const {
  categories,
  activeTool,
  magnetMode,
  isLocked,
  isVisible,
  autoRetrigger,
  overlays,
  selectTool,
  clearActiveTool,
  setMagnetMode,
  toggleLock,
  toggleVisibility,
  removeAllDrawings,
  setAutoRetrigger,
  removeDrawing,
  setDrawingVisible,
  setDrawingLocked,
} = useDrawingTools();
```

| Field/Method             | Type                             | Description                                             |
| ------------------------ | -------------------------------- | ------------------------------------------------------- |
| `categories`             | `DrawingCategoryItem[]`          | Tool categories with nested tools                       |
| `activeTool`             | `string \| null`                 | Name of the last selected tool                          |
| `magnetMode`             | `"normal" \| "weak" \| "strong"` | Snap-to-OHLC mode                                       |
| `isLocked`               | `boolean`                        | Whether all drawings are locked                         |
| `isVisible`              | `boolean`                        | Whether all drawings are visible                        |
| `autoRetrigger`          | `boolean`                        | Re-arm the tool after finishing a shape (default `true`) |
| `overlays`               | `DrawingOverlayInfo[]`           | Reactive list of drawings in the `drawing_tools` group |
| `selectTool(name)`       | —                                | Start drawing via `chart.createOverlay`                 |
| `clearActiveTool()`      | —                                | Deselect the tool and cancel an unfinished drawing      |
| `setMagnetMode(mode)`    | —                                | Change magnet mode for all existing and future drawings |
| `toggleLock()`           | —                                | Toggle lock on all drawings                             |
| `toggleVisibility()`     | —                                | Show/hide all drawings                                  |
| `removeAllDrawings()`    | —                                | Remove all drawings in the `drawing_tools` group        |
| `setAutoRetrigger(enabled)` | —                            | Enable/disable auto re-arming                           |
| `removeDrawing(id)`      | —                                | Remove a single drawing by id                           |
| `setDrawingVisible(id, visible)` | —                        | Show/hide a single drawing                              |
| `setDrawingLocked(id, locked)` | —                          | Lock/unlock a single drawing                            |

```typescript
interface DrawingToolItem {
  name: string; // klinecharts overlay name, e.g. "arrow", "fibonacciLine"
  localeKey: string; // Localization key
}

interface DrawingCategoryItem {
  key: string; // "singleLine" | "moreLine" | "polygon" | "fibonacci" | "wave"
  tools: DrawingToolItem[];
}

interface DrawingOverlayInfo {
  id: string;       // Stable id from klinecharts (chart.getOverlays()[].id)
  name: string;     // Overlay name, e.g. "segment", "fibonacciLine", "arrow"
  paneId: string;   // Pane id where the drawing lives
  locked: boolean;  // Current lock state
  visible: boolean; // Current visibility
}
```

#### Per-drawing management

`overlays` is a **reactive** snapshot of the drawings in the `drawing_tools` group. It updates when a drawing is created (via `selectTool` + finishing a shape on the canvas), removed, or has its `locked`/`visible` properties changed — both through the per-drawing operations above and through the batch operations (`toggleLock`, `toggleVisibility`, `removeAllDrawings`).

Because klinecharts v10 has no overlay change events, the hook also runs a 1s polling fallback so changes made **outside** the hook (e.g. the user pressing <kbd>Delete</kbd> via klinecharts, or undo/redo) are still reflected.

```typescript
// Build an Object Tree panel from `overlays`
const { overlays, removeDrawing, setDrawingVisible, setDrawingLocked } = useDrawingTools();
// overlays.map((o) => (
//   <Row
//     key={o.id}
//     label={drawingLabel(o.name)}   // "segment" -> "segment" locale key
//     visible={o.visible}
//     locked={o.locked}
//     onToggleVis={() => setDrawingVisible(o.id, !o.visible)}
//     onDel={() => removeDrawing(o.id)}
//   />
// ));
```

`drawingLabel(name)` is an exported helper that maps a klinecharts overlay name to its `localeKey` using `DRAWING_CATEGORIES` (falls back to the name itself when the tool is unknown), so consumers don't have to duplicate the category table.

**Categories and tools:**

| Category (`key`) | Tools                                                                                                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `singleLine`     | horizontalStraightLine, horizontalRayLine, horizontalSegment, verticalStraightLine, verticalRayLine, verticalSegment, straightLine, rayLine, segment, arrow, priceLine |
| `moreLine`       | priceChannelLine, parallelStraightLine                                                                                                                                 |
| `polygon`        | circle, rect, parallelogram, triangle                                                                                                                                  |
| `fibonacci`      | fibonacciLine, fibonacciSegment, fibonacciCircle, fibonacciSpiral, fibonacciSpeedResistanceFan, fibonacciExtension, gannBox                                            |
| `wave`           | xabcd, abcd, threeWaves, fiveWaves, eightWaves, anyWaves                                                                                                               |
| `annotation`     | brush                                                                                                                                                                  |

> **Freehand drawing.** The `brush` tool (category `annotation`) is shipped by this library and intentionally replaces klinecharts' built-in continuous-mode brush of the same name: click to start a stroke, move/drag to sketch, click again (or release) to finish. Strokes are simplified (Ramer–Douglas–Peucker) and follow the chart theme color. Requires **klinecharts 10.0.0** (stable) or later to render.

---

### useKlinechartsUISettings

Manage chart appearance: candle type, colors, price marks, axes, grid, crosshair, tooltips.

```typescript
const settings = useKlinechartsUISettings();
```

#### State

| Field                    | Type            | Default          | Description               |
| ------------------------ | --------------- | ---------------- | ------------------------- |
| `candleType`             | `string`         | `"candle_solid"`  | Candle display type           |
| `candleUpColor`          | `string`         | `"#2DC08E"`       | Bullish candle color          |
| `candleDownColor`        | `string`         | `"#F92855"`       | Bearish candle color          |
| `compareRule`            | `CompareRule`    | `"current_open"`  | Baseline rule for compared symbols |
| `showLastPrice`          | `boolean`        | `true`            | Last price mark on Y-axis     |
| `showLastPriceLine`      | `boolean`        | `true`            | Last price horizontal line    |
| `showHighPrice`          | `boolean`        | `true`            | High price mark               |
| `showLowPrice`           | `boolean`        | `true`            | Low price mark                |
| `showIndicatorLastValue` | `boolean`        | `true`            | Indicator last value mark     |
| `priceAxisType`          | `PriceAxisType`  | `"normal"`        | Y-axis scale type             |
| `yAxisPosition`          | `YAxisPosition`  | `"right"`         | Y-axis side (`"left" \| "right"`) |
| `yAxisInside`            | `boolean`        | `false`           | Draw the Y-axis inside the pane |
| `reverseCoordinate`      | `boolean`        | `false`           | Invert Y-axis                 |
| `showTimeAxis`           | `boolean`        | `true`            | Show X-axis                   |
| `showGrid`               | `boolean`        | `true`            | Show grid                     |
| `showCrosshair`          | `boolean`        | `true`            | Show crosshair                |
| `showCandleTooltip`      | `boolean`        | `true`            | OHLCV tooltip                 |
| `showIndicatorTooltip`   | `boolean`        | `true`            | Indicator tooltip             |
| `tooltipShowRule`        | `TooltipShowRule`| `"always"`        | When to show tooltips         |

**Candle types:** `candle_solid`, `candle_stroke`, `candle_up_stroke`, `candle_down_stroke`, `ohlc`, `area`

**Price axis types:** `"normal"`, `"percentage"`, `"log"`

#### Extra fields

| Field              | Type                                            | Description                                           |
| ------------------ | ----------------------------------------------- | ----------------------------------------------------- |
| `candleTypes`      | `CandleTypeItem[]`                              | List of `{ key, localeKey }` for rendering a selector |
| `priceAxisTypes`   | `{ key: PriceAxisType; localeKey: string }[]`   | List for rendering a selector                         |
| `yAxisPositions`   | `{ key: YAxisPosition; localeKey: string }[]`   | List for rendering a selector                         |
| `compareRules`     | `{ key: CompareRule; localeKey: string }[]`     | List for rendering a selector                         |
| `tooltipShowRules` | `{ key: TooltipShowRule; localeKey: string }[]` | List for rendering a selector                         |

#### Setters

Each field has a corresponding setter: `setCandleType`, `setCandleUpColor`, `setCandleDownColor`, `setCompareRule`, `setShowLastPrice`, `setShowLastPriceLine`, `setShowHighPrice`, `setShowLowPrice`, `setShowIndicatorLastValue`, `setPriceAxisType`, `setYAxisPosition`, `setYAxisInside`, `setReverseCoordinate`, `setShowTimeAxis`, `setShowGrid`, `setShowCrosshair`, `setShowCandleTooltip`, `setShowIndicatorTooltip`, `setTooltipShowRule`.

All setters immediately apply changes via `chart.setStyles(...)`.

| Method              | Description                                                 |
| ------------------- | ----------------------------------------------------------- |
| `resetToDefaults()` | Reset all settings to defaults via `chart.setStyles(theme)` |

> **Note:** Settings live in a store owned by the provider, so every component calling the hook sees the same values and they survive dialog open/close cycles. The provider applies persisted settings to the chart even when no component calls the hook. Each change triggers the provider's `onSettingsChange` once.

---

### useScreenshot

Capture and download a chart screenshot.

```typescript
const { screenshotUrl, capture, download, clear } = useScreenshot();
```

| Field/Method          | Type                          | Description                                            |
| --------------------- | ----------------------------- | ------------------------------------------------------ |
| `screenshotUrl`       | `string \| null`              | JPEG data URL of the last screenshot                   |
| `capture()`           | `() => void`                  | Capture the current chart state                        |
| `download(filename?)` | `(filename?: string) => void` | Download as a file (default: `"chart-screenshot.jpg"`) |
| `clear()`             | `() => void`                  | Clear `screenshotUrl` from state                       |

Screenshot is created via `chart.getConvertPictureUrl(true, "jpeg", bgColor)`. Background depends on the current theme: `#151517` for dark, `#ffffff` for light. The stored URL is cleared automatically when the chart instance, symbol or period changes (a capture always depicts one concrete chart state).

```tsx
const { screenshotUrl, capture, download, clear } = useScreenshot();

<button onClick={capture}>Capture</button>;
{
  screenshotUrl && (
    <>
      <img src={screenshotUrl} alt="chart" />
      <button onClick={() => download()}>Download</button>
      <button onClick={clear}>Close</button>
    </>
  );
}
```

---

### useFullscreen

Toggle fullscreen mode. Uses `fullscreenContainerRef` from the provider.

```typescript
const { isFullscreen, toggle, enter, exit, containerRef } = useFullscreen();
```

| Field/Method   | Type                             | Description                    |
| -------------- | -------------------------------- | ------------------------------ |
| `isFullscreen` | `boolean`                        | Current fullscreen state       |
| `toggle()`     | `() => void`                     | Toggle                         |
| `enter()`      | `() => void`                     | Enter fullscreen               |
| `exit()`       | `() => void`                     | Exit fullscreen                |
| `containerRef` | `RefObject<HTMLElement \| null>` | The same ref from the provider |

Supports cross-browser vendor prefixes (`webkit`, `ms`).

**Important:** `containerRef` must be assigned to the container element that should occupy the full screen (typically the root layout element):

```tsx
const { containerRef, toggle, isFullscreen } = useFullscreen();

<div ref={containerRef as React.RefObject<HTMLDivElement>}>
  <button onClick={toggle}>{isFullscreen ? "Exit" : "Fullscreen"}</button>
  <ChartView />
</div>;
```

---

### useOrderLines

Create and manage horizontal price level lines (order lines).

> **No setup required.** The `orderLine` overlay is registered automatically by `registerExtensions()` (enabled by default). Passing `overlays={[orderLine]}` to the provider still works and is harmless, but is no longer necessary.

```typescript
const {
  createOrderLine,
  updateOrderLine,
  removeOrderLine,
  removeAllOrderLines,
} = useOrderLines();
```

#### createOrderLine

```typescript
createOrderLine(options: OrderLineOptions): string | null
```

Returns the `id` of the created line, or `null` if the chart is not ready **or an overlay with the requested `id` already exists** (klinecharts silently ignores duplicate-id creation — the hook reports the collision instead of returning a success-looking id for a line that never changed).

```typescript
interface OrderLineOptions extends OrderLineExtendData {
  id?: string; // Auto-generated if omitted
  price: number; // Price level
  draggable?: boolean; // Allow drag to change price. Default: false
  onPriceChange?: (price: number) => void; // Called when drag ends
}
```

All `OrderLineExtendData` fields (see [orderLine extension](#orderline)) are accepted directly — they flow through as overlay `extendData`.

#### updateOrderLine

```typescript
updateOrderLine(id: string, options: Partial<Omit<OrderLineOptions, "id">>): void
```

Updates an existing line. Only pass the fields you want to change.

#### removeOrderLine / removeAllOrderLines

```typescript
removeOrderLine(id: string): void
removeAllOrderLines(): void // Removes all overlays with name="orderLine"
```

```tsx
const { createOrderLine, updateOrderLine, removeOrderLine } = useOrderLines();

const id = createOrderLine({
  price: 45000,
  color: "#ff9900",
  text: "Target",
  line: { style: "dashed" },
  mark: { bg: "#ff9900", color: "#fff" },
  draggable: true,
  onPriceChange: (newPrice) => console.log("Moved to:", newPrice),
});

updateOrderLine(id!, { color: "#00ff00" });
removeOrderLine(id!);
```

---

### useUndoRedo

Undo/redo history for drawing overlays and indicator toggles. Automatically connected to `useDrawingTools` and `useIndicators` via a shared context ref — actions are recorded without manual wiring.

**Keyboard shortcuts:** `Ctrl+Z` (undo), `Ctrl+Y` / `Ctrl+Shift+Z` (redo). Shortcuts are ignored while typing in `input`/`textarea`/`contentEditable` elements. When multiple `useUndoRedo` instances share one provider, only the first mounted instance owns the keyboard shortcuts and the shared listener; ownership moves to the next instance on unmount.

```typescript
import { useUndoRedo } from "react-klinecharts-ui";

const { canUndo, canRedo, undo, redo, pushAction, clear } = useUndoRedo();
```

#### Return type: `UseUndoRedoReturn`

| Property | Type | Description |
|----------|------|-------------|
| `canUndo` | `boolean` | Whether there are actions to undo |
| `canRedo` | `boolean` | Whether there are actions to redo |
| `undo` | `() => void` | Undo the last action |
| `redo` | `() => void` | Redo the last undone action |
| `pushAction` | `(action: UndoRedoAction) => void` | Push a new action onto the undo stack (clears redo) |
| `clear` | `() => void` | Clear all undo/redo history |

#### Action types

| Type | Trigger | Undo behaviour | Redo behaviour |
|------|---------|----------------|----------------|
| `overlay_added` | User completes a drawing | Removes the overlay | Re-creates the overlay |
| `overlays_removed` | `removeAllDrawings()` | Restores all removed overlays | Re-removes them |
| `indicator_toggled` | Add/remove indicator | Reverses the toggle | Re-applies the toggle |

#### Cross-hook communication

`useUndoRedo` registers a `pushAction` callback on `undoRedoListenerRef` (shared via provider context). When `useDrawingTools` finishes a drawing or `useIndicators` toggles an indicator, they call the ref to record the action — no prop drilling required. Multiple instances are safe: the provider keeps an ownership registry, and only the current owner receives recorded actions and keyboard events.

---

### useLayoutManager

Save, load, rename, and delete named chart layouts. Captures indicators, drawings, symbol, and period. Optional auto-save with 5-second debounce. Layouts persist through the provider `storage` adapter when it is configured (the `layouts` namespace; legacy raw-`localStorage` layouts are migrated on first use) and fall back to raw `localStorage` otherwise.

```typescript
import { useLayoutManager } from "react-klinecharts-ui";

const {
  layouts,
  saveLayout,
  loadLayout,
  deleteLayout,
  renameLayout,
  refreshLayouts,
  autoSaveEnabled,
  setAutoSaveEnabled,
} = useLayoutManager();
```

#### Return type: `UseLayoutManagerReturn`

| Property | Type | Description |
|----------|------|-------------|
| `layouts` | `LayoutEntry[]` | List of saved layout entries |
| `saveLayout` | `(name: string) => string \| null` | Save current chart state; returns the layout ID, or `null` when nothing was stored |
| `loadLayout` | `(id: string) => boolean` | Restore a layout: symbol, period, indicators and drawings. Returns `false`, leaving the chart untouched, when the entry is missing or damaged |
| `deleteLayout` | `(id: string) => void` | Delete a layout |
| `renameLayout` | `(id: string, name: string) => boolean` | Rename a layout; returns `false` when the write failed |
| `refreshLayouts` | `() => void` | Refresh the list from the persistence backend |
| `autoSaveEnabled` | `boolean` | Whether auto-save is enabled |
| `setAutoSaveEnabled` | `(enabled: boolean) => void` | Toggle auto-save |

#### LayoutEntry

```typescript
interface LayoutEntry {
  id: string;
  name: string;
  symbol: string;
  period: string;
  timestamp: number;
  lastModified: number;
  autoSave?: boolean; // the slot owned by auto-save
  state: ChartLayoutState;
}
```

#### ChartLayoutState

```typescript
interface ChartLayoutState {
  version: string;
  meta: {
    symbol: string;
    symbolInfo?: PartialSymbolInfo;
    period: string; // period label
    timestamp: number;
    lastModified: number;
  };
  indicators: Array<{
    paneId: string;
    name: string;
    calcParams: any[];
    visible: boolean;
    styles?: any;
    yAxisId?: string;
  }>;
  drawings: Array<{
    name: string;
    points: any[];
    styles?: any;
    extendData?: any;
    lock?: boolean;
    visible?: boolean;
    mode?: string;
    paneId?: string;
  }>;
}
```

---

### useScriptEditor

Pine Script-style custom indicator editor. Users write plain JavaScript function bodies that receive `TA`, `dataList` (array of `KLineData`), and `params` (parsed from a comma-separated string). The script must return an array of objects — one per candle, each key becomes a chart series.

Scripts run in the page through `new Function()`. A few globals (`fetch`,
`XMLHttpRequest`, `WebSocket`, `Worker`, `SharedWorker`, `importScripts`, `self`,
`caches`, `indexedDB`) are shadowed to catch accidental use, but this is **not a
security sandbox**: a script can still reach the page, its storage and the
network. Run only code you or your user trusts, never scripts from other people.

```typescript
import { useScriptEditor } from "react-klinecharts-ui";

const {
  code, setCode,
  scriptName, setScriptName,
  params, setParams,
  placement, setPlacement,
  error, status, isRunning, hasActiveScript,
  runScript, removeScript, resetCode,
  exportScript, importScript,
  defaultScript,
} = useScriptEditor();
```

#### Return type: `UseScriptEditorReturn`

| Property | Type | Description |
|----------|------|-------------|
| `code` | `string` | Current script source code |
| `setCode` | `(code: string) => void` | Update the source code |
| `scriptName` | `string` | Display name of the script |
| `setScriptName` | `(name: string) => void` | Update the name |
| `params` | `string` | Comma-separated numeric params (e.g. `"14, 26, 9"`) |
| `setParams` | `(params: string) => void` | Update params |
| `placement` | `ScriptPlacement` | `"main"` or `"sub"` |
| `setPlacement` | `(p: ScriptPlacement) => void` | Set placement |
| `error` | `string` | Last error message (empty = no error) |
| `status` | `string` | Last status message |
| `isRunning` | `boolean` | Whether the script is currently executing |
| `hasActiveScript` | `boolean` | Whether a script indicator is on the chart |
| `runScript` | `() => void` | Execute the script and register the indicator |
| `removeScript` | `() => void` | Remove the current script indicator from the chart |
| `resetCode` | `() => void` | Reset code to the default template |
| `exportScript` | `() => void` | Download the code as a `.js` file |
| `importScript` | `(file: File) => void` | Load a script from a file |
| `defaultScript` | `string` | The default template code |

#### Example script

```javascript
// Available: TA, dataList, params
const period = params[0] ?? 14;
const closes = dataList.map(d => d.close);
const highs  = dataList.map(d => d.high);
const lows   = dataList.map(d => d.low);

const rsi  = TA.rsi(closes, period);
const boll = TA.bollinger(closes, period, 2);

// Return one object per candle — each key = one line on the chart
return rsi.map((v, i) => ({
  rsi:   v,
  upper: boll.upper[i],
  mid:   boll.mid[i],
  lower: boll.lower[i],
}));
```

---

### useWatchlist

Manage a list of tracked symbols with live price updates from your datafeed.

> **Multi-instance safe.** The list lives in a provider-owned store with one datafeed subscription per ticker, so any number of `useWatchlist()` instances share the same rows and quotes. Subscriptions follow `state.period` — switching the timeframe re-subscribes every ticker (rows are kept).

```typescript
import { useWatchlist } from "react-klinecharts-ui";

const {
  items,
  addSymbol,
  removeSymbol,
  switchSymbol,
  activeSymbol,
} = useWatchlist();
```

#### Return type: `UseWatchlistReturn`

| Property | Type | Description |
|----------|------|-------------|
| `items` | `WatchlistItem[]` | Array of tracked symbols with price data |
| `addSymbol` | `(ticker: string) => void` | Add a symbol to the watchlist |
| `removeSymbol` | `(ticker: string) => void` | Remove a symbol from the watchlist |
| `switchSymbol` | `(ticker: string) => void` | Change the chart to display a symbol |
| `activeSymbol` | `string \| null` | Currently displayed symbol ticker |

#### WatchlistItem

| Property | Type | Description |
|----------|------|-------------|
| `ticker` | `string` | Symbol identifier |
| `lastPrice` | `number \| null` | Last traded price |
| `change` | `number \| null` | Absolute price change |
| `changePercent` | `number \| null` | 24h percentage change |

---

### useCompare

Compare multiple symbols on the same chart with individual colors and visibility toggle.

```typescript
import { useCompare } from "react-klinecharts-ui";

const {
  symbols,
  addSymbol,
  removeSymbol,
  toggleSymbol,
  clearAll,
} = useCompare();
```

#### Return type: `UseCompareReturn`

| Property | Type | Description |
|----------|------|-------------|
| `symbols` | `CompareSymbol[]` | Array of comparison symbols with metadata |
| `addSymbol` | `(ticker: string, color?: string) => Promise<void>` | Add a symbol to compare (optional line color) |
| `removeSymbol` | `(ticker: string) => void` | Remove a comparison symbol |
| `toggleSymbol` | `(ticker: string) => void` | Toggle visibility of a symbol |
| `clearAll` | `() => void` | Remove all comparison symbols |

#### CompareSymbol

| Property | Type | Description |
|----------|------|-------------|
| `ticker` | `string` | Symbol identifier |
| `visible` | `boolean` | Whether the symbol is currently visible on chart |
| `color` | `string` | Hex color code for the symbol's line |

---

### useMeasure

Measure price changes, percentage swings, bar count, and time intervals between two points on the chart.

> **Multi-instance safe.** State lives in the shared provider store (`state.measure`), so calling `useMeasure()` in several components (e.g. a toolbar toggle and a separate result panel) keeps them in sync — no need to hoist a single instance.

```typescript
import { useMeasure } from "react-klinecharts-ui";

const {
  isActive,
  startMeasure,
  cancelMeasure,
  result,
  clearResult,
  fromPoint,
} = useMeasure();
```

#### Return type: `UseMeasureReturn`

| Property | Type | Description |
|----------|------|-------------|
| `isActive` | `boolean` | Whether measurement mode is enabled |
| `startMeasure` | `() => void` | Enter measurement mode (click two points) |
| `cancelMeasure` | `() => void` | Exit measurement mode |
| `result` | `MeasureResult \| null` | Measurement data (null if not measured yet) |
| `clearResult` | `() => void` | Clear the current measurement result |
| `fromPoint` | `MeasurePoint \| null` | The first picked point while measuring (null when inactive) |

#### MeasureResult

| Property | Type | Description |
|----------|------|-------------|
| `priceDiff` | `number` | Absolute price difference |
| `pricePercent` | `number` | Percentage change |
| `bars` | `number` | Number of bars between points |
| `timeDiff` | `number` | Time difference in milliseconds |

---

### useAnnotations

Add text annotations at specific price levels and timestamps with optional colors.

```typescript
import { useAnnotations } from "react-klinecharts-ui";

const {
  annotations,
  addAnnotation,
  removeAnnotation,
  updateAnnotation,
  clearAnnotations,
} = useAnnotations();
```

#### Return type: `UseAnnotationsReturn`

| Property | Type | Description |
|----------|------|-------------|
| `annotations` | `Annotation[]` | Array of all annotations |
| `addAnnotation` | `(text, price, timestamp, color?) => string` | Add annotation; returns ID |
| `removeAnnotation` | `(id: string) => void` | Remove annotation by ID |
| `updateAnnotation` | `(id, updates) => void` | Update text or color |
| `clearAnnotations` | `() => void` | Remove all annotations |

#### Annotation

| Property | Type | Description |
|----------|------|-------------|
| `id` | `string` | Unique identifier |
| `text` | `string` | Annotation text |
| `price` | `number` | Price level |
| `timestamp` | `number` | Candle timestamp |
| `color` | `string \| undefined` | Optional hex color |

---

### useReplay

Replay historical candles at various speeds with play/pause/step controls and progress tracking.

> **Multi-instance safe.** Control state lives in the shared store (`state.replay`) and the playback timer + data buffers are owned by the provider, so there is exactly one replay session no matter how many `useReplay()` instances are mounted — start in one component and step in another, and they drive the same session.

```typescript
import { useReplay } from "react-klinecharts-ui";

const {
  isReplaying,
  isPaused,
  speed,
  barIndex,
  totalBars,
  startReplay,
  stopReplay,
  togglePause,
  stepForward,
  stepBackward,
  seekTo,
  setSpeed,
} = useReplay();

// Opt-in: cap the buffered window for very long histories.
const capped = useReplay({ maxBars: 2000 });
```

#### Return type: `UseReplayReturn`

| Property | Type | Description |
|----------|------|-------------|
| `isReplaying` | `boolean` | Whether a replay session is active |
| `isPaused` | `boolean` | Whether the replay is currently paused |
| `speed` | `ReplaySpeed` | Current playback speed multiplier (`1 \| 2 \| 5 \| 10`) |
| `barIndex` | `number` | Current bar index in the replay |
| `totalBars` | `number` | Total bars in the saved dataset |
| `startReplay` | `() => void` | Start replaying from the beginning |
| `stopReplay` | `() => void` | Stop replay and restore the original data |
| `togglePause` | `() => void` | Toggle play/pause |
| `stepForward` | `() => void` | Advance one bar while paused |
| `stepBackward` | `() => void` | Go back one bar while paused |
| `seekTo` | `(index: number) => void` | Seek to a specific bar index (pauses playback) |
| `setSpeed` | `(speed: ReplaySpeed) => void` | Change the playback speed |

At higher speeds steps are grouped so the chart reloads at most 6 times per second (`MAX_RELOADS_PER_SECOND`) while keeping the same wall-clock pace. The optional `useReplay({ maxBars })` caps how many trailing bars are buffered for the session (uncapped by default); `totalBars` then reflects the capped window.

---

### useAlerts

Client-side price alerts. Draws a **labelled** locked horizontal line (price tag on the Y-axis + a bell-marked caption above the line) on the chart for each alert and polls the latest candle once per second, firing a callback when the price crosses the alert level. Crossing detection uses the previous (final) bar's close as the baseline and counts the forming bar's `high`/`low` as touching the level, so a wick that pierces the level and comes back between two ticks still fires. This is the primary hook for reacting to price events — e.g. forwarding a buy/sell signal to your backend or triggering a push notification (see [Backend Signals & Notifications](#backend-signals--notifications)).

> **Multi-instance safe.** The alert list lives in the shared store (`state.alerts`) and the crossing poller is owned by the provider (one poller, active only while alerts exist), so multiple `useAlerts()` instances share one list. `onAlertTriggered` adds a listener and returns an unsubscribe function; every registered listener is called.

> **Bound to a symbol.** An alert belongs to the symbol that was open when it was created, and an indicator alert also to its period. It is drawn and checked only while the chart shows that symbol (and period), and never during replay. Alerts stored by versions before 3.0 have no `symbol`: they stay in the list but do not fire until you call `assignAlert(id)`, which binds them to the symbol that is open now.

> **No manual overlay registration.** The `alertLine` overlay template the hook draws with is registered automatically (both by `registerExtensions()` and lazily inside `useAlerts` before the first overlay is created) — you don't need to pass it through the provider's `overlays` prop.

```typescript
import { useAlerts } from "react-klinecharts-ui";

const {
  alerts,
  addAlert,
  assignAlert,
  removeAlert,
  clearAlerts,
  onAlertTriggered,
} = useAlerts();

// Default: orange dashed line, bell + price/message caption.
const id = addAlert(65000, "crossing_up", "BTC broke 65k");

// Customize the look via the optional 4th argument (AlertLineExtendData).
addAlert(70000, "crossing_up", "Take profit", {
  color: "#e91e63",
  showBell: true,
});

const off = onAlertTriggered((alert) => {
  console.log("Alert fired:", alert.message, alert.price);
});
// later: off();
```

#### Return type: `UseAlertsReturn`

| Property | Type | Description |
|----------|------|-------------|
| `alerts` | `Alert[]` | Current alerts (active and triggered) |
| `addAlert` | `(price: number, condition: AlertCondition, message?: string, extendData?: AlertLineExtendData, target?: AlertTarget) => string` | Create an alert at a price level; returns its id (returns `""` and creates nothing for a non-finite price). The optional `extendData` customizes the line/label look, `target` watches an indicator figure instead of the price |
| `assignAlert` | `(id: string) => boolean` | Bind an alert to the open symbol (and period, for an indicator target); `false` if the alert or the symbol is unknown |
| `removeAlert` | `(id: string) => void` | Remove a single alert and its chart line |
| `clearAlerts` | `() => void` | Remove all alerts |
| `onAlertTriggered` | `(callback: (alert: Alert) => void) => () => void` | Add a listener called once when an alert's condition is met; returns an unsubscribe |

#### Types

```typescript
type AlertCondition = "crossing_up" | "crossing_down" | "crossing";

interface Alert {
  id: string;
  price: number;
  condition: AlertCondition;
  message?: string;
  triggered: boolean;
  /** Ticker the alert belongs to. Without it the alert never fires. */
  symbol?: string;
  /** Period label; set for indicator targets only. */
  period?: string;
  /** Visual style of the alert line; persisted so it survives undo/redo & layout presets. */
  extendData?: AlertLineExtendData;
  target?: AlertTarget;
  createdAt?: number;
}

interface AlertLineExtendData {
  /** Primary color for the line, the Y-axis mark bg, and label fallback. Default: "#ff9800" */
  color?: string;
  /** Caption above the line. Defaults to `message ?? formatted price` (symbol precision). */
  text?: string;
  /** Line style overrides (style / width / dashedValue). Default: dashed. */
  line?: OrderLineLineStyle;
  /** Y-axis price mark style overrides. */
  mark?: OrderLineMarkStyle;
  /** Caption text style overrides. */
  label?: OrderLineLabelStyle;
  /** Show a 🔔 marker before the caption. Default: true */
  showBell?: boolean;
}
```

The `line` / `mark` / `label` style types are shared with [`useOrderLines`](#useorderlines) (`OrderLineLineStyle`, `OrderLineMarkStyle`, `OrderLineLabelStyle`).

| Condition | Fires when |
|-----------|------------|
| `crossing_up` | Previous (final) bar close `<` price **and** (current close `>=` price **or** forming bar high `>=` price) |
| `crossing_down` | Previous (final) bar close `>` price **and** (current close `<=` price **or** forming bar low `<=` price) |
| `crossing` | Either direction |

> Detection is polled every second from `chart.getDataList()`. An alert fires at most once (its `triggered` flag flips to `true`); recreate it to re-arm.

---

### useCrosshair

Tracks the OHLCV data of the bar currently under the crosshair. Returns `null` when the cursor is off-chart. Updates are throttled with `requestAnimationFrame`, making it suitable for driving a live data panel / legend that follows the cursor.

> Crosshair events carry the raw `{ x, y, paneId }` — klinecharts does not put `kLineData` / `dataIndex` / `timestamp` on them — so the hook resolves the bar itself from the pixel. "Off-chart" is detected with a `mouseleave` listener on the chart container, because klinecharts emits no event when the cursor leaves.

```typescript
import { useCrosshair } from "react-klinecharts-ui";

const { barData } = useCrosshair();

// barData is null until the cursor is over a candle
if (barData) {
  console.log(barData.close, barData.changePercent);
}
```

#### Return type: `UseCrosshairReturn`

| Property | Type | Description |
|----------|------|-------------|
| `barData` | `CrosshairBarData \| null` | OHLCV of the hovered bar, or `null` when off-chart |

#### CrosshairBarData

| Property | Type | Description |
|----------|------|-------------|
| `open` | `number` | Open price |
| `high` | `number` | High price |
| `low` | `number` | Low price |
| `close` | `number` | Close price |
| `volume` | `number` | Volume |
| `timestamp` | `number` | Bar timestamp (ms) |
| `change` | `number` | `close - open`, rounded to the symbol's price precision |
| `changePercent` | `number` | Percent change relative to open, 2 decimals |

---

### useDataExport

Export chart candle data to a downloaded file in CSV or JSON format. Columns: `Date` (ISO), `Open`, `High`, `Low`, `Close`, `Volume`. The file is named `<ticker>_<YYYY-MM-DD>.<format>`.

```typescript
import { useDataExport } from "react-klinecharts-ui";

const { exportAll, exportVisible } = useDataExport();

exportAll("csv");      // every loaded bar
exportVisible("json"); // only the currently visible range
```

#### Return type: `UseDataExportReturn`

| Property | Type | Description |
|----------|------|-------------|
| `exportAll` | `(format: ExportFormat) => void` | Download all loaded candles |
| `exportVisible` | `(format: ExportFormat) => void` | Download only the visible range (falls back to all bars if the range is unavailable) |

```typescript
type ExportFormat = "csv" | "json";
```

> No-op when the chart is not ready or holds no data.

---

### useHotkeys

Keyboard shortcuts (klinecharts v10, requires **klinecharts 10.0.0+**). Register custom hotkeys globally and toggle hotkey handling per chart. The `action` callback receives the chart instance, the keyboard event, the matched key, and the hotkey template.

```typescript
import { useHotkeys } from "react-klinecharts-ui";

const { registerHotkey, setHotkeysEnabled, supportedHotkeys } = useHotkeys();

// Register a custom shortcut — Ctrl/Cmd+L removes all overlays.
registerHotkey({
  name: "remove-all-overlays",
  keys: ["ctrl+l", "meta+l"],
  preventDefault: true,
  action: ({ chart }) => chart.removeOverlay(),
});

// Disable all built-in shortcuts except undo/redo.
setHotkeysEnabled(true, ["undo", "redo"]);
```

#### Return type: `UseHotkeysReturn`

| Property | Type | Description |
|----------|------|-------------|
| `registerHotkey` | `(template: HotkeyTemplate) => void` | Register a custom hotkey globally (idempotent per `name`) |
| `getHotkey` | `(name: string) => HotkeyTemplate \| null` | Look up a registered hotkey by name |
| `supportedHotkeys` | `string[]` | Names of every registered hotkey (built-in + custom) |
| `setHotkeysEnabled` | `(enabled: boolean, exclude?: string[]) => void` | Enable/disable hotkey handling for the chart; optionally exclude names |
| `getHotkeysConfig` | `() => Hotkey \| null` | Current `{ enabled, exclude }` config for the chart |

```typescript
interface HotkeyTemplate {
  name: string;
  keys: string | string[];
  preventDefault?: boolean;
  stopPropagation?: boolean;
  check?: (params: HotkeyActionParams) => boolean;
  action: (params: HotkeyActionParams) => void;
  extendData?: unknown;
}

interface Hotkey {
  enabled: boolean;
  exclude: string[];
}
```

> Custom hotkeys register **globally** (shared by every chart on the page); the enable/exclude switches are per-chart. klinecharts exposes no removal API, so a registered hotkey lives for the page session.

---

### useChartAxes

Override the chart's built-in X (time) and Y (value) axes (klinecharts v10 `overrideXAxis` / `overrideYAxis`), and manage standalone Y axes via the **klinecharts 10.0.0 multi-YAxis API** (`createYAxis` / `removeYAxis` / `getYAxes`). For binding indicators to additional secondary Y-axes declaratively, use [useIndicators](#useindicators) instead.

```typescript
import { useChartAxes } from "react-klinecharts-ui";

const { overrideXAxis, overrideYAxis, createYAxis, removeYAxis, getYAxes } = useChartAxes();

overrideYAxis({ reverse: true });            // flip the price scale
overrideYAxis({ inside: true });             // draw price labels inside the pane
overrideXAxis({ scrollZoomEnabled: false }); // lock time-axis zoom

// klinecharts 10.0.0 multi-YAxis support — add a standalone axis to a pane.
const axisId = createYAxis({ id: "rsi_axis", paneId: "pane_rsi", position: "left" });
getYAxes({ paneId: "pane_rsi" });            // → YAxis[] (filter by id/paneId/name)
removeYAxis({ id: axisId });                  // → boolean (true if removed)
```

#### Return type: `UseChartAxesReturn`

| Property | Type | Description |
|----------|------|-------------|
| `overrideXAxis` | `(override: XAxisOverride) => void` | Override the main X (time) axis (`name`, `scrollZoomEnabled`, `createTicks`) |
| `overrideYAxis` | `(override: YAxisOverride) => void` | Override a Y (value) axis (`reverse`, `inside`, `position`, `scrollZoomEnabled`, `createRange`, `createTicks`, `id`/`paneId` to target one) |
| `createYAxis` | `(yAxis: YAxisOverride) => string \| null` | Create a standalone Y axis on a pane. Idempotent per axis `id`. Returns the axis id, or `null`. **Added in klinecharts 10.0.0.** |
| `removeYAxis` | `(filter: YAxisFilter) => boolean` | Remove Y axes matching the filter (`id` / `paneId` / `name`). Returns `true` if at least one was removed. **Added in klinecharts 10.0.0.** |
| `getYAxes` | `(filter?: YAxisFilter) => YAxis[]` | Read the chart's Y axes, optionally filtered by `id` / `paneId` / `name`. **Added in klinecharts 10.0.0.** |

> klinecharts 10.0.0 (including the stable release) ships `overrideXAxis` / `overrideYAxis` with their parameter types **crossed** in the published typings; this hook shields you behind semantically-correct signatures, so `overrideYAxis` takes `YAxisOverride` and `overrideXAxis` takes `XAxisOverride` as expected.

---

## Utilities

### createDataLoader

Creates a klinecharts `DataLoader` from a `Datafeed` instance.

```typescript
function createDataLoader(
  datafeed: Datafeed,
  dispatch: Dispatch<KlinechartsUIAction>,
): DataLoader;
```

This bridges the `Datafeed` interface to the klinecharts native `DataLoader` format.

**Behavior:**

| klinecharts request type | Action                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `"init"`                 | Loads the latest ~1000 bars (`to=Date.now(), from=0`), saves `oldestTimestamp`, increments `currentGen` |
| `"forward"`              | Loads bars older than `oldestTimestamp - 1` for left-scroll pagination                                  |
| `"backward"`             | Ignored (real-time handled via `subscribeBar`)                                                          |

**Race condition protection:** each `"init"` increments `currentGen`. If a `"forward"` request completes after a new `"init"` has started, the result is discarded.

```tsx
function ChartView() {
  const { state, dispatch, datafeed } = useKlinechartsUI();

  const dataLoader = useMemo(
    () => createDataLoader(datafeed, dispatch),
    [datafeed, dispatch],
  );

  return (
    <KLineChart
      dataLoader={dataLoader}
      symbol={state.symbol ?? undefined}
      period={state.period}
      locale={state.locale}
      timezone={state.timezone}
      styles={state.theme}
      onReady={(chart) => dispatch({ type: "SET_CHART", chart })}
    />
  );
}
```

---

### TA (Technical Analysis)

A standalone math library for computing common technical indicators. Used internally by indicator templates and available to custom scripts via `useScriptEditor`.

```typescript
import { TA } from "react-klinecharts-ui";
```

| Function | Signature | Returns |
|----------|-----------|---------|
| `TA.sma` | `(data: number[], period: number)` | `number[]` — Simple Moving Average |
| `TA.ema` | `(data: number[], period: number)` | `number[]` — Exponential Moving Average |
| `TA.rma` | `(data: number[], period: number)` | `number[]` — Running (Wilder's) Moving Average |
| `TA.wma` | `(data: number[], period: number)` | `number[]` — Weighted Moving Average |
| `TA.hma` | `(data: number[], period: number)` | `number[]` — Hull Moving Average |
| `TA.stdev` | `(data: number[], period: number)` | `number[]` — Standard Deviation |
| `TA.rsi` | `(data: number[], period: number)` | `(number \| null)[]` — Relative Strength Index |
| `TA.macd` | `(data: number[], fast?: number, slow?: number, signal?: number)` | `{ dif, dea, macd }` — each `(number \| null)[]` |
| `TA.bollinger` | `(data: number[], period?: number, mult?: number)` | `{ upper, mid, lower }` — each `(number \| null)[]` |
| `TA.tr` | `(highs: number[], lows: number[], closes: number[])` | `number[]` — True Range |
| `TA.atr` | `(highs: number[], lows: number[], closes: number[], period: number)` | `number[]` — Average True Range |
| `TA.vwap` | `(highs: number[], lows: number[], closes: number[], volumes: number[])` | `number[]` — Volume Weighted Average Price |
| `TA.cci` | `(highs: number[], lows: number[], closes: number[], period: number)` | `number[]` — Commodity Channel Index |

---

## Data & Constants

All constants are exported from the root `index.ts`:

### DEFAULT_PERIODS

```typescript
const DEFAULT_PERIODS: TerminalPeriod[] = [
  { span: 1, type: "minute", label: "1m" },
  { span: 5, type: "minute", label: "5m" },
  { span: 15, type: "minute", label: "15m" },
  { span: 1, type: "hour", label: "1H" },
  { span: 2, type: "hour", label: "2H" },
  { span: 4, type: "hour", label: "4H" },
  { span: 1, type: "day", label: "D" },
  { span: 1, type: "week", label: "W" },
  { span: 1, type: "month", label: "M" },
  { span: 1, type: "year", label: "Y" },
];
```

### TIMEZONES

Array of `TimezoneOption[]` — 18 timezones. Fields: `key` (IANA) and `localeKey` (short name).

### MAIN_INDICATORS / SUB_INDICATORS

String arrays of indicator names used as the available-for-selection list.

### INDICATOR_PARAMS

```typescript
const INDICATOR_PARAMS: Record<string, IndicatorDefinition>;

interface IndicatorDefinition {
  name: string;
  localeKey: string;
  params: { label: string; defaultValue: number }[];
}
```

Used internally by `getIndicatorParams` inside `useIndicators`.

### DRAWING_CATEGORIES

Array of drawing tool categories. Used by `useDrawingTools`.

### CANDLE_TYPES

```typescript
const CANDLE_TYPES: CandleTypeOption[] = [
  { key: "candle_solid", localeKey: "candle_solid" },
  { key: "candle_stroke", localeKey: "candle_stroke" },
  { key: "candle_up_stroke", localeKey: "candle_up_stroke" },
  { key: "candle_down_stroke", localeKey: "candle_down_stroke" },
  { key: "ohlc", localeKey: "ohlc" },
  { key: "area", localeKey: "area" },
];
```

### PRICE_AXIS_TYPES

```typescript
const PRICE_AXIS_TYPES = ["normal", "percentage", "log"] as const;
type PriceAxisType = "normal" | "percentage" | "log";
```

### YAXIS_POSITIONS

```typescript
const YAXIS_POSITIONS = ["left", "right"] as const;
type YAxisPosition = "left" | "right";
```

### COMPARE_RULES

Baseline rule used when overlaying compared symbols (see [useCompare](#usecompare)).

```typescript
const COMPARE_RULES = ["current_open", "previous_close"] as const;
type CompareRule = "current_open" | "previous_close";
```

### TOOLTIP_SHOW_RULES

```typescript
const TOOLTIP_SHOW_RULES = ["always", "follow_cross", "none"] as const;
type TooltipShowRule = "always" | "follow_cross" | "none";
```

---

## Custom Indicator Templates

11 TradingView-style indicator templates ported from [QUANTIX Extended Edition](https://github.com/dsavenk0/KLineChart-Pro). All are registered automatically via `registerExtensions`. Each template uses the `TA` library for calculations and includes custom `draw` functions for TradingView-like visual styling (gradient fills, dashed level lines, multi-color histograms).

```typescript
import { indicators } from "react-klinecharts-ui";
// indicators === [bollTv, cci, hma, ichimoku, maRibbon, macdTv, pivotPoints, rsiTv, stochastic, superTrend, vwap]
```

### Main chart indicators

| Template | Name | Default params | Description |
|----------|------|----------------|-------------|
| `bollTv` | `BOLL_TV` | `[20, 2]` | Bollinger Bands — TradingView style with filled band area, SMA midline, and upper/lower bands |
| `hma` | `HMA` | `[9]` | Hull Moving Average — high smoothing with minimal lag via `TA.hma()` |
| `ichimoku` | `ICHIMOKU` | `[9, 26, 52, 26]` | Ichimoku Cloud — Tenkan-sen, Kijun-sen, Senkou Span A/B (filled cloud), Chikou Span |
| `maRibbon` | `MA_RIBBON` | `[5, 10, 20, 30, 50, 100]` | Moving Average Ribbon — 6 EMAs with distinct colors for trend visualization |
| `pivotPoints` | `PIVOT_POINTS` | `[1]` | Standard pivot with Pivot, R1, R2, S1, S2 levels as dashed horizontal lines |
| `superTrend` | `SUPERTREND` | `[10, 3]` | ATR-based trend — dynamic green (up) / red (down) line coloring |
| `vwap` | `VWAP` | `[]` | Volume Weighted Average Price — single blue line via `TA.vwap()` |

### Sub-pane indicators

| Template | Name | Default params | Description |
|----------|------|----------------|-------------|
| `macdTv` | `MACD_TV` | `[12, 26, 9]` | 4-color histogram: growing-positive (#26A69A), shrinking-positive (#B2DFDB), growing-negative (#FF5252), shrinking-negative (#FFCDD2). MACD line (#2962FF), Signal line (#FF6D00) |
| `rsiTv` | `RSI_TV` | `[14, 14]` | RSI + MA line. Dashed levels at 70/50/30. Gradient fills in overbought (>70, red) and oversold (<30, green) zones |
| `cci` | `CCI` | `[20]` | Commodity Channel Index via `TA.cci()` with dashed +100/0/-100 reference lines |
| `stochastic` | `STOCHASTIC` | `[14, 1, 3]` | %K (#2962FF) and %D (#FF6D00) lines. Dashed 80/50/20 levels. Gradient fills in overbought/oversold zones |

---

## Drawing Overlays

`OverlayTemplate` instances for drawing tools. Automatically registered when `registerExtensions: true` (default).

**Named exports:**

| Export                        | Overlay name                    | Description         |
| ----------------------------- | ------------------------------- | ------------------- |
| `arrow`                       | `"arrow"`                       | Arrow               |
| `circle`                      | `"circle"`                      | Circle              |
| `rect`                        | `"rect"`                        | Rectangle           |
| `triangle`                    | `"triangle"`                    | Triangle            |
| `parallelogram`               | `"parallelogram"`               | Parallelogram       |
| `fibonacciCircle`             | `"fibonacciCircle"`             | Fibonacci circle    |
| `fibonacciSegment`            | `"fibonacciSegment"`            | Fibonacci segment   |
| `fibonacciSpiral`             | `"fibonacciSpiral"`             | Fibonacci spiral    |
| `fibonacciSpeedResistanceFan` | `"fibonacciSpeedResistanceFan"` | Fibonacci fan       |
| `fibonacciExtension`          | `"fibonacciExtension"`          | Fibonacci extension |
| `gannBox`                     | `"gannBox"`                     | Gann box            |
| `threeWaves`                  | `"threeWaves"`                  | 3-wave pattern      |
| `fiveWaves`                   | `"fiveWaves"`                   | 5-wave pattern      |
| `eightWaves`                  | `"eightWaves"`                  | 8-wave pattern      |
| `anyWaves`                    | `"anyWaves"`                    | Custom wave pattern |
| `abcd`                        | `"abcd"`                        | ABCD pattern        |
| `xabcd`                       | `"xabcd"`                       | XABCD pattern       |
| `elliottWave`                 | `"elliottWave"`                 | Elliott Wave (5-wave cycle with numbered vertices) |
| `gannFan`                     | `"gannFan"`                     | Gann Fan (1x1, 1x2, etc.) |
| `fibRetracement`              | `"fibRetracement"`              | Fibonacci retracement levels |
| `parallelChannel`             | `"parallelChannel"`             | Parallel channel (two parallel lines) |
| `longPosition`                | `"longPosition"`                | Long position risk/reward (TP/SL with % labels) |
| `shortPosition`               | `"shortPosition"`               | Short position risk/reward (TP/SL with % labels) |
| `measure`                     | `"measure"`                     | Measure tool (price %, bar count, time delta) |
| `brush`                       | `"brush"`                       | Freehand brush drawing (Bezier smoothing) |
| `ray`                         | `"ray"`                         | Infinite ray from a point |

---

## Extensions

### registerExtensions

Registers all built-in drawing overlays plus the feature overlays (`orderLine`, `alertLine`, `depthOverlay`) via `registerOverlay`. Called automatically by the provider when `registerExtensions: true`.

```typescript
import { registerExtensions } from "react-klinecharts-ui";
registerExtensions(); // Idempotent — repeated calls are ignored
```

### orderLine

Overlay template for horizontal price level lines. **Registered automatically** by `registerExtensions()` (default), so `useOrderLines` works out of the box. Passing it through `overlays={[orderLine]}` is optional.

```typescript
import { orderLine } from "react-klinecharts-ui";
// No provider wiring needed — registered automatically.
```

**Implementation details:**

- `needDefaultYAxisFigure: false` — custom rendering of the Y-axis mark
- `createYAxisFigures` — draws a colored price mark on the right axis
- `createPointFigures` — draws a horizontal line with an optional text label
- `performEventPressedMove` — updates `points[0].value` during drag
- Uses `chart.getSymbol()?.pricePrecision ?? 2` for price formatting

#### OrderLineExtendData

All fields are optional. Defaults produce an orange dashed line with a white-on-orange price mark.

```typescript
interface OrderLineExtendData {
  /** Primary color for line, mark bg, and label fallback. Default: "rgba(255, 165, 0, 0.85)" */
  color?: string;
  /** Optional text label displayed above the line. */
  text?: string;
  /** Line style overrides. */
  line?: OrderLineLineStyle;
  /** Y-axis price mark style overrides. */
  mark?: OrderLineMarkStyle;
  /** Text label style overrides. */
  label?: OrderLineLabelStyle;
}

interface OrderLineLineStyle {
  // klinecharts only supports "solid" and "dashed"; a dotted effect is done
  // via `dashedValue` (e.g. [2, 2]).
  style?: "solid" | "dashed"; // Default: "dashed"
  width?: number; // Default: 1
  dashedValue?: [number, number]; // Default: [4, 2]
}

interface OrderLineMarkStyle {
  color?: string; // Text color. Default: "#ffffff"
  bg?: string; // Background (falls back to top-level color)
  borderRadius?: number; // Default: 2
  font?: OrderLineFontStyle;
  padding?: OrderLinePadding;
}

interface OrderLineLabelStyle {
  color?: string; // Text color (falls back to top-level color)
  bg?: string; // Background. Default: "transparent"
  borderRadius?: number; // Default: 0
  font?: OrderLineFontStyle;
  padding?: OrderLinePadding;
  offset?: OrderLinePadding; // Position offset. Defaults: x=8, y=3
}

interface OrderLineFontStyle {
  size?: number; // Default: 11
  family?: string; // Default: "Helvetica Neue, Arial, sans-serif"
  weight?: string; // Default: "bold" (mark) / "normal" (label)
}

interface OrderLinePadding {
  x?: number;
  y?: number;
}
```

All sub-interfaces (`OrderLineLineStyle`, `OrderLineMarkStyle`, `OrderLineLabelStyle`, `OrderLineFontStyle`, `OrderLinePadding`) are exported as named types from both the main and `extensions` entry points.

### alertLine

Overlay template drawn by [`useAlerts`](#usealerts) for price alerts: a locked horizontal line with a Y-axis price mark and a bell-marked caption above the line. **Registered automatically** by `registerExtensions()` and lazily by `useAlerts` itself, so no provider wiring is required.

```typescript
import { alertLine } from "react-klinecharts-ui";
// Used internally by useAlerts; exported for advanced/manual overlay use.
```

Its `extendData` shape is [`AlertLineExtendData`](#types) — it reuses the `OrderLineLineStyle` / `OrderLineMarkStyle` / `OrderLineLabelStyle` sub-types from `orderLine` and adds `showBell?: boolean` (default `true`). When no `text` is supplied the caption falls back to the formatted price (using `chart.getSymbol()?.pricePrecision`).

### depthOverlay

Overlay template for visualizing order book depth as horizontal liquidity bars at each price level. Shows cumulative buy/sell volume at price levels, useful for understanding support/resistance zones. **Registered automatically** by `registerExtensions()` (default); explicit `overlays={[depthOverlay]}` wiring is optional.

```typescript
import { depthOverlay } from "react-klinecharts-ui/extensions";
// No provider wiring needed — registered automatically.
```

**Implementation details:**

- `needDefaultPointFigure: false`, `needDefaultXAxisFigure: false`, `needDefaultYAxisFigure: false` — entirely custom rendering
- `createPointFigures` — draws rect figures at each price level using `yAxis.convertToPixel(price)` for positioning
- `zLevel: -1` — renders behind the main candlestick data
- Dynamic data via `extendData` — update with `chart.overrideOverlay({ id, extendData: newData })`

#### DepthOverlayExtendData

```typescript
interface DepthOverlayExtendData {
  rows?: DepthOverlayRow[];
  /** Optional: customize buy side color. Default: "rgba(16, 186, 156, 0.3)" */
  buyColor?: string;
  /** Optional: customize sell side color. Default: "rgba(239, 68, 68, 0.3)" */
  sellColor?: string;
}

interface DepthOverlayRow {
  price: number;
  buyVolume: number;
  sellVolume: number;
}
```

**Usage example:**

```typescript
const chart = state.chart;
if (chart) {
  const rows: DepthOverlayRow[] = [
    { price: 40000, buyVolume: 5.2, sellVolume: 3.1 },
    { price: 40100, buyVolume: 4.8, sellVolume: 4.2 },
    // ...
  ];
  chart.overrideOverlay({
    id: "depthOverlay",
    extendData: { rows, buyColor: "rgba(34, 197, 94, 0.3)" },
  });
}
```

### overlays (array)

Array of all built-in drawing overlays — for direct access to the list:

```typescript
import { overlays } from "react-klinecharts-ui";
// overlays === [arrow, circle, rect, triangle, ...] (26 items)
```

---

## State Callbacks

Callbacks are invoked **synchronously** inside `enhancedDispatch`, before the React re-render — enabling immediate state persistence.

```tsx
<KlinechartsUIProvider
  datafeed={datafeed}
  onStateChange={(action, nextState, prevState) => {
    // Called for every dispatched action
    console.log(action.type, nextState);
  }}
  onSymbolChange={(symbol) => {
    localStorage.setItem('symbol', JSON.stringify(symbol));
  }}
  onPeriodChange={(period) => {
    localStorage.setItem('period', JSON.stringify(period));
  }}
  onThemeChange={(theme) => {
    localStorage.setItem('theme', theme);
  }}
  onTimezoneChange={(timezone) => {
    localStorage.setItem('timezone', timezone);
  }}
  onMainIndicatorsChange={(indicators) => {
    localStorage.setItem('mainIndicators', JSON.stringify(indicators));
  }}
  onSubIndicatorsChange={(indicators) => {
    localStorage.setItem('subIndicators', JSON.stringify(indicators));
  }}
  onSettingsChange={(settings) => {
    // Called from useKlinechartsUISettings on every change
    localStorage.setItem('settings', JSON.stringify(settings));
  }}
>
```

**Restoring persisted state:**

```tsx
const savedSymbol = JSON.parse(localStorage.getItem('symbol') ?? 'null');
const savedTheme = localStorage.getItem('theme') ?? 'dark';

<KlinechartsUIProvider
  defaultSymbol={savedSymbol ?? { ticker: 'BTCUSDT' }}
  defaultTheme={savedTheme}
>
```

---

## Backend Signals & Notifications

A common question: **how do front-end indicators connect to a backend for buy/sell signals or push notifications?**

This library is **headless by design** — it owns chart state, datafeed wiring, and overlay management, but it deliberately does **not** generate trading signals, execute orders, or send notifications. Those belong to your application/backend layer. What the library provides is the full set of extension points to connect the two. Backend-driven signals are **not** a built-in feature and are not planned as one, because they fall outside the headless UI scope.

There are two directions to wire up.

### Backend → chart (display server signals)

Push signals computed on your backend into the chart through the `Datafeed` and overlay hooks:

- **`Datafeed.subscribe`** — your real-time channel (WebSocket/SSE). Stream live candles, and alongside them any backend-computed signal payloads.
- **[`useOrderLines`](#useorderlines)** — render entry/SL/TP levels as draggable horizontal lines; `onPriceChange` reports the new price when a user drags one.
- **[`useAnnotations`](#useannotations)** — drop markers/notes on the chart at the bars where signals fired.

```tsx
// A WebSocket carrying both candles and backend signals
const datafeed: Datafeed = {
  // ...searchSymbols / getHistoryKLineData
  subscribe(symbol, period, callback) {
    const ws = new WebSocket(`wss://api.example.com/stream/${symbol.ticker}`);
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === "kline") callback(msg.candle);
      if (msg.type === "signal") signalBus.emit(msg); // hand off to your UI
    };
    sockets.set(symbol.ticker, ws);
  },
  unsubscribe(symbol) {
    sockets.get(symbol.ticker)?.close();
    sockets.delete(symbol.ticker);
  },
};
```

```tsx
// Render a backend signal as an order line + annotation
function SignalLayer() {
  const { createOrderLine } = useOrderLines();
  const { addAnnotation } = useAnnotations();

  useEffect(() => {
    return signalBus.on("signal", (s) => {
      createOrderLine({ price: s.entry, text: `${s.side} @ ${s.entry}` });
      addAnnotation(s.side === "buy" ? "▲" : "▼", s.entry, s.timestamp);
    });
  }, [createOrderLine, addAnnotation]);

  return null;
}
```

### Chart → backend (react to price events)

Detect a price event on the client and forward it to your backend (webhook, order placement) or fire a push notification — all inside the [`useAlerts`](#usealerts) callback:

```tsx
function PriceAlertBridge() {
  const { addAlert, onAlertTriggered } = useAlerts();

  useEffect(() => {
    addAlert(65000, "crossing_up", "BTC > 65k");

    onAlertTriggered(async (alert) => {
      // 1. Notify your backend (e.g. to place/adjust an order)
      await fetch("https://api.example.com/signals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price: alert.price, condition: alert.condition }),
      });

      // 2. Browser push notification
      if (Notification.permission === "granted") {
        new Notification("Price alert", { body: alert.message });
      }
    });
  }, [addAlert, onAlertTriggered]);

  return null;
}
```

> The chart-side `useAlerts` detection is a convenience based on the latest candle close (polled once per second) — it is **not** a substitute for authoritative server-side alerting. For guaranteed delivery, run the alert/signal logic on your backend and use the **Backend → chart** path above to visualize it.

### Observing state

Use **[State Callbacks](#state-callbacks)** (`onStateChange`, `onSymbolChange`, `onSubIndicatorsChange`, …) to forward symbol/period/indicator changes to your backend — for example, to subscribe the right server-side signal stream for whatever the user is currently viewing.

---

## Full Export List

```typescript
// Provider & context
export { KlinechartsUIProvider };
export {
  useKlinechartsUI,
  KlinechartsUIStateContext,
  KlinechartsUIDispatchContext,
};
export type {
  KlinechartsUIOptions,
  KlinechartsUIState,
  KlinechartsUIAction,
  KlinechartsUIContextValue,
  KlinechartsUIDispatchValue,
  Datafeed,
  PartialSymbolInfo,
};

// Hooks
export { useKlinechartsUITheme, type UseKlinechartsUIThemeReturn };
export { useKlinechartsUILoading, type UseKlinechartsUILoadingReturn };
export { usePeriods, type UsePeriodsReturn };
export { useTimezone, type UseTimezoneReturn, type TimezoneItem };
export { useSymbolSearch, type UseSymbolSearchReturn };
export {
  useIndicators,
  type UseIndicatorsReturn,
  type IndicatorInfo,
  type AddIndicatorOptions,
};
export {
  useDrawingTools,
  type UseDrawingToolsReturn,
  type DrawingToolItem,
  type DrawingCategoryItem,
};
export {
  useKlinechartsUISettings,
  type UseKlinechartsUISettingsReturn,
  type KlinechartsUISettingsState,
  type CandleTypeItem,
};
export { useScreenshot, type UseScreenshotReturn };
export { useFullscreen, type UseFullscreenReturn };
export { useOrderLines, type UseOrderLinesReturn, type OrderLineOptions };
export {
  useUndoRedo,
  type UseUndoRedoReturn,
  type UndoRedoAction,
  type UndoRedoActionType,
};
export {
  useLayoutManager,
  type UseLayoutManagerReturn,
  type LayoutEntry,
  type ChartLayoutState,
};
export {
  useScriptEditor,
  type UseScriptEditorReturn,
  type ScriptPlacement,
};
export { useCrosshair, type UseCrosshairReturn, type CrosshairBarData };
export { useAlerts, type UseAlertsReturn, type Alert, type AlertCondition };
export { useDataExport, type UseDataExportReturn, type ExportFormat };
export { useWatchlist, type UseWatchlistReturn, type WatchlistItem };
export { useReplay, type UseReplayReturn, type ReplaySpeed };
export { useCompare, type UseCompareReturn, type CompareSymbol };
export {
  useMeasure,
  type UseMeasureReturn,
  type MeasureResult,
  type MeasurePoint,
};
export { useAnnotations, type UseAnnotationsReturn, type Annotation };

// Data
export { DEFAULT_PERIODS, type TerminalPeriod };
export { TIMEZONES, type TimezoneOption };
export {
  MAIN_INDICATORS,
  SUB_INDICATORS,
  INDICATOR_PARAMS,
  type IndicatorParamConfig,
  type IndicatorDefinition,
};
export {
  DRAWING_CATEGORIES,
  type DrawingTool,
  type DrawingToolCategory,
  type MagnetMode,
};
export {
  CANDLE_TYPES,
  PRICE_AXIS_TYPES,
  YAXIS_POSITIONS,
  COMPARE_RULES,
  TOOLTIP_SHOW_RULES,
  type CandleTypeOption,
  type PriceAxisType,
  type YAxisPosition,
  type CompareRule,
  type TooltipShowRule,
};

// Utilities
export { createDataLoader };
export { default as TA } from "./utils/TA";

// Drawing overlays (all 26)
export {
  arrow, circle, rect, triangle, parallelogram,
  fibonacciCircle, fibonacciSegment, fibonacciSpiral,
  fibonacciSpeedResistanceFan, fibonacciExtension,
  fibRetracement,
  gannBox, gannFan,
  threeWaves, fiveWaves, eightWaves, anyWaves, elliottWave,
  abcd, xabcd,
  parallelChannel, ray,
  longPosition, shortPosition,
  measure, brush,
};

// Custom indicator templates (all 11)
export * from "./indicators";

// Extensions
export { registerExtensions, overlays, indicators, orderLine, alertLine, depthOverlay };
export type {
  OrderLineExtendData,
  OrderLineLineStyle,
  OrderLineMarkStyle,
  OrderLineLabelStyle,
  OrderLineFontStyle,
  OrderLinePadding,
  AlertLineExtendData,
  DepthOverlayExtendData,
  DepthOverlayRow,
};

// Chart entry (optional — peer-depends on react-klinecharts).
// import from "react-klinecharts-ui/chart"
export { ChartCanvas, type ChartCanvasProps };
```
