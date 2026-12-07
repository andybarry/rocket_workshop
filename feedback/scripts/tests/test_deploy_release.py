import contextlib
import importlib.util
import io
import json
import os
import signal
from pathlib import Path
import sqlite3
import tarfile
import tempfile
import unittest
from unittest import mock


spec = importlib.util.spec_from_file_location('deploy_release', Path(__file__).parents[1] / 'deploy-release.py')
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


def make_archive(path, extras=(), prefix=''):
    contents = {name: b'app data' for name in deploy.REQUIRED}
    contents['package.json'] = json.dumps({'dependencies': {
        'express': '4.21.2', 'cors': '2.8.5', 'better-sqlite3': '9.2.2'}}).encode()
    with tarfile.open(path, 'w:gz') as archive:
        for name, content in contents.items():
            member = tarfile.TarInfo(prefix + name)
            member.size = len(content)
            archive.addfile(member, io.BytesIO(content))
        for member, content in extras:
            archive.addfile(member, io.BytesIO(content) if content is not None else None)


class ArchiveSafetyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_legitimate_tar_dot_prefix_is_accepted(self):
        archive = self.root / 'release.tgz'
        make_archive(archive, prefix='./')
        deploy.extract_release(archive, self.root / 'stage')
        self.assertTrue((self.root / 'stage/dist/index.html').is_file())

    @unittest.skipIf(os.name == 'nt', 'Unix permissions are verified on Linux')
    def test_public_directories_remain_traversable_with_private_umask(self):
        archive = self.root / 'release.tgz'
        member = tarfile.TarInfo('./dist/assets/nested/app.js')
        member.size = 4
        make_archive(archive, [(member, b'code')], prefix='./')
        previous = os.umask(0o077)
        try:
            deploy.extract_release(archive, self.root / 'stage')
        finally:
            os.umask(previous)
        self.assertEqual((self.root / 'stage').stat().st_mode & 0o777, 0o700)
        for name in ['dist', 'dist/assets', 'dist/assets/nested']:
            self.assertEqual((self.root / 'stage' / name).stat().st_mode & 0o777, 0o755)

    def test_forbidden_members_fail_before_extracting_any_file(self):
        for name in ['../outside', '/etc/passwd', 'dist/../../outside',
                     'database/feedback.db', 'dist/leaked.sqlite', '.env',
                     'dist/.env', 'ecosystem.config.cjs']:
            with self.subTest(name=name):
                archive = self.root / 'release.tgz'
                member = tarfile.TarInfo(name)
                member.size = 4
                make_archive(archive, [(member, b'nope')])
                with self.assertRaises(deploy.DeployError):
                    deploy.extract_release(archive, self.root / 'stage')
                self.assertFalse((self.root / 'stage').exists())

    def test_link_inside_allowed_dist_is_rejected_before_extraction(self):
        archive = self.root / 'release.tgz'
        member = tarfile.TarInfo('dist/linked.txt')
        member.type = tarfile.SYMTYPE
        member.linkname = '/etc/shadow'
        make_archive(archive, [(member, None)])
        with self.assertRaises(deploy.DeployError):
            deploy.extract_release(archive, self.root / 'stage')
        self.assertFalse((self.root / 'stage').exists())

    def test_normalized_duplicate_is_rejected(self):
        archive = self.root / 'release.tgz'
        member = tarfile.TarInfo('./server.js')
        member.size = 4
        make_archive(archive, [(member, b'nope')])
        with self.assertRaises(deploy.DeployError):
            deploy.extract_release(archive, self.root / 'stage')


class ResourceGuardTests(unittest.TestCase):
    def test_orphaned_install_refuses_new_install_budget(self):
        engine = deploy.Deployment()
        with mock.patch.object(deploy, 'require_memory_headroom'), \
             mock.patch.object(deploy, 'command', return_value='feedback-install-orphan.service loaded active running') as command:
            with self.assertRaisesRegex(deploy.DeployError, 'overlapping install budgets'):
                engine.limited_install(Path('/unused'), 'new', 384 * 1024**2)
            self.assertEqual(command.call_count, 1)
            self.assertEqual(command.call_args.args[0][0], 'systemctl')

    @unittest.skipIf(os.name == 'nt', 'Unix shutdown signals')
    def test_install_termination_stops_entire_unit_despite_second_signal(self):
        engine = deploy.Deployment()
        old_handler = signal.getsignal(signal.SIGTERM)
        def run(args, **kwargs):
            if args[0] == 'systemctl':
                return ''  # No orphaned installation.
            os.kill(os.getpid(), signal.SIGTERM)
        def stop(args, **kwargs):
            self.assertEqual(args, ['systemctl', '--user', 'stop', 'feedback-install-test'])
            os.kill(os.getpid(), signal.SIGTERM)  # Must be ignored during cleanup.
            return mock.Mock(returncode=0)
        with mock.patch.object(deploy, 'require_memory_headroom'), \
             mock.patch.object(deploy, 'command', side_effect=run), \
             mock.patch.object(deploy.subprocess, 'run', side_effect=stop) as cleanup:
            with self.assertRaisesRegex(deploy.DeployError, 'interrupted by signal'):
                engine.limited_install(Path('/unused'), 'test', 384 * 1024**2)
            cleanup.assert_called_once()
        self.assertEqual(signal.getsignal(signal.SIGTERM), old_handler)

    @unittest.skipIf(os.name == 'nt', 'Linux /proc socket format')
    def test_smoke_listener_must_belong_to_process_and_bind_loopback(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / '123/fd').mkdir(parents=True)
            (root / '123/net').mkdir()
            (root / '123/fd/7').symlink_to('socket:[456]')
            table = root / '123/net/tcp'
            row = '0: {}:7531 00000000:0000 0A 00000000:00000000 00:00000000 00000000 1000 0 456\n'
            table.write_text('header\n' + row.format('0100007F'))
            self.assertTrue(deploy.loopback_listener(123, 30001, root))
            table.write_text('header\n' + row.format('00000000'))
            with self.assertRaisesRegex(deploy.DeployError, 'non-loopback'):
                deploy.loopback_listener(123, 30001, root)

    def test_kernel_files_must_show_finite_memory_and_zero_swap(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            membership = root / 'membership'
            membership.write_text('0::/user.slice/test.service\n')
            group = root / 'cgroup/user.slice/test.service'
            group.mkdir(parents=True)
            (group / 'memory.swap.max').write_text('0')
            (group / 'memory.max').write_text('max')
            with self.assertRaises(deploy.DeployError):
                deploy.verify_cgroup_limit(1024, membership, root / 'cgroup')
            (group / 'memory.max').write_text('1024')
            self.assertEqual(deploy.verify_cgroup_limit(1024, membership, root / 'cgroup'), 1024)
            (group / 'memory.swap.max').write_text('max')
            with self.assertRaises(deploy.DeployError):
                deploy.verify_cgroup_limit(1024, membership, root / 'cgroup')

    def test_missing_cap_never_launches_npm(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            stage = root / 'releases/test'
            stage.mkdir(parents=True)
            with mock.patch.object(deploy, 'STATE', root), \
                 mock.patch.object(deploy, 'verify_cgroup_limit', side_effect=deploy.DeployError('no cap')), \
                 mock.patch.object(deploy, 'command') as command:
                with self.assertRaises(deploy.DeployError):
                    deploy.guarded_work(stage, 384 * 1024**2)
                command.assert_not_called()

    def test_headroom_keeps_reserve_above_install_cap(self):
        with tempfile.TemporaryDirectory() as directory:
            info = Path(directory) / 'meminfo'
            info.write_text('MemAvailable: 500000 kB\n')
            with self.assertRaises(deploy.DeployError):
                deploy.require_memory_headroom(384 * 1024**2, info)
            info.write_text('MemAvailable: 900000 kB\n')
            deploy.require_memory_headroom(384 * 1024**2, info)


class DatabaseBackupTests(unittest.TestCase):
    def test_online_backup_includes_uncheckpointed_wal_and_does_not_alter_source(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'feedback.db'
            target = Path(directory) / 'backup.db'
            live = sqlite3.connect(source)
            self.addCleanup(live.close)
            live.execute('PRAGMA journal_mode=WAL')
            live.execute('PRAGMA wal_autocheckpoint=0')
            live.execute('CREATE TABLE feedback (id INTEGER PRIMARY KEY, value TEXT)')
            live.execute("INSERT INTO feedback(value) VALUES ('preserve me')")
            live.commit()
            self.assertTrue(Path(str(source) + '-wal').exists())
            deploy.sqlite_backup(source, target)
            with sqlite3.connect(target) as backup:
                self.assertEqual(backup.execute('SELECT value FROM feedback').fetchall(), [('preserve me',)])
            self.assertEqual(live.execute('SELECT COUNT(*) FROM feedback').fetchone(), (1,))
            live.close()


class DeploymentFailureTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.app, self.state = self.root / 'app', self.root / 'state'
        self.app.mkdir()
        self.state.mkdir()
        for name in deploy.SCOPED:
            path = self.app / name
            path.parent.mkdir(parents=True, exist_ok=True)
            if name in ('dist', 'node_modules'):
                path.mkdir()
                (path / 'original.txt').write_text('original ' + name)
            else:
                path.write_bytes(b'app data')
        self.database = self.app / 'database/feedback.db'
        with sqlite3.connect(self.database) as db:
            db.execute('CREATE TABLE feedback (value TEXT)')
            db.execute("INSERT INTO feedback VALUES ('keep this survey')")
        self.engine = deploy.Deployment(self.app, self.state)
        self.archive = self.root / 'release.tgz'
        make_archive(self.archive)

    def lock(self, root):
        return contextlib.nullcontext()

    def test_unhealthy_ai_preflight_prevents_even_staging(self):
        with mock.patch.object(deploy, 'deployment_lock', self.lock), \
             mock.patch.object(self.engine, 'preflight', side_effect=deploy.DeployError('AI is down')):
            with self.assertRaises(deploy.DeployError):
                self.engine.deploy(self.archive, deploy.digest(self.archive), 'test', 384 * 1024**2)
        self.assertFalse((self.state / 'releases').exists())
        self.assertFalse((self.state / 'backups').exists())
        self.assertEqual((self.app / 'server.js').read_bytes(), b'app data')

    def test_failed_capped_install_preserves_live_application(self):
        with mock.patch.object(deploy, 'deployment_lock', self.lock), \
             mock.patch.object(self.engine, 'preflight', return_value=({'pid': 123}, self.database)), \
             mock.patch.object(self.engine, 'limited_install', side_effect=deploy.DeployError('cap failed')):
            with self.assertRaises(deploy.DeployError):
                self.engine.deploy(self.archive, deploy.digest(self.archive), 'test', 384 * 1024**2)
        self.assertFalse((self.state / 'backups/test').exists())
        self.assertEqual((self.app / 'node_modules/original.txt').read_text(), 'original node_modules')
        self.assertEqual((self.app / 'server.js').read_bytes(), b'app data')

    def test_failed_live_health_restores_app_without_restoring_database(self):
        stage = self.state / 'stage'
        stage.mkdir()
        backup = self.state / 'backup'
        backup.mkdir()
        for name in deploy.SCOPED:
            path = stage / name
            path.parent.mkdir(parents=True, exist_ok=True)
            if name in ('dist', 'node_modules'):
                path.mkdir()
                (path / 'new.txt').write_text('new content')
            else:
                path.write_text('new content')
        def verification(database, manifest=None):
            if manifest is not None:
                # Simulate a real submission during a deployment that later fails.
                with sqlite3.connect(database) as db:
                    db.execute("INSERT INTO feedback VALUES ('new survey during deployment')")
                raise deploy.DeployError('AI backend failed after switch')
        with mock.patch.object(self.engine, 'restart') as restart, \
             mock.patch.object(self.engine, 'verify', side_effect=verification):
            with self.assertRaisesRegex(deploy.DeployError, 'previous application restored'):
                self.engine.switch(stage, backup, self.database, {'index.html': 'unused'})
            self.assertEqual(restart.call_count, 2)
        self.assertEqual((self.app / 'server.js').read_bytes(), b'app data')
        self.assertTrue((self.app / 'dist/original.txt').is_file())
        with sqlite3.connect(self.database) as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM feedback').fetchone(), (2,))

    def test_partial_file_switch_failure_restores_already_moved_paths(self):
        stage = self.state / 'stage'
        (stage / 'dist').mkdir(parents=True)
        (stage / 'dist/new.txt').write_text('new')
        backup = self.state / 'backup'
        backup.mkdir()
        # node_modules is missing: failure occurs after dist and original node_modules move.
        with mock.patch.object(self.engine, 'restart'), mock.patch.object(self.engine, 'verify'):
            with self.assertRaisesRegex(deploy.DeployError, 'previous application restored'):
                self.engine.switch(stage, backup, self.database, {})
        self.assertTrue((self.app / 'dist/original.txt').is_file())
        self.assertTrue((self.app / 'node_modules/original.txt').is_file())

    def test_interruption_immediately_after_original_rename_restores_that_path(self):
        stage, backup = self.state / 'stage', self.state / 'backup'
        (stage / 'dist').mkdir(parents=True)
        (stage / 'dist/new.txt').write_text('new')
        backup.mkdir()
        rename = Path.rename
        def rename_then_interrupt(path, target):
            result = rename(path, target)
            if path == self.app / 'dist':
                raise deploy.DeployError('Signal arrived after successful rename')
            return result
        with mock.patch.object(Path, 'rename', rename_then_interrupt), \
             mock.patch.object(self.engine, 'restart'), mock.patch.object(self.engine, 'verify'):
            with self.assertRaisesRegex(deploy.DeployError, 'previous application restored'):
                self.engine.switch(stage, backup, self.database, {})
        self.assertTrue((self.app / 'dist/original.txt').is_file())
        self.assertTrue((self.app / 'node_modules/original.txt').is_file())

    @unittest.skipIf(os.name == 'nt', 'Unix shutdown signals')
    def test_termination_rolls_back_and_second_signal_does_not_interrupt_restoration(self):
        stage, backup = self.state / 'stage', self.state / 'backup'
        stage.mkdir()
        backup.mkdir()
        for name in deploy.SCOPED:
            path = stage / name
            path.parent.mkdir(parents=True, exist_ok=True)
            if name in ('dist', 'node_modules'):
                path.mkdir()
                (path / 'new.txt').write_text('new')
            else:
                path.write_text('new')
        old_handler = signal.getsignal(signal.SIGTERM)
        def interrupted_restart():
            os.kill(os.getpid(), signal.SIGTERM)
        with mock.patch.object(self.engine, 'restart', side_effect=interrupted_restart) as restart, \
             mock.patch.object(self.engine, 'verify'):
            with self.assertRaisesRegex(deploy.DeployError, 'previous application restored'):
                self.engine.switch(stage, backup, self.database, {})
            self.assertEqual(restart.call_count, 2)
        self.assertEqual(signal.getsignal(signal.SIGTERM), old_handler)
        self.assertEqual((self.app / 'server.js').read_bytes(), b'app data')
        self.assertTrue((self.app / 'dist/original.txt').is_file())


if __name__ == '__main__':
    unittest.main()
