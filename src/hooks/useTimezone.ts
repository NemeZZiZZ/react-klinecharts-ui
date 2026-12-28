import { useCallback, useMemo } from "react";
import {
  useKlinechartsUIDispatch,
  useKlinechartsUIState,
} from "../provider/ChartTerminalContext";
import { getTimezoneOffset, TIMEZONES } from "../data/timezones";

export interface TimezoneItem {
  key: string;
  localeKey: string;
  /** Current UTC offset of the zone, e.g. `UTC+2`, `UTC-8` or `UTC+5:30`. */
  offset: string;
}

export interface UseTimezoneReturn {
  timezones: TimezoneItem[];
  activeTimezone: string;
  setTimezone: (timezone: string) => void;
}

export function useTimezone(): UseTimezoneReturn {
  const state = useKlinechartsUIState("chart", "timezone");
  const { dispatch } = useKlinechartsUIDispatch();

  const timezones = useMemo(
    () =>
      TIMEZONES.map((tz) => ({
        key: tz.key,
        localeKey: tz.localeKey,
        offset: getTimezoneOffset(tz.key),
      })),
    []
  );

  const setTimezone = useCallback(
    (timezone: string) => {
      state.chart?.setTimezone(timezone);
      dispatch({ type: "SET_TIMEZONE", timezone });
    },
    [state.chart, dispatch]
  );

  return {
    timezones,
    activeTimezone: state.timezone,
    setTimezone,
  };
}
