import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import type { KLineData } from "klinecharts";
import type { ReplayRestoreData } from "../utils/createDataLoader";
import type { KlinechartsUIAction, KlinechartsUIState } from "./types";

interface ReplaySessionParams {
  chart: KlinechartsUIState["chart"];
  shownTicker: string | undefined;
  shownSpan: number | undefined;
  shownPeriodType: string | undefined;
  getState: () => KlinechartsUIState;
  dispatch: (action: KlinechartsUIAction) => void;
  replayActiveRef: MutableRefObject<boolean>;
}

/** Owns the buffer and the timer of the replay session, and how it ends. */
export function useReplaySession({
  chart: shownChart,
  shownTicker,
  shownSpan,
  shownPeriodType,
  getState,
  dispatch,
  replayActiveRef,
}: ReplaySessionParams) {
  const replayIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const replaySavedDataRef = useRef<KLineData[]>([]);
  const replayIndexRef = useRef<number>(0);
  const replayRestoreRef = useRef<ReplayRestoreData | null>(null);

  const endReplay = useCallback(
    (keepBuffer: boolean) => {
      if (replayIntervalRef.current !== null) {
        clearInterval(replayIntervalRef.current);
        replayIntervalRef.current = null;
      }
      const chart = getState().chart;
      const bars = replaySavedDataRef.current;
      const symbol = chart?.getSymbol();
      const period = chart?.getPeriod();
      replayRestoreRef.current =
        keepBuffer && symbol && period
          ? {
              ticker: symbol.ticker,
              span: period.span,
              type: period.type,
              bars,
            }
          : null;
      replaySavedDataRef.current = [];
      replayIndexRef.current = 0;
      // Flip the flag BEFORE resetData() so the replay-aware DataLoader
      // delegates to the live datafeed (the state-sync effect runs too late).
      replayActiveRef.current = false;
      if (chart && bars.length > 0) chart.resetData();
      dispatch({
        type: "SET_REPLAY",
        replay: {
          isReplaying: false,
          isPaused: false,
          barIndex: 0,
          totalBars: 0,
        },
      });
    },
    [getState, dispatch, replayActiveRef],
  );
  const stopReplay = useCallback(() => endReplay(true), [endReplay]);

  // A session replays the bars of one chart/symbol/period. Without this guard
  // the interval would keep playing the OLD series on top of the new one. Owned
  // by the provider, like the interval itself: the session may outlive every
  // mounted useReplay.
  useEffect(() => {
    if (!getState().replay.isReplaying) return;
    endReplay(false);
  }, [
    getState,
    endReplay,
    shownChart,
    shownTicker,
    shownSpan,
    shownPeriodType,
  ]);

  // Provider owns the replay playback interval — clear it if the provider
  // unmounts (the hook no longer clears it on its own unmount, since the timer
  // is shared across instances).
  useEffect(() => {
    return () => {
      if (replayIntervalRef.current !== null) {
        clearInterval(replayIntervalRef.current);
        replayIntervalRef.current = null;
      }
    };
  }, []);

  return {
    replayIntervalRef,
    replaySavedDataRef,
    replayIndexRef,
    replayRestoreRef,
    stopReplay,
  };
}
