import { getEnv } from "./env";

const COMPOSE_CANDIDATE_FILES = [
  "compose.yaml",
  "compose.yml",
  "docker-compose.yml",
  "docker-compose.yaml",
];

export interface ParsedGitRepo {
  owner: string;
  repo: string;
  branch?: string;
  filePath?: string;
}

export interface GitComposeFetchResult {
  repository: string;
  branch: string;
  filePath: string;
  availableComposeFiles: string[];
  yaml: string;
  htmlUrl: string;
}

const OWNER_REPO_REGEX = /^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/;
const GITHUB_URL_REGEX =
  /^https?:\/\/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git)?(?:\/(?:blob|tree)\/([^/]+)\/(.+))?\/?$/;

export function parseGitHubRepoInput(input: string): ParsedGitRepo | null {
  const trimmed = input.trim();

  const shortMatch = OWNER_REPO_REGEX.exec(trimmed);
  if (shortMatch) {
    return {
      owner: shortMatch[1]!,
      repo: shortMatch[2]!.replace(/\.git$/, ""),
    };
  }

  const urlMatch = GITHUB_URL_REGEX.exec(trimmed);
  if (urlMatch) {
    return {
      owner: urlMatch[1]!,
      repo: urlMatch[2]!,
      branch: urlMatch[3] || undefined,
      filePath: urlMatch[4] || undefined,
    };
  }

  return null;
}

function buildGitHubHeaders(): Record<string, string> {
  const env = getEnv();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "docker-compose-updates/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  }
  return headers;
}

interface GitHubRepoInfo {
  default_branch?: string;
}

interface GitHubContentItem {
  name?: string;
  path?: string;
  type?: string;
}

export async function fetchComposeFromGitHub(params: {
  repoUrl: string;
  branch?: string;
  filePath?: string;
}): Promise<GitComposeFetchResult> {
  const parsed = parseGitHubRepoInput(params.repoUrl);
  if (!parsed) {
    throw new Error(
      "Invalid GitHub repository format. Use 'owner/repo' or 'https://github.com/owner/repo'."
    );
  }

  const owner = encodeURIComponent(parsed.owner);
  const repo = encodeURIComponent(parsed.repo);
  const headers = buildGitHubHeaders();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    let branch = params.branch || parsed.branch;
    if (!branch) {
      const repoRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
        headers,
        signal: controller.signal,
      });
      if (repoRes.status === 404) {
        throw new Error(`Repository '${parsed.owner}/${parsed.repo}' was not found or is private.`);
      }
      if (repoRes.status === 403) {
        throw new Error("GitHub API rate limit reached. Configure GITHUB_TOKEN or paste your compose YAML directly.");
      }
      if (!repoRes.ok) {
        throw new Error(`GitHub API responded with HTTP ${repoRes.status}.`);
      }
      const repoJson = (await repoRes.json()) as GitHubRepoInfo;
      branch = repoJson.default_branch || "main";
    }

    let targetPath = params.filePath || parsed.filePath;
    const availableComposeFiles: string[] = [];

    if (!targetPath) {
      const contentsRes = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/contents?ref=${encodeURIComponent(branch)}`,
        { headers, signal: controller.signal }
      );
      if (contentsRes.ok) {
        const items = (await contentsRes.json()) as GitHubContentItem[];
        for (const item of items) {
          if (
            item.type === "file" &&
            item.name &&
            item.path &&
            /(^|\/)(docker-)?compose(\.[a-zA-Z0-9_-]+)?\.ya?ml$/i.test(item.name)
          ) {
            availableComposeFiles.push(item.path);
          }
        }
      }

      targetPath =
        COMPOSE_CANDIDATE_FILES.find((f) => availableComposeFiles.includes(f)) ??
        availableComposeFiles[0];

      if (!targetPath) {
        throw new Error(
          `No Docker Compose file (compose.yaml, docker-compose.yml) found in the root of ${parsed.owner}/${parsed.repo}@${branch}. Specify a custom path or paste YAML directly.`
        );
      }
    } else {
      availableComposeFiles.push(targetPath);
    }

    const encodedPath = targetPath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");

    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${encodedPath}`;
    const rawRes = await fetch(rawUrl, {
      headers: { "User-Agent": "docker-compose-updates/1.0" },
      signal: controller.signal,
    });

    if (rawRes.status === 404) {
      throw new Error(
        `Compose file '${targetPath}' was not found on branch '${branch}' in ${parsed.owner}/${parsed.repo}.`
      );
    }
    if (!rawRes.ok) {
      throw new Error(`Failed to fetch raw compose file (HTTP ${rawRes.status}).`);
    }

    const yaml = await rawRes.text();
    if (yaml.length > 120000) {
      throw new Error("Compose file exceeds the 120 KB maximum size limit.");
    }

    return {
      repository: `${parsed.owner}/${parsed.repo}`,
      branch,
      filePath: targetPath,
      availableComposeFiles,
      yaml,
      htmlUrl: `https://github.com/${parsed.owner}/${parsed.repo}/blob/${branch}/${targetPath}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
