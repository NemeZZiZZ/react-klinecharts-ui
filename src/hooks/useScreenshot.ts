import { useCallback } from "react";
import {
  useKlinechartsUIDispatch,
  useKlinechartsUIState,
} from "../provider/ChartTerminalContext";

export interface UseScreenshotReturn {
  screenshotUrl: string | null;
  capture: () => void;
  download: (filename?: string) => void;
  clear: () => void;
}

export function useScreenshot(): UseScreenshotReturn {
  const state = useKlinechartsUIState("chart", "screenshotUrl", "theme");
  const { dispatch } = useKlinechartsUIDispatch();
  const { getState } = useKlinechartsUIDispatch();

  const capture = useCallback(() => {
    if (!state.chart) return;
    try {
      const url = state.chart.getConvertPictureUrl(true, "jpeg", state.theme === "dark" ? "#151517" : "#ffffff");
      dispatch({ type: "SET_SCREENSHOT_URL", url });
    } catch (error) {
      // canvas.toDataURL throws on a tainted canvas (a cross-origin image
      // drawn by an overlay/indicator figure) — surface as a console error,
      // not an exception in the consumer's click handler.
      console.error("Screenshot capture failed:", error);
    }
  }, [state.chart, state.theme, dispatch]);

  const download = useCallback(
    (filename = "chart-screenshot.jpg") => {
      // Read live so capture() followed by download() saves the new picture.
      const { screenshotUrl } = getState();
      if (!screenshotUrl) return;
      const link = document.createElement("a");
      link.href = screenshotUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    },
    [getState]
  );

  const clear = useCallback(() => {
    dispatch({ type: "SET_SCREENSHOT_URL", url: null });
  }, [dispatch]);

  return {
    screenshotUrl: state.screenshotUrl,
    capture,
    download,
    clear,
  };
}
