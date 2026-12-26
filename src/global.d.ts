export {};

declare global {
  interface Window {
    /** Exposed by the Electron preload script; absent in a plain browser. */
    lightsound?: {
      invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown>;
      listen(event: string, cb: (payload: unknown) => void): () => void;
      /** ISO country code from the system's settings, or "" (Linux only). */
      region?: string;
      openExternal(url: string): Promise<void>;
      version(): Promise<string>;
      setFullscreen(on: boolean): Promise<void>;
      /**
       * Windows only: the app shell publishes the media session (the flyout). Absent on Linux,
       * where the session lives in Spotify's player iframe.
       */
      media?: {
        update(state: import("./lib/mediaSession").MediaRelayState): void;
        onAction(cb: (action: unknown) => void): () => void;
      };
      /**
       * Windows only: makes the page visible while its window stays closed or minimized, and back
       * (src/lib/firstPlay.ts).
       */
      wakePage?(on: boolean): void;
    };
  }
}
