import "server-only";
import { cookies, headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { memoryBakeoffStore, type BakeoffStore } from "@/lib/engine/bakeoff";
import { memoryUsageStore, type UsageStore } from "@/lib/engine/guardrails";
import { MODELS, syncFromOpenRouter, type ModelInfo } from "@/lib/models/registry";
import { isMockMode } from "@/lib/engine/mock";
import { redisBakeoffStore, redisUsageStore, upstashFromEnv } from "@/lib/store/redis";

/**
 * Storage: Redis when its env vars are set (production), memory otherwise
 * (local dev). Kept on globalThis so dev hot-reloads don't wipe it.
 * A production deployment refuses to start on memory, because results and
 * spend caps would silently reset on every cold start.
 */
const redis = upstashFromEnv();
if (!redis && process.env.VERCEL_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
  throw new Error("Production needs Redis: add an Upstash database (UPSTASH_REDIS_REST_URL / _TOKEN or KV_REST_API_URL / _TOKEN).");
}
const g = globalThis as unknown as {
  __mm?: { bakeoffs: BakeoffStore; usage: UsageStore; registry: ModelInfo[]; syncedAt: number; missing: string[] };
};
g.__mm ??= {
  bakeoffs: redis ? redisBakeoffStore(redis) : memoryBakeoffStore(),
  usage: redis ? redisUsageStore(redis) : memoryUsageStore(),
  registry: MODELS,
  syncedAt: 0,
  missing: [],
};
export const storageKind = redis ? "redis" : "memory";
export const state = g.__mm;

/** Refresh live prices at most hourly; keep fallbacks if OpenRouter is unreachable. */
export async function getRegistry(): Promise<ModelInfo[]> {
  if (isMockMode() || Date.now() - state.syncedAt < 3_600_000) return state.registry;
  try {
    const { models, missing } = await syncFromOpenRouter();
    state.registry = models;
    state.missing = missing;
    if (missing.length) console.warn("[registry] not on OpenRouter:", missing.join(", "));
  } catch (err) {
    console.warn("[registry] using fallback prices:", err instanceof Error ? err.message : err);
  }
  state.syncedAt = Date.now();
  return state.registry;
}

/** Anonymous visitor id (cookie) — identifies who owns a bake-off. */
export async function visitorId(): Promise<string> {
  const jar = await cookies();
  let id = jar.get("mm_uid")?.value;
  if (!id) {
    id = randomUUID();
    jar.set("mm_uid", id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
  }
  return id;
}

/** IP for free-tier caps: clearing cookies shouldn't reset your free run. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}
