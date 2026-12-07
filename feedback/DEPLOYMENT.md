# Feedback deployment

The feedback app and AI backend share `ai.stageoneeducation.com`. The December
7, 2026 outage occurred when the AI service was killed for lack of memory while
feedback dependencies were being installed. The deployment entry points now
stage releases and refuse to install unless memory isolation and health checks
are available.

## Commands

Run from this directory after committing the intended feedback source changes:

```powershell
.\deploy-feedback.ps1 --check
.\deploy-feedback.ps1 --prepare-only
.\deploy-feedback.ps1 --ssh-key 'C:\path\to\existing-ssh-key'
```

Linux/macOS use `./deploy-feedback.sh` with the same arguments. An existing SSH
configuration or `FEEDBACK_SSH_KEY` can select the key. The host key must already
be trusted. These commands never change key permissions or print credentials.

`--check` validates local tools and committed source without contacting the
server. `--prepare-only` builds and packages locally without contacting the
server. The normal command builds locally, uploads a unique deployment engine,
runs its production preflight, and then uploads and activates the release.
Retained archives include their source commit and SHA-256 provenance.

## Production requirements

- The real AI homepage and `/classifier-capabilities` must respond correctly,
  and feedback `/api/health` must return `status: "OK"`.
- The existing `abarry` account must have a working systemd user manager with a
  delegated cgroup-v2 memory controller and access to its existing PM2 app.
- At least **640 MiB available RAM** is required for the default 384 MiB install
  limit plus a 256 MiB safety reserve. The engine reads the kernel's actual
  `memory.max` and `memory.swap.max` before starting npm. There is no unbounded
  install fallback.
- Dependencies are installed with `npm ci --omit=dev` in a new release directory.
  `express`, `cors`, and `better-sqlite3` must remain production dependencies.
  Do not upload Windows `node_modules` to Linux: SQLite uses native binaries.
- The copied-database smoke test listens only on `127.0.0.1`, and its process
  tree shares the same enforced memory limit as the install.

The recovered 2 GB server initially had only about 390 MiB available; the new
preflight correctly refused deployment. Reducing the AI recovery service from
three workers to two increased available memory to about 650 MiB. That is a
baseline measurement, not spare capacity guaranteed during real AI workloads:
image models load on demand, and the original system service still uses three
workers after reboot or administrator handoff. The guard checks current memory
on every deployment. Build/runtime preparation on a separate compatible Linux
machine or additional server capacity is needed if an installation cannot fit safely.
Do not bypass the guard or run npm in the live directory.

## Data and rollback

The package includes only frontend assets, package manifests, `server.js`, and
the existing database source/schema. It excludes databases, backups, secrets,
service definitions, and runtime configuration. Database/schema changes require
a separately reviewed migration and are rejected by this deployment path.

Before activation, the engine identifies the SQLite file opened by the actual
PM2 process, makes an online SQLite backup, checks its integrity, and preserves
the old application files. It retains older hashed frontend bundles for open
browser tabs. After restarting `feedback-app`, it checks AI, feedback, six
routes, the opened database path, and public build hashes.

On failure, application files are restored; the live survey database is never
replaced with the backup, preserving new submissions. Normal interrupt/termination
signals trigger rollback during activation. An uncatchable process kill or
power loss during file switching still requires inspecting the retained backup.
This is not a guarantee of uninterrupted availability.

## Verification

```sh
node --test scripts/prepare-production-release.test.mjs
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s scripts/tests -v
```

Run the Python tests on Linux/WSL. They cover archive rejection, memory guards,
SQLite WAL-consistent backup, partial activation failure, interruption rollback,
and preservation of survey data. Do not deliberately crash production to test
recovery. AI recovery ownership and administrator handoff are documented in
`../ops/ai-recovery/README.md`.
