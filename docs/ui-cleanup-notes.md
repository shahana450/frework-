# UI cleanup — FreBook `/finance` (branch `ui-cleanup`)

Visual / navigation cleanup only. No database, migrations, RLS, API routes or calculation / formatting logic touched.

## Step 0 — What exists today (map)

| Piece | File | Notes |
|---|---|---|
| Finance layout (shell) | `apps/web/src/app/finance/layout.tsx` | Sidebar `<aside class="fw-side">` (wide = `SideNav`, slim = inline rail), the top icon bar `nav.fw-topicons` (`TOP_ICONS`, shown on every page except Home and FreBook AI), the Home header `fw-hhead` (title + Create invoice + Book an entry + Tally/Settings/Help/Sign out cluster), the Home **Workspace** tile grid `fw-hrow`, the Home chip row `fw-quick`, the Home **Modules** section (`HOME_GROUPS`, Hide/Show modules), "Back to …" / Minimise / Pop out row, phone tab bar `fw-tabs`, WindowDock, FreBookBuddy, FreBookGuide. |
| Sidebar (wide) | `apps/web/src/components/finance/SideNav.tsx` | Brand + quick-create, business switcher, a 3-row connections block (Tally / Zoho Books / AI credits), 4 big tiles + wide buttons for group 0, then one card per group. |
| Menu data | `apps/web/src/lib/financeNav.ts` | `FINANCE_NAV` groups: (top), Sales, Purchases, Stock, Money, Accounting, Reports, AI, Settings. |
| Dashboard page | `apps/web/src/app/finance/page.tsx` | Loads data, FY / period controls, renders `CreditsCard`, `HomeDesk`, an "All modules" `<details>` list, Tally bar. |
| Dashboard body | `apps/web/src/app/finance/HomeDesk.tsx` | News ticker, hero (greeting + Record/Ask box + business/Tally line + controls), Business pulse (KPIs, Position today, P&L donut, Needs you today, Coming up), Quick add / Smart Inbox / Tax desk, Recent entries / Insight. |
| Page header (new style) | `apps/web/src/components/finance/PageHero.tsx` | Eyebrow, serif title (+ accent), sub, actions, tiles, tabs. Used by GST, CFO, Insights, Sales, Detective … |
| Floating helpers | `FreBookGuide.tsx` (Guide x/8 button + panel), `FreBookBuddy.tsx` (mascot + "Got a bill?" bubble) | Two separate floating things bottom-right. |
| Credits banner | `apps/web/src/components/finance/CreditsCard.tsx` | Big card at the top of the dashboard. |

Pages that are **not** in the sidebar today but were reachable from the top bar / Home: `/finance/audit360` (360° Audit), `/finance/settings`. Also missing from the sidebar: `/finance/einvoice`, `/finance/pricing`.

## Plan / changes

### Step 1 — one navigation system
- `financeNav.ts`: regroup into **Workspace, Transactions, Books, Reports, Compliance, Reconciliations, Inventory & Files, Settings**; add 360° Audit, e-Invoice, Settings, Plans & credits so every page is reachable from the sidebar.
- `SideNav.tsx`: Workspace = the 4 tiles + the rest as rows; the connections block becomes one status line with a coloured dot (green = all fine, amber = needs attention) that expands to the details; AI credits as a small meter linking to `/finance/pricing`.
- `layout.tsx`: remove the Home Workspace grid, the chip row and the Modules section; replace the top icon bar with a slim **Recently opened** strip (last 6 pages, `localStorage` per user, try/catch). Keep Back / Minimise / Pop out. On phones the bottom tab bar gets a **Menu** button that opens the sidebar as a drawer (the top icon bar was the phone's way to every page).
- `page.tsx`: remove the "All modules" list.

### Step 2 — shorter dashboard
Order: header (business, FY, Create invoice, Book an entry) → key numbers (Income, Expenses, Net result, Cash & bank, Receivables, Payables) → Needs you today | Coming up → Record / Ask → Recent entries → **More** (closed): news ticker, GST returns status, Smart Inbox, Tax desk, Tally panel, Insight. Credits banner off the dashboard (meter in the sidebar instead).

### Step 3 — one page style
Old "FreWork Finance › …" breadcrumb headers replaced by `PageHero`.

### Step 4 — readability
Min 13px labels/chips/table text (12px meta), 40px touch targets, AA contrast tweaks (tints only).

### Step 5 — one helper
Guide + mascot + "Drop a bill" bubble → one floating helper (menu: Guide x/8, Ask FreBook AI, Drop a bill), "Hide helper" (localStorage; show again from Settings → Help); hidden on invoice / bill / journal forms.

### Step 6 — checks
Type check, lint, build; Playwright screenshots at 1440 / 390.

## Decisions log
- Branch `ui-cleanup` was cut from `fix/launch-blockers` (the deployed branch), not from `main`, so the cleanup sits on top of what is live.
- Phones: a **Menu** button in the bottom tab bar opens the sidebar drawer, replacing the scrolling top icon bar.
