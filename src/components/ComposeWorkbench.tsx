"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconAlertTriangle,
  IconBrandGit,
  IconCheck,
  IconCopy,
  IconDownload,
  IconFileDiff,
  IconGitPullRequest,
  IconKeyboard,
  IconListDetails,
  IconPlus,
  IconRefresh,
  IconSettings,
  IconTrash,
} from "@tabler/icons-react";
import { BrandMark } from "./BrandMark";
import { DiffViewer } from "./DiffViewer";
import { ShortcutModal } from "./ShortcutModal";
import { COMPOSE_PRESETS, SAMPLE_NEW_IMAGE_ENTRY, type ComposePreset } from "@/lib/presets";
import type {
  AnalyzedServiceUpdate,
  ComposeAnalysisResult,
  GeneratedPullRequestResult,
  ServiceSelection,
  UpdateSeverity,
} from "@/lib/types";

type OutputTab = "pr" | "diff" | "changelog" | "renovate";
type ChangelogFormat = "keepachangelog" | "github-release" | "json";

interface EditableServiceRow extends AnalyzedServiceUpdate {
  selected: boolean;
  targetTagInput: string;
}

function severityPillStyles(severity: UpdateSeverity): { label: string; className: string } {
  switch (severity) {
    case "major":
      return {
        label: "major",
        className: "border-status-danger-border bg-status-danger-bg text-status-danger",
      };
    case "minor":
      return {
        label: "minor",
        className: "border-status-warn-border bg-status-warn-bg text-status-warn",
      };
    case "patch":
      return {
        label: "patch",
        className: "border-status-add-border bg-status-add-bg text-status-add",
      };
    case "pin-latest":
      return {
        label: "pin tag",
        className: "border-status-warn-border bg-status-warn-bg text-status-warn",
      };
    case "new-image":
      return {
        label: "new image",
        className: "border-accent-border bg-accent-soft text-accent",
      };
    case "up-to-date":
      return {
        label: "current",
        className: "border-border bg-surface-muted text-ink-muted",
      };
    case "build-only":
      return {
        label: "local build",
        className: "border-border bg-surface-muted text-ink-muted",
      };
    case "dynamic-tag":
      return {
        label: "env var",
        className: "border-border bg-surface-muted text-ink-muted",
      };
  }
}

function triggerFileDownload(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function ComposeWorkbench() {
  const initialPreset = COMPOSE_PRESETS[0]!;

  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id);
  const [yamlText, setYamlText] = useState<string>(initialPreset.yaml);
  const [fileName, setFileName] = useState<string>(initialPreset.fileName);
  const [repository, setRepository] = useState<string>(initialPreset.repository);
  const [baseBranch, setBaseBranch] = useState<string>("main");
  const [commitPrefix, setCommitPrefix] = useState<"chore(deps)" | "build(docker)" | "fix(deps)">(
    "chore(deps)"
  );
  const [includeDigestPinning, setIncludeDigestPinning] = useState<boolean>(false);
  const [autoMergePatch, setAutoMergePatch] = useState<boolean>(true);
  const [checkLiveRegistry, setCheckLiveRegistry] = useState<boolean>(true);

  const [gitRepoInput, setGitRepoInput] = useState<string>("");
  const [gitFetchLoading, setGitFetchLoading] = useState<boolean>(false);
  const [gitFetchError, setGitFetchError] = useState<string | null>(null);
  const [gitShake, setGitShake] = useState<boolean>(false);
  const [gitSourceLink, setGitSourceLink] = useState<string | null>(null);

  const [scanLoading, setScanLoading] = useState<boolean>(false);
  const [scanError, setScanError] = useState<{
    message: string;
    line: number | null;
    column: number | null;
  } | null>(null);
  const [analysisWarnings, setAnalysisWarnings] = useState<string[]>([]);
  const [rows, setRows] = useState<EditableServiceRow[]>([]);

  const [showNewImageForm, setShowNewImageForm] = useState<boolean>(false);
  const [newServiceName, setNewServiceName] = useState<string>("vector-logs");
  const [newImageRepo, setNewImageRepo] = useState<string>("timberio/vector");
  const [newImageTag, setNewImageTag] = useState<string>("0.44.0-alpine");
  const [newImageSummary, setNewImageSummary] = useState<string>(
    "Initial pinned release for structured container log shipping."
  );

  const [prLoading, setPrLoading] = useState<boolean>(false);
  const [prError, setPrError] = useState<string | null>(null);
  const [prResult, setPrResult] = useState<GeneratedPullRequestResult | null>(null);

  const [activeTab, setActiveTab] = useState<OutputTab>("pr");
  const [changelogFormat, setChangelogFormat] = useState<ChangelogFormat>("keepachangelog");
  const [changelogPreview, setChangelogPreview] = useState<string | null>(null);
  const [changelogLoading, setChangelogLoading] = useState<boolean>(false);
  const [changelogNotice, setChangelogNotice] = useState<string | null>(null);

  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);

  const hasBootstrapped = useRef(false);

  const runScan = useCallback(
    async (sourceYaml: string, sourceFileName: string, liveLookup: boolean) => {
      if (!sourceYaml.trim()) {
        setRows([]);
        setScanError(null);
        setAnalysisWarnings([]);
        return;
      }

      setScanLoading(true);
      setScanError(null);

      try {
        const res = await fetch("/api/compose/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            yaml: sourceYaml,
            fileName: sourceFileName,
            checkLiveRegistry: liveLookup,
          }),
        });

        const payload = await res.json();
        if (!res.ok) {
          setScanError({
            message: payload.error ?? "Failed to analyze Docker Compose file.",
            line: payload.line ?? null,
            column: payload.column ?? null,
          });
          setRows([]);
          return;
        }

        const data = payload as ComposeAnalysisResult;
        setAnalysisWarnings(data.warnings ?? []);
        setRows(
          data.services.map((svc) => {
            const shouldSelect =
              svc.severity === "patch" ||
              svc.severity === "minor" ||
              svc.severity === "major" ||
              svc.severity === "pin-latest";
            return {
              ...svc,
              selected: shouldSelect,
              targetTagInput: svc.recommendedTag ?? svc.currentTag ?? "",
            };
          })
        );
      } catch {
        setScanError({
          message: "Network error while scanning compose services. Retry the scan.",
          line: null,
          column: null,
        });
      } finally {
        setScanLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (hasBootstrapped.current) return;
    hasBootstrapped.current = true;
    void runScan(initialPreset.yaml, initialPreset.fileName, true);
  }, [initialPreset.fileName, initialPreset.yaml, runScan]);

  const selectedUpdates = useMemo<ServiceSelection[]>(() => {
    const selections: ServiceSelection[] = [];
    for (const row of rows) {
      if (!row.selected) continue;
      if (!row.fullName || !row.targetTagInput.trim()) continue;
      const targetTag = row.targetTagInput.trim();
      const digestSuffix =
        includeDigestPinning && row.recommendedDigest ? `@${row.recommendedDigest}` : "";
      const targetImage = `${row.fullName}:${targetTag}${digestSuffix}`;
      selections.push({
        serviceName: row.serviceName,
        currentImage: row.imageRaw,
        targetImage,
        currentTag: row.currentTag,
        targetTag,
        severity: row.severity,
        releaseUrl: row.releaseUrl,
        summary: row.summary,
        breakingNotes: row.breakingNotes,
        isNewImage: row.isNewImage || row.severity === "new-image",
      });
    }
    return selections;
  }, [rows, includeDigestPinning]);

  const handleGeneratePr = useCallback(async () => {
    if (!yamlText.trim()) {
      setPrError("Paste or load a Docker Compose file before generating a pull request.");
      return;
    }
    if (selectedUpdates.length === 0) {
      setPrError("Select at least one service image update in the matrix to include in the PR.");
      return;
    }

    setPrLoading(true);
    setPrError(null);
    setChangelogNotice(null);

    try {
      const res = await fetch("/api/pr/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          yaml: yamlText,
          fileName,
          repository,
          baseBranch,
          commitPrefix,
          includeDigestPinning,
          autoMergePatch,
          updates: selectedUpdates,
        }),
      });

      const payload = await res.json();
      if (!res.ok) {
        setPrError(payload.error ?? "Unable to generate pull request.");
        return;
      }

      const data = payload as GeneratedPullRequestResult;
      setPrResult(data);
      setChangelogPreview(
        changelogFormat === "json"
          ? JSON.stringify(data.changelogJson, null, 2) + "\n"
          : data.changelogMarkdown
      );
    } catch {
      setPrError("Network error while generating pull request bundle.");
    } finally {
      setPrLoading(false);
    }
  }, [
    autoMergePatch,
    baseBranch,
    changelogFormat,
    commitPrefix,
    fileName,
    includeDigestPinning,
    repository,
    selectedUpdates,
    yamlText,
  ]);

  const handleChangelogFormatChange = useCallback(
    async (nextFormat: ChangelogFormat) => {
      setChangelogFormat(nextFormat);
      const entries =
        selectedUpdates.length > 0 ? selectedUpdates : [SAMPLE_NEW_IMAGE_ENTRY];

      setChangelogLoading(true);
      try {
        const res = await fetch("/api/changelog/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            repository,
            fileName,
            versionLabel: "Unreleased",
            format: nextFormat,
            updates: entries,
          }),
        });
        if (res.ok) {
          const payload = (await res.json()) as { content: string };
          setChangelogPreview(payload.content);
        }
      } finally {
        setChangelogLoading(false);
      }
    },
    [fileName, repository, selectedUpdates]
  );

  const handleExportSampleChangelog = useCallback(async () => {
    setActiveTab("changelog");
    setChangelogLoading(true);
    setChangelogNotice(null);

    const hasNewImageAlready = selectedUpdates.some(
      (item) => item.isNewImage || item.severity === "new-image"
    );
    const entries: ServiceSelection[] = hasNewImageAlready
      ? selectedUpdates
      : [SAMPLE_NEW_IMAGE_ENTRY, ...selectedUpdates];

    try {
      const res = await fetch("/api/changelog/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repository,
          fileName,
          versionLabel: "Unreleased",
          format: changelogFormat,
          updates: entries,
        }),
      });

      const payload = (await res.json()) as { content?: string; error?: string };
      if (!res.ok || !payload.content) {
        setPrError(payload.error ?? "Failed to build sample changelog.");
        return;
      }

      setChangelogPreview(payload.content);
      const ext = changelogFormat === "json" ? "json" : "md";
      const mime = changelogFormat === "json" ? "application/json" : "text/markdown";
      triggerFileDownload(`CHANGELOG-sample.${ext}`, payload.content, mime);
      setChangelogNotice(
        `Exported CHANGELOG-sample.${ext} including new image entry (${SAMPLE_NEW_IMAGE_ENTRY.serviceName}: ${SAMPLE_NEW_IMAGE_ENTRY.targetImage}).`
      );
    } catch {
      setPrError("Network error while exporting sample changelog.");
    } finally {
      setChangelogLoading(false);
    }
  }, [changelogFormat, fileName, repository, selectedUpdates]);

  const handleExportCurrentChangelog = useCallback(() => {
    const content = changelogPreview ?? prResult?.changelogMarkdown;
    if (!content) return;
    const ext = changelogFormat === "json" ? "json" : "md";
    const mime = changelogFormat === "json" ? "application/json" : "text/markdown";
    triggerFileDownload(`CHANGELOG.${ext}`, content, mime);
    setChangelogNotice(`Downloaded CHANGELOG.${ext}.`);
  }, [changelogFormat, changelogPreview, prResult]);

  const handleFetchGitRepo = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!gitRepoInput.trim()) {
      setGitFetchError("Enter a public GitHub repository such as owner/repo.");
      setGitShake(true);
      setTimeout(() => setGitShake(false), 260);
      return;
    }

    setGitFetchLoading(true);
    setGitFetchError(null);

    try {
      const res = await fetch("/api/git/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: gitRepoInput.trim() }),
      });

      const payload = await res.json();
      if (!res.ok) {
        setGitFetchError(payload.error ?? "Could not fetch compose file from GitHub.");
        setGitShake(true);
        setTimeout(() => setGitShake(false), 260);
        return;
      }

      setActivePresetId("");
      setRepository(payload.repository);
      setBaseBranch(payload.branch);
      setFileName(payload.filePath);
      setYamlText(payload.yaml);
      setGitSourceLink(payload.htmlUrl);
      setPrResult(null);
      await runScan(payload.yaml, payload.filePath, checkLiveRegistry);
    } catch {
      setGitFetchError("Network error contacting GitHub API.");
    } finally {
      setGitFetchLoading(false);
    }
  };

  const handleSelectPreset = (preset: ComposePreset) => {
    setActivePresetId(preset.id);
    setYamlText(preset.yaml);
    setFileName(preset.fileName);
    setRepository(preset.repository);
    setBaseBranch("main");
    setGitSourceLink(null);
    setGitFetchError(null);
    setPrResult(null);
    setChangelogPreview(null);
    setChangelogNotice(null);
    void runScan(preset.yaml, preset.fileName, checkLiveRegistry);
  };

  const handleAddNewImageRow = (event: React.FormEvent) => {
    event.preventDefault();
    const svcName = newServiceName.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
    const repo = newImageRepo.trim();
    const tag = newImageTag.trim();
    if (!svcName || !repo || !tag) return;

    const newRow: EditableServiceRow = {
      serviceName: svcName,
      imageRaw: null,
      fullName: repo,
      registry: repo.includes(".") ? repo.split("/")[0] ?? "docker.io" : "docker.io",
      currentTag: null,
      recommendedTag: tag,
      recommendedImage: `${repo}:${tag}`,
      recommendedDigest: null,
      availableTags: [tag],
      severity: "new-image",
      registrySource: "none",
      releaseUrl: null,
      summary: newImageSummary.trim() || "Initial pinned container image added to manifest.",
      breakingNotes: null,
      warnings: [],
      lineNumber: null,
      isNewImage: true,
      selected: true,
      targetTagInput: tag,
    };

    setRows((prev) => [...prev.filter((r) => r.serviceName !== svcName), newRow]);
    setShowNewImageForm(false);
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(key);
      setTimeout(() => {
        setCopiedTarget((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      setPrError("Clipboard access was denied by the browser.");
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditingField =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void handleGeneratePr();
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void runScan(yamlText, fileName, checkLiveRegistry);
        return;
      }

      if (isEditingField) return;

      if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (event.key === "1") {
        setActiveTab("pr");
      } else if (event.key === "2") {
        setActiveTab("diff");
      } else if (event.key === "3") {
        setActiveTab("changelog");
      } else if (event.key === "4") {
        setActiveTab("renovate");
      } else if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        setShowNewImageForm((prev) => !prev);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [checkLiveRegistry, fileName, handleGeneratePr, runScan, yamlText]);

  const updatableRows = rows.filter(
    (r) => r.severity !== "build-only" && r.severity !== "dynamic-tag"
  );

  return (
    <div className="min-h-svh bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <BrandMark className="h-8 w-8 shrink-0" />
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-ink sm:text-lg">
                Git-Driven Docker Compose Updates
              </h1>
              <p className="truncate text-xs text-ink-muted">
                Compose manifest scanner, PR generator, unified diff, and changelog builder
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex flex-wrap items-center gap-1 rounded-sm border border-border bg-surface-muted p-1"
              role="group"
              aria-label="Starter Docker Compose presets"
            >
              {COMPOSE_PRESETS.map((preset) => {
                const active = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={`min-h-[40px] whitespace-nowrap rounded-xs px-3 text-xs font-medium transition-colors duration-150 ${
                      active
                        ? "bg-surface text-accent shadow-popover"
                        : "text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {preset.shortLabel}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Open keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors duration-150 hover:bg-surface-muted hover:text-ink"
            >
              <IconKeyboard size={16} stroke={1.5} />
              <span className="hidden sm:inline">Shortcuts</span>
              <kbd className="rounded-xs border border-border bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink-muted">
                ?
              </kbd>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-start">
          {/* Left Pane: Git Import + Compose Editor + Service Update Matrix */}
          <section
            aria-label="Docker Compose Source and Image Matrix"
            className="animate-panel-reveal min-w-0 rounded-md border border-border bg-surface"
          >
            {/* Git Repository Import Bar */}
            <form
              onSubmit={handleFetchGitRepo}
              className="border-b border-border bg-surface-muted/60 p-4"
            >
              <label
                htmlFor="git-repo-input"
                className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink-secondary"
              >
                <IconBrandGit size={15} stroke={1.5} />
                <span>Import compose file from public GitHub repository</span>
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="git-repo-input"
                  type="text"
                  value={gitRepoInput}
                  onChange={(e) => {
                    setGitRepoInput(e.target.value);
                    if (gitFetchError) setGitFetchError(null);
                  }}
                  placeholder="owner/repo or https://github.com/owner/repo"
                  className={`min-h-[40px] min-w-0 flex-1 rounded-sm border bg-surface px-3 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-accent ${
                    gitFetchError ? "border-status-danger" : "border-border"
                  } ${gitShake ? "animate-input-shake" : ""}`}
                />
                <button
                  type="submit"
                  disabled={gitFetchLoading}
                  className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-sm border border-border-strong bg-surface px-4 text-xs font-semibold text-ink transition-colors duration-150 hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <IconDownload size={15} stroke={1.5} />
                  <span>{gitFetchLoading ? "Fetching..." : "Fetch Repo"}</span>
                </button>
              </div>
              {gitFetchError && (
                <p role="alert" className="mt-2 text-xs font-medium text-status-danger">
                  {gitFetchError}
                </p>
              )}
              {gitSourceLink && (
                <p className="mt-2 truncate text-xs text-ink-muted">
                  Loaded from{" "}
                  <a
                    href={gitSourceLink}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-accent underline underline-offset-2"
                  >
                    {repository}@{baseBranch}/{fileName}
                  </a>
                </p>
              )}
            </form>

            {/* Manifest Metadata & Editor Controls */}
            <div className="border-b border-border p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="compose-filename" className="sr-only">
                    Compose file name
                  </label>
                  <input
                    id="compose-filename"
                    type="text"
                    value={fileName}
                    onChange={(e) => setFileName(e.target.value)}
                    aria-label="Compose file path"
                    className="min-h-[40px] w-40 rounded-sm border border-border bg-surface-muted px-2.5 font-mono text-xs font-medium text-ink focus:border-accent focus:bg-surface"
                  />
                  <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 text-xs text-ink-secondary">
                    <input
                      type="checkbox"
                      checked={checkLiveRegistry}
                      onChange={(e) => setCheckLiveRegistry(e.target.checked)}
                      className="h-4 w-4 accent-accent"
                    />
                    <span className="whitespace-nowrap">Live Docker Hub tags</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setYamlText("");
                      setRows([]);
                      setScanError(null);
                      setPrResult(null);
                      setActivePresetId("");
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors duration-150 hover:bg-surface-muted hover:text-ink"
                  >
                    <IconTrash size={15} stroke={1.5} />
                    <span>Clear</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void runScan(yamlText, fileName, checkLiveRegistry)}
                    disabled={scanLoading}
                    className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-accent-border bg-accent-soft px-3.5 text-xs font-semibold text-accent transition-colors duration-150 hover:bg-accent hover:text-accent-ink disabled:opacity-60"
                  >
                    <IconRefresh
                      size={15}
                      stroke={1.5}
                      className={scanLoading ? "animate-spin" : ""}
                    />
                    <span>{scanLoading ? "Scanning..." : "Scan Images"}</span>
                  </button>
                </div>
              </div>

              <label htmlFor="compose-yaml-editor" className="sr-only">
                Docker Compose YAML manifest
              </label>
              <textarea
                id="compose-yaml-editor"
                value={yamlText}
                onChange={(e) => setYamlText(e.target.value)}
                spellCheck={false}
                rows={12}
                placeholder={`services:\n  web:\n    image: nginx:1.25.3-alpine\n    ports:\n      - "80:80"`}
                className={`block w-full resize-y rounded-sm border bg-canvas p-3 font-mono text-[13px] leading-5 text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface ${
                  scanError ? "border-status-danger" : "border-border"
                }`}
              />

              {scanError && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-xs text-status-danger"
                >
                  <IconAlertTriangle size={16} stroke={1.5} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold">
                      YAML validation error
                      {scanError.line ? ` (line ${scanError.line}${scanError.column ? `, col ${scanError.column}` : ""})` : ""}
                    </p>
                    <p className="mt-0.5">{scanError.message}</p>
                  </div>
                </div>
              )}

              {analysisWarnings.length > 0 && (
                <div className="mt-3 rounded-sm border border-status-warn-border bg-status-warn-bg px-3 py-2 text-xs text-status-warn">
                  {analysisWarnings.map((warn) => (
                    <p key={warn}>{warn}</p>
                  ))}
                </div>
              )}
            </div>

            {/* Discovered Service Matrix */}
            <div className="border-b border-border p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    Detected Services ({rows.length})
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Select images and target tags to include in your pull request.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowNewImageForm((prev) => !prev)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors duration-150 hover:bg-surface-muted hover:text-ink"
                >
                  <IconPlus size={15} stroke={1.5} />
                  <span>Add New Image</span>
                </button>
              </div>

              {showNewImageForm && (
                <form
                  onSubmit={handleAddNewImageRow}
                  className="mb-4 rounded-sm border border-accent-border bg-accent-soft/45 p-3"
                >
                  <p className="mb-2 text-xs font-semibold text-ink">
                    Add a new service image (generates Added section in changelog)
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={newServiceName}
                      onChange={(e) => setNewServiceName(e.target.value)}
                      placeholder="service name"
                      aria-label="New service name"
                      className="min-h-[38px] rounded-xs border border-border bg-surface px-2.5 font-mono text-xs text-ink"
                      required
                    />
                    <input
                      type="text"
                      value={newImageRepo}
                      onChange={(e) => setNewImageRepo(e.target.value)}
                      placeholder="timberio/vector"
                      aria-label="New image repository"
                      className="min-h-[38px] rounded-xs border border-border bg-surface px-2.5 font-mono text-xs text-ink"
                      required
                    />
                    <input
                      type="text"
                      value={newImageTag}
                      onChange={(e) => setNewImageTag(e.target.value)}
                      placeholder="0.44.0-alpine"
                      aria-label="New image tag"
                      className="min-h-[38px] rounded-xs border border-border bg-surface px-2.5 font-mono text-xs text-ink"
                      required
                    />
                  </div>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={newImageSummary}
                      onChange={(e) => setNewImageSummary(e.target.value)}
                      placeholder="Short changelog description"
                      aria-label="New image changelog note"
                      className="min-h-[38px] flex-1 rounded-xs border border-border bg-surface px-2.5 text-xs text-ink"
                    />
                    <button
                      type="submit"
                      className="min-h-[40px] whitespace-nowrap rounded-xs bg-accent px-3.5 text-xs font-semibold text-accent-ink transition-colors duration-150 hover:bg-accent-hover"
                    >
                      Add Service
                    </button>
                  </div>
                </form>
              )}

              {scanLoading ? (
                <div className="space-y-2 py-4" aria-live="polite">
                  {[1, 2, 3].map((item) => (
                    <div
                      key={item}
                      className="h-14 animate-pulse rounded-sm border border-border bg-surface-muted"
                    />
                  ))}
                </div>
              ) : rows.length === 0 ? (
                <div className="rounded-sm border border-dashed border-border-strong bg-canvas px-4 py-6 text-center">
                  <p className="text-sm font-medium text-ink">No services scanned yet</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Paste a valid Docker Compose file above and click Scan Images, or load a starter preset.
                  </p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    {COMPOSE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectPreset(preset)}
                        className="min-h-[40px] whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted"
                      >
                        Load {preset.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <ul className="divide-y divide-border rounded-sm border border-border">
                  {rows.map((row) => {
                    const pill = severityPillStyles(row.severity);
                    const disabled =
                      row.severity === "build-only" || row.severity === "dynamic-tag";

                    return (
                      <li key={row.serviceName} className="p-3">
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            disabled={disabled}
                            aria-label={`Select ${row.serviceName} for pull request`}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setRows((prev) =>
                                prev.map((item) =>
                                  item.serviceName === row.serviceName
                                    ? { ...item, selected: checked }
                                    : item
                                )
                              );
                            }}
                            className="mt-1 h-4 w-4 shrink-0 accent-accent disabled:opacity-40"
                          />

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-ink">
                                  {row.serviceName}
                                </span>
                                <span
                                  className={`inline-flex items-center rounded-xs border px-1.5 py-0.5 font-mono text-[11px] font-medium ${pill.className}`}
                                >
                                  {pill.label}
                                </span>
                                {row.registrySource !== "none" && (
                                  <span className="font-mono text-[11px] text-ink-muted">
                                    {row.registrySource === "live" ? "hub live" : "catalog"}
                                  </span>
                                )}
                              </div>

                              {row.fullName && (
                                <span className="truncate font-mono text-[11px] text-ink-muted">
                                  {row.fullName}
                                </span>
                              )}
                            </div>

                            {!disabled ? (
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <span className="rounded-xs border border-border bg-surface-muted px-2 py-1 font-mono text-xs text-ink-secondary">
                                  {row.currentTag ?? "(new)"}
                                </span>
                                <span className="font-mono text-xs text-ink-muted">-&gt;</span>

                                {row.availableTags.length > 0 ? (
                                  <select
                                    aria-label={`Target tag for ${row.serviceName}`}
                                    value={row.targetTagInput}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setRows((prev) =>
                                        prev.map((item) =>
                                          item.serviceName === row.serviceName
                                            ? { ...item, targetTagInput: val, selected: true }
                                            : item
                                        )
                                      );
                                    }}
                                    className="min-h-[34px] max-w-full rounded-xs border border-border bg-surface px-2 font-mono text-xs font-medium text-ink focus:border-accent"
                                  >
                                    {Array.from(
                                      new Set([row.targetTagInput, ...row.availableTags].filter(Boolean))
                                    ).map((tag) => (
                                      <option key={tag} value={tag}>
                                        {tag}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    type="text"
                                    aria-label={`Custom target tag for ${row.serviceName}`}
                                    value={row.targetTagInput}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setRows((prev) =>
                                        prev.map((item) =>
                                          item.serviceName === row.serviceName
                                            ? { ...item, targetTagInput: val }
                                            : item
                                        )
                                      );
                                    }}
                                    className="min-h-[34px] w-40 rounded-xs border border-border bg-surface px-2 font-mono text-xs text-ink focus:border-accent"
                                  />
                                )}
                              </div>
                            ) : (
                              <p className="mt-1 text-xs text-ink-muted">{row.summary}</p>
                            )}

                            {row.breakingNotes && (
                              <p className="mt-1.5 text-xs font-medium text-status-danger">
                                Breaking note: {row.breakingNotes}
                              </p>
                            )}
                            {row.warnings.map((warn) => (
                              <p key={warn} className="mt-1 text-xs text-status-warn">
                                {warn}
                              </p>
                            ))}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* PR Configuration & Primary Action Bar */}
            <div className="space-y-4 p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="repo-slug-input"
                    className="mb-1 block text-xs font-medium text-ink-secondary"
                  >
                    Repository
                  </label>
                  <input
                    id="repo-slug-input"
                    type="text"
                    value={repository}
                    onChange={(e) => setRepository(e.target.value)}
                    className="min-h-[40px] w-full rounded-sm border border-border bg-surface px-2.5 font-mono text-xs text-ink focus:border-accent"
                  />
                </div>

                <div>
                  <label
                    htmlFor="base-branch-input"
                    className="mb-1 block text-xs font-medium text-ink-secondary"
                  >
                    Base branch
                  </label>
                  <input
                    id="base-branch-input"
                    type="text"
                    value={baseBranch}
                    onChange={(e) => setBaseBranch(e.target.value)}
                    className="min-h-[40px] w-full rounded-sm border border-border bg-surface px-2.5 font-mono text-xs text-ink focus:border-accent"
                  />
                </div>

                <div>
                  <label
                    htmlFor="commit-prefix-select"
                    className="mb-1 block text-xs font-medium text-ink-secondary"
                  >
                    Commit prefix
                  </label>
                  <select
                    id="commit-prefix-select"
                    value={commitPrefix}
                    onChange={(e) =>
                      setCommitPrefix(
                        e.target.value as "chore(deps)" | "build(docker)" | "fix(deps)"
                      )
                    }
                    className="min-h-[40px] w-full rounded-sm border border-border bg-surface px-2.5 font-mono text-xs text-ink focus:border-accent"
                  >
                    <option value="chore(deps)">chore(deps)</option>
                    <option value="build(docker)">build(docker)</option>
                    <option value="fix(deps)">fix(deps)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-secondary">
                <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeDigestPinning}
                    onChange={(e) => setIncludeDigestPinning(e.target.checked)}
                    className="h-4 w-4 accent-accent"
                  />
                  <span>Pin SHA-256 digests when available</span>
                </label>

                <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={autoMergePatch}
                    onChange={(e) => setAutoMergePatch(e.target.checked)}
                    className="h-4 w-4 accent-accent"
                  />
                  <span>Enable Renovate automerge on non-major bumps</span>
                </label>
              </div>

              {prError && (
                <div
                  role="alert"
                  className="rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2 text-xs font-medium text-status-danger"
                >
                  {prError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-ink-muted">
                  {selectedUpdates.length} of {updatableRows.length} image service(s) selected
                </p>

                <button
                  type="button"
                  onClick={() => void handleGeneratePr()}
                  disabled={prLoading || selectedUpdates.length === 0}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-sm bg-accent px-5 text-sm font-semibold text-accent-ink transition-colors duration-150 hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <IconGitPullRequest size={18} stroke={1.5} />
                  <span>{prLoading ? "Generating..." : "Generate Pull Request"}</span>
                </button>
              </div>
            </div>
          </section>

          {/* Right Pane: Synchronized Output Workbench */}
          <section
            aria-label="Pull Request, Unified Diff, Changelog, and Renovate Output"
            className="animate-panel-reveal min-w-0 rounded-md border border-border bg-surface"
          >
            {/* Output Tabs */}
            <div className="flex items-center justify-between gap-2 overflow-x-auto border-b border-border px-4">
              <div className="flex items-center gap-1" role="tablist" aria-label="Output artifact views">
                {(
                  [
                    { id: "pr", label: "Pull Request", icon: IconGitPullRequest, keyHint: "1" },
                    { id: "diff", label: "Git Diff", icon: IconFileDiff, keyHint: "2" },
                    { id: "changelog", label: "Changelog", icon: IconListDetails, keyHint: "3" },
                    { id: "renovate", label: "renovate.json", icon: IconSettings, keyHint: "4" },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex min-h-[48px] items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-xs font-semibold transition-colors duration-150 ${
                        active
                          ? "border-accent text-accent"
                          : "border-transparent text-ink-muted hover:text-ink"
                      }`}
                    >
                      <Icon size={15} stroke={1.5} />
                      <span>{tab.label}</span>
                      <span className="hidden rounded-xs bg-surface-muted px-1 font-mono text-[10px] text-ink-muted sm:inline">
                        {tab.keyHint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tab Content Area */}
            <div className="p-4 sm:p-5">
              {/* Persistent Changelog Export Helper when on Changelog tab */}
              {activeTab === "changelog" && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "keepachangelog", label: "Keep a Changelog" },
                        { id: "github-release", label: "GitHub Release" },
                        { id: "json", label: "JSON" },
                      ] as const
                    ).map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => void handleChangelogFormatChange(fmt.id)}
                        className={`min-h-[40px] whitespace-nowrap rounded-sm border px-3 text-xs font-medium transition-colors duration-150 ${
                          changelogFormat === fmt.id
                            ? "border-accent-border bg-accent-soft text-accent"
                            : "border-border bg-surface text-ink-secondary hover:bg-surface-muted"
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleExportSampleChangelog()}
                      disabled={changelogLoading}
                      className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-accent-border bg-accent-soft px-3.5 text-xs font-semibold text-accent transition-colors duration-150 hover:bg-accent hover:text-accent-ink disabled:opacity-60"
                    >
                      <IconDownload size={15} stroke={1.5} />
                      <span>Export Sample Changelog</span>
                    </button>
                    {(changelogPreview || prResult?.changelogMarkdown) && (
                      <button
                        type="button"
                        onClick={handleExportCurrentChangelog}
                        className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted"
                      >
                        <IconDownload size={15} stroke={1.5} />
                        <span>Download</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {changelogNotice && activeTab === "changelog" && (
                <div
                  role="status"
                  className="mb-4 rounded-sm border border-status-add-border bg-status-add-bg px-3 py-2 text-xs font-medium text-status-add"
                >
                  {changelogNotice}
                </div>
              )}

              {/* Empty / Pre-generation state */}
              {!prResult && !(activeTab === "changelog" && changelogPreview) ? (
                <div className="rounded-sm border border-dashed border-border-strong bg-canvas px-6 py-12 text-center">
                  <div className="mx-auto max-w-md space-y-2">
                    <h2 className="text-sm font-semibold text-ink">
                      Ready to build your update pull request
                    </h2>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      Review the scanned services on the left, adjust any target image tags, and click
                      Generate Pull Request (or press Ctrl+Enter) to produce the unified patch,
                      PR description, Keep a Changelog notes, and renovate.json config.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-3">
                      <button
                        type="button"
                        onClick={() => void handleGeneratePr()}
                        disabled={prLoading || selectedUpdates.length === 0}
                        className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm bg-accent px-4 text-xs font-semibold text-accent-ink transition-colors duration-150 hover:bg-accent-hover disabled:opacity-50"
                      >
                        <IconGitPullRequest size={15} stroke={1.5} />
                        <span>Generate Pull Request</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportSampleChangelog()}
                        className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-4 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted"
                      >
                        <IconDownload size={15} stroke={1.5} />
                        <span>Export Sample Changelog</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* PR View */}
                  {activeTab === "pr" && prResult && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-xs border border-accent-border bg-accent-soft px-2 py-0.5 font-mono text-xs font-medium text-accent">
                              {prResult.branchName}
                            </span>
                            <span className="font-mono text-xs text-ink-muted">
                              -&gt; {baseBranch}
                            </span>
                            <span className="font-mono text-xs font-medium text-status-add">
                              +{prResult.diffStats.additions}
                            </span>
                            <span className="font-mono text-xs font-medium text-status-danger">
                              -{prResult.diffStats.deletions}
                            </span>
                          </div>
                          <h2 className="break-words text-sm font-semibold text-ink">
                            {prResult.prTitle}
                          </h2>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCopy("pr-md", prResult.prBodyMarkdown)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted"
                          >
                            {copiedTarget === "pr-md" ? (
                              <IconCheck size={15} stroke={1.5} className="text-status-add" />
                            ) : (
                              <IconCopy size={15} stroke={1.5} />
                            )}
                            <span>{copiedTarget === "pr-md" ? "Copied" : "Copy PR"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              triggerFileDownload("PR.md", prResult.prBodyMarkdown, "text/markdown")
                            }
                            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted"
                          >
                            <IconDownload size={15} stroke={1.5} />
                            <span>Download PR.md</span>
                          </button>
                        </div>
                      </div>

                      {prResult.validationNotes.length > 0 && (
                        <ul className="space-y-1 rounded-sm border border-border bg-surface-muted/60 px-3 py-2.5 text-xs text-ink-secondary">
                          {prResult.validationNotes.map((note) => (
                            <li key={note}>{note}</li>
                          ))}
                        </ul>
                      )}

                      <div>
                        <p className="mb-1.5 text-xs font-semibold text-ink-secondary">
                          Pull Request Body (Markdown)
                        </p>
                        <pre className="max-h-[340px] overflow-auto rounded-sm border border-border bg-canvas p-3 font-mono text-xs leading-5 text-ink">
                          {prResult.prBodyMarkdown}
                        </pre>
                      </div>

                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-ink-secondary">
                            Git and GitHub CLI Commands
                          </p>
                          <button
                            type="button"
                            onClick={() => void handleCopy("git-cli", prResult.gitCommands)}
                            className="inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap rounded-xs px-2.5 text-xs font-medium text-accent hover:bg-accent-soft"
                          >
                            {copiedTarget === "git-cli" ? (
                              <IconCheck size={14} stroke={1.5} />
                            ) : (
                              <IconCopy size={14} stroke={1.5} />
                            )}
                            <span>{copiedTarget === "git-cli" ? "Copied" : "Copy CLI"}</span>
                          </button>
                        </div>
                        <pre className="overflow-x-auto rounded-sm border border-border bg-surface-muted p-3 font-mono text-xs leading-5 text-ink">
                          {prResult.gitCommands}
                        </pre>
                      </div>
                    </div>
                  )}

                  {/* Unified Git Diff View */}
                  {activeTab === "diff" && prResult && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-mono text-xs">
                          <span className="font-semibold text-ink">{fileName}</span>
                          <span className="text-status-add">+{prResult.diffStats.additions}</span>
                          <span className="text-status-danger">-{prResult.diffStats.deletions}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCopy("diff", prResult.unifiedDiff)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted"
                          >
                            {copiedTarget === "diff" ? (
                              <IconCheck size={15} stroke={1.5} className="text-status-add" />
                            ) : (
                              <IconCopy size={15} stroke={1.5} />
                            )}
                            <span>{copiedTarget === "diff" ? "Copied" : "Copy Patch"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              triggerFileDownload(
                                "compose-updates.patch",
                                prResult.unifiedDiff,
                                "text/x-diff"
                              )
                            }
                            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted"
                          >
                            <IconDownload size={15} stroke={1.5} />
                            <span>Download .patch</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              triggerFileDownload(fileName, prResult.updatedYaml, "text/yaml")
                            }
                            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-accent-border bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors duration-150 hover:bg-accent hover:text-accent-ink"
                          >
                            <IconDownload size={15} stroke={1.5} />
                            <span>Download YAML</span>
                          </button>
                        </div>
                      </div>

                      <DiffViewer diffText={prResult.unifiedDiff} />
                    </div>
                  )}

                  {/* Changelog View */}
                  {activeTab === "changelog" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-ink-secondary">
                          Generated Release Notes ({changelogFormat})
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              "changelog",
                              changelogPreview ?? prResult?.changelogMarkdown ?? ""
                            )
                          }
                          className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted"
                        >
                          {copiedTarget === "changelog" ? (
                            <IconCheck size={15} stroke={1.5} className="text-status-add" />
                          ) : (
                            <IconCopy size={15} stroke={1.5} />
                          )}
                          <span>{copiedTarget === "changelog" ? "Copied" : "Copy Changelog"}</span>
                        </button>
                      </div>

                      {changelogLoading ? (
                        <div className="h-48 animate-pulse rounded-sm border border-border bg-surface-muted" />
                      ) : (
                        <pre className="max-h-[480px] overflow-auto rounded-sm border border-border bg-canvas p-3 font-mono text-xs leading-5 text-ink">
                          {changelogPreview ?? prResult?.changelogMarkdown ?? ""}
                        </pre>
                      )}
                    </div>
                  )}

                  {/* Renovate Config View */}
                  {activeTab === "renovate" && prResult && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-ink">
                            Tailored Renovate Configuration
                          </p>
                          <p className="text-xs text-ink-muted">
                            Commit as renovate.json in your repository root to automate future PRs.
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCopy("renovate", prResult.renovateConfigJson)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted"
                          >
                            {copiedTarget === "renovate" ? (
                              <IconCheck size={15} stroke={1.5} className="text-status-add" />
                            ) : (
                              <IconCopy size={15} stroke={1.5} />
                            )}
                            <span>{copiedTarget === "renovate" ? "Copied" : "Copy JSON"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              triggerFileDownload(
                                "renovate.json",
                                prResult.renovateConfigJson,
                                "application/json"
                              )
                            }
                            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted"
                          >
                            <IconDownload size={15} stroke={1.5} />
                            <span>Download renovate.json</span>
                          </button>
                        </div>
                      </div>

                      <pre className="max-h-[480px] overflow-auto rounded-sm border border-border bg-canvas p-3 font-mono text-xs leading-5 text-ink">
                        {prResult.renovateConfigJson}
                      </pre>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      </main>

      <ShortcutModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
