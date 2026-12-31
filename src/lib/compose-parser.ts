import { LineCounter, isMap, isPair, isScalar, parseDocument } from "yaml";
import type { ParsedComposeService, ParsedImageRef, ServiceSelection } from "./types";

export interface ComposeParseError {
  message: string;
  line: number | null;
  column: number | null;
}

export interface ComposeParseOutput {
  valid: boolean;
  services: ParsedComposeService[];
  warnings: string[];
  error?: ComposeParseError;
}

const KNOWN_REGISTRY_HOSTS = new Set(["localhost"]);

function looksLikeRegistry(segment: string): boolean {
  return segment.includes(".") || segment.includes(":") || KNOWN_REGISTRY_HOSTS.has(segment);
}

export interface SemverParts {
  major: number;
  minor: number;
  patch: number;
  hasVPrefix: boolean;
  variantSuffix: string;
  precision: number;
}

const SEMVER_TAG_REGEX = /^(v?)(\d+)(?:\.(\d+))?(?:\.(\d+))?(-[a-zA-Z0-9._-]+)?$/;

export function parseSemverTag(tag: string): SemverParts | null {
  const match = SEMVER_TAG_REGEX.exec(tag.trim());
  if (!match) {
    return null;
  }

  const hasVPrefix = match[1] === "v";
  const major = Number(match[2]);
  const minor = match[3] !== undefined ? Number(match[3]) : 0;
  const patch = match[4] !== undefined ? Number(match[4]) : 0;
  const precision = match[4] !== undefined ? 3 : match[3] !== undefined ? 2 : 1;
  const variantSuffix = match[5] ?? "";

  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null;
  }

  return { major, minor, patch, hasVPrefix, variantSuffix, precision };
}

export function compareSemver(a: SemverParts, b: SemverParts): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  return a.precision - b.precision;
}

export function parseImageReference(rawInput: string): ParsedImageRef {
  const raw = rawInput.trim();
  const isDynamic = /\$\{[^}]+\}|\$[A-Z0-9_]+/i.test(raw);

  let withoutDigest = raw;
  let digest: string | null = null;
  const digestIdx = raw.indexOf("@");
  if (digestIdx !== -1) {
    withoutDigest = raw.slice(0, digestIdx);
    digest = raw.slice(digestIdx + 1) || null;
  }

  // Split tag only after the final slash so registry ports (registry:5000/app) stay intact.
  const lastSlash = withoutDigest.lastIndexOf("/");
  const colonIdx = withoutDigest.indexOf(":", lastSlash + 1);
  let namePart = withoutDigest;
  let tag = "latest";
  if (colonIdx !== -1) {
    namePart = withoutDigest.slice(0, colonIdx);
    tag = withoutDigest.slice(colonIdx + 1) || "latest";
  }

  const segments = namePart.split("/").filter(Boolean);
  let registry = "docker.io";
  let namespace = "library";
  let repository = namePart;
  let isOfficial = false;

  if (segments.length === 1) {
    repository = segments[0] ?? namePart;
    isOfficial = true;
  } else if (segments.length === 2) {
    const first = segments[0] ?? "";
    const second = segments[1] ?? "";
    if (looksLikeRegistry(first)) {
      registry = first;
      namespace = "";
      repository = second;
    } else {
      namespace = first;
      repository = second;
    }
  } else if (segments.length >= 3) {
    const first = segments[0] ?? "";
    if (looksLikeRegistry(first)) {
      registry = first;
      namespace = segments[1] ?? "";
      repository = segments.slice(2).join("/");
    } else {
      namespace = first;
      repository = segments.slice(1).join("/");
    }
  }

  const fullName =
    registry === "docker.io"
      ? isOfficial
        ? repository
        : `${namespace}/${repository}`
      : namespace
        ? `${registry}/${namespace}/${repository}`
        : `${registry}/${repository}`;

  const parsedSemver = parseSemverTag(tag);
  const isFloatingLatest =
    !isDynamic &&
    (tag === "latest" ||
      tag === "stable" ||
      tag === "edge" ||
      tag === "alpine" ||
      tag === "main");

  return {
    raw,
    registry,
    namespace,
    repository,
    fullName,
    tag,
    digest,
    isOfficial,
    isDynamic,
    isFloatingLatest,
    hasVPrefix: parsedSemver?.hasVPrefix ?? false,
    variantSuffix: parsedSemver?.variantSuffix ?? "",
  };
}

export function formatUpdatedImage(
  ref: ParsedImageRef,
  targetTag: string,
  targetDigest?: string | null
): string {
  const base = `${ref.fullName}:${targetTag}`;
  if (targetDigest) {
    return `${base}@${targetDigest}`;
  }
  return base;
}

export function parseComposeYaml(yamlContent: string): ComposeParseOutput {
  const trimmed = yamlContent.trim();
  if (!trimmed) {
    return {
      valid: false,
      services: [],
      warnings: [],
      error: {
        message: "Compose file is empty. Paste a compose.yaml manifest or load a starter preset.",
        line: 1,
        column: 1,
      },
    };
  }

  const lineCounter = new LineCounter();
  const doc = parseDocument(yamlContent, {
    lineCounter,
    prettyErrors: false,
    strict: false,
  });

  if (doc.errors.length > 0) {
    const firstErr = doc.errors[0]!;
    const offset = firstErr.pos?.[0];
    const pos =
      firstErr.linePos?.[0] ??
      (typeof offset === "number" ? lineCounter.linePos(offset) : undefined);
    return {
      valid: false,
      services: [],
      warnings: [],
      error: {
        message: firstErr.message.replace(/\s+/g, " ").trim(),
        line: pos?.line ?? null,
        column: pos?.col ?? null,
      },
    };
  }

  const warnings: string[] = [];
  if (!isMap(doc.contents)) {
    return {
      valid: false,
      services: [],
      warnings: [],
      error: {
        message: "Root YAML document must be a mapping containing a top-level 'services' key.",
        line: 1,
        column: 1,
      },
    };
  }

  let servicesNode: unknown = null;
  for (const item of doc.contents.items) {
    if (isPair(item) && isScalar(item.key)) {
      const keyStr = String(item.key.value);
      if (keyStr === "version") {
        warnings.push(
          "Top-level 'version' key is obsolete in Docker Compose v2 and can be removed."
        );
      }
      if (keyStr === "services") {
        servicesNode = item.value;
      }
    }
  }

  if (!servicesNode || !isMap(servicesNode)) {
    return {
      valid: false,
      services: [],
      warnings,
      error: {
        message: "Missing or invalid 'services' mapping. Define at least one service under 'services:'.",
        line: 1,
        column: 1,
      },
    };
  }

  const services: ParsedComposeService[] = [];

  for (const pair of servicesNode.items) {
    if (!isPair(pair) || !isScalar(pair.key)) {
      continue;
    }

    const serviceName = String(pair.key.value);
    const serviceWarnings: string[] = [];
    let imageRaw: string | null = null;
    let hasBuild = false;
    let lineNumber: number | null = null;

    if (isMap(pair.value)) {
      for (const prop of pair.value.items) {
        if (!isPair(prop) || !isScalar(prop.key)) {
          continue;
        }
        const propKey = String(prop.key.value);
        if (propKey === "image" && isScalar(prop.value) && prop.value.value != null) {
          imageRaw = String(prop.value.value).trim();
          const offset = prop.value.range?.[0];
          if (typeof offset === "number") {
            lineNumber = lineCounter.linePos(offset).line;
          }
        }
        if (propKey === "build") {
          hasBuild = true;
        }
      }
    }

    if (!imageRaw && !hasBuild) {
      serviceWarnings.push(`Service '${serviceName}' defines neither 'image' nor 'build'.`);
    }

    const imageRef = imageRaw ? parseImageReference(imageRaw) : null;
    if (imageRef?.isFloatingLatest) {
      serviceWarnings.push(
        `Floating tag ':${imageRef.tag}' breaks reproducible rollbacks. Pin to an explicit version tag.`
      );
    }
    if (imageRef?.isDynamic) {
      serviceWarnings.push(
        `Image tag uses environment interpolation (${imageRef.raw}). Verify default fallback values before automating updates.`
      );
    }

    services.push({
      serviceName,
      imageRaw,
      hasBuild,
      lineNumber,
      imageRef,
      warnings: serviceWarnings,
    });
  }

  if (services.length === 0) {
    return {
      valid: false,
      services: [],
      warnings,
      error: {
        message: "The 'services' section contains no service entries.",
        line: 1,
        column: 1,
      },
    };
  }

  return {
    valid: true,
    services,
    warnings,
  };
}

export function applyImageUpdatesToYaml(
  originalYaml: string,
  updates: ServiceSelection[]
): { updatedYaml: string; appliedServices: string[]; addedServices: string[] } {
  const updateMap = new Map<string, ServiceSelection>();
  for (const update of updates) {
    updateMap.set(update.serviceName, update);
  }

  const doc = parseDocument(originalYaml, { keepSourceTokens: true });
  const appliedServices: string[] = [];
  const addedServices: string[] = [];

  if (!isMap(doc.contents)) {
    return { updatedYaml: originalYaml, appliedServices, addedServices };
  }

  const servicesPair = doc.contents.items.find(
    (item) => isPair(item) && isScalar(item.key) && String(item.key.value) === "services"
  );

  if (!servicesPair || !isPair(servicesPair) || !isMap(servicesPair.value)) {
    return { updatedYaml: originalYaml, appliedServices, addedServices };
  }

  const existingNames = new Set<string>();
  const replacements: Array<{ start: number; end: number; value: string; serviceName: string }> = [];

  for (const svcPair of servicesPair.value.items) {
    if (!isPair(svcPair) || !isScalar(svcPair.key)) {
      continue;
    }
    const name = String(svcPair.key.value);
    existingNames.add(name);

    const selection = updateMap.get(name);
    if (!selection || !isMap(svcPair.value)) {
      continue;
    }

    const imagePair = svcPair.value.items.find(
      (prop) => isPair(prop) && isScalar(prop.key) && String(prop.key.value) === "image"
    );
    if (imagePair && isPair(imagePair) && isScalar(imagePair.value)) {
      const range = imagePair.value.range;
      if (range && typeof range[0] === "number" && typeof range[1] === "number") {
        // Preserve surrounding quotes if the original image scalar was explicitly quoted.
        const originalSlice = originalYaml.slice(range[0], range[1]);
        const quoteChar =
          (originalSlice.startsWith('"') && originalSlice.endsWith('"')) ||
          (originalSlice.startsWith("'") && originalSlice.endsWith("'"))
            ? originalSlice[0]!
            : "";
        replacements.push({
          start: range[0],
          end: range[1],
          value: quoteChar ? `${quoteChar}${selection.targetImage}${quoteChar}` : selection.targetImage,
          serviceName: name,
        });
      }
      appliedServices.push(name);
    }
  }

  // Splice only exact image scalar ranges in reverse offset order so comments and formatting stay verbatim.
  let output = originalYaml;
  for (const rep of replacements.sort((a, b) => b.start - a.start)) {
    output = output.slice(0, rep.start) + rep.value + output.slice(rep.end);
  }
  const newEntries = updates.filter(
    (u) => !existingNames.has(u.serviceName) && (u.isNewImage || u.severity === "new-image")
  );

  if (newEntries.length > 0) {
    const newBlocks = newEntries.map(
      (entry) =>
        `  ${entry.serviceName}:\n    image: ${entry.targetImage}\n    restart: unless-stopped\n`
    );

    const lines = output.split("\n");
    // Insert right before the next top-level key (e.g. volumes:, networks:) after services:, or at EOF.
    let servicesStartIdx = lines.findIndex((line) => /^services\s*:/.test(line));
    if (servicesStartIdx === -1) {
      servicesStartIdx = 0;
    }
    let insertIdx = lines.length;
    for (let i = servicesStartIdx + 1; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      if (/^[a-zA-Z0-9_-]+\s*:/.test(line)) {
        insertIdx = i;
        break;
      }
    }

    const prefix = lines.slice(0, insertIdx);
    const suffix = lines.slice(insertIdx);
    while (prefix.length > 0 && prefix[prefix.length - 1]?.trim() === "") {
      prefix.pop();
    }

    const joined = [
      ...prefix,
      "",
      ...newBlocks.join("\n").trimEnd().split("\n"),
      ...(suffix.length > 0 ? ["", ...suffix] : [""]),
    ].join("\n");

    output = joined;
    for (const entry of newEntries) {
      addedServices.push(entry.serviceName);
    }
  }

  return {
    updatedYaml: output.endsWith("\n") ? output : `${output}\n`,
    appliedServices,
    addedServices,
  };
}
