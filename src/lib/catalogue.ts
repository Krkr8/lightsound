import { api } from "./ipc";
import { DAY, kept } from "./saved";

/** Albums and artists, which hardly ever change: kept on this computer for a while. */
export const catalogue = {
  album: (id: string) => kept(`album ${id}`, 7 * DAY, () => api.album(id)),
  artist: (id: string) => kept(`artist ${id}`, DAY, () => api.artist(id)),
  /** The first page of an artist's releases. */
  releases: (id: string, groups: string) => kept(`releases ${id} ${groups}`, DAY, () => api.artistAlbums(id, groups, 0)),
  topTracks: (id: string) => kept(`top ${id}`, DAY, () => api.artistTopTracks(id)),
  listeners: (id: string) => kept(`listeners ${id}`, DAY, () => api.artistListeners(id)),
};
