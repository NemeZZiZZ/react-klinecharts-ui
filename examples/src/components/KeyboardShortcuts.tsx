import { useEffect } from "react";
import { useDrawingTools } from "react-klinecharts-ui";

/**
 * Global keyboard shortcuts for the terminal:
 * - Escape — deselect the active drawing tool
 *
 * Undo/redo (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y) is handled by the provider while a
 * `useUndoRedo` consumer is mounted, so it must not be repeated here.
 */
export function KeyboardShortcuts() {
  const { activeTool, clearActiveTool } = useDrawingTools();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "Escape" && activeTool) {
        e.preventDefault();
        clearActiveTool();
      }
    };

    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [activeTool, clearActiveTool]);

  return null;
}
