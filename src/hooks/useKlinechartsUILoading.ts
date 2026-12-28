import { useKlinechartsUIState } from "../provider/ChartTerminalContext";

export interface UseKlinechartsUILoadingReturn {
  isLoading: boolean;
}

export function useKlinechartsUILoading(): UseKlinechartsUILoadingReturn {
  const state = useKlinechartsUIState("isLoading");
  return { isLoading: state.isLoading };
}
