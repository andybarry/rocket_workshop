# AI service recovery

The AI backend and feedback app share `ai.stageoneeducation.com`. On December 7,
2026, the original system `musicgen.service` failed after an out-of-memory kill.
The `abarry` SSH account can run its own application services but cannot administer
the system unit without sudo authentication. These files preserve that boundary.

## User recovery lifecycle

Run `install-user-recovery.py` **as `abarry` on the AI server** after reviewing it.
It requires user lingering to be enabled through normal `loginctl` authorization,
the existing app/environment files to be readable, and the known original service
to be failed. It refuses unexpected existing recovery files. Updates from the
first recovery installation are accepted only when their SHA-256 hashes match;
changed files are backed up under `~/.local/state/musicgen-user-recovery/install-backups/`.

The installer creates a user socket/service pair with two Gunicorn workers and
eight threads per worker, retaining the original environment files and app directory. Only the app
owner and nginx's `www-data` account can access the Unix socket. Gunicorn uses
systemd socket activation, and the socket has `RemoveOnStop=no`, so stopping the
user service cannot unlink a replacement system-service listener.

Only `musicgen-user-recovery.timer` is enabled at boot. It checks after 90 seconds
and every 30 seconds thereafter:

- Original unit `failed`, with `MainPID=0`: start the user recovery service.
- Original unit active, starting, stopping, reloading, or inactive: stop the user
  recovery units without unlinking a socket.
- An unknown state or failed unit with a remaining main PID: wait without takeover.

The user service also has `Restart=on-failure` and a 30-second restart delay.
Lingering keeps the user manager running after SSH logout. The original system
unit remains failed while user recovery serves traffic; that is expected. Do not
run `systemctl reset-failed musicgen.service` in isolation: it changes the original
unit to inactive, which the timer respects as a manual stop.

An unrecognized existing socket is deliberately left untouched, even if it looks
stale. If a later original-system-service failure leaves a different socket inode,
automatic takeover can require administrator inspection. This is fail-closed
recovery, not a guarantee against every outage or a hung process that stays active.

Inspect current recovery as `abarry`:

```bash
systemctl --user status musicgen-user-recovery.service musicgen-user-recovery.socket musicgen-user-recovery.timer --no-pager
journalctl --user -u musicgen-user-recovery.service -u musicgen-user-recovery-ensure.service --no-pager -n 60
```

Verify actual HTTP responses from another machine: AI `/` must return the app,
`/classifier-capabilities` must return JSON with a Boolean `embedImage`, and
`https://input.stageoneeducation.com/api/health` must return `status: "OK"`.
A static workshop page alone does not prove backend health.

## Reducing recovery memory usage

The user recovery configuration uses two workers instead of the original three,
preserving eight threads per worker. This reduces separate Python/model processes
and changes nominal concurrent request slots from 24 to 16. It does not cap memory:
image models load lazily per worker, and real inference can increase memory usage.
Measure available memory after the change and retain deployment memory limits.

The installer accepts the exact previously installed three-worker unit by its
SHA-256 hash, backs it up, and reloads the manager without restarting a running
master. To reduce the currently running master gracefully, first confirm its
MainPID is unchanged and it has exactly three Gunicorn worker children; then send
that verified master `SIGTTOU` once. Confirm it has two workers, the same MainPID,
and healthy AI/feedback HTTP responses. The next automatic service start uses the
persisted two-worker configuration. Do not repeat the signal if the expected
starting process count or PID changed.

If a restart is needed instead, restart only
`musicgen-user-recovery.service` while `musicgen-user-recovery.socket` stays active.
The listener can queue new connections during worker startup, but long requests
may exceed timeouts. Avoid a Gunicorn `HUP` reload on a memory-constrained host:
old and new workers can temporarily overlap.

## Administrator handoff

First, **as `abarry`**, run:

```bash
python3 /home/abarry/.local/libexec/musicgen-user-recovery.py handoff
```

This persists handoff intent, disables/stops the user timer, stops both user
units, and removes only its recorded, disconnected, owned socket when the original
system service is stopped. A queued timer check cannot reactivate recovery after
handoff. The installer also refuses to re-enable recovery while that intent exists.

Then an administrator can run the reviewed root recovery script:

```bash
sudo bash /home/abarry/ai-recovery-20261207.sh
```

Use the version of that script in this directory; it refuses to run while user
recovery is active, its reconciliation check is running, or its timer is enabled.
It also requires the helper's recorded handoff, so manually stopping the units
cannot accidentally leave a queued timer check able to reactivate recovery.
It backs up its own system drop-in,
enables the original service's restart policy, starts that service, and verifies
AI/feedback responses and a stable AI PID. It does not modify application code,
survey data, nginx, passwords, or global memory settings.

## Local validation

The tests use mocks and temporary local Unix sockets; they never contact production.
Run in Linux or WSL:

```bash
python3 -m unittest discover -s ops/ai-recovery -p 'test_*.py' -v
bash -n ops/ai-recovery/ai-recovery-20261207.sh
```

Deployment memory isolation is separate from recovery. The feedback release
deployment must use an enforced memory cap and check both AI and feedback before
and after switching a release. These recovery units do not add RAM or swap.
