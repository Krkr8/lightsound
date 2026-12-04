import { mount } from "svelte";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "./styles/tokens.css";
import "./styles/base.css";
import App from "./App.svelte";

// Windows (Tauri): the backend runs in this page; on Linux the Electron preload provides it.
if ("__TAURI_INTERNALS__" in window) await (await import("./platform/tauri")).install();

mount(App, { target: document.getElementById("app")! });
