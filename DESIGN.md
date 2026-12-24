---
version: "1.0"
name: FlareX Design System — Cool Gray & Deep Blue Engineering
description: "Minimalist, authoritative visual design system for FlareX (Enterprise Data Semantic Governance Platform). Built on a crisp three-tier cool-gray surface hierarchy (#F3F5F8 canvas, #FFFFFF sidebar and cards, #F6F8FB table headers), a single restrained deep engineering blue primary (#0F52BA), modern refined radii (6px controls, 8px cards/tables, 10px dialogs), compact high-density data tables with tabular monospace figures, bordered dot status badges, and 1.5px Lucide strokes."

colors:
  canvas: "#f3f5f8"
  surface: "#ffffff"
  surface-subtle: "#f7f9fc"
  surface-muted: "#edf1f7"
  surface-hover: "#f4f7fc"
  table-head: "#f6f8fb"
  sidebar: "#ffffff"
  nav-active-bg: "#eef4fc"
  nav-active-fg: "#0b4196"
  nav-indicator: "#0f52ba"

  primary: "#0f52ba"
  primary-hover: "#0b4196"
  primary-foreground: "#ffffff"
  accent-soft: "#eef4fc"
  focus-ring: "rgba(15, 82, 186, 0.16)"

  hero-bg: "#102038"
  hero-border: "#1d3557"
  hero-fg: "#ffffff"
  hero-muted: "#a9bbd4"

  ink-primary: "#141923"
  ink-secondary: "#374151"
  ink-muted: "#5c6678"
  ink-subtle: "#8c96a6"

  border-subtle: "#edf0f5"
  border-default: "#dfe4ec"
  border-strong: "#c2cbd9"

  status-done-bg: "#edf8f2"
  status-done-fg: "#146c43"
  status-done-border: "#c2e5d2"
  status-review-bg: "#eef4fc"
  status-review-fg: "#0f52ba"
  status-review-border: "#c5daf7"
  status-draft-bg: "#fef7ea"
  status-draft-fg: "#9a5b13"
  status-draft-border: "#f5dbb0"
  status-raw-bg: "#f1f3f7"
  status-raw-fg: "#5c6678"
  status-raw-border: "#dce1ea"
  status-error-bg: "#fef2f2"
  status-error-fg: "#b91c1c"
  status-error-border: "#fecaca"

typography:
  ui-sans: '"Inter Variable", "Inter", "Noto Sans SC Variable", "Noto Sans SC", "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif'
  data-mono: '"JetBrains Mono", "Cascadia Mono", "SFMono-Regular", Consolas, ui-monospace, monospace'
  numeric-feature: "tabular-nums"
  scale:
    page-title: "22px / 1.36 (500)"
    section-title: "15px / 1.45 (500)"
    body: "13px / 1.55 (400; emphasis 500)"
    caption: "12px / 1.50 (400; table-head 500)"
    mono: "12.5px / 1.50 (400; identifier 500)"
  weights:
    regular: 400
    emphasis: 500
    brand: 560

rounded:
  badge: "4px"
  control: "6px"
  nav: "6px"
  card: "8px"
  table: "8px"
  dialog: "10px"

density:
  table-head-height: "32px"
  table-cell-padding-y: "5px"
  table-cell-padding-x: "14px"
  icon-stroke-width: "1.5"
---

# FlareX · Visual Design Specification

## 1. Visual Theme & Atmosphere

FlareX is an enterprise data semantic governance platform. Its visual tone is **minimalist, steady, and engineering-grade** — communicating auditability, accuracy, and long-session visual comfort rather than marketing flair.

- **Spatial Hierarchy without Heavy Shadows**: Separate chrome from content through a crisp cool-gray canvas (`#F3F5F8`) beneath pure white cards, tables, and navigation surfaces (`#FFFFFF`), anchored by uniform `1px` hairlines (`#DFE4EC`).
- **Single Authoritative Brand Accent**: Use Deep Engineering Blue (`#0F52BA`) consistently for primary actions, active navigation indicators, active toggles/switches, links, and focus rings.
- **Refined Geometry**: Replace oversized consumer radii (`16px`) with a cohesive modern engineering ladder (`4px` badges → `6px` controls/nav → `8px` cards/tables → `10px` dialogs/popovers).

## 2. Color Palette & Roles

| Role | Token | Hex | Usage |
| :--- | :--- | :--- | :--- |
| Workspace Canvas | `--ea-bg-canvas` | `#F3F5F8` | Main page background behind white cards and tables |
| Primary Surface | `--ea-bg-surface` | `#FFFFFF` | Sidebar, top header, cards, data tables, inputs, dialogs |
| Subtle Surface | `--ea-bg-subtle` | `#F7F9FC` | Secondary tiles, prompt/code blocks, input prefix addons |
| Table Header | `--ea-bg-table-head` | `#F6F8FB` | Unified header fill for `Table`, `DataTable`, and `.ask-data-table` |
| Muted Fill | `--ea-bg-muted` | `#EDF1F7` | Tabs track, secondary buttons, subtle chips |
| Hover Fill | `--ea-bg-hover` | `#F2F5FA` | Table rows, outline button hover, nav item hover |
| Primary Action | `--ea-primary` | `#0F52BA` | Primary CTA buttons, active checkboxes/switches, progress bar |
| Primary Hover | `--ea-primary-hover` | `#0B4196` | Primary button hover, active nav text |
| Active Nav Surface | `--ea-nav-active-bg` | `#EEF4FC` | Active sidebar navigation highlight paired with `3px` left bar |
| Primary Ink | `--ea-ink-primary` | `#141923` | Headings, table identifiers, primary labels |
| Secondary Ink | `--ea-ink-secondary` | `#374151` | Body copy, table cell descriptions |
| Muted Ink | `--ea-ink-muted` | `#5C6678` | Table headers, secondary metadata, breadcrumbs |
| Subtle Ink | `--ea-ink-subtle` | `#8C96A6` | Placeholders, timestamps, captions, inactive icons |
| Subtle Hairline | `--ea-border-subtle` | `#EDF0F5` | Table row dividers, internal section rules |
| Default Border | `--ea-border-default` | `#DFE4EC` | Cards, tables, inputs, sidebar/header dividers |
| Strong Border | `--ea-border-strong` | `#C2CBD9` | Input/button hover borders, separators |

## 3. Typography & Data Legibility

- **Theme Font Pairing (Self-Hosted Variable Fonts)**: `Inter Variable` (Latin & UI numbers) paired with `Noto Sans SC Variable` (思源黑体, Chinese), bundled via `@fontsource-variable/*` for offline/Docker reliability with system fallbacks (`HarmonyOS Sans SC`, `PingFang SC`, `Microsoft YaHei UI`).
- **Data Monospace**: `JetBrains Mono` / `Cascadia Mono` / `SFMono-Regular` / `Consolas` strictly for code, SQL, JSON, and physical schema/table identifiers (`dwd_*`, `dws_*`). Ordinary UI numbers, counts, dates, timestamps, and pagination digits ALWAYS stay in the theme UI font (`Inter Variable`) with `tabular-nums` for vertical alignment without visual clash.
- **Unified 5-Step Type Scale**:
  - `Page Title`: `22px / 1.36` (`500`) — page & hero headings (`text-2xl`)
  - `Section Title`: `15px / 1.45` (`500`) — card, section & dialog titles (`text-base`)
  - `Body / Control`: `13px / 1.55` (`400`, emphasis `500`) — body copy, navigation, buttons, inputs, table primary text (`text-sm`)
  - `Caption / Meta`: `12px / 1.50` (`400`, table head `500`) — table headers, subtitles, badges, footnotes (`text-xs`)
  - `Data Mono`: `12.5px / 1.50` (`400`, table identifier `500`) — monospace identifiers & numeric columns with `tabular-nums`
- **Soft Weight Discipline (`400 / 500`)**: Eliminate heavy `600`/`700` contrast shocks across operational screens. Tailwind `font-semibold` maps to `500` and `font-bold` caps at `560` on the variable font axis.
- **Navigation Weight Rule**: Inactive sidebar items use `font-normal` (`400`); active sidebar items use `font-medium` (`500`) with `#0B4196` ink and a `3px` `#0F52BA` left indicator bar.

## 4. Component Stylings

- **Buttons (`rounded-[6px]`)**:
  - `default`: Deep Blue `#0F52BA`, white text, no drop shadow, hover `#0B4196`.
  - `outline`: Pure white surface, `1px` `#DFE4EC` border, no drop shadow, hover `#F2F5FA` + `#C2CBD9` border.
  - `secondary`: `#EDF1F7` fill, `#141923` text, hover `#E2E8F2`.
  - `destructive`: `#C53030` fill, white text, hover `#9B2C2C`.
- **Inputs & Comboboxes (`rounded-[6px]`)**:
  - Pure white surface, `1px` `#DFE4EC` border, zero resting shadow.
  - Hover darkens border to `#C2CBD9`.
  - Focus highlights border to `#0F52BA` with a soft `3px` ring (`rgba(15, 82, 186, 0.16)`).
- **Cards (`rounded-[8px]`)**:
  - Pure white surface, `1px` `#DFE4EC` border, zero resting shadow (`shadow-none`).
- **Data Tables (`rounded-[8px]`, Compact Density)**:
  - Header height `36px`, background `#F6F8FB`, `12px` `font-semibold` `#5C6678`, bottom border `#DFE4EC`.
  - Body cells `py-[7px] px-3.5`, row divider `#EDF0F5`, hover fill `#F2F5FA`.
  - Apply identical visual rules across `Table`, `DataTable`, and Ask `.ask-data-table`.
- **Status Badges (`rounded-[4px]`)**:
  - Low-saturation tinted fill + `1px` matching hairline border + `6px` circular status dot.
- **Dialogs, Popovers & Dropdowns (`rounded-[10px]` / `rounded-[8px]`)**:
  - Floating overlays are the only elements carrying elevation shadows (`0 10px 28px -6px rgba(16, 32, 56, 0.14), 0 2px 6px rgba(16, 32, 56, 0.06)`).
- **Icons (Lucide)**:
  - Default stroke width is set to `1.5` (`stroke-width: 1.5`) across navigation, buttons, and table controls for crisp, unobtrusive visual weight.

## 5. Do's and Don'ts

- **Do** use semantic CSS variables (`var(--ea-*)`) or mapped Tailwind theme tokens (`bg-background`, `border-border`, `text-foreground`, `bg-primary`) instead of raw `slate-*` or `blue-*` utility classes.
- **Do** keep cards, inputs, and tables flat with `1px` borders on the `#F3F5F8` canvas.
- **Do** render physical table identifiers, SQL, and numeric columns with monospace / `tabular-nums`.
- **Don't** use `rounded-2xl` (`16px`) cards, glowing decorative circles, or multi-stop gradients on operational headers.
- **Don't** mix unbordered high-saturation badges with bordered badges.
- **Don't** change page layouts or routing structure when applying theme updates.
