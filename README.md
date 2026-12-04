# BriefLock

BriefLock is a secure platform where law firms can manage case files and share documents with other firms.

> **How the product should work:** [`CONTRACT.md`](CONTRACT.md) defines the access rules and workflows. The Figma Design Page sets the visual style.

## What BriefLock does

- Each firm has its own workspace, where it can create cases and upload PDF documents marked **L1, L2, or L3**.
- Every lawyer has exactly one clearance level. A document opens only when the lawyer’s clearance matches its level exactly. The levels are separate compartments, not a hierarchy: only matching pairs in the 3×3 access matrix are allowed.
- Firms can share documents only through transfers that are recorded and must be accepted by the receiving firm. The firm that owns a document can revoke access to it later.
- BriefLock records every access attempt, denial, and administrative change in an immutable, hash-chained audit log. It issues a signed URL only after the corresponding audit record has been committed. Signed URLs expire within 60 seconds.
- Documents open in a sandboxed pdf.js viewer with a locked-down content security policy. A dynamic watermark shows the viewer’s name and the time in UTC.

## Repository guide

| Location | What you’ll find |
|---|---|
| `CONTRACT.md` | The authoritative product contract, including decisions, the domain model, access rules, scheduled jobs, and environment variables. |
| `docs/` | The frozen v2 reference documents, including the product requirements, architecture, API specification, and security guidance. |
| `supabase/` | Database migrations for the schema, row-level security policies, functions, triggers, and scheduled jobs. |
| `.env.example` | The complete list of environment variables. |
| `.github/workflows/ci.yml` | The CI workflow for linting, type checks, Vitest, production builds, database policy tests, and browser journeys. |

## Technology

TypeScript, Next.js 16 (App Router), React 19, Tailwind CSS v4, shadcn/ui and Radix UI, Supabase (Postgres, RLS, Auth, and private Storage), the pdf.js viewer, Vitest, React Testing Library, Playwright, and Cloudflare Workers.

## Get started locally

You’ll need **Node.js 24 LTS**. Running `nvm use` selects the version specified in `.nvmrc`.

1. Start Docker and install a v2 stable release of the Supabase CLI. From the repository, run `npm ci`, followed by `supabase start`. This applies the migrations and loads the local seed data.
2. Copy `.env.example` to `.env.local`. Use the local API URL, anonymous key, and service-role key shown by `supabase status`. Set the app URL to `http://127.0.0.1:3000`, and generate separate random values for `IP_HASH_SALT` and `CRON_SECRET`.
3. Run `npm run dev` and visit `http://127.0.0.1:3000`. The local seed includes the account `marcus@hartwellroe.test` with the password `BriefLock!23`. Use seed accounts only in disposable environments.
4. Upload [the sample PDF](public/sample/brieflock-sample.pdf) to check that storage and the viewer are working. The seed creates metadata for example documents; uploading a file tests the full upload flow.

## Verification

Run these commands to check the application:

- `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`
- `supabase test db` to check firm boundaries, transaction rollback, audit coverage, and legal holds
- With the local environment set up and the app running, `node --test scripts/workspace.integration.mjs` to check the clearance matrix and transfer flow
- `npx playwright install chromium`, followed by `npx playwright test`, to check browser sign-in, case navigation, uploads, and the document viewer

The integration suites use synthetic records and should run against a local, disposable instance.

## Burp security workspace

Run `npm run security:fixtures` with local Supabase and the app running. It creates two synthetic firms, ten test accounts, cases, PDF uploads, and transfers in each workflow state. Then run `npm run security:verify` to check authorization against the running app.

Generated account details, record IDs, and raw Burp request templates are saved in the ignored `security-fixtures/` directory. See [`docs/BURP_SECURITY_TESTING.md`](docs/BURP_SECURITY_TESTING.md) for the walkthrough.

Only users with the dedicated **Security personnel** role can review or export audit logs. Firm administrators can invite members and assign roles, but they don’t automatically get audit access. Apply migrations through `20261121000800` before using this version.

## Hosted environments

Apply the migrations before starting the updated app. Add the app’s `/auth/callback` URL to the Supabase Auth redirect allowlist, and configure custom SMTP in Supabase Auth for sign-in links and account confirmations.

For invitations and notifications, set `BRIEFLOCK_EMAIL_FROM` and either `RESEND_API_KEY` or the `BRIEFLOCK_SMTP_*` variables listed in `.env.example`. If email isn’t available, the administrator who starts an invitation can copy its link. Scheduled endpoints use `CRON_SECRET`.

Before onboarding firms, review the job schedule, failures, and run times in an isolated deployment.

The daily audit archive writes numbered NDJSON files to the private `brieflock-audit-archive` bucket in the same Supabase project. If a run is retried, it resumes from the last confirmed batch. Each run can archive up to 10,000 events; if it reaches that limit, it reports `batch_limit_reached`.

## Cloudflare Workers

Use the existing Supabase project for Postgres, Auth, and private Storage. Before building, set `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `NEXT_PUBLIC_MAX_UPLOAD_MB`.

Run `npm run build:cloudflare`, then deploy with `npx wrangler deploy --keep-vars`. Set the app and Supabase public URLs as Worker variables. Add the service-role key, IP hash salt, and cron secret as Worker secrets. Add the Worker’s `/auth/callback` URL to Supabase Auth. The legacy Vercel project uses `vercel.json` to redirect old links.

The scoped `cookie` override keeps the OpenNext request converter compatible with the Worker bundle’s default import.

The Worker configuration serves static assets, uses a self-binding for internal API calls, and has one cron trigger that dispatches four daily jobs. The Cloudflare audit job archives up to 3,000 events per run, while the retention job processes up to 10 candidates. Before relying on the deployment, review cron results and test representative PDF uploads against Cloudflare Workers Free runtime limits.

## License
