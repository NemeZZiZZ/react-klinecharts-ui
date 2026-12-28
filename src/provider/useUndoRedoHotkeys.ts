import { useEffect, type MutableRefObject } from "react";
import {
  activateHotkeyTarget,
  hotkeyLetter,
  isHotkeyTarget,
  registerHotkeyTarget,
  type HotkeyTarget,
} from "./hotkeyTarget";
import type {
  KlinechartsUIState,
  UndoRedoInstance,
  UndoRedoStore,
} from "./types";

interface UndoRedoHotkeysParams {
  getState: () => KlinechartsUIState;
  fullscreenContainerRef: MutableRefObject<HTMLElement | null>;
  undoRedoInstancesRef: MutableRefObject<UndoRedoInstance[]>;
  undoRedoStore: UndoRedoStore;
}

/**
 * Provider owns the undo/redo hotkeys: one window listener for the whole
 * chart, driving the owning useUndoRedo instance (registry[0]). Previously
 * every instance added its own listener and all but the owner bailed out at
 * the top of the handler — N listeners doing one instance's worth of work,
 * and a single Ctrl+Z was one keystroke away from being applied twice if the
 * ownership guard ever slipped.
 * With several charts on the page only the one last clicked or edited reacts.
 */
export function useUndoRedoHotkeys({
  getState,
  fullscreenContainerRef,
  undoRedoInstancesRef,
  undoRedoStore,
}: UndoRedoHotkeysParams): void {
  useEffect(() => {
    const hotkeyTarget: HotkeyTarget = {
      canHandle: () => undoRedoInstancesRef.current.length > 0,
    };
    const unregister = registerHotkeyTarget(hotkeyTarget);

    const handlePointerDown = (e: PointerEvent) => {
      const node = e.target as Node | null;
      if (
        fullscreenContainerRef.current?.contains(node) ||
        getState().chart?.getDom()?.contains(node)
      ) {
        activateHotkeyTarget(hotkeyTarget);
      }
    };

    // An emptied history (symbol change, layout load) is not a user edit.
    const unsubscribe = undoRedoStore.subscribe(() => {
      if (
        undoRedoStore.getUndoStack().length > 0 ||
        undoRedoStore.getRedoStack().length > 0
      ) {
        activateHotkeyTarget(hotkeyTarget);
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (!e.ctrlKey && !e.metaKey) return;

      const owner = undoRedoInstancesRef.current[0];
      if (!owner || !isHotkeyTarget(hotkeyTarget)) return;

      // Don't hijack native text undo/redo: typing in a symbol search, layout
      // rename, indicator params or the script editor must keep the browser's
      // own Ctrl+Z/Ctrl+Y instead of removing drawings from the chart.
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      const letter = hotkeyLetter(e);
      if (letter === "z" && !e.shiftKey) {
        e.preventDefault();
        owner.undo();
      } else if (letter === "y" || letter === "z") {
        e.preventDefault();
        owner.redo();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    // Capture: chart and overlay handlers may stop propagation.
    window.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown, true);
      unsubscribe();
      unregister();
    };
  }, [getState, fullscreenContainerRef, undoRedoInstancesRef, undoRedoStore]);
}
