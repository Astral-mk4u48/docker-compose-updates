import { NextResponse } from "next/server";
import { parseComposeYaml } from "@/lib/compose-parser";
import { createRequestLogger } from "@/lib/logger";
import { generatePullRequestBundle } from "@/lib/pr-generator";
import { checkRateLimit, getClientIdentifier } from "@/lib/rate-limit";
import { ensureGracefulShutdown } from "@/lib/shutdown";
import { generatePrRequestSchema } from "@/lib/types";

ensureGracefulShutdown();

export async function POST(request: Request): Promise<NextResponse> {
  const log = createRequestLogger("/api/pr/generate");
  const rl = await checkRateLimit(`pr:${getClientIdentifier(request)}`, 60, 60);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded for pull request generation." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = generatePrRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid pull request generation request.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const composeCheck = parseComposeYaml(parsed.data.yaml);
  if (!composeCheck.valid) {
    return NextResponse.json(
      {
        error: composeCheck.error?.message ?? "Source Docker Compose YAML is invalid.",
        line: composeCheck.error?.line ?? null,
      },
      { status: 422 }
    );
  }

  const result = generatePullRequestBundle(parsed.data);

  // Validate the updated YAML output as a safety gate so broken compose manifests are never emitted.
  const postCheck = parseComposeYaml(result.updatedYaml);
  if (!postCheck.valid) {
    log.error({ postError: postCheck.error }, "generated compose yaml failed post-validation");
    return NextResponse.json(
      { error: "Generated Docker Compose YAML failed syntax verification." },
      { status: 500 }
    );
  }

  log.info(
    {
      fileName: parsed.data.fileName,
      updates: parsed.data.updates.length,
      additions: result.diffStats.additions,
      deletions: result.diffStats.deletions,
    },
    "generated pull request bundle"
  );

  return NextResponse.json(result, { status: 200 });
}
