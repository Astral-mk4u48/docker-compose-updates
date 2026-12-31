import { NextResponse } from "next/server";
import { parseComposeYaml } from "@/lib/compose-parser";
import { createRequestLogger } from "@/lib/logger";
import { checkRateLimit, getClientIdentifier } from "@/lib/rate-limit";
import { analyzeServiceUpdates } from "@/lib/registry-client";
import { ensureGracefulShutdown } from "@/lib/shutdown";
import { analyzeComposeRequestSchema } from "@/lib/types";

ensureGracefulShutdown();

export async function POST(request: Request): Promise<NextResponse> {
  const log = createRequestLogger("/api/compose/analyze");
  const rl = await checkRateLimit(`analyze:${getClientIdentifier(request)}`, 45, 60);

  if (!rl.allowed) {
    log.warn({ remaining: rl.remaining }, "rate limit exceeded");
    return NextResponse.json(
      { error: "Too many analysis requests. Wait a few seconds and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000))) },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsedBody = analyzeComposeRequestSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error: parsedBody.error.issues[0]?.message ?? "Invalid request payload.",
        details: parsedBody.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { yaml, fileName, checkLiveRegistry } = parsedBody.data;
  const parsedCompose = parseComposeYaml(yaml);

  if (!parsedCompose.valid) {
    log.info({ fileName, parseError: parsedCompose.error }, "compose validation failed");
    return NextResponse.json(
      {
        valid: false,
        error: parsedCompose.error?.message ?? "Invalid Docker Compose YAML.",
        line: parsedCompose.error?.line ?? null,
        column: parsedCompose.error?.column ?? null,
        warnings: parsedCompose.warnings,
      },
      { status: 422 }
    );
  }

  const services = await analyzeServiceUpdates(parsedCompose.services, { checkLiveRegistry });
  const updatableCount = services.filter(
    (svc) =>
      svc.severity === "patch" ||
      svc.severity === "minor" ||
      svc.severity === "major" ||
      svc.severity === "pin-latest"
  ).length;

  log.info(
    { fileName, serviceCount: services.length, updatableCount, checkLiveRegistry },
    "compose analysis complete"
  );

  return NextResponse.json(
    {
      valid: true,
      fileName,
      serviceCount: services.length,
      updatableCount,
      services,
      warnings: parsedCompose.warnings,
      analyzedAt: new Date().toISOString(),
    },
    { status: 200 }
  );
}
