import { describe, expect, it } from "vitest";
import { matchShortcut, SHORTCUT_SECTIONS, type KeyInput } from "./shortcuts";

const key = (code: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  key: "", code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false,
  targetIsEditable: false, targetIsControl: false, ...mods,
});

describe("matchShortcut", () => {
  it("space_toggles_play", () => expect(matchShortcut(key("Space"), false)).toBe("playPause"));
  it("space_in_editable_does_nothing", () => expect(matchShortcut(key("Space", { targetIsEditable: true }), false)).toBeNull());
  it("space_on_a_button_presses_the_button", () => expect(matchShortcut(key("Space", { targetIsControl: true }), false)).toBeNull());
  it("ctrl_right_is_next", () => expect(matchShortcut(key("ArrowRight", { ctrlKey: true }), false)).toBe("next"));
  it("ctrl_arrows_in_a_text_field_move_the_cursor", () =>
    expect(matchShortcut(key("ArrowRight", { ctrlKey: true, targetIsEditable: true }), false)).toBeNull());
  it("shift_left_seeks_back", () => expect(matchShortcut(key("ArrowLeft", { shiftKey: true }), false)).toBe("seekBack"));
  it("alt_left_is_back", () => expect(matchShortcut(key("ArrowLeft", { altKey: true }), false)).toBe("back"));
  it("ctrl_k_is_search_even_in_editable", () =>
    expect(matchShortcut(key("KeyK", { ctrlKey: true, targetIsEditable: true }), false)).toBe("search"));
  it("uses the physical key, so other keyboard layouts work", () =>
    expect(matchShortcut({ ...key("KeyB", { altKey: true, shiftKey: true }), key: "لا" }, false)).toBe("like"));
  it("alt_shift_digits_pick_library_views", () => {
    expect(matchShortcut(key("Digit1", { altKey: true, shiftKey: true }), false)).toBe("libraryPlaylists");
    expect(matchShortcut(key("Digit0", { altKey: true, shiftKey: true }), false)).toBe("library");
  });
  it("ctrl_slash_and_ctrl_question_open_help", () => {
    expect(matchShortcut(key("Slash", { ctrlKey: true }), false)).toBe("help");
    expect(matchShortcut(key("Slash", { ctrlKey: true, shiftKey: true }), false)).toBe("help");
  });
  it("mac uses cmd instead of ctrl", () => {
    expect(matchShortcut(key("KeyS", { metaKey: true }), true)).toBe("shuffle");
    expect(matchShortcut(key("KeyS", { ctrlKey: true }), true)).toBeNull();
  });
  it("extra modifiers don't match", () => expect(matchShortcut(key("KeyS", { ctrlKey: true, altKey: true }), false)).toBeNull());
  it("unknown_combo_is_null", () => expect(matchShortcut(key("KeyQ"), false)).toBeNull());
});

describe("SHORTCUT_SECTIONS", () => {
  it("lists every action once", () => {
    const all = SHORTCUT_SECTIONS.flatMap((s) => s.items);
    const actions = all.map((i) => i.action).filter((a) => a !== null);
    expect(new Set(actions).size).toBe(actions.length);
    expect(new Set(all.map((i) => i.label)).size).toBe(all.length);
  });
});
