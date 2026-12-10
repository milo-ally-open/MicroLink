# Renderer styles

The global stylesheet manifest is app.css. Keep the import order stable because
older feature rules still share selectors; move styling by feature without
changing their relative order.

- core/ contains resets, font setup, and application shell geometry.
- areas/ contains full application areas such as navigation, conversation,
  workspace, inspector, runtime, and agent settings.
- components/ contains reusable UI such as dialogs, messages, and permissions.
- themes/tokens.css is the single source of light and dark semantic colors.
- themes/component-surfaces.css applies shared tokens to controls, cards,
  dialogs, and states. Keep layout rules in their feature file.

New color rules should use semantic tokens (ink, canvas, paper, control-surface,
line, muted) instead of introducing a new literal palette in an individual
screen. Status colors should remain reserved for actual status states.
