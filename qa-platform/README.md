# QA_TEST_MANAGER — Central Multi-App QA Control Plane

This repository is the single source of truth for shared Android QA orchestration, device profiles, app registry, Supabase reporting and scheduled runs.

## Registered apps

| App | Source repository | Package | Build |
|---|---|---|---|
| NİYET | `slhkurt/NIYET_V1` | `com.niyet.mobile` | Expo / React Native |
| EŞİK | `slhkurt/ESIK` | `com.esik.app` | Gradle |
| CV Radar | `slhkurt/CVRadar` | `com.aistudio.cvradar.k7m9xp` | Gradle |

The app source repositories remain separate. This repository checks them out read-only during CI; it does not copy, move, or overwrite their application source.

## Real test email pool

The 12 real Gmail addresses supplied by the owner are stored in the private Supabase `app_account_pool` table, not committed to this public repository. The 12 account slots are mapped to the same 12 Android profiles for each of the three apps (36 app/device assignments). The CI workflow resolves each email by account number at runtime and records the assigned email with the device result. The account records are marked non-placeholder; mailbox access and app-level authentication are not inferred from that flag. No Gmail passwords or app passwords are stored in the repository or Supabase account pool.

## Workflows

- `.github/workflows/app-qa-orchestrator.yml`: central daily schedule (07:30 Europe/Istanbul), manual selection and the 14-day test-window guard.
- `.github/workflows/app-qa-reusable-v2.yml`: shared build and Android emulator workflow.
- `.github/workflows/qa-run-reconciliation.yml`: periodic reconciliation of finished GitHub Actions runs with Supabase.

The central orchestrator launches all three apps. Each app uses 12 Android emulator profiles (API 30–35); up to 3 device jobs per app run concurrently. The three app jobs may run concurrently.

## Required repository secret

Add the existing Supabase service-role key to **QA_TEST_MANAGER → Settings → Secrets and variables → Actions** as:

- `SUPABASE_SERVICE_ROLE_KEY`

The key cannot be copied from another repository by GitHub Actions and must never be committed or placed in an app/client build. Until this secret is configured, APK build and emulator smoke tests can run, but Supabase registry/run/event reporting is skipped.

## Supabase

The control plane uses the existing Supabase project `cjtnmaeogjfnwyhwjprg`. The schema and tables are already managed in the existing project. This repo contains the client-side reporting scripts only; it does not create new Supabase projects or duplicate production data.

## Test boundary and account safety

The current emulator suite validates APK build, installation, launcher startup, process survival, package metadata and diagnostics. It resolves the real email assigned to each account slot and records that mapping, but it is not yet an authenticated end-to-end account journey. The existence of a real email address does not prove that the app account is registered or that sign-in succeeded.

No Gmail/Google passwords, OTPs, service keys or app user passwords are stored in this repository. The existing 12 email slots must be populated with real addresses before account-based registration/login tests can be implemented. The app-specific authentication flows also need to be verified separately.

## Run manually

Open **Actions → Multi-App QA Orchestrator → Run workflow** and select `all`, `niyet`, `esik` or `cvradar`.

The daily window is configured for 10–23 December 2026, every day including weekends, at 07:30 Türkiye time. Scheduled execution is bounded by the workflow's UTC end-date guard.

## Dashboard and account manager

The existing manager UI remains published at:
`https://slhkurt.github.io/NIYET_V1/qa-manager/`

Its current hosting and Supabase Edge Function are not moved by this repository migration. The central automation source of truth is now this repository.
