import { useCallback, useEffect, useMemo, useRef } from "react";
import type { KLineData, SymbolInfo } from "klinecharts";
import type { TerminalPeriod } from "../data/periods";
import { createSharedState } from "./sharedState";
import type { Datafeed, KlinechartsUIState } from "./types";
import {
  applyWatchlistTick,
  blankWatchlistItem,
  type WatchlistItem,
} from "./watchlist";

interface WatchlistFeedParams {
  datafeed: Datafeed;
  period: TerminalPeriod;
  getState: () => KlinechartsUIState;
}

/**
 * Shared watchlist rows and their quote subscriptions.
 *
 * Both the rows and the datafeed subscriptions are a property of the
 * provider, not of a hook: with hook-local state two useWatchlist()
 * consumers each subscribed to the same tickers (double quotes per tick)
 * and rendered two independent lists. The provider owns ONE subscription
 * per ticker and one shared row list.
 */
export function useWatchlistFeed({
  datafeed,
  period: currentPeriod,
  getState,
}: WatchlistFeedParams) {
  const watchlistStore = useMemo(
    () => createSharedState<unknown>([] as WatchlistItem[]),
    [],
  );
  const watchlistSubsRef = useRef(
    new Map<
      string,
      {
        symbolInfo: SymbolInfo;
        period: TerminalPeriod;
        feed: Datafeed;
        callback: (bar: KLineData) => void;
      }
    >(),
  );

  // Opens the subscription and records it. Returns false (and leaves no record)
  // when the feed throws, so a later attempt is not blocked by a stale entry.
  const openWatchlistSub = useCallback(
    (ticker: string, period: TerminalPeriod): boolean => {
      const subs = watchlistSubsRef.current;
      // The feed is stored PER SUB: a datafeed swap must unsubscribe from the
      // feed the sub was opened on, never from the new one.
      const sub = {
        symbolInfo: { ticker } as SymbolInfo,
        period,
        feed: datafeed,
        callback: (bar: KLineData) => {
          // A feed can still deliver ticks after unsubscribe (or never honour
          // it); only the current sub of the ticker may touch the row.
          if (subs.get(ticker) !== sub) return;
          watchlistStore.set(
            applyWatchlistTick(
              watchlistStore.get() as WatchlistItem[],
              ticker,
              bar,
            ),
          );
        },
      };
      // Recorded BEFORE subscribing: a feed may emit its first quote
      // synchronously, and a concurrent unsubscribe must see the sub.
      subs.set(ticker, sub);
      try {
        datafeed.subscribe(sub.symbolInfo, period, sub.callback);
        return true;
      } catch {
        subs.delete(ticker);
        return false;
      }
    },
    [datafeed, watchlistStore],
  );

  const subscribeWatchlist = useCallback(
    (ticker: string) => {
      if (watchlistSubsRef.current.has(ticker)) return;
      // Add the row BEFORE subscribing: a feed that emits its first quote
      // synchronously inside subscribe() would otherwise find no row to
      // update and the snapshot would be lost.
      const prev = watchlistStore.get() as WatchlistItem[];
      const addedRow = !prev.some((item) => item.ticker === ticker);
      if (addedRow) {
        watchlistStore.set([...prev, blankWatchlistItem(ticker)]);
      }
      if (!openWatchlistSub(ticker, getState().period) && addedRow) {
        const cur = watchlistStore.get() as WatchlistItem[];
        watchlistStore.set(cur.filter((item) => item.ticker !== ticker));
      }
    },
    [getState, openWatchlistSub, watchlistStore],
  );

  const unsubscribeWatchlist = useCallback(
    (ticker: string) => {
      const sub = watchlistSubsRef.current.get(ticker);
      if (sub) {
        try {
          sub.feed.unsubscribe(sub.symbolInfo, sub.period, sub.callback);
        } catch {
          // a failing feed must not break list management
        }
        watchlistSubsRef.current.delete(ticker);
      }
      const prev = watchlistStore.get() as WatchlistItem[];
      if (prev.some((item) => item.ticker === ticker)) {
        watchlistStore.set(prev.filter((item) => item.ticker !== ticker));
      }
    },
    [watchlistStore],
  );

  // Re-subscribe every watchlist ticker when the period changes: subscriptions
  // are pinned to the period captured at add-time, and without this the rows
  // kept quoting the old timeframe after a period switch. Periods are compared
  // by value (span/type) so a mere object-identity churn does not churn
  // subscriptions. A datafeed swap re-opens the subs on the new feed while
  // unsubscribing from the one they were opened on (tracked PER SUB — a shared
  // feed ref raced when a new ticker subscribed between the swap and this
  // reconciliation).
  useEffect(() => {
    watchlistSubsRef.current.forEach((sub, ticker) => {
      const samePeriod =
        sub.period.span === currentPeriod.span &&
        sub.period.type === currentPeriod.type;
      const sameFeed = sub.feed === datafeed;
      if (samePeriod && sameFeed) return;
      try {
        sub.feed.unsubscribe(sub.symbolInfo, sub.period, sub.callback);
      } catch {
        // ignore — the row below re-subscribes either way
      }
      openWatchlistSub(ticker, currentPeriod);
    });
  }, [currentPeriod, datafeed, openWatchlistSub]);

  // Unsubscribe everything on provider unmount (the hook no longer owns any
  // subscription, so a shared per-ticker sub must not outlive the provider).
  // Each sub carries the feed it was opened on — a runtime datafeed swap must
  // never unsubscribe from (or leak on) the wrong feed.
  useEffect(() => {
    const subs = watchlistSubsRef.current;
    return () => {
      subs.forEach((sub) => {
        try {
          sub.feed.unsubscribe(sub.symbolInfo, sub.period, sub.callback);
        } catch {
          // teardown must not throw
        }
      });
      subs.clear();
    };
  }, []);

  return { watchlistStore, subscribeWatchlist, unsubscribeWatchlist };
}
