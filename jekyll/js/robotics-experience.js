import { createCode } from './robotics-code.js';
import { createFlight } from './robotics-hover.js';

function createParts(demo) {
    const buttons = [...demo.querySelectorAll('.part-tiles button')];
    const details = demo.querySelector('#part-details');
    const label = details.querySelector('strong');
    const description = details.querySelector('span');
    const initial = demo.querySelector('[aria-pressed="true"]');
    initial.dataset.description = description.textContent;

    function select(button) {
        for (const part of buttons) part.setAttribute('aria-pressed', String(part === button));
        label.textContent = button.querySelector('span').textContent;
        description.textContent = button.dataset.description;
    }
    for (const part of buttons) part.addEventListener('click', () => select(part));
    return { duration: 8, preview: 0 };
}

function createBuild(demo, reduced) {
    const find = selector => demo.querySelector(selector);
    const circuit = find('.demo-circuit');
    const control = find('input[type="range"]');
    const options = demo.querySelectorAll('.circuit-options span');
    const button = find('[data-button-symbol]');
    const diode = find('[data-led-symbol]');
    const ground = find('[data-ground]');
    const lights = find('[data-takeoff-lights]');
    const contact = find('[data-contact]');
    const cap = find('[data-button-cap]');

    const labelsAt = 7.6;
    const assemblyAt = labelsAt + 5;
    const returnAt = assemblyAt + 7;
    const previewTimes = [labelsAt - .1, labelsAt, assemblyAt + 1.2];
    const leads = [
        { node: find('[data-wire="brown"]'), start: .5, length: .55 },
        { node: find('[data-wire="white"]'), start: 1.65, length: 1.35 },
        { node: find('[data-wire="green"]'), start: 3.65, length: 1.35 }
    ];
    for (const { node } of leads) {
        node.setAttribute('pathLength', '1');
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
            control.value = mode;
            const option = options[mode];
            control.setAttribute('aria-valuetext', option.textContent);
            circuit.setAttribute('aria-label', 'Green Button and LED, ' + option.textContent);
            // Show the entire long breadboard only in the physical view.
            circuit.setAttribute('viewBox', mode === 2 ? '92 555 665 290' : '91 551 397 300');
        }

        set(ground, 'opacity', ease(t, .85, .3));
        set(button, 'opacity', ease(t, 1.3, .35));
        set(diode, 'opacity', ease(t, 3.3, .35));
        for (const { node, start, length } of leads) {
            const drawn = ease(t, start, length);
            set(node, 'stroke-dashoffset', 1 - drawn);
            set(node, 'opacity', drawn ? 1 : 0);
        }

        // Test the completed circuit, closing the switch as both lights come on.
        const test = mode === 2 ? (t - assemblyAt) % 3.5 : t - 5.1;
        const pressed = ease(test, .45, .14) - ease(test, 1.9, .14);
        set(contact, 'd', 'M0 9L' + (10 * (1 - pressed)).toFixed(2) + ' 38');
        set(cap, 'transform', 'translate(0 ' + (pressed * 2.4).toFixed(2) + ')');
        set(lights, 'opacity', pressed);
    }

    return { draw, control, duration: returnAt, views: previewTimes, preview: previewTimes[0] };
}

const tour = document.getElementById('robotics-experience');
const tabs = [...tour.querySelectorAll('[role="tab"]')];
const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
const preview = tour.querySelector('.tour-preview');
const count = tour.querySelector('.tour-count');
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
    const finished = current === steps.length - 1 && elapsed >= flight.duration;
    const run = !finished && visible && !document.hidden && (manualDemo || canAdvance());
    tour.toggleAttribute('data-paused', !run);
    if (run) frame = requestAnimationFrame(tick);
}

function showStep(index, seconds) {
    tabs.forEach((tab, i) => {
        const selected = index === i;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        panels[i].hidden = !selected;
    });
    current = index;
    elapsed = seconds;
    count.textContent = (index + 1) + ' of ' + tabs.length;
    steps[current].draw?.(elapsed);
}

function tick(now) {
    if (previous !== undefined) elapsed += Math.min(.1, (now - previous) / 1000);
    previous = now;
    const step = steps[current];
    step.draw?.(elapsed);
    if (elapsed >= step.duration) {
        manualDemo = false;
        if (!canAdvance() || current === steps.length - 1) {
            sync();
            return;
        }
        showStep(current + 1, 0);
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
        if (current !== index) showStep(index, steps[index].preview);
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

build.control.addEventListener('input', () => {
    elapsed = build.views[build.control.valueAsNumber];
    build.draw(elapsed);
});

function replay(from) {
    const step = steps[current];
    manualDemo = true;
    elapsed = from;
    step.draw(elapsed);
    sync();
}

tour.querySelector('.ide-replay').addEventListener('click', () => replay(0));
tour.querySelector('.ide-upload').addEventListener('click', () => replay(code.uploadAt));
tour.querySelector('.takeoff-button').addEventListener('click', () => replay(flight.launchAt));

reduced.addEventListener('change', () => {
    if (reduced.matches) manualDemo = false;
    steps[current].draw?.(elapsed);
    sync();
});
document.addEventListener('visibilitychange', sync);
new IntersectionObserver(sync, { threshold: [0, .35] }).observe(preview);
sync();
