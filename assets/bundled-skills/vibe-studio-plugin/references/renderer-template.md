# Vibe Studio Plugin Renderer template library

This reference is the default UI contract for every user-level Vibe Studio plugin panel. Read it before authoring panel markup or styles. The `vibe-studio_plugin_create` scaffold is the starter implementation of these same rules.

## Product language

- Match Vibe Studio's restrained workbench style: clear hierarchy, compact labels, readable body text, neutral surfaces, thin borders, rounded cards, and deliberate whitespace.
- Build a feature-specific information hierarchy, but express it with these shared visual patterns. Avoid decorative hero art, oversized headings, gradients, heavy shadows, arbitrary accent colors, and dense dashboard grids unless the user explicitly asks for them.
- Reuse the same layout, spacing, typography, component shape, and interaction states in both light and dark themes. Only semantic token values change automatically; do not create separate theme layouts or plugin-specific theme controls.
- Use system UI fonts and native form controls where practical. Keep labels, actions, and status text concise. Every interactive element needs a visible focus state and an accessible name.

## Shared tokens

Use these semantic tokens instead of hard-coded presentation values in components. The paired colors follow the Vibe Studio shell's light and dark neutral palette through CSS `light-dark()`; this is one design system with two color-scheme values, not two designs.

```css
:root {
  color-scheme: light dark;
  font-family: "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif;
  font-size: 13px;
  line-height: 1.5;
  color: var(--ml-ink);
  background: var(--ml-canvas);
  font-synthesis: none;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;

  --ml-canvas: light-dark(#f7f7f5, #0b0b0a);
  --ml-surface: light-dark(#ffffff, #171716);
  --ml-surface-soft: light-dark(#f1f1ef, #222221);
  --ml-ink: light-dark(#171716, #f1f1ef);
  --ml-muted: light-dark(#777773, #a4a4a0);
  --ml-subtle: light-dark(#a4a4a0, #777773);
  --ml-line: light-dark(#e6e6e2, #343432);
  --ml-control: light-dark(#ffffff, #111110);
  --ml-radius-card: 12px;
  --ml-radius-control: 8px;
  --ml-space-1: 4px;
  --ml-space-2: 8px;
  --ml-space-3: 12px;
  --ml-space-4: 16px;
  --ml-space-5: 24px;
}

* { box-sizing: border-box; }
body { min-width: 0; min-height: 100vh; margin: 0; padding: clamp(16px, 3vw, 28px); color: var(--ml-ink); background: var(--ml-canvas); }
button, input, select, textarea { color: inherit; font: inherit; }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--ml-muted); outline-offset: 2px; }
```

Do not redefine these names at component level. A feature may add semantic tokens for genuinely new states, such as `--ml-danger`, but define both color-scheme values in one `light-dark()` declaration, check contrast, and use the token only for that semantic purpose. Do not use a new brand palette for each plugin.

## Layout pattern

Use a simple single-column panel first. Keep a readable maximum content width and let the panel shrink on narrow windows. Add columns only when the task itself benefits from side-by-side comparison.

```css
.plugin-page { width: min(100%, 760px); margin-inline: auto; }
.plugin-header { display: flex; flex-direction: column; gap: var(--ml-space-1); margin-bottom: var(--ml-space-5); }
.plugin-eyebrow { margin: 0; color: var(--ml-muted); font-size: 11px; letter-spacing: .08em; }
.plugin-title { margin: 0; font-size: 22px; line-height: 1.25; font-weight: 600; }
.plugin-description { margin: 0; color: var(--ml-muted); }
.plugin-section { display: grid; gap: var(--ml-space-3); margin-top: var(--ml-space-4); }
.plugin-card { padding: var(--ml-space-4); background: var(--ml-surface); border: 1px solid var(--ml-line); border-radius: var(--ml-radius-card); }
```

## Components and states

- **Section/card:** use `--ml-surface`, a one-pixel `--ml-line` border, and `--ml-radius-card`. Avoid stacking bordered cards inside bordered cards; use dividers or spacing for internal grouping.
- **Inputs/selects/textareas:** use `--ml-control`, `--ml-line`, and `--ml-radius-control`; provide a persistent label and short helper/error text where needed. Never rely on placeholder text as the only label.
- **Buttons:** use a quiet text/outline style for secondary actions and one clear primary action per form or section. Keep hit areas usable, preserve keyboard focus, and show disabled/loading states without moving the layout.
- **Status:** keep loading, empty, success, and error feedback in a stable status region. Use concise text plus an icon or semantic color; do not communicate state by color alone.
- **Lists/tables:** align repeated values consistently, use subtle row dividers, and handle long text with wrapping or deliberate truncation. Do not make every row a separate card.
- **Responsive behavior:** keep the page single-column by default. At narrow widths, wrap action rows and reduce outer padding before allowing horizontal overflow.

## Review checklist

Before reporting the panel complete, compare it against the generated scaffold and this reference. Confirm the same type scale, neutral palette, control shapes, spacing rhythm, and status patterns; test a narrow viewport and both color schemes; check focus and accessible labels; and remove one-off colors or styles that duplicate an existing token or component pattern.
