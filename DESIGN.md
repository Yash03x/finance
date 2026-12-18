# Finance design system

## Hierarchy
Start each page with the task and put its primary action at the right. Give the first row to the decision at hand. A dashboard amount belongs beside its repayment consequences. A ledger filter belongs directly above the entries. Keep supporting totals, assumptions and reconciliation details within reach.

## Visual language
Use the original warm graphite and cream paper themes. Increase the contrast of muted text in both. Brass marks an action, selection or projection. Green marks receipts, coral marks spending and violet identifies movements between accounts. Use labels, signs and shape alongside colour. Keep numbers aligned and tabular. Never include a private value in a fixture or design document.

Use the system sans for UI and data, Georgia for page and section headings, and the system mono for small group and column labels. Set page titles at 36px (28px on compact screens), section headings at 21px, body at 14px, labels at 12–13px and tracked headings at 11px. Reserve the largest figure for the current plan.

## Layout
Work on a 4px rhythm. Group related results in a single ruled band. Use subtle borders, 12px corners, 20px panel padding and 16px gaps. Controls use 8px corners and 38px height. Use generous touch targets on small screens. Bring recurring layouts into shared components. Keep the 232px navigation rail fixed on large screens and use a modal drawer on smaller screens.

## Behaviour
Use native form controls, visible keyboard focus and labelled dialogs. Keep transitions brief and honour reduced motion. Provide explicit alternatives for drag assignments. Tables must fit or scroll locally. Keep amount and description together on phones. Provide an explanation or direct path to each calculation. The stepped forecast uses model checkpoints, never interpolated daily amounts. Only show a remaining plan when there is a target. Always surface shortfalls.

## Implementation
Palette and type tokens live in Tailwind. Shared states and components live in src/index.css and src/components. Charts use src/lib/chartTheme.ts. Keep fonts and icons local. Verify desktop and phone layouts in both themes against synthetic records before release.
