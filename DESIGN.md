# Finance design system

## Hierarchy
Start each page with the task and put its primary action at the right. Give the first row to the decision at hand. A dashboard amount belongs beside its repayment consequences. A ledger filter belongs directly above the entries. Keep supporting totals, assumptions and reconciliation details within reach.

## Visual language
Ink is the default palette. It pairs navy and pale blue in dark mode, and white and deep blue in light mode. Classic keeps the warm graphite, cream paper and brass palette. The accent marks actions, selections and projections. Amber signals warnings. Green marks receipts, coral marks spending and violet identifies movements between accounts. Use labels, signs and shape alongside colour. Keep numbers aligned and tabular. Never include a private value in a fixture or design document.

Use the system sans for UI and data, Georgia for page and section headings, and the system mono for small group and column labels. Set page titles at 36px (28px on compact screens), section headings at 21px, body at 14px, labels at 12–13px and tracked headings at 11px. Reserve the largest figure for the current plan.

## Layout
Use the [Fluent 4px rhythm](https://fluent2.microsoft.design/layout) and [Carbon spacing scale](https://carbondesignsystem.com/building-blocks/foundations/spacing/overview/). Choose a gap by its role, following [Atlassian’s spacing guidance](https://atlassian.design/foundations/spacing/). Sizes below assume the default 16px root.

| Role | Token | Size |
| --- | --- | --- |
| Inline items | `--inline-gap` | 8px |
| Related controls | `--group-gap` | 12px |
| Separate sections | `--section-gap` | 16px, then 20px from 640px |
| Panel padding | `--panel-pad` | 12px below 360px, 16px on phones, 20px from 640px |
| Page edges | `--gutter` | 12px, 16px, 24px or 32px as space grows |
| Primary controls | `--target-size` | 40px, 44px on small screens and touch devices |

Group related totals in a single ruled band. Use subtle borders, 12px panel corners and 8px control corners. Keep content within the [safe area](https://developer.apple.com/design/human-interface-guidelines/layout). Below 840px use a sticky header and navigation drawer. From 840px show an 88px labelled rail with access to the drawer. From 1200px use the full 232px sidebar.

Use the available content width to decide when to show a [supporting pane](https://developer.android.com/develop/ui/compose/layouts/adaptive/canonical-layouts). Share a [24-column grid](https://ant.design/components/grid/) across related sections. For example, the dashboard gives the plan 14 columns and its effect on checking 10. Stack in reading order when either side gets cramped. Keep the same form state, selection and keyboard order across size changes.

## Behaviour
Use native form controls, visible keyboard focus and labelled dialogs. Keep transitions brief and honour reduced motion. Provide explicit alternatives for drag assignments. Tables must fit or scroll locally. Keep amount and description together on phones. Provide an explanation or direct path to each calculation. The stepped forecast uses model checkpoints, never interpolated daily amounts. Only show a remaining plan when there is a target. Always surface shortfalls.

## Implementation
Define palette colours in `src/styles/palettes.css`. Tailwind exposes them as utilities. Mode, spacing and base rules live in `src/index.css`. Use `src/styles/interface.css` for the shell and common controls, `outlook.css` for plans and forecasts, `ledger.css` for transactions and `records.css` for trips and reports. Reuse components from `src/components`. Charts use `src/lib/chartTheme.ts`. Keep fonts and icons local.

Verify phone, tablet and desktop layouts in both modes of each palette against synthetic records before release. Check long descriptions, large amounts, expanded rows, keyboard focus behind sticky controls, and resizing with filters and selections active.
