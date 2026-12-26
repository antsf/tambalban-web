import { afterEach, describe, expect, it, vi } from "vitest";
import { NominatimGate, takeTurn } from "./nominatim";
import type { Env } from "./env";

/** The gate wired as its own binding, as one instance serves the whole app. */
const gated = (gate = new NominatimGate()) => ({
  NOMINATIM_GATE: { idFromName: (name: string) => name, get: () => ({ fetch: (url: string) => gate.fetch(new Request(url)) }) },
}) as unknown as Env;

afterEach(() => vi.useRealTimers());

describe("Nominatim turns", () => {
  it("spaces calls 1.1 s apart, and frees the next one once that has passed", async () => {
    vi.useFakeTimers({ now: 0 });
    const gate = new NominatimGate();
    const turn = async (maxWait = 5000) => {
      const res = await gate.fetch(new Request(`https://gate/?maxWait=${maxWait}`));
      return res.ok ? Number(await res.text()) : res.status;
    };
    expect([await turn(), await turn(), await turn()]).toEqual([0, 1100, 2200]);
    expect(await turn(3000)).toBe(429); // 3.3 s away: refused, and it takes no place in the queue
    vi.setSystemTime(3300);
    expect(await turn()).toBe(0);
  });

  it("waits its turn before saying yes, and says no when the queue is too long", async () => {
    vi.useFakeTimers({ now: 0 });
    const env = gated();
    await expect(takeTurn(env, 2000)).resolves.toBe(true);
    let second = false;
    const waiting = takeTurn(env, 2000).then((ok) => { second = ok; });
    await vi.advanceTimersByTimeAsync(1000);
    expect(second).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    await waiting;
    expect(second).toBe(true);
    await expect(takeTurn(env, 0)).resolves.toBe(false);
  });

  it("lets calls through where there is no gate binding", async () => {
    await expect(takeTurn({} as Env, 0)).resolves.toBe(true);
  });
});
