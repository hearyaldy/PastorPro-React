# My Mission feature comparison

Reviewed: 2026-11-29 (Asia/Bangkok).

Sources: React `src/pages/MyMinistryPage.tsx`, its reporting/team components, and Flutter
`../pastor_report-latest/lib/screens/my_mission_screen.dart`, including the
widgets actually called by Flutter's `build` method and their data services.
This was a source review; no application data or production permissions changed.

React's My Mission now includes the reporting dashboard as well as its mission
directory. The original 2026-11-27 missing-feature audit below is historical;
use the current review here for remaining gaps.

## Current collection-only scope — 2026-11-29

The user subsequently removed FAM bookkeeping from the reporting interfaces.
Web entry/export points and the Flutter treasurer-form link are gone; stored FAM and historical expense
metadata are preserved. The financial ledger now reuses the same collection-only
editor and preferred-report/assignment-validation helpers as My Ministry.
Conflicting records are quarantined visibly, approval takes precedence over draft
copies, and filtering happens after selection. Monthly and district comparison
percentages/tolerances agree. Flutter custom/YTD totals and its financial tabs now
use the same collection policy. See `SYNC_DATA_CONTRACT.md` and the latest sync
tracker checkpoint. Earlier FAM implementation notes below are historical.

Validation for the collection-only revision:
React TypeScript/build, 50 unit tests and 60 root rules/storage tests pass;
7 saved-rules compatibility checks pass (2 intentional root-only skips),
4 reporting browser checks pass, and the final 5 mobile scope/ledger checks pass.
The full heading audit passed 480 combinations. Flutter's 3 focused calculation
tests and local web build pass; real stored records and release remain unverified.

## Combined My Ministry implementation — 2026-11-29

React now has one **My Ministry** sidebar entry with Overview, Reports, My Team
and Directory tabs. The old `my-mission` navigation target redirects to it, and
`MyMissionPage.tsx` remains a compatibility export. A shared role-aware scope and
month selector persists across tabs. Leadership starts at mission, district
pastors at their assigned district, and treasurers at their assigned church.
Union MAUM retains permitted mission selection and read-only reports/directory;
it has no personal team or submission controls.

- Overview combines scoped counts, YTD collection, visible reporting coverage,
  personal Borang B status/action and workflow/assignment shortcuts.
- Reports includes monthly MATCH/DIFF and percentage indicators, per-district
  source tithe/offerings breakdown and field differences, priority sorting,
  combined mismatch/missing filters, separate Special/Custom cards and category
  shares. Reporting totals and their documented contract differences are retained.
- My Team retains owner-scoped elders/leaders, contacts, notes, activation,
  editing, deletion and filtered printing; district-wide entries remain supported.
  Church choices use the owner's assignments and selected scope. No missing
  assignment falls back to an arbitrary mission or the full church directory.
- Directory retains mission information, departments/events/resources and
  district/church/staff browsing, search and printing. Church/district counts
  follow scope; church views explicitly label workers as district workers because
  the shared StaffMember contract does not identify a church assignment.
- Touch users can pull down at the top of the reporting area to refresh report
  listeners; the explicit Refresh button remains available.
- A saved canonical church report opens a direct named-field FAM editor. It uses
  Flutter's `reportId` linkage, named amounts, nullable notes and ISO date strings;
  it preserves real document IDs, creation dates and unknown fields. Income,
  expenses and net use Flutter's field grouping. It rejects ambiguous duplicates,
  legacy array replacement, stale FAM/parent edits and approved parent reports.
  Main-report and FAM saves remain separate, matching Flutter's form flow.
- Local root FAM rules follow parent-report roles and mission/district/church
  scope, deny Union/inactive writes and validate canonical amounts. Rules were
  not deployed or copied to Flutter. The saved deployed-rules snapshot remains
  unchanged and retains its previously documented broader legacy permissions.

The gap table below records the **pre-implementation review**. Its six UI/workflow
items are now implemented locally. Actual stored-record verification, live
permissions, Flutter/React simultaneous first-create behavior and full legacy
ledger/FAM replacement remain pending. Flutter still uses UUID first creates and
unconditional writes; the React transaction protocol cannot constrain that client.
Validation: TypeScript/build and 47 unit tests pass; 57 root rules/storage tests
pass; 6 saved-rules compatibility tests pass (1 root-only security check skipped);
2 reporting browser checks pass. Six existing workspace scenarios passed,
including 480 heading combinations, and the final 5 mobile checks passed after
all edits, including 3 new role/scope/save scenarios. Physical-device refresh,
live stored records and Flutter round trips remain pending. See
`SYNC_FIX_PLAN.md` for validation and remaining work.

## Review baseline — 2026-11-29 (before consolidation)

Compared the current Flutter build's invoked widgets, discrepancy calculations,
financial-form link and report streams with React's page, reporting dashboard,
aggregation helpers, listeners and financial editor. No app implementation,
Flutter files, production records or permissions changed during this review.

Already present: month navigation, mission/district/church scopes, Super Admin
mission selection/reset via the assigned-mission option, YTD totals, monthly
Treasurer/Borang B comparison, reporting completion and missing churches,
district reconciliation, search/status filters, Excel/print exports, grouped
ministry statistics, district-pastor report status, contextual financial actions,
live report listeners and explicit refresh. React also supports the read-only
Union MAUM policy absent from Flutter's role model.

| Gap at review | Flutter evidence | React behavior before consolidation |
| --- | --- | --- |
| Monthly percentage/status indicators | `_buildFinancialComparison` / `_buildComparisonCard` show tithe, offerings and total percentage differences and MATCH/DIFF indicators. | Monthly table shows amounts and monetary differences; percentages/status appear only in district reconciliation. |
| District amount breakdown on screen | `_showDetailedDiscrepancyReport` expands Treasurer and Borang B tithe/offerings/total for each district. | District rows show comparable totals, overall difference/status and missing churches. Individual source tithe/offerings are available in Excel, but not in the on-screen district details; the model already has these fields. |
| Prioritize reconciliation problems | `_analyzeChurchDiscrepancies` sorts by status priority, then largest absolute amount difference; modal has combined Discrepancy and Missing filters. | Rows retain district input order; filters select individual statuses, so amount/field mismatches and the missing-source categories must be viewed separately. |
| Financial breakdown presentation | `_buildFinancialSummary` shows Special separately and each category's percentage of total. | Cards combine Special & Custom and omit percentage shares. Print preview separates Special and Custom. |
| Direct compatible FAM workflow | Flutter's linked `financial_report_form.dart` offers Manage Financial Activities (FAM) for the report. | `MissionFinancialEditor` preserves existing FAM fields but has no FAM entry point/editor. The separate Financial Reports page has a FAM editor using the older React contract, so it does not establish Flutter-compatible FAM parity. |
| Pull-to-refresh gesture | Flutter wraps the screen in `RefreshIndicator`. | React has a report Refresh button but no pull gesture; directory listeners update independently. This is a small platform interaction difference. |

### Calculation and scope differences to preserve explicitly

- React's YTD total includes custom finance amounts; Flutter's current My Mission
  aggregate adds tithe, offerings and special only. Identical stored records with
  custom entries can therefore produce different totals. React's monthly
  comparison deliberately excludes special/custom so it compares the same fields
  as Borang B. Flutter's summary comparison uses its monthly total including
  special, while its district reconciliation excludes special. Do not silently
  change either calculation without an agreed contract.
- React deduplicates by church/month and pastor/month and sums the remaining
  Borang B records per district. Flutter's discrepancy helper keeps one Borang B
  record per district and aggregates supplied financial records without the
  equivalent React deduplication. Mixed/duplicate stored records require review.
- React explicitly labels its source counts as districts. Flutter's Both Reports
  and Only Treasurer counters add reported churches, while Only Borang B and
  discrepancy counters count districts. These totals are not directly comparable.
- React shows scoped district/church/member counts in reporting; staff totals
  remain in the separately labeled mission-wide directory. Flutter displays a
  staff statistic in the scope overview, but its district/church loaders set that
  value to zero. A useful scoped staff count would require defined assignments.
- React uses authoritative role/assignment checks for report writes. Flutter also
  recognizes a role title containing Pastor; do not reproduce that as an access
  rule. React discloses partial/denied/cached reads; live account verification
  remains pending and is not established by this source comparison.

Validation for this review: existing `tests/unit/missionReporting.test.ts`,
7/7 passed. No browser, emulator, production-record inspection or app-to-app
round-trip checks were run. The live permissions, stored-record contract, FAM
compatibility and simultaneous Flutter/React first-save issues remain open in
`SYNC_FIX_PLAN.md`.

## Implementation status

The missing dashboard features below are now implemented in React. The original
comparison is retained as the audit baseline. `MissionReportingDashboard.tsx`,
`useMissionReports.ts`, and `missionReporting.ts` provide role/assignment scopes,
month/year navigation, monthly/YTD reports, source coverage, ministry measures,
church completion, reconciliation filters/details, and Excel/A4 PDF exports.
My Mission retains its organizational directories. Reporting organization counts
follow the selected scope; the separately labelled mission directory remains
mission-wide.

`MissionFinancialEditor.tsx` and `financialStorage.ts` add contextual church/month
creation and editing for canonical Flutter financial reports. They preserve
actual document IDs and unknown fields, write Flutter timestamps and history,
reject stale edits, protect racing React creates, and block approved records.
The older React ledger/FAM editor remains a separate, unfinished write contract.

No production rules or data were changed by this implementation. The local root
rules have tested district read access and canonical financial validation; the
new editor also passes against the saved deployed rules. Some mission-level
roles lack financial read access under that deployed snapshot; partial/error
states disclose this instead of showing an authoritative zero. Live signed-in
verification and any production permission change remain pending.

Validation: 25 unit tests, 31 root rules/storage tests, 3 financial compatibility
tests, 3 Chrome browser checks, TypeScript and production build. See
`SYNC_FIX_PLAN.md` for the persistent checklist.

## Original audit: missing and partial features

| Feature | Flutter behavior | React My Mission status at audit |
| --- | --- | --- |
| Month selection | Previous/next month controls update monthly figures and the selected YTD endpoint. | Missing. Current directory has no reporting-period state. |
| Mission, district, and church reporting scopes | Separate views recalculate financial, ministry, and organization figures for the selected scope. Assignment/role controls determine available selections. | Partial directory filtering only; tabs list districts/churches/staff without recalculating reporting dashboards. |
| Year-to-date financial summary | January through the selected month: tithe, offerings, special offerings, grand total. | Missing. The page does not consume financial reports. |
| Monthly financial comparison | Treasurer versus Borang B: tithe, offerings, total, monetary differences and discrepancy percentages. | Missing. The page consumes neither financial nor Borang B reports. |
| Report-source coverage | Counts for both report sources, treasurer only, Borang B only, and discrepancies. | Missing. |
| Detailed discrepancy report | District-based reconciliation, church reporting coverage, missing churches, amount/field mismatches, search and All/Discrepancy/Missing/Match filters. | Missing. |
| Discrepancy Excel export | Selected-month workbook with district, church count, status, both report amounts, differences and discrepancy percentage. | Missing. Organizational PDF printing is already available, but no reconciliation spreadsheet exists. |
| Ministry Activities Summary | Aggregated Borang B baptisms/professions, membership beginning/end/net change, services/studies/meetings, home/hospital/prison visits, literature, weddings/funerals/dedications. | Missing on this page. React's Borang B editor and browser now have compatible individual data; the My Mission aggregation is not implemented. |
| Reporting completion | Churches reported versus total churches, percentage and progress bar, for the selected context/month. | Missing. |
| District pastor Borang B status | Selected-month status and action to open the pastor's report in district view. | Missing on this page. A current-month status exists elsewhere in React's dashboard/ministry views. |
| Financial report actions | Role-aware Add New Report, View Reports, Edit Reports, with manageable-church selection and period context. | Missing on this page. React has a separate financial page, with full Flutter write compatibility still pending. |
| Financial/ministry live updates and refresh | Context-specific financial and Borang B streams, cached month reaggregation, explicit refresh and pull-to-refresh. | Partial. React hierarchy/directory data already streams through MissionContext; there are no financial/ministry streams here and no page refresh action. |

## Scope and assignment behavior differences

- Flutter exposes its mission override selector to Super Admins and supplies
  Reset to My Mission. React displays a selector whenever multiple missions exist,
  without matching role gating or a reset action.
- Flutter has a No Mission Assigned state. React silently falls back to the first
  available mission when the assignment is absent or does not resolve.
- React's region/district filters affect directory rows; the organizational
  statistics and printed directory continue using the full active mission.
  They are not district/church financial reporting scopes.
- The Flutter implementation has district/submitter and user/month fallbacks
  for legacy report assignments. Equivalent compatibility handling is needed
  when React adds these reporting queries.

## Already present in React

- Mission name, parent Union, headquarters, and assignment banner.
- Region, district, church, staff, and membership organization information.
- Searchable district/church/staff directories and available staff contact links.
- Mission departments and event/calendar links.
- Flutter-style statistics cards and A4 organizational-directory PDF preview,
  download, printing, and sharing.

## Recommended implementation sequence

1. Define role-aware mission/district/church scopes, assignment resolution,
   No Mission Assigned handling, and selected month/year controls.
2. Add scoped report streams and compatible readers. Implement monthly and
   YTD aggregates with tests for date boundaries and legacy assignments.
3. Add financial comparison and reporting completion. Keep treasurer figures
   separate from Borang B figures to avoid counting the same money twice.
4. Add district discrepancy details, missing-church coverage, search/status
   filters, and matching Excel/PDF exports.
5. Add grouped ministry aggregates, district pastor status/report links,
   refresh behavior, and contextual report actions as writer compatibility permits.

Reuse the existing canonical Borang B reader, financial read adapter, shared
statistics cards, report tables, and A4 preview. Determine access in backend
rules as well as UI capabilities before enabling financial reporting scopes.
The original review did not mark these features implemented; see the implementation status above for the completed local work and remaining verification.
