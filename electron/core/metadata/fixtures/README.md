# Metadata fixtures

Raw protobuf responses from Spotify's metadata service, captured with `../probe.ts` on
2026-12-01:

| File | Request |
|---|---|
| `artist.bin` | `metadata/4/artist/` for Radiohead (`4Z8W4fKeB5YxbusRsdQVPb`) |
| `track-creep.bin` | `metadata/4/track/` for that artist's first top track |
| `track-playlist.bin` | `metadata/4/track/` for the first track of `playlist.bin` |
| `playlist.bin` | `playlist/v2/playlist/37i9dQZF1DXcBWIGoYBM5M` (an editorial playlist) |

The account's country code was replaced with `US` (same length, so the encoding stays valid).
