#!/usr/bin/env bash
# Apply with: sudo bash /home/abarry/ai-recovery-20261207.sh
# Only changes one musicgen systemd drop-in and starts the existing service.
set -euo pipefail
unit=musicgen.service
target=/etc/systemd/system/musicgen.service.d/90-outage-recovery.conf
if [[ "$(systemctl show "$unit" -p User --value)" != abarry ||
      "$(systemctl show "$unit" -p WorkingDirectory --value)" != /home/abarry/musicgen/api ]]; then
    echo 'Unexpected AI service configuration; stopping without changes.' >&2
    exit 1
fi
for command in python3 install mktemp systemctl; do command -v "$command" >/dev/null; done
if [[ "${1:-}" == --check ]]; then
    systemctl show "$unit" -p ActiveState -p Result -p Restart -p RestartUSec -p DropInPaths
    free -m
    echo 'Preflight passed. Applying requires sudo. No settings were changed.'
    exit 0
fi
if [[ $# -ne 0 ]]; then echo 'Usage: bash ai-recovery-20261207.sh [--check]' >&2; exit 2; fi
if [[ $EUID -ne 0 ]]; then echo 'Run this reviewed script with sudo on the AI server.' >&2; exit 1; fi
# The unprivileged recovery may now own nginx's Unix socket. Never start a
# competing system Gunicorn. Complete the ordered handoff as abarry first.
if [[ -f /home/abarry/.config/systemd/user/musicgen-user-recovery.service ]]; then
    app_uid=$(id -u abarry)
    handoff_file=/home/abarry/.local/state/musicgen-user-recovery/handoff.json
    if [[ ! -f "$handoff_file" || -L "$handoff_file" ]]; then
        echo 'User recovery has not completed its recorded handoff. Run its handoff command as abarry first.' >&2
        exit 1
    fi
    if ! python3 - "$handoff_file" "$app_uid" <<'HANDOFF'
import json, os, stat, sys
path, expected_uid = sys.argv[1], int(sys.argv[2])
metadata = os.lstat(path)
assert stat.S_ISREG(metadata.st_mode) and metadata.st_uid == expected_uid
with open(path) as source:
    assert json.load(source).get('handed_off') is True
HANDOFF
    then
        echo 'Invalid user recovery handoff record; refusing competing recovery.' >&2
        exit 1
    fi
    userctl=(runuser -u abarry -- env "XDG_RUNTIME_DIR=/run/user/$app_uid" "DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$app_uid/bus" /usr/bin/systemctl --user)
    if ! recovery_states=$("${userctl[@]}" show musicgen-user-recovery.service musicgen-user-recovery.socket musicgen-user-recovery.timer musicgen-user-recovery-ensure.service -p ActiveState --value); then
        echo 'Cannot verify user recovery state. Complete its handoff before administrator recovery.' >&2
        exit 1
    fi
    while IFS= read -r recovery_state; do
        case "$recovery_state" in
            ''|inactive|failed) ;;
            *) echo 'User recovery is still active. Run its handoff command as abarry before this script.' >&2; exit 1 ;;
        esac
    done <<< "$recovery_states"
    recovery_enabled=$("${userctl[@]}" is-enabled musicgen-user-recovery.timer 2>/dev/null || true)
    if [[ "$recovery_enabled" == enabled* ]]; then
        echo 'User recovery timer is still enabled. Run its handoff command as abarry first.' >&2
        exit 1
    fi
fi
original_state=$(systemctl show "$unit" -p ActiveState --value)
if [[ "$original_state" != active ]] && [[ -e /home/abarry/musicgen/api/musicgen.sock || -L /home/abarry/musicgen/api/musicgen.sock ]]; then
    echo 'A socket exists while the original AI service is not active. Complete the user recovery handoff; refusing to replace it.' >&2
    exit 1
fi
if [[ -L "$target" ]]; then echo 'Refusing to replace a symbolic-link drop-in.' >&2; exit 1; fi
umask 077
backup=$(mktemp -d /var/backups/ai-recovery-20261207.XXXXXX)
had_previous=no
if [[ -f "$target" ]]; then cp -p -- "$target" "$backup/previous.conf"; had_previous=yes; fi
cat > "$backup/proposed.conf" <<'CONFIG'
[Unit]
StartLimitIntervalSec=300
StartLimitBurst=20

[Service]
Restart=on-failure
RestartSec=30s
CONFIG
rollback_config() {
    code=$?
    trap - ERR
    if [[ $had_previous == yes ]]; then
        cp -p -- "$backup/previous.conf" "$target"
    else
        rm -f -- "$target"
    fi
    systemctl daemon-reload || true
    echo "Configuration failed; restored the previous drop-in. Details: $backup" >&2
    exit "$code"
}
trap rollback_config ERR
install -D -o root -g root -m 0644 "$backup/proposed.conf" "$target"
systemctl daemon-reload
[[ "$(systemctl show "$unit" -p Restart --value)" == on-failure ]]
[[ "$(systemctl show "$unit" -p RestartUSec --value)" == 30s ]]
[[ "$(systemctl show "$unit" -p StartLimitBurst --value)" == 20 ]]
[[ "$(systemctl show "$unit" -p StartLimitIntervalUSec --value)" == 5min ]]
trap - ERR
echo "Recovery settings applied. Prior drop-in backup: $backup"
echo "Rollback only this change: restore $backup/previous.conf if it exists; otherwise remove $target; then run systemctl daemon-reload."
systemctl reset-failed "$unit"
# start is harmless if an administrator already recovered the service.
systemctl start "$unit"
python3 - <<'PY'
import json, subprocess, time, urllib.request
unit='musicgen.service'
def snapshot():
    raw=subprocess.check_output(['systemctl','show',unit,'-p','ActiveState','-p','MainPID','-p','NRestarts'],text=True)
    return dict(line.split('=',1) for line in raw.splitlines())
def check():
    state=snapshot()
    assert state['ActiveState']=='active' and state['MainPID']!='0', state
    urls=[('https://ai.stageoneeducation.com/','html'),
          ('https://ai.stageoneeducation.com/classifier-capabilities','ai'),
          ('https://input.stageoneeducation.com/api/health','feedback')]
    for url,kind in urls:
        with urllib.request.urlopen(url,timeout=8) as response:
            assert response.status==200, (url,response.status)
            data=response.read(1024*1024)
        if kind=='ai':
            value=json.loads(data)
            assert isinstance(value,dict) and isinstance(value.get('embedImage'),bool), url
        elif kind=='feedback':
            value=json.loads(data)
            assert isinstance(value,dict) and value.get('status')=='OK', url
        else:
            assert b'<html' in data.lower() and b'<title' in data.lower(), url
    return state
deadline=time.monotonic()+90
while True:
    try:
        before=check()
        break
    except Exception as error:
        if time.monotonic()>=deadline:
            raise SystemExit('RECOVERY NOT VERIFIED: '+str(error)+'. Inspect musicgen.service logs; recovery settings remain installed.')
        time.sleep(3)
time.sleep(15)
after=check()
assert before==after, ('Service restarted during verification',before,after)
print('VERIFIED: AI homepage, real AI backend, feedback health, and stable AI process.')
PY
systemctl show "$unit" -p ActiveState -p Result -p Restart -p RestartUSec -p MainPID -p NRestarts
free -m
