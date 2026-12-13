/**
 * Haptic feedback: the one place the guest app asks the device to vibrate.
 *
 * Only the standard Vibration API (`navigator.vibrate`) is used. It works on Android (Chrome, Edge, Samsung
 * Internet); iOS Safari and desktop browsers have no web haptics, so there every call is a silent no-op and
 * the visual feedback (press, pop, check mark) carries the interaction alone. Nothing here can throw.
 *
 * Rules:
 * - only on a touch device (coarse pointer) that has already been touched (no browser intervention warning);
 * - never twice for one gesture: within MIN_GAP_MS only a stronger kind may replace a weaker one, and the
 *   same success/warning is not repeated within SAME_KIND_GAP_MS (e.g. a re-render or a double mount);
 * - the guest can turn it off (stored on the device, `HAPTICS_STORAGE_KEY`).
 */

export type HapticKind = "select" | "tap" | "success" | "warning";

/** Short, quiet pulses (ms). Success: two light taps; warning: two firmer ones. */
export const HAPTIC_PATTERNS: Record<HapticKind, number | number[]> = {
  select: 6,
  tap: 10,
  success: [10, 60, 14],
  warning: [16, 80, 16],
};

const STRENGTH: Record<HapticKind, number> = { select: 0, tap: 1, warning: 2, success: 2 };

/** Two pulses closer than this belong to one gesture. */
export const MIN_GAP_MS = 90;
/** The same success or warning is not repeated within this window. */
export const SAME_KIND_GAP_MS = 700;
export const HAPTICS_STORAGE_KEY = "agora-fit:haptics";

/** What the layer reads from the browser; injectable for tests. */
export type HapticEnv = {
  navigator?: {
    vibrate?: (pattern: number | number[]) => boolean;
    userActivation?: { hasBeenActive: boolean };
  };
  matchMedia?: (query: string) => { matches: boolean };
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  now: () => number;
};

function browserEnv(): HapticEnv | null {
  if (typeof window === "undefined" || typeof navigator === "undefined") return null;
  let storage: HapticEnv["storage"];
  try {
    storage = window.localStorage; // can throw (blocked storage, some private modes)
  } catch {
    storage = undefined;
  }
  return {
    navigator: navigator as HapticEnv["navigator"],
    matchMedia: typeof window.matchMedia === "function" ? (q) => window.matchMedia(q) : undefined,
    storage,
    now: () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
  };
}

export function createHaptics(getEnv: () => HapticEnv | null = browserEnv) {
  let last: { kind: HapticKind; at: number } | null = null;

  /** The device can vibrate from a web page (Android touch device). */
  function supported(): boolean {
    const env = getEnv();
    if (!env?.navigator || typeof env.navigator.vibrate !== "function") return false;
    try {
      return env.matchMedia?.("(pointer: coarse)").matches === true;
    } catch {
      return false;
    }
  }

  /** On unless the guest turned it off on this device. */
  function enabled(): boolean {
    try {
      return getEnv()?.storage?.getItem(HAPTICS_STORAGE_KEY) !== "off";
    } catch {
      return true;
    }
  }

  function setEnabled(on: boolean) {
    try {
      const storage = getEnv()?.storage;
      if (on) storage?.removeItem(HAPTICS_STORAGE_KEY);
      else storage?.setItem(HAPTICS_STORAGE_KEY, "off");
    } catch {
      /* storage unavailable: the choice lasts for this page only */
    }
  }

  /** Ask for one pulse. Returns whether the device was asked to vibrate. */
  function haptic(kind: HapticKind): boolean {
    const env = getEnv();
    if (!env || !supported() || !enabled()) return false;
    const nav = env.navigator!;
    // Chrome refuses (with a console warning) until the page has been touched.
    if (nav.userActivation && !nav.userActivation.hasBeenActive) return false;
    const now = env.now();
    if (last) {
      const gap = now - last.at;
      if (gap < MIN_GAP_MS && STRENGTH[kind] <= STRENGTH[last.kind]) return false;
      if (kind === last.kind && STRENGTH[kind] >= 2 && gap < SAME_KIND_GAP_MS) return false;
    }
    try {
      const ok = nav.vibrate!(HAPTIC_PATTERNS[kind]);
      if (ok === false) return false;
    } catch {
      return false;
    }
    last = { kind, at: now };
    return true;
  }

  return { haptic, supported, enabled, setEnabled };
}

const shared = createHaptics();

export const haptic = shared.haptic;
export const hapticsSupported = shared.supported;
export const hapticsEnabled = shared.enabled;
export const setHapticsEnabled = shared.setEnabled;

/** Read from `data-haptic` on tappable elements (see InteractionLayer). */
export function isHapticKind(value: string | null | undefined): value is HapticKind {
  return value === "select" || value === "tap" || value === "success" || value === "warning";
}
