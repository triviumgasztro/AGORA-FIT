import { describe, expect, it, vi } from "vitest";
import {
  HAPTICS_STORAGE_KEY,
  HAPTIC_PATTERNS,
  MIN_GAP_MS,
  SAME_KIND_GAP_MS,
  createHaptics,
  haptic,
  isHapticKind,
  type HapticEnv,
} from "../interaction/haptics";

/** A fake browser: Android phone by default (vibrate + coarse pointer + touched page). */
type Vibrate = (pattern: number | number[]) => boolean;
function device(
  over: { vibrate?: Vibrate | null; coarse?: boolean; touched?: boolean | null; storage?: HapticEnv["storage"] | null } = {},
) {
  let clock = 1_000;
  const store = new Map<string, string>();
  const vibrate = over.vibrate === null ? undefined : (over.vibrate ?? vi.fn<Vibrate>(() => true));
  const env: HapticEnv = {
    navigator: {
      vibrate,
      userActivation: over.touched === null ? undefined : { hasBeenActive: over.touched ?? true },
    },
    matchMedia: (q) => ({ matches: q === "(pointer: coarse)" ? (over.coarse ?? true) : false }),
    storage:
      over.storage === null
        ? undefined
        : (over.storage ?? {
            getItem: (k) => store.get(k) ?? null,
            setItem: (k, v) => void store.set(k, v),
            removeItem: (k) => void store.delete(k),
          }),
    now: () => clock,
  };
  const h = createHaptics(() => env);
  return { ...h, vibrate, store, tick: (ms: number) => (clock += ms) };
}

describe("haptic layer – device support", () => {
  it("iOS Safari (no Vibration API): a silent no-op, nothing throws", () => {
    const d = device({ vibrate: null });
    expect(d.supported()).toBe(false);
    expect(d.haptic("tap")).toBe(false);
    expect(d.haptic("success")).toBe(false);
  });

  it("desktop (vibrate exists, fine pointer): never asks the motor", () => {
    const d = device({ coarse: false });
    expect(d.supported()).toBe(false);
    expect(d.haptic("tap")).toBe(false);
    expect(d.vibrate).not.toHaveBeenCalled();
  });

  it("Android: the pattern of the kind", () => {
    const d = device();
    expect(d.supported()).toBe(true);
    expect(d.haptic("tap")).toBe(true);
    expect(d.vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.tap);
    d.tick(1_000);
    expect(d.haptic("success")).toBe(true);
    expect(d.vibrate).toHaveBeenLastCalledWith(HAPTIC_PATTERNS.success);
  });

  it("not before the first touch (no browser intervention warning)", () => {
    const d = device({ touched: false });
    expect(d.haptic("tap")).toBe(false);
    expect(d.vibrate).not.toHaveBeenCalled();
  });

  it("browsers without userActivation still work", () => {
    const d = device({ touched: null });
    expect(d.haptic("tap")).toBe(true);
  });

  it("server rendering (no window): false, no throw", () => {
    const h = createHaptics(() => null);
    expect(h.supported()).toBe(false);
    expect(h.haptic("tap")).toBe(false);
    expect(() => h.setEnabled(false)).not.toThrow();
    // The shared instance under Node (no window) as well.
    expect(haptic("success")).toBe(false);
  });

  it("a throwing or refusing vibrate is swallowed", () => {
    const throwing = device({ vibrate: vi.fn<Vibrate>(() => {
        throw new Error("blocked");
      }) });
    expect(throwing.haptic("tap")).toBe(false);
    const refusing = device({ vibrate: vi.fn<Vibrate>(() => false) });
    expect(refusing.haptic("tap")).toBe(false);
    // A refused pulse does not block the next one.
    refusing.tick(10);
    expect(refusing.haptic("tap")).toBe(false);
    expect(refusing.vibrate).toHaveBeenCalledTimes(2);
  });
});

describe("haptic layer – no double or too frequent pulses", () => {
  it("one gesture, one pulse: the same kind within MIN_GAP_MS is dropped", () => {
    const d = device();
    expect(d.haptic("tap")).toBe(true);
    d.tick(MIN_GAP_MS - 1);
    expect(d.haptic("tap")).toBe(false);
    expect(d.haptic("select")).toBe(false);
    d.tick(2);
    expect(d.haptic("tap")).toBe(true);
    expect(d.vibrate).toHaveBeenCalledTimes(2);
  });

  it("a stronger kind replaces a weaker one of the same gesture (tap → warning)", () => {
    const d = device();
    d.haptic("tap");
    d.tick(5);
    expect(d.haptic("warning")).toBe(true);
    expect(d.vibrate).toHaveBeenLastCalledWith(HAPTIC_PATTERNS.warning);
  });

  it("success is not repeated within SAME_KIND_GAP_MS (re-render, double mount)", () => {
    const d = device();
    expect(d.haptic("success")).toBe(true);
    d.tick(SAME_KIND_GAP_MS - 1);
    expect(d.haptic("success")).toBe(false);
    d.tick(2);
    expect(d.haptic("success")).toBe(true);
  });

  it("taps in a quick but deliberate sequence (> MIN_GAP_MS apart) each give one pulse", () => {
    const d = device();
    for (let i = 0; i < 5; i++) {
      expect(d.haptic("select")).toBe(true);
      d.tick(MIN_GAP_MS + 10);
    }
    expect(d.vibrate).toHaveBeenCalledTimes(5);
  });
});

describe("haptic layer – the guest's choice", () => {
  it("turned off: silent; on again: pulses", () => {
    const d = device();
    d.setEnabled(false);
    expect(d.store.get(HAPTICS_STORAGE_KEY)).toBe("off");
    expect(d.enabled()).toBe(false);
    expect(d.haptic("tap")).toBe(false);
    d.setEnabled(true);
    expect(d.store.has(HAPTICS_STORAGE_KEY)).toBe(false);
    expect(d.haptic("tap")).toBe(true);
  });

  it("blocked storage: on by default, the switch does not throw", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: () => { throw new Error("denied"); } };
    const d = device({ storage: broken });
    expect(d.enabled()).toBe(true);
    expect(() => d.setEnabled(false)).not.toThrow();
    expect(d.haptic("tap")).toBe(true);
    const none = device({ storage: null });
    expect(none.enabled()).toBe(true);
  });

  it("data-haptic values are checked", () => {
    expect(isHapticKind("tap")).toBe(true);
    expect(isHapticKind("success")).toBe(true);
    expect(isHapticKind("rumble")).toBe(false);
    expect(isHapticKind(null)).toBe(false);
  });
});
