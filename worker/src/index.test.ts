import { describe, expect, it } from "vitest";
import { redirectFromWorkersDev } from "./index";

const old = "https://tambalban-web.antsf.workers.dev";

describe("redirectFromWorkersDev", () => {
  it("moves page GETs to the custom domain, keeping path and query", () => {
    const res = redirectFromWorkersDev(new Request(`${old}/workshops/abc?x=1`));
    expect(res?.status).toBe(301);
    expect(res?.headers.get("Location")).toBe("https://tambalban.antasofa.my.id/workshops/abc?x=1");
  });

  it("leaves the API, images, non-GET and the custom domain alone", () => {
    expect(redirectFromWorkersDev(new Request(`${old}/api/v2/workshops`))).toBeNull();
    expect(redirectFromWorkersDev(new Request(`${old}/images/workshops/a.webp`))).toBeNull();
    expect(redirectFromWorkersDev(new Request(`${old}/submit`, { method: "POST" }))).toBeNull();
    expect(redirectFromWorkersDev(new Request("https://tambalban.antasofa.my.id/"))).toBeNull();
  });
});
