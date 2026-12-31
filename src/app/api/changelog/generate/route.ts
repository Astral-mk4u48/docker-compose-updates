import { NextResponse } from "next/server";
import { createRequestLogger } from "@/lib/logger";
import { buildChangelogOutputs } from "@/lib/pr-generator";
import { checkRateLimit, getClientIdentifier } from "@/lib/rate-limit";
import { ensureGracefulShutdown } from "@/lib/shutdown";
import { generateChangelogRequestSchema } from "@/lib/types";

ensureGracefulShutdown();

export async function POST(request: Request): Promise<NextResponse> {
  const log = createRequestLogger("/api/changelog/generate");
  const rl = await checkRateLimit(`changelog:${getClientIdentifier(request)}`, 60, 60);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded for changelog generation." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = generateChangelogRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid changelog request.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const outputs = buildChangelogOutputs({
    repository: parsed.data.repository,
    fileName: parsed.data.fileName,
    versionLabel: parsed.data.versionLabel,
    updates: parsed.data.updates,
  });

  const content =
    parsed.data.format === "json"
      ? JSON.stringify(outputs.structuredJson, null, 2) + "\n"
      : parsed.data.format === "github-release"
        ? outputs.githubReleaseMarkdown
        : outputs.keepAChangelogMarkdown;

  log.info(
    {
      format: parsed.data.format,
      entries: parsed.data.updates.length,
    },
    "generated changelog"
  );

  return NextResponse.json(
    {
      format: parsed.data.format,
      content,
      keepAChangelogMarkdown: outputs.keepAChangelogMarkdown,
      githubReleaseMarkdown: outputs.githubReleaseMarkdown,
      structuredJson: outputs.structuredJson,
    },
    { status: 200 }
  );
}
