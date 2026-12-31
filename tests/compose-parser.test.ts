import { describe, expect, it } from "vitest";
import {
  applyImageUpdatesToYaml,
  compareSemver,
  parseComposeYaml,
  parseImageReference,
  parseSemverTag,
} from "@/lib/compose-parser";

describe("parseImageReference", () => {
  it("parses official library image with variant tag", () => {
    const ref = parseImageReference("postgres:16.1-alpine");
    expect(ref.registry).toBe("docker.io");
    expect(ref.namespace).toBe("library");
    expect(ref.repository).toBe("postgres");
    expect(ref.fullName).toBe("postgres");
    expect(ref.tag).toBe("16.1-alpine");
    expect(ref.isOfficial).toBe(true);
    expect(ref.variantSuffix).toBe("-alpine");
    expect(ref.isFloatingLatest).toBe(false);
  });

  it("parses private registry with port, namespace, tag, and digest", () => {
    const ref = parseImageReference(
      "registry.internal:5000/payments/worker:v2.4.1@sha256:abcdef123456"
    );
    expect(ref.registry).toBe("registry.internal:5000");
    expect(ref.namespace).toBe("payments");
    expect(ref.repository).toBe("worker");
    expect(ref.tag).toBe("v2.4.1");
    expect(ref.digest).toBe("sha256:abcdef123456");
    expect(ref.hasVPrefix).toBe(true);
  });

  it("flags floating latest and dynamic environment variable tags", () => {
    const floating = parseImageReference("otel/opentelemetry-collector-contrib:latest");
    expect(floating.isFloatingLatest).toBe(true);

    const dynamic = parseImageReference("ghcr.io/org/api:${APP_VERSION:-1.0.0}");
    expect(dynamic.isDynamic).toBe(true);
  });
});

describe("parseSemverTag and compareSemver", () => {
  it("compares semver tags accurately", () => {
    const v1 = parseSemverTag("v2.11.0");
    const v2 = parseSemverTag("v2.11.21");
    const v3 = parseSemverTag("v3.3.4");
    expect(v1 && v2 && v3).toBeTruthy();
    expect(compareSemver(v2!, v1!)).toBeGreaterThan(0);
    expect(compareSemver(v3!, v2!)).toBeGreaterThan(0);
  });
});

describe("parseComposeYaml", () => {
  it("parses valid compose file and extracts services with line numbers", () => {
    const yaml = `services:
  web:
    image: nginx:1.25.3-alpine
    ports:
      - "80:80"
  worker:
    build: ./worker
`;
    const parsed = parseComposeYaml(yaml);
    expect(parsed.valid).toBe(true);
    expect(parsed.services).toHaveLength(2);
    expect(parsed.services[0]?.serviceName).toBe("web");
    expect(parsed.services[0]?.lineNumber).toBe(3);
    expect(parsed.services[1]?.hasBuild).toBe(true);
    expect(parsed.services[1]?.imageRaw).toBeNull();
  });

  it("returns structured error when services mapping is missing", () => {
    const parsed = parseComposeYaml("networks:\n  default:\n    driver: bridge\n");
    expect(parsed.valid).toBe(false);
    expect(parsed.error?.message).toContain("services");
  });

  it("returns line number for malformed YAML", () => {
    const parsed = parseComposeYaml("services:\n  web:\n    image: [unclosed\n");
    expect(parsed.valid).toBe(false);
    expect(parsed.error?.line).toBeGreaterThan(0);
  });
});

describe("applyImageUpdatesToYaml", () => {
  it("updates existing image tag and appends new image service cleanly", () => {
    const original = `services:
  web:
    image: nginx:1.25.3-alpine
    restart: unless-stopped

volumes:
  cache:
`;
    const { updatedYaml, appliedServices, addedServices } = applyImageUpdatesToYaml(original, [
      {
        serviceName: "web",
        currentImage: "nginx:1.25.3-alpine",
        targetImage: "nginx:1.27.4-alpine",
        currentTag: "1.25.3-alpine",
        targetTag: "1.27.4-alpine",
        severity: "minor",
      },
      {
        serviceName: "vector-logs",
        currentImage: null,
        targetImage: "timberio/vector:0.44.0-alpine",
        currentTag: null,
        targetTag: "0.44.0-alpine",
        severity: "new-image",
        isNewImage: true,
      },
    ]);

    expect(appliedServices).toEqual(["web"]);
    expect(addedServices).toEqual(["vector-logs"]);
    expect(updatedYaml).toContain("image: nginx:1.27.4-alpine");
    expect(updatedYaml).toContain("vector-logs:");
    expect(updatedYaml).toContain("image: timberio/vector:0.44.0-alpine");

    const reparsed = parseComposeYaml(updatedYaml);
    expect(reparsed.valid).toBe(true);
    expect(reparsed.services).toHaveLength(2);
  });
});
