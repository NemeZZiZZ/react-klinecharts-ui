import type { KLineData } from "klinecharts";
import type { Alert } from "./featureTypes";

/** What the chart currently shows, as far as alerts are concerned. */
export interface AlertContext {
  symbol: string | undefined;
  period: string | undefined;
}

/** Where the previous check of an alert stopped. */
export interface AlertCheckpoint {
  /** Timestamp of the last bar seen; it may have been still forming. */
  timestamp: number;
  value: number;
}

export function isAlertInContext(alert: Alert, context: AlertContext): boolean {
  if (alert.symbol === undefined || alert.symbol !== context.symbol) {
    return false;
  }
  return (
    alert.target?.type !== "indicator" ||
    (alert.period !== undefined && alert.period === context.period)
  );
}

/**
 * Checks an alert against every bar since `previous`, not just the last one:
 * browsers throttle timers in background tabs, so several bars may have closed
 * between two checks. Without a checkpoint only the last bar is examined.
 *
 * `readIndicator` returns the watched figure at a bar index, or `null` while
 * the indicator has no value there.
 */
export function checkAlert(
  alert: Alert,
  bars: KLineData[],
  previous: AlertCheckpoint | undefined,
  readIndicator: (index: number) => number | null,
): { triggered: boolean; checkpoint: AlertCheckpoint | undefined } {
  const isIndicator = alert.target?.type === "indicator";
  let index = bars.length - 1;
  if (previous) {
    // The checkpoint bar itself is examined again: it may have kept forming.
    while (index > 0 && bars[index]!.timestamp > previous.timestamp) index--;
  }

  let checkpoint = previous;
  for (; index < bars.length; index++) {
    const bar = bars[index]!;
    const value = isIndicator ? readIndicator(index) : bar.close;
    if (value === null || !Number.isFinite(value)) continue;

    let baseline = checkpoint?.value ?? null;
    let touched = false;
    // Only price targets have a range inside the bar: the wick may touch the
    // level and come back between two checks. A bar that OPENED before the
    // alert was created carries pre-arming price action, so its wick is
    // ignored and the first observed price is the baseline. Alerts without
    // `createdAt` are considered always-armed.
    const predatesAlert =
      alert.createdAt != null && bar.timestamp < alert.createdAt;
    if (!isIndicator && !predatesAlert) {
      // The previous bar's close is final, so it stays a correct baseline even
      // when checks are slower than bars.
      const previousClose = bars[index - 1]?.close;
      if (typeof previousClose === "number") {
        baseline = previousClose;
        touched = bar.low <= alert.price && bar.high >= alert.price;
      }
    }

    checkpoint = { timestamp: bar.timestamp, value };
    if (baseline === null || !Number.isFinite(baseline)) continue;

    const crossedUp =
      baseline < alert.price && (value >= alert.price || touched);
    const crossedDown =
      baseline > alert.price && (value <= alert.price || touched);
    if (
      (crossedUp && alert.condition !== "crossing_down") ||
      (crossedDown && alert.condition !== "crossing_up")
    ) {
      return { triggered: true, checkpoint };
    }
  }
  return { triggered: false, checkpoint };
}
