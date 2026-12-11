# QA_TEST_MANAGER — Central Multi-App QA Control Plane

This repository is the single source of truth for shared Android QA orchestration, device profiles, app registry, Supabase reporting and scheduled runs.

## Registered apps

| App | Source repository | Package | Build |
|---|---|---|---|
| NİYET | `slhkurt/NIYET_V1` | `com.niyet.mobile` | Expo / React Native |
| EŞİK | `slhkurt/ESIK` | `com.esik.app` | Gradle |
| CV Radar | `slhkurt/CVRadar` | `com.aistudio.cvradar.k7m9xp` | Gradle |

The app source repositories remain separate. Their app-specific push workflows call this repository's reusable QA workflow; the daily all-app schedule, registry, scripts and reconciliation live only here. The old duplicated QA orchestrator/reusable workflows and copied `qa-platform` scripts were removed from `NIYET_V1`, and CV Radar was redirected from the old NİYET reusable workflow to this central reusable workflow. App source repositories are checked out read-only during CI; their application source is not copied, moved or overwritten. Push-triggered full matrix runs are limited to central registry and orchestrator/reusable-workflow changes; script-only edits are validated by the fast validation workflow and the next scheduled or manually requested run.

## Real test email pool

The 12 email records are stored in the private Supabase `app_account_pool` table, not committed to this public repository. The 12 account slots are mapped to the same 12 Android profiles for each of the three apps (36 app/device assignments). CI checks the exact app/account/profile mapping before each device run and records readiness without exposing email addresses. The latest database check found 12 non-placeholder records; all remain `pending`, mailbox and Google verification are `unknown`, and none is linked to NİYET Auth. The registry explicitly marks only NİYET as eligible for the central account-pool Auth linkage. EŞİK uses a separate Supabase project and CV Radar uses Firebase/Google authentication, so their Auth identities must be managed in their own providers and are never falsely counted as linked to NİYET. The EŞİK Supabase project currently contains 12 anonymous Auth users with no email or phone identifiers; they cannot be safely matched to the 12 email account slots until real test identities are provisioned. No Gmail passwords or app passwords are stored in the repository or Supabase account pool.

## Workflows

- `.github/workflows/app-qa-orchestrator.yml`: central daily schedule (07:30 Europe/Istanbul), manual selection and all-app orchestration.
- `.github/workflows/qa-daily-schedule-watchdog.yml`: backup dispatch at 07:46 Türkiye time if the scheduled run was missed or failed.
- `.github/workflows/app-qa-reusable-v2.yml`: shared build and Android emulator workflow. QA run registration and per-device events are idempotent across GitHub rerun attempts; retrying a failed device updates its prior result instead of creating duplicate event rows.
- `.github/workflows/qa-run-reconciliation.yml`: periodic reconciliation of finished GitHub Actions runs with Supabase, including runs originating in the three public app repositories. Its 30-minute schedule also provides a second backup dispatch if the daily all-app schedule and 07:46 watchdog are both missed.

The central orchestrator launches all three apps. Each app uses 12 Android emulator profiles (API 30–35); pull-request checks use one Pixel 7 smoke device per app, while scheduled, manual and full push runs use all 12; one device job per app runs at a time (up to three emulators across the full suite). This deliberately limits host and Android system-server contention. Build jobs and Android device jobs run on GitHub-hosted Ubuntu 24.04 runners. Device runners verify `emulator -accel-check` and require usable KVM before startup; they fail rather than silently using software virtualization. Device emulators use two cores, 4 GB guest RAM, clean data and no snapshots; the device job explicitly provisions Python for bounded ADB operations. The smoke test now uses bounded ADB commands, verifies live ActivityManager and PackageManager responses, attempts one controlled emulator reboot if Android reports boot complete before those services are usable, and retries a timed-out APK install once. Gradle builds also install a shared init script that places Google's Maven Central mirror before the default Central/Plugin Portal repositories, with bounded retries for transient 429 responses.

## Required repository secret

Add the existing Supabase service-role key to **QA_TEST_MANAGER → Settings → Secrets and variables → Actions** as:

- `SUPABASE_SERVICE_ROLE_KEY`

The key cannot be copied from another repository by GitHub Actions and must never be committed or placed in an app/client build. Until this secret is configured, APK build and emulator smoke tests can run, but Supabase registry/run/event reporting is skipped.

For **app-source push workflows** that call the reusable workflow from their own repository, GitHub does not expose this central repository secret to the caller. Those repositories must also store the same key under the secret name their workflow maps:
- NİYET / `slhkurt/NIYET_V1`: `SUPABASE_SERVICE_ROLE_KEY` (currently working).
- EŞİK / `slhkurt/ESIK`: `QA_SUPABASE_SERVICE_ROLE_KEY` (currently missing; recent app-push run skipped Supabase sync/reporting).
- CV Radar / `slhkurt/CVRadar`: `SUPABASE_SERVICE_ROLE_KEY` (currently missing; recent app-push run skipped Supabase sync/reporting).
- CV Radar / slhkurt/CVRadar: QA_CVRADAR_GOOGLE_SERVICES_JSON_BASE64 (needed to inject and validate the real Firebase Android/Google OAuth config for app-push tests; the central daily run also needs this secret in QA_TEST_MANAGER).

The recent central CV Radar build also used the empty fallback, so this secret is currently missing from QA_TEST_MANAGER as well as the CVRadar app repository. Add the same base64-encoded google-services.json as QA_CVRADAR_GOOGLE_SERVICES_JSON_BASE64 in both places. Without it, the QA build uses an empty QA-only Google client resource fallback. The APK can build, but Google/Firebase sign-in is not testable and must remain not_configured.

The central daily all-app workflow uses the key in this repository, so its Supabase reporting is independent of those app-repository secrets.

## Supabase

The control plane uses the existing Supabase project `cjtnmaeogjfnwyhwjprg`. The schema and tables are already managed in the existing project. This repo contains the client-side reporting scripts only; it does not create new Supabase projects or duplicate production data.

## Test boundary and account safety

The current emulator suite validates APK build, installation, launcher startup, process survival, package metadata and diagnostics. It installs the CI-built debug APK directly with ADB; it does not install the app from Google Play or verify a closed-testing track release. Play Console invitation and 14-day participation remain separately tracked in the account manager. It resolves the assigned account slot and reports mailbox/Google-account readiness, but it is not yet an authenticated end-to-end account journey. NİYET supports Supabase email/password, Google OAuth and phone OTP; EŞİK supports Supabase email/password, Google ID-token sign-in and anonymous sessions; CV Radar uses Firebase/Google sign-in. The smoke test records the app's provider and supported methods but does not claim that login was tested. CV Radar's CI can inject its Firebase `google-services.json` from the optional `QA_CVRADAR_GOOGLE_SERVICES_JSON_BASE64` secret; add the base64-encoded file as an Actions secret in both `QA_TEST_MANAGER` (daily central runs) and `CVRadar` (app-push runs). The JSON must contain package `com.aistudio.cvradar.k7m9xp` and a Google Web OAuth client (`client_type: 3`). When absent, the build-only fallback remains and Google sign-in stays explicitly untested. No test password, mailbox verification, Google token or OAuth credential is currently available to CI, so authentication is deliberately reported as `not_configured` rather than falsely marked successful. The existence of an email record does not prove that the mailbox or Google account is verified, that an app account is registered, or that sign-in succeeded.

No Gmail/Google passwords, OTPs, service keys or app user passwords are stored in this repository. The 12 email slots already contain non-placeholder addresses, but each mailbox and Google account must be verified, and the corresponding app user/secure sign-in credential must be provisioned before authenticated journeys can be tested. The app-specific authentication flows also need to be verified separately.

## Run manually

Open **Actions → Multi-App QA Orchestrator → Run workflow** and select `all`, `niyet`, `esik` or `cvradar`.

The daily schedule is configured for every day, including weekends, at 07:30 Türkiye time. The watchdog runs at 07:46 Türkiye time and dispatches a backup run if that day's scheduled run did not start or did not complete successfully.

## Dashboard and account manager

Optional email reporting is implemented in `.github/workflows/qa-email-report.yml`. It sends one consolidated report after every completed central orchestrator run (scheduled, manual or configuration-triggered). To enable delivery, add these repository Actions secrets: `QA_REPORT_GMAIL_USER` (Gmail sender), `QA_REPORT_GMAIL_APP_PASSWORD` (a Gmail App Password; never a normal account password), and `QA_REPORT_RECIPIENT` (recipient address). The latest Actions run confirms `QA_EMAIL_ENABLED=false`, so delivery is not active yet. The report artifact and Supabase record are produced successfully, but email delivery is skipped until all three Gmail secrets are configured. Until these are supplied, the report is uploaded as a 30-day GitHub Actions artifact and recorded in Supabase but is not emailed.

The existing manager UI remains published at:
`https://slhkurt.github.io/NIYET_V1/qa-manager/`

Its current hosting and Supabase Edge Function are not moved by this repository migration. The central automation source of truth is now this repository.
