import { describe, expect, it, vi } from "vitest";
// @ts-expect-error Vitest runs in Node; Worker production deliberately has no Node ambient types.
import { runInNewContext } from "node:vm";
import { serviceWorkerSource } from "./service-worker";

const ORIGIN = "https://tambalban.dpdns.org";

/** Runs the real worker source against a fake scope and cache. */
function worker(build = "abc1234") {
  const listeners: Record<string, (event: any) => void> = {};
  const stores = new Map<string, Map<string, unknown>>();
  const key = (request: any) => new URL(typeof request === "string" ? request : request.url, ORIGIN).pathname;
  const open = async (name: string) => {
    const store = stores.get(name) ?? stores.set(name, new Map()).get(name)!;
    return {
      addAll: async (requests: any[]) => { for (const request of requests) store.set(key(request), "precached"); },
      put: async (request: any, response: unknown) => { store.set(key(request), response); },
    };
  };
  const caches = {
    open, keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name),
    match: async (request: any) => [...stores.values()].map((store) => store.get(key(request))).find(Boolean),
  };
  const fetch = vi.fn(async (request: any) => ({ ok: true, url: request.url, clone: () => `copy of ${key(request)}` }));
  const self = {
    location: { origin: ORIGIN }, skipWaiting: vi.fn(), clients: { claim: vi.fn() },
    addEventListener: (name: string, handler: (event: any) => void) => { listeners[name] = handler; },
  };
  runInNewContext(serviceWorkerSource(build), { self, caches, fetch, URL, Request: class { url: string; constructor(url: string) { this.url = new URL(url, ORIGIN).href; } } });
  const run = async (name: string, request?: { url: string; method?: string; mode?: string }) => {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<any> | undefined;
    listeners[name]({
      request: request && { method: "GET", mode: "cors", ...request, url: new URL(request.url, ORIGIN).href },
      waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<unknown>) => { answer = p; },
    });
    const response = answer ? await answer : undefined;
    await Promise.all(waits);
    return { handled: !!answer, response };
  };
  return { run, stores, fetch, self };
}

describe("service worker", () => {
  it("never stores pages, API answers or photos", async () => {
    const sw = worker();
    for (const url of ["/api/workshops", "/api/v2/me", "/images/workshops/a.webp", "/admin", "/profil", "https://unpkg.com/htmx.org@2.0.4"]) {
      expect((await sw.run("fetch", { url })).handled, url).toBe(false);
    }
    expect((await sw.run("fetch", { url: "/api/submissions", method: "POST" })).handled).toBe(false);
    await sw.run("fetch", { url: "/admin", mode: "navigate" });
    await sw.run("fetch", { url: "/profil", mode: "navigate" });
    expect([...sw.stores.values()].flatMap((store) => [...store.keys()])).toEqual([]);
  });
  it("answers a navigation from the offline page only when the network fails", async () => {
    const sw = worker();
    await sw.run("install");
    expect((await sw.run("fetch", { url: "/daftar", mode: "navigate" })).response.url).toContain("/daftar");
    sw.fetch.mockRejectedValue(new Error("offline"));
    expect((await sw.run("fetch", { url: "/daftar", mode: "navigate" })).response).toBe("precached");
  });
  it("prefers the network for static files and keeps a copy for offline", async () => {
    const sw = worker();
    expect((await sw.run("fetch", { url: "/ui.js" })).response.url).toContain("/ui.js");
    sw.fetch.mockRejectedValue(new Error("offline"));
    expect((await sw.run("fetch", { url: "/ui.js" })).response).toBe("copy of /ui.js");
    expect((await sw.run("fetch", { url: "/play-qr.svg" })).handled).toBe(true);
  });
  it("names the cache after the commit and drops only its own older ones", async () => {
    const sw = worker("def5678");
    sw.stores.set("tambalban-abc1234", new Map());
    sw.stores.set("unrelated", new Map());
    await sw.run("install");
    await sw.run("activate");
    expect([...sw.stores.keys()].sort()).toEqual(["tambalban-def5678", "unrelated"]);
    expect(sw.self.skipWaiting).toHaveBeenCalled();
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });
});
