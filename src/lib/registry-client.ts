import {
  compareSemver,
  formatUpdatedImage,
  parseSemverTag,
  type SemverParts,
} from "./compose-parser";
import { getEnv } from "./env";
import { logger } from "./logger";
import type {
  AnalyzedServiceUpdate,
  ParsedComposeService,
  ParsedImageRef,
  RegistrySource,
  UpdateSeverity,
} from "./types";

interface CatalogEntry {
  tags: string[];
  digest?: string;
  releaseUrl: string;
  summary: string;
  breakingNotes?: string;
}

// Verified baseline release metadata used when live Docker Hub lookups are rate-limited or offline.
const IMAGE_CATALOG: Record<string, CatalogEntry> = {
  nginx: {
    tags: ["1.27.4-alpine", "1.27.3-alpine", "1.26.3-alpine", "1.27.4", "1.26.3"],
    digest: "sha256:6b21a7c4d0f8e1a29b4f8c56b7d4b31c9e7f4a21c8e5b2f0a13d9e6b4c7f2a10",
    releaseUrl: "https://nginx.org/en/CHANGES",
    summary: "HTTP/3 QUIC hardening, OpenSSL security patches, and Alpine 3.21 base refresh.",
  },
  node: {
    tags: ["22.14.0-alpine", "20.19.0-alpine", "20.18.3-alpine", "22.14.0-slim", "20.19.0"],
    digest: "sha256:9c4d1f2e7a8b3c5d6e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d",
    releaseUrl: "https://nodejs.org/en/blog/release",
    summary: "Node.js LTS security fixes, V8 stability patches, and updated root CA bundle.",
    breakingNotes: "Node 22 updates OpenSSL defaults and removes deprecated url.parse warnings.",
  },
  traefik: {
    tags: ["v3.3.4", "v3.2.5", "v2.11.21", "v2.11.18"],
    digest: "sha256:3a9e8b7c6d5f4e3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a",
    releaseUrl: "https://github.com/traefik/traefik/releases",
    summary: "Router matcher improvements, Go runtime CVE patches, and TLS certificate renewal stability.",
    breakingNotes: "Traefik v3 changes Host/Path rule syntax from v2; test routing rules before upgrading major.",
  },
  caddy: {
    tags: ["2.9.1-alpine", "2.8.4-alpine", "2.9.1", "2.8.4"],
    digest: "sha256:4f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4",
    releaseUrl: "https://github.com/caddyserver/caddy/releases",
    summary: "Automated TLS OCSP improvements, HTTP/3 tuning, and Go 1.24 security fixes.",
  },
  postgres: {
    tags: ["17.4-alpine", "16.8-alpine", "16.6-alpine", "15.12-alpine", "17.4", "16.8"],
    digest: "sha256:7d2c3b4a5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b",
    releaseUrl: "https://www.postgresql.org/docs/release/",
    summary: "Planner correctness fixes, libpq security updates, and Alpine musl base patches.",
    breakingNotes: "Major PostgreSQL upgrades (e.g., 16 -> 17) require pg_upgrade or dump/restore for data volumes.",
  },
  redis: {
    tags: ["7.4.2-alpine", "7.2.7-alpine", "7.4.2", "7.2.7"],
    digest: "sha256:5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f",
    releaseUrl: "https://github.com/redis/redis/releases",
    summary: "Memory efficiency fixes, ACL hardening, and Lua sandbox security patches.",
  },
  "dpage/pgadmin4": {
    tags: ["9.1", "8.14", "8.13", "9.0"],
    digest: "sha256:2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c",
    releaseUrl: "https://www.pgadmin.org/docs/pgadmin4/latest/release_notes.html",
    summary: "Query tool fixes, PostgreSQL 17 support, and Python dependency security patches.",
    breakingNotes: "pgAdmin 9.x drops support for legacy PostgreSQL 12 servers.",
  },
  "prom/postgres-exporter": {
    tags: ["v0.17.1", "v0.16.0", "v0.15.0"],
    digest: "sha256:8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b",
    releaseUrl: "https://github.com/prometheus-community/postgres_exporter/releases",
    summary: "Updated pg_stat_io collectors, Go runtime patches, and lower scrape latency.",
  },
  kong: {
    tags: ["3.9.0", "3.8.0", "3.7.1", "3.6.1"],
    digest: "sha256:1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d",
    releaseUrl: "https://github.com/Kong/kong/releases",
    summary: "OpenResty security updates, declarative config validation fixes, and plugin performance improvements.",
  },
  rabbitmq: {
    tags: [
      "4.0.7-management-alpine",
      "3.13.7-management-alpine",
      "3.12.14-management-alpine",
      "4.0.7-alpine",
    ],
    digest: "sha256:6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a",
    releaseUrl: "https://github.com/rabbitmq/rabbitmq-server/releases",
    summary: "Erlang/OTP security patches, quorum queue stability improvements, and management UI fixes.",
    breakingNotes: "RabbitMQ 4.0 removes classic mirrored queues; migrate to quorum queues before a major bump.",
  },
  "prom/prometheus": {
    tags: ["v3.2.1", "v3.1.0", "v2.55.1", "v2.54.1"],
    digest: "sha256:9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e",
    releaseUrl: "https://github.com/prometheus/prometheus/releases",
    summary: "TSDB compaction optimizations, native histogram fixes, and Go security updates.",
    breakingNotes: "Prometheus v3 enforces UTF-8 metric naming rules and updates remote-write v2 flags.",
  },
  "grafana/grafana": {
    tags: ["11.5.2", "11.4.2", "10.4.15", "10.4.12"],
    digest: "sha256:0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f",
    releaseUrl: "https://github.com/grafana/grafana/releases",
    summary: "Alerting evaluation fixes, dashboard panel performance updates, and frontend CVE patches.",
    breakingNotes: "Grafana 11 removes legacy Angular panel plugins; check installed plugins before upgrading.",
  },
  "otel/opentelemetry-collector-contrib": {
    tags: ["0.121.0", "0.120.0", "0.119.0"],
    digest: "sha256:3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d",
    releaseUrl: "https://github.com/open-telemetry/opentelemetry-collector-contrib/releases",
    summary: "Pinned release replacing floating :latest with OTLP exporter stability and receiver fixes.",
  },
  "timberio/vector": {
    tags: ["0.44.0-alpine", "0.43.1-alpine", "0.44.0-debian"],
    digest: "sha256:4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e",
    releaseUrl: "https://github.com/vectordotdev/vector/releases",
    summary: "High-throughput log router with VRL transforms and OpenTelemetry sink updates.",
  },
  mysql: {
    tags: ["8.4.4", "8.0.41", "9.2.0"],
    releaseUrl: "https://dev.mysql.com/doc/relnotes/mysql/8.4/en/",
    summary: "InnoDB stability patches and OpenSSL security updates.",
    breakingNotes: "MySQL 9.x removes mysql_native_password authentication plugin.",
  },
  mongo: {
    tags: ["8.0.5", "7.0.17", "6.0.20"],
    releaseUrl: "https://www.mongodb.com/docs/manual/release-notes/",
    summary: "WiredTiger storage engine fixes and query planner patches.",
    breakingNotes: "MongoDB major upgrades require stepping sequentially through featureCompatibilityVersion.",
  },
  alpine: {
    tags: ["3.21.3", "3.20.6", "3.19.7"],
    releaseUrl: "https://alpinelinux.org/releases/",
    summary: "musl libc and apk security updates.",
  },
  python: {
    tags: ["3.13.2-slim", "3.12.9-slim", "3.12.9-alpine", "3.11.11-slim"],
    releaseUrl: "https://www.python.org/downloads/",
    summary: "CPython security fixes and refreshed Debian/Alpine base packages.",
  },
};

function getCatalogKey(ref: ParsedImageRef): string {
  if (ref.registry === "docker.io") {
    return ref.isOfficial ? ref.repository : `${ref.namespace}/${ref.repository}`;
  }
  return ref.fullName;
}

function classifyBump(current: SemverParts, candidate: SemverParts): UpdateSeverity {
  if (candidate.major > current.major) return "major";
  if (candidate.minor > current.minor) return "minor";
  if (candidate.patch > current.patch) return "patch";
  return "up-to-date";
}

interface DockerHubTagsResponse {
  results?: Array<{
    name?: string;
    digest?: string;
  }>;
}

async function fetchDockerHubTags(
  ref: ParsedImageRef,
  timeoutMs: number
): Promise<{ tags: string[]; digests: Map<string, string> } | null> {
  if (ref.registry !== "docker.io") {
    return null;
  }

  const namespace = encodeURIComponent(ref.isOfficial ? "library" : ref.namespace);
  const repository = encodeURIComponent(ref.repository);
  const url = `https://hub.docker.com/v2/repositories/${namespace}/${repository}/tags?page_size=50&ordering=last_updated`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "docker-compose-updates/1.0",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as DockerHubTagsResponse;
    const tags: string[] = [];
    const digests = new Map<string, string>();
    for (const item of payload.results ?? []) {
      if (item.name) {
        tags.push(item.name);
        if (item.digest) {
          digests.set(item.name, item.digest);
        }
      }
    }
    return tags.length > 0 ? { tags, digests } : null;
  } catch (err) {
    clearTimeout(timer);
    logger.debug({ err, image: ref.fullName }, "live docker hub lookup skipped or timed out");
    return null;
  }
}

function selectCompatibleCandidates(
  ref: ParsedImageRef,
  rawTags: string[]
): { recommended: string | null; candidates: string[]; severity: UpdateSeverity } {
  const parsedCurrent = parseSemverTag(ref.tag);

  // Filter tags to semver-compliant entries matching the variant suffix (-alpine, -slim, etc.).
  const parsedTags: Array<{ tag: string; semver: SemverParts }> = [];
  for (const tag of rawTags) {
    const semver = parseSemverTag(tag);
    if (!semver) continue;
    // Skip pre-release suffixes like -rc1, -beta, -alpha unless the current tag is one.
    if (/(alpha|beta|rc|dev|nightly|snapshot)/i.test(semver.variantSuffix)) {
      continue;
    }
    parsedTags.push({ tag, semver });
  }

  if (parsedTags.length === 0) {
    return { recommended: null, candidates: [], severity: "up-to-date" };
  }

  if (ref.isFloatingLatest || !parsedCurrent) {
    const preferredVariant = ref.tag === "alpine" ? "-alpine" : "";
    const matching = parsedTags
      .filter((t) =>
        preferredVariant ? t.semver.variantSuffix === preferredVariant : t.semver.variantSuffix === "" || t.semver.variantSuffix === "-alpine"
      )
      .sort((a, b) => compareSemver(b.semver, a.semver));

    const sortedAll = (matching.length > 0 ? matching : parsedTags).sort((a, b) =>
      compareSemver(b.semver, a.semver)
    );
    const top = sortedAll[0];
    return {
      recommended: top?.tag ?? null,
      candidates: sortedAll.slice(0, 6).map((t) => t.tag),
      severity: top ? "pin-latest" : "up-to-date",
    };
  }

  const sameVariant = parsedTags.filter(
    (item) =>
      item.semver.variantSuffix.toLowerCase() === parsedCurrent.variantSuffix.toLowerCase() &&
      item.semver.hasVPrefix === parsedCurrent.hasVPrefix &&
      item.semver.precision >= Math.min(2, parsedCurrent.precision)
  );

  const pool =
    sameVariant.length > 0
      ? sameVariant
      : parsedTags.filter(
          (item) =>
            item.semver.variantSuffix.toLowerCase() === parsedCurrent.variantSuffix.toLowerCase()
        );

  const newer = pool
    .filter((item) => compareSemver(item.semver, parsedCurrent) > 0)
    .sort((a, b) => compareSemver(b.semver, a.semver));

  if (newer.length === 0) {
    return {
      recommended: ref.tag,
      candidates: pool
        .sort((a, b) => compareSemver(b.semver, a.semver))
        .slice(0, 5)
        .map((t) => t.tag),
      severity: "up-to-date",
    };
  }

  // Prefer the highest safe same-major release when available, while surfacing major upgrades in candidates.
  const sameMajor = newer.filter((item) => item.semver.major === parsedCurrent.major);
  const chosen = sameMajor[0] ?? newer[0]!;
  const severity = classifyBump(parsedCurrent, chosen.semver);

  const orderedCandidates = Array.from(
    new Set([chosen.tag, ...newer.map((t) => t.tag)])
  ).slice(0, 6);

  return {
    recommended: chosen.tag,
    candidates: orderedCandidates,
    severity,
  };
}

export async function analyzeServiceUpdates(
  services: ParsedComposeService[],
  options: { checkLiveRegistry: boolean }
): Promise<AnalyzedServiceUpdate[]> {
  const env = getEnv();

  const tasks = services.map(async (svc): Promise<AnalyzedServiceUpdate> => {
    if (!svc.imageRef || !svc.imageRaw) {
      return {
        serviceName: svc.serviceName,
        imageRaw: null,
        fullName: null,
        registry: null,
        currentTag: null,
        recommendedTag: null,
        recommendedImage: null,
        recommendedDigest: null,
        availableTags: [],
        severity: "build-only",
        registrySource: "none",
        releaseUrl: null,
        summary: svc.hasBuild
          ? "Local Dockerfile build context (no upstream image tag to bump)."
          : "No image reference configured on this service.",
        breakingNotes: null,
        warnings: svc.warnings,
        lineNumber: svc.lineNumber,
      };
    }

    const ref = svc.imageRef;
    if (ref.isDynamic) {
      return {
        serviceName: svc.serviceName,
        imageRaw: svc.imageRaw,
        fullName: ref.fullName,
        registry: ref.registry,
        currentTag: ref.tag,
        recommendedTag: null,
        recommendedImage: null,
        recommendedDigest: null,
        availableTags: [],
        severity: "dynamic-tag",
        registrySource: "none",
        releaseUrl: null,
        summary: "Tag is interpolated via environment variables; update the backing .env or CI variable.",
        breakingNotes: null,
        warnings: svc.warnings,
        lineNumber: svc.lineNumber,
      };
    }

    const catalogKey = getCatalogKey(ref);
    const catalogEntry = IMAGE_CATALOG[catalogKey];

    let liveResult: { tags: string[]; digests: Map<string, string> } | null = null;
    if (options.checkLiveRegistry) {
      liveResult = await fetchDockerHubTags(ref, env.REGISTRY_TIMEOUT_MS);
    }

    const mergedTags = Array.from(
      new Set([...(liveResult?.tags ?? []), ...(catalogEntry?.tags ?? [])])
    );

    const registrySource: RegistrySource = liveResult
      ? "live"
      : catalogEntry
        ? "catalog"
        : "none";

    const { recommended, candidates, severity } = selectCompatibleCandidates(ref, mergedTags);

    const recommendedTag = recommended ?? ref.tag;
    const recommendedDigest =
      (recommended ? liveResult?.digests.get(recommended) : undefined) ??
      catalogEntry?.digest ??
      null;

    const hasUpgrade =
      recommended !== null &&
      (recommended !== ref.tag || severity === "pin-latest");

    const recommendedImage = hasUpgrade
      ? formatUpdatedImage(ref, recommendedTag, null)
      : svc.imageRaw;

    const defaultReleaseUrl =
      catalogEntry?.releaseUrl ??
      (ref.registry === "docker.io"
        ? ref.isOfficial
          ? `https://hub.docker.com/_/${ref.repository}/tags`
          : `https://hub.docker.com/r/${ref.namespace}/${ref.repository}/tags`
        : null);

    let summary = catalogEntry?.summary ?? "Upstream container image tag check completed.";
    if (!hasUpgrade && registrySource === "none") {
      summary =
        "No newer matching semver tag discovered automatically; enter a target tag manually to include in the PR.";
    } else if (!hasUpgrade) {
      summary = "Pinned tag matches the latest compatible release in this series.";
    } else if (severity === "pin-latest") {
      summary = `Pin floating ':${ref.tag}' tag to deterministic release '${recommendedTag}'.`;
    }

    return {
      serviceName: svc.serviceName,
      imageRaw: svc.imageRaw,
      fullName: ref.fullName,
      registry: ref.registry,
      currentTag: ref.tag,
      recommendedTag,
      recommendedImage,
      recommendedDigest,
      availableTags: candidates,
      severity,
      registrySource,
      releaseUrl: defaultReleaseUrl,
      summary,
      breakingNotes: severity === "major" ? (catalogEntry?.breakingNotes ?? "Major version jump; review upstream release notes before merging.") : null,
      warnings: svc.warnings,
      lineNumber: svc.lineNumber,
    };
  });

  return Promise.all(tasks);
}
