# OG HOST web design system

**Product**: a remote-control panel for self-hosted Minecraft Bedrock servers. **Audience**: server owners pairing a Windows PC, often managing it from a phone. **Primary job**: make server health and the next useful action obvious. This is a focused product UI, not a generic cloud-hosting storefront.

## Art direction

A field-console aesthetic: warm graphite surfaces, restrained signal-lime for the single brand action, and clear status colors only where they carry operational meaning. The memorable landing-page moment is a server-console instrument panel rather than a stock gaming image. Dashboard content stays dense enough to operate, but uses calm whitespace and hierarchy. Avoid glow, ambient gradient wallpaper, decorative pills, repeated card grids, and all-caps eyebrow labels.

## Tokens

| Token | Value | Use |
|---|---|---|
| Canvas | `#101210` | app background |
| Surface | `#181b18` | elevated panel |
| Raised | `#20241f` | nested / interactive surface |
| Text | `#f0f1eb` | primary text |
| Muted | `#a3a99f` | supporting text |
| Line | `rgba(236,242,228,.10)` | separators and boundaries |
| Signal | `#c6f36a` | primary action and selected navigation only |
| Good / warn / danger | `#79d6a3` / `#e7bb66` / `#f17b72` | semantic operational status |

Typography uses the platform UI sans stack for dependable rendering and a tabular-numeric data style for operational figures. Type scale: 12/14/16/20/28/36/56 px; headings sentence case, short landing display copy may use tight tracking. Body line-height 1.5; content measure ≤ 70ch.

Spacing uses a 4px base with common steps 8, 12, 16, 20, 24, 32, 48, 64. Radius: 8px controls, 12px small groups, 18px major panels. Shadows are rare and close to the canvas; use surface contrast before shadow. Glass is reserved for the mobile navigation overlay, never used as a default card material.

## Components and behavior

- Buttons: minimum 44px touch height; lime primary, quiet outlined secondary, danger red only for destructive actions. Hover brightens; active translates/scales subtly; disabled state remains legible.
- Inputs: visible labels, 44px minimum height, high-contrast focus ring, inline field errors and helper text. Never use placeholder as label.
- Panels: group related tasks; reserve borders for separation, not every content block. Empty states tell the user what to do next.
- Navigation: fixed desktop rail, mobile drawer with explicit close and backdrop; current page has a lime marker and surface change. Links remain real routes.
- Status: never convey state by color alone; pair status with text and keep animation limited to live/working states.
- Responsive: mobile-first; 640px / 768px / 1024px / 1280px breakpoints. No horizontal page overflow. Inputs and primary actions span narrow screens.
- Motion: 140–220ms for control feedback; no ambient looping animation except meaningful live-state pulse. Honor `prefers-reduced-motion`.
- Accessibility: semantic landmarks, keyboard-visible focus, descriptive icon-only button labels, contrast target 4.5:1 for normal text, and no hover-only affordances.

## Page map and audit

Existing routes: public `/`; auth `/login`, `/signup`; authenticated `/dashboard`, `/servers`, `/servers/new`, `/servers/[id]`, `/devices`, `/networking`, `/backups`, `/console`, `/settings`. There is no pricing, editorial/blog, contact, or forgot-password route today; those are not invented in this refresh. APIs and Supabase auth/data behavior remain unchanged.

The initial audit found a pervasive violet/cyan glow and grid, glass panels on every grouping, all-caps micro-labels, very small secondary copy, and a centered marketing hero followed by eight identical feature cards. Retain the existing Next.js App Router, Tailwind utilities, lucide icons, Supabase client, and page/components; change shared presentation and the landing composition instead of replacing the app.

## Skill guidance applied

Read and used: UI UX Pro Max (accessibility, touch target, contrast, responsive, semantic states); Taste Skill (one art direction, real product UI, restraint); Meng To DesignSkills `design-taste-frontend`/`redesign-existing-projects` (scan first, preserve stack, fix hierarchy and interaction states); Anthropic Frontend Design (subject-specific choices, typography/layout, critique and reduced motion); Production Frontend (`frontend`) (server-first and accessibility); Editorial Design (`frontend/editorial-design-system`) (subtraction, calm forms, purposeful motion). No external skill runtime or dependency was installed; their relevant implementation guidance is expressed here as project-owned tokens and rules.
