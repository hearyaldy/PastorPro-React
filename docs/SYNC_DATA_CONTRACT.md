# React and Flutter shared data contract

Updated: 2026-11-27 (Asia/Bangkok)

This contract follows the Flutter source at `../pastor_report-latest` and the
React source in this repository. It is the implementation baseline; production
records and deployed rules still need inspection before release.

## Common rules

- Both clients use Firebase project `pastor-report-e4c52`, default database.
- The Firestore document ID is the identity used for updates. Embedded `id`
  values in older documents must not redirect writes to another document.
- Read adapters support older shapes. Writes use Flutter-compatible canonical
  fields, merge changes, and preserve fields the current form does not own.
- Optional React fields may coexist with Flutter fields. When both are present,
  canonical Flutter fields win, including empty strings and zero values.
- Never infer an authoritative role from a display label or boolean flag.
- Missing approval/activity fields on legacy profiles mean approved/active for
  compatibility. Explicit pending, rejected, or inactive fields or Flutter `isApproved: false` deny protected
  data access, including for super administrators.
- Scope queries on the server. A client-side filter does not satisfy Firestore
  authorization and does not prevent data exposure.

## Users and assignments

Collection: `users/{Firebase Auth UID}`.

| Meaning | Canonical write | Compatible read |
| --- | --- | --- |
| Role | `userRole`: Flutter enum name | Exact supported camelCase and snake_case aliases |
| Mission | `missionId` and matching `mission` | `missionId`, falling back to `mission` when absent |
| District | `districtId` and matching `district` | `districtId`, falling back to `district` when absent |
| Region | `regionId` and matching `region` | `regionId`, falling back to `region` when absent |
| Church | `churchId` | `churchId` |
| Display metadata | `role`, `roleTitle`, `level`, `isAdmin` | Display only; no privilege grants |
| Access | `approvalStatus`, `isActive`, matching Flutter `isApproved` | Respect explicit restrictions; legacy missing values supported |

Stored role names: `superAdmin`, `admin`, `missionAdmin`,
`ministerialSecretary`, `director`, `officer`, `editor`, `districtPastor`,
`churchTreasurer`, `user`. React keeps snake_case role names in its view model.

Legacy Flutter users can lack `uid`, `level`, `createdAt`, `updatedAt`, and
`isActive`, and can contain null assignment values and legacy boolean flags.
Updating their personal details must preserve these records without demanding
a destructive profile replacement. New React profiles still require explicit
identity, approval state, and server timestamps.

2026-11-29: `firestore.rules`' `isValidUser` previously rejected exactly this —
an explicit `null` on `unionId`/`unionName`/`missionId`/`missionName`/
`regionId`/`regionName`/`districtId`/`districtName`/`churchName`, or the
presence of `deletionPending`/`churchIds`, blocked updating *any* field
(including role) on such a user doc, by any caller, since `allow update`
revalidates the entire merged document. Fixed locally (not deployed) by
widening the allowlist and switching those nine fields to nullable-string
validation. See the matching `SYNC_FIX_PLAN.md` change-log entry.

Global admins manage users across missions. Mission admins manage lower roles
inside their own mission and cannot transfer users between missions. Global
admins handle unassigned pending accounts. Saved assignments are admin-managed;
generic users may choose assignments during initial onboarding.

Mission-admin list queries use `missionId`. Legacy profiles containing only
`mission` still need a reviewed alias backfill for mission-admin discovery.
Global admins and the account owner can read these legacy profiles directly.

Implemented: `src/lib/userProfiles.ts`, `src/lib/queryScope.ts`, and the role
helpers in `src/types/index.ts`. Flutter registration and admin update services
still need full reconciliation of both approval representations and timestamp write requirements before
the new rules can be released to the shared backend.

## Email invites — 2026-12-01

User decision: registration itself stays Flutter-only. To let an administrator
add a known email and its mission/role ahead of time anyway, React writes a
pre-assignment invite that Flutter applies automatically the first time that
email actually signs in, instead of going through the normal pending-approval
flow at all.

Collection: `userInvites/{lowercased email}`.

| Field | Format | Notes |
| --- | --- | --- |
| `email` | Lowercased string, matches the document ID | |
| `userRole` | React's snake_case `UserRole`, accepts either spelling | Flutter maps this back to its own camelCase enum (`_roleFromInviteValue`); an unmapped value (e.g. React-only `union_maum`) falls back to `UserRole.user`, same as every other cross-client role reader |
| `unionId`/`unionName`, `missionId`/`missionName` | Strings | `missionId` required; mission must be active (client-side) |
| `districtId`/`districtName`, `regionId`/`regionName` | Strings | Optional; required by the client for `user`/`district_pastor`/`church_treasurer` roles, same rule as `accountApprovalUpdates` |
| `invitedBy`/`invitedByName` | Caller uid/display name | |
| `invitedAt`/`updatedAt` | Server timestamps | |

Same admin/mission-admin boundary and role-escalation limits as approving an
already-registered pending account (`accountApprovalUpdates`): a mission admin
can only invite into their own mission and cannot assign `mission_admin`,
`union_maum`, `admin`, or `super_admin`; only a super admin can assign `admin`
or `super_admin`. Enforced both client-side (`buildUserInvite`) and in rules
(`canManageInvite`), rejecting a forged write that bypasses the client helper.

`firestore.rules`' `users/{userId}` create rule gained one additional branch
(`isInvitedCreate`): a first-time sign-in whose email matches a standing
invite is created already `isActive: true`, `isApproved: true`,
`approvalStatus: 'approved'`, `onboardingCompleted: true`, with the invite's
exact `missionId`/`userRole` — cross-checked against the invite document
itself, not merely client-asserted. Without a matching invite, account
creation is unchanged (the normal pending shape). Flutter's
`AuthService._buildNewAccountData` performs the lookup and the role mapping
for both `signInWithGoogle` and `registerWithEmailPassword`, and best-effort
deletes the consumed invite afterward (`_consumeInvite`) — a lingering invite
after being claimed is harmless (the matching `users/{uid}` already exists)
and an admin can still cancel it manually from React's invite list
(`AdminManagementPage`'s "Invite by Email" section).

Implemented: `src/lib/userInvites.ts`, `AdminManagementPage.tsx`, root
`firestore.rules` (deployed), Flutter's `lib/services/auth_service.dart` and
local `firestore.rules` (mirrored for consistency, not deployed — React's
live ruleset already covers this collection for both clients since they
share one Firebase project). Tests: `tests/userInvites.rules.test.ts` (8
emulator tests). Not yet verified: a real signed-in invite → Flutter
sign-in → claimed round trip.

## Financial Report page (combined, Borang-B-only) — 2026-12-01

User decision: combine "Historical Financial Reports" and "Mission Contributions"
into one page named "Financial Report." No reconciliation against Church
Treasurer/`financial_reports` data — all financial and ministry statistics come
from submitted, verified Borang B only. The one reconciliation kept is against
Stewardship (Penatalayanan), since it is submitted independently of both the
treasurer and Borang B.

- Route `financial-reports` (nav label and page title renamed to "Financial
  Report") now renders the expanded page; route `historical-financial-reports`
  and its nav entry are removed. `FinancialReportsPage.tsx` is preserved,
  unwired, on disk only — not deleted, matching this project's existing
  bench-rather-than-delete convention for retired code.
- `sparkContributions` (`src/lib/sparkLedger.ts`) extended, not replaced: same
  submitted-only, duplicate-pastor/month-excluded, rules-validated-verification
  policy as before. Additions: every `BORANG_B_SECTIONS` ministry statistic
  (not just tithe/offerings) summed per report and per district; an optional
  `uptoMonth` input for a January-through-month YTD total alongside the
  existing exact-month/full-year modes; a `byDistrict` rollup; and a
  `stewardship` cross-check (only computed for an exact-month call, never for
  YTD/full-year) comparing each district's Borang B tithe+offerings against
  that district's churches' submitted Stewardship (`quarterly_department_reports`,
  `departmentKey: 'penatalayanan'`) tithe/offering for the matching quarter and
  month-slot, using the same 1%-at-RM10+/RM0.01-below tolerance used elsewhere.
  No new Firestore rules were needed: the existing `quarterly_department_reports`
  list rule already permits the same mission/district-scoped roles this
  function already required for the Borang B read.
- `MissionContributionsPanel.tsx` rewritten to show: headline + YTD financial
  stats, reporting coverage (districts with no submitted Borang B this period,
  computed client-side from `useMission()`'s district roster), a per-district
  breakdown table, the Stewardship-vs-Borang-B table, grouped ministry
  statistics (all `BORANG_B_SECTIONS`), the existing excluded-records list, and
  consolidated CSV/Excel/print export.
- Tests: one new emulator test in `tests/sparkLedger.rules.test.ts` covering
  ministry-stat aggregation, the `byDistrict` rollup, YTD, and the Stewardship
  cross-check (12/12 pass in `test:church-ledger`); 108/108 root rules tests,
  68/68 unit tests, TypeScript and production build all pass unchanged.
- Follow-up done (2026-12-01): the My Ministry "Reports" tab no longer embeds
  `MissionContributionsPanel` or its own separate, looser Treasurer-vs-
  Borang-B reconciliation (unfiltered by submitted status, no duplicate
  exclusion, no verification cache). It now links to this page instead
  ("Open Financial Report for {period}"); see the matching `SYNC_FIX_PLAN.md`
  change-log entry for exactly what was kept (Treasurer YTD, coverage, the
  financial-report editor, the Borang B shortcut, a trimmed print) versus
  removed.

## Union MAUM observer extension — 2026-11-28

User-approved behavior: Union MAUM views data for every mission under its assigned
union and prints report summaries; it cannot create, edit, delete, approve or
submit records. React normalizes `union_maum`, `unionMAUM` and `unionmaum`, and
writes `unionMAUM`. `users/{uid}.unionId` must match the canonical union document
ID. Membership is determined by `missions/{missionId}.unionId`, never by a
report's supplied union label. Missing assignments/missions fail closed.

Report and hierarchy readers query each matching mission by canonical mission ID.
No unionId field is added to legacy reports, and no records are migrated. Union
observers cannot change their own union assignment or inherit write permissions
from stale district-pastor/treasurer assignments. Mission admins cannot assign or
manage this union role. Existing profile self-reads remain available for sign-in.

React supports the extension locally. The inspected Flutter enum does not yet
support `unionMAUM`; it falls back to `UserRole.user`. Coordinate Flutter role
support before assigning these accounts to companion-app workflows. Deployed
rules and real stored mission/union assignments remain unverified in this change.

## Activities

Collection: `activities/{document ID}`. Ownership: `userId`.

| Field | Stored format | React compatibility |
| --- | --- | --- |
| `id` | String | New writes use the document ID; reads ignore stale embedded IDs |
| `date` | ISO calendar date/time string | Calendar-day input uses the first ten characters |
| `activities` | Description string | Falls back to old React `title` |
| `mileage` | Nonnegative number of kilometres | Missing legacy React value defaults to zero |
| `note` | String | Falls back to old React `notes` |
| `location` | String or null on old records | Null becomes an empty form value |
| `createdAt`, `updatedAt` | Server timestamps | Preserve creation timestamp on edits |

React also stores `title`, `notes`, `category`, `durationMinutes`, and
`participants` for compatibility with earlier React data. Flutter's updates
are merged and can leave these aliases stale, so canonical fields take priority.
React-only duration/reach fields do not replace Flutter's mileage.

Implemented: `src/lib/activities.ts`, activity editor/export, dashboard, and
ministry activity lists. Mileage entry, display, and export are supported.
Flutter's reimbursement rate is device-local (`km_cost_rate`, default 0.50).
React now provides the same default, a local configurable rate, monthly distance/
cost statistics, matching exports, and an A4 activities PDF. Rates remain local
in both clients.

### Explicit activity submission for Ministerial Secretary review — 2026-11-29

User decision: only reports explicitly submitted for review are visible to the
Ministerial Secretary, within the secretary's assigned mission. Saving an activity
is not submission. Existing Flutter/React records without `status` remain private
from this reviewer and are displayed as drafts; no retrospective migration.

Optional activity fields: `status` (`draft` or `submitted`), `submittedAt` (server
timestamp only while submitted), and `pastorName` (author display name snapshot).
The web Submit Month for Review action atomically submits all saved draft entries
in the chosen calendar month, independently of search/category filters. It writes
an assignment-checked `missionId`, author-checked `pastorName`, and server
submission/update timestamps. Only the author can submit; administrator write
access does not permit submitting on the author's behalf. A maximum of 500 entries is submitted per month;
exceeding this rejects the action before any writes. Newly logged entries in an
already submitted month remain drafts until explicitly submitted.

Secretaries use a server query constrained to both `missionId` and
`status == submitted`; they can filter by pastor/month/category, preview/print
and export reports with pastor attribution. The existing personal-activity view
remains available. This grants no new user-directory access or authority to edit
another pastor's records. Readers in this role cannot fetch drafts, status-less
legacy records or other missions' submissions, or run an unscoped report query.
Submission preserves the mission/name snapshot until the author withdraws it;
a later author transfer does not reassign historical submitted records silently.

Content edits to submitted activities require Return to Draft first, which
removes `submittedAt` and hides the activity from secretary review. The author
then edits and explicitly resubmits. Flutter continues to create compatible
private activities without the new fields. Its submission/withdrawal interface
has not been implemented: use the web submission workflow; Flutter content
updates to submitted entries are denied until withdrawn in the web app. Full
native review/submission parity remains pending, and Flutter files are unchanged.
No approval/rejection workflow or monthly immutable snapshot is introduced.

## Borang B

Collection: `borang_b_reports`. Ownership: `userId`.

- Flutter stores `month` as an ISO date string and identifies reports with a
  UUID; its lookup uses owner and the month's ISO date range.
- React currently stores numeric `month`, separate `year`, and a deterministic
  `{uid}_{year}_{MM}` document ID. It must find and reuse existing Flutter IDs
  before creating a report, rather than silently creating duplicates.
- Canonical name: `userName`; React currently uses `pastorName`.
- Canonical statistics include membership beginning/end and movements,
  `professionOfFaith`, `sabbathServices`, `prayerMeetings`, `bibleStudies`,
  visitations including prisons, `dedications`, literature distributions,
  `tithe`, and `offerings`.
- Canonical text: `otherActivities`, `challenges`, `remarks`.
- Status: `draft` or `submitted`. Flutter serializes creation, update, and
  submission dates as ISO strings. Existing React writes use server timestamps.

Implemented: `borangB.ts` and `borangBStorage.ts` normalize both month formats,
cover every canonical Flutter statistic, reuse existing UUID records, preserve
unknown fields through merge writes, and compare full revisions during updates.
New React records use deterministic IDs and conditional creation. Existing
Flutter records prevent automatic creation of another report for the same month;
already-duplicated months require explicit record selection. The root rules now
accept canonical Borang B data locally, and storage tests also pass against the
saved deployed rules snapshot. Distinct concepts such as sermons and Sabbath
services are not implicitly mapped.

Pending: coordinated first-time creation in Flutter and React, real signed-in
cross-client verification, and offline conflict handling. Statistics and A4 print
layouts follow Flutter; see `STATISTICS_PRINT_PARITY.md`.

## Financial reports and FAM

Collections: `financial_reports` and `fam_data`. Financial ownership:
`submittedBy`; access also follows the assigned church and mission.

- New collection reports use Flutter's timestamp month and numeric year. Existing
  numeric-month React records retain that representation during collection-only edits.
- Flutter stores `tithe`, `offerings`, `specialOfferings`, receipt-number
  ranges, and `customFinanceTypes`. React's combined-budget, mission-offering,
  local-offering, and singular `specialOffering` fields need explicit mapping
  and preservation; an aggregate offering must not be counted twice.
- Canonical status: `draft`, `submitted`, `approved`. React currently uses
  `verified` for approval.
- Canonical history: `editedBy`, `editorName`, timestamp `editedAt`, `action`,
  optional map `changes`. React currently uses different names and string changes.
- FAM links to the financial report through `reportId`; Flutter locates it by
  that field. Reuse existing FAM document IDs instead of assuming `fam_{reportId}`.
- FAM canonical fields include building, welfare, mission, education, youth,
  children, women, men, senior, and music funds, other income, maintenance,
  utilities, insurance, salaries, rent, supplies, transportation, communication,
  printing, equipment, other expenses, and notes.
- React's generic fund/expense arrays and opening/closing balances need an
  explicit model; they cannot replace named Flutter fields implicitly.

Read/print compatibility is implemented in `reportViews.ts` and
`reportDocuments.ts`: calendar-month timestamps, canonical offering totals,
custom finance labels, approved status/history, and FAM lookup by reportId.
Canonical Flutter financial records are previewable/printable. The web ledger
and My Ministry now use the same collection-only editor and aggregation policy.
New reports use Flutter timestamp months, canonical offerings/custom labels,
receipt ranges, actual-document lookup, conditional creation and revision-checked
updates. Numeric-month legacy reports edit their original offering breakdown and
retain their IDs, expense metadata, FAM links and all unedited fields. Existing
legacy admin approval remains supported; canonical approvals continue through
the existing mobile workflow. Approved reports remain read-only in this editor.

**Current user decision — 2026-11-29:** FAM bookkeeping is outside the web app's
scope. Web navigation, entry forms, summaries, CSV/Excel and collection PDFs no
longer expose FAM, operating expenses or opening/closing balances. Web collection
saves never query, create, update or delete `fam_data`, and do not change existing
`totalExpense`/`famId` metadata. Existing FAM records, historical formatting/storage
helpers and mobile records are preserved. The Flutter treasurer form also no
longer links to FAM; its dormant historical form/model are retained. There is no
migration or deletion.
The previously added standalone web FAM editor was removed from the interface.

## Current collection calculation policy — 2026-11-29

This supersedes the gaps in the historical audit below for the implemented
collection views; it does not establish production-record verification.

- Collection = tithe + offerings + special offerings + custom amounts, summed in
  cents. Borang B is a separate comparison source; expenses/FAM never contribute.
- Choose one report per church/year/month **before scope or visible filters**:
  approved/verified first, then submitted, then draft; within a status choose the
  latest updatedAt/createdAt and use document ID as a deterministic tie-breaker.
  Draft-only totals remain visible with an explicit provisional notice.
- Validate the chosen report against the available church/district/mission
  directory. Infer missing assignment fields only when that hierarchy is
  unambiguous. Conflicting or unavailable assignments are excluded with review
  notices; do not rewrite historical records or guess a moved church's history.
  With the same authorized records, collection reports follow one common policy
  across mission, district, church and the ledger, so filtered copies cannot
  restore an older duplicate that the mission total excluded.
- Monthly and district percentage differences both use the larger comparable
  amount. Both allow 1% at RM 10+ and RM 0.01 below RM 10. Cancelling tithe/offering
  field differences are still flagged explicitly. Special/custom amounts are
  excluded from Treasurer/Borang B reconciliation on both clients.
- React's unified ledger reuses `prepareFinancialReports`/`financialTotals` and
  the canonical/legacy collection-only writer instead of the older mixed FAM
  batch editor. Existing limited/cached/denied reads remain disclosed. Restricted
  leadership editor lookups use existing mission-and-church predicates; updates
  read the exact existing document, with no broader financial-read permission.
- Flutter's `collection_totals.dart` shares status preference, cent arithmetic,
  custom totals, validation and tolerance logic with its mission reporting and
  financial dashboard/all-report tabs. District sources combine allowed district
  and church queries before choosing reports; all filtering follows selection.
  This retains existing security boundaries; a denied source remains an error.
- No automatic tithe/remittance percentages, institutional fund splits or
  consolidated bank balances have been introduced.

Pending: inspect real stored assignments/duplicates, signed-in cross-client round
trips and a shared first-create/revision protocol with Flutter. Query permissions
still constrain which records can be discovered. No security rules were deployed.

## Finance calculation audit — 2026-11-29

Reviewed React's combined workspace aggregation/listeners, canonical readers and
FAM storage, the separate FinancialReportsPage summary, and Flutter's active
mission/district/church loaders and stream aggregation. Source/fixture review
only; actual stored records and deployed permissions were not inspected.

- All three React scopes independently sum `financial_reports`; no district or
  mission balance documents are added, and there is no automatic allocation of
  church income into district/mission shares. Tithe is an entered amount. The
  older ledger's “Tithe (10%)” fund name is a label, not a percentage formula.
- Collection = tithe + offerings + specialOfferings + customFinanceTypes amounts.
  Prefer canonical `offerings`; only if absent, sum combinedBudget,
  missionOffering and localChurchOffering. Prefer canonical specialOfferings over
  singular specialOffering. Recalculate totalIncome rather than trust its saved
  value. Workspace aggregation rounds component amounts to cents before summing.
- Mission includes matching mission reports. District prefers report.districtId,
  falling back to the church's district if absent, then an owned unassigned legacy
  report can fall back to the owner's assigned district. Church requires the
  exact report.churchId. Data access and retrieval can make any total partial.
- Monthly figures use only the selected month/year; YTD is January through that
  month in the selected year. Timestamp months are read in Asia/Kuala_Lumpur.
- Draft, submitted and approved/verified reports are all included. Duplicates
  use latest updatedAt, then createdAt, with a stable ID tie-breaker; there is no
  approval-status preference. Keys are church/year/month for finance and
  user/year/month for Borang B. Query overlaps are also merged by document ID.
- Borang B is a comparison source, never an extra contribution to collection.
  Comparable total is tithe + offerings on both sides, excluding special/custom.
  Difference = Treasurer - Borang B. Monthly indicator percentage divides the
  absolute difference by Borang B; district percentage divides by the larger
  comparable total. District flags exceed 1% at RM 10+ or RM 0.01 below RM 10;
  cancelling tithe/offering differences above RM 0.01 are field mismatches.
  Therefore a monthly DIFF can coexist with a district Match within tolerance.
- Canonical FAM income/expenses/net are separate from collection; net is FAM
  income minus FAM expenses. There is no consolidated FAM/net/balance rollup in
  the combined mission/district/church dashboard. The older array-based ledger
  additionally calculates closingBalance = openingBalance + funds - expenses.

Reproduced with invented records using actual readers and aggregation functions:

| Fixture | Mission monthly | District 1 | District 2 | Church A | Mission YTD |
| --- | --- | --- | --- | --- | --- |
| Consistent assignments; Nov A=128, B=240, C=360; Jan A=120 | 728 | 368 | 360 | 128 | 848 |

Confirmed gaps, **not fixed by this calculation audit**:

1. Scope filtering precedes duplicate selection. Two copies for the same church
   and November, old in District 1=120 and latest in District 2=240, produce
   Mission=240 but separate District views=120+240. A single report with a district
   conflicting with its church is also attributed inconsistently between views.
   Define authoritative assignment/history policy before changing calculations.
2. The older FinancialReportsPage sums filtered rows without the workspace's
   church/month deduplication. The same conflicting-copy fixture totals 360 in
   its raw summary versus 240 in the combined workspace.
3. Canonical FAM saves update only fam_data. The older financial summary reads
   parent financial_reports.totalExpense (missing becomes zero), so it can omit
   FAM expenses or retain a stale expense value. It must not be presented as a
   consolidated balance without a compatible expense reader/rollup.
4. Flutter's mission/district services and all YTD dashboard loops omit custom
   finance amounts, while React includes them. Flutter's initial church monthly
   `totalFinancial` includes custom amounts, but its stream cache later excludes
   them. Flutter's monthly headline comparison includes special offerings, unlike
   its district reconciliation and React's comparable-total calculation.
5. Draft inclusion and latest-record selection can let a later draft replace an
   approved duplicate. This is current behavior, not an approved-only report.
   Exact-field queries can also omit legacy mission aliases despite alias-aware
   in-memory filtering; successful queries alone do not verify record completeness.

Validation: existing mission reporting unit tests pass 9/9; normal and conflicting
assignment fixtures executed directly and produced the figures above. No app code,
financial policy, rules, production data or Flutter files changed in this audit.

## Quarterly department reports

**New Flutter working-tree contract (reviewed 2026-11-27):** department reports
now use `department_report_templates` and quarterly `templateId`,
`departmentKey`, `departmentName`, `values` (typed scalars/repeating groups), and
Timestamp dates. The model no longer stores a draft/submitted status. React
now implements this contract, including a form builder, response/summary views,
labelled exports and PDF printing. See `DEPARTMENT_FORMS_UI.md`. The nested-field notes below describe the
previous Flutter model only. See `DEPARTMENT_REPORT_COMPARISON.md` for migration,
overwrite, template-history and permission gaps before extending either writer.


Previous model (retained for legacy readers), collection
`quarterly_department_reports`:

- Previous document ID:
  `{churchId}_{year}_Q{quarter}_{department.name}`.
- Flutter department names: `kanakKanak`, `penatalayanan`.
  React's `kanak_kanak` must be normalized to `kanakKanak` for writes and IDs.
- Canonical children's data is nested under `kanakKanakData` with age groups
  0–2, 3–5, 6–9, 10–12, and 13–14, separate SDA/non-SDA APTA families,
  KID enrolment, and family worship. React's current age groups cannot be
  converted losslessly; preserve older data and request corrected input.
- Canonical stewardship data is nested under `penatalayananData`: three monthly
  entries (`titheAmount`, `titheGivers`, `offeringAmount`, `systematicGivers`),
  `employedPermanent`, `selfEmployed`, `unemployed`, `sermonsDelivered`,
  `seminarsHosted`, and `familyVisitations`.
- React's `sspm` and `wanita` departments are extensions. Flutter must explicitly
  recognize or exclude unsupported department records; the previous parser
  defaulted unknown departments to children's ministry. The new dynamic parser
  uses departmentKey instead, so any matching published template can be supported.

Read/print adapters now recognize `kanakKanak` and preserve its exact nested age
groups, as well as stewardship monthly amounts/giver counts and employment/activity
fields. The new template/value writer maps equivalent legacy field IDs, discovers
existing records by church/period/key and preserves their actual IDs and unknown
answers. Nonmatching old React age bands remain visible earlier answers and are
not silently converted. React snapshots templates and protects stale edits;
Flutter migration/overwrite/snapshot behavior still requires coordination.

## Remaining collections and verification

Appointments, tasks, events, resources, staff, hierarchy, and ministry teams
need their full compatibility review. Flutter ministry teams currently live in
SharedPreferences; React uses `ministry_team`. Appearance preferences and
Flutter mileage reimbursement rates are currently device-local.

Before release, validate stored records, existing aliases, and IDs. For financial
and submitted reports, compare the loaded revision with the current server
revision in a transaction, reject stale saves, and ask the user to reload.
This conflict policy is selected but not yet implemented. No automatic financial
merge or production migration is authorized by this document.

## Concurrent Flutter work

During implementation, separate uncommitted Flutter changes added Google sign-in,
mission selection, and an `isApproved` account flag. React reads that flag and
writes it alongside access updates; the backend also denies access when it is
false. Those Flutter changes were preserved. Reinspect them before extending the
contract or replacing Flutter's modified security rules.

## Local checks

Use Node compatible with Vite 8, npm, Java, and Firebase CLI (verified with CLI
15.8.0). `package-lock.json` is the authoritative React lockfile.

```sh
npm ci
npm run lint
npm run build
npm test
npm run test:rules
```

The security tests use only `demo-pastorpro-sync` and require a local emulator.
Never point those fixtures at the production project. The checked-in index file
contains the new mission-scoped audit/request queries, not a complete inventory
of all production indexes. Merge with the existing deployed index definitions
during release preparation.

## Admin compatibility additions (local, 2026-11-28)

- `mission_licenses/{missionId}`: Flutter plan/status/cycle, churchCountAtBilling,
  monthlyAmount, MYR, startDate/expiresAt Timestamps, notes, setupFee/setupFeePaid,
  billingEmail, updatedBy/updatedAt. Annual monthlyAmount is the actual annual
  charge; invoices never multiply it again. Unchanged original date Timestamps
  are retained. Super Admin writes only; own-mission or Union-scoped reads, with
  Union scope derived from the mission directory even when its missionId differs.
- `staff`: React writes fullName/name, position/role, missionId/mission,
  regionId/region and districtId/district aliases together, plus contacts,
  department, notes, status, isActive and ownership metadata. Unknown original
  fields survive merge; edits use a transaction revision comparison.
- `churches`: creators write document id, userId, name/churchName, elderName,
  elderEmail, elderPhone and classification status in addition to hierarchy,
  members and active state. Existing ownership and extensions survive edits;
  district parent mission/region must match.
- `locationRequests`: readers accept requestedBy/userId, requestedByName/userName,
  name/churchName and note/notes. Typed region/district and legacy church requests
  resolve atomically into a directory document whose ID is the request ID and
  whose originRequestId links back. Approval records targetId, resolvedBy,
  reviewedBy, resolvedAt and updatedAt. Rules require the matching target through
  getAfter; a status-only approval is rejected. Legacy pending requests missing
  missionId need explicit reconciliation before approval.
- `globalEvents`: dual dateTime Timestamp and startDate/endDate, department/
  category and notes/description. Existing unknown fields survive. Missionless
  legacy events need explicit authorized mission selection before editing.
- `resources`: readers prefer Flutter name/fileUrl/uploadedAt; editors synchronize
  title/url/createdAt aliases and retain fileName/fileSize/uploaderName/tags,
  creator and upload Timestamp. Only http/https links are opened.
- Departments: combine top-level `departments` and
  `missions/{missionId}/departments`; retain source document path and raw source.
  New entries use mission subcollections. formUrl/resourceUrl aliases, icon,
  integer ARGB color and active state round-trip. No automatic migration/dedupe.
- `settings/emailDomains`: prefer Flutter domains (including an intentional empty
  list), fallback allowedDomains; explicit saves synchronize both arrays.
- `admin_activity`: write compatible title/subtitle/type alongside React
  action/summary/targetType; readers accept both. Mission scope remains required.

New editor merges use transactions to reject stale original snapshots. This is a
React-side concurrency safeguard; Flutter's independently changing writers still
require coordination. Root rules and the new administrator account-cleanup
callable are source changes only and require a reviewed deployment. No live data
contract verification or production migration was performed.


## District pastor parity additions (local, 2026-11-29)

The user authorized fixing the district-pastor access comparison gaps. Existing
Flutter field names and assignments remain the baseline. No deployment or live
record migration was performed.

- React church details display address/status, membership and elder contacts,
  with telephone/email links. Assigned district pastors can update only name/
  churchName, address, elderName/elderEmail/elderPhone, status, memberCount and
  updatedAt. Name aliases are synchronized. Updates merge against the exact
  source revision and reject stale edits; historical unknown fields, nullable
  dates, ownership, treasurer and hierarchy assignments are preserved. The new
  local rules require an active approved authoritative pastor role, matching
  mission/district and server update time. Creation/deletion and hierarchy moves
  are not granted to pastors.
- Official staff directory scope defaults to the selected district, with an
  explicit mission-wide read option for assigned pastors, matching Flutter My
  Ministry's mission staff stream. Reads use the existing mission query; no new
  read-rule grants were introduced. This does not grant official staff edits
  or change the separate personal ministry_team feature.
- The shared React financial-submission capability now includes district pastors;
  sidebar/overview no longer need role-specific exceptions. Scoped reporting and
  backend rules still determine which church reports can actually be written.
- Numeric legacy finance updates now have a district-pastor branch in local rules,
  requiring matching parent-church district/mission and preserving report identity,
  assignment, submitter, expenses and historical FAM links. Only collection values,
  totalIncome, notes, history, draft/submitted status and server updatedAt may
  change. Canonical and numeric approved reports remain read-only for pastors;
  approval authority is not extended. Existing admin legacy approval is retained.
- Flutter staff/district mutation controls that exceed its local backend rights
  are not implemented as React permissions. Flutter financial approval and legacy
  metadata-derived roles remain unresolved policy/account reconciliation items.

Rules updates require a separately authorized release before these writes become
available against production. Live assignment/schema and cross-client verification
remain pending in the synchronization tracker.


## Cloud resource links (local, 2026-11-29)

The user requested a link-only Mission Resources library: admins publish Google
Drive/OneDrive folders, individual online documents, videos or other hosted links.
All content must already be hosted online; PastorPro stores metadata and sharing
URLs without uploading files, mounting cloud accounts, indexing folders or
changing provider sharing permissions.

- Retain Flutter resources name/fileUrl/uploadedAt, category enum, fileName,
  fileSize, uploader identity and tags. Continue synchronizing React aliases
  title/url/createdAt; edits retain unknown fields and reject stale revisions.
- Add optional linkType metadata (folder/document/video/link). A folder stores
  category=other plus linkType=folder so Flutter's existing enum remains valid;
  Flutter can open the same fileUrl and preserves additive metadata in updates.
  Existing records without linkType retain their category and remain readable.
- Infer provider labels from the URL hostname. Preserve path, query and sharing
  tokens; never fetch contents or store OAuth credentials. Resource actions open
  the provider in a new tab. The host's authentication/sharing still applies.
- Validate HTTP(S) sharing URLs, rejecting local file/data/javascript/blob links
  and URLs containing credentials. Increase the local resource URL limit from
  500 to 2,048 characters for long cloud sharing links; validate optional linkType
  in local rules. Existing mission-scoped admin/editor writes and read access
  stay intact; no read permissions are expanded.
- New links use an exists:false conditional commit with server timestamps;
  mission admins cannot read missing resource documents to start a transaction.
  Reuse the chosen ID on retries to avoid overwriting/duplicating a saved link.
  Existing link edits retain transactional source-revision comparison. No local
  file upload or deletion of provider-hosted content is implemented.

Production rule deployment and live cross-client checks remain separate work.


## User directory query compatibility — 2026-11-29

Read-only Firebase Rules API inspection confirmed the deployed Firestore release
updated 2026-11-28T09:48:57.533234Z uses resource.data.mission == userMissionId()
for mission-admin user lists. Ruleset:
projects/pastor-report-e4c52/rulesets/ed93f709-f549-4c61-9957-d2c27dccceee.
The React user directory and approval queue queried only missionId, explaining
a reproducible permission denial under those deployed rules. Inspection changed
no release, rules, account or document. The inspected source was retained only
as a temporary local test input; existing saved compatibility rules were preserved.

Both React screens now use one directory listener. Active approved global admins
keep their authorized all-user query; mission admins query mission and missionId
separately using the same normalized assignment value. Merge/deduplicate only
server-authorized results after both queries settle. A permission denial on an
unsupported schema is tolerated only if the other scoped query is authorized.
Never fall back to an unfiltered collection or rely on display-role/admin flags.
Canonical and Flutter-only records remain discoverable when permitted by the
active rules. Records whose normalized mission disagrees with the viewer's scope
are omitted; conflicting assignments are not repaired or guessed.

Do not emit initial cached snapshots before authorization. Clear directory state
on scope/account changes or terminal errors, and fail closed if an authorized
subscription loses permission. Stop both listeners on unmount. These client
changes do not change backend role grants or make documents readable that active
rules deny. Account approval/missing/conflicting assignment repair remains
separate authorized work. Remove the old product error's advice to set isAdmin
or deploy all repository rules; neither is a remedy for this query mismatch.


## Borang B total submitted print summary — 2026-11-29

This is a read-only derived document from already authorized, filtered reports.
It adds no stored fields and does not change the Flutter/React report contract.
Only submitted records are included, each document ID once. All canonical numeric
fields use BORANG_B_SECTIONS; text fields stay attributed to their individual
forms. Legacy additional activities remain separate from canonical statistics.
Money totals use per-form cent rounding, consistent with saved collection values.
Beginning/end membership are explicitly snapshot sums, not unique members across
months. Multiple submitted documents for the same pastor/month are retained and
flagged for review rather than silently resolving historical duplicates. Existing
report readers, permissions, individual PDFs and saved report content are unchanged.


Monthly/yearly clarification: Full Borang B Summary now has its own explicit
period/year/month/district selection and includes all authorized submitted forms
in that selection. Report-list search/status and tracker compliance filters do
not narrow this full-period report. All shared numeric fields (including zeros)
and all three written fields are printed; blank written answers say Not recorded.
Yearly output includes annual field totals and 12 monthly submission/collection
rows. Source forms include readable church names where available. This supersedes
the initial coupling to report-browser filters; all snapshot/duplicate disclosures
and read-only storage/permission boundaries above remain in force.


## Web-first church ledger contract v2 (Spark) — 2026-11-29

The user chose to retain Firebase Spark. The Functions v1 prototype was never
published and is not exported. No billing upgrade, migration, release switch or
new callable is required. Existing unrelated account services remain separate.

Mission contributions include only submitted district-pastor Borang B. Ledger
receipts, remittances and historical financial_reports never feed this total.
Historical financial records remain intact and read-only in the web interface.

The Spark adapter uses online Firestore transactions under churches/{churchId}:
ledger_entries, ledger_drafts, ledger_periods, ledger_events and ledger_meta/control.
SchemaVersion is 2, monetary values are integer MYR cents, business dates use
YYYY-MM-DD, and audit times are server timestamps. Each immutable posting journal is its own audit record with an exact five-account delta (cash, bank, tithe, offerings, other), a receipt breakdown,
kind/amount/category/reference, cloud receipt URL and attribution. Debit/credit
journal lines are derived from the validated delta: positive assets debit, positive
funds credit. Asset changes equal fund changes. Ordinary expenses cannot use tithe;
remittances and corrections can. Transfers/openings do not create collection income.

Rules validate the entry, updated balance/control revision, period account delta atomically using getAfter. Current asset/fund balances cannot
be negative. Idempotency uses immutable operation IDs and exact request signatures;
old operations cannot be replayed through isolated control/period writes. Separate
immutable ledger_events audit submit/review/return transitions. Posted
financial fields cannot change or be deleted. A reversal must exactly negate its
original and atomically add only reversedBy/reversedAt correction metadata to that
original; one original cannot be reversed twice. Draft revision checks prevent
stale saves/posts; posting removes its selected draft atomically.

Periods are open/submitted/returned/reviewed. Submission locks posting. District
pastors review consecutive months, including explicit zero-activity months.
Review validates month closing balances against the prior reviewed month. Return
requires a reason. Reopening reviewed months proceeds from the most recently
reviewed month backwards. Alternatively corrections can be posted as dated
reversals/replacements in a current open month. Dates within open months can arrive
out of order: validation protects balances in posting order and reviewed month
closings, rather than claiming to prohibit every temporary historical daily deficit.
Opening entries precede ordinary postings; additional opening journals then require
the original month to have been returned, with a correction reason. Reversals
follow the ordinary open/returned period rules.

Approved exact stored userRole and protected mission/church/district assignments
control access. Explicit directory owners override conflicting profile claims;
missing owner links may use the approved profile assignment. Treasurer posts only
for assigned churches; district pastor views/reviews only assigned churches.
Admin/Super Admin has read-only support access. Mission Admin has no new detailed
ledger access. Existing display labels are not new ledger authority. The focused
production policy protects approved profiles against self role/scope changes and
removes treasurer Borang B and historical financial write access.

borang_contribution_verifications/{reportId} is a rules-validated source snapshot,
not a client-asserted role flag. Rules read the actual submitted Borang parent,
approved active district-pastor author and district/mission assignment; verification
must match exact source contribution fields. Scoped leadership/pastors can request
verification without gaining directory access to the author's private user record.
Unchanged verified history survives later reassignment/deactivation; changed source
fields require re-verification. Invalid/unverifiable forms have notices; duplicate
verified pastor/month groups are excluded. Source financial forms are not rewritten.

Full-history reporting refuses more than 5,000 posted entries per church or 5,000
Borang forms in a reporting scope, pending archiving. Monthly/quarterly/yearly
reports export PDF/CSV/Excel. All receipt documents are hosted externally with
provider sharing permissions; no physical upload or donor data is introduced.
Firestore read/write quotas still apply on Spark. Existing mission-license policy
blocks new postings for expired/cancelled missions; reading, review and reversal
corrections remain available. No license document means unaffected.

Flutter's parallel church_ledger_entries implementation remains unpublished and
unmodified. Its timestamp/floating-currency/mutable debit-credit model and
financial_reports synchronization differ from this web contract. No native parity
or implicit schema migration is claimed.

Production baseline refreshed to ruleset 55fdc0a6-f566-4d6d-993f-1ad2d878465e
(2026-11-29T07:38:50Z). Preserve its licensing, native ledger and other policies.
Account-cleanup extensions remain source-only: Spark cannot deploy new Functions.
No newly deployed account-deletion behavior is claimed for this release.

## Church Ledger page repointed onto Flutter's church_ledger_entries — 2026-11-29

User decision: show a transaction added in Flutter in React and let React add to
the same record. The user chose to repoint the existing "Church Ledger" page onto
Flutter's actual `church_ledger_entries`/`financial_reports` contract described
above, rather than keep the schemaVersion-2 contract as the only active ledger UI.
The schemaVersion-2 code and rules (`src/lib/sparkLedger.ts`'s ledger path,
`churches/{id}/ledger_entries`/`ledger_meta`/`ledger_periods`/`ledger_events`/
`ledger_drafts`, `firebase/church-ledger/*`) are preserved, unwired from any page,
and benched pending a separate explicit decision. Mission Contributions
(`sparkContributions`, Borang-B-only) is unrelated and unchanged.

New module `src/lib/churchLedgerEntries.ts` reads/writes `church_ledger_entries`
and recomputes the matching `financial_reports` doc exactly as
`ledger_financial_report_sync.dart` does: plain mutable entries, double RM
amounts (not cents), `credit`/`debit` type, the fixed nine-category enum, no
cash/bank account dimension (not part of this shared schema), and the same
`${churchId}_${year}_${month}` (unpadded) report id. `customFinanceTypes` uses
Flutter's own `name` key. The entry write and the financial_reports sync are two
separate operations, not a batch — batching them made every treasurer post fail
outright, because the deployed rules let a treasurer write
`church_ledger_entries` but never `financial_reports` directly (its create/update
rules explicitly exclude the `churchTreasurer` role everywhere). The sync is
best-effort and swallows a permission failure, exactly mirroring Flutter's own
try/catch around the same sync; the primary entry write never depends on it.

Two production rules bugs discovered and fixed locally (not deployed) in this
pass, affecting both `firestore.rules` and `firebase/church-ledger/firestore.rules`:

- `monthIsFinalized(churchId, date)`'s `date.year`/`date.month` timestamp
  property access evaluates to a type error in this ruleset's evaluator
  ("Received: [timestamp] Expected: [map,path]") for any timestamp, including
  `request.time` — confirmed by direct probing, not specific to client-supplied
  values. This unconditionally denied every non-admin `church_ledger_entries`
  write whenever the referenced church exists (i.e. always in practice), for
  both Flutter and any React client, regardless of finalized status. Fixed with
  a `civilYearMonth(ts)` helper using `.toMillis()` plus Howard Hinnant's
  `civil_from_days` algorithm (verified against leap years, 1900/2000/2024, and
  month/year boundaries) in place of the broken property accessors.
- The `financial_reports` canonical create/update rules require
  `incoming().createdAt == request.time` (create) and
  `incoming().updatedAt == request.time` (both), and
  `notes`/`receiptNumberFrom`/`receiptNumberTo` as non-null strings and
  `editedBy == request.auth.uid` — stricter than Flutter's own nullable model
  fields and client-clock timestamps. The new sync writer and
  `finalizeLedgerMonth`/`unlockLedgerMonth` use `serverTimestamp()` and
  non-null string defaults to satisfy this; Flutter's own writer, if it is ever
  exercised as a non-admin role, would need the same adjustment to succeed
  against these rules.

Remaining, explicitly out of scope for this pass:

- No cash/bank account balance tracking in this shared schema — a real
  capability loss versus the schemaVersion-2 contract, accepted by the user's
  decision.
- React's "Church Ledger" page now exposes a delete action; Flutter's own UI
  still has none (its service method has zero call sites), though the rules
  already permit owner/admin delete. Net-new capability, not a contract change.
- Finalize/Unlock in the new UI only reliably works for admin/mission-admin
  today, since a plain `churchTreasurer`-role account cannot write
  `financial_reports` at all under the current rules (confirmed above); a
  treasurer-triggered finalize/unlock is rejected with a clear error rather than
  silently mis-behaving.
- The pre-existing, unrelated `label`-vs-`name` `customFinanceTypes` key
  mismatch in `financialStorage.ts`'s manual canonical editor, and the
  `financial_reports.status` split between this feature's `'submitted'`-is-locked
  convention and the manual editor's separate `'verified'` convention, are both
  pre-existing and untouched here.

New tests: `tests/unit/churchLedgerEntries.test.ts` (8 unit, including the fixed
float-drift bug in category totals) and `tests/churchLedgerEntries.rules.test.ts`
(7 emulator tests against root `firestore.rules`, added to `npm run test:rules`).
Full verification: 78/78 root rules tests, 11/11 Spark-ledger-config rules tests,
5/6 Borang compatibility tests (1 pre-existing unrelated skip), 63/63 unit tests,
TypeScript and production build all pass. No production Firestore access,
migration, rules deployment, or Flutter changes were made.
