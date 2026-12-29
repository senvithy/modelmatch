import { describe, expect, it } from "vitest";
import { redisBakeoffStore, redisUsageStore, upstashFromEnv, type RedisCommand, type RedisLike } from "./redis";
import { readJson } from "@/lib/readJson";
import { checkAndReserve, LIMITS } from "@/lib/engine/guardrails";
import type { Bakeoff } from "@/lib/engine/bakeoff";
import { DEFAULT_LINEUP, GRADER_PANEL } from "@/lib/models/registry";

/** In-memory interpreter for the handful of Redis commands the app uses. */
function fakeRedis(): RedisLike & { data: Map<string, string>; log: RedisCommand[] } {
  const data = new Map<string, string>();
  const log: RedisCommand[] = [];
  const incr = (k: string, by: number) => {
    const n = Number(data.get(k) ?? 0) + by;
    data.set(k, String(n));
    return n;
  };
  return {
    data,
    log,
    async cmd<T>(c: RedisCommand) {
      log.push(c);
      const [op, k, v] = c.map(String);
      const out = (() => {
        switch (op) {
          case "GET": return data.get(k) ?? null;
          case "SET": data.set(k, v); return "OK";
          case "INCR": return incr(k, 1);
          case "INCRBY": return incr(k, Number(v));
          case "DECRBY": return incr(k, -Number(v));
          case "EXPIRE": return 1;
          default: throw new Error(`fake redis: unsupported ${op}`);
        }
      })();
      return out as T;
    },
  };
}

const bakeoff = { id: "abc-123", ownerKey: "u1", tasks: [], votes: [] } as unknown as Bakeoff;

describe("redisBakeoffStore", () => {
  it("round-trips a bake-off with an expiry", async () => {
    const r = fakeRedis();
    const store = redisBakeoffStore(r);
    await store.save(bakeoff);
    expect(await store.get("abc-123")).toEqual(bakeoff);
    expect(r.log[0]).toEqual(["SET", "mm:bakeoff:abc-123", JSON.stringify(bakeoff), "EX", 60 * 60 * 24 * 90]);
  });
  it("returns null for unknown or malformed ids without querying junk keys", async () => {
    const r = fakeRedis();
    const store = redisBakeoffStore(r);
    expect(await store.get("missing")).toBeNull();
    expect(await store.get("../../etc")).toBeNull();
    expect(r.log).toHaveLength(1);
  });
});

describe("redisUsageStore", () => {
  it("reserves under the cap and backs out over it", async () => {
    const store = redisUsageStore(fakeRedis());
    expect(await store.reserveSpend("d", 6, 10)).toBe(true);
    expect(await store.reserveSpend("d", 5, 10)).toBe(false);
    expect(await store.getSpend("d")).toBe(6);
  });
  it("adds many small amounts without floating-point drift", async () => {
    const store = redisUsageStore(fakeRedis());
    for (let i = 0; i < 1000; i++) await store.adjustSpend("d", 0.001);
    expect(await store.getSpend("d")).toBe(1);
  });
  it("only one of many simultaneous runs gets the last slot under the cap", async () => {
    const store = redisUsageStore(fakeRedis());
    const results = await Promise.all(Array.from({ length: 20 }, () => store.reserveSpend("d", 1, 1)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await store.getSpend("d")).toBe(1);
  });
  it("works end to end with the free-run guardrails", async () => {
    const store = redisUsageStore(fakeRedis());
    const args = { store, userKey: "ip:1", byok: false, prompts: ["write an email"], modelIds: DEFAULT_LINEUP, graderIds: GRADER_PANEL, day: "2026-12-23" };
    const res = await checkAndReserve(args);
    await res.settle(0.02);
    expect(await store.getSpend("2026-12-23")).toBeCloseTo(0.02, 6);
    await expect(checkAndReserve(args)).rejects.toMatchObject({ code: "daily_runs" });
    expect(await store.getSpend("2026-12-23")).toBeCloseTo(0.02, 6); // refused run released its reservation
    expect(LIMITS.free.runsPerDay).toBe(1);
  });
});

describe("upstashFromEnv", () => {
  it("accepts Upstash or Vercel-integration variable names, and stays off without them", () => {
    expect(upstashFromEnv({})).toBeNull();
    expect(upstashFromEnv({ UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" })).not.toBeNull();
    expect(upstashFromEnv({ KV_REST_API_URL: "https://x", KV_REST_API_TOKEN: "t" })).not.toBeNull();
  });
});

describe("finding the database settings", () => {
  const ok = { KV_REST_API_URL: "https://x", KV_REST_API_TOKEN: "t" };

  it("ignores blank values and accepts a custom prefix", () => {
    expect(upstashFromEnv({ UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "", ...ok })).not.toBeNull();
    expect(upstashFromEnv({ STORAGE_KV_REST_API_URL: "https://x", STORAGE_KV_REST_API_TOKEN: "t" })).not.toBeNull();
  });

  it("never pairs a URL with some other database's token", () => {
    expect(upstashFromEnv({ A_KV_REST_API_URL: "https://x", B_KV_REST_API_TOKEN: "t" })).toBeNull();
  });
});

describe("readJson", () => {
  it("turns an error page into a readable message", async () => {
    await expect(readJson(new Response("<!DOCTYPE html>", { status: 500 }))).rejects.toThrow(/server had a problem \(error 500\)/);
    await expect(readJson(new Response("", { status: 504 }))).rejects.toThrow(/too long/);
    await expect(readJson(Response.json({ error: "No budget left" }, { status: 429 }))).rejects.toThrow("No budget left");
    await expect(readJson(Response.json({ id: "a" }))).resolves.toEqual({ id: "a" });
  });
});
