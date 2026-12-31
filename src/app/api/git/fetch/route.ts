import { NextResponse } from "next/server";
import { fetchComposeFromGitHub } from "@/lib/git-fetcher";
import { createRequestLogger } from "@/lib/logger";
import { checkRateLimit, getClientIdentifier } from "@/lib/rate-limit";
import { ensureGracefulShutdown } from "@/lib/shutdown";
import { fetchGitRequestSchema } from "@/lib/types";

ensureGracefulShutdown();

export async function POST(request: Request): Promise<NextResponse> {
  const log = createRequestLogger("/api/git/fetch");
  const rl = await checkRateLimit(`git:${getClientIdentifier(request)}`, 25, 60);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded for GitHub fetches. Wait a moment and retry." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = fetchGitRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid GitHub repository input." },
      { status: 400 }
    );
  }

  try {
    const result = await fetchComposeFromGitHub(parsed.data);
    log.info(
      { repository: result.repository, branch: result.branch, filePath: result.filePath },
      "fetched compose file from github"
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to fetch compose file from GitHub.";
    log.warn({ repoUrl: parsed.data.repoUrl, message }, "github compose fetch failed");
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
