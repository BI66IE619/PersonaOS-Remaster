import { createStore } from "./create-store";

/**
 * Device-local UI preferences. Not synced: they describe how this device's
 * screens should look, not anything about the account.
 */
export type UiPrefs = {
  /** Vitals' "How'd today go" panel and its Home prompt are hidden. */
  hideCheckIn: boolean;
};

const EMPTY: UiPrefs = { hideCheckIn: false };

function revive(raw: unknown): UiPrefs {
  if (!raw || typeof raw !== "object") return EMPTY;
  const o = raw as Record<string, unknown>;
  return { hideCheckIn: o.hideCheckIn === true };
}

const store = createStore<UiPrefs>("personaos:ui-prefs", EMPTY, revive);

/* Stable identity, since useSyncExternalStore compares snapshots by reference. */
const SERVER: UiPrefs = { hideCheckIn: false };

export const getServerSnapshot = (): UiPrefs => SERVER;
export const getSnapshot = store.getSnapshot;
export const subscribe = store.subscribe;

export function setCheckInHidden(hidden: boolean) {
  store.update((s) => (s.hideCheckIn === hidden ? s : { ...s, hideCheckIn: hidden }));
}
