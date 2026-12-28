/**
 * Which chart on the page answers the window-level hotkeys. Every provider
 * listens on `window`, so without a shared answer one Ctrl+Z would undo in all
 * of them. The chart the user last clicked or edited wins; until there is one,
 * the first mounted provider able to handle hotkeys does.
 */
export interface HotkeyTarget {
  canHandle: () => boolean;
}

const targets: HotkeyTarget[] = [];
let active: HotkeyTarget | null = null;

/** Returns the unregister function. */
export function registerHotkeyTarget(target: HotkeyTarget): () => void {
  targets.push(target);
  return () => {
    const index = targets.indexOf(target);
    if (index !== -1) targets.splice(index, 1);
    if (active === target) active = null;
  };
}

export function activateHotkeyTarget(target: HotkeyTarget): void {
  if (targets.includes(target)) active = target;
}

export function isHotkeyTarget(target: HotkeyTarget): boolean {
  return (active ?? targets.find((t) => t.canHandle())) === target;
}

/**
 * The letter a keystroke stands for. `key` follows the layout (so QWERTZ users
 * press their own Z) but is upper-cased by Shift/CapsLock and is not Latin on
 * e.g. Cyrillic layouts, where the physical key is the only usable answer.
 */
export function hotkeyLetter(e: KeyboardEvent): string | null {
  const key = e.key.toLowerCase();
  if (/^[a-z]$/.test(key)) return key;
  if (/^[\x20-\x7e]$/.test(key)) return null;
  return /^Key([A-Z])$/.exec(e.code)?.[1].toLowerCase() ?? null;
}
