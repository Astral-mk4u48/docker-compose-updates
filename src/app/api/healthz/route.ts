import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { createRequestLogger } from "@/lib/logger";
import { ensureGracefulShutdown, isShuttingDown } from "@/lib/shutdown";

ensureGracefulShutdown();

const startedAt = Date.now();

export async function GET(): Promise<NextResponse> {
  const log = createRequestLogger("/api/healthz");
  const env = getEnv();

  if (isShuttingDown()) {
    log.warn("healthz rejected because server is shutting down");
    return NextResponse.json(
      { status: "draining", uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) },
      { status: 503 }
    );
  }

  let redisStatus: "connected" | "not-configured" | "unreachable" = "not-configured";

  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${env.UPSTASH_REDIS_REST_URL}/ping`, {
        headers: { Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}` },
        signal: controller.signal,
      });
      clearTimeout(timer);
      redisStatus = res.ok ? "connected" : "unreachable";
    } catch {
      redisStatus = "unreachable";
    }
  }

  if (redisStatus === "unreachable") {
    log.error({ redisStatus }, "dependency health check failed");
    return NextResponse.json(
      {
        status: "degraded",
        dependencies: { redis: redisStatus },
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      },
      { status: 503 }
    );
  }

  log.debug({ redisStatus }, "healthz ok");
  return NextResponse.json(
    {
      status: "ok",
      service: "docker-compose-updates",
      dependencies: { redis: redisStatus },
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
