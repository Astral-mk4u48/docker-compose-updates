import { describe, expect, it } from "vitest";
import { GET as getHealthz } from "@/app/api/healthz/route";
import { POST as postAnalyze } from "@/app/api/compose/analyze/route";
import { POST as postPrGenerate } from "@/app/api/pr/generate/route";
import { POST as postChangelog } from "@/app/api/changelog/generate/route";
import { POST as postGitFetch } from "@/app/api/git/fetch/route";
import { COMPOSE_PRESETS, SAMPLE_NEW_IMAGE_ENTRY } from "@/lib/presets";

function jsonRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("API route handlers", () => {
  it("GET /api/healthz returns 200 ok", async () => {
    const res = await getHealthz();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe("ok");
    expect(data.service).toBe("docker-compose-updates");
  });

  it("POST /api/compose/analyze scans preset services with deterministic catalog mode", async () => {
    const preset = COMPOSE_PRESETS[1]!;
    const res = await postAnalyze(
      jsonRequest("http://localhost/api/compose/analyze", {
        yaml: preset.yaml,
        fileName: preset.fileName,
        checkLiveRegistry: false,
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.valid).toBe(true);
    expect(data.serviceCount).toBe(4);
    expect(data.updatableCount).toBeGreaterThan(0);
  });

  it("POST /api/compose/analyze returns 422 for missing services mapping", async () => {
    const res = await postAnalyze(
      jsonRequest("http://localhost/api/compose/analyze", {
        yaml: "volumes:\n  pg_data:\n",
        fileName: "compose.yaml",
        checkLiveRegistry: false,
      })
    );
    expect(res.status).toBe(422);
    const data = await res.json();
    expect(data.valid).toBe(false);
    expect(data.error).toContain("services");
  });

  it("POST /api/pr/generate returns 400 when updates array is empty", async () => {
    const res = await postPrGenerate(
      jsonRequest("http://localhost/api/pr/generate", {
        yaml: COMPOSE_PRESETS[0]!.yaml,
        updates: [],
      })
    );
    expect(res.status).toBe(400);
  });

  it("POST /api/pr/generate builds valid PR bundle and post-validates YAML", async () => {
    const preset = COMPOSE_PRESETS[2]!;
    const res = await postPrGenerate(
      jsonRequest("http://localhost/api/pr/generate", {
        yaml: preset.yaml,
        fileName: preset.fileName,
        repository: preset.repository,
        baseBranch: "main",
        commitPrefix: "chore(deps)",
        updates: [
          {
            serviceName: "telemetry",
            currentImage: "otel/opentelemetry-collector-contrib:latest",
            targetImage: "otel/opentelemetry-collector-contrib:0.121.0",
            currentTag: "latest",
            targetTag: "0.121.0",
            severity: "pin-latest",
          },
        ],
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.unifiedDiff).toContain("+    image: otel/opentelemetry-collector-contrib:0.121.0");
    expect(data.prBodyMarkdown).toContain("telemetry");
  });

  it("POST /api/changelog/generate exports Keep a Changelog for a brand-new image", async () => {
    const res = await postChangelog(
      jsonRequest("http://localhost/api/changelog/generate", {
        repository: "harbor-web/storefront-deploy",
        fileName: "compose.yaml",
        versionLabel: "1.1.0",
        format: "keepachangelog",
        updates: [SAMPLE_NEW_IMAGE_ENTRY],
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.content).toContain("## [1.1.0]");
    expect(data.content).toContain("### Added");
    expect(data.content).toContain("timberio/vector:0.44.0-alpine");
  });

  it("POST /api/git/fetch rejects malformed repository URLs with 422", async () => {
    const res = await postGitFetch(
      jsonRequest("http://localhost/api/git/fetch", {
        repoUrl: "not-a-valid-repo",
      })
    );
    expect(res.status).toBe(422);
    const data = await res.json();
    expect(data.error).toContain("Invalid GitHub repository format");
  });
});
