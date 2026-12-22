import { createCode } from './robotics-code.js';
import { createFlight } from './robotics-hover.js';

function createParts(demo) {
    const buttons = [...demo.querySelectorAll('.part-tiles button')];
    const details = demo.querySelector('#part-details');
    const descriptions = buttons.map(button => button.dataset.description || details.textContent);
    const interval = 3.2;
    let selected = 0;

    function draw(t) {
        const index = Math.min(buttons.length - 1, Math.floor(t / interval));
        if (selected === index) return;
        buttons[selected].setAttribute('aria-pressed', 'false');
        buttons[index].setAttribute('aria-pressed', 'true');
        details.textContent = descriptions[index];
        selected = index;
    }

    return { draw, buttons, interval, duration: interval * buttons.length, preview: 0 };
}

function createBuild(demo, reduced) {
    const find = selector => demo.querySelector(selector);
    const circuit = find('.demo-circuit');
    const options = demo.querySelectorAll('.circuit-view button');
    const caption = find('.tour-intro p');
    const button = find('[data-button-symbol]');
    const diode = find('[data-led-symbol]');
    const ground = find('[data-ground]');
    const lights = find('[data-takeoff-lights]');
    const contact = find('[data-contact]');
    const cap = find('[data-button-cap]');

    // Give each connection its own wire, component and ground sequence.
    const buttonAt = 2.8;
    const groundAt = 5.1;
    const greenAt = 8;
    const ledAt = greenAt + buttonAt;
    const ledGroundAt = greenAt + groundAt;
    const testAt = 15.5;
    const labelsAt = 18.5;
    const assemblyAt = 23;
    const previewTimes = [testAt + .8, labelsAt + 1, assemblyAt + .5];
    const captions = [
        [0, caption.textContent],
        [buttonAt, 'Connect the white wire to the green button.'],
        [groundAt, 'The brown wire connects the circuit to ground.'],
        [greenAt, 'Pin 5 controls the LED through the green wire.'],
        [ledAt, 'Add the green LED so you can see each button press.'],
        [ledGroundAt, 'The LED and button share a path back to ground.'],
        [testAt, 'One press lights the LED and the controller’s built-in light.'],
        [labelsAt, 'The labels help students match each symbol to a part.'],
        [assemblyAt, 'Plug the parts into the breadboard to complete your takeoff circuit.']
    ];
    const leads = [
        { node: find('[data-wire="white"]'), start: .2, length: 2 },
        { node: find('[data-wire="brown"]'), start: groundAt, length: .8 },
        { node: find('[data-wire="button-ground"]'), start: groundAt + .8, length: 1 },
        { node: find('[data-wire="green"]'), start: greenAt + .2, length: 2 },
        { node: find('[data-wire="led-ground"]'), start: ledGroundAt, length: 1.1 }
    ];
    for (const { node } of leads) {
        node.setAttribute('stroke-dasharray', '1 1');
    }

    function set(node, attribute, value) {
        const text = typeof value === 'number' ? value.toFixed(3) : value;
        if (node.getAttribute(attribute) !== text) node.setAttribute(attribute, text);
    }

    function ease(t, start, length) {
        const p = Math.min(1, Math.max(0, (t - start) / length));
        return p * p * (3 - 2 * p);
    }

    function draw(t) {
        const mode = t < labelsAt ? 0 : t < assemblyAt ? 1 : 2;
        // Show completed stills for each manually selected view with reduced motion.
        if (reduced.matches) t = previewTimes[mode];
        if (demo.dataset.view !== String(mode)) {
            demo.dataset.view = mode;
            options.forEach((option, i) => option.setAttribute('aria-pressed', i === mode));
            circuit.setAttribute('aria-label', 'Green button and LED, ' + options[mode].textContent);
        }

        const [, note] = captions.findLast(([start]) => t >= start);
        if (caption.textContent !== note) caption.textContent = note;

        set(button, 'opacity', ease(t, buttonAt, .6));
        set(ground, 'opacity', ease(t, groundAt + .8, .55));
        set(diode, 'opacity', ease(t, ledAt, .6));
        for (const { node, start, length } of leads) {
            const drawn = ease(t, start, length);
            set(node, 'stroke-dashoffset', 1 - drawn);
            set(node, 'opacity', drawn ? 1 : 0);
        }

        // Test the completed circuit, closing the switch as both lights come on.
        const test = t - (mode === 2 ? assemblyAt + 1.4 : testAt);
        const pressed = ease(test, 0, .2) - ease(test, 1.8, .2);
        set(contact, 'd', 'M0 9L' + (10 * (1 - pressed)).toFixed(2) + ' 38');
        set(cap, 'transform', 'translate(0 ' + (pressed * 2.4).toFixed(2) + ')');
        set(lights, 'opacity', pressed);
    }

    return { draw, duration: assemblyAt + 5, options, views: previewTimes, preview: previewTimes[0] };
}

const tour = document.getElementById('robotics-experience');
const tabs = [...tour.querySelectorAll('[role="tab"]')];
const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
const preview = tour.querySelector('.tour-preview');
const rail = tour.querySelector('.tour-tabs');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const parts = createParts(panels[0]);
const build = createBuild(panels[1], reduced);
const code = createCode(panels[2]);
const flight = createFlight(panels[3], reduced);
const steps = [parts, build, code, flight];

let current = 0;
let elapsed = 0;
const heldPointers = new Set();
let idleTimer;
let landingTimer;
let manualDemo = false;
let frame;
let previous;

function canAdvance() {
    return !reduced.matches && !heldPointers.size && idleTimer === undefined;
}

// A direct action runs immediately. Only the guided tour advances between steps.
function sync() {
    cancelAnimationFrame(frame);
    previous = undefined;
    // Sample the current position on resume, including after a viewport resize.
    const rect = preview.getBoundingClientRect();
    const heightInView = Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top);
    const visible = heightInView > 0 && (manualDemo || heightInView >= rect.height * .35);
    const run = visible && !document.hidden && (manualDemo || canAdvance());
    tour.toggleAttribute('data-paused', !run);
    if (run) frame = requestAnimationFrame(tick);
}

function showStep(index, seconds) {
    clearTimeout(landingTimer);
    tabs.forEach((tab, i) => {
        const selected = index === i;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        panels[i].hidden = !selected;
    });
    current = index;
    elapsed = seconds;
    draw();
}

function draw() {
    const step = steps[current];
    step.draw(elapsed);
    const progress = Math.round(100 * elapsed / step.duration) + '%';
    if (rail.style.getPropertyValue('--step-progress') !== progress) {
        rail.style.setProperty('--step-progress', progress);
    }
}

function tick(now) {
    if (previous !== undefined) elapsed += Math.min(.1, (now - previous) / 1000);
    previous = now;
    if (elapsed >= steps[current].duration) {
        manualDemo = false;
        if (!canAdvance()) {
            sync();
            return;
        }
        showStep((current + 1) % steps.length, 0);
    } else {
        draw();
    }
    frame = requestAnimationFrame(tick);
}

// Freeze elapsed time until five seconds after the last input or drag release.
function takeControl() {
    manualDemo = false;
    clearTimeout(idleTimer);
    idleTimer = undefined;
    if (!heldPointers.size) {
        idleTimer = setTimeout(() => {
            idleTimer = undefined;
            sync();
        }, 5000);
    }
    sync();
}

tour.addEventListener('pointerdown', event => {
    heldPointers.add(event.pointerId);
    takeControl();
}, true);
for (const event of ['pointerup', 'pointercancel']) {
    document.addEventListener(event, e => {
        if (heldPointers.delete(e.pointerId)) takeControl();
    }, true);
}
for (const event of ['focusin', 'keydown', 'click', 'input']) {
    tour.addEventListener(event, takeControl, true);
}

tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => {
        const step = steps[index];
        showStep(index, reduced.matches ? step.preview : 0);
        if (step === build || step === code) {
            manualDemo = !reduced.matches;
            sync();
        }
    });
    tab.addEventListener('keydown', event => {
        const targets = {
            ArrowRight: (index + 1) % tabs.length,
            ArrowLeft: (index + tabs.length - 1) % tabs.length,
            Home: 0, End: tabs.length - 1
        };
        if (!(event.key in targets)) return;
        event.preventDefault();
        const next = tabs[targets[event.key]];
        next.focus({ preventScroll: true });
        next.click();
    });
});

parts.buttons.forEach((button, index) => {
    button.addEventListener('click', () => {
        elapsed = (index + .5) * parts.interval;
        draw();
    });
});

build.options.forEach((button, index) => {
    button.addEventListener('click', () => {
        elapsed = build.views[index];
        draw();
    });
});

function playAction(from) {
    manualDemo = !reduced.matches;
    elapsed = from;
    draw();
    sync();
}

tour.querySelector('.ide-replay').addEventListener('click', () => playAction(reduced.matches ? 2 : 0));
tour.querySelector('.ide-upload').addEventListener('click', () => playAction(reduced.matches ? code.preview : code.uploadAt));
tour.querySelector('.code-press').addEventListener('click', () => playAction(code.press()));
tour.querySelector('.takeoff-button').addEventListener('click', () => {
    const flying = elapsed >= flight.launchAt && elapsed < flight.landedAt;
    playAction(flying ? elapsed : flight.launchAt);
    if (reduced.matches && !flying) {
        // A requested flight still ends on the table, without animating the motion.
        landingTimer = setTimeout(() => playAction(flight.landedAt), (flight.landedAt - flight.launchAt) * 1000);
    }
});

reduced.addEventListener('change', () => {
    clearTimeout(landingTimer);
    if (reduced.matches) {
        manualDemo = false;
        elapsed = steps[current].preview;
    }
    draw();
    sync();
});
document.addEventListener('visibilitychange', sync);
new IntersectionObserver(sync, { threshold: [0, .35] }).observe(preview);
new IntersectionObserver(([entry]) => {
    rail.toggleAttribute('data-visible', entry.isIntersecting);
}).observe(rail);
sync();
