---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: ["css/styles.css"]
---

## Scope
Whole app shell and every view (index.html, css/styles.css, js/ui/**). Redesign: replaces the old look, keeps every function, route and data rule.

## Mode
Operate.

## Audience and job
Owner and family, phone and computer equally. On the phone: log a movement in seconds and see what is left. On the computer: review analysis, budgets, net worth.

## Constraints
- Must stay as fast as today: no web fonts, no new libraries, no load animations; motion 150–250 ms for state only.
- CSP allows only self + Google/Firebase. Works from file:// and offline (service worker).
- Light and dark must both be first-class ("que sirva también para fondos oscuros"); theme follows the system, manual override kept.
- Android quick access: manifest shortcuts, Web Share Target for bank/wallet SMS text, paste-from-clipboard, deep link for automation apps. Home-screen widgets are not possible for a web app (stated to the user).

## Direction contract
- **THESIS:** The category standard for a mobile money app, executed at Revolut's craft level: one dark balance card, a row of round actions, a clean movement list. It refuses the old dashboard's wall of equal cards and chip rows.
- **OWN-WORLD:** Cool neutral ground (#f5f6f8 light, #0b0d10 dark), white or graphite cards with large 20px radii and no borders in light, one green accent (#12a150 family, from the logo's rising line) for primary action and selection only; income green, expense red, neutral grey for transfers; circular icon avatars; system UI sans with tabular figures; big confident amounts.
- **STORY:** The visitor sees what is available now and how the month is going, taps a round action or a frequent expense to log in one step, or shares a bank SMS into the app and only confirms; then scrolls to pending payments, recent movements and goals; deeper analysis lives behind Análisis and Más.
- **FIRST VIEWPORT:** Phone: greeting row with month; dark balance card (Disponible, month flow delta, four linked stats: Patrimonio, Ahorrado, Invertido, Deudas); row of five round actions (Gasto, Ingreso, Transferir, Ahorro, Desde SMS); "Frecuentes" one-tap pills; recent movements. Bottom tab bar with raised green + in the center. Desktop: same order in a two-column grid beside a quiet sidebar.
- **FORM:** canon (the usual), chosen by the user over two rolled hands; seed:32320fe1e52d0fa5. Quality bar: Revolut.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

## Open decisions
- Bank SMS formats beyond Bancolombia, Nequi, Davivienda, Daviplata and generic "$ amount en MERCHANT" patterns.
