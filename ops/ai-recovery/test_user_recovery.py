import json
import pathlib
import runpy
import socket
import tempfile
import types
import unittest
from unittest import mock

INSTALLER = runpy.run_path(str(pathlib.Path(__file__).with_name('install-user-recovery.py')), run_name='inspect')


def helper_module():
    module = types.ModuleType('recovery_under_test')
    exec(compile(INSTALLER['HELPER_SOURCE'], '<recovery-helper>', 'exec'), module.__dict__)
    return module


class RecoveryPolicyTests(unittest.TestCase):
    def test_only_failed_original_with_no_main_process_starts_recovery(self):
        module = helper_module()
        for state, pid, expected in [
            ('failed', 0, 'start'), ('failed', 25, 'wait'),
            ('active', 25, 'stop'), ('activating', 0, 'stop'),
            ('activating', 25, 'stop'), ('inactive', 0, 'stop'),
            ('deactivating', 25, 'stop'), ('reloading', 25, 'stop'),
            ('unknown', 0, 'wait'),
        ]:
            with self.subTest(state=state, pid=pid):
                self.assertEqual(module.recovery_decision(state, pid, False), expected)
                self.assertEqual(module.recovery_decision(state, pid, True), 'stop')

    def test_reconcile_never_unlinks_or_starts_for_manual_stop(self):
        module = helper_module()
        with tempfile.TemporaryDirectory() as directory:
            base = pathlib.Path(directory)
            with mock.patch.object(module, 'STATE', base / 'socket.json'), \
                 mock.patch.object(module, 'HANDOFF', base / 'handoff.json'), \
                 mock.patch.object(module, 'original_snapshot', return_value=('inactive', 0)), \
                 mock.patch.object(module, 'run') as run, \
                 mock.patch.object(module, 'stop_units') as stop, \
                 mock.patch.object(module, 'remove_owned_stale_socket') as unlink:
                module.ensure()
                stop.assert_called_once_with()
                run.assert_not_called()
                unlink.assert_not_called()

    def test_reconcile_starts_known_failed_service_without_removing_socket(self):
        module = helper_module()
        with tempfile.TemporaryDirectory() as directory:
            base = pathlib.Path(directory)
            with mock.patch.object(module, 'STATE', base / 'socket.json'), \
                 mock.patch.object(module, 'HANDOFF', base / 'handoff.json'), \
                 mock.patch.object(module, 'original_snapshot', return_value=('failed', 0)), \
                 mock.patch.object(module, 'run') as run, \
                 mock.patch.object(module, 'stop_units') as stop, \
                 mock.patch.object(module, 'remove_owned_stale_socket') as unlink:
                module.ensure()
                run.assert_called_once_with(['/usr/bin/systemctl', '--user', 'start', 'musicgen-user-recovery.service'])
                stop.assert_not_called()
                unlink.assert_not_called()

    def test_handoff_disables_timer_before_stopping_and_prevents_reactivation(self):
        module = helper_module()
        with tempfile.TemporaryDirectory() as directory:
            base = pathlib.Path(directory)
            marker = base / 'handoff.json'
            events = []
            def disable(args):
                self.assertTrue(marker.exists(), 'Persist handoff before timer changes')
                self.assertEqual(args, ['/usr/bin/systemctl', '--user', 'disable', '--now', 'musicgen-user-recovery.timer'])
                events.append('disabled')
            with mock.patch.object(module, 'STATE', base / 'socket.json'), \
                 mock.patch.object(module, 'HANDOFF', marker), \
                 mock.patch.object(module.subprocess, 'run', return_value=types.SimpleNamespace(stdout='loaded\n')), \
                 mock.patch.object(module, 'run', side_effect=disable), \
                 mock.patch.object(module, 'stop_units', side_effect=lambda: events.append('stopped')), \
                 mock.patch.object(module, 'original_state', return_value='active'), \
                 mock.patch.object(module, 'remove_owned_stale_socket') as unlink:
                module.handoff()
                self.assertEqual(events, ['disabled', 'stopped'])
                unlink.assert_not_called()
                with mock.patch.object(module, 'original_snapshot', return_value=('failed', 0)):
                    module.ensure()
                self.assertEqual(events, ['disabled', 'stopped', 'stopped'])


class SocketOwnershipTests(unittest.TestCase):
    def test_only_recorded_disconnected_socket_can_be_removed(self):
        module = helper_module()
        with tempfile.TemporaryDirectory() as directory:
            base = pathlib.Path(directory)
            path = base / 'app.sock'
            state = base / 'socket.json'
            with mock.patch.object(module, 'PATH', path), mock.patch.object(module, 'STATE', state), \
                 mock.patch.object(module, 'require_original_stopped'):
                with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as listener:
                    listener.bind(str(path))
                    state.write_text(json.dumps(module.socket_identity()))
                module.remove_owned_stale_socket()
                self.assertFalse(path.exists())

    def test_live_socket_and_mismatched_inode_are_never_removed(self):
        module = helper_module()
        with tempfile.TemporaryDirectory() as directory:
            base = pathlib.Path(directory)
            path = base / 'app.sock'
            state = base / 'socket.json'
            with mock.patch.object(module, 'PATH', path), mock.patch.object(module, 'STATE', state), \
                 mock.patch.object(module, 'require_original_stopped'):
                with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as listener:
                    listener.bind(str(path))
                    listener.listen(2)
                    saved = module.socket_identity()
                    state.write_text(json.dumps(saved))
                    with self.assertRaisesRegex(RuntimeError, 'listener is still using'):
                        module.remove_owned_stale_socket()
                    self.assertTrue(path.exists())
                saved['inode'] += 1
                state.write_text(json.dumps(saved))
                with self.assertRaisesRegex(RuntimeError, 'unrecognized listener'):
                    module.remove_owned_stale_socket()
                self.assertTrue(path.exists())


if __name__ == '__main__':
    unittest.main()
