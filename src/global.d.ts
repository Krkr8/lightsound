export {};

declare global {
  interface Window {
    /** Exposed by the Electron preload script; absent in a plain browser. */
    lightsound?: {
      invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown>;
      listen(event: string, cb: (payload: unknown) => void): () => void;
      openExternal(url: string): Promise<void>;
      version(): Promise<string>;
      setFullscreen(on: boolean): Promise<void>;
    };
  }
}
