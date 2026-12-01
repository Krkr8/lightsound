import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  libraryContains: vi.fn(async (uris: string[]) => uris.map((u) => u.endsWith("1"))),
  saveToLibrary: vi.fn(async (_uris: string[]) => {}),
  removeFromLibrary: vi.fn(async (_uris: string[]) => {}),
}));
vi.mock("./ipc", () => ({ api }));

import { LikesStore } from "./likes.svelte";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("LikesStore", () => {
  beforeEach(() => vi.clearAllMocks());

  it("batches checks from the same tick into one request and skips known URIs", async () => {
    const likes = new LikesStore();
    likes.ensure(["t:1", "t:2"]);
    likes.ensure(["t:2", "t:3"]);
    await flush();
    expect(api.libraryContains).toHaveBeenCalledTimes(1);
    expect(api.libraryContains).toHaveBeenCalledWith(["t:1", "t:2", "t:3"], { automatic: true });
    expect(likes.has("t:1")).toBe(true);
    expect(likes.has("t:2")).toBe(false);
    likes.ensure(["t:1", "t:3"]);
    await flush();
    expect(api.libraryContains).toHaveBeenCalledTimes(1);
  });

  it("does not ask for URIs already marked", async () => {
    const likes = new LikesStore();
    likes.mark(["t:9"], true);
    likes.ensure(["t:9"]);
    await flush();
    expect(api.libraryContains).not.toHaveBeenCalled();
    expect(likes.has("t:9")).toBe(true);
  });

  it("toggles optimistically and reverts when the request fails", async () => {
    const likes = new LikesStore();
    likes.mark(["t:5"], false);
    await likes.toggle("t:5");
    expect(api.saveToLibrary).toHaveBeenCalledWith(["t:5"]);
    expect(likes.has("t:5")).toBe(true);

    api.removeFromLibrary.mockRejectedValueOnce("HTTP 500");
    await expect(likes.toggle("t:5")).rejects.toBe("HTTP 500");
    expect(likes.has("t:5")).toBe(true);
  });

  it("allows a retry after a failed check", async () => {
    const likes = new LikesStore();
    api.libraryContains.mockRejectedValueOnce("offline");
    likes.ensure(["t:1"]);
    await flush();
    expect(likes.known("t:1")).toBe(false);
    likes.ensure(["t:1"]);
    await flush();
    expect(likes.has("t:1")).toBe(true);
  });
});
