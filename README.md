# Git-Driven Docker Compose Updates

Parse Git-managed Docker Compose manifests, detect outdated or floating container tags, and generate review-ready pull requests, unified git patches, Keep a Changelog release notes, and Renovate configurations.

## Architecture & Features

I built this utility around a strict YAML AST pipeline (`yaml` + `diff`) paired with live container tag discovery so updating `compose.yaml` files follows the same predictable Git workflow as Renovate without forcing manual tag hunting or hand-written changelogs.

```mermaid
flowchart LR
    U[Browser Workbench] -->|POST /api/git/fetch| GH[GitHub Contents & Raw API]
    U -->|POST /api/compose/analyze| P[YAML AST & OCI Image Parser]
    P --> R[Docker Hub Tags API + Catalog Fallback]
    U -->|POST /api/pr/generate| G[PR, Unified Diff & renovate.json Builder]
    U -->|POST /api/changelog/generate| C[Keep a Changelog / Release Notes Exporter]
    RL[Sliding Window Rate Limiter] --> P
    RL --> G
    RL -. optional .-> REDIS[(Upstash Redis)]
    U -->|GET /api/healthz| H[Health & Readiness Probe]
```

Key capabilities implemented:
- **GitHub Compose Importer (`/api/git/fetch`)**: Reads public repositories (`owner/repo` or full GitHub URLs), discovers root compose files (`compose.yaml`, `docker-compose.yml`), and loads branch metadata directly into the workbench.
- **Real Compose & OCI Reference Parser (`/api/compose/analyze`)**: Validates YAML syntax with line/column error locations, parses registry hosts with ports, detects floating `:latest` tags and `${ENV}` interpolations, and checks Docker Hub tags with a deterministic release catalog fallback.
- **Pull Request & Unified Patch Generator (`/api/pr/generate`)**: Updates `image:` scalars while preserving surrounding YAML formatting, post-validates the generated manifest, computes a real unified git diff (`compose-updates.patch`), writes Conventional Commit PR markdown with breaking-change checklists, and scaffolds a matching `renovate.json`.
- **Structured Changelog Exporter (`/api/changelog/generate`)**: Exports Keep a Changelog Markdown, GitHub Release tables, or structured JSON, including dedicated `### Added` handling for newly introduced images with no prior version.
- **Keyboard-First Workbench**: Includes three starter presets (Web Application Stack, Containerized Database, Containerized API), keyboard shortcuts (`Ctrl/Cmd+Enter`, `1-4`, `N`, `?`), and responsive mobile layout down to 390px.

## Trade-offs & Known Limitations

- **Live Registry Lookups**: Docker Hub anonymous tag listing is rate-limited per IP and non-Docker-Hub private registries require registry-specific bearer tokens. I bounded live tag calls to a 2.5s timeout and paired them with a curated release catalog fallback so the tool remains fast and deterministic when rate-limited. At larger scale, I would cache tag responses in Upstash Redis with a 15-minute TTL and support OCI Registry v2 token exchange for GHCR and Quay.
- **Rate Limiting Backend**: The API uses Upstash Redis REST when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are configured, falling back to an in-memory map per serverless instance when unconfigured. For multi-region strict quotas, configure Upstash Redis in production.
- **Direct PR Opening**: To avoid requesting broad GitHub OAuth write scopes in the browser, the tool generates a ready-to-apply `.patch` file, `PR.md`, and exact `git` / `gh pr create` commands instead of pushing commits directly to remote repositories.

## Local Setup

```bash
git clone https://github.com/Astral-mk4u48/docker-compose-updates.git
cd docker-compose-updates
cp .env.example .env.local
npm install
npm run dev
```

Run verification locally:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## Deployment

- **Live Production App**: [https://docker-compose-updates.vercel.app](https://docker-compose-updates.vercel.app)
- **Health Endpoint**: `/api/healthz`
- **Primary API Routes**:
  - `POST /api/compose/analyze`
  - `POST /api/git/fetch`
  - `POST /api/pr/generate`
  - `POST /api/changelog/generate`

## License

MIT
