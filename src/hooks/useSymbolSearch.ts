import { useState, useCallback, useRef, useEffect } from "react";
import {
  useKlinechartsUIDispatch,
  useKlinechartsUIState,
} from "../provider/ChartTerminalContext";
import type { PartialSymbolInfo } from "../provider/types";

export interface UseSymbolSearchReturn {
  query: string;
  results: PartialSymbolInfo[];
  isSearching: boolean;
  activeSymbol: PartialSymbolInfo | null;
  setQuery: (query: string) => void;
  selectSymbol: (symbol: PartialSymbolInfo) => void;
  clearResults: () => void;
}

export function useSymbolSearch(debounceMs = 300): UseSymbolSearchReturn {
  const state = useKlinechartsUIState("symbol");
  const { dispatch, datafeed } = useKlinechartsUIDispatch();
  const [query, setQueryState] = useState("");
  const [results, setResults] = useState<PartialSymbolInfo[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The in-flight fetch — cancelled when a new query arrives, repeated when the
  // datafeed is swapped. Null once it settles.
  const inFlightRef = useRef<{
    query: string;
    controller: AbortController;
  } | null>(null);

  // The debounced continuation fires up to `debounceMs` after the keystroke —
  // by then the `datafeed` prop may have been swapped. Read it through a ref
  // so a pending search always queries the CURRENT feed instead of a stale
  // closure (and so `setQuery` keeps a stable identity across feed swaps).
  const datafeedRef = useRef(datafeed);

  const runSearch = useCallback(async (q: string) => {
    const controller = new AbortController();
    inFlightRef.current = { query: q, controller };

    let data: PartialSymbolInfo[] = [];
    try {
      // searchSymbols is optional on the Datafeed — without it the search
      // resolves to an empty result list instead of throwing.
      data =
        (await datafeedRef.current.searchSymbols?.(q, controller.signal)) ?? [];
    } catch {
      // A failed search shows an empty list.
    }
    if (controller.signal.aborted) return;
    inFlightRef.current = null;
    setResults(data);
    setIsSearching(false);
  }, []);

  useEffect(() => {
    if (datafeedRef.current === datafeed) return;
    datafeedRef.current = datafeed;
    // The answer of the old feed is no longer wanted — ask the new one.
    const inFlight = inFlightRef.current;
    if (inFlight) {
      inFlight.controller.abort();
      void runSearch(inFlight.query);
    }
  }, [datafeed, runSearch]);

  // Cancels the pending debounce timer and any in-flight request. Shared by
  // setQuery (new input), selectSymbol and clearResults — without it a
  // pending search completed after a select/clear and its results
  // resurrected in the list.
  const cancelPending = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    inFlightRef.current?.controller.abort();
    inFlightRef.current = null;
  }, []);

  const setQuery = useCallback(
    (q: string) => {
      setQueryState(q);

      // Cancel previous debounce timer and in-flight request.
      cancelPending();

      if (!q.trim()) {
        setResults([]);
        setIsSearching(false);
        return;
      }

      setIsSearching(true);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void runSearch(q);
      }, debounceMs);
    },
    [debounceMs, cancelPending, runSearch]
  );

  const selectSymbol = useCallback(
    (symbol: PartialSymbolInfo) => {
      cancelPending();
      dispatch({ type: "SET_SYMBOL", symbol });
      setQueryState("");
      setResults([]);
      // The aborted fetch deliberately skips its state updates (see
      // runSearch), so the searching flag must be cleared here — same
      // as clearResults — or the spinner stays on after selecting mid-search.
      setIsSearching(false);
    },
    [dispatch, cancelPending]
  );

  const clearResults = useCallback(() => {
    cancelPending();
    setQueryState("");
    setResults([]);
    setIsSearching(false);
  }, [cancelPending]);

  // Cleanup on unmount.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      inFlightRef.current?.controller.abort();
    };
  }, []);

  return {
    query,
    results,
    isSearching,
    activeSymbol: state.symbol,
    setQuery,
    selectSymbol,
    clearResults,
  };
}
