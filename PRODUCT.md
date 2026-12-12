# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner and their family: a small, known group of people managing their own household money in Colombia. They use the app equally on the phone (quick entries on the go, installed to the home screen as a PWA) and on a computer (sitting down to review, plan and analyze).

## Product Purpose

Finanzas personales is a complete personal finance system that runs in the browser: income, expenses, transfers, savings, investments, debts, budgets, goals, recurring payments and subscriptions, net worth, analysis, projections and reports. Success means the family can record money movements quickly and trust the numbers they see when reviewing their finances.

## Positioning

A full personal accounting system (not just an expense tracker) built for a household: balances are always calculated from the movements, so editing an old movement corrects the whole history, and transfers, savings, investments and loans are kept neutral rather than counted as income or expense. It is installable, works offline, and can sync through the family's own Firebase project.

## Operating Context

- Phone: installed PWA, fast logging of expenses (keyboard-free shortcut "Registrar gasto"), checking balances.
- Computer: reviewing analysis, budgets, goals, projections and reports; keyboard shortcuts (`n` new movement, `/` search).
- Data moves between devices through cloud sync (Firebase) or JSON backup export/import.

## Capabilities and Constraints

- Static site with plain HTML, CSS and classic scripts (works from `file://`); no framework. After changes, `python3 build.py` regenerates the single-file `finanzas-personales.html` and bumps the service worker cache.
- Data stored locally (IndexedDB) and synced to the cloud through Firebase (Firestore, Google sign-in). Cloud connection exists today, but its configuration is done manually.
- Content Security Policy limits network access to Google/Firebase services; no external fonts, libraries or chart services. Charts are hand-built SVG.
- Currencies: COP, USD, EUR, with no conversion (other-currency accounts shown separately). Money formatted es-CO.
- Accounting rules (from README): net worth = assets − liabilities; savings rate = (income − expenses) ÷ income; investment value = last manual valuation + contributions − withdrawals; debt interest counts as expense, principal payments reduce the debt.
- Light and dark themes; mobile-first layout with sidebar on desktop and tab bar on phone.
- Interface language: Spanish (es-CO).

## Brand Commitments

- Name: "Finanzas personales" (short name "Finanzas").
- Existing logo mark: rounded square with a rising line chart; theme color `#14202b`.
- Voice: plain, direct Spanish addressed to "tú".

## Evidence on Hand

- Demo data generator (`js/io/demo.js`, records marked `isDemo`).
- 136 logic tests (`tests/run-tests.js`).
- No testimonials, users beyond the family, or public metrics; do not invent them.

## Product Principles

1. The numbers must be trustworthy: calculated from movements, never hand-edited totals.
2. Recording a movement should be fast on the phone; deep review belongs on the larger screen but must still work on the phone.
3. The family's financial data is private: only their own devices and their own cloud project.
4. Works offline and without installation friction.
