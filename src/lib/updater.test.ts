import { describe, expect, it } from "vitest";
import { isBusy, updateLabel } from "./updater.svelte";
import type { UpdateInfo } from "./ipc";

const info: UpdateInfo = { current: "0.1.0", latest: "0.2.0", available: true, notes: null, pageUrl: "", kind: "rpm", canInstall: true };

describe("updateLabel", () => {
  it("names the version on offer", () => {
    expect(updateLabel("available", info, null)).toBe("Update to 0.2.0");
    expect(updateLabel("available", null, null)).toBe("Update");
  });
  it("shows download progress as a whole percentage", () => {
    expect(updateLabel("downloading", info, { stage: "downloading", downloaded: 0, total: 0 })).toBe("Downloading 0%");
    expect(updateLabel("downloading", info, { stage: "downloading", downloaded: 999, total: 1000 })).toBe("Downloading 99%");
    expect(updateLabel("downloading", info, { stage: "downloading", downloaded: 2000, total: 1000 })).toBe("Downloading 100%");
    expect(updateLabel("downloading", info, null)).toBe("Downloading 0%");
  });
  it("covers the other phases", () => {
    expect(updateLabel("idle", null, null)).toBe("Check for updates");
    expect(updateLabel("current", info, null)).toBe("Up to date");
    expect(updateLabel("installing", info, null)).toBe("Installing…");
    expect(updateLabel("error", info, null)).toBe("Update failed");
  });
});

describe("isBusy", () => {
  it("blocks a second press while work is running", () => {
    expect(isBusy("downloading")).toBe(true);
    expect(isBusy("installing")).toBe(true);
    expect(isBusy("available")).toBe(false);
    expect(isBusy("error")).toBe(false);
  });
});
