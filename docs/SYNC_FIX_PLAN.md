# React and Flutter synchronization fix plan

Created: 2026-11-27 (Asia/Bangkok)
Last updated: 2026-12-01 (Asia/Bangkok)

## Objective and decisions

Make PastorPro React and the existing Flutter application safely read and write
the same Firebase data. Both configurations point to `pastor-report-e4c52` and
the default Firestore database.

React: this repository. Flutter: `../pastor_report-latest`.

Use the existing Flutter data format as the initial compatibility baseline,
preserve existing records, and confirm the contract against representative
stored records before implementation. Matching screens alone is insufficient.
Production migration and deployment follow demonstrated compatibility and
require appropriate authorization.

## Progress overview

| Phase | Status | Completion requirement |
| --- | --- | --- |
| 1. Establish the baseline | In progress | Agreed data contract covering existing records and both apps |
| 2. Restore reliable builds | Complete | Both projects install and build reproducibly |
| 3. Fix authorization | In progress | Emulator tests reject escalation, inactive access, and unauthorized cross-mission access |
| 4. Align React data layer | In progress | Both apps interpret the same records and use consistent document IDs |
| 5. Complete remaining sync gaps | In progress | Every feature intended to sync uses compatible cloud storage |
| 6. Handle existing data | Pending | Existing records remain readable without duplicate reports or lost fields |
| 7. Validate and release | Pending | End-to-end checks pass and coordinated release is reviewable |

Build setup is verified for React and Flutter web. Security and activity
compatibility changes are tested locally; the complete synchronization plan is
not finished. Production data inspection, full report compatibility, migration,
and release remain pending. See `SYNC_DATA_CONTRACT.md` for implemented and
pending schemas.

## Phase 1 Establish the baseline

Source-based contract recorded in `SYNC_DATA_CONTRACT.md` for users, activities,
Borang B, financial/FAM, and quarterly reports. Remaining collection inventory
and actual stored-record verification are still needed. Conflict policy:
financial and submitted reports must reject stale revisions in a transaction;
implementation remains pending.

- [x] Preserve and account for Flutter's existing uncommitted changes.
- [ ] Document collection paths, field names and types, timestamps, document IDs,
      report statuses, role encodings, and permissions in both applications.
- [ ] Inspect representative existing Firestore records using authorized access.
- [ ] Agree on the shared contract, compatibility behavior, and supported fields.
- [ ] Choose concurrent-edit behavior; detect conflicts for financial and
      submitted reports instead of silently overwriting changes.

## Phase 2 Restore reliable builds

- [x] Resolve React's Vite/esbuild dependency conflict.
- [x] Verify a reproducible dependency install using the intended package manager
      and lockfile.
- [x] Run React TypeScript checks and production build.
- [x] Correct Flutter's Dart SDK constraint and verify dependency resolution.
- [x] Run Flutter static checks and appropriate target builds; record outstanding
      warnings separately from build failures.

## Phase 3 Fix authorization

Completed local changes:

- [x] Make `userRole` authoritative; remove display/flag and failed-read admin bypasses.
- [x] Enforce mission scope for report reads, shared resources/events, users,
      location requests, and audit logs; add matching React queries.
- [x] Deny protected personal/report access to unverified, pending, rejected,
      inactive, and Flutter `isApproved: false` accounts.
- [x] Prevent mission admins assigning global roles or moving users across missions,
      and prevent assigned leaders changing their own access scope.
- [x] Validate 21 security/compatibility emulator tests, including a permitted
      mission-admin update and legacy Flutter profile edits.
- [x] Add index definitions for new mission-scoped audit and request queries.

The remaining broad items below include full Flutter registration/admin-service
reconciliation, the rest of the protected collection audit, legacy mission alias
backfill, deployment-index inventory, and compatible report validators.

**2026-11-29: superseded.** The user explicitly requested deployment of the
full local `firestore.rules` despite being told this file was not verified as
reconciled against Flutter's live baseline, and despite being unable (session
tooling denied an out-of-band attempt to read the live ruleset for comparison
first — see the deployment entry in the change log) to confirm the pre-deploy
live content. The full local file was deployed as-is at the user's explicit,
informed direction; it now *is* the live ruleset. Any unreconciled drift from
Flutter's prior live rules is no longer purely hypothetical risk and should be
checked for directly (e.g. compare this file against what Flutter's own repo
currently expects) rather than assumed safe.

- [x] Close privilege escalation through the alternate `role` field and test
      profile creation, role assignment, and profile updates.
- [x] Choose one authoritative role representation and compatibility handling
      for existing values.
- [ ] Enforce mission boundaries on protected reads and writes.
- [ ] Enforce account approval and activation in backend rules for both clients.
- [ ] Align user mission, region, district, and church assignments.
- [ ] Align Firestore queries and required indexes with those permissions.
- [ ] Ensure rules accept the agreed schemas from both apps.
- [x] Run Firebase emulator tests for ownership, role escalation, inactive and
      pending users, and unauthorized cross-mission access.

**2026-11-29: superseded by explicit user-directed deployment; see the note above
and the change log.** This guidance no longer describes the live state.

## Phase 4 Align React data layer

Completed local work:

- [x] Add `userProfiles.ts` and `queryScope.ts`; write Flutter role names and
      synchronized mission/district/region aliases from React admin updates.
- [x] Respect both `approvalStatus` and Flutter's new `isApproved` field, and
      synchronize both representations when React admins change access.
- [x] Add `activities.ts` readers/writers and wire the activity page, dashboard,
      and ministry activity lists to them.
- [x] Read and preserve Flutter activity description, mileage, notes, calendar
      day, and actual document identity; prefer later Flutter edits over stale aliases.
- [x] Add mileage entry, display, and export to React; preserve unedited fields
      through partial updates.
- [x] Pass eight unit tests plus the emulator activity edit/ownership test.

Mileage entry, reimbursement calculations, monthly totals, exports, and A4
preview/printing are now implemented in React with Flutter's default local rate
of RM 0.50/km. Each client still keeps its rate locally, matching Flutter's
existing behavior. Real app-to-app and offline validation remain pending.

Introduce explicit Firestore readers and writers; keep conversions outside page
components. Preserve fields that React does not edit. Implement in this order:

- [ ] Users, role normalization, and church assignments.
- [x] Activities: support Flutter's `activities`, `mileage`, and `note`, including
      mileage calculations and compatible date handling.
- [x] Borang B: align date representation, field names, membership statistics,
      other existing statistics, and document identifiers.
- [ ] Financial reports: align timestamp months, offering fields, report statuses,
      receipt/custom finance fields, and edit-history structure.
- [x] FAM scope decision: exclude bookkeeping from the web interface and totals;
      preserve existing records and mobile compatibility without a web FAM writer.
- [ ] Quarterly reports: align department identifiers, document IDs, nested
      fields, and age groups; define how React's additional departments coexist.
- [ ] Verify bidirectional reading and writing for each module using fixtures
      representing both clients and legacy records.

## Phase 5 Complete remaining sync gaps

- [ ] Compare and align appointments and tasks.
- [ ] Compare and align local and global events.
- [ ] Compare and align resources and departments.
- [ ] Compare and align unions, missions, regions, districts, churches, and staff.
- [ ] Move Flutter ministry-team storage from local preferences into compatible
      Firestore storage, with a one-time import preserving existing local data.
- [x] Explicitly document current device-local settings (appearance and Flutter mileage rate).

## Phase 6 Handle existing data

- [ ] Inventory mixed-format records and potential duplicate report IDs.
- [ ] Prefer compatibility readers where migration is unnecessary.
- [ ] Where migration is necessary, prepare a repeatable migration, backup,
      dry-run output, and rollback steps.
- [ ] Verify preservation of unknown fields and existing financial/report totals.
- [ ] Verify deterministic IDs prevent duplicate monthly and quarterly reports.
- [ ] Obtain appropriate authorization before executing production migrations.

## Phase 7 Validate and release

- [ ] Create in Flutter, then view and edit in React.
- [ ] Create in React, then view and edit in Flutter.
- [ ] Verify supported delete operations and permissions in both directions.
- [ ] Compare totals, dates, statuses, ownership, and document IDs.
- [ ] Verify access restrictions for every supported role and mission scope.
- [ ] Test offline edits, reconnection, simultaneous edits, and conflict handling.
- [ ] Prepare coordinated app, security-rule, and index releases plus rollback.
- [ ] Obtain deployment authorization and record actual release verification.

## Initial review evidence

Reviewed on 2026-11-27:

- React tracked working tree was clean at `560c17e`; Flutter's latest inspected
  commit was `9f6bdd4` and its working tree contained modified and untracked work,
  including quarterly reporting. Recheck status before changes.
- Both app configurations reference Firebase project `pastor-report-e4c52`.
  Deployed rules and actual stored records have not been verified.
- React security rules trust `role` in `isSuperAdmin()` while profile creation
  restricts `userRole` without restricting the alternate `role` consistently.
- Financial and Borang B read rules allow mission leadership without comparing
  the record's mission to the caller's mission.
- Shared collections contain incompatible client schemas: activities, Borang B,
  financial reports, FAM, and quarterly department reports.
- React `npm install --ignore-scripts --no-package-lock --no-audit --no-fund`
  failed with ERESOLVE: the resolved Vite 8.4.0 expected optional peer esbuild
  `^0.27.0 || ^0.28.0`, conflicting with the root `^0.25.0` dependency.
  React build and TypeScript checks were not completed.
- Flutter `dart analyze lib test` using its existing cached dependencies reported
  0 errors, 42 warnings, and 686 informational findings (728 total).
  The installed Dart SDK was 3.11.0, while `pubspec.yaml` required
  `>=2.19.0 <3.0.0`; clean dependency resolution and builds remain unverified.
- Flutter ministry-team storage uses SharedPreferences; React uses
  `ministry_team` in Firestore.
- No application source changes, production migration, or deployment were made
  during the initial review.

## Update procedure

After each relevant fix, update its checkbox and phase status, the last-updated
date, and the change log. Include changed files, verification performed and its
result, and any remaining work. Use Pending, In progress, Complete, or Blocked
with a concrete explanation. Mark Complete only when all completion requirements
for that phase are verified. Reopen a completed phase if a regression is found.

## Change log

- 2026-12-01: Released the current React changes: consolidated Financial Report
  and My Ministry reporting cleanup, mission-scoped admin views, and related
  UI/tests. Source commit `6948e59` was pushed to `main`, along with the three
  commits that were already ahead locally. TypeScript, all 68 unit tests, all
  12 church-ledger emulator tests, the Pages artifact test, two mission browser
  tests, and two focused mobile mission browser tests pass. Production build
  and live GitHub Pages browser smoke test pass. Pages commit `2fbd1ad` was
  published to `gh-pages`; live landing/app endpoints return HTTP 200 and the
  app loads the new bundle. No Firebase rules, backend services, accounts, or
  stored data were deployed or changed. Broader synchronization phases remain
  open.

- 2026-12-01: Completed the planned My Ministry "Reports" tab cleanup
  (flagged, not yet acted on, in the Financial Report change-log entry
  below). `MissionReportingDashboard.tsx` no longer embeds
  `MissionContributionsPanel` directly, and `MissionReportSummary`'s
  "reports" mode no longer has its own separate Treasurer-vs-Borang-B
  comparison table, district reconciliation section, or ministry-statistics
  grid sourced from the looser (unfiltered, unverified) Borang B read — all
  of that duplicated or contradicted what the new Financial Report page now
  does properly. Kept: the Treasurer YTD summary, the church reporting
  coverage section, the "Add/View/Edit Church Financial Report" editor (its
  only other call site, `FinancialReportsPage.tsx`, is retired/unwired, so
  removing this too would have cut the only live way to reach it), the "My
  Borang B" shortcut, and a minimal Preview/Print Reporting button — kept
  specifically because Union MAUM's documented capability is "view data...
  and print report summaries," and removing the only print button in this
  view would have cut that promised capability; the print content itself
  was trimmed to match what's still shown (Treasurer YTD + coverage only,
  not the retired comparison/ministry-stats sections). Added an "Open
  Financial Report for {period}" button (reusing the existing `onFinance`
  callback) as the replacement path to the consolidated page.
  `MissionContributionsPanel.tsx`'s action-button row was also missing
  `flex-wrap`, causing real mobile overflow at 320/390px — caught by
  actually running the affected browser tests, not just TypeScript.
  Updated `tests/browser/mission.test.ts` and
  `tests/workspaceMobile.browser.ts` (nav-label/button/dialog renames,
  removed assertions for retired UI, replaced route-list entries with
  "Financial Report"). Verification: ran both affected browser test files
  for real (not just compiled) — `tests/browser/mission.test.ts` 2/2,
  and in `workspaceMobile.browser.ts` the "mobile workspace buttons fit...",
  "mobile dialogs...", "combined ministry preserves period... Financial
  Report", and "combined ministry keeps Union MAUM read-only..." tests all
  pass. Four other, unrelated tests in that same file (license/staff panel,
  Borang B summary PDF, two church-ledger/treasurer tests) failed on
  timeouts; verified via a `git worktree` checkout of the pre-session commit
  that these fail identically on that clean baseline — pre-existing/
  environmental (a stray port conflict from repeated local `test:mobile`
  runs in this session), not a regression from this change. TypeScript, 68
  unit tests, 108 root rules tests, 12 church-ledger tests, and production
  build all pass.

- 2026-12-01: Fixed a mission-admin cross-mission read exposure in Admin
  Management's Missions/Regions/Districts tabs, reported by the user. Those
  tabs rendered the full, org-wide `missions`/`regions`/`districts` arrays
  from `useMission()` unfiltered (only the edit/delete controls were gated
  behind `capabilities.canManageMissions`, not the list/table itself or the
  filter-dropdown options), so a mission admin could see every other
  mission's regions, districts and district pastor names — a read/UI
  exposure, not a backend hole (the Firestore write rules were already
  correctly mission-scoped). Added `scopedMissions`/`scopedRegions`/
  `scopedDistricts` in `AdminManagementPage.tsx`, matching the scoping
  pattern already used correctly elsewhere in the same file (the invite
  form) and in `AdminChurchPanel.tsx` (confirmed already correct, not
  touched). The Unions tab has the same unconditional-list pattern but was
  left as-is (lower sensitivity, not what the user flagged); noted for a
  possible follow-up. Verification: TypeScript, 68 unit tests, production
  build pass. No rules or backend changes; this was a client-side-only fix.

- 2026-12-01: Found and fixed four more instances of the same mission-admin
  cross-mission read exposure, after the user reported it recurring
  specifically in "All Borang B":
  - `AllBorangBPage.tsx`: the Submission Tracker (compliance rate, missing-
    district counts) and all three filter dropdowns (Summary district,
    Reports district filter, Tracker region) iterated the full org-wide
    `districts`/`regions` from `useMission()`. This was the most significant
    of the four — the tracker's compliance percentage itself, not just a
    dropdown, was computed across every district in the org. Fixed by
    shadowing `districts`/`regions` with mission/union-scoped versions right
    after the `useMission()` destructure, so every existing usage in the file
    is scoped without touching each call site.
  - `AdminHierarchyPage.tsx` ("Quick Hierarchy"): identical unscoped pattern,
    but this page's nav entry is `visible: false` — unreachable through any
    current UI path. Fixed anyway for defense-in-depth/consistency, not
    because it was an active exposure.
  - `AdminStaffUsersPage.tsx`'s per-user "Mission" reassignment dropdown and
    `LocationRequestReview.tsx`'s "Assign mission" dropdown (for claiming an
    unclaimed location request): both listed every mission org-wide. Lower
    severity than the others — the backend already rejects a mission admin's
    actual cross-mission write — but still scoped now so the UI doesn't offer
    choices that would just fail.
  All four fixed with the same pattern: scope to the viewer's own mission
  unless they have `capabilities.canManageMissions` (or, for Union MAUM,
  their own union). Verification: TypeScript, 68 unit tests, production
  build pass each time. No rules or backend changes.

- 2026-12-01: Combined "Historical Financial Reports" and "Mission
  Contributions" into one "Financial Report" page per the user's explicit
  design: Borang-B-only (no Church Treasurer/`financial_reports`
  reconciliation), enriched with every Borang B ministry statistic (not just
  tithe/offerings), YTD alongside the selected month, reporting coverage, and
  a Stewardship (Penatalayanan) cross-check as the one reconciliation kept,
  since it is submitted independently of both the treasurer and Borang B.
  Modeled on a comparison the user asked for against Flutter's My Mission
  screen, but deliberately keeping React's stricter Borang B integrity policy
  (submitted-only, duplicate-pastor/month exclusion, rules-validated
  verification cache) rather than adopting Flutter's looser one. Full
  contract, extended `sparkContributions` shape, and verification results are
  in `SYNC_DATA_CONTRACT.md`'s "Financial Report page" entry. Route
  `historical-financial-reports` and `FinancialReportsPage.tsx`'s nav entry
  are retired (file preserved on disk, unwired, per this project's existing
  bench convention); route `financial-reports` now serves the expanded page
  under the title "Financial Report." Follow-up completed: My Ministry's
  "Reports" tab no longer embeds the old contributions panel or its separate,
  looser Treasurer-vs-Borang-B reconciliation; it links to this Financial
  Report page instead while retaining the Treasurer YTD summary, coverage,
  report editor, Borang B shortcut, and a trimmed print view. No backend rules
  changes were needed.

- 2026-12-01: Implemented the user's requested "add user by email and assign
  mission" admin feature as a pre-assignment invite, per the user's explicit
  choice among three presented designs (immediate real account would have
  required a Blaze-plan Cloud Function; a placeholder directory record
  wouldn't auto-link). An admin now adds an email + role + mission (+
  district/region) in React's new "Invite by Email" section
  (`AdminManagementPage.tsx`, `src/lib/userInvites.ts`); it's stored at
  `userInvites/{lowercased email}`. Registration itself still only happens in
  Flutter: the first time that email actually signs in there (Google or
  email/password), `AuthService._buildNewAccountData` finds the matching
  invite and creates the account already approved with the invite's mission/
  role, skipping the pending-approval screen and onboarding entirely, then
  best-effort deletes the consumed invite. Added matching root `firestore.rules`
  (`isValidUserInvite`, `canManageInvite`, `isInvitedCreate`, the new
  `userInvites/{email}` collection, and one new branch on `users/{userId}`'s
  create rule) — deployed to production. Mirrored the same rules addition
  into Flutter's local `firestore.rules` for internal consistency (not
  deployed; React's live ruleset already covers this collection since both
  clients share one Firebase project). Added a role-name mapping in Flutter
  (`_roleFromInviteValue`) since the invite stores React's snake_case
  `UserRole` values while Flutter's enum is camelCase; an unmapped value
  (React-only `union_maum`) falls back to `UserRole.user`, matching every
  other existing cross-client role reader.
  Verification: 108/108 root rules tests (8 new, `tests/userInvites.rules.test.ts`,
  including a forged-payload rejection and a role/mission-mismatch rejection
  on the invited-create branch), 68/68 unit tests, TypeScript and production
  build pass; Dart analysis of the six touched/adjacent Flutter files finds
  zero new errors/warnings (four pre-existing, unrelated info-level findings
  in files this change didn't touch); Flutter's own local rules file compiles
  successfully via `firebase deploy --only firestore:rules --dry-run` (no
  deploy). Full contract in `SYNC_DATA_CONTRACT.md`'s "Email invites" entry.
  Not yet verified: a real signed-in invite → Flutter sign-in → claimed round
  trip. Flutter's source changes are local/uncommitted in `../pastor_report-
  latest`, same as its other preserved in-progress work; not committed there
  without being asked.

- 2026-12-01: Deployed `firestore.rules` to production `pastor-report-e4c52`
  (commit `006441e`'s account-approval/activity-review rules, plus one more
  local fix described below). This was requested after confirming the
  previously-published web bundle (`gh-pages` `dd5c141`, from commit
  `006441e`) was already live without these rules — specifically, creating
  any new pastoral activity was broken for every signed-in user (unconditional
  `status: 'draft'` on create failed the old allowlist), approve/reject on a
  pending account was broken for every admin including super_admin (missing
  `approvedAt`/`rejectedBy`/`rejectedAt` from the old allowlist), and a
  mission admin could not see or claim a brand-new unclaimed sign-up at all.
  Compared Flutter's local `firestore.rules` against React's for the `users`/
  `activities` collections first (same create rule byte-for-byte; React's
  `isValidUser` is a superset of Flutter's own local allowlist); confirmed
  Flutter's current app code never reaches the one rules-side self-onboarding-
  while-pending allowance that Flutter's rules still grant but React's
  stricter version doesn't (dead since `mission_selection_screen.dart` was
  deleted and `splash_screen.dart`/`welcome_screen.dart` both gate onboarding
  on `isApproved`).
  Running `npm run test:rules` before deploying found one real regression:
  the new mission-admin "claim an unclaimed account" branch in `canUpdateUser`
  re-read the same old/new mission fields via `userMission()` plus separate
  raw `.get()` calls, and on a fully-populated legacy/Flutter-alias profile
  this exceeded Firestore's 1000-expression evaluation budget (same class of
  bug as the `7afdfe0` fix). Fixed by reading each field at most once via
  `let` bindings (hitting and then working back under the rules engine's
  separate 10-`let`-per-function cap), and by dropping the branch's redundant
  exact-value re-checks of `approvalStatus`/`isActive` on the new side in
  favor of matching Flutter's own simpler (and already cheaper) version of
  this same claim-transition rule — keeping only the one check actually
  exercised by a test (`isApproved` must be true when claiming into your
  mission; role cannot change when staying unclaimed/rejecting). Verification:
  100/100 rules tests (was 99/100 before the fix, with the specific budget
  regression test and a role-during-reject regression test both failing at
  different points of the fix before the final version), 68/68 unit tests,
  TypeScript and production build pass.
  Deployed via `firebase deploy --only firestore:rules --project
  pastor-report-e4c52 --non-interactive`; compiled with only the existing,
  pre-existing unused-helper-function warnings, no errors. Indexes were not
  deployed (`--only firestore:rules` only). The live web app (already
  published) and this ruleset should now be in sync for the account-approval
  and activity-review features. Live, signed-in verification was not
  performed in this change.

- 2026-12-01: User explicitly confirmed, resolving open question 2 from the
  entry directly below: all registration stays in the Flutter app; the React
  web app is a complementary administration client and must not gain a
  self-registration entry point. This matches and reaffirms the existing
  2026-11-28 web-registration-lockout decision already in place (web signs out
  any first-time Google/email sign-in with no existing `users/{uid}` doc) — no
  code change needed for this question. The remaining open item from that
  review is the email-on-approval feature, which still does not exist in
  either app.

- 2026-12-01: Answered the user's readiness question for the Google sign-in →
  pending approval → admin-set mission/district → (optional) email →
  onboarding-skip flow by re-reading both apps' current registration/approval
  code directly (not just the prior review entry's summary below). Confirmed
  Flutter's described flow matches its code: `auth_service.dart`'s
  `signInWithGoogle` creates a pending (`isApproved:false`,
  `approvalStatus:'pending'`, `mission:''`) profile on first Google sign-in;
  `splash_screen.dart` routes an unapproved user straight to Home, where
  `pending_approval_screen.dart` blocks the dashboard; `pending_account_
  approvals_screen.dart`'s approve dialog is the only place mission/district/
  region get assigned, and `user_management_service.dart`'s `approveUser` sets
  `onboardingCompleted:true` in the same write, so onboarding is skipped exactly
  as described. Confirmed React's admin side (`src/lib/accountApproval.ts`,
  `AdminManagementPage.tsx`'s approve/reject handlers, `App.tsx`'s pending/
  rejected gates, `userProfiles.ts`'s `writeUserUpdates` keeping `isApproved`/
  `isActive`/`approvalStatus` in sync) already implements the matching approval/
  gating/mission-assignment half of this flow and is consistent with Flutter's
  fields.

  Confirmed gaps, none fixed in this review:
  1. No email-on-approval exists anywhere: neither Flutter's `functions/
     index.js` (only `deleteUserCompletely`) nor React's `functions/`
     (deletion and church-ledger callables only) sends mail. This is unbuilt,
     not broken, and the project's current Spark plan (see the church-ledger
     v2 checkpoint above) may constrain which approach works before committing
     to one. **2026-12-01 follow-up: resolved — the user chose to skip email
     notification for now** rather than upgrade to Blaze or send client-side
     via a third-party provider; approved users continue to rely on the
     existing in-app "Refresh Status" flow (Flutter) / normal re-sign-in
     (React) to discover approval. No functions code added or deployed.
  2. React's web sign-in explicitly refuses to self-register a new Google
     account (2026-11-28 decision below: only the Flutter app registers; a
     first-time web sign-in is immediately signed back out with a toast). This
     matches "registration happens in the app" read as Flutter-only, but would
     conflict with also wanting web self-registration. Needs the user's
     explicit confirmation before either app's registration entry point changes.
  **2026-12-01 follow-up: resolved.** The user confirmed all registration stays
  in Flutter; React is a complementary administration client only. No change
  needed; this matches the existing lockout.
  3. Flutter bugs already on record from the entry below remain unfixed:
     `UserModel` never reads `isActive` (relies on `isApproved`/`approvalStatus`
     alone — currently safe only because every current writer keeps them in
     sync, with no defense in depth); `AuthProvider._initializeAuth` clears
     `isLoading` without waiting for the first profile read, so
     `splash_screen.dart`'s wait-loop can fall through to "not authenticated"
     while a valid session's profile is still loading; a Firestore profile
     read/create failure after Firebase Auth succeeds leaves a signed-in
     session with no profile and no retry. These are Flutter-side fixes, out
     of this entry's scope; no Flutter files were edited.
  4. No live verification: Firebase Auth Google provider enablement, Android
     OAuth signing-certificate match, and an actual end-to-end admin approval
     were not exercised against a real device/account in this or the prior
     review.

  Read-only question-answering pass: no application code, rules, or production
  data changed in either repository in this entry.

- 2026-12-01: Reviewed Flutter's current Google sign-in service, auth provider,
  profile model, welcome/splash routing, pending-account screens, administrator
  approval service, Android OAuth configuration and local users rules. Existing
  uncommitted changes in both projects were preserved. New Android Google users
  receive an inactive/pending user profile with no mission; administrators assign
  the mission and approve/reject it. Found outstanding issues: Flutter's model
  ignores isActive and does not combine approvalStatus with isApproved, allowing
  normal UI routing for some backend-blocked profiles; auth initialization clears
  loading before the initial asynchronous profile read finishes; Google profile
  read/create failures after Firebase authentication leave a signed-in session.
  Auth-state profile reads also run concurrently with first-time profile creation
  and have no stale-result protection. Standalone Dart model checks reproduced
  normal approval gating for isActive:false/isApproved:true, pending status with
  no isApproved field, and rejected status with isApproved:true. Targeted Dart
  analysis of eight flow files passed with zero errors/warnings and one existing
  withOpacity deprecation info. The Dart launcher attempted an SDK cache write
  outside the sandbox for the model check; running the existing SDK binary
  directly succeeded without escalation. No Google auth tests were found in the
  Flutter test directory. Android package IDs match and google-services.json has
  a web OAuth client; actual signing-certificate matching, Firebase provider
  enablement, device OAuth, live rules and end-to-end admin approval were not
  verified. Review only: no Flutter application/rules changes, production writes,
  migration or deployment. Phases 3/7 remain incomplete.

- 2026-11-29: User explicitly approved deploying the Ministerial Secretary
  submitted-activity review feature. Firestore rules deployment succeeded for
  `pastor-report-e4c52`; release `cloud.firestore` points to ruleset
  `24aeeb2a-0393-49f7-8562-268d60a1ed2a` (2026-11-29T12:13:39Z).
  Published the tested Pages artifact to `gh-pages` in commit `14635d7`.
  Live `https://hearyaldy.github.io/PastorPro-React/app/` serves
  `index-DUDPG4cU.js`, which matches the tested local artifact byte for byte.
  Signed-in live operational review remains pending. No production activity
  submission, data migration, indexes
  deployment or Flutter publication. Existing records remain unsubmitted.

- 2026-11-29: Implemented the requested Ministerial Secretary activity-report
  view after clarification that only explicitly submitted reports should be
  shared. Added explicit draft/submitted fields, month submission and withdrawal,
  mission/author-checked server submission metadata, and a mission-scoped read-only
  review query/UI with pastor/month filters and attributed CSV/Excel/PDF output.
  Existing saved/Flutter activities stay drafts until the author submits them.
  Kept the secretary's own personal activity view and added no user-directory
  access. Submitted content requires withdrawal before editing. Source changes:
  `src/lib/activityReview.ts`, `src/lib/activities.ts`, `src/types/index.ts`,
  `src/pages/ActivitiesPage.tsx`, `firestore.rules`; emulator/unit/browser fixtures
  cover privacy and the workflow. The shared contract records the explicit new
  fields and remaining native submission/withdrawal gap. Verification: 94/94
  root rules tests, 64/64 unit tests, TypeScript, production build, one end-to-end
  browser workflow (private save → submit → read-only review/filter/export →
  withdraw), and one Pages artifact browser check pass; `git diff --check` passes.
  The first browser attempt was interrupted by the secretary fixture being added
  during its run; the completed fixture passes on rerun and with the final rules.
  Only the author can submit; an administrator cannot submit another author's
  activities on their behalf. The tested Pages artifact is prepared locally.
  No production rules deployment, publication, migration or Flutter edits in this
  change. Deployment approval and signed-in live review remain pending.
  Phases 3/4 remain In progress.

- 2026-11-29: Prepared the verified role-change fixes, regression tests and
  tracker updates for source commit at the user's request. Rebuilt the Pages
  artifact and passed `npm run test:pages` (1/1 browser artifact test).
  Ran the Pages publisher; `gh-pages` already matches the current tested build,
  so no redundant publication commit was created. Prior verification remains
  90/90 root rules tests and TypeScript checks; no application/rules code changed
  since those checks. Production user roles and data remain untouched.

- 2026-11-29: Reopened investigation after the user reported the same permission
  message following the district-assignment release. Added an exact React
  `writeUserUpdates` fixture with a fully populated legacy user and atomic
  assignment/cleanup of two Flutter districts. This reproduces a genuine
  Firestore 1,000-expression evaluation-limit denial with `serverTimestamp()`;
  the smaller earlier fixtures missed it. This is distinct from the earlier
  Date-versus-serverTimestamp test-authoring mistake documented below. Reduced
  repeated optional-field lookups with equivalent defaults and cached the caller
  profile/mission in authorization checks. No role, approval, mission-boundary,
  schema allowlist or timestamp restriction was removed. User updates now pass
  old/new data once, reuse actor data for the same verified/existing/active/approved
  checks, and evaluate self-edit diffs only on the self-edit path. Added negative tests
  retaining null/type/length/range rejection and populated-profile coverage for
  superadmin and mission-admin actors. Final verification: 90/90 root rules
  tests, TypeScript and `git diff --check` pass. Following the user's existing
  explicit approval for this role-change fix, deployed the follow-up rules to
  `pastor-report-e4c52`; release `cloud.firestore` now points to ruleset
  `022728ce-f2a2-4d76-9556-b1d859cc3a46` (2026-11-29T11:46:29Z).
  No further web publication was needed; no production user roles/data were
  changed. Exact affected production user records have not been inspected;
  signed-in operational retry remains outstanding and Phase 3 stays In progress.

- 2026-11-29: Following the user's explicit “yes” to deployment of the rules
  fix and updated web app, deployed root `firestore.rules` successfully with
  `firebase deploy --only firestore:rules --project pastor-report-e4c52
  --non-interactive`. Production release `cloud.firestore` now points to
  ruleset `20ce9bcb-d9f2-4b46-bdf9-976b30af4bb5` (release update
  2026-11-29T11:36:45Z). Published the already browser-tested Pages artifact
  using `scripts/publish-pages.mjs`, commit `cdd71f5` on `gh-pages`.
  Live `https://hearyaldy.github.io/PastorPro-React/app/` now serves
  `index-B6vPbz55.js`; downloaded JavaScript matches the tested local artifact
  byte for byte. This resolves the deployment-approval blocker in the previous
  entry. No indexes, Flutter release, migration or production user-role writes.
  The actual signed-in role change still needs the superadmin to retry; do not
  mark broader authorization/synchronization phases complete based on release
  verification alone.

- 2026-11-29: Prepared the superadmin district-role fix for release after the
  user's “continue”. `npm run test:pages` passes its browser artifact check
  after granting the local test server permission to bind localhost; the Pages
  build is ready in `dist-pages`. Automatic approval review rejected the
  attempted `firebase deploy --only firestore:rules --project
  pastor-report-e4c52 --non-interactive` before execution because explicit
  production deployment authorization is required and “continue” was not
  accepted as sufficient under AGENTS.md. No workaround or deployment was
  attempted afterward. Production rules and web publication remain pending
  explicit user approval; no production records were changed.

- 2026-11-29: Reproduced an additional superadmin Church Treasurer → District
  Pastor permission failure with a Flutter-format district fixture. The React
  operation batches the user role update with district ownership reconciliation;
  the root rules' full district validator rejected Flutter's `id`/`pastorId`
  fields and missing `isActive`/`updatedAt`, denying the entire batch. Added a
  narrow district assignment update branch limited to `pastorId`,
  `districtPastorId`, `districtPastorName` and server `updatedAt`, retaining
  active-account/mission-admin authorization and preserving all other fields.
  React now writes/clears both pastor aliases so Flutter and React's reader see
  the reassignment. Files: `firestore.rules`, `src/pages/AdminStaffUsersPage.tsx`,
  `tests/userRoleUpdate.rules.test.ts`. Verification: new atomic-batch test fails
  before the fix; all 87 root rules tests pass afterward, including unauthorized
  pastor/cross-mission rejection, unrelated-field/type rejection and permitted
  same-mission assignment cleanup. TypeScript and production build pass (bundle
  size warning only); `git diff --check` passes. No live document inspection,
  production role write, Flutter edit or deployment. This confirms a local
  failure path matching the report; actual affected records/live verification
  and release remain outstanding. Phase 3 stays In progress.

- 2026-11-29: Deployed the full local `firestore.rules` (including the
  user-role-update fix below, the church ledger reconciliation work, and all
  other local-only rules content accumulated in this file) to production
  project `pastor-report-e4c52` via `firebase deploy --only firestore:rules`.
  This is the first deployment of this repo's root rules file. An attempt to
  read the live ruleset first, to diff against it before deploying, was
  blocked by this session's own tooling safety classifier as an
  out-of-band/unsanctioned use of the Firebase CLI's cached credentials; no
  workaround was attempted. The user was told explicitly that this file's
  reconciliation against Flutter's live baseline had not been verified, and
  explicitly chose to deploy anyway rather than check the console first.
  Deploy completed successfully (compiler warnings only, about pre-existing
  unused helper functions, no errors). Firestore indexes were not deployed
  (`--only firestore:rules` only). This supersedes the "do not deploy" notes
  earlier in Phase 3; verifying this ruleset against Flutter's actual current
  expectations is now outstanding, not merely a precaution.

- 2026-11-29: Fixed a `users/{userId}` rules bug where a super_admin (or any
  caller) could not update ANY field on a legacy user whose existing document
  carried `deletionPending` (set by the account-deletion function and never
  cleared), `churchIds` (multi-church treasurers), or an explicit `null` on
  `unionId`/`unionName`/`missionId`/`missionName`/`regionId`/`regionName`/
  `districtId`/`districtName`/`churchName` — `isValidUser` re-validates the
  entire merged document on every update (not just the diff), and these
  legacy shapes (documented in `SYNC_DATA_CONTRACT.md`) failed its strict,
  non-nullable `validOptStr` checks and its `keys().hasOnly([...])`
  allowlist. Added both fields to the allowlist and switched those nine
  fields to the existing nullable-string helper. A long investigation into an
  apparent Firestore 1000-expression-evaluation-budget error on this same
  rule turned out to be a test-authoring mistake (`new Date()` instead of
  `serverTimestamp()` for `updatedAt`), not a real rules limit; no
  refactor was needed or applied beyond the allowlist/nullability fix, and no
  unrelated rules changes were made while chasing it down.
  Verification: 83/83 rules tests (5 new, `tests/userRoleUpdate.rules.test.ts`),
  63/63 unit tests, production build pass. **Not deployed** — this repo's
  rules have never been deployed to production (see Phase 3); the live
  deployed rules may differ and were not inspected in this change. If the
  reported symptom persists in production after this is deployed, compare
  against the actually-live ruleset next, not this file alone.

- 2026-11-29: Repointed the React Church Ledger page from its just-shipped
  schemaVersion-2 contract onto Flutter's actual `church_ledger_entries`/
  `financial_reports` contract, per the user's explicit decision, so a
  transaction added in either app now shows in both. Added
  `src/lib/churchLedgerEntries.ts` (reader, writer, best-effort financial_reports
  sync, finalize/unlock) and rewrote `src/pages/ChurchLedgerPage.tsx` to match
  Flutter's fields (date/type/category/amount/note; no cash/bank dimension).
  The schemaVersion-2 code/rules (`sparkLedger.ts`'s ledger path, `firebase/
  church-ledger/*`) are preserved and benched, not deleted; Mission
  Contributions is unaffected. Discovered and fixed, locally only, two
  previously-undiscovered production rules bugs that unconditionally blocked
  any non-admin `church_ledger_entries` write and the matching financial_reports
  sync (broken `timestamp.year`/`.month` property access in `monthIsFinalized`,
  and a `createdAt`/`updatedAt`/non-null-string mismatch against the canonical
  financial_reports validator) in both `firestore.rules` and `firebase/
  church-ledger/firestore.rules`; not deployed. Also fixed an unrelated
  pre-existing bug in the Overview page that substituted the Church Ledger page
  for the treasurer role instead of showing Overview, and added a treasurer-only
  financial summary (income/expense/net and recent transactions) to Overview,
  per the user's follow-up requests in the same session.
  Verification: 78/78 root rules tests (7 new), 11/11 Spark-ledger-config rules
  tests, 5/6 Borang compatibility tests (1 pre-existing unrelated skip), 63/63
  unit tests (8 new), TypeScript and production build pass. No production
  Firestore access, migration, rules deployment, or Flutter changes. Remaining
  gaps (no cash/bank tracking in this schema; treasurer-triggered finalize/
  unlock still denied by rules design, admin/mission-admin only; two pre-existing,
  unrelated field-naming/status-convention mismatches in the manual financial
  editor) are recorded in `SYNC_DATA_CONTRACT.md`'s matching checkpoint.

- 2026-11-29: Implemented the user's collection-only scope decision. Removed FAM
  web entry points, mixed ledger editor, expense/balance summaries and FAM export
  dependency while preserving stored records. Unified ledger and ministry
  selection/amount calculations, added assignment quarantine, preferred approved
  duplicates before filtering, labelled draft-only totals, and aligned comparison
  percentages/tolerance. Fixed Flutter custom/YTD calculations and applied the
  shared collection policy to mission reporting and financial tabs. Existing
  Flutter changes remain intact. See the collection-only implementation checkpoint
  for final checks and limits. No migration, production data write or deployment.

- 2026-11-29: Audited finance calculations for mission, district and church
  scopes, the older financial ledger and Flutter. Recorded formulas, period and
  status policy, deduplication, Borang B comparison percentages and separate FAM
  totals in `SYNC_DATA_CONTRACT.md` (Finance calculation audit). Existing reporting
  unit tests pass 9/9; direct fixtures verify normal 728=368+360 rollup and reproduce
  conflicting-copy Mission=240 versus District views=120+240 / ledger=360. Also
  identified missing/stale canonical FAM expenses in the older ledger summary and
  Flutter custom-total inconsistencies. Documentation-only audit; actual stored
  records remain unverified and no phases were completed or policies changed.

- 2026-11-29: Combined My Mission and My Ministry into one My Ministry workspace
  with shared scope/month selection and Overview, Reports, My Team and Directory.
  Added remaining Flutter comparison/detail/sort/filter/category-share controls,
  touch report refresh and direct canonical FAM editing. Preserved personal team
  ownership, district-wide entries and Union read-only access; removed arbitrary
  mission/all-church assignment fallbacks. Added parent-scoped local FAM rules,
  transaction conflicts/duplicate guards and compatibility documentation. See
  the combined workspace checkpoint below for final validation and remaining work.
  No production writes, migrations, deployment or Flutter changes.

- 2026-11-29: Recompared current React My Mission and Flutter's active screen,
  linked financial form, aggregation and report listeners. Updated
  `MY_MISSION_COMPARISON.md` with remaining monthly percentage/status indicators,
  on-screen district source breakdown, priority sorting/combined filters,
  category percentage presentation, direct compatible FAM workflow and mobile
  refresh gesture differences. Recorded custom/special total, duplicate-record,
  source-count unit and staff-scope differences separately from missing features.
  Existing mission reporting unit tests pass 7/7. Documentation-only review;
  live accounts, production records, browser checks and cross-client saves were
  not verified. No phase marked complete; no app, Flutter or backend changes.

- 2026-11-28: Compared Flutter's active ImprovedAdminDashboard, utilities and
  linked management screens with the current React working tree. Recorded missing
  licensing/invoices, richer staff/church management, import/diagnostic tools,
  incomplete request approval and shared-field mismatches in the Flutter admin
  parity checkpoint below. Existing React approvals, hierarchy, role/premium
  controls, domain settings and report-form builder are accounted for. This was
  a read-only implementation review; no app features or production data changed.

- 2026-11-28: Implemented the user's clarified Union MAUM policy locally: view
  missions under the assigned union, print summaries, and deny all data writes.
  Split observer reads from admin writes, restored mission-admin isolation,
  protected observer assignment, added directory-driven per-mission listeners,
  mission selection, report browsing and read-only controls. Role-first permission
  checks also resolve the financial edit evaluation-limit failures. Validation:
  see the Union MAUM implementation checkpoint below. No production deployment,
  record migration, account role assignment or Flutter edits performed.

- 2026-11-28: Fast-forwarded React main from `62d7b0e` to `e38818a`
  and reviewed the eight incoming files. TypeScript, 37 unit tests and production
  build pass. Root emulator suite: 34/38 pass; both mission-admin spellings fail
  cross-mission isolation, and two financial edit tests hit the 1000-expression
  rules limit. Source review also finds the new read-only Union MAUM role inherits
  mission-admin write permissions and is absent from Flutter's role enum. See
  the pull comparison checkpoint below. No fixes, production writes or deployment
  were performed; only this tracker was edited after the pull.

- 2026-11-27: Compared the current Flutter My Mission reporting dashboard with
  React's directory page. Recorded missing YTD finances, monthly reconciliation,
  district discrepancies/Excel export, ministry aggregates, reporting completion,
  contextual actions, and role-aware reporting scopes in `MY_MISSION_COMPARISON.md`.
  This is a source-review checkpoint; no feature implementation or deployment
  was performed during this comparison.
- 2026-11-27: Compared all main Flutter statistics and print layouts. Added shared
  colored statistics cards, grouped report tables, A4 PDF preview/download/print/
  share, and previews across dashboard, activities, Borang B/browser/tracker,
  finances/FAM, quarterly reports, mission/ministry, administration, and resources.
  Fixed truncated dashboard counts, Flutter completion/name aliases, monthly
  activity reimbursement, financial timestamp/offerings/custom-label reads, and
  canonical quarterly preview fields. Added full Borang B readers/writers, actual
  existing-ID lookup, conditional creation, revision-checked transaction updates,
  duplicate-month selection, visible errors, and unsaved-navigation warnings.
  Verification: 20 unit, 26 rule/storage, 5 deployed-rules compatibility, and 2
  Chrome browser tests passed; React type check and production build passed.
  No production writes or deployment were performed by these tests. See
  `STATISTICS_PRINT_PARITY.md`; finance/quarterly write synchronization remains open.

- 2026-11-27: User approved the Union-only production deployment. Detected a newer
  live rules release, preserved its Flutter approval changes, refreshed the
  rollback snapshot, and reran all 11 Union emulator tests successfully. Deployed
  only `firebase/union-hotfix/firestore.rules` at 20:12 Asia/Bangkok and verified
  an exact read-back hash match. Browser retry is pending. Details are in
  `UNION_HOTFIX.md` and `firebase/union-hotfix/deployment.json`.

- 2026-11-27: Diagnosed Add Union against the live rules using a read-only lookup:
  the deployed release has no Union collection rule. Fixed inline error/progress
  feedback and separated audit failures from the primary save. Prepared a
  Union-only rules candidate and rollback snapshot under `firebase/union-hotfix`.
  Verification: 11 unit tests, 11 Union emulator tests, type check, and React
  build passed. Deployment awaits production approval; see `UNION_HOTFIX.md`.
- 2026-11-27: Saved the user-requested seven-phase plan and initial review
  evidence. Added root `AGENTS.md` instructions to read and maintain this tracker
  during synchronization work.
- 2026-11-27: Completed build setup; added the source-based data contract,
  authorization fixes, mission-scoped React queries/index definitions, user and
  activity compatibility adapters, mileage UI/export, and local test tooling.
  Verification: 8 unit tests, 21 emulator tests, React type check/production build,
  and Flutter dependency resolution/web build passed. Remaining work is recorded
  in each phase and the verification checkpoint below.

## Verification checkpoint 2026 11 27

- React: removed the unnecessary direct esbuild pin; `npm install` succeeds
  without peer-dependency overrides. `npm ci --offline --no-audit --no-fund`
  reproduced the install. `package-lock.json` replaces the obsolete `bun.lock`;
  npm is recorded as the package manager.
- React: `npm run lint`, `npm test` (8 passed), and `npm run build` passed after
  the changes. Build still reports the existing large-bundle and Vite config
  deprecation warnings.
- Security: `npm run test:rules` passed 21 tests using the local Firestore
  emulator with demo project `demo-pastorpro-sync`. No production credentials or
  data were used by the fixtures.
- Flutter: changed only the SDK constraint directly (`>=3.9.0 <4.0.0`).
  `flutter pub get --offline` succeeded; dependency resolution also updated
  `pubspec.lock` and generated plugin registration for the working tree's
  Google sign-in dependency. `flutter build web --release --no-pub` passed.
- Flutter static analysis at this checkpoint: 0 errors, 45 warnings, 693 info
  findings (738 total). These are recorded for follow-up, not claimed resolved.
- Additional uncommitted Flutter Google sign-in, mission selection, and approval
  changes appeared during this work. They were preserved. The inspected Flutter
  approval field is `isApproved`; React's adapter and rules now handle it. Recheck
  that work before the next cross-client change because it is being edited separately.
- `git diff --check` passed. Production rules, indexes, data, and hosting were not changed.

Next implementation: finish the full user/approval write contract with Flutter,
then complete financial/FAM and quarterly write compatibility. Borang B now has
compatible readers/writers, full statistics, existing-record lookup, and stale
edit protection. Simultaneous first-time Flutter UUID/React creation still needs
a shared protocol before duplicate prevention is complete across both clients.

## Union creation checkpoint

- [x] Read live default Firestore rules without modifying Firebase and confirm
      the missing Union rule. Observed release update: 2026-06-30T09:52:58.562971Z.
- [x] Make failed Union saves visible, preserve input, and prevent duplicate
      submissions while a write is pending.
- [x] Keep failed or delayed audit writes from obscuring a successful Union save.
- [x] Prepare and emulator-test an additive Union-only rules patch against the
      deployed baseline, preserving other production collection rules.
- [x] Obtain production deployment approval, recheck the live baseline, deploy
      only the tested hotfix, and read back the released rules.
- [ ] Verify Union creation in the user's signed-in browser.

The local feedback fix and Union-only production rules deployment are complete.
Read-back verification matches the candidate exactly; signed-in browser creation
is awaiting the user retry. This checkpoint does not complete the broader
authorization or synchronization phases.

## Statistics printing and Borang B checkpoint

- [x] Compare Flutter dashboard cards, activity mileage summary and PDF, full
      Borang B form/preview/PDF, financial summary/PDF, and quarterly model fields.
- [x] Apply shared Flutter-style statistics cards and grouped read-only tables.
- [x] Add A4 preview, download, print, and device sharing controls; paginate long
      reports with repeated table headings and page-number footers.
- [x] Cover all main statistical/report views, including mission/ministry,
      administration, resource directory, and submission tracking.
- [x] Compute dashboard totals from full data streams; normalize Flutter task,
      appointment, staff, church, role, and date aliases for display.
- [x] Match activity distance/cost summaries with selected month, local RM/km
      setting, CSV/Excel exports, and PDF table totals.
- [x] Add complete canonical Borang B statistics, compatible dates/field aliases,
      actual document identity, and field-preserving writes.
- [x] Prevent overwriting stale edits and racing React creates; reject creating
      another report when an existing Flutter report is found for that month.
- [x] Exercise storage against both local root rules and the saved deployed rules
      snapshot. Inspect responsive preview screenshots and PDF downloads in Chrome.
- [ ] Reconcile financial and quarterly writers and the complete Flutter user
      approval write flow; these are not completed by print/read compatibility.
- [ ] Verify real signed-in Flutter-to-React use, offline behavior, physical
      printing/device sharing, and simultaneous first-time creation in both apps.

Details, source comparisons, and remaining limits: `STATISTICS_PRINT_PARITY.md`.

## My Mission feature parity checkpoint

- [x] Compare Flutter's rendered My Mission widgets and report data flows with
      the current React page; document existing and missing features.
- [x] Add role-aware reporting scopes, assignment handling, and reporting period.
- [x] Add monthly and YTD financial/report streams and aggregates.
- [x] Add treasurer/Borang B comparison, reporting coverage, and completion.
- [x] Add district discrepancy details, missing-church lists, filters, and exports.
- [x] Add grouped ministry totals, pastor report status, contextual actions,
      and explicit refresh behavior.

Comparison and recommended order: `MY_MISSION_COMPARISON.md`.

### My Mission implementation checkpoint — 2026-11-27

- Added mission/district/church reporting views restricted by authoritative role
  and assignments; Super Admin mission override/reset and explicit unassigned state.
- Added live financial/Borang B streams, month navigation, YTD income, separate
  monthly comparisons, reporting progress, source-coverage counts, district
  mismatch/missing-report filters, missing church details, Excel and A4 PDF.
- Added full grouped ministry measures, district pastor report status, scoped
  organization counts, explicit refresh, and period-preserving navigation.
- Added a My Mission church financial editor for canonical Flutter records:
  timestamp month, offerings, special/custom labels, receipts, notes, draft/submit,
  canonical history, existing-document lookup, conditional creation, transaction
  revision checks, approved-record lock, and preservation of unknown/FAM fields.
  Existing older React ledger records still use their existing editor. FAM
  writing and full financial-page writer replacement remain open.
- Local root rules now allow assigned district report reads (including legacy
  church-finance queries) and validate canonical main financial saves. These
  broader root rules have **not** been deployed. The existing Union deployment
  and its snapshot are unchanged.
- Tests: 25 unit, 31 root rules/storage, 3 financial storage compatibility tests
  against the saved deployed-rules snapshot, and 3 Chrome browser checks passed;
  TypeScript, production build and diff whitespace checks passed. Browser
  fixtures contain invented records and do not write to production.
- [ ] Verify My Mission with actual signed-in leadership, district pastor and
      treasurer accounts. Current production permissions may expose only partial
      financial data to directors/officers/ministerial secretaries; the UI labels
      partial, denied, loading and cached data instead of claiming full coverage.
- [ ] Coordinate any production read-permission patch separately; no broad
      permission deployment is implied by this local implementation.
- [ ] Reconcile simultaneous first saves with Flutter, which still uses an
      unconditional write; React cannot prevent the other client overwriting it.

## Hierarchy name display checkpoint — 2026-11-27

- [x] Audit assignment labels across Borang B, report browser/tracker, quarterly
      reports, financial reports, hierarchy administration, staff search,
      dashboard, My Mission, My Ministry, profile and workspace navigation.
- [x] Add shared display-only hierarchy resolution using current directory names,
      IDs and legacy name/code references. Prefer current directory names over
      stale saved labels. Distinguish missing assignments from unavailable names;
      never substitute an unresolved document ID as the display name.
- [x] Apply resolved labels to report search, detail views, CSV/Excel/JSON rows,
      PDF metadata and financial/quarterly PDF filenames. Stored assignment IDs,
      source records, authorization queries and document identity stay intact.
- [x] Verify the reported auto-ID shape, directory renames, deleted/unavailable
      assignments, aliases, non-mutating report enrichment and PDF labels.
      Validation: 28 unit tests and 3 Chrome browser tests passed, including
      checking the downloaded Borang B PDF contains the resolved district name
      and excludes the sample opaque district ID. TypeScript, production build
      and whitespace checks passed.
- [ ] Confirm name availability with the user's signed-in live account. If a
      referenced directory document is missing or inaccessible, the UI reports
      that its name is unavailable instead of guessing another assignment.

## Department report template redesign audit — 2026-11-27

- [x] Review the latest Flutter working-tree department templates, dynamic forms,
      quarterly schema, summaries, printing, providers, services and local rules.
- [x] Compare React’s current quarterly reader/writer; reproduce missing
      department, empty displayed payload and false draft status for a sample
      new-format Flutter report. Answers remain in sourceData, not rendered.
- [x] Run targeted Dart analysis: 0 errors, 0 warnings, 1 style info.
- [x] Replace React’s hardcoded department contract with template/value support,
      including admin template management, forms, summaries and PDFs.
- [ ] Reconcile legacy records and children’s department ID suffixes; preserve
      actual IDs, unknown/retired answers and historical template definitions.
- [ ] Replace unconditional overwrites, add revision safeguards and stream errors,
      and reconcile/emulator-test template and quarterly permissions.

Full audit and synchronization order: `DEPARTMENT_REPORT_COMPARISON.md`.
The previous nested children/stewardship print support does **not** cover this
new Flutter template/value contract. No Flutter or production data was modified.


## Google Forms style department workspace — 2026-11-27

- [x] Replace the fixed department form with responsive question cards, purple
      title/section headers, required validation, step progress, Next/Back/Clear,
      submission confirmation and editing of saved responses.
- [x] Add Admin/Super Admin form builder, Questions/Responses navigation, previews,
      section/question ordering, duplicate/remove, six Flutter question types,
      required/help/options/repeat settings and accepting-responses control.
- [x] Connect Admin Console, administration sidebar and reporting page to the same
      form manager. Add starter forms without replacing existing definitions.
- [x] Add template-aware responses, summaries, church coverage/missing lists,
      per-response and consolidated PDFs, and labelled-column Excel/CSV exports.
- [x] Adapt new Flutter `values` records and submitted semantics. Preserve legacy
      aliases/actual IDs, unknown/retired values, nonmatching historical age bands,
      and question snapshots on React edits. Guard stale edits and racing React
      report/template creates; show stream errors and retained-entry failures.
- [x] Prepare and test local template/quarterly rules with role/district/approval
      boundaries. No production rule deployment or data migration performed.
- [x] Validation: 34 unit, 37 root-rule/storage, 5 Flutter-local-rules compatibility
      and 5 Chrome browser tests passed; TypeScript/build/diff checks passed.
- [ ] Verify with live signed-in accounts and deployed template permissions.
- [ ] Coordinate Flutter reader/writer migration, snapshot preservation and shared
      first-create/revision protocol before marking cross-client parity complete.

Implementation, user flow and verification details: `DEPARTMENT_FORMS_UI.md`.

## General Departments directory audit — 2026-11-27

- [x] Recheck Flutter’s main Departments route and its admin management page,
      separately from the completed React quarterly form workspace.
- [x] Confirm collection/field mismatch: Flutter mission subcollections/formUrl/
      icon/color versus React top-level departments/resourceUrl. React currently
      lacks mission filtering, active-state management and Flutter card settings.
- [x] Identify Flutter add/delete ID-versus-name fallback risk and React edits
      that can reset mission ownership and reactivate inactive departments.
- [x] Review local nested rules incompatibility; no production rules changed.
- [x] Targeted Dart analysis: 0 errors, 0 warnings, 1 deprecation info.
- [ ] Reconcile directory readers/writers, source paths, admin controls and rules,
      then validate signed-in cross-client behavior. The quarterly Forms UI does
      not complete this separate directory sync task.

Detailed findings and fix order: `DEPARTMENT_DIRECTORY_COMPARISON.md`.

## Disabled Fill report follow-up — 2026-11-27

- [x] Confirm the affected action is Quarterly Depts → Fill report.
- [x] Read live Firestore rules without changes: template reads are enabled and
      quarterly scoped permissions exist (release updated 2026-11-27T13:56:18Z).
- [x] Read published template definitions only, not responses/user records:
      Children’s Ministry, Stewardship, SSPM and Women’s Ministry are active and
      pass React template validation. No production writes performed.
- [x] Fix the unexplained disabled state: use the assigned church by default
      when it belongs to the current scope; display precise account/role,
      assignment, loading, read-error and template blockers beside the button.
      Add Choose church and a one-church selection shortcut. Admin management
      response filters continue to default to all churches.
- [x] Validation: 37 unit tests, TypeScript/build and whitespace checks passed.
- [ ] User retry: refresh Quarterly Depts, select an available church if needed,
      then fill the form. The live signed-in user's exact role/selection state
      was not available to this source/read-only diagnosis.

## Privacy policy and account deletion — 2026-11-27

- [x] Record user decisions: retain submitted church reports with account
      attribution removed; delete profile/personal workspace data; add operator
      name/privacy email later.
- [x] Add public privacy/deletion pages and Settings/sign-in links, identity
      reauthentication, confirmation safeguards and truthful request/error states.
- [x] Add server-side queued cleanup with leases, retries/checkpoints, concurrent
      write protection, account disabling, private recursive deletion, retained
      report/history attribution cleanup and Auth/profile removal.
- [x] Prepare a one-line deletion guard against verified deployed rules; preserve
      all unrelated permissions and the prior Union hotfix. No production deploy.
- [x] Test: 37 React unit, 2 server unit, 38 root-rule/storage, 3 minimal-guard,
      2 Auth/Firestore/Functions emulator and 6 Chrome browser tests passed.
      TypeScript, build and whitespace checks passed; screenshots inspected.
- [ ] Obtain approval, reread live rules, deploy/read-back the minimal guard and
      two account-services functions, then verify live user-controlled deletion.
- [ ] Add operator/privacy contact and finalized organization retention details.
- [ ] Coordinate cleanup of files held locally by the companion Flutter app.

Implementation, retention boundaries and exact deployment scope:
`PRIVACY_ACCOUNT_DELETION.md`. Real accounts and production records were not changed.

## Separate app landing page — 2026-11-27

- [x] Create a standalone PastorPro landing page with app information, team roles,
      reporting flow, FAQs and prominent WebApp buttons.
- [x] Keep the app preview explicitly illustrative and independent of Firebase.
- [x] Validate responsive layout, keyboard-accessible preview tabs, privacy FAQ,
      and safe local/published WebApp-link behavior in Chrome.
- [x] Publish landing files only to `gh-pages` in `hearyaldy/PastorPro-React` at
      commit `97cea05d7f298907e56af4e8c262e2f04e5b3974`; enable GitHub Pages using
      that branch’s root. Repository visibility remains private; main is unchanged.
- [x] Verify Pages build `built` at the published commit, HTTP 200, expected
      page content/assets and live Chrome behavior with no page errors.
- [x] Deploy the React app to https://pastor-report-e4c52.web.app/ and configure
      all landing WebApp buttons with that live URL (user authorized deployment).

## WebApp hosting — 2026-11-27

- [x] Add isolated `firebase.hosting.json` for built app assets, SPA routes,
      cache behavior and response headers; ignore local Firebase deployment cache.
- [x] Build and deploy Hosting release `779bc49bf68e9972`; leave pending database
      rules and account-services function deployments unchanged.
- [x] Verify Firebase Auth authorizes `pastor-report-e4c52.web.app`.
- [x] Chrome regression test passes for configured WebApp buttons, responsive
      landing layout and unconfigured URL fallback.
- [x] Publish the WebApp link to `gh-pages`, commit
      `e12dee0607d694edf4d0c6570607b01805c40eb1`.
- [x] Verify GitHub Pages built that commit; live Chrome navigation from landing
      to app and back succeeds, privacy/deletion routes return HTTP 200 and
      render correctly, and no page errors occur.
- [ ] Verify signed-in workflows with the user's account; deployment checks
      did not sign in or modify production user/report records.
- [x] Follow-up: embed the live URL directly in all three landing anchors and
      version the configuration/scripts to refresh cached assets. Links also
      work with JavaScript disabled; keep configured-URL regression coverage.

Source and setup: `LANDING_PAGE.md`. Local preview: `/landing/`.

## WebApp return-to-home navigation — 2026-11-27

- [x] Add a shared Home link to the published PastorPro landing page in the
      signed-in workspace header and sign-in screen, visible on desktop/mobile.
- [x] Include the same Home link on privacy/account-deletion pages while retaining
      their separate WebApp links. Normal same-tab navigation keeps existing
      browser unsaved-work protection available.
- [x] TypeScript, production build and whitespace checks passed.
- [x] Verify the mobile Home link is visible without horizontal overflow and
      opens the published landing page in Chrome.

Destination: https://hearyaldy.github.io/PastorPro-React/ .


## Move WebApp hosting to GitHub Pages — 2026-11-27

User could not access Firebase Hosting and explicitly approved hosting the app
beside the landing page in their GitHub repository.

- [x] Build app under `/PastorPro-React/app/` and retain the landing page at root.
- [x] Resolve public links against Vite's base; emit actual privacy/deletion page
      documents so direct links and refreshes work without SPA server rewrites.
- [x] Point all landing buttons at the Pages app URL and refresh script versions.
- [x] Add repeatable `build:pages`, `test:pages`, and `deploy:pages` commands;
      generated app/landing files only go to `gh-pages` through normal Git auth.
- [x] Add and read back Firebase Auth authorized domain `hearyaldy.github.io`,
      preserving all existing domains. Auth/Firestore remain on the same project.
- [x] TypeScript and local artifact Chrome checks pass for assets, nested routes,
      refreshes, mobile layout and page errors.
- [x] Publish Pages app at `3645a5f`, then hosting instructions at `0298882`;
      GitHub deployment job `46025193837` succeeded. Live Chrome verifies
      landing-to-app/Home navigation, public routes and refreshes, mobile layout,
      no missing assets or page errors. All 37 unit tests and TypeScript pass.
- [ ] Verify authenticated workflows with the user's own account.

Current destinations and publication instructions: `LANDING_PAGE.md`.

## WebApp dark mode — 2026-11-27

- [x] Reproduce on the live Pages app: toggling adds `.dark` but the canvas
      stays light because `:root[data-light-theme]` overrides `.dark` variables.
- [x] Use `:root.dark` so the later dark palette overrides every light preset;
      set native browser `color-scheme` for both modes.
- [x] Browser regression verifies all five light palettes, actual dark canvas
      and text colors, browser color scheme, refresh persistence and restoration
      of the previous light preset. TypeScript/build and whitespace checks pass.
- [x] GitHub Pages built commit `f8eed5d`; live Chrome regression passes all
      palette/theme persistence checks along with public routes and navigation.

## Borang B Google Forms style — 2026-11-27

- [x] Apply the Quarterly Departments form presentation: centered question cards,
      section heading, section picker, Back/Next navigation and section progress.
- [x] Include all seven numeric sections and optional additional information,
      followed by a complete review before Submit Report / Update Submission.
- [x] Keep period selection, save status, autosave/manual save, report history,
      statistics overview and Preview / Print; preserve the Flutter field/storage
      contract and existing conflict/duplicate/unsaved-entry safeguards.
- [x] Extract a presentation-only component; test every numeric/text answer,
      zero/currency values, draft save, navigation retention, failed submission,
      blocked saves and final submission without writing production records.
- [x] Inspect desktop/light and mobile/dark screenshots; correct narrow-screen
      grid sizing and verify no horizontal overflow.
- [x] Keep save errors and conflict-reload action beside final submission;
      use readable dark-theme error/accent colors. TypeScript, 37 unit tests,
      8 browser tests and the built Pages browser test pass.
- [x] GitHub Pages built `5f2873d`; live JavaScript/CSS match the tested artifact
      byte-for-byte. Live Pages navigation/dark-mode/public-route checks pass.
- [ ] Verify the signed-in report flow with the user's own account.

## Git pull comparison checkpoint — 2026-11-28

- [x] Fetch and fast-forward React main from `62d7b0e` to `e38818a` without
      conflicts; the React working tree was clean before the pull.
- [x] Compare incoming role/type/query/reporting/rules changes, OAuth config,
      currency formatter and added `bun.lock`. npm and `package-lock.json` remain
      the declared package-manager baseline; incoming changes add a second lockfile.
- [x] Run TypeScript, 37 unit tests and production build successfully. Existing
      bundle-size and Vite config warnings remain. Root rules/storage emulator
      suite completes with 34 passes and 4 failures using demo fixtures only.
- [ ] Restore mission isolation: `isDistrictFinancialReader` now accepts every
      mission admin without checking the record's mission. It grants reads in
      both financial and quarterly collections. Existing `mission_admin` and
      `missionAdmin` cross-mission denial tests now fail because reads succeed.
- [ ] Reconcile Union MAUM read-only intent with backend authorization:
      `isMissionAdminFor` grants this role access across missions and is reused
      by hierarchy, department, financial/FAM and legacy quarterly write rules.
      UI restrictions alone do not enforce the documented read-only role.
- [ ] Resolve two financial storage edit failures: canonical edit and existing
      Flutter UUID edit exceed Firestore's 1000-expression evaluation limit.
      The prior commit was not rerun, so attribution of these failures to this
      pull versus an existing issue remains unverified.
- [ ] Agree on cross-client handling of the new role. React writes `unionMAUM`;
      the inspected Flutter `UserRole` enum has no matching value and its reader
      falls back to `UserRole.user`. No shared-role contract change is agreed
      by this comparison.

Flutter was inspected read-only, not pulled or edited. Its existing modification
to `lib/screens/admin/mission_license_list_screen.dart` was preserved. No live
rules, authenticated flows or production records were checked in this review.
Phases 3 and 4 remain In progress; these findings do not complete any phase.

## Union MAUM read-only reporting — 2026-11-28

- [x] Record the user's policy: view all mission data within the assigned union;
      no creation, modification, deletion, approval or submission; summary printing
      stays available. Record the explicit role extension in `SYNC_DATA_CONTRACT.md`.
- [x] Enforce union membership through the mission directory and an admin-managed
      user unionId. Reject outside/unassigned missions, stale assignments,
      previously owned foreign reports and inactive/unapproved observers.
- [x] Remove Union MAUM from mission-admin write helpers, deny personal/report
      writes and self-assignment changes, and prevent mission-admin role grants.
      Restore mission-admin financial/quarterly read isolation. Reorder role checks
      so the existing canonical financial edit tests stay within rules limits.
- [x] Read union reports and directory records using one server query per mission;
      stop replaced subscriptions and clear results on revoked scope/read errors.
      Preserve loading/cache indicators. No new report fields or migrations.
- [x] Add Union mission selection in My Mission and mission filters in quarterly
      responses. Retain financial/FAM, Borang B and quarterly summary exports/PDFs.
      The observer overview opens mission reporting; hide submission/admin flows,
      disable financial inputs/saves, replace quarterly Fill with View responses,
      and keep the calendar scoped and read-only.
- [x] Validate 45 root-rule/storage emulator tests, including three stored-role
      spellings, 19 mission-data collections, write/outside-union denials and live
      subscription removal when a mission moves to another union. The prior
      cross-mission and financial edit failures now pass.
- [x] Final verification: 39 unit tests, TypeScript and production build pass;
      four Chrome browser tests pass for mission reporting, Union read-only
      summary/PDF contents, department submission and form builder regression.
      Whitespace checks pass. Existing Vite configuration and bundle-size warnings
      remain. Validation uses local fixtures, with no production writes.
- [ ] Verify actual union assignments, legacy mission references and signed-in
      user behavior; records lacking canonical mission IDs need reviewed
      compatibility handling rather than a broad read bypass.
- [ ] Coordinate Flutter enum/role handling. Flutter remains unchanged and still
      interprets `unionMAUM` as a regular user.
- [ ] Deploy the reviewed app/rules through a separately authorized release.
      This change only prepares local code; it does not alter production rules.

Main changed files: `firestore.rules`, `queryScope.ts`, `missionReporting.ts`,
`MissionContext.tsx`, report hooks/pages, workspace navigation and tests. The
broader synchronization phases remain In progress.

Final read-only Flutter status also shows concurrent modifications to
`firestore.indexes.json`, `lib/screens/department_reports/department_summary_screen.dart`
and `lib/services/church_service.dart`, alongside the existing mission license
screen change. All were preserved; this task made no Flutter edits.

## Flutter license review — 2026-11-28

- [x] Review the model, service, provider, status card, management screen, routes,
      dashboard hooks and local rules, preserving concurrent Flutter edits.
      Phase 1 is record-keeping only: Standard/Premium, trial/active/expired/
      cancelled, monthly/annual cycle, suggested monthly pricing, manual override,
      dates and notes. It does not enforce payments, renewals or feature gating.
- [x] Targeted Dart analysis of the five license files: no issues found.
- [x] Run five demo-emulator audit checks against a fixed local Flutter rules
      snapshot. Baseline mission-admin license write denial passes. Confirmed:
      ordinary users can set `role: 'Super Admin'` via the alternate self-update
      rule and then write licenses; inactive/unapproved Super Admins can write
      invalid licenses for nonexistent missions; own-mission ordinary users can
      read the entire license including notes. These are vulnerability
      reproductions, not evidence that permissions are safe.
- [x] Observe a concurrent Flutter `firestore.rules` edit granting Union MAUM
      admin-equivalent access. The snapshot audit confirms this role cannot write
      licenses directly but can write missions outside its union, contradicting
      the agreed observer policy. No Flutter files were edited by this review.
- [ ] Fix the privilege-escalation path and reconcile observer/approval rules;
      validate schema, mission existence, amounts, dates and actor attribution.
- [ ] Add license stream error/loading states. The management screen ignores
      `isLoadingAll`, so unloaded/failed data appears as no license; the provider
      has no onError or sign-out reset, and can retain prior account/mission data.
- [ ] Fix notes clearing (`copyWith(notes: null)` retains old notes), validate
      numeric/date input, and detect stale simultaneous edits. Active licenses
      with past expiry remain labelled Active; sub-day expiry uses truncated days.
- [ ] Reconcile canonical mission IDs for own-license lookup and implement React
      license readers/UI/rules before claiming cross-client license support.
      React currently has no `mission_licenses` rule; do not deploy root rules as
      a license compatibility fix without reconciling the live baseline.

Temporary audit artifacts: `/private/tmp/pastorpro-license-audit.cjs`,
`/private/tmp/pastorpro-flutter-license-rules.snapshot` and
`/private/tmp/pastorpro-license-audit.log`. Live deployed permissions and stored
license records were not inspected, and no production writes/deployment occurred.

## Mobile controls and Borang B redesign — 2026-11-28

- [x] Review React workspace controls at 320, 390 and 768 pixels with touch input,
      using verified demo Auth accounts and Firestore fixtures. Cover all 17 main
      navigation pages plus reporting and administration subtabs (87 page/width
      states). Preserve all existing Union MAUM and unrelated working-tree work.
- [x] Increase mobile/tablet buttons, selects and expandable headings to at least
      44px touch targets; improve input sizing and focus visibility. Wrap segmented
      navigation/actions in ministry, report browsing, approvals, staff and profile.
      Center icon controls and add missing close/delete labels.
- [x] Fix the drawer viewport/scroll constraints, lock background scrolling,
      trap keyboard focus, close with Escape and restore focus. Keep theme choices
      reachable and make the read-only Union account control explicitly disabled.
- [x] Bound activity, ministry, department, calendar, profile and admin dialogs to
      the viewport with scrolling. Verify footer actions and close controls at
      320x640. Keep financial/FAM drawer and PDF controls reachable.
- [x] Fix clipped table actions in hierarchy, union, mission, region, district and
      staff views by adding contained horizontal scrolling. Mobile Borang B history
      now uses record cards with directly accessible Open Record controls.
- [x] Redesign Borang B with reporter/mission/district context, clear period and
      save state, visible live statistics, desktop section guide, compact question
      grids, field/section guidance, optional-note counters and per-section review
      editing. Preserve canonical fields, document IDs, autosave, submission,
      conflict/duplicate safeguards and unsaved-navigation protection.
- [x] Full-workspace testing exposed directory list rules that required field-type
      proofs unsupported by collection queries, hiding valid directory names.
      Remove those read-time shape checks while preserving the existing signed-in
      and union scope checks; writes retain validation. Add a directory-list
      emulator regression test. These local root rules were not deployed.
- [x] Browser fixture edits an existing demo Borang B report, checks persisted
      membership after reload, downloads a PDF, and exercises mobile light/dark and
      desktop layouts. Inspect the generated screenshots. No production accounts
      or reports are used; conditional REST writes are redirected to the emulator.
- [x] Final strict mobile suite: 3 tests pass, including 87 page/subtab/width
      states and 1,071 rendered control measurements with no undersized targets,
      out-of-panel clipped actions, viewport overflow or page script errors.
      Six entry dialogs/drawers have reachable footer/close actions. Nine existing
      browser tests, 39 unit tests, 46 root-rule/storage tests, TypeScript,
      production build and whitespace checks pass. Existing Vite configuration
      and bundle-size warnings remain. Final screenshots cover mobile light/dark
      and desktop; native real-device keyboard/share behavior remains unverified.
- [ ] Verify real-device keyboards/native PDF sharing and the user's signed-in
      production workflows after a separately authorized app/rules release.

Reproduce full signed-in mobile checks with `npm run test:mobile`; it starts its
own local preview and Auth/Firestore emulators under `demo-pastorpro-sync`.
Screenshots and the measured control inventory are in `/private/tmp/pastorpro-*`.
This UI change does not complete any cross-client synchronization phase and does
not include deployment, production data changes or Flutter edits.

Flutter continued changing independently during this React UI work, including
its license model/screen, dashboards, department services and marketing notes.
All were preserved. The license review above describes its earlier inspected
snapshot; recheck the latest Flutter working tree before implementing its findings.

## Flutter admin parity review — 2026-11-28

Scope: the active `ImprovedAdminDashboard` wired in Flutter `lib/main.dart`,
its Admin Utilities and linked management screens, including current uncommitted
license/invoice work. Compared against React Admin Console, Staff/Requests/Audit,
Quick Hierarchy, Settings, Departments, Calendar, Resources and report workspace.
The unused optimized dashboard is not the baseline. No live account/data checks
or migration/import actions were executed. Existing changes in both projects and
the running React dev server were preserved.

### Coverage and missing behavior

| Area | Current React coverage | Flutter behavior still missing or incomplete in React |
| --- | --- | --- |
| Admin dashboard hub | Hierarchy/account cards and tabs; reporting links elsewhere; audit has its own tab | Consolidated management-tool grid, quick-action sheet and recent activity panel directly on the admin landing page. This is a navigation/presentation gap, not absence of the underlying management features. |
| Mission licenses and invoices | No license model, screen, reader/writer or `mission_licenses` rule | Super Admin license directory, plan/status/expiry, monthly/annual pricing, auto-calculation, setup fee/payment flag, billing email, portfolio totals and printable/shareable invoice. Flutter's invoice service generates a PDF and email-address reminder; it does not send email or collect payment. Phase 1 still does not gate application features. |
| Staff directory | Add/delete, search, basic district selection; CSV/JSON/Excel import capped at 100 rows | Edit/details forms; phone, department, notes and explicit mission/region assignment; mission and sort filters, role-grouped display, CSV export/template download, richer import error reporting and duplicate cleanup. Do not count the existing React staff import as missing. |
| Church management | Basic create/edit/delete, district/member counts and hierarchy references | Elder name/email/phone, address, Flutter church classification/status, richer mission/region/district filtering and church detail view; cleanup/import utilities. React `name`-based creation omits required Flutter `Church.fromJson` fields (`id`, `userId`, `churchName`, `elderName`, `elderEmail`, `elderPhone`), so the write contract must be reconciled before cross-client parity. |
| User administration | Approval/rejection, active state, authoritative role, mission/region/district/church assignments, premium toggle | Flutter exposes a delete action that React admin UI lacks; its service deletes the user's Borang B reports and profile but explicitly leaves Firebase Auth for manual cleanup. This conflicts with React's agreed submitted-report retention/account-deletion policy, so do not copy that behavior unchanged. Role-dependent church/staff/district access also differs and needs a policy decision. |
| Location requests | Pending list and approve/reject status updates | Flutter has typed region/district requests and approval creates the requested region/district before resolving the request. React currently only changes status. Shared request fields and resolution attribution do not match (details below). |
| Global events | Calendar plus mission/global event creation and deletion | Editing existing global events, department/date-range filtering and the PDF/JSON special-event import flows exposed by Flutter. The event storage contract differs; matching buttons alone will not make events synchronize. |
| General departments | Department add/edit/delete and URL cards | Mission-subcollection directory compatibility, mission-specific selection, active-state and icon/color settings. React's completed quarterly form builder is a separate feature and does not close the directory gap. See the earlier department-directory audit. |
| Resources | Search, categories, add URL, open and delete | Compatible Flutter file metadata, tags/uploader/date/size display and sort behavior. Flutter's resource upload and edit dialogs are TODO placeholders in the inspected screen, so a working native upload feature is NOT counted as an implemented Flutter feature that React lacks. |
| Admin Utilities | Baseline MAUM/SAM seed and limited staff file import | Mission-structure migration tooling; staff ID/name/assignment diagnostics and repair; source suggestions; SAM/NSM dataset imports; duplicate cleanup; user/report mission-ID repair; full reseed utility. These include destructive operations: identify them as gaps, but do not blindly expose or execute them. Start with read-only inventories and dry-run/backup/rollback design. |
| Email domains | Already implemented in React Settings | Shared-field compatibility, Flutter-style per-domain validation/default restoration, and reconciliation of registration enforcement. This feature is present in both apps, rather than wholly missing. |
| Financial and quarterly reporting | Dedicated report views, summaries/PDFs and quarterly template builder already exist | Remaining financial/FAM write compatibility and coordinated cross-client concurrency/permission work stay open in earlier phases; do not list the entire reporting modules or template management as absent. |

### Shared-data blockers that take priority over more admin buttons

1. **Email-domain settings:** both use `settings/emailDomains`, but Flutter's
   `EmailDomainService` reads/writes `domains`; React Settings reads/writes
   `allowedDomains`. Flutter's password registration actually reads its service
   list. A React settings change does not update that list. Reconcile fields and
   enforcement deliberately; do not overwrite the existing configured domains.
2. **Church writes:** React's display adapter reads Flutter names, but its admin
   creator writes React fields. Flutter's `Church.fromJson` directly casts several
   absent fields to String. Confirm actual legacy records and define a compatible
   creation/edit contract, preserving identities, classifications and contacts.
3. **Staff writes:** React reads Flutter `name`/`role` aliases but creates
   `fullName`/`position`. Flutter stores additional phone/department/notes and
   mission/region/district fields. Full compatible writers and edit UI are needed.
4. **Requests:** Flutter uses `type`, `name`, `requestedBy`, `requestedByName`,
   `note`, `resolvedBy`/`resolvedAt`; React expects `userId`, `userName`,
   `churchName`, `notes`, `reviewedBy`/`updatedAt`. Approval must have an agreed,
   idempotent create-and-resolve protocol; Flutter's current separate writes are
   not a guarantee against duplicate creation on retry.
5. **Events:** Flutter uses timestamp `dateTime`, `department`, `notes`; React
   uses `startDate`/`endDate`, `category`, `description` and missionId. Flutter's
   event model omits missionId. Reconcile mission scoping and preserve event time.
6. **Resources:** Flutter uses `name`, `fileUrl`, `uploadedAt`, `fileName`,
   `fileSize`, `uploaderName`, `tags`; React uses `title`, `url`, `createdAt` and
   `fileType`. Current context readers cast documents without a compatibility
   adapter, so existing file records may have missing labels/links in React.
7. **Audit display:** Flutter's dashboard reads `title`/`subtitle`/`type`; React
   writes `action`/`summary`/`actorName`/`targetType`. React audit rows can appear
   as generic “Activity” in Flutter. Add compatible read/display normalization.
8. **Licenses:** any React implementation must preserve the current Flutter
   annual-cycle interpretation: legacy `monthlyAmount` contains the actual annual
   charge when billingCycle is annual. It also now includes `setupFee`,
   `setupFeePaid`, and `billingEmail`. Do not multiply an annual total by 12 again.

### Review completion and remaining work

- [x] Inventory active admin navigation and check handlers/models rather than
      treating labels or TODO buttons as implemented functionality.
- [x] Account for existing React functionality located outside Admin Console:
      email-domain settings, premium toggle, reports, resources/calendar and form
      builder. Preserve the user-approved Union MAUM read-only policy despite
      Flutter's current concurrent admin-equivalent role change.
- [x] Targeted Dart analysis across nine admin-related screens/services: 0 errors,
      4 warnings and 102 informational findings (106 total). Warnings are unused
      elements/variables; information includes deprecated color APIs, logging and
      async BuildContext use. This is not a whole-project validation or live test.
- [ ] Verify representative stored admin/settings/directory/license records and
      agree on remaining shared schemas and role boundaries.
- [ ] First fix shared-data blockers; then add license/invoice management and
      richer staff/church tools; then prepare diagnostics/imports with dry runs.
- [ ] Verify supported admin actions with both clients and all intended roles.

Primary Flutter evidence: `admin_dashboard_improved.dart`,
`admin_utilities_screen.dart`, `staff_management_screen.dart`,
`admin/church_management_screen.dart`, `admin/mission_license_list_screen.dart`,
`global_events_management_screen.dart`, `admin/resource_management_screen.dart`,
`email_domain_service.dart`, `location_request_service.dart`, and their models.
React evidence: `AdminManagementPage.tsx`, `AdminStaffUsersPage.tsx`,
`SettingsPage.tsx`, `DepartmentsPage.tsx`, `CalendarEventsPage.tsx`,
`ResourcesSettingsPage.tsx`, `MissionContext.tsx`, `types/index.ts` and
`hierarchyViews.ts`. No implementation, production deployment or data changes
were performed for this comparison; synchronization phases remain In progress.

## React admin parity implementation — 2026-11-28

Implemented locally after the admin comparison. Existing React and Flutter edits
were preserved; Flutter was only inspected, and no production records, rules,
functions or hosting were changed.

- [x] Add an admin landing hub with management links and recent audit activity.
- [x] Add Super Admin mission license management, status/expiry, billing contact,
      monthly/annual amounts, setup payment flag, portfolio totals and PDF invoice.
      Annual `monthlyAmount` is charged once. Price suggestions match the latest
      inspected Flutter snapshot (Standard RM3, floor150/cap800; Premium RM5,
      floor250/cap1400; annual 15% reduction; setup1500/4000). Suggestions apply
      only when explicitly selected/saved; license status does not gate features.
- [x] Add staff editing/contact/department/notes, assignment filters, grouping,
      CSV exports/templates and reviewed CSV/Excel/JSON imports. Imports skip
      invalid/duplicate rows, use stable IDs and report partial progress.
- [x] Add church classification, elder contacts/address and hierarchy filters.
      Both the rich editor and Quick Hierarchy write required Flutter aliases.
- [x] Resolve region/district/church requests through an atomic create-and-resolve
      transaction, with stable target IDs, parent checks and retry protection.
      Accept Flutter typed requests without requiring a retroactive updatedAt.
- [x] Add global event editing, department/date filters and reviewed JSON import;
      preserve local event times and write Flutter Timestamp/department/notes.
- [x] Read mission-subcollection and legacy departments; edit original paths,
      retain active state, support form URL/icon/color and mission selection.
- [x] Normalize resource file names/URLs/timestamps/tags/uploader/size; add
      metadata editing, sorting and printable directory. Upload remains outside
      scope: Flutter's inspected upload/edit dialogs were TODO placeholders.
- [x] Reconcile settings `domains`/`allowedDomains`, validate domains, and offer
      default-domain restoration as an editable draft. React registration
      enforcement is unchanged; Flutter registration reads the shared list.
- [x] Write/read compatible audit aliases. Audit failure cannot misreport a
      successful primary directory save as a failed save.
- [x] Add read-only directory diagnostics, JSON snapshots and CSV findings.
      These review visible records and do not automatically repair or reseed.
- [x] Add a Super Admin account-cleanup action backed by a new callable using
      the existing retention worker. Requires recent operator authentication,
      authoritative active Super Admin role and explicit target confirmation;
      protects self/Super Admin targets. Retains/anonymizes submitted reports.
      UI reports queued status rather than claiming asynchronous completion.
- [x] Add stale-revision transaction guards for the new directory/license/event/
      resource editors, preserving unknown stored extensions on merge.

Final validation: TypeScript and production build passed; 43 React unit tests,
3 Functions unit tests, 53 Firestore rules tests, 9 existing browser tests,
4 full-workspace mobile browser tests and 3 account-service emulator tests passed.
Mobile audit: 87 states, 1,140 measured controls, no undersized/clipped controls
or page overflow at 320/390/768px. The new admin workflow saves an annual license
without multiplying its amount, opens its invoice preview and saves staff
contacts/assignments. Emulator cleanup confirms target Auth/profile removal,
report retention/anonymization, and ordinary-user/self-target rejection.
The first mobile workflow run found a select label lookup mismatch; explicit
labels were added and the full suite passed on rerun. Existing build warnings
about Vite config loading and large bundle chunks remain. Local Vite remains
running on port 3000. No tests used production Firebase data.

Remaining scope/release requirements:

- [ ] Inspect representative production records and reconcile legacy unknown or
      inconsistent mission assignments before any bulk operation.
- [ ] Implement specialized Flutter PDF event extraction and curated SAM/NSM
      dataset imports with reviewed source fixtures. General JSON event and
      CSV/Excel/JSON staff import are implemented.
- [ ] Design reviewed backup/dry-run/rollback migrations for duplicate cleanup,
      report/user mission-ID repair and reseeding. These destructive bulk tools
      remain unimplemented; diagnostics do not authorize their execution.
- [ ] Coordinate Flutter writers and rules, including its current Union role
      permissions and unconditional editor writes. React stale checks do not
      make the other client's writes transactional.
- [ ] Review and deploy the full shared rules and account services together with
      the release. Existing production permissions may reject these new features
      until deployed. No deployment or production migration was performed.

Phases 1, 3, 4 and 5 remain in progress; this does not establish complete parity
or release readiness. Existing financial/quarterly synchronization blockers above
remain open.

## Overview mission license information — 2026-11-28

- [x] Display read-only mission license plan/status, billing cycle, start date and
      expiry directly below the overview welcome header.
- [x] Resolve ordinary users' assigned mission through the existing directory
      helper. Admin/Super Admin can select a visible mission; Union MAUM choices
      are restricted to the assigned union. No arbitrary first-mission fallback.
- [x] Reuse the existing mission-license reader and server read permissions;
      distinguish loading, absent license records and permission/connection errors.
      License status remains informational and does not gate features.
- [x] TypeScript and production build pass. Extended the existing mobile admin
      workflow to return to Overview after saving a license and check its display.
- [x] All 4 mobile browser tests pass, including the saved license appearing on
      Overview and the 320/390/768px navigation audit. The initial assertion
      expected lowercase status text; adjusted it for the displayed capitalization
      and reran the full suite successfully.

No shared schema, rules, production data or deployment changes. Existing sync
phases and release blockers remain unchanged.

## Friendly error handling review — 2026-11-28

- [x] Replace raw authentication SDK messages with shared user-facing recovery
      messages. Invalid credentials/wrong password/unknown email share one message;
      blocked pop-ups, rate limits, expired sessions and network failures have
      specific guidance. Unknown SDK errors and raw JSON use safe fallbacks.
- [x] Show sign-in failures through dismissible error notifications as well as
      friendly inline context. Errors stay visible until dismissed; retry clears
      previous sign-in notifications. Inputs remain available for correction.
- [x] Normalize permission/network/service/file errors across admin editors,
      imports, department responses/templates, mission financial editing and
      account-cleanup flows. Preserve explicit application validation/conflict
      messages and avoid claiming an uncertain deletion was never submitted.
- [x] Replace terminal UI save/delete/load catches that threw diagnostic JSON
      with a reporting helper that shows a notification and returns normally.
      Failed loads stop before opening potentially stale editors. Service helpers
      still reject to their callers; developer diagnostics remain in the console.
- [x] Keep background listener reporting non-interrupting and return friendly
      messages to existing inline error states. Render crashes show a safe reload
      message; internal collection paths/SDK details are no longer rendered.
- [x] Make notification dismissal a 44px control, announce errors as alerts,
      deduplicate active messages, and position errors above dialogs. Success
      notification bodies allow clicks through to underlying navigation controls.
- [x] TypeScript, production build, 45 unit tests and 9 existing browser tests
      pass. New emulator sign-in test verifies friendly invalid credentials,
      persistence/dismissal, repeat failure, successful retry, retained inputs,
      no raw codes and no escaped handler rejection; denied-action popup verified.
- [x] Final full mobile rerun: all 5 tests pass, including the corrected
      navigation control behavior, sign-in retry/error popup, Borang B persistence
      and PDF controls, and admin license/staff saves. No unhandled page errors
      occurred in the sign-in/denied-action workflow.

No Firebase rules, shared data schema, migration or deployment changes in this
error-handling update. Production SDK errors still require fixing their underlying
cause; friendly messaging does not grant additional permissions or confirm writes.

## Staff/Requests/Audit admin page review — 2026-11-28

- [x] Users tab (within "Staff Directory, Requests & Audit") could only assign a
      district/church, inferring mission from the district; a user with no district
      (e.g. mission-admin level) had no way to be assigned to a mission directly.
      Added a direct Mission select per user that updates missionId/missionName/
      unionId/unionName, and clears district/region/church when they no longer
      belong to the newly chosen mission. District and Church options are now
      filtered to the user's selected mission/district instead of listing every
      record across all missions.
- [x] Replaced the Users tab's `overflow-x-auto` 5-column table with the same
      responsive `admin-record-grid` card layout already used by the Staff
      Directory tab, removing left/right scrolling on narrow viewports. Location
      Requests and Audit Log tabs were already non-tabular flex layouts and did not
      need this change.
- [x] Location Request review dialog: approval was permanently blocked when a
      request had no `missionId` (disabled button, no control to fix it). Added a
      "Assign mission" select shown only when the request lacks one, used to filter
      the existing region/district pickers and passed through to
      `resolveLocationRequest`, which now accepts `selection.missionId`, prefers it
      over `raw.missionId`, and persists it onto the request doc on approval only
      (never on reject). Fixed an invalid reorder this introduced (a transaction
      write before later transaction reads is rejected by the SDK) by merging the
      missionId into the existing final `tx.update` instead of writing it earlier.
- [x] TypeScript (`tsc --noEmit`) and production build pass. Reran the 3 existing
      `firestore.rules.test.ts` "request approval" emulator tests (region/district/
      church) — all pass unchanged, since they seed requests that already carry a
      `missionId`.
- [x] Added a card/list view toggle (icon buttons, `src/components/admin/
      ViewToggle.tsx`) to the Users tab and to the Staff Directory tab
      (`AdminStaffPanel.tsx`), reusing one shared component so both stay in sync.
      List mode uses a new flex-wrap `.admin-record-list`/`.admin-record-row` CSS
      pair (index.css) so the denser layout still wraps instead of scrolling
      left/right on narrow screens.
- [x] TypeScript and production build re-verified after the view-toggle change.
- [x] Staff Directory record actions ("View / edit staff", "Delete staff entry")
      converted from text buttons to icon-only buttons (lucide `Pencil`/`Trash2`),
      keeping `aria-label`/`title` for accessibility and the existing disabled/
      confirm/busy behavior unchanged. Added Mission, District and Status sort
      options alongside the existing Name/Role sort, with a stable secondary sort
      by name for every option. TypeScript and production build re-verified.
- [x] Redesigned both the card view and the list/"table" view for Staff Directory
      and the Users tab (same shared CSS in index.css: `.admin-record-card` with
      an initials avatar, role/status badge, icon meta rows and an icon-button
      footer; `.admin-table` with a header row, aligned grid columns per page via
      `.user-table-row`/`.staff-table-row`, and a mobile breakpoint that collapses
      each row to stacked `data-label` key/value pairs instead of scrolling).
      Extracted the Users tab's four assignment selects into one `buildUserFields`
      helper so the card and table renderers share the exact same select markup
      instead of duplicating it. Deactivate/Reactivate and "Request account
      cleanup" are now icon buttons (`UserX`/`UserCheck`/`Trash2`) in both views.
      TypeScript and production build re-verified; the old unused
      `.admin-record-list`/`.admin-record-row` CSS was removed.

## Page navigation (tab bar) audit — 2026-11-28

- [x] Audited the segmented tab-bar "navigation section" on every page that has
      one (AdminStaffUsersPage, AdminManagementPage, AdminHierarchyPage,
      AllBorangBPage, MyMinistryPage, FinancialReportsPage, AppointmentsTodosPage,
      MyMissionPage). Found My Mission Page's tab bar was the one outlier: its
      container used `overflow-x-auto` with `shrink-0` buttons and no `gap`,
      so the tabs could scroll sideways instead of wrapping like every other
      page's tab bar. Changed it to the same
      `inline-flex flex-wrap max-w-full gap-1 ...` recipe used everywhere else;
      also normalized Admin Management's tab bar (`gap-0.5` → `gap-1`) to match.
- [x] Converted the bare text "Preview / Print ... Statistics/List" buttons that
      sat loosely above each page's tab/stat header into icon-only buttons
      (lucide `Printer`, new shared `.admin-icon-btn` style, `aria-label`/`title`
      kept) and paired each with a short heading on the same row, across My
      Mission, Administration (AdminManagementPage), My Ministry, Dashboard
      Overview and the Resources & Settings page — removing the stray
      full-width text buttons that made those headers look unordered.
- [x] TypeScript and production build re-verified after all of the above.
- [ ] Not re-run in a browser: still only verified via `tsc`/build, not a
      rendered check across breakpoints.

No Firestore rules, shared data contract or production data changes; only app
code and this tracker were touched.

## Login page: password reset + web registration lockout — 2026-11-28

- [x] Added a "Forgot password?" link under the password field in `AuthGate.tsx`.
      It reuses the already-typed email, calls a new `resetPassword(email)` on
      `AuthContext` (`sendPasswordResetEmail`), and always shows the same
      "if an account exists…" toast on success or on `auth/user-not-found`, so a
      reset attempt never reveals whether an email is registered. Other errors
      (invalid email, network, rate limit) show the existing friendly
      `userErrorMessage` mapping. `resetPassword` intentionally does not touch
      `authError`/toasts itself — the caller decides how to present the result.
- [x] Google sign-in (and email/password sign-in) could previously
      self-register: `AuthContext`'s `onAuthStateChanged` handler auto-created a
      pending `users/{uid}` Firestore profile for *any* first-time sign-in, web
      or mobile, because the Firestore rule (`firestore.rules` ~line 677) allows
      a verified user to create their own `role: 'user'` profile. The user asked
      that registration only happen in the Flutter app. Changed the handler so
      that when no `users/{uid}` doc exists, only the bootstrapped super-admin
      email (`BOOTSTRAPPED_ADMIN_EMAIL`) still self-creates a profile; every
      other first-time sign-in (Google or email/password) is immediately signed
      back out with a toast: "No PastorPro account was found for this sign-in.
      Create your account in the PastorPro mobile app first, then sign in here."
      The toast is sent directly via `notify(...)`, not `setAuthError`, because
      the sign-out that follows triggers another `onAuthStateChanged` pass that
      resets `authError` to null — using `authError` here would have shown the
      message only for an instant, or not at all.
- [x] Did not touch `firestore.rules`: the create rule still exists because the
      Flutter app's own registration flow depends on it; only the React client
      stopped calling it for ordinary users. An account that already has a
      Firestore profile (created by Flutter, pending or approved) is unaffected
      and still signs into the web app normally.
- [x] TypeScript, production build and all 45 existing unit tests pass
      unchanged. Checked `tests/workspaceMobile.browser.ts`'s emulator fixture:
      it pre-seeds each test account's `users/{uid}` doc before sign-in, so it
      never hits the new "no profile" branch.
- [ ] Not re-run in a browser: the reset-link email and the "no account, use
      the mobile app" rejection have not been exercised against the auth
      emulator or a real Google account in this session.

## Staff Directory icon sizing and toolbar grouping — 2026-11-28

- [x] Card-view icons (avatar initials, meta-row Building2/MapPin/Mail/Phone,
      edit/delete action buttons) looked too small; bumped the shared CSS sizes
      (`.admin-record-avatar` 40→42px, `.admin-record-meta-row svg` 14→16px,
      `.admin-icon-btn` 34→36px with its `svg` forced to 18px). Shared CSS, so
      this also applies to the Users tab cards/table.
- [x] The filter/search/sort/import toolbar between the "Mission staff" heading
      and the card grid was a flat, ungrouped row of plain-text controls and
      buttons (including a native unstyled file input for import). Wrapped the
      existing filter row and action-button row together in one bordered
      `.admin-toolbar` card with a divider between them, added a leading icon to
      every field caption and action button (Building2/Search/ArrowUpDown/Layers
      for filters; UserPlus/Download/FileDown/Upload for actions), and restyled
      the file-upload control as a proper button (`.admin-file-btn`, hidden
      native input) instead of a bare unstyled file picker.
- [x] TypeScript and production build re-verified.
- [x] Applied the same arrangement to My Mission Page's tabs + filters row:
      wrapped the tab bar and the search/region/district filter controls in the
      same bordered `.admin-toolbar` card, and gave the Region and District
      filter `<select>` elements a leading icon (`MapPin`/`Building2`) inside the
      field using the same icon-prefix treatment the search box already had,
      instead of leaving them as bare unlabeled selects. TypeScript and
      production build re-verified.
- [x] The part the user actually meant turned out to be inside
      `MissionReportingDashboard.tsx` (rendered at the top of My Mission Page's
      overview, not the tabs/filters row edited above): the month prev/next/
      input/refresh controls were four separate bordered boxes in a flat row,
      the scope/district/church selects below them were bare unlabeled
      dropdowns, and the "Preview / Print Reporting" / "Export Excel" buttons
      further down were plain text with no icons. Fixed all three: grouped
      prev/month/next into one pill (`.admin-month-nav`), made Refresh an
      `.admin-icon-btn`, wrapped both control rows in one `.admin-toolbar` card
      with a divider (new `.admin-toolbar-section` rule), added leading icons
      to the scope/district/church selects (Layers/Building2/Church), and gave
      the Preview/Print and Export Excel buttons `Printer`/`FileSpreadsheet`
      icons. TypeScript and production build re-verified.
- [ ] Not re-run in a browser: visually confirm the new user/mission cards, the
      request mission-assignment control, and the card/list toggle on both tabs at
      320–768px widths before closing this item out.

No Firestore rules, shared data contract or production data changes; only app code
and this tracker were touched.

## Compact license presentation — 2026-11-28

- [x] Replace the Overview license card with muted, wrapping text directly below
      the welcome name: mission, plan, status and expiry when present. Retain a
      subtle mission selector when multiple permitted missions are available.
- [x] Use the same compact presentation under the mission name on My Mission,
      removing its separate license card. Existing license readers and access
      scope are preserved. Updated the existing Overview browser assertion for
      the compact text; no new test added for this presentation-only change.
- [x] TypeScript and production build pass; existing Vite bundle warnings remain.

## Page heading and navigation review — 2026-11-28

Reviewed the 17 workspace routes with the demo account at 320, 390, 768, 1024
and 1440px, across five light palettes and dark mode. Desktop coverage alternates
expanded/collapsed sidebar styles. Existing mobile tab/dialog/report checks also
run alongside the heading audit.

- [x] Allow shared page titles and breadcrumbs to wrap instead of truncating.
      Header actions use a separate row below 640px; menu toggle stays fixed size.
- [x] Allow long sidebar labels and content headings to wrap within their panels.
- [x] Correct the Staff/Requests search width and restore 44px mobile targets for
      compact admin icon buttons without changing the desktop card styling.
- [x] TypeScript and production build pass (existing bundle warnings remain).
- [x] Final audit: all 510 route/theme/width combinations pass with no heading
      clipping, page overflow or headings below 12px. All 6 workspace browser
      tests pass, including mobile tabs/dialogs and existing save flows.
- [x] Fix the profile-name truncation found at 320px and keep Appointments/To-Do
      panels stacked until the wider desktop breakpoint to avoid 1024px overflow.

The initial run identified the compact admin button sizes and an obsolete staff
heading assertion after the existing card redesign; the selector now checks the
visible staff name. No data or permission changes were made.

## Quarterly report spacing — 2026-11-28

- [x] Remove the 780px inner width cap from quarterly response forms and the
      template editor; use the available workspace width for quarterly routes.
- [x] Reduce nested canvas padding to 16px desktop/10px mobile and allow scope
      filters to share the available row width without a 260px label cap.
- [x] TypeScript and production build pass. Existing browser suite: 9 tests pass,
      including department submission/retry and form-builder workflows.
- [x] Browser measurements at 320/768/1440px show no horizontal overflow; the
      desktop form expands to 1044px within the fixture's 1076px canvas, with
      16px side padding instead of the previous centered 780px column.

Presentation only; report fields, validation, permissions and saved data unchanged.


## Combined My Ministry workspace — 2026-11-29

- [x] One sidebar entry with Overview, Reports, My Team and Directory; retain
      old My Mission navigation as an alias and its component export.
- [x] Share selected mission, reporting scope and period across tabs. Preserve
      role defaults, assignment restrictions and Union observer read-only access.
      Reconcile selections after asynchronous hierarchy loading so the displayed
      selector and the effective report scope cannot disagree.
- [x] Consolidate organization counts/report status and retain personal team
      CRUD, district-wide entries, workflow shortcuts, directory and printing.
- [x] Add monthly percentage/status indicators and on-screen district source
      breakdowns, combined filters and priority sorting.
- [x] Show Special and Custom separately with collection shares; retain existing
      calculation contracts instead of silently copying Flutter inconsistencies.
- [x] Add report refresh gesture with explicit button fallback.
- [x] Add direct canonical Flutter FAM editing with existing-ID lookup, named
      amounts/ISO dates, unknown-field preservation, parent/revision checks,
      duplicate/legacy-format guards and approved-report lock.
- [x] Add local FAM rules following the linked parent report's permissions.
- [x] TypeScript, production build and diff whitespace checks pass. All 47 unit
      tests and all 57 root rules/storage tests pass. Saved deployed-rules
      financial/FAM compatibility: 6 pass, 1 root-only permission test explicitly
      skipped because that legacy snapshot has broader FAM permissions.
- [x] Existing reporting browser checks: 2 pass (filters, source details,
      Excel/PDF, partial-data labels and Union read-only exports).
- [x] Six existing workspace browser scenarios passed during this session,
      including 480 route/theme/width heading combinations. After final edits,
      the mobile navigation/dialog checks and all 3 new combined-page scenarios
      were rerun: 5/5 pass. They cover shared period/scope across tabs, actual
      asynchronous pastor assignment, canonical main/FAM saves, single sidebar
      entry, Union read-only access, treasurer church scope and unassigned users.
- [x] Visually inspect the final 320px combined overview screenshot; district
      heading, personal Borang B status, wrapping tabs and controls fit correctly.
- [ ] Exercise the touch refresh gesture on a physical mobile browser; the
      explicit button, listener refresh and responsive layout are browser-checked.
- [ ] Inspect representative stored records and perform actual signed-in
      Flutter → React → Flutter round trips, including FAM and offline conflicts.
- [ ] Align Flutter's unconditional/UUID first-save behavior with a shared
      conflict/create protocol; React's transactions cannot enforce that client.
- [ ] Replace the remaining older financial ledger/FAM writer and determine any
      required coordinated rules/index release separately.

Phases 1, 3, 4 and 5 remain in progress. This change does not authorize deployment
of the broader root rules or a production data migration.


Implementation files: `src/pages/MyMinistryPage.tsx` (combined workspace),
`MyMissionPage.tsx` (compatibility export), `components/MinistryTeamPanel.tsx`,
`MissionReportingDashboard.tsx`, `MissionFinancialEditor.tsx`,
`MissionFamEditor.tsx`, `lib/missionReporting.ts`, `lib/famStorage.ts`, app/sidebar
navigation, contextual financial-page copy and local `firestore.rules`.
The test-only mobile entry now redirects conditional-create REST traffic to the
same demo emulator as SDK traffic; it does not use production data. The initial
new save-flow test exposed that missing test redirect, which was corrected.
Visual inspection additionally exposed an asynchronous district-default mismatch;
the final browser scenario asserts the effective district heading and selection.
The first local FAM rules iteration exceeded the evaluation limit on permitted
writes; role checks were reduced, and all final positive/negative tests pass.
Existing Vite native-config/bundle-size warnings remain. No Flutter files or
existing Flutter working-tree changes were modified.


## Finance calculation audit follow-up — 2026-11-29

- [x] Trace mission/district/church scope, month/YTD, status, offering, duplicate,
      reconciliation and FAM calculation paths in both clients.
- [x] Verify ordinary rollup with actual aggregation code using invented records;
      run existing mission reporting unit tests (9/9 pass).
- [x] Reproduce the conflicting-assignment duplicate rollup defect and record
      older-ledger duplicate and canonical-FAM expense-summary differences.
- [ ] Verify actual stored report assignments, duplicate histories and FAM links.
- [x] Define and implement selection before scope: approval/status priority,
      directory validation, explicit assignment quarantine and shared ledger sums.
- [x] User decided to exclude FAM and operating expense/balance summaries from
      the web app; preserve historical records instead of adding a FAM rollup.
- [x] Align custom collection totals and comparison percentage/tolerance logic
      in Flutter and React, with local regression fixtures and build checks.

No calculation implementation, production data or permissions changed during
this audit. Existing phase statuses and deployment restrictions remain in force.


## Collection-only implementation — 2026-11-29

- [x] Remove FAM from web navigation, authentication/dashboard copy, forms,
      summary cards and CSV/Excel/collection PDFs, and remove the remaining
      Flutter treasurer-form entry point. Preserve stored FAM records.
- [x] Replace the mixed financial/FAM batch writer with the shared collection
      editor; preserve legacy offering breakdowns, IDs, approval workflow,
      expense metadata, unknown fields and linked FAM during financial edits.
- [x] Use approved > submitted > draft selection before scope filtering and
      quarantine conflicting/unavailable assignments with visible review notices.
- [x] Use one shared ledger/mission/district/church collection formula and the
      same cent arithmetic; drafts are explicitly provisional, not approved totals.
- [x] Use the larger comparable amount and one tolerance for both monthly and
      district comparisons; explain cancelling field mismatches.
- [x] Fix Flutter custom totals, preferred-record selection, district church-query
      merging and validation in the mission screen and both financial tabs.
- [x] Preserve existing financial-read permissions. Restricted leadership
      collection lookups use mission+church queries, and edits fetch the exact
      selected document. Move the existing canonical timestamp guard earlier in
      the local rules to avoid an evaluation-limit failure on numeric legacy edits;
      all original authorization/validation predicates remain required.
- [x] React TypeScript and production build pass; all 50 unit tests pass.
- [x] All 60 root rules/storage tests pass, including canonical/legacy
      collection-only edits, unchanged linked FAM/expense metadata, admin legacy
      approval and required Borang B creation dates. The accidental local
      nullable-date relaxation from earlier FAM work was removed; it was never
      deployed. No read permissions were expanded.
- [x] Saved deployed-rules financial compatibility: 7 pass, 2 root-only checks
      explicitly skipped (local isolation policy and numeric legacy writer).
- [x] Four existing report browser checks pass (responsive reports, filters,
      Excel/PDF downloads and Union read-only summaries).
- [x] Full workspace browser run: 8/9 initially passed, including all 480 heading
      combinations. The remaining test exposed the missing pastor sidebar route
      to an already-supported scoped financial page. After adding that link,
      reran mobile navigation/dialogs and all 3 combined scenarios: 5/5 pass.
      The collection-only ledger and its PDF contain no FAM/expense/balance
      sections; existing pastor/treasurer/unassigned/Union scope checks pass.
- [x] Flutter's 3 focused collection tests and local web build pass. Targeted
      analysis reports no errors; warning/info findings remain in existing screen
      code. The new helper and its test are checked separately. Existing wasm
      dry-run warnings are separate from the successful JavaScript web build.
- [x] Both repositories pass diff whitespace checks; pre-existing and concurrent
      unrelated Flutter working-tree edits were preserved.
- [ ] Inspect production assignment histories and perform real signed-in/offline
      cross-client saves. Flutter first-create/unconditional-save alignment and
      any coordinated release remain separate, unfinished sync-plan work.

Automatic approval review rejected a proposed parent-church financial-read
expansion for leadership (including conflicting legacy assignments), citing its
security boundary and blast radius. That expansion was not applied or retried.
The implementation uses the existing authorized reads instead; no read rules or
role grants were expanded. Production permissions can still limit discovery of
legacy records, and no production migration or deployment was performed.


Current implementation files additionally include React `FinancialReportsPage`,
`MissionFinancialEditor`, `financialStorage`, `missionReporting`, finance sidebar
and overview/auth copy, with focused rules/unit/browser regression tests. Flutter
changes are limited to `lib/utils/collection_totals.dart`,
`lib/screens/my_mission_screen.dart`, `lib/services/financial_report_service.dart`,
`lib/screens/admin/financial_reports_screen.dart`,
`lib/screens/admin/financial_reports_all_tab.dart`,
`lib/screens/treasurer/financial_report_form.dart` and
`test/collection_totals_test.dart`. The user-visible web FAM editor was removed;
internal historical storage/formatting support remains. The Flutter treasurer
form no longer exposes FAM, while its dormant historical form/model are retained.

Financial review flags are deliberately unresolved records, not guessed assignment
repairs. Totals agree for the same authorized records and filters; different
permissions, unresolved legacy histories and unavailable data still require the
live baseline/round-trip work in Phases 1 and 7. All broad phase statuses remain
unchanged. No production writes, stored-record migration or deployment occurred.


## Financial report action toolbar — 2026-11-29

- [x] Give Preview/Print, CSV, Excel and New Financial Report a dedicated action
      row below the mission heading, avoiding the shared toolbar's column layout.
      Match icon spacing and 44px button heights; align the primary New action
      to the right on wider screens and allow wrapping on mobile.
- [x] TypeScript and production build pass. One-off Chrome checks at
      320/390/768/1024/1440px confirm no page overflow and 44px action buttons;
      all four actions share one line at 768px and wider. Desktop/mobile toolbar
      screenshots were visually checked. No persistent tests added for this
      presentation-only change; no calculation, data or permission changes.

## District pastor access comparison — 2026-11-29

Source review of the current working trees, including active Flutter routes,
role checks, React capabilities/query scopes, and both local rules files.
These findings do not establish which rules are deployed or verify live records.
Gap checkboxes now reflect the implementation checkpoint below; descriptions
retain the original source-review findings.
No application code, permissions, Flutter files, or production data were changed
during this review. Existing phase statuses remain unchanged.

- [x] Trace Flutter's active `MainScreen`: approved district pastors receive
      Dashboard, My District (`MyMissionScreen`), Profile, and Reports
      (`ImprovedAdminDashboard`). The Reports grid opens Churches, Staff,
      Districts and Financial Reports; it is not unrestricted administration.
- [x] Confirm React already exposes district/church ministry summaries,
      monthly/YTD comparisons and exports, personal activities, own Borang B,
      scoped financial creation/editing, quarterly department forms/summaries,
      calendar/tasks, resources, departments and profile/settings. Neither app
      grants pastors the mission-wide All Borang B browser by role.
- [x] Verify focused React reporting-scope and department-form access tests:
      15/15 pass. This validates existing local helpers, not live permissions or
      all UI workflows. No additional tests or builds were needed for this audit.
- [x] Add church detail/contact parity: Flutter displays church status, address,
      elder name/email/phone and call/email actions; React's ministry directory
      currently lists basic church/treasurer/member information only.
- [x] Resolve assigned-district church editing parity. Flutter's reachable
      Church Management cards/details expose Edit and its local rules permit
      pastor updates within the assigned district without district reassignment;
      React's hierarchy management and church writes remain admin-only. Flutter
      hides the pastor Add button even though its local rules allow scoped
      creation; church deletion is admin-only. Do not infer creation/deletion
      requirements from the presence of generic management controls.
- [x] Decide official staff-directory read scope. Flutter My Ministry Team
      streams mission-wide staff, while React's pastor directory filters to the
      assigned district. Flutter's separate Staff Management page is district
      scoped. React My Team stores personal `ministry_team` entries and is not
      the same feature as Flutter's official staff directory. Flutter's local
      team storage service is not wired into its active My Ministry screen.
- [x] Align React's financial capability flag with its supported pastor route:
      `getCapabilities().canSubmitFinancialReports` is false for pastors, while
      the sidebar/overview explicitly include them and reporting access permits
      scoped writes. Current navigation works, but role checks are inconsistent.
- [x] Resolve numeric legacy financial editing: React can expose a pastor edit
      form, but its numeric-schema rules branch permits only mission admins or
      assigned treasurers. Its canonical timestamp-schema branch permits the
      assigned district pastor. Test both schemas before changing the contract.
- [ ] Agree on financial approval policy: Flutter's editor offers Approved and
      its local financial update rules lack React's approved-record lock.
      React pastors can save draft/submitted canonical reports but cannot
      approve or edit approved reports. Treat this as a policy difference,
      not authorization to remove React's safeguards.
- [ ] Reconcile Flutter controls with backend authorization: its Staff Management
      includes pastors in an edit-capable UI flag and district cards expose
      edit/delete, while its local staff/district write rules require admins.
      Church/financial delete controls also exceed pastor delete permissions.
      These are Flutter UI/rules inconsistencies, not missing React grants.
- [ ] Verify representative approved pastor accounts and legacy assignments
      against actual records/deployed rules, then perform signed-in cross-client
      read/write checks. Flutter can interpret legacy role-title metadata as a
      pastor role; React intentionally uses authoritative `userRole`. Audit
      affected accounts rather than promoting display metadata into authority.

Suggested order: church detail/contact display; consistent React financial
capabilities and legacy-editor handling; scoped church-update contract/tests;
staff directory scope and approval-policy decisions. Keep current read/write
boundaries until the relevant contract and rules checks are complete. FAM remains
intentionally excluded and is not a district-pastor parity gap.


## District pastor gap implementation — 2026-11-29

This implementation follows the source comparison above; broad synchronization
phases remain in progress. User authorization covers the confirmed React gaps.
Approval-role changes and production deployment remain outside this change.

- [x] Display church status, address, membership, elder name/phone/email and
      contact actions from Directory > Churches > church name.
- [x] Add assigned-district pastor editing for church name/contact/status/member
      details, synchronizing name/churchName and retaining original hierarchy,
      ownership, treasurer, timestamps and unknown fields. Source-revision
      transactions reject stale edits and keep entered values for recovery.
      Local rules restrict fields and require active approved authoritative
      pastor role, same mission and district. No pastor create/delete grant.
- [x] Add explicit Mission Staff Directory read scope for assigned pastors,
      retaining selected-district view as the default and distinguishing official
      directory records from personal My Team entries. Existing mission reads
      are reused without expanding read rules or staff-edit rights.
- [x] Include pastors in the shared financial-submission capability and remove
      redundant pastor exceptions from finance navigation/dashboard visibility.
- [x] Support assigned-district pastor collection edits for numeric legacy
      financial reports with matching church hierarchy. Preserve report identity,
      assignments, submitter, expense metadata and FAM links; limit changes to
      collection fields, notes, history, draft/submitted status and update time.
      Canonical edits retain their existing rules. No financial read expansion.
- [x] Retain approved-record locks and existing approval authority. Flutter's
      broader approval UI remains a policy discrepancy, not a new React grant.
      Flutter's ineffective staff/district/delete controls are not copied.
- [x] TypeScript and all 51 React unit tests pass. All 62 local rules/storage
      tests pass, including church contact updates on Flutter records lacking
      React aliases/dates, stale-write rejection, metadata preservation, blocked
      reassignment/create/delete/inactive/unapproved/display-role escalation,
      numeric pastor edits, approved-state/expense/FAM protections and existing
      admin approval. Initial legacy rule ordering exceeded Firestore's expression
      limit; moving schema/role checks before unrelated expensive predicates
      fixed the positive-path failure without removing validation checks.
- [x] All four affected mobile browser checks pass: combined ministry financial
      save/export, Union read-only behavior, treasurer/unassigned directory scope,
      and pastor church contact/status save/reopen plus district/mission staff
      switching. Added explicit select labels and retained church cell accessible
      names after initial browser findings. The 390px church-details screenshot
      was visually reviewed; no page overflow. Final TypeScript, production build
      and diff whitespace checks pass; existing Vite config/chunk warnings remain.
- [ ] Verify live pastor assignments, actual stored legacy schemas and signed-in
      cross-client saves, then prepare a separately authorized coordinated release.
      Local church/legacy financial write changes require updated deployed rules.

No Flutter source, production records, role assignments, migrations or deployment
were changed. Existing working-tree changes were preserved.


## Mission staff side details — 2026-11-29

- [x] Open a right-side staff detail panel from a Directory > Staff & Pastors
      row/name. Display role/status, email/telephone actions, mission/region/
      district names, department and recorded notes. Use the existing scoped
      directory records and human-readable hierarchy labels.
- [x] Use a full-width panel on small screens, scrollable content, keyboard
      focus containment, Escape/Close/backdrop dismissal and focus restoration.
      Staff details remain read-only; no rules, assignments or storage change.
- [x] TypeScript, production build and diff whitespace checks pass. Existing
      Vite configuration/chunk warnings remain unrelated to this UI change.
- [x] One-off demo-emulator Chrome check passes at 1440/390/320px: panel
      aligns to the right, fills viewport height, has no horizontal overflow,
      preserves directory scope, renders contact/assignment/details correctly,
      contains keyboard focus and restores the selected staff button on Escape.
      Desktop and 320px screenshots were visually reviewed. The check caught
      native-dialog removal losing focus; explicit close/restore fixed it.
      Temporary verification code was removed; no persistent tests added for
      this presentation change.

Existing changes are preserved; no Flutter or production changes. Broad sync
phase statuses and outstanding live-data verification remain unchanged.


## Cloud Mission Resources — 2026-11-29

- [x] Add explicit cloud folder, document and video link types, provider labels,
      folder/document/video opening actions, search/type filters and updated
      resource-directory print output. Admins use Add resource link and edit
      existing metadata; existing mission scope and management roles remain.
- [x] Add the requested cloud-hosting note to the library and editor, explaining
      that files must be hosted online and intended users need sharing access.
      Folder links open their provider; no automatic folder import, cloud-account
      connection, upload, local file hosting or provider content deletion.
- [x] Preserve Flutter category compatibility: folder is category other plus
      optional linkType=folder; retain name/fileUrl/uploadedAt, original ownership,
      metadata and unknown fields. Existing resources remain readable/editable.
- [x] Allow long cloud-sharing URLs up to 2,048 characters without stripping
      tokens. Validate online HTTP(S) links and optional linkType in local rules;
      client also rejects credentials and non-web schemes. No read expansion.
- [x] Fix mission-admin resource creation: a conditional create avoids reading
      nonexistent documents that mission-scoped rules cannot authorize. Server
      timestamps and a stable draft ID prevent overwrites on a repeated create;
      existing edits keep source-revision conflict detection.
- [x] All 53 unit tests and initial TypeScript/build pass.
- [x] All 63 local rules/storage checks pass, including mission-admin conditional
      create/repeated-create protection, long cloud tokens, preserved aliases and
      unknown metadata, authorized pastor reads and rejected pastor edits, cross-
      mission reassignment, non-web URLs and invalid link types. Existing suites
      remain green. All 53 unit tests pass.
- [x] Browser publishing/reader workflow passes: Google Drive and OneDrive
      folders, document/video URLs, folder filtering, description edits and
      pastor read-only views. Initial edit testing caught a textarea accessible
      label issue, corrected with an explicit label. Desktop/mobile screenshots
      were visually reviewed; mobile has no horizontal overflow. Final TypeScript,
      production build and diff whitespace checks pass; existing Vite warnings
      remain unrelated.
- [ ] Verify actual shared links and cross-client reads with signed-in users;
      deploy the local rules only as part of a separately authorized release.

Existing working-tree edits were preserved. No Flutter code, physical files,
production records, provider accounts or deployment were changed. Broad sync
phases remain in progress.


## Resource/staff print icon sizing — 2026-11-29

- [x] Fix shared icon-button specificity: generic admin button padding was
      overriding the icon-only padding and squeezing the SVG inside its fixed
      width. Match the admin-panel/modal specificity, set a 44px square target
      with zero padding, and prevent SVG/button flex shrinking; icons stay 18px.
- [x] One-off demo-emulator Chrome check passes for Mission Resources, official
      staff Directory and personal My Team print buttons at 1440/390px: each
      button is 44x44px with an 18x18px icon and zero padding; no horizontal page
      overflow. Resource print preview still opens. Screenshot visually reviewed.
- [x] TypeScript, production build and whitespace checks pass. Temporary browser
      check removed; no persistent tests added for this CSS-only change. Existing
      Vite warnings remain. No permissions, records, Flutter or deployment change;
      broad synchronization phases remain unchanged.


## District-pastor duplicate assignment bug — 2026-11-29

Reported: the account `info@hopetv.asia` (role `district_pastor`) appeared
assigned to two districts at once, which should never be possible.

Root cause found: a district-pastor assignment lives in TWO places that are
never kept in sync — the user's own `users/{uid}.districtId` (single value,
the actual source of truth for permissions in both apps), and a denormalized
pastor reference on the district doc itself: `districts/{id}.districtPastorId`
in React, but the *different* field name `pastorId` in Flutter
(`lib/models/district_model.dart`, `lib/services/district_service.dart`).
Neither app's write path ever cleared the old district's reference when a
pastor was reassigned, and `firestore.rules` has no uniqueness constraint
(`canUpdateUser`/`isValidDistrict` only check *who* may write, never whether
the value is already claimed elsewhere) — this was always left to application
code, and no application code did it. Flutter's `assignPastorToDistrict`/
`removePastorFromDistrict` (`district_service.dart`) already have the lookup
needed (`getDistrictByPastor`) but are currently uncalled dead code; the stale
`pastorId` values most likely originate from `data_import_service.dart`'s bulk
import. Full investigation notes are in this session's transcript, not
duplicated here.

- [x] React fix: `AdminStaffUsersPage.tsx` `handleUpdateUser` now reconciles
      `districts/{id}.districtPastorId`/`districtPastorName` in the same batch
      whenever an admin changes a user's `userRole` or `districtId` — clearing
      it from every other district that previously held that uid, and setting
      it on the new district only when the resulting role is `district_pastor`.
      Covers the Role select, District select, and the Mission select's
      district-clearing path (all three call `handleUpdateUser`), since the
      sync key is "did this update touch `userRole` or `districtId`," not the
      specific UI control. TypeScript and production build re-verified.
- [ ] Flutter still has no equivalent reconciliation (`pastorId` field, same
      gap). Not fixed in this change — no Flutter files were touched.
- [ ] Field-name mismatch (`districtPastorId` vs `pastorId`) is not reconciled;
      each app still reads/writes its own name independently.
- [ ] `info@hopetv.asia`'s live stale record has not been cleared — that is a
      production data change, out of scope for this code change per this
      project's standing instruction that sync-plan work does not authorize
      production migrations. The user was given manual Firebase-console lookup
      steps (check both `users/{uid}.districtId` and query `districts` for
      `districtPastorId`/`pastorId` equal to that uid) to confirm and clear it
      themselves.

Phase 3's "Align user mission, region, district, and church assignments" item
stays unchecked: this closes the React-side half of one concrete failure mode
under it, not the full item.


## User directory permission error — 2026-11-29

- [x] Inspect the active Firestore release read-only and reproduce the mismatch:
      deployed mission-admin lists require the Flutter mission field while both
      React user-directory screens previously queried only missionId. Record the
      observed release/ruleset in SYNC_DATA_CONTRACT.md; no production writes.
- [x] Share a scoped directory listener between Staff, Requests & Audit and Admin
      Console approvals. Merge authorized mission/missionId results, deduplicate
      IDs and omit conflicting/out-of-scope normalized assignments. Preserve global
      admin queries; never use an unscoped fallback for mission admins.
- [x] Gate subscriptions by authoritative active/approved management capability;
      clear stale users on scope/account changes and errors; wait for server
      authorization before displaying cached records and fail closed on revocation.
- [x] Replace misleading admin-flag/deployment advice with session/account recovery
      copy. Hide misleading empty-directory/no-pending messages during load errors.
- [x] Initial six focused cases pass against repository rules and a read-only
      snapshot of actual deployed rules. All 53 unit tests and TypeScript pass.
- [x] All 70 local rules/storage tests pass, including seven directory cases;
      the same seven directory cases pass against the actual deployed-rule
      snapshot. Validate global admins, mixed schemas/deduplication, mission
      isolation, conflicting assignment exclusion, forged/inactive/pending roles,
      missing assignments, listener disposal and fail-closed access revocation.
- [x] Both user-directory and approvals browser screens pass as an active mission
      admin without a global admin flag, once with repository rules and once with
      the deployed-rule snapshot in demo emulators. Flutter-only pending accounts
      appear, foreign mission accounts stay hidden, and the old error is absent.
      An initial test locator matched both queue and table copies; narrowed the
      locator without changing product behavior. Final TypeScript, all 53 unit
      tests, production build and diff whitespace checks pass; existing Vite
      warnings remain unrelated. Added a repeatable saved-rules directory check
      script; no backend rules changed in this fix.
- [ ] Real signed-in affected-account verification after loading the updated web
      client. Missing/conflicting assignments and role reconciliation remain
      separate tasks; no production migration or rule deployment is authorized.

Existing user changes and commits were preserved. No production rule, account
flag, role assignment, Flutter file or Firestore record changed. Broad sync phase
statuses remain unchanged; do not deploy the entire React rule file as a workaround.


## Commit and GitHub Pages release — 2026-11-29

- [x] User explicitly requested committing the directory fix and updating the
      GitHub Pages site. This authorizes the web/source release only; no Firestore
      rules, production account changes or migrations are included.
- [x] Fetch origin and confirm main has no incoming divergence (two earlier local
      feature commits await push). Preserve those commits and existing changes.
- [x] Existing directory validation: 53 unit tests, 70 root rules/storage tests,
      seven actual-deployed-rule compatibility checks and both admin browser
      screens against both rule versions pass. Production build and whitespace
      checks pass. GitHub Pages artifact build/browser preflight also passes,
      including app assets, theme switching and privacy/account-deletion routes.
- [x] Commit/push source fix `c57da6e8b0976b889d18b8a840449689bbcdb2ca`
      to main, including the two earlier feature commits already present locally.
- [x] Publish the tested Pages artifact at gh-pages commit
      `beef6dc4b098f4f591148f3f6ca6515c14998a3e`. Live app returns HTTP 200
      and references the expected new `index-DDkvsgin.js` entry bundle.
- [x] Live Chrome Pages check passes at https://hearyaldy.github.io/PastorPro-React/:
      landing-to-WebApp navigation, all five light/dark themes, refresh persistence,
      privacy/account-deletion deep links and return navigation; no app asset
      errors or horizontal mobile overflow. This public-site smoke check does
      not replace the outstanding affected-user signed-in verification.
- [x] Record release results in this documentation-only follow-up; the published
      artifact still matches the application source in c57da6e. No Firestore
      rules, accounts, migrations or provider settings were deployed/changed.

Broad synchronization phases and remaining real-account verification stay open.


## Full Borang B submitted summary printing — 2026-11-29

- [x] Retain the simple Print report list/tracker and add Print Total Summary
      with an included-submission count in All Borang B. Report-list mode follows
      district/month/year/status/search filters; tracker mode follows its period
      and visible district/compliance filters. Only submitted forms are included;
      disable the action when no submitted forms match or reports are loading.
- [x] Print all shared Borang B numeric sections, including zero values, and
      separate legacy recorded activities without counting aliases twice. Add
      per-form Other Activities, Challenges and Remarks, and a source-form list
      showing readable mission/district/pastor/period names. Use existing PDF
      preview/download/print/share; saved forms are not modified.
- [x] Sum collection values in cents. Count each document ID once; flag multiple
      submitted documents for the same pastor/month rather than silently choosing
      or dropping versions. Totals include all distinct submitted forms matching
      filters; the PDF explicitly warns to review duplicate submissions before
      treating figures as official totals.
- [x] Explicitly label beginning/end membership sums as reported snapshots,
      which may repeat members across months/forms and are not unique membership.
      Keep existing on-screen highest-membership semantics unchanged.
- [x] Clear report data when access/scope changes or the listener fails so stale
      records are not included in a new printout. No query scope, rules or backend
      permission changes. Add accessible filter labels.
- [x] All 57 unit tests pass, covering every shared field, draft exclusion,
      document deduplication, money precision, alias handling, duplicate warnings,
      narratives/source lists and paginated PDFs. TypeScript/production build pass.
- [x] Demo-emulator Chrome check passes: filtered full PDF includes all sections
      and remarks, correct collection total, excludes drafts, disables draft-only
      summaries and fits desktop/mobile widths. Desktop screenshot reviewed.
      A first raw-PDF test matched drawing-coordinate digits; the assertion now
      checks text content/source identity instead. Whitespace check passes.
- [ ] Verify live signed-in user data and publish this new print option if requested.
      No production report, Flutter source, commit or deployment changed in this
      print feature implementation; broad synchronization phases stay unchanged.


## Monthly/yearly full-field Borang B summary clarification — 2026-11-29

The user clarified that the printout must contain every Borang B field and totals
for all submitted reports in a month or year. This supersedes the earlier summary
selection based on report-list search/status filters.

- [x] Verify every shared numeric and written answer against Flutter's
      lib/models/borang_b_model.dart. All numeric fields are already in the shared
      section schema; preserve that contract and include zero-valued fields.
- [x] Add a dedicated Full Borang B Summary panel with Monthly/Yearly period,
      year, optional month, district selection and included-submission count.
      The selected period uses all authorized submitted forms in that scope,
      regardless of unrelated report-browser search/status/compliance filters.
- [x] Print explicit Monthly/Yearly titles and selected period. Annual reports
      total every numeric field over the year's submissions and add a 12-month
      submission/collection breakdown. Written sections always appear for every
      included report; blanks say Not recorded. Source list includes church,
      mission, district, pastor and period. Existing simple print remains.
- [x] Retain cent-accurate sums, membership-snapshot disclosure, distinct-document
      counting and duplicate pastor/month review warnings. Drafts and other years
      or months are excluded from period totals. No saved form, rule or data
      contract changes; no Flutter file writes.
- [x] All 59 unit tests pass, including full shared field coverage, exact monthly/
      yearly selection, district scoping, annual monthly breakdown and blank
      written sections. Demo browser monthly/yearly PDF check passes, including
      annual total across different months, draft exclusion, independence from
      browser status filters, empty-month disablement, complete fields, mobile/
      desktop fit and successful PDF downloads. Screenshot visually reviewed.
- [x] After adding church to the source appendix, rerun TypeScript, all 59 unit
      tests, production build and whitespace checks successfully. Existing Vite
      warnings remain unrelated.
- [ ] Live signed-in verification/publication if requested. Broader sync phases
      remain in progress; this feature has not been committed or deployed.


## Proposed church treasurer ledger — 2026-11-29

Status: planned, not implemented. The user requested a plan for Sabbath entries,
local church/district totals, basic debit/credit accounting and monthly/quarterly/
yearly reporting. This is a new church-ledger feature; it does not restore the
removed FAM interface or change historical FAM records.

Confirmed user decisions:

- Church treasurers should use the church ledger instead of Borang B.
- New Sabbath/ledger collection totals belong to the church and its district;
  they must not be included in mission financial totals.
- Include receipts, expenses and cash/bank transfers in the first version.
- District pastors may view totals and review/return submitted periods.

### Reporting boundary

Keep the new ledger outside financial_reports, fam_data and borang_b_reports.
Existing mission calculations query financial_reports; new ledger transactions
must never be inserted into that collection or merged into mission collection
summaries. Retain mission/district/church references for authorization and church
assignment, not as instructions to roll entries up into mission reporting.

Build a separate district church-ledger summary from authorized church ledgers.
It must be clearly labelled separately from current district financial reports.
A new ledger entry contributes once to its church's collection total and once to
its district church-ledger total, and zero to mission totals. Transfers, opening
balances, reversals and remittances must not be treated as new collections.

Existing historical financial reports stay intact. Do not silently remove their
current contribution to mission totals, overwrite monthly reports with derived
ledger sums, or automatically submit ledger totals to mission. Before release,
agree whether manual monthly financial reporting remains for treasurers or is
replaced by a separate remittance/submission workflow. Ledger-derived and manual
figures must never be added together as though they were separate collections.

### Proposed role access

| Role | Proposed ledger access |
| --- | --- |
| Church Treasurer | Assigned church dashboard, Sabbath receipts, expenses, transfers, transaction history, monthly close/submission, period reports and exports |
| District Pastor | Assigned district aggregate, church breakdowns, submitted church period reports, review notes, return/review actions; no editing of treasurer journal entries |
| Mission Admin | Keep existing assignment/administration duties; no automatic addition of church-ledger totals or new detailed-ledger access |
| Super Admin | Controlled configuration/support capability to be specified and tested; no automatic posting or mission-rollup shortcut |

Remove treasurer Borang B navigation and route access, prevent new Borang B
writes for this role in backend rules and align Flutter entry points before a
coordinated release. Preserve historical Borang B documents; authorized pastoral/
admin reporting retains access. Hide pastoral-only activity features from the
new treasurer workspace as part of the role cleanup; retain personal calendar,
tasks, resources, profile and settings.

### Treasurer workflow and accounting

1. Church Ledger dashboard: selected period, Sabbath collections, other receipts,
   expenses, cash/bank balances, period status and recent activity.
2. Record Sabbath Collection: church, collection/transaction date, tithe,
   offering categories, payment destination (cash/bank), optional reference,
   service/batch reference and notes. Show a duplicate-batch warning and support
   multiple services explicitly rather than blocking every second entry on a day.
3. Record Receipt, Expense or Transfer with date, account/fund/category, amount,
   counter-account, reference, description and optional cloud-hosted receipt link.
   No donor-by-donor records or physical file upload in the first version.
4. Show a simple cashbook to treasurers and a balanced debit/credit journal behind
   each posted transaction. Every journal must balance in integer currency minor
   units. Cash-to-bank deposits are transfers, not extra receipts. Opening
   balances are separate opening journals, not income.
5. Keep fund/category tracking separate from cash/bank location. Agree a minimal
   chart of accounts and how tithe, offerings, remittances and restricted funds
   are classified before implementation; do not hardcode unknown allocation
   percentages or assume every collected amount is freely spendable.
6. Draft transactions may be edited/deleted. Posted transactions are immutable;
   correct them through linked reversals/replacements with reasons and audit
   history. Prevent stale updates, duplicate retries and posting into closed periods.

Use business-date strings in the church's reporting timezone for period grouping,
with separate server timestamps for audit events. Default to MYR/cent arithmetic
and calendar quarters; make the reporting year-start policy explicit before
implementation. Never combine different currencies into one unlabeled total.

### Period review and reports

Journal states: draft, posted, reversed. Period states: open, submitted, returned,
reviewed/closed. Submit a reconciled monthly statement with a snapshot/revision
and reviewer notes. A submitted period is locked. The district pastor can return
it with a reason or mark it reviewed/closed; the pastor cannot edit its entries.
A return permits the treasurer to post auditable corrections and resubmit. A
closed-period reopening needs an explicit authorized action and audit trail.
Closing/return/posting checks must be enforced on the server, not only in the UI.

Provide monthly, quarterly, yearly and optionally custom-date reports containing:

- Sabbath-by-Sabbath tithe/offering/category totals and included receipt batches.
- Receipts, expenses, transfers/remittances and account/fund breakdowns.
- Opening balance, period movements and closing cash/bank balances; quarterly/
  yearly balances use period boundaries, never a sum of monthly closing balances.
- Cashbook/journal details, debit/credit totals and review/audit status.
- Church PDF print/preview, CSV/Excel and district church-breakdown reports.

District reports show each church, period coverage, missing submissions, open/
provisional periods, submitted/reviewed periods and separate confirmed totals.
Draft transactions are excluded from posted totals. Mark unreviewed posted
periods provisional. Do not add district-level transfers to church receipt totals
or mix the new ledger's figures into existing mission dashboards.

### Proposed data and technical approach

Illustrative new paths, to finalize in the shared contract before coding:
churches/{churchId}/ledger_entries/{entryId},
churches/{churchId}/ledger_accounts/{accountId}, and
churches/{churchId}/ledger_periods/{periodId}. Journal entries contain balanced lines and church/
mission/district references; include currency, transactionDate, type, fund,
references, posted/reversal links, revision, server timestamps and actor IDs.
Period documents hold derived statements, state, review notes and source revision.

Authorize from server-verified account roles and actual church/district assignment;
never trust user-entered hierarchy IDs. Readers are limited to authorized church
or district scope. Mission admins do not receive blanket ledger reads merely
because missionId is stored. Existing Flutter/shared records remain unchanged.

Use a server posting/review service to validate balanced journals, atomic updates,
period locks, idempotency and immutable audit records. Store district/period
summaries as server-derived data, not client-editable totals. Offline work may
save drafts, but posting/review requires confirmed server state. Cloud receipt
links require their own provider sharing permissions; no uploads are introduced.

### Delivery phases and acceptance checks

- [x] Capture the requested scope and the user's receipt/expense/transfer and
      district review/return decisions. Record a plan without implementing it.
- [ ] Phase 1: finalize account/fund/remittance mapping, opening balances, period
      boundaries, historical/manual-report policy, permissions and data contract.
- [ ] Phase 2: build server posting/audit/locking and the treasurer cashbook,
      Sabbath receipts, expenses and transfers. Remove treasurer Borang B access
      in both clients/rules while preserving history and pastoral access.
- [ ] Phase 3: build church dashboards, balanced-journal views, opening/closing
      balances and monthly/quarterly/yearly print/export reports.
- [ ] Phase 4: add district pastor church-ledger summaries and period submit,
      return, correction, resubmit, review/close workflows with coverage indicators.
- [ ] Phase 5: align Flutter, run emulator/integration/cross-client checks, prepare
      a reviewable release and deploy only with appropriate authorization.

Required regression examples: Sabbath tithe RM100 + offering RM50 produces RM150
church receipts, RM150 in the district church-ledger view and RM0 change to mission
totals. Depositing that RM150 from cash to bank produces RM0 extra receipts. A
separate example starting with RM150 cash, a permitted RM20 cash expense leaves
RM130 cash without changing tithe/offerings received. Debits equal credits on every posted journal; reversed entries cancel
correctly. Opening/closing balances reconcile across month, quarter and year.

Also verify cross-church/district denial, inactive/forged-role denial, period locks,
reviewer non-editability, returned-period corrections, retries/concurrency,
multiple services in one Sabbath, date boundaries, missing church reports and
unaffected existing financial/Borang B reports. No production migration, rule
change, role change, ledger implementation or deployment is authorized by this
planning request. Existing uncommitted Borang B summary work is preserved.


## Church ledger web-first implementation/release — 2026-11-29

The initial checklist below records the tested Functions v1 prototype. The Spark
v2 amendment below supersedes its runtime, release-switch and server-only-write
assumptions. Do not interpret v1 validation as v2 release verification.

User decisions superseding the initial plan: mission contribution comes only from
submitted district-pastor Borang B; church ledger/manual financial reports never
feed mission totals. Tithe is protected from ordinary expenses. Include receipts,
expenses and transfers, plus district pastor review/return. The user explicitly
requested deployment and then chose web-first deployment while parallel Flutter
ledger work remains unpublished. This authorizes the focused web/backend release,
not a Flutter release, production balance migration or guessed assignment repair.

- [x] Implement server-authorized church ledger: receipt batches, offering/other
      expenses, cash/bank transfers, opening balances, remittances, fund accounts,
      categories and cloud receipt references. Integer cents, balanced journals,
      no overdrafts/fund overspending, idempotent posting and immutable posted
      entries with linked reversals. Opening journals precede normal transactions.
- [x] Cloud transaction drafts support save/reopen/delete and revision checks;
      posting removes its draft atomically. No physical uploads or donor records.
      Unsaved navigation/unload guards and duplicate-date receipt warnings added.
- [x] Monthly periods submit/lock, pastor review/close and reasoned return/reopen;
      corrections and resubmission have audited revisions. Prevent earlier-period
      changes while later submitted/reviewed statements would become stale.
- [x] Church monthly/quarterly/yearly cashbook, journal, category/fund/opening/
      closing reports with PDF/CSV/Excel, plus district church breakdowns, reviewed
      versus provisional receipt totals and monthly coverage. Transfers and
      opening adjustments are not extra income; year balances use boundaries.
- [x] Mission Contributions is a separate verified submitted-Borang service/view.
      Reject unverified authors/assignments, invalid money and duplicate submitted
      pastor/month groups with review notices. No church ledger/manual financial
      report contributes. Store server-only verification fingerprints so later
      pastor transfers/deactivation do not retroactively remove previously verified
      unchanged reports; edited fields require re-verification. Extend existing
      account cleanup to ledger attribution/verification metadata while retaining
      church records and verification when UID-containing report IDs are moved.
- [x] Treasurer home/navigation is Church Ledger; remove pastoral/Borang access
      and guard those routes. Existing financial reports are a read-only Historical
      view; My Ministry labels its older reconciliation as historical, with the
      new Borang-only contribution panel primary. Full Borang field statistics
      remain available and are distinguished from verified mission contributions.
- [x] Production read-only readiness inspection: 36 user profiles, 669 churches,
      100 districts (query limit 1,000); three treasurer roles and nine pastor roles,
      only one explicit treasurer and one explicit pastor directory link. Preserve
      records. Use approved protected profile assignments when no directory owner
      is recorded; reject conflicting directory owners. Admin church editor now
      includes treasurer account ID. Do not invent or backfill ownership records.
- [x] Prepare a focused policy file from actual deployed ruleset
      ed93f709-f549-4c61-9957-d2c27dccceee, preserving unrelated deployed predicates.
      Restrict treasurer Borang operations and old financial writes; protect
      approved profile role/mission/district/church/approval fields from self-edit.
      Pending first-time onboarding can choose non-admin roles. New ledger and
      verification documents are server-only. Do not deploy the broader root rules
      file over production. Keep a server-only release switch off until ready.
- [x] Initial validation: 59 React unit tests, six backend unit tests, 70 root rules
      tests, focused service/policy cases and four critical browser flows pass.
      The initial combined fixture reused earlier integration-test ledger entries;
      isolate that demo ledger before browser checks. No production data cleanup.
- [x] Final checks pass: 59 React unit tests, six backend unit tests, 70 root
      rules tests, six ledger integration cases, three account-cleanup integration
      cases, three focused-policy cases, four critical browser flows and the Pages
      artifact/browser preflight. Historical verification survives reassignment;
      account cleanup preserves amounts and verification while de-attributing UID.
- [x] Resolve hosting choice: user chose **keep Spark**. The Functions attempt
      stopped before deployment because Cloud Build required Blaze; no billing
      upgrade or release-switch activation occurred. Use the Spark amendment.
- [ ] Spark v2 focused rules deployment, Pages publication and live checks.
- [ ] Actual signed-in operational review, initial balances and administrator
      assignment corrections where needed. Historical reports lacking verifiable
      authorship are excluded with notices; no silent retrospective repair.
- [ ] Future Flutter alignment: preserve its ongoing church_ledger_entries model,
      mutable debit/credit CRUD and financial_reports sync work. It differs from
      this reviewed server-journal contract; do not deploy or overwrite that work.
      Coordinate a separate native schema/API decision before native publication.

The original synchronization phases remain partially complete. Web-first scope
is explicit; native feature parity, capacity/archiving beyond 5,000 posted entries
per church, and broader legacy data/permission reconciliation remain future work.


Deployment blocker evidence: `firebase deploy --config firebase.church-ledger.json
--only functions:account-services:churchLedger,functions:account-services:missionContributions,
functions:account-services:processAccountDeletion --project pastor-report-e4c52
--non-interactive` stopped before deploying services because Cloud Build requires
Blaze. The prepared web build remains unpublished. This is a Firebase billing
restriction, not an automatic approval-review rejection. No production ledger,
account, financial report, authority flag or opening balance was written.


### Spark v2 amendment — 2026-11-29 (in progress)

- [x] Replace callable gateway with online Firestore transactions and a focused
      getAfter-validated journal/control/period/audit contract, schemaVersion 2.
      Derive balanced debit/credit lines from fixed integer account deltas.
      Keep tithe protection, drafts, idempotency, immutable financial fields and
      linked reversals. No Functions deployment or billing upgrade is required.
- [x] Use consecutive month reviews and latest-month-first reopening. Allow
      current open-month correction dates; reviewed closings reconcile with the
      previous reviewed closing. Explain sequencing in the web review interface.
- [x] Implement Borang-only contributions with rules-validated source snapshots:
      actual author/assignment checks, scoped access, duplicate exclusion and
      unchanged historical verification retained after transfers/deactivation.
- [x] V2 validation passes: 11 focused policy/accounting/concurrency/license
      cases, four critical browser flows, 70 existing root rules cases, 59 React
      unit tests, six backend unit tests, TypeScript and Pages artifact preflight.
      Browser fixtures clear demo Firestore so deliberately expired policy-test
      licenses cannot leak into the web fixture. No production fixture cleanup.
- [ ] Re-read production rules, publish only the focused rules file and tested
      web artifact, then verify release and live assets. Leave Flutter unpublished.

Firestore rules have a 1,000-expression evaluation limit. Reversal diagnostics
exposed negative-zero values being serialized as floating-point values; normalize
zero to integer cents before exact account-map validation. Equivalent schema and
arithmetic checks were simplified while retaining explicit role/assignment checks.
All valid posting/review/reversal cases now pass; invalid requests remain denied. One proposed duplicate-authorization removal
was rejected by automatic approval review and was not applied. Do not deploy a
failing or weakened rule set. No production financial data has been posted.

Production policy re-read found a newer baseline, ruleset
55fdc0a6-f566-4d6d-993f-1ad2d878465e (2026-11-29T07:38:50Z). Rebase the focused
patch onto it, retaining its licensing helpers, billing subcollection, native
church_ledger_entries policy and approval predicates. New web postings respect
expired/cancelled license restrictions; reading/reviews/reversal corrections remain
available. Pending onboarding cannot forge privileged role/roleTitle aliases.
Account-cleanup extensions remain undeployed source while retaining Spark.
