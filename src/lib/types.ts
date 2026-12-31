import { z } from "zod";

export const updateSeveritySchema = z.enum([
  "patch",
  "minor",
  "major",
  "pin-latest",
  "new-image",
  "up-to-date",
  "build-only",
  "dynamic-tag",
]);

export type UpdateSeverity = z.infer<typeof updateSeveritySchema>;

export const registrySourceSchema = z.enum(["live", "catalog", "none"]);
export type RegistrySource = z.infer<typeof registrySourceSchema>;

export interface ParsedImageRef {
  raw: string;
  registry: string;
  namespace: string;
  repository: string;
  fullName: string;
  tag: string;
  digest: string | null;
  isOfficial: boolean;
  isDynamic: boolean;
  isFloatingLatest: boolean;
  hasVPrefix: boolean;
  variantSuffix: string;
}

export interface ParsedComposeService {
  serviceName: string;
  imageRaw: string | null;
  hasBuild: boolean;
  lineNumber: number | null;
  imageRef: ParsedImageRef | null;
  warnings: string[];
}

export interface AnalyzedServiceUpdate {
  serviceName: string;
  imageRaw: string | null;
  fullName: string | null;
  registry: string | null;
  currentTag: string | null;
  recommendedTag: string | null;
  recommendedImage: string | null;
  recommendedDigest: string | null;
  availableTags: string[];
  severity: UpdateSeverity;
  registrySource: RegistrySource;
  releaseUrl: string | null;
  summary: string;
  breakingNotes: string | null;
  warnings: string[];
  lineNumber: number | null;
  isNewImage?: boolean;
}

export interface ComposeAnalysisResult {
  valid: boolean;
  fileName: string;
  serviceCount: number;
  updatableCount: number;
  services: AnalyzedServiceUpdate[];
  warnings: string[];
  analyzedAt: string;
}

export const serviceSelectionSchema = z.object({
  serviceName: z.string().min(1).max(120),
  currentImage: z.string().min(1).max(300).nullable(),
  targetImage: z.string().min(1).max(300),
  currentTag: z.string().max(128).nullable(),
  targetTag: z.string().min(1).max(128),
  severity: updateSeveritySchema,
  releaseUrl: z.string().url().nullable().optional(),
  summary: z.string().max(500).optional(),
  breakingNotes: z.string().max(500).nullable().optional(),
  isNewImage: z.boolean().optional(),
});

export type ServiceSelection = z.infer<typeof serviceSelectionSchema>;

export const analyzeComposeRequestSchema = z.object({
  yaml: z.string().min(1, "Docker Compose YAML cannot be empty").max(120000),
  fileName: z.string().min(1).max(120).default("compose.yaml"),
  checkLiveRegistry: z.boolean().default(true),
});

export const fetchGitRequestSchema = z.object({
  repoUrl: z
    .string()
    .min(3, "Enter a GitHub repository (owner/repo or https://github.com/owner/repo)")
    .max(300),
  branch: z.string().max(120).optional(),
  filePath: z.string().max(240).optional(),
});

export const generatePrRequestSchema = z.object({
  yaml: z.string().min(1, "Docker Compose YAML cannot be empty").max(120000),
  fileName: z.string().min(1).max(120).default("compose.yaml"),
  repository: z.string().max(160).default("org/infrastructure"),
  baseBranch: z.string().min(1).max(80).default("main"),
  commitPrefix: z.enum(["chore(deps)", "build(docker)", "fix(deps)"]).default("chore(deps)"),
  includeDigestPinning: z.boolean().default(false),
  autoMergePatch: z.boolean().default(true),
  updates: z.array(serviceSelectionSchema).min(1, "Select at least one image update to generate a pull request"),
});

export const generateChangelogRequestSchema = z.object({
  repository: z.string().max(160).default("org/infrastructure"),
  fileName: z.string().min(1).max(120).default("compose.yaml"),
  versionLabel: z.string().min(1).max(60).default("Unreleased"),
  format: z.enum(["keepachangelog", "github-release", "json"]).default("keepachangelog"),
  updates: z.array(serviceSelectionSchema).min(1, "Provide at least one image entry for the changelog"),
});

export interface GeneratedPullRequestResult {
  branchName: string;
  prTitle: string;
  commitMessage: string;
  prBodyMarkdown: string;
  updatedYaml: string;
  unifiedDiff: string;
  diffStats: {
    additions: number;
    deletions: number;
    filesChanged: number;
  };
  changelogMarkdown: string;
  changelogJson: Record<string, unknown>;
  renovateConfigJson: string;
  gitCommands: string;
  validationNotes: string[];
}
