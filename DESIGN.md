# Design System: Harbor Manifest

## Visual Direction
- **Direction Name:** Harbor Manifest
- **Style:** Minimalist Neutral + Single Accent (Engineering Workbench)
- **Layout Concept:** Left-aligned split engineering workbench with the compose input and service update matrix on the left and synchronized Pull Request, Unified Git Diff, Changelog, and Renovate config outputs immediately above the fold on the right.
- **Memorable Principle:** Synchronized container manifest table paired with live unified git diff gutters and maritime-cobalt focus anchors; every other surface stays quiet so diffs and version transitions lead the eye.

## Color Palette (OKLCH Tokens)
85-90% tinted cool-slate neutrals (`chroma 0.004-0.015`, hue `240-245`) with a single Maritime Cobalt accent reserved strictly for the primary CTA, active tab indicators, and focus states.

| Token | Value | Role |
|---|---|---|
| `--canvas` | `oklch(98.2% 0.004 240)` | Page background (cool drafting paper) |
| `--surface` | `oklch(100% 0 0)` | Elevated workbench panels and editor canvas |
| `--surface-muted` | `oklch(95.8% 0.006 240)` | Recessed toolbars, table headers, diff gutters |
| `--ink` | `oklch(19.5% 0.015 245)` | Primary text and headings |
| `--ink-muted` | `oklch(48.5% 0.014 245)` | Supporting labels, metadata, timestamps |
| `--border` | `oklch(89.5% 0.009 240)` | Crisp 1px structural rules and panel dividers |
| `--accent` | `oklch(44.5% 0.125 245)` | Primary CTA, active selections, focus ring |

Functional status colors are used exclusively for diff hunks and semver bump classification (never decorative):
- `--status-add` (`oklch(44% 0.12 155)`): Added lines, patch bumps, newly added images, up-to-date states
- `--status-warn` (`oklch(52% 0.13 75)`): Minor bumps, unpinned `:latest` tags
- `--status-danger` (`oklch(49% 0.16 25)`): Removed diff lines, major breaking bumps, parse errors

## Typography
- **UI & Headings:** Plus Jakarta Sans (500, 600, 700). Hierarchy built through weight and ink contrast rather than excessive size jumps.
- **Code & Technical Metadata:** JetBrains Mono (400, 500, 600) for Docker Compose YAML, OCI image tags, digests, git commands, and diff output.

## Spacing, Radii & Motion
- Strict 4px/8px scale (`4, 8, 12, 16, 24, 32px`), max 3 spacing tiers per view.
- Concentric nested corner radii (`10px` outer panel -> `6px` inner controls -> `4px` inline badges).
- Uniform `@tabler/icons-react` icons at `stroke={1.5}` for functional actions only.
- Action-connected ease-out transitions (`160ms` close, `200ms` open), full `prefers-reduced-motion` support, and visible `:focus-visible` outlines.
