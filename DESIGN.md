---
name: Finanzas personales
description: A household money app in the category standard, one dark balance card, round actions, a clean movement list, light and dark as equals.
colors:
  ground: "#f4f5f7"
  surface: "#ffffff"
  surface-2: "#f0f2f5"
  surface-3: "#e7eaee"
  rail: "#eceef2"
  ink: "#0f1419"
  ink-2: "#3b444f"
  muted: "#5d6775"
  line: "#e1e4e9"
  line-2: "#eceef1"
  muted-line: "#a8b0ba"
  ledger-green: "#0c7d45"
  ledger-green-text: "#0a7340"
  ledger-green-soft: "#e2f4e9"
  on-accent: "#ffffff"
  income: "#0c7d45"
  expense: "#cf3a31"
  saving: "#2c6bd6"
  invest: "#7647d6"
  debt: "#ad680a"
  warn: "#a87700"
  neutral: "#66707c"
  vault: "#0f1419"
  vault-ink: "#f5f7fa"
  vault-muted: "#9ba5b2"
  vault-up: "#3ddc84"
  vault-down: "#ff8a80"
  night-ground: "#0b0d10"
  night-surface: "#15181d"
  night-surface-2: "#1c2026"
  night-surface-3: "#262b32"
  night-ink: "#eef1f4"
  night-muted: "#8e98a4"
  night-line: "#272c33"
  night-green: "#3ddc84"
  night-on-accent: "#04210f"
  night-expense: "#ff6f62"
  night-vault: "#171b21"
typography:
  display:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Noto Sans, Arial, sans-serif"
    fontSize: "clamp(2.2rem, 10vw, 3.2rem)"
    fontWeight: 760
    lineHeight: 1.05
    letterSpacing: "-0.035em"
    fontFeature: "tnum"
  amount-input:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Noto Sans, Arial, sans-serif"
    fontSize: "2.6rem"
    fontWeight: 760
    letterSpacing: "-0.03em"
    fontFeature: "tnum"
  headline:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Noto Sans, Arial, sans-serif"
    fontSize: "1.6rem"
    fontWeight: 750
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Noto Sans, Arial, sans-serif"
    fontSize: "1.02rem"
    fontWeight: 680
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Noto Sans, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
  label:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Noto Sans, Arial, sans-serif"
    fontSize: "0.78rem"
    fontWeight: 580
    lineHeight: 1.4
rounded:
  sm: "10px"
  md: "14px"
  lg: "20px"
  xl: "24px"
  sheet: "26px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  gutter-desktop: "28px"
components:
  button-primary:
    backgroundColor: "{colors.ledger-green}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.pill}"
    padding: "9px 16px"
    height: "42px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "9px 16px"
    height: "42px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    padding: "9px 16px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "18px"
  balance-card:
    backgroundColor: "{colors.vault}"
    textColor: "{colors.vault-ink}"
    rounded: "{rounded.xl}"
    padding: "20px 20px 16px"
  action-round:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    size: "54px"
  tab-add:
    backgroundColor: "{colors.ledger-green}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.pill}"
    size: "56px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "8px 13px"
  chip-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "10px 13px"
    height: "46px"
  tx-avatar:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.neutral}"
    rounded: "{rounded.pill}"
    size: "42px"
---

# Design System: Finanzas personales

## Overview

**Creative North Star: "The Pocket Ledger"**

The category standard for a mobile money app, built to a Revolut level of finish. Every screen opens on one fact: what is available now, set in a big, confident figure on a near-black balance card. Under it sits a row of round actions, then one-tap frequent expenses, then a clean list of movements. Everything else, analysis, budgets and net worth, stays a tab away. The ground is a cool neutral grey. In light mode cards are white and lifted by a faint ambient shadow, with no borders. In dark mode they turn graphite, lose their shadow and get a 1px hairline instead. Neither theme is derived from the other. Each has its own tuned values.

The system is quiet by design. Colour carries meaning and is never decoration. One green means "do this" or "you are here". Income, expense, saving, investment and debt each have a fixed semantic hue, and that hue appears only on their icons, amounts and avatars. Type uses the platform's own sans with tabular figures, so amounts line up in columns and the app loads with no network. Motion is limited to state changes (150 to 250ms).

It refuses the old dashboard's wall of equal cards and rows of chips. Hierarchy comes from one dominant dark card and plenty of breathing room, not from many boxes competing for attention.

**Key Characteristics:**
- One near-black balance card per screen, at most. It is the only dark mass in light mode.
- Round 54px action buttons and 42px circular avatars tinted with the semantic hue.
- Large rounded cards (20px), pill buttons and chips (999px), a bottom sheet on the phone (26px top corners).
- System UI sans with tabular figures everywhere, and a raised currency sign at 0.66em.
- Light: shadows, no borders. Dark: borders, no shadows.

## Colors

A cool, nearly colourless neutral ground, with one ledger green for action and a fixed semantic set for kinds of money.

### Primary
- **Ledger Green** (#0c7d45 light / #3ddc84 dark): primary buttons, the raised + in the tab bar, the active tab and sidebar icon, focus rings, the input focus halo, checkbox and range accents, progress fills, the calendar's today and selected states. Text links use **Ledger Green Text** (#0a7340 light / #5fe39a dark), which keeps contrast on white.
- **Ledger Green Soft** (#e2f4e9 light / #11301f dark): tinted fills for privacy notes, banners, the net-worth total row and the subscriptions summary.

### Semantic
- **Income** (#0c7d45 / #3ddc84), **Expense** (#cf3a31 / #ff6f62), **Saving** (#2c6bd6 / #74abff), **Invest** (#7647d6 / #b597ff), **Debt** (#ad680a / #f1a64b), **Warn** (#a87700 / #f2c14e), **Neutral transfer** (#66707c / #9ba5b1). They colour signed amounts, action icons, transaction avatars (the hue at 14 to 15% on a transparent fill), calendar dots and the active movement-type tab.

### Neutral
- **Ground** (#f4f5f7 / #0b0d10): the page background.
- **Surface** (#ffffff / #15181d), **Surface 2** (#f0f2f5 / #1c2026), **Surface 3** (#e7eaee / #262b32): cards, then inset wells and hover states, then pressed and hover-on-well states.
- **Rail** (#eceef2 / #111418): the desktop sidebar.
- **Ink** (#0f1419 / #eef1f4), **Ink 2** (#3b444f / #bcc4cd), **Muted** (#5d6775 / #8e98a4): primary text, secondary text, meta and labels.
- **Line** (#e1e4e9 / #272c33), **Line 2** (#eceef1 / #1f2329): input borders, then list dividers and dark-mode card hairlines.
- **Vault** (#0f1419 light / #171b21 dark), with **Vault Ink** (#f5f7fa), **Vault Muted** (#9ba5b2), **Vault Up** (#3ddc84) and **Vault Down** (#ff8a80): the balance card and net-worth hero, plus their deltas.

### Named Rules
**The One Green Rule.** Ledger Green marks primary action and current location: one primary button per view, the tab-bar +, the active navigation icon, focus. It never fills decorative surfaces, card headers or illustrations.

**The Ink Selection Rule.** Filter and choice selections (chips, subtabs) invert to ink on ground rather than turning green, so green stays reserved for action. Movement-type tabs take their semantic hue when selected.

**The Twin Themes Rule.** Every colour has a hand-tuned dark value. Dark mode is never produced by inverting or dimming the light theme. It follows the system unless `data-theme` overrides it.

## Typography

**Display, Body and Label Font:** system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Noto Sans, Arial, sans-serif. The platform's own sans, with `font-variant-numeric: tabular-nums` on the body, so every amount lines up and nothing loads from the network.

### Hierarchy
- **Display** (760, clamp(2.2rem, 10vw, 3.2rem), line-height 1.05, -0.035em): the available balance on the vault card. Net worth, the month net and the margin figure use the same weight and tracking at 2 to 2.9rem.
- **Amount Input** (760, 2.6rem, -0.03em): the amount field in the movement sheet, set on a single 2px underline.
- **Headline** (750, 1.6rem, -0.015em): page titles (h1) and the greeting.
- **Title** (680, 1.02rem, -0.015em): card and section headings (h2). The modal title steps up to 1.15rem at 720.
- **Body** (400, 15px, line-height 1.5): running text and list rows. Transaction titles are 640 at 0.94rem.
- **Label** (580, 0.78rem): KPI labels, transaction meta, day headers and field labels (0.82rem, 640).

**The Raised Currency Rule.** The currency sign in `.amt` is set at 0.66em, weight 550, 60% opacity, raised 0.3em. Figures carry the weight and symbols recede.

## Layout

Mobile first. Below 960px: a sticky blurred top bar, a single column (`.page`, 16px gutters, 16px gap) and a fixed bottom tab bar (66px plus safe area) of five slots, with the raised 56px green + in the centre. From 960px: a 256px sticky sidebar on the rail colour, grouped navigation (Resumen, Análisis, Patrimonio, Planeación) and a pill "Registrar movimiento" button. The page is capped at 1180px with 28px gutters and an 18px gap. Inicio uses a two-column grid from 1000px (balance card at 1.25fr, actions and frequents at 1fr; content at 1.15fr / 1fr). Spacing steps through 4, 8, 12, 16, 20 and 28px. Further breakpoints: 640px (KPI grids go to three columns, the balance-card stats to four), 700px (the bottom sheet becomes a centred modal), 900px (grid-2) and 1100px (four-column KPIs).

## Elevation & Depth

Light mode is lifted with soft ambient shadows. Dark mode is flat: shadows become `none` and a 1px Line 2 hairline outlines cards instead.

**Shadow Vocabulary**
- **Ambient** (`0 1px 2px rgba(15,20,25,.04), 0 4px 18px rgba(15,20,25,.05)`): cards, KPI tiles, account and goal cards, menu tiles, the result summary.
- **Button lift** (`0 1px 2px rgba(15,20,25,.06), 0 2px 8px rgba(15,20,25,.06)`): round action buttons, the month picker, the active sidebar item.
- **Vault** (`0 12px 32px rgba(15,20,25,.16)`): the balance card in light mode only.
- **Overlay** (`0 20px 60px rgba(8,12,18,.28)`, dark `rgba(0,0,0,.6)`): modals, toasts and chart tooltips.
- **Green glow** (`0 8px 22px` accent at 38%, plus a 5px ground ring): the tab-bar + only.

**The Shadow or Line Rule.** A surface gets a shadow in light mode or a hairline in dark mode, never both and never neither.

## Shapes

Generously rounded and soft. Cards 20px. The vault card, welcome and auth cards 24px. KPI tiles, inputs, banners and alerts 14px. Small wells 10 to 12px. Every button, chip, pill, subtab, badge, search field and progress track is a full pill (999px). Avatars and action buttons are perfect circles. The phone bottom sheet has 26px top corners and a 38x4px grab handle; on desktop it becomes a 24px modal. Status is shown with an inset 1.5px tinted outline (warn at 45%, expense at 30 to 50%), never a thick border.

## Components

### Buttons
Pill-shaped and calm. The default is Surface with a 1px Line border, 42px tall, padding 9px 16px, weight 620. **Primary** fills with Ledger Green and darkens 12% toward ink on hover. **Ghost** is transparent with Ink 2 text. **Danger** fills with Expense. **Small** is 34px. Pressing scales to 0.97. Disabled drops to 45% opacity. The sheet's primary button grows to 50px at 1rem. Icon buttons are 40px circles that take Surface 2 on hover.

### Round actions
Signature row of five: 54px circles on Surface (Surface 2 in dark) with the button lift, a 23px stroke icon in the semantic hue, and a 0.76rem label under it. Pressing scales the circle to 0.92.

### Balance card (Vault)
Signature component. Vault background, 24px radius, display-size balance, a delta pill (Vault Up or Vault Down at 16% fill), then a 2-column grid of linked stats (4 columns from 640px). Each stat highlights with the vault hairline colour on hover.

### Chips and pills
Pills are 1px Line, Surface fill, padding 8px 13px, weight 580. A selected chip inverts to Ink on Ground. Frequent-expense pills carry a 9px category dot and a muted price, and scroll sideways on the phone. Subtabs sit on Surface 2 and invert to ink when active.

### Cards
Surface, 20px radius, 18px padding, ambient shadow (hairline in dark). Each head has a Title heading with an 18px muted icon, plus a right-aligned green text link.

### Inputs
46px tall, 14px radius, 1px Line border, 16px font (prevents iOS zoom). Focus switches the border to Ledger Green with a 3px green halo at 22%. Invalid switches the border to Expense and shows a 0.8rem error line. Selects use a CSS chevron. Search is a pill with a 14px-inset icon.

### Transaction row
42px circular avatar tinted with the semantic hue (category colour for expenses), a title at 640, a muted meta line and a right-aligned signed amount at 680. The row takes Surface 2 with a 14px radius on hover. Day headers show the date and the day's net in muted text.

### Navigation
Phone: a translucent tab bar (Surface at 92%, 16px blur, top hairline). The active tab has ink text and a green icon at stroke 2.1. Desktop sidebar: items at 12px radius. The active item is Surface with the button lift and a green icon.

### Sheet and toasts
The modal rises 32px over a 50% ink backdrop in 240ms on `cubic-bezier(.2,.8,.2,1)`. Toasts are Ink on Ground, 16px radius, top on the phone and bottom on desktop.

## Do's and Don'ts

### Do:
- **Do** use Ledger Green (#0c7d45 / #3ddc84) only for the primary action, the active location and focus.
- **Do** give every new colour both a light and a hand-tuned dark value, in `:root` and under both dark selectors.
- **Do** set amounts with the `.amt` pattern: tabular figures and the raised 0.66em currency sign.
- **Do** colour money by kind: income green, expense red, transfer neutral grey, saving blue, invest violet, debt amber.
- **Do** lift light-mode surfaces with the ambient shadow and outline dark-mode surfaces with a 1px Line 2 hairline.
- **Do** keep motion between 150 and 250ms, for state changes only, and respect reduced motion.

### Don't:
- **Don't** load web fonts or icon packages. Icons are inline 24px stroke SVGs at 1.8 stroke width.
- **Don't** put more than one Vault card on a screen, or use the dark card as a generic container.
- **Don't** add borders to light-mode cards or shadows to dark-mode cards.
- **Don't** turn chips or filters green when selected. They invert to ink.
- **Don't** build walls of equal cards or rows of KPI chips. Rank information under one dominant figure.
- **Don't** add load or entrance animations.
