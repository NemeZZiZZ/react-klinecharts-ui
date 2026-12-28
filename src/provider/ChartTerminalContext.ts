import {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  KlinechartsUIState,
  KlinechartsUIContextValue,
  KlinechartsUIDispatchValue,
} from "./types";

export const KlinechartsUIStateContext =
  createContext<KlinechartsUIState | null>(null);

export const KlinechartsUIDispatchContext =
  createContext<KlinechartsUIDispatchValue | null>(null);

/**
 * @internal
 * Reads only the stable dispatch slice. Hooks that use this won't re-render
 * when chart state changes (e.g. symbol, period, isLoading).
 */
export function useKlinechartsUIDispatch(): KlinechartsUIDispatchValue {
  const ctx = useContext(KlinechartsUIDispatchContext);
  if (!ctx) {
    throw new Error(
      "useKlinechartsUI must be used within a <KlinechartsUIProvider>"
    );
  }
  return ctx;
}

/**
 * Primary hook — returns the full combined context value.
 * Re-renders on every state change; inside the package use
 * `useKlinechartsUIState` and `useKlinechartsUIDispatch` instead.
 */
export function useKlinechartsUI(): KlinechartsUIContextValue {
  const state = useContext(KlinechartsUIStateContext);
  const dispatch = useContext(KlinechartsUIDispatchContext);
  if (!state || !dispatch) {
    throw new Error(
      "useKlinechartsUI must be used within a <KlinechartsUIProvider>"
    );
  }
  return { state, ...dispatch };
}

/**
 * The listed fields of the provider state. Unlike `useKlinechartsUI`, the
 * component re-renders only when one of them changes. `keys` must be the same
 * on every render.
 *
 * @internal
 */
export function useKlinechartsUIState<K extends keyof KlinechartsUIState>(
  ...keys: K[]
): Pick<KlinechartsUIState, K> {
  const { stateStore } = useKlinechartsUIDispatch();
  const [pick] = useState(() => createPicker(keys));
  const getSnapshot = () => pick(stateStore.get());
  return useSyncExternalStore(stateStore.subscribe, getSnapshot, getSnapshot);
}

/** Returns the previous object while the picked fields stay identical. */
function createPicker<K extends keyof KlinechartsUIState>(keys: K[]) {
  let last: Pick<KlinechartsUIState, K> | null = null;
  return (state: KlinechartsUIState): Pick<KlinechartsUIState, K> => {
    const previous = last;
    if (previous && keys.every((key) => Object.is(previous[key], state[key]))) {
      return previous;
    }
    const next = {} as Pick<KlinechartsUIState, K>;
    for (const key of keys) next[key] = state[key];
    last = next;
    return next;
  };
}
