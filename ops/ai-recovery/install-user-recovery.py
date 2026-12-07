#!/usr/bin/env python3
"""Install and start an unprivileged, socket-activated AI recovery service.

Run as abarry on the existing AI host. Only the reconciliation timer is
enabled at boot; it starts recovery only after the original service fails.
This does not modify the original system service, nginx, or app code.
"""
import os
import hashlib
import datetime
import pathlib
import pwd
import subprocess
import sys
import tempfile

HOME = pathlib.Path('/home/abarry')
UNIT = 'musicgen-user-recovery'
HELPER = HOME / '.local/libexec/musicgen-user-recovery.py'
UNIT_DIR = HOME / '.config/systemd/user'
STATE_DIR = HOME / '.local/state/musicgen-user-recovery'
SOCKET = HOME / 'musicgen/api/musicgen.sock'

HELPER_SOURCE = r'''#!/usr/bin/env python3
"""Narrow socket ACL and ordered handoff for the AI user recovery service."""
import ctypes
import ctypes.util
import errno
import fcntl
import json
import os
import pathlib
import pwd
import socket
import stat
import subprocess
import sys
import tempfile

HOME = pathlib.Path('/home/abarry')
PATH = HOME / 'musicgen/api/musicgen.sock'
STATE = HOME / '.local/state/musicgen-user-recovery/socket.json'
HANDOFF = STATE.parent / 'handoff.json'
UNIT = 'musicgen-user-recovery'

def run(args):
    return subprocess.run(args, check=True, text=True, capture_output=True)

def identity():
    if pwd.getpwuid(os.getuid()).pw_name != 'abarry':
        raise RuntimeError('Run as abarry, not root or another account.')
    if PATH.parent.resolve() != PATH.parent:
        raise RuntimeError('Unexpected symlink in the socket directory.')

def original_state():
    value = run(['/usr/bin/systemctl', 'show', 'musicgen.service', '-p', 'ActiveState', '--value']).stdout.strip()
    if value not in {'active', 'activating', 'deactivating', 'failed', 'inactive', 'reloading'}:
        raise RuntimeError('Cannot establish original system-service state: ' + value)
    return value

def recovery_decision(state, main_pid, handed_off):
    """Pure policy: never replace an active, starting, or manually stopped unit."""
    if handed_off:
        return 'stop'
    if state == 'failed' and main_pid == 0:
        return 'start'
    if state in {'active', 'activating', 'reloading', 'deactivating', 'inactive'}:
        return 'stop'
    return 'wait'

def original_snapshot():
    raw = run(['/usr/bin/systemctl', 'show', 'musicgen.service', '-p', 'ActiveState', '-p', 'MainPID']).stdout
    values = dict(line.split('=', 1) for line in raw.splitlines())
    return values['ActiveState'], int(values['MainPID'])

def require_original_stopped():
    value = original_state()
    if value not in {'failed', 'inactive'}:
        raise RuntimeError('Original musicgen.service is ' + value + '; refusing competing listener.')

def socket_identity():
    value = PATH.lstat()
    if not stat.S_ISSOCK(value.st_mode) or value.st_uid != os.getuid():
        raise RuntimeError('Socket path is not an abarry-owned Unix socket.')
    return {'device': value.st_dev, 'inode': value.st_ino, 'uid': value.st_uid}

def saved_identity():
    if not STATE.exists():
        return None
    value = STATE.lstat()
    if not stat.S_ISREG(value.st_mode) or value.st_uid != os.getuid():
        raise RuntimeError('Unexpected socket identity record.')
    return json.loads(STATE.read_text())

def is_listening():
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as probe:
        probe.settimeout(1)
        try:
            probe.connect(str(PATH))
            return True
        except OSError as error:
            if error.errno in {errno.ECONNREFUSED, errno.ENOENT}:
                return False
            raise RuntimeError('Cannot safely determine socket activity.') from error

def remove_owned_stale_socket():
    require_original_stopped()
    try:
        current = socket_identity()
    except FileNotFoundError:
        return
    if saved_identity() != current:
        raise RuntimeError('Socket belongs to an unrecognized listener; leaving it untouched.')
    if is_listening():
        raise RuntimeError('A listener is still using this socket; leaving it untouched.')
    require_original_stopped()
    if socket_identity() != current:
        raise RuntimeError('Socket changed while checking it; leaving it untouched.')
    PATH.unlink()

def guard():
    if HANDOFF.exists():
        raise RuntimeError('Administrator handoff is active; recovery will not reactivate.')
    require_original_stopped()
    # Only our own previously recorded, disconnected socket may be removed.
    remove_owned_stale_socket()

def acl_library():
    lib = ctypes.CDLL(ctypes.util.find_library('acl') or 'libacl.so.1', use_errno=True)
    lib.acl_from_text.argtypes = [ctypes.c_char_p]
    lib.acl_from_text.restype = ctypes.c_void_p
    lib.acl_set_file.argtypes = [ctypes.c_char_p, ctypes.c_int, ctypes.c_void_p]
    lib.acl_set_file.restype = ctypes.c_int
    lib.acl_get_file.argtypes = [ctypes.c_char_p, ctypes.c_int]
    lib.acl_get_file.restype = ctypes.c_void_p
    lib.acl_cmp.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    lib.acl_cmp.restype = ctypes.c_int
    lib.acl_free.argtypes = [ctypes.c_void_p]
    lib.acl_free.restype = ctypes.c_int
    return lib

def set_exact_acl(path):
    lib = acl_library()
    nginx_uid = pwd.getpwnam('www-data').pw_uid
    # No access for other users or the login user's group; nginx gets rw only.
    expected = lib.acl_from_text(('u::rw-,u:%d:rw-,g::---,m::rw-,o::---' % nginx_uid).encode())
    if not expected:
        raise OSError(ctypes.get_errno(), 'Unable to construct socket ACL')
    actual = None
    try:
        if lib.acl_set_file(os.fsencode(path), 0x8000, expected) != 0:
            raise OSError(ctypes.get_errno(), 'Unable to set socket ACL')
        actual = lib.acl_get_file(os.fsencode(path), 0x8000)
        if not actual or lib.acl_cmp(expected, actual) != 0:
            raise RuntimeError('Applied socket ACL did not match the requested ACL.')
    finally:
        if actual:
            lib.acl_free(actual)
        lib.acl_free(expected)

def self_test():
    STATE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.NamedTemporaryFile(prefix='acl-check-', dir=STATE.parent) as value:
        set_exact_acl(pathlib.Path(value.name))
    print('libacl read/write verification passed on an empty owned temporary file.')

def apply_acl():
    require_original_stopped()
    before = socket_identity()
    set_exact_acl(PATH)
    if socket_identity() != before:
        raise RuntimeError('Socket was replaced during ACL application.')
    require_original_stopped()
    STATE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.NamedTemporaryFile(mode='w', prefix='socket-', dir=STATE.parent, delete=False) as value:
        temporary = pathlib.Path(value.name)
        json.dump(before, value)
        value.write('\n')
    try:
        os.replace(temporary, STATE)
    finally:
        if temporary.exists():
            temporary.unlink()
    print('Socket ACL verified: owner and nginx only.')

def service_guard():
    if HANDOFF.exists():
        raise RuntimeError('Administrator handoff is active; recovery will not reactivate.')
    require_original_stopped()
    if socket_identity() != saved_identity():
        raise RuntimeError('Expected socket-activation listener is not present.')

def stop_units():
    # Gunicorn gets LISTEN_FDS; it will not unlink this path on shutdown.
    # RemoveOnStop=no prevents the socket unit from unlinking a replacement.
    run(['/usr/bin/systemctl', '--user', 'stop', UNIT + '.service', UNIT + '.socket'])

def ensure():
    STATE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (STATE.parent / 'reconcile.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        state, pid = original_snapshot()
        action = recovery_decision(state, pid, HANDOFF.exists())
        if action == 'start':
            run(['/usr/bin/systemctl', '--user', 'start', UNIT + '.service'])
        elif action == 'stop':
            # Never unlink here: the original service may have replaced the path.
            stop_units()
        print('Recovery reconciliation: original=%s pid=%d action=%s' % (state, pid, action))

def handoff():
    STATE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (STATE.parent / 'reconcile.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        # Persist intent before stopping the timer; even a queued ensure cannot restart us.
        HANDOFF.write_text(json.dumps({'handed_off': True}) + '\n')
        HANDOFF.chmod(0o600)
        load = subprocess.run(['/usr/bin/systemctl', '--user', 'show', UNIT + '.timer',
                               '-p', 'LoadState', '--value'], capture_output=True, text=True)
        if load.stdout.strip() != 'not-found':
            run(['/usr/bin/systemctl', '--user', 'disable', '--now', UNIT + '.timer'])
        stop_units()
        if original_state() in {'failed', 'inactive'}:
            remove_owned_stale_socket()
            print('Recovery timer disabled, user units stopped, owned disconnected socket removed.')
        else:
            print('Recovery timer disabled and user units stopped; original socket left untouched.')
        print('An administrator may now start the original musicgen.service.')

if __name__ == '__main__':
    identity()
    actions = {'guard': guard, 'acl': apply_acl, 'service-guard': service_guard,
               'self-test': self_test, 'handoff': handoff, 'ensure': ensure}
    if len(sys.argv) != 2 or sys.argv[1] not in actions:
        raise SystemExit('Usage: musicgen-user-recovery.py guard|acl|service-guard|self-test|handoff|ensure')
    try:
        actions[sys.argv[1]]()
    except Exception as error:
        raise SystemExit(str(error))
'''

SOCKET_SOURCE = f'''[Unit]
Description=AI recovery listener managed by abarry (not enabled at boot)

[Socket]
ListenStream={SOCKET}
SocketMode=0600
RemoveOnStop=no
ExecStartPre=/usr/bin/python3 {HELPER} guard
ExecStartPost=/usr/bin/python3 {HELPER} acl
Service={UNIT}.service
'''

SERVICE_SOURCE = f'''[Unit]
Description=AI recovery Gunicorn managed by abarry (not enabled at boot)
Requires={UNIT}.socket
After={UNIT}.socket
StartLimitIntervalSec=300
StartLimitBurst=20

[Service]
Type=simple
WorkingDirectory=/home/abarry/musicgen/api
Environment="PATH=/home/abarry/musicgen/musicgenenv/bin"
Environment="GOOGLE_APPLICATION_CREDENTIALS=/home/abarry/keys/stageoneed-5875da4c9c17.json"
EnvironmentFile=/home/abarry/keys/jarvislabs.env
EnvironmentFile=/home/abarry/keys/stageone.env
ExecStartPre=/usr/bin/python3 {HELPER} service-guard
# Gunicorn receives the socket through systemd LISTEN_FDS; no separate bind.
ExecStart=/home/abarry/musicgen/musicgenenv/bin/gunicorn --workers 2 --worker-class gthread --threads 8 --timeout 120 -m 007 wsgi:app
Restart=on-failure
RestartSec=30s
TimeoutStopSec=45s
'''

ENSURE_SOURCE = f'''[Unit]
Description=Reconcile AI recovery with the original system service

[Service]
Type=oneshot
ExecStart=/usr/bin/python3 {HELPER} ensure
TimeoutStartSec=60s
'''

TIMER_SOURCE = f'''[Unit]
Description=Check for failed AI service after boot and every 30 seconds

[Timer]
OnBootSec=90s
OnUnitActiveSec=30s
AccuracySec=5s
Unit={UNIT}-ensure.service

[Install]
WantedBy=timers.target
'''

PREVIOUS_HASHES = {
    'musicgen-user-recovery.py': 'f85c38c02f8d11b225e2e29980ad218e59b48ae186d6ebb38d22c04d306cce95',
    'musicgen-user-recovery.socket': 'b1d1e3405466a09d7aa35b4820101ff5d4e13a6c1345925ab60f85480d6fe718',
    # Exact three-worker unit installed before the measured memory reduction.
    'musicgen-user-recovery.service': '4cabc042e9fe2588d6148d645e15f5f7da5ed7df143b9294d9cf9dab85fa743d',
}


def run(args, check=True):
    value = subprocess.run(args, check=check, text=True, capture_output=True)
    if value.stdout.strip():
        print(value.stdout.strip(), flush=True)
    if value.stderr.strip():
        print(value.stderr.strip(), file=sys.stderr, flush=True)
    return value


def install():
    if pwd.getpwuid(os.getuid()).pw_name != 'abarry' or pathlib.Path.home() != HOME:
        raise RuntimeError('Installer must run as abarry with its normal home directory.')
    original = subprocess.check_output(['/usr/bin/systemctl', 'show', 'musicgen.service',
        '-p', 'User', '-p', 'WorkingDirectory', '-p', 'ActiveState'], text=True)
    properties = dict(line.split('=', 1) for line in original.splitlines())
    if properties != {'User': 'abarry', 'WorkingDirectory': '/home/abarry/musicgen/api', 'ActiveState': 'failed'}:
        raise RuntimeError('Expected the known failed system service; inspect before installing: ' + str(properties))
    linger = subprocess.check_output(['/usr/bin/loginctl', 'show-user', 'abarry', '-p', 'Linger', '--value'], text=True).strip()
    if linger != 'yes':
        raise RuntimeError('User lingering is not enabled; recovery would not reliably survive logout.')
    run(['/usr/bin/systemctl', '--user', 'is-system-running'])
    for path in ['/home/abarry/keys/jarvislabs.env', '/home/abarry/keys/stageone.env',
                 '/home/abarry/keys/stageoneed-5875da4c9c17.json']:
        if not os.access(path, os.R_OK):
            raise RuntimeError('Required environment/credential file is not readable: ' + path)
    if not os.access('/home/abarry/musicgen/musicgenenv/bin/gunicorn', os.X_OK):
        raise RuntimeError('Existing Gunicorn executable is unavailable.')
    entries = {HELPER: HELPER_SOURCE, UNIT_DIR / (UNIT + '.socket'): SOCKET_SOURCE,
               UNIT_DIR / (UNIT + '.service'): SERVICE_SOURCE,
               UNIT_DIR / (UNIT + '-ensure.service'): ENSURE_SOURCE,
               UNIT_DIR / (UNIT + '.timer'): TIMER_SOURCE}
    changed = {}
    for path, content in entries.items():
        if path.exists() or path.is_symlink():
            if path.is_symlink() or not path.is_file() or path.stat().st_uid != os.getuid():
                raise RuntimeError('Unexpected ownership/type for recovery artifact: ' + str(path))
            previous = path.read_bytes()
            if previous != content.encode() and hashlib.sha256(previous).hexdigest() != PREVIOUS_HASHES.get(path.name):
                raise RuntimeError('Existing recovery artifact differs; refusing to overwrite: ' + str(path))
            if previous != content.encode():
                changed[path] = previous
    if (STATE_DIR / 'handoff.json').exists():
        raise RuntimeError('Administrator handoff is active; installer will not re-enable recovery.')
    if SOCKET.exists() or SOCKET.is_symlink():
        if not HELPER.exists():
            raise RuntimeError('Socket exists without known recovery helper; refusing replacement.')
        run(['/usr/bin/python3', str(HELPER), 'service-guard'])
    STATE_DIR.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.TemporaryDirectory(prefix='unit-check-', dir=STATE_DIR) as directory:
        temporary = pathlib.Path(directory)
        for suffix, content in [('socket', SOCKET_SOURCE), ('service', SERVICE_SOURCE),
                                ('timer', TIMER_SOURCE), ('ensure.service', ENSURE_SOURCE)]:
            name = UNIT + '-ensure.service' if suffix == 'ensure.service' else UNIT + '.' + suffix
            (temporary / name).write_text(content)
        # The helper is syntax-checked before installation; no environment values are emitted.
        compile(HELPER_SOURCE, str(HELPER), 'exec')
        # systemd verifies the real installed executable and the unit directives.
        run(['/usr/bin/systemd-analyze', '--user', 'verify', str(temporary / (UNIT + '.socket')),
             str(temporary / (UNIT + '.service')), str(temporary / (UNIT + '-ensure.service')),
             str(temporary / (UNIT + '.timer'))])
    backup = STATE_DIR / 'install-backups' / datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
    backup.mkdir(parents=True, mode=0o700)
    for path, previous in changed.items():
        saved = backup / path.name
        saved.write_bytes(previous)
        saved.chmod(0o600)
    for path, content in entries.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists() or path in changed:
            with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, prefix='.recovery-', delete=False) as value:
                staging = pathlib.Path(value.name)
                value.write(content)
            staging.chmod(0o700 if path == HELPER else 0o600)
            os.replace(staging, path)
    run(['/usr/bin/python3', str(HELPER), 'self-test'])
    run(['/usr/bin/systemctl', '--user', 'daemon-reload'])
    # Enable only the timer. Original system-service state decides whether recovery starts.
    run(['/usr/bin/systemctl', '--user', 'enable', '--now', UNIT + '.timer'])
    run(['/usr/bin/systemctl', '--user', 'is-active', UNIT + '.timer'])
    run(['/usr/bin/systemctl', '--user', 'show', UNIT + '.service', '-p', 'ActiveState',
         '-p', 'MainPID', '-p', 'Restart', '-p', 'RestartUSec', '-p', 'NRestarts'])
    print('Recovery timer enabled. Verify HTTP/backend health before declaring recovery complete.')
    print('Configured two workers with eight threads each. An already running master keeps its current workers until explicitly adjusted or restarted.')
    print('Socket/service are not enabled at boot. Timer only starts recovery if original is failed with PID 0.')
    print('Previous changed recovery files backed up at: ' + str(backup))
    print('Ordered handoff (run as abarry): /usr/bin/python3 ' + str(HELPER) + ' handoff')


if __name__ == '__main__':
    if len(sys.argv) != 1:
        raise SystemExit('Run this installer without arguments as abarry.')
    try:
        install()
    except Exception as error:
        raise SystemExit(str(error))
