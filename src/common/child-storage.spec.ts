/** Saved learner state is namespaced per game and per child. */
function load(search: string) {
  jest.resetModules();
  window.history.replaceState({}, "", "/" + search);
  return require("./child-storage") as typeof import("./child-storage");
}

describe("child-storage", () => {
  beforeEach(() => localStorage.clear());

  it("uses game-prefixed keys when no cr_child_id is given", () => {
    const { childStorage } = load("?cr_lang=english");
    childStorage.setItem("englishgamePlayedInfo", "[1]");
    expect(localStorage.getItem("mm:englishgamePlayedInfo")).toBe("[1]");
    expect(localStorage.getItem("englishgamePlayedInfo")).toBeNull();
  });

  it("namespaces learner keys per child", () => {
    const a = load("?cr_child_id=A");
    a.childStorage.setItem("englishgamePlayedInfo", "[1,2]");
    const b = load("?cr_child_id=B");
    expect(b.childStorage.getItem("englishgamePlayedInfo")).toBeNull();
    b.childStorage.setItem("englishgamePlayedInfo", "[9]");
    expect(load("?cr_child_id=A").childStorage.getItem("englishgamePlayedInfo")).toBe("[1,2]");
    expect(localStorage.getItem("cr:A:mm:englishgamePlayedInfo")).toBe("[1,2]");
  });

  it("never reads another game's un-prefixed keys", () => {
    localStorage.setItem("englishgamePlayedInfo", "[1,2,3]");
    expect(load("?cr_lang=english").childStorage.getItem("englishgamePlayedInfo")).toBeNull();
    expect(load("?cr_child_id=A&cr_legacy_owner=1").childStorage.getItem("englishgamePlayedInfo")).toBeNull();
  });
});
