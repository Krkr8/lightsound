import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

// Exactly the window.lightsound shape; no raw ipcRenderer is exposed.
contextBridge.exposeInMainWorld("lightsound", {
  invoke: (cmd: string, args?: Record<string, unknown>): Promise<unknown> =>
    ipcRenderer.invoke("ls:invoke", String(cmd), args ?? {}),
  listen: (event: string, cb: (payload: unknown) => void): (() => void) => {
    const name = String(event);
    const wrapper = (_e: IpcRendererEvent, ev: string, payload: unknown) => {
      if (ev === name) cb(payload);
    };
    ipcRenderer.on("ls:event", wrapper);
    return () => {
      ipcRenderer.removeListener("ls:event", wrapper);
    };
  },
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke("ls:open-external", String(url)),
  version: (): Promise<string> => ipcRenderer.invoke("ls:version"),
  setFullscreen: (on: boolean): Promise<void> => ipcRenderer.invoke("ls:fullscreen", !!on),
});
