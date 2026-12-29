/**
 * Production storage on Redis, over Upstash's HTTP API.
 *
 * Why Redis over Postgres here: every operation is a key lookup or a counter,
 * results can expire on their own, and the HTTP API works from serverless
 * functions with no connection pool to manage. Vercel's Marketplace adds an
 * Upstash database in a couple of clicks and sets the env vars for you.
 *
 * Money is stored as integer micro-dollars (1 USD = 1,000,000) so repeated
 * small additions never drift the way floating point does.
 */
import type { Bakeoff, BakeoffStore } from "@/lib/engine/bakeoff";
import type { UsageStore } from "@/lib/engine/guardrails";

export type RedisCommand = (string | number)[];

/** Minimal client: send one command, get its result. Tests swap in a fake. */
export interface RedisLike {
  cmd<T = unknown>(command: RedisCommand): Promise<T>;
}

/**
 * Finds a URL and token that belong together. Blank values are skipped, and
 * names with a prefix are accepted (e.g. STORAGE_KV_REST_API_URL), because
 * Vercel lets you choose one when you connect the database.
 */
function credentials(env: Record<string, string | undefined>) {
  for (const base of ["UPSTASH_REDIS_REST", "KV_REST_API"]) {
    const names = Object.keys(env).filter((k) => k === `${base}_URL` || k.endsWith(`_${base}_URL`)).sort((a, b) => a.length - b.length);
    for (const name of names) {
      const url = env[name]?.trim();
      const token = env[name.replace(/_URL$/, "_TOKEN")]?.trim();
      if (url && token) return { url, token };
    }
  }
  return null;
}

export function upstashFromEnv(env: Record<string, string | undefined> = process.env): RedisLike | null {
  const found = credentials(env);
  if (!found) return null;
  const { url, token } = found;
  return {
    async cmd<T>(command: RedisCommand) {
      const res = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(command.map(String)),
        cache: "no-store",
      });
      const body = (await res.json()) as { result?: T; error?: string };
      if (!res.ok || body.error) throw new Error(`Redis ${command[0]} failed: ${body.error ?? res.status}`);
      return body.result as T;
    },
  };
}

const RESULT_TTL_SEC = 60 * 60 * 24 * 90; // shared result links last 90 days
const COUNTER_TTL_SEC = 60 * 60 * 48; // daily counters clean themselves up
const MICRO = 1_000_000;
const toMicro = (usd: number) => Math.round(usd * MICRO);

export function redisBakeoffStore(r: RedisLike): BakeoffStore {
  return {
    async save(b: Bakeoff) {
      await r.cmd(["SET", `mm:bakeoff:${b.id}`, JSON.stringify(b), "EX", RESULT_TTL_SEC]);
    },
    async get(id: string) {
      if (!/^[\w-]{1,64}$/.test(id)) return null;
      const raw = await r.cmd<string | null>(["GET", `mm:bakeoff:${id}`]);
      return raw ? (JSON.parse(raw) as Bakeoff) : null;
    },
  };
}

export function redisUsageStore(r: RedisLike): UsageStore {
  const spendKey = (day: string) => `mm:spend:${day}`;
  const touch = (key: string) => r.cmd(["EXPIRE", key, COUNTER_TTL_SEC]);
  return {
    async reserveSpend(day, usd, capUSD) {
      const key = spendKey(day);
      const micro = toMicro(usd);
      // INCRBY is atomic: whoever pushes the total over the cap backs out.
      const total = Number(await r.cmd(["INCRBY", key, micro]));
      await touch(key);
      if (total > toMicro(capUSD)) {
        await r.cmd(["DECRBY", key, micro]);
        return false;
      }
      return true;
    },
    async adjustSpend(day, deltaUSD) {
      const micro = toMicro(deltaUSD);
      if (micro !== 0) await r.cmd(["INCRBY", spendKey(day), micro]);
    },
    async incrRuns(userKey, day) {
      const key = `mm:runs:${day}:${userKey}`;
      const n = Number(await r.cmd(["INCR", key]));
      await touch(key);
      return n;
    },
    async refundRun(userKey, day) {
      await r.cmd(["DECR", `mm:runs:${day}:${userKey}`]);
    },
    async getSpend(day) {
      return Number((await r.cmd<string | null>(["GET", spendKey(day)])) ?? 0) / MICRO;
    },
  };
}
