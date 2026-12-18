// The tour clock preserves the current edit while a visitor interacts.
export function createCode(demo) {
    const id = demo.querySelector('[data-drone-id]');
    const button = demo.querySelector('.ide-button');
    const upload = demo.querySelector('.ide-upload');
    const log = demo.querySelector('.serial-log');
    const droneId = 'DE6684';

    function appendLine(line) {
        const row = document.createElement('div');
        row.textContent = line;
        log.append(row);
        if (log.childElementCount > 50) log.firstElementChild.remove();
        log.scrollTop = log.scrollHeight;
    }

    function pressButton() {
        demo.classList.add('show-print');
        appendLine('Green button pressed');
    }
    button.addEventListener('click', pressButton);

    function setStep(step) {
        demo.dataset.step = step;
        upload.textContent = step === 'uploading' ? 'Uploading…' : step === 'uploaded' ? 'Uploaded' : 'Upload';
    }

    function startEdit() {
        setStep('id');
        id.textContent = '';
        log.replaceChildren();
        demo.classList.remove('show-print', 'show-press');
    }

    function startUpload() {
        id.textContent = droneId;
        demo.classList.remove('show-print', 'show-press');
        log.replaceChildren();
        setStep('press');
    }

    const edits = [
        [750, startEdit],
        ...Array.from(droneId, (_, i) => [180, () => { id.textContent = droneId.slice(0, i + 1); }]),
        [950, () => setStep('ready')]
    ];
    const connection = [
        [260, startUpload],
        [1150, () => setStep('uploading')],
        [850, () => {
            setStep('uploaded');
            appendLine('Connecting to WiFi network: udirc-WiFi-' + droneId);
        }],
        [850, () => appendLine('Waiting for WIFI connection...')]
    ];
    const steps = [...edits, ...connection,
        [1600, () => appendLine('WiFi connected! IP address: 192.168.0.2')],
        [500, () => {
            demo.classList.add('show-press');
            pressButton();
        }],
        [2600, () => demo.classList.remove('show-press')]
    ];

    const secondsFor = actions => actions.reduce((total, [ms]) => total + ms, 0) / 1000;
    const uploadAt = secondsFor(edits);
    // Opening Code directly leaves the connected monitor ready for the visitor's first press.
    const preview = uploadAt + secondsFor(connection);
    const duration = secondsFor(steps);
    let index = 0;
    let nextAt = 0;
    let previous = -1;

    function draw(seconds) {
        if (seconds < previous) {
            index = 0;
            nextAt = 0;
        }
        const ms = Math.round(seconds * 1000);
        while (index < steps.length && ms >= nextAt) {
            const [delay, apply] = steps[index++];
            apply();
            nextAt += delay;
        }
        previous = seconds;
    }

    return { draw, duration, uploadAt, preview };
}
