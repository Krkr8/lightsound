export type Route = { name: "home" } | { name: "playlist"; id: string } | { name: "search"; q: string } | { name: "library" } | { name: "liked" } | { name: "album"; id: string } | { name: "artist"; id: string } | { name: "settings" } | { name: "section"; id: HomeSection } | { name: "lyrics" };
export type HomeSection = "recent" | "artists" | "tracks";

export function routeForUri(uri: string): Route | null {
  const match = /^spotify:(album|artist|playlist):([^:]+)$/.exec(uri);
  if (!match) return null;
  return { name: match[1] as "album" | "artist" | "playlist", id: match[2] };
}

function same(a: Route, b: Route): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** History-stack router with back/forward, like a browser. */
export class Router {
  #stack = $state<Route[]>([{ name: "home" }]);
  #index = $state(0);

  get current(): Route {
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
    this.#stack = [...this.#stack.slice(0, this.#index + 1), route];
    this.#index = this.#stack.length - 1;
  }
  replace(route: Route): void {
    if (same(route, this.current)) return;
    this.#stack = [...this.#stack.slice(0, this.#index), route, ...this.#stack.slice(this.#index + 1)];
  }
  back(): void {
    if (this.canBack) this.#index -= 1;
  }
  forward(): void {
    if (this.canForward) this.#index += 1;
  }
}

export const router = new Router();
