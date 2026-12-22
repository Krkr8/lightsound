/** Whether anyone can see this page: false while the window is minimized or closed to the tray. */
class Page {
  visible = $state(typeof document === "undefined" || !document.hidden);

  constructor() {
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { this.visible = !document.hidden; });
  }
}

export const page = new Page();
