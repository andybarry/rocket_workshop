#!/usr/bin/env python3
"""Deploy feedback without installing into the running application's directory.

Run as abarry on the production host. Installation and the staging smoke test
must run in a verified cgroup-v2 memory limit. Missing systemd user delegation
is a hard failure, never a reason to run npm without a limit.
"""
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import signal
import socket
import sqlite3
import subprocess
import sys
import tarfile
import time
import urllib.parse
import urllib.request

APP = Path('/home/abarry/feedback')
STATE = Path('/home/abarry/feedback-deploy')
AI = 'https://ai.stageoneeducation.com'
FEEDBACK = 'https://input.stageoneeducation.com'
REQUIRED = {'package.json', 'package-lock.json', 'server.js',
            'database/db.js', 'database/schema.sql', 'dist/index.html'}
SCOPED = ['dist', 'node_modules', 'package.json', 'package-lock.json',
          'server.js', 'database/db.js', 'database/schema.sql']
ROUTES = ['/', '/feedback', '/artificial-intelligence-feedback-survey.html',
          '/robotics-feedback-survey.html', '/mechanical-engineering-feedback-survey.html',
          '/instructor-feedback-survey.html']


class DeployError(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise DeployError(message)


def digest(path):
    value = hashlib.sha256()
    with Path(path).open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def command(args, *, cwd=None, timeout=60, env=None):
    result = subprocess.run(args, cwd=cwd, env=env, capture_output=True,
                            text=True, timeout=timeout)
    if result.returncode:
        # PM2 output can contain process environments. Never dump it.
        raise DeployError(f'{args[0]} {args[1] if len(args)>1 else ""} failed (exit {result.returncode})')
    return result.stdout


def http_bytes(url, maximum=2 * 1024 * 1024):
    request = urllib.request.Request(url, headers={'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(request, timeout=10) as response:
        require(response.status == 200, f'HTTP check failed: {url}')
        data = response.read(maximum + 1)
        require(len(data) <= maximum, f'Unexpectedly large HTTP response: {url}')
        return data


def check_public_health():
    page = http_bytes(AI + '/')
    require(b'<html' in page.lower() and b'<title' in page.lower(), 'AI homepage is not valid HTML')
    capabilities = json.loads(http_bytes(AI + '/classifier-capabilities'))
    require(isinstance(capabilities, dict) and isinstance(capabilities.get('embedImage'), bool),
            'AI backend capability check failed')
    health = json.loads(http_bytes(FEEDBACK + '/api/health'))
    require(isinstance(health, dict) and health.get('status') == 'OK', 'Feedback health check failed')


@contextlib.contextmanager
def deployment_lock(root):
    import fcntl  # Linux server only; pure helpers/tests remain importable elsewhere.
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(not root.is_symlink(), 'Deployment state directory may not be a symbolic link')
    fd = os.open(root / 'deploy.lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise DeployError('Another feedback deployment is in progress') from error
        yield


def allowed_file(name):
    parts = name.split('/')
    if not parts or any(part in ('', '.', '..') for part in parts) or '\\' in name:
        return False
    if name in {'package.json', 'package-lock.json', 'server.js'}:
        return True
    if parts[0] == 'dist' and len(parts) > 1:
        return (not any(part.startswith('.') for part in parts[1:]) and
                not re.search(r'\.(db|sqlite|sqlite3)(-wal|-shm)?$', name, re.I) and
                parts[-1] not in {'ecosystem.config.cjs', 'feedback.service'})
    return name in {'database/db.js', 'database/schema.sql'}


def make_public_directories_readable(dist):
    # mkdir(mode=0755) is still restricted by the engine's private umask.
    for directory in [dist, *(path for path in dist.rglob('*') if path.is_dir())]:
        require(not directory.is_symlink(), 'Public build contains a linked directory')
        directory.chmod(0o755)


def extract_release(archive, stage):
    """Validate every member before writing any of it; never use extractall."""
    require(not stage.exists(), 'Release directory already exists; choose a new release ID')
    with tarfile.open(archive, 'r:gz') as package:
        files, seen, total = [], set(), 0
        for count, member in enumerate(package, 1):
            require(count <= 10000, 'Too many archive members')
            name = member.name.rstrip('/') if member.isdir() else member.name
            while name.startswith('./'):
                name = name[2:]
            if member.isdir() and name in ('', '.'):
                continue
            require(name not in seen, f'Duplicate archive member: {name}')
            seen.add(name)
            parts = name.split('/')
            require(not name.startswith('/') and '\\' not in name and
                    all(p not in ('', '.', '..') for p in parts), f'Unsafe archive path: {name}')
            if member.isdir():
                require(name == 'database' or name == 'dist' or name.startswith('dist/'),
                        f'Unexpected archive directory: {name}')
                continue
            require(member.isfile() and allowed_file(name), f'Forbidden archive member: {name}')
            require(0 <= member.size <= 64 * 1024 * 1024, f'Archive member too large: {name}')
            total += member.size
            require(total <= 256 * 1024 * 1024, 'Archive expands beyond release size limit')
            files.append((name, member))
        require(REQUIRED.issubset({name for name, member in files}), 'Archive is missing required application files')
        stage.mkdir(mode=0o700, parents=True)
        for name, member in files:
            destination = stage / name
            destination.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
            with package.extractfile(member) as source, destination.open('xb') as output:
                shutil.copyfileobj(source, output, 1024 * 1024)
            destination.chmod(0o644)
        make_public_directories_readable(stage / 'dist')


def verify_cgroup_limit(cap_bytes, proc_cgroup=Path('/proc/self/cgroup'),
                        cgroup_root=Path('/sys/fs/cgroup')):
    """Read the kernel's effective group files, not just systemd's requested setting."""
    groups = [line.split(':', 2)[2] for line in proc_cgroup.read_text().splitlines()
              if line.startswith('0::')]
    require(len(groups) == 1, 'Unified cgroup-v2 membership is required')
    relative = PurePosixPath(groups[0])
    require('..' not in relative.parts, 'Invalid cgroup membership')
    group = cgroup_root.joinpath(*relative.parts[1:])
    limit = (group / 'memory.max').read_text().strip()
    swap = (group / 'memory.swap.max').read_text().strip()
    require(limit.isdigit() and 0 < int(limit) <= cap_bytes,
            'Memory limit is not enforced; refusing to launch npm or staging server')
    require(swap == '0', 'Staging swap limit is not enforced')
    return int(limit)


def require_memory_headroom(cap_bytes, meminfo=Path('/proc/meminfo')):
    available = next((int(line.split()[1]) * 1024 for line in meminfo.read_text().splitlines()
                      if line.startswith('MemAvailable:')), None)
    require(available is not None and available >= cap_bytes + 256 * 1024**2,
            'Insufficient available RAM for capped install plus 256 MiB safety reserve')


def loopback_listener(pid, port, proc_root=Path('/proc')):
    owned = set()
    for fd in (proc_root / str(pid) / 'fd').iterdir():
        try:
            target = os.readlink(fd)
        except OSError:
            continue
        match = re.fullmatch(r'socket:\[(\d+)\]', target)
        if match:
            owned.add(match.group(1))
    addresses = []
    for table in ['tcp', 'tcp6']:
        path = proc_root / str(pid) / 'net' / table
        if not path.exists():
            continue
        for row in path.read_text().splitlines()[1:]:
            fields = row.split()
            if len(fields) > 9 and fields[3] == '0A' and fields[9] in owned:
                address, number = fields[1].split(':')
                if int(number, 16) == port:
                    addresses.append(address)
    require(all(address in ('0100007F', '00000000000000000000000001000000')
                for address in addresses), 'Staging server bound to a non-loopback interface')
    return bool(addresses)


@contextlib.contextmanager
def shutdown_signals(handler):
    signals = [getattr(signal, name) for name in ('SIGTERM', 'SIGHUP', 'SIGINT') if hasattr(signal, name)]
    previous = {number: signal.getsignal(number) for number in signals}
    try:
        for number in signals:
            signal.signal(number, handler)
        yield
    finally:
        for number, old in previous.items():
            signal.signal(number, old)


def interrupted(signum, frame):
    raise DeployError(f'Deployment interrupted by signal {signum}')


def guarded_work(stage, cap_bytes):
    """Entry point executed inside systemd's limited service, before npm starts."""
    require(stage.parent == STATE / 'releases' and stage.is_dir() and not stage.is_symlink(),
            'Unexpected staging directory')
    limit = verify_cgroup_limit(cap_bytes)
    print(f'Kernel cgroup limit verified: {limit} bytes; swap disabled', flush=True)
    env = dict(os.environ, NODE_OPTIONS=f'--max-old-space-size={max(96, cap_bytes // (1024*1024) // 2)}',
               npm_config_jobs='1')
    command(['npm', 'ci', '--omit=dev', '--no-audit', '--no-fund'], cwd=stage, env=env, timeout=720)
    command(['node', '--input-type=module', '-e',
             "await import('express'); await import('cors'); const {default:D}=await import('better-sqlite3');"
             "const db=new D(':memory:'); if(db.pragma('integrity_check',{simple:true})!=='ok')process.exit(1);db.close();"],
            cwd=stage, env=env)
    # The smoke test uses a SQLite snapshot, not the live survey database.
    test_db = stage / 'smoke-feedback.db'
    require(test_db.is_file(), 'Staging database snapshot is missing')
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        port = probe.getsockname()[1]
    env.update(NODE_ENV='production', PORT=str(port), FEEDBACK_DB_PATH=str(test_db),
               FEEDBACK_BIND_HOST='127.0.0.1')
    with (stage / 'smoke-test.log').open('wb') as log:
        process = subprocess.Popen(['node', 'server.js'], cwd=stage, env=env,
                                   stdout=log, stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic() + 30
            while True:
                require(process.poll() is None, 'Staging server exited; inspect private smoke-test.log')
                if not loopback_listener(process.pid, port):
                    require(time.monotonic() < deadline, 'Staging server did not open its loopback listener')
                    time.sleep(0.2)
                    continue
                try:
                    health = json.loads(http_bytes(f'http://127.0.0.1:{port}/api/health'))
                    require(health.get('status') == 'OK', 'Staging health failed')
                    break
                except (OSError, ValueError, DeployError):
                    if time.monotonic() >= deadline:
                        raise DeployError('Staging server did not become healthy')
                    time.sleep(0.5)
            expected = (stage / 'dist/index.html').read_bytes()
            for route in ROUTES:
                require(http_bytes(f'http://127.0.0.1:{port}' + route) == expected,
                        f'Staging route returned an unexpected build: {route}')
        finally:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=10)
    print('Limited dependency install and staged runtime checks passed', flush=True)


def sqlite_backup(source, destination):
    require(source.is_file(), 'Live SQLite file is missing')
    require(not destination.exists(), 'Backup destination already exists')
    with sqlite3.connect(source.as_uri() + '?mode=ro', uri=True, timeout=10) as live:
        with sqlite3.connect(destination) as backup:
            deadline = time.monotonic() + 60
            def progress(status, remaining, total):
                if time.monotonic() > deadline:
                    raise DeployError('SQLite backup timed out')
            live.backup(backup, pages=128, progress=progress, sleep=0.1)
            require(backup.execute('PRAGMA integrity_check').fetchall() == [('ok',)],
                    'SQLite backup failed its integrity check')
    destination.chmod(0o600)


class Deployment:
    def __init__(self, app=APP, state=STATE):
        self.app, self.state = Path(app), Path(state)
        self.pm2_env = dict(os.environ, PM2_HOME='/home/abarry/.pm2')

    def process(self):
        rows = json.loads(command(['pm2', 'jlist'], env=self.pm2_env))
        matches = [p for p in rows if p.get('name') == 'feedback-app']
        require(len(matches) == 1, 'Expected exactly one PM2 feedback-app process')
        process = matches[0]
        settings = process.get('pm2_env', {})
        require(settings.get('status') == 'online' and process.get('pid', 0) > 0,
                'Feedback PM2 process is not online')
        require(Path(settings.get('pm_cwd', '')).resolve() == self.app.resolve() and
                Path(settings.get('pm_exec_path', '')).resolve() == self.app / 'server.js',
                'Unexpected PM2 application path')
        return process

    def actual_database(self, process):
        candidates = set()
        for fd in Path('/proc', str(process['pid']), 'fd').iterdir():
            try:
                name = os.readlink(fd)
            except OSError:
                continue
            if name.endswith('/feedback.db'):
                candidates.add(Path(name).resolve())
        allowed = {self.app / 'database/feedback.db', Path('/var/lib/feedback/feedback.db')}
        require(len(candidates) == 1 and candidates.issubset(allowed),
                'Cannot unambiguously identify the SQLite database opened by the running feedback process')
        database = candidates.pop()
        with database.open('rb') as source:
            require(source.read(16) == b'SQLite format 3\x00', 'Opened database is not SQLite')
        return database

    def preflight(self):
        check_public_health()
        process = self.process()
        database = self.actual_database(process)
        require(self.app.is_dir() and not self.app.is_symlink(), 'Unexpected live application directory')
        for name in SCOPED:
            require((self.app / name).exists() and not (self.app / name).is_symlink(),
                    f'Expected live application path is absent or linked: {name}')
        require('memory' in Path('/sys/fs/cgroup/cgroup.controllers').read_text().split(),
                'Host does not expose a cgroup-v2 memory controller')
        command(['systemctl', '--user', 'show', '--property=Version'])
        return process, database

    def limited_install(self, stage, release_id, cap_bytes):
        require_memory_headroom(cap_bytes)
        active_installs = command([
            'systemctl', '--user', 'list-units', '--type=service',
            '--state=active,activating,deactivating,reloading', '--no-legend',
            '--plain', '--no-pager', 'feedback-install-*']).strip()
        require(not active_installs,
                'A previous feedback installation unit is still active; refusing overlapping install budgets')
        unit = 'feedback-install-' + release_id
        args = ['systemd-run', '--user', '--wait', '--pipe', '--collect', '--quiet',
                '--unit=' + unit, '--property=Type=exec',
                '--property=MemoryMax=' + str(cap_bytes),
                '--property=MemoryHigh=' + str(cap_bytes * 4 // 5),
                '--property=MemorySwapMax=0', '--property=OOMPolicy=kill',
                '--property=KillMode=control-group', '--property=RuntimeMaxSec=900',
                '--property=TimeoutStopSec=10', '--working-directory=' + str(stage),
                sys.executable, str(Path(__file__).resolve()),
                '--guarded-work', str(stage), '--cap-bytes', str(cap_bytes)]
        with shutdown_signals(interrupted):
            try:
                output = command(args, timeout=930)
                print(output, end='', flush=True)
            except BaseException:
                # The unit outlives the SSH process. Stop its entire process tree
                # before releasing the deployment lock after a disconnect.
                with shutdown_signals(signal.SIG_IGN):
                    subprocess.run(['systemctl', '--user', 'stop', unit],
                                   capture_output=True, timeout=30)
                raise

    def restart(self):
        command(['pm2', 'restart', 'feedback-app'], env=self.pm2_env)

    def verify(self, database, manifest=None):
        deadline = time.monotonic() + 45
        while True:
            try:
                check_public_health()
                require(self.actual_database(self.process()) == database,
                        'Restarted feedback process opened a different database')
                break
            except Exception:
                if time.monotonic() >= deadline:
                    raise
                time.sleep(2)
        if manifest is not None:
            for name, expected in manifest.items():
                path = self.app / 'dist' / name
                require(digest(path) == expected, f'Installed build differs: {name}')
                payload = http_bytes(FEEDBACK + '/' + urllib.parse.quote(name),
                                     maximum=max(path.stat().st_size, 1))
                require(hashlib.sha256(payload).hexdigest() == expected, f'Public build differs: {name}')
            for route in ROUTES:
                require(http_bytes(FEEDBACK + route) == (self.app / 'dist/index.html').read_bytes(),
                        f'Live route returned an unexpected build: {route}')

    def switch(self, stage, backup, database, manifest):
        """Move only application files; the database and runtime config never move."""
        with shutdown_signals(interrupted):
            return self._switch(stage, backup, database, manifest)

    def _switch(self, stage, backup, database, manifest):
        original = backup / 'original-app'
        original.mkdir()
        config = self.app / 'ecosystem.config.cjs'
        config_hash = digest(config) if config.exists() else None
        try:
            for name in SCOPED:
                saved = original / name
                saved.parent.mkdir(parents=True, exist_ok=True)
                (self.app / name).rename(saved)
                (stage / name).rename(self.app / name)
            self.restart()
            self.verify(database, manifest)
            require((digest(config) if config.exists() else None) == config_hash,
                    'Runtime configuration changed unexpectedly')
        except BaseException as deploy_error:
            failures = []
            # A second terminal disconnect must not interrupt restoration halfway.
            with shutdown_signals(signal.SIG_IGN):
                # Filesystem state is the journal: a signal may arrive immediately
                # after rename succeeds, before a Python list could be updated.
                for name in reversed(SCOPED):
                    if not (original / name).exists():
                        continue
                    try:
                        current = self.app / name
                        failed = stage / ('failed-app/' + name)
                        failed.parent.mkdir(parents=True, exist_ok=True)
                        if current.exists():
                            current.rename(failed)
                        (original / name).rename(current)
                    except Exception as error:
                        failures.append(f'{name}: {type(error).__name__}')
                try:
                    self.restart()
                    self.verify(database)
                except Exception as error:
                    failures.append('rollback health: ' + type(error).__name__)
            if failures:
                raise DeployError('DEPLOY FAILED; rollback requires attention: ' + '; '.join(failures)) from deploy_error
            raise DeployError('Deployment failed; previous application restored and health verified. Database untouched.') from deploy_error

    def deploy(self, archive, expected_sha, release_id, cap_bytes):
        require(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,79}', release_id), 'Invalid release ID')
        require(re.fullmatch(r'[a-fA-F0-9]{64}', expected_sha), 'Invalid SHA256')
        require(128 * 1024**2 <= cap_bytes <= 512 * 1024**2, 'Install cap must be 128–512 MiB')
        require(archive.is_absolute() and archive.is_file() and not archive.is_symlink(), 'Archive must be an absolute regular file')
        require(archive.stat().st_size <= 128 * 1024**2, 'Archive is too large')
        require(digest(archive) == expected_sha.lower(), 'Archive SHA256 mismatch')
        with deployment_lock(self.state):
            before, database = self.preflight()
            require_memory_headroom(cap_bytes)
            for name in ['releases', 'backups']:
                directory = self.state / name
                require(not directory.is_symlink(), f'Deployment {name} directory may not be a symbolic link')
                directory.mkdir(mode=0o700, exist_ok=True)
            stage = self.state / 'releases' / release_id
            extract_release(archive, stage)
            require(stage.stat().st_dev == self.app.stat().st_dev, 'Release and live app must be on the same filesystem')
            package = json.loads((stage / 'package.json').read_text())
            require({'express', 'cors', 'better-sqlite3'}.issubset(package.get('dependencies', {})),
                    'Server runtime dependencies must be production dependencies')
            for name in ['database/db.js', 'database/schema.sql']:
                require((stage / name).read_bytes().replace(b'\r\n', b'\n') ==
                        (self.app / name).read_bytes().replace(b'\r\n', b'\n'),
                        'Database code/schema changes require a separately reviewed migration: ' + name)
            manifest = {str(p.relative_to(stage / 'dist')): digest(p)
                        for p in (stage / 'dist').rglob('*') if p.is_file()}
            sqlite_backup(database, stage / 'smoke-feedback.db')
            self.limited_install(stage, release_id, cap_bytes)
            # Re-check every service after installation and before any live mutation.
            current, live_database = self.preflight()
            require(current['pid'] == before['pid'] and live_database == database,
                    'Live feedback process changed during staging; refusing to switch')
            backup = self.state / 'backups' / release_id
            backup.mkdir(mode=0o700, parents=True)
            sqlite_backup(database, backup / 'feedback.db')
            # Preserve an independent application backup before moving any live path.
            snapshot = backup / 'app-snapshot'
            snapshot.mkdir()
            for name in SCOPED:
                source, destination = self.app / name, snapshot / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                if source.is_dir():
                    shutil.copytree(source, destination, symlinks=True)
                else:
                    shutil.copy2(source, destination)
            # Old hashed bundles remain available to browser tabs opened before deployment.
            for source in (self.app / 'dist/assets').rglob('*'):
                if source.is_file() and not source.is_symlink():
                    destination = stage / 'dist/assets' / source.relative_to(self.app / 'dist/assets')
                    if not destination.exists():
                        destination.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(source, destination)
            make_public_directories_readable(stage / 'dist')
            self.switch(stage, backup, database, manifest)
            record = {'release_id': release_id, 'archive_sha256': expected_sha.lower(),
                      'database_path': str(database), 'backup_directory': str(backup),
                      'build_sha256': manifest, 'install_memory_limit_bytes': cap_bytes,
                      'verified_at_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
            try:
                (backup / 'deployment.json').write_text(json.dumps(record, indent=2) + '\n')
            except OSError as error:
                raise DeployError(f'Release ACTIVE AND VERIFIED, but its deployment receipt could not be written to {backup}. Do not blindly repeat deployment.') from error
            print('DEPLOYED AND VERIFIED: ' + release_id)
            print('Rollback files and consistent SQLite backup: ' + str(backup))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Read-only production health and access preflight')
    parser.add_argument('--archive', type=Path)
    parser.add_argument('--sha256')
    parser.add_argument('--release-id')
    parser.add_argument('--memory-max-mb', type=int, default=384)
    parser.add_argument('--guarded-work', type=Path, help=argparse.SUPPRESS)
    parser.add_argument('--cap-bytes', type=int, help=argparse.SUPPRESS)
    args = parser.parse_args()
    os.umask(0o077)
    try:
        if args.guarded_work is not None:
            require(args.cap_bytes is not None, 'Missing cgroup limit')
            guarded_work(args.guarded_work, args.cap_bytes)
        elif args.check:
            Deployment().preflight()
            require_memory_headroom(args.memory_max_mb * 1024**2)
            print('Preflight passed. Actual memory cap will be proved before npm runs. No live files changed.')
        else:
            require(args.archive is not None and args.sha256 and args.release_id,
                    '--archive, --sha256 and --release-id are required')
            Deployment().deploy(args.archive, args.sha256, args.release_id,
                                args.memory_max_mb * 1024**2)
    except Exception as error:
        print(f'ERROR: {error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
