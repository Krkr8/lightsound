import { mount } from "svelte";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "./styles/tokens.css";
import "./styles/base.css";
import App from "./App.svelte";
import { api } from "./lib/ipc";

// Windows (Tauri): the backend runs in this page; on Linux the Electron preload provides it.
if ("__TAURI_INTERNALS__" in window) await (await import("./platform/tauri")).install();

// For bug reports (Settings, About); nothing is sent anywhere.
const failed = (what: unknown) => void api.logError(what instanceof Error ? `${what.message} ${what.stack?.split("\n")[1]?.trim() ?? ""}` : String(what)).catch(() => {});
window.addEventListener("error", (e) => failed(e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => failed(e.reason));

mount(App, { target: document.getElementById("app")! });
