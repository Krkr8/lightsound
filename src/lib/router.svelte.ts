export type Route = { name: "home" } | { name: "playlist"; id: string } | { name: "search"; q: string } | { name: "library" } | { name: "liked" } | { name: "album"; id: string; /** A song to mark, by URI. */ song?: string } | { name: "artist"; id: string } | { name: "settings" } | { name: "section"; id: HomeSection } | { name: "lyrics" };
export type HomeSection = "recent" | "artists" | "tracks";

export function routeForUri(uri: string): Route | null {
  const match = /^spotify:(album|artist|playlist):([^:]+)$/.exec(uri);
  if (!match) return null;
  return { name: match[1] as "album" | "artist" | "playlist", id: match[2] };
}

function same(a: Route, b: Route): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** One visit of a page: where it was scrolled to and what it had loaded, for coming back to it. */
export interface Entry { readonly route: Route; scroll: number; kept: Map<string, unknown> }
const visit = (route: Route): Entry => ({ route, scroll: 0, kept: new Map() });
/** Visits further away than this keep their place in the list, but not their data. */
const NEAR = 10;

/** History-stack router with back/forward, like a browser. */
export class Router {
  #stack = $state.raw<Entry[]>([visit({ name: "home" })]);
  #index = $state(0);

  get current(): Route {
    return this.entry.route;
  }
  /** The visit on screen. */
  get entry(): Entry {
    return this.#stack[this.#index];
  }
  get canBack(): boolean {
    return this.#index > 0;
  }
  get canForward(): boolean {
    return this.#index < this.#stack.length - 1;
  }

  go(route: Route): void {
    if (same(route, this.current)) return;
    this.#stack = [...this.#stack.slice(0, this.#index + 1), visit(route)];
    this.#index = this.#stack.length - 1;
    this.#stack.forEach((e, i) => { if (Math.abs(i - this.#index) > NEAR) e.kept.clear(); });
  }
  replace(route: Route): void {
    if (same(route, this.current)) return;
    this.#stack = [...this.#stack.slice(0, this.#index), visit(route), ...this.#stack.slice(this.#index + 1)];
  }
  /** Another account may sign in next: nothing visited so far is left. */
  reset(): void {
    this.#stack = [visit({ name: "home" })];
    this.#index = 0;
  }
  back(): void {
    if (this.canBack) this.#index -= 1;
  }
  forward(): void {
    if (this.canForward) this.#index += 1;
  }
}

export const router = new Router();
