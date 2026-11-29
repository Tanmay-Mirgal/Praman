# Praman design system (MASTER)

Reference aesthetic: Linear / Vercel / Raycast. A calm developer-student workspace: neutral surfaces, 1px borders instead of shadows, one indigo accent, a near-black sidebar. Operate mode: scanability and consistency beat expression.

Source of truth for values: `src/styles/tokens.css` (HSL channels). Tailwind reads them in `tailwind.config.ts`. Change a value in both this file and `tokens.css`.

## Type

| Role | Font | Notes |
|---|---|---|
| Headings, body, controls | Plus Jakarta Sans (`--font-sans`) | 14px base, headings 600 with tight tracking |
| Metrics, skill counts, verification badges | JetBrains Mono (`--font-mono`) | use the `.metric` class (tabular digits) |

No Inter, Arial, system defaults or serif headings. Loaded with `next/font/google` in `src/app/layout.tsx`.

## Colour tokens

Surfaces: `background` (page), `card`, `muted`, `popover`, `sidebar`. Text: `foreground`, `muted-foreground`. Lines: `border`, `input`, `ring` (focus). Brand: `primary` (indigo), `primary-soft`. Danger: `destructive`.

Status, one hue per skill state. Always render a dot or icon with a word, never colour alone:

| State | Token | Used for |
|---|---|---|
| Verified | `verified` / `-soft` / `-fg` | passed test, officer-confirmed |
| In progress | `progress` | evidence linked, not verified |
| Unverified | `unverified` | self-declared |
| Needs attention | `attention` | stale roadmap, pending confirmation |
| Blocked | `blocked` | failed, not eligible |

Brand colour is separate from status colour on purpose: indigo means "act here", green means "proven".

Dark tokens exist under `.dark`; no toggle ships yet.

Deprecated aliases (`ink`, `paper`, `line`, `seal`, `evid`, `claim`, `lapse`, `alarm`) point at the tokens above for pages not yet migrated. Do not use them in new code.

## Shape and density

Radius 8px controls and cards (`--radius`), 12px for large cards. Borders 1px `border`. No decorative shadow; popovers and dialogs only. Sidebar 15rem. Page content max 72rem.

## Architecture

- `src/app/**/page.tsx`: routing, data hooks, composition only.
- `src/components/ui/`: shadcn-style primitives on Base UI (`@base-ui/react`). No app logic.
- `src/components/shared/`: app patterns (`EmptyState`, `PageHeader`, `StatCard`, `StatusBadge`, `Loader`).
- `src/features/<domain>/`: feature components; `hooks.ts` for data, other files presentational.

## Rules

- Every empty state uses `<EmptyState />` with copy that says what to do next and a CTA. No bare "0%" or "0 Awards" tiles: show an invitation instead.
- Metrics use `.metric`.
- One primary button per view.
