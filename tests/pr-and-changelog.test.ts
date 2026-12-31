import { describe, expect, it } from "vitest";
import { buildChangelogOutputs, generatePullRequestBundle } from "@/lib/pr-generator";
import { COMPOSE_PRESETS, SAMPLE_NEW_IMAGE_ENTRY } from "@/lib/presets";

describe("generatePullRequestBundle", () => {
  it("produces unified git diff, PR markdown, renovate.json, and changelog", () => {
    const preset = COMPOSE_PRESETS[0]!;
    const bundle = generatePullRequestBundle({
      yaml: preset.yaml,
      fileName: preset.fileName,
      repository: preset.repository,
      baseBranch: "main",
      commitPrefix: "chore(deps)",
      includeDigestPinning: false,
      autoMergePatch: true,
      updates: [
        {
          serviceName: "edge-proxy",
          currentImage: "nginx:1.25.3-alpine",
          targetImage: "nginx:1.27.4-alpine",
          currentTag: "1.25.3-alpine",
          targetTag: "1.27.4-alpine",
          severity: "minor",
          releaseUrl: "https://nginx.org/en/CHANGES",
          summary: "HTTP/3 hardening and security patches.",
        },
        {
          serviceName: "ingress",
          currentImage: "traefik:v2.11.0",
          targetImage: "traefik:v3.3.4",
          currentTag: "v2.11.0",
          targetTag: "v3.3.4",
          severity: "major",
          breakingNotes: "Traefik v3 updates router matcher syntax.",
        },
      ],
    });

    expect(bundle.branchName).toMatch(/^renovate\//);
    expect(bundle.diffStats.additions).toBe(2);
    expect(bundle.diffStats.deletions).toBe(2);
    expect(bundle.unifiedDiff).toContain("-    image: nginx:1.25.3-alpine");
    expect(bundle.unifiedDiff).toContain("+    image: nginx:1.27.4-alpine");
    expect(bundle.prBodyMarkdown).toContain("## Breaking Review Checklist");
    expect(bundle.prBodyMarkdown).toContain("Traefik v3 updates router matcher syntax.");

    const renovateParsed = JSON.parse(bundle.renovateConfigJson);
    expect(renovateParsed["docker-compose"].managerFilePatterns[0]).toContain("compose\\.yaml");
    expect(renovateParsed.packageRules).toHaveLength(2);
  });

  it("preserves explicit YAML quotes and enables docker:pinDigests when digest pinning is active", () => {
    const quotedYaml = `services:
  cache:
    image: "redis:7.2.3-alpine"
    restart: unless-stopped
`;
    const bundle = generatePullRequestBundle({
      yaml: quotedYaml,
      fileName: "compose.yaml",
      repository: "data-platform/postgres-stack",
      baseBranch: "main",
      commitPrefix: "build(docker)",
      includeDigestPinning: true,
      autoMergePatch: false,
      updates: [
        {
          serviceName: "cache",
          currentImage: "redis:7.2.3-alpine",
          targetImage: "redis:7.4.2-alpine@sha256:5e6f7a8b9c0d",
          currentTag: "7.2.3-alpine",
          targetTag: "7.4.2-alpine",
          severity: "minor",
        },
      ],
    });

    expect(bundle.updatedYaml).toContain('image: "redis:7.4.2-alpine@sha256:5e6f7a8b9c0d"');
    const renovateParsed = JSON.parse(bundle.renovateConfigJson);
    expect(renovateParsed.extends).toContain("docker:pinDigests");
  });
});

describe("buildChangelogOutputs", () => {
  it("handles new image edge case with dedicated Added section in Keep a Changelog and JSON", () => {
    const result = buildChangelogOutputs({
      repository: "platform-eng/gateway-compose",
      fileName: "compose.prod.yaml",
      versionLabel: "Unreleased",
      updates: [SAMPLE_NEW_IMAGE_ENTRY],
    });

    expect(result.keepAChangelogMarkdown).toContain("### Added");
    expect(result.keepAChangelogMarkdown).toContain("vector-logs");
    expect(result.keepAChangelogMarkdown).toContain("timberio/vector:0.44.0-alpine");
    expect(result.githubReleaseMarkdown).toContain("### Newly Added Images");

    const summary = result.structuredJson.summary as { added: number; totalEntries: number };
    expect(summary.added).toBe(1);
    expect(summary.totalEntries).toBe(1);
  });
});
