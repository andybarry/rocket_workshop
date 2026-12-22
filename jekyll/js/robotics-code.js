// These are excerpts from the green-button activity in the workshop IDE.
export function createCode(demo) {
    const id = demo.querySelector('[data-drone-id]');
    const caption = demo.querySelector('.tour-intro p');
    const upload = demo.querySelector('.ide-upload');
    const log = demo.querySelector('#code-output');
    const status = demo.querySelector('[role="status"]');
    const lights = demo.querySelector('.code-lights');
    const lines = demo.querySelectorAll('code[data-line]');
    const droneId = 'DE6684';
    const uploadAt = 3.2;
    const connectedAt = 5.6;
    const pressAt = 8.6;
    const takeoffAt = pressAt + .85;
    const steps = [
        [0, 2, caption.textContent],
        [2.6, 2, 'Upload the code to your controller. The drone’s ID tells it which Wi-Fi network to join.'],
        [4.25, 47, 'The controller connects to the drone’s Wi-Fi. Pin 4 reads the green button.'],
        [connectedAt, 662, 'Press the green button on the board. Watch for the message in the Serial Monitor.'],
        [pressAt, 664, 'The LED lights up and “Green button pressed” appears in the Serial Monitor.'],
        [takeoffAt, 670, 'The controller sends the takeoff command to the drone over Wi-Fi.']
    ];

    // Replay the firmware's messages locally. Wrap its five telemetry fields
    // like the IDE overview and leave time to read the two button events.
    const sample = ['Roll: 50  Pitch: 50', 'Yaw: 50  Throttle: 50', 'Alt (m): 0.00', ''];
    const messages = [
        [4.25, 'Connecting to WiFi network: udirc-WiFi-' + droneId],
        [4.9, 'Waiting for WIFI connection...'],
        [connectedAt, 'WiFi connected! IP address: 192.168.0.2'],
        ...Array.from({ length: 3 * sample.length }, (_, i) => [5.8 + .22 * i, sample[i % sample.length]]),
        [pressAt, 'Green button pressed'],
        [takeoffAt, 'Green/Take-Off Button Pressed'],
        ...sample.map((line, i) => [takeoffAt + 1 + .35 * i, line])
    ];
    const pressIndex = messages.findIndex(([time]) => time === pressAt);
    let next = 0;
    let active;

    function showOutput(t) {
        if (next && t < messages[next - 1][0]) {
            log.replaceChildren();
            next = 0;
        }
        if (next === messages.length || t < messages[next][0]) return;
        while (next < messages.length && t >= messages[next][0]) {
            const row = document.createElement('div');
            const [time, text] = messages[next];
            row.textContent = text;
            if (!text) row.className = 'serial-divider';
            if (time === pressAt || time === takeoffAt) row.className = 'serial-event';
            log.append(row);
            next++;
        }
        while (log.childElementCount > 60) log.firstElementChild.remove();
        log.scrollTop = log.scrollHeight;
    }

    function press() {
        // A second press adds another event without replaying the connection.
        next = Math.min(next, pressIndex);
        return pressAt;
    }

    function draw(t) {
        const typed = droneId.slice(0, Math.max(0, Math.floor((t - .3) / .22)));
        if (id.textContent !== typed) id.textContent = typed;
        const step = steps.findLast(([start]) => t >= start);
        if (active !== step) {
            const [, line, description] = step;
            for (const node of lines) node.classList.toggle('highlighted', Number(node.dataset.line) === line);
            caption.textContent = description;
            status.textContent = t >= pressAt ? 'Green button pressed' : t >= connectedAt ? 'WiFi connected!' : '';
            active = step;
        }

        const state = t < uploadAt ? 'Upload' : t < 4.25 ? 'Uploading…' : 'Uploaded';
        if (upload.textContent !== state) upload.textContent = state;
        upload.classList.toggle('is-uploading', t >= 2.6 && t < 4.25);
        const opacity = t >= pressAt && t < takeoffAt ? '1' : '0';
        if (lights.getAttribute('opacity') !== opacity) lights.setAttribute('opacity', opacity);
        showOutput(t);
    }

    return { draw, duration: 12.5, uploadAt, press, preview: takeoffAt };
}
