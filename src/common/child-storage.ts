/**
 * Saved learner state, namespaced per game and per child.
 *
 * Inside the Curious Reader container every game is loaded from `file://`,
 * and all `file://` pages can share one localStorage. Learner keys therefore
 * carry a game prefix so Math Monster never reads or overwrites the progress
 * of another game (notably Feed The Monster, whose key names it inherited).
 *
 * The container also adds `cr_child_id=<id>` to the launch URL when several
 * children share a device. With an id present, learner keys are stored as
 * `cr:<id>:mm:<key>`; without one, as `mm:<key>`.
 *
 * Device state (asset cache flags, content versions, PWA status) is NOT routed
 * through here.
 */

const params = new URLSearchParams(window.location.search);

export const childId: string = params.get("cr_child_id") || "";

const GAME_PREFIX = "mm:";
const NAMESPACE_PREFIX = "cr:";

export const childKey = (key: string): string =>
  childId
    ? `${NAMESPACE_PREFIX}${childId}:${GAME_PREFIX}${key}`
    : `${GAME_PREFIX}${key}`;

export const childStorage = {
  getItem: (key: string): string | null => localStorage.getItem(childKey(key)),
  setItem: (key: string, value: string): void =>
    localStorage.setItem(childKey(key), value),
  removeItem: (key: string): void => localStorage.removeItem(childKey(key)),
};
