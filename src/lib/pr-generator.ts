import { createTwoFilesPatch } from "diff";
import { applyImageUpdatesToYaml, parseImageReference } from "./compose-parser";
import type { GeneratedPullRequestResult, ServiceSelection } from "./types";

function slugifyBranchSegment(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
}

function getIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatSeverityLabel(severity: ServiceSelection["severity"]): string {
  switch (severity) {
    case "major":
      return "major";
    case "minor":
      return "minor";
    case "patch":
      return "patch";
    case "pin-latest":
      return "pin";
    case "new-image":
      return "new";
    default:
      return severity;
  }
}

export function buildChangelogOutputs(params: {
  repository: string;
  fileName: string;
  versionLabel: string;
  updates: ServiceSelection[];
}): {
  keepAChangelogMarkdown: string;
  githubReleaseMarkdown: string;
  structuredJson: Record<string, unknown>;
} {
  const date = getIsoDate();
  const added = params.updates.filter((u) => u.severity === "new-image" || u.isNewImage);
  const breaking = params.updates.filter(
    (u) => u.severity === "major" && !u.isNewImage
  );
  const pinned = params.updates.filter((u) => u.severity === "pin-latest");
  const changed = params.updates.filter(
    (u) =>
      u.severity !== "new-image" &&
      !u.isNewImage &&
      u.severity !== "major" &&
      u.severity !== "pin-latest"
  );

  const lines: string[] = [
    `# Changelog`,
    ``,
    `All notable Docker Compose image updates for \`${params.repository}\` (\`${params.fileName}\`) are documented in this file.`,
    ``,
    `## [${params.versionLabel}] - ${date}`,
    ``,
  ];

  if (added.length > 0) {
    lines.push(`### Added`);
    for (const item of added) {
      const link = item.releaseUrl ? ` ([release notes](${item.releaseUrl}))` : "";
      const desc = item.summary ? ` - ${item.summary}` : "";
      lines.push(
        `- **${item.serviceName}**: add initial pinned image \`${item.targetImage}\`${desc}${link}`
      );
    }
    lines.push(``);
  }

  if (breaking.length > 0) {
    lines.push(`### Breaking Changes`);
    for (const item of breaking) {
      const fromTag = item.currentTag ?? "unpinned";
      const note = item.breakingNotes ? ` ${item.breakingNotes}` : "";
      const link = item.releaseUrl ? ` ([release notes](${item.releaseUrl}))` : "";
      lines.push(
        `- **${item.serviceName}**: major bump \`${fromTag}\` -> \`${item.targetTag}\` (\`${item.targetImage}\`).${note}${link}`
      );
    }
    lines.push(``);
  }

  if (pinned.length > 0) {
    lines.push(`### Security and Pinning`);
    for (const item of pinned) {
      const fromTag = item.currentTag ?? "latest";
      const link = item.releaseUrl ? ` ([release notes](${item.releaseUrl}))` : "";
      lines.push(
        `- **${item.serviceName}**: pin floating tag \`${fromTag}\` -> \`${item.targetTag}\` (\`${item.targetImage}\`)${link}`
      );
    }
    lines.push(``);
  }

  if (changed.length > 0) {
    lines.push(`### Changed`);
    for (const item of changed) {
      const fromTag = item.currentTag ?? "initial";
      const link = item.releaseUrl ? ` ([release notes](${item.releaseUrl}))` : "";
      const desc = item.summary ? ` - ${item.summary}` : "";
      lines.push(
        `- **${item.serviceName}**: update \`${fromTag}\` -> \`${item.targetTag}\` (${formatSeverityLabel(item.severity)})${desc}${link}`
      );
    }
    lines.push(``);
  }

  const keepAChangelogMarkdown = lines.join("\n").trimEnd() + "\n";

  const ghLines: string[] = [
    `## Container Image Updates (${date})`,
    ``,
    `Manifest: \`${params.fileName}\` in \`${params.repository}\``,
    ``,
    `| Service | Change Type | From | To | Release Notes |`,
    `| :--- | :--- | :--- | :--- | :--- |`,
  ];

  for (const item of params.updates) {
    const fromCell = item.isNewImage || item.severity === "new-image" ? "`(new service)`" : `\`${item.currentTag ?? "latest"}\``;
    const toCell = `\`${item.targetTag}\``;
    const linkCell = item.releaseUrl ? `[Release](${item.releaseUrl})` : "N/A";
    ghLines.push(
      `| \`${item.serviceName}\` | ${formatSeverityLabel(item.severity)} | ${fromCell} | ${toCell} | ${linkCell} |`
    );
  }

  if (added.length > 0) {
    ghLines.push(``, `### Newly Added Images`);
    for (const item of added) {
      ghLines.push(
        `- \`${item.serviceName}\` initialized on \`${item.targetImage}\`${item.summary ? `: ${item.summary}` : ""}`
      );
    }
  }

  const githubReleaseMarkdown = ghLines.join("\n").trimEnd() + "\n";

  const structuredJson = {
    schemaVersion: "1.0.0",
    repository: params.repository,
    manifest: params.fileName,
    release: params.versionLabel,
    generatedAt: new Date().toISOString(),
    summary: {
      totalEntries: params.updates.length,
      added: added.length,
      breaking: breaking.length,
      pinned: pinned.length,
      changed: changed.length,
    },
    entries: params.updates.map((item) => ({
      service: item.serviceName,
      category:
        item.isNewImage || item.severity === "new-image"
          ? "added"
          : item.severity === "major"
            ? "breaking"
            : item.severity === "pin-latest"
              ? "pinning"
              : "changed",
      severity: item.severity,
      previousImage: item.currentImage,
      targetImage: item.targetImage,
      previousTag: item.currentTag,
      targetTag: item.targetTag,
      summary: item.summary ?? null,
      breakingNotes: item.breakingNotes ?? null,
      releaseUrl: item.releaseUrl ?? null,
    })),
  };

  return { keepAChangelogMarkdown, githubReleaseMarkdown, structuredJson };
}

export function buildRenovateConfig(params: {
  fileName: string;
  includeDigestPinning: boolean;
  autoMergePatch: boolean;
  updates: ServiceSelection[];
}): string {
  const escapedFile = params.fileName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const config = {
    $schema: "https://docs.renovatebot.com/renovate-schema.json",
    extends: [
      "config:recommended",
      ...(params.includeDigestPinning ? ["docker:pinDigests"] : []),
    ],
    "docker-compose": {
      managerFilePatterns: [`/(^|/)${escapedFile}$/`],
    },
    labels: ["dependencies", "docker-compose"],
    prConcurrentLimit: 4,
    packageRules: [
      {
        description: "Group non-major Docker Compose updates into a single weekly PR",
        matchManagers: ["docker-compose"],
        matchUpdateTypes: ["minor", "patch"],
        groupName: "docker-compose non-major updates",
        automerge: params.autoMergePatch,
        automergeType: "pr",
      },
      {
        description: "Require manual review for major container image upgrades",
        matchManagers: ["docker-compose"],
        matchUpdateTypes: ["major"],
        dependencyDashboardApproval: true,
        labels: ["dependencies", "docker-compose", "breaking-review"],
      },
    ],
  };

  return JSON.stringify(config, null, 2) + "\n";
}

export function generatePullRequestBundle(params: {
  yaml: string;
  fileName: string;
  repository: string;
  baseBranch: string;
  commitPrefix: "chore(deps)" | "build(docker)" | "fix(deps)";
  includeDigestPinning: boolean;
  autoMergePatch: boolean;
  updates: ServiceSelection[];
}): GeneratedPullRequestResult {
  const { updatedYaml, appliedServices, addedServices } = applyImageUpdatesToYaml(
    params.yaml,
    params.updates
  );

  const unifiedDiff = createTwoFilesPatch(
    `a/${params.fileName}`,
    `b/${params.fileName}`,
    params.yaml.endsWith("\n") ? params.yaml : `${params.yaml}\n`,
    updatedYaml,
    "base",
    "updated",
    { context: 3 }
  );

  let additions = 0;
  let deletions = 0;
  for (const line of unifiedDiff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions += 1;
    if (line.startsWith("-") && !line.startsWith("---")) deletions += 1;
  }

  const primary = params.updates[0]!;
  const isSingle = params.updates.length === 1;
  const branchSlug = isSingle
    ? `${slugifyBranchSegment(primary.serviceName)}-${slugifyBranchSegment(primary.targetTag)}`
    : `compose-updates-${getIsoDate()}`;
  const branchName = `renovate/${branchSlug}`;

  const prTitle = isSingle
    ? primary.isNewImage || primary.severity === "new-image"
      ? `${params.commitPrefix}: add ${primary.serviceName} (${primary.targetImage})`
      : `${params.commitPrefix}: update ${primary.serviceName} docker tag to ${primary.targetTag}`
    : `${params.commitPrefix}: update ${params.updates.length} docker compose images in ${params.fileName}`;

  const commitMessage = [
    prTitle,
    "",
    ...params.updates.map((u) =>
      u.isNewImage || u.severity === "new-image"
        ? `- ${u.serviceName}: add ${u.targetImage}`
        : `- ${u.serviceName}: ${u.currentTag ?? "latest"} -> ${u.targetTag}`
    ),
  ].join("\n");

  const changelog = buildChangelogOutputs({
    repository: params.repository,
    fileName: params.fileName,
    versionLabel: "Unreleased",
    updates: params.updates,
  });

  const majorUpdates = params.updates.filter((u) => u.severity === "major");
  const newUpdates = params.updates.filter((u) => u.severity === "new-image" || u.isNewImage);

  const prLines: string[] = [
    `## Summary`,
    ``,
    `Automated Docker Compose image update bundle for \`${params.fileName}\` targeting \`${params.baseBranch}\`.`,
    ``,
    `| Service | Image | Change | Current | Target | Release Notes |`,
    `| :--- | :--- | :--- | :--- | :--- | :--- |`,
  ];

  for (const item of params.updates) {
    const parsedTarget = parseImageReference(item.targetImage);
    const currentCell =
      item.isNewImage || item.severity === "new-image"
        ? "`(new)`"
        : `\`${item.currentTag ?? "latest"}\``;
    const notesCell = item.releaseUrl ? `[Notes](${item.releaseUrl})` : "N/A";
    prLines.push(
      `| \`${item.serviceName}\` | \`${parsedTarget.fullName}\` | \`${formatSeverityLabel(item.severity)}\` | ${currentCell} | \`${item.targetTag}\` | ${notesCell} |`
    );
  }

  if (majorUpdates.length > 0) {
    prLines.push(``, `## Breaking Review Checklist`);
    for (const item of majorUpdates) {
      prLines.push(
        `- [ ] Verify \`${item.serviceName}\` upgrade (\`${item.currentTag ?? "?"}\` -> \`${item.targetTag}\`): ${item.breakingNotes ?? "Check upstream breaking changes and volume compatibility."}`
      );
    }
  }

  if (newUpdates.length > 0) {
    prLines.push(``, `## New Image Onboarding`);
    for (const item of newUpdates) {
      prLines.push(
        `- [ ] Confirm resource limits, healthcheck, and network policies for newly added \`${item.serviceName}\` (\`${item.targetImage}\`).`
      );
    }
  }

  prLines.push(
    ``,
    `## Verification`,
    ``,
    "```bash",
    `docker compose -f ${params.fileName} config --quiet`,
    `docker compose -f ${params.fileName} pull`,
    `docker compose -f ${params.fileName} up -d --remove-orphans`,
    "```",
    ``,
    `## Rollback`,
    ``,
    "```bash",
    `git revert HEAD && docker compose -f ${params.fileName} up -d`,
    "```"
  );

  const prBodyMarkdown = prLines.join("\n") + "\n";

  const renovateConfigJson = buildRenovateConfig({
    fileName: params.fileName,
    includeDigestPinning: params.includeDigestPinning,
    autoMergePatch: params.autoMergePatch,
    updates: params.updates,
  });

  const gitCommands = [
    `git checkout -b ${branchName}`,
    `git apply compose-updates.patch`,
    `docker compose -f ${params.fileName} config --quiet`,
    `git add ${params.fileName}`,
    `git commit -m "${prTitle.replace(/"/g, '\\"')}"`,
    `git push -u origin ${branchName}`,
    `gh pr create --base ${params.baseBranch} --title "${prTitle.replace(/"/g, '\\"')}" --body-file PR.md`,
  ].join("\n");

  const validationNotes: string[] = [];
  if (appliedServices.length > 0) {
    validationNotes.push(`Updated ${appliedServices.length} existing service image tag(s) in ${params.fileName}.`);
  }
  if (addedServices.length > 0) {
    validationNotes.push(`Added ${addedServices.length} new service manifest block(s) with initial changelog entries.`);
  }
  if (majorUpdates.length > 0) {
    validationNotes.push(`Flagged ${majorUpdates.length} major version jump(s) for manual review.`);
  }

  return {
    branchName,
    prTitle,
    commitMessage,
    prBodyMarkdown,
    updatedYaml,
    unifiedDiff,
    diffStats: {
      additions,
      deletions,
      filesChanged: additions > 0 || deletions > 0 ? 1 : 0,
    },
    changelogMarkdown: changelog.keepAChangelogMarkdown,
    changelogJson: changelog.structuredJson,
    renovateConfigJson,
    gitCommands,
    validationNotes,
  };
}
