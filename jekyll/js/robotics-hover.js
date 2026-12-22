export function createFlight(demo, reduced) {
    const prompt = demo.querySelector('h3');
    const caption = demo.querySelector('.tour-intro p');
    const monitor = demo.querySelector('.serial-log');
    const press = demo.querySelector('.takeoff-press');
    const drone = demo.querySelector('.hover-drone');
    const shadow = demo.querySelector('.hover-shadow');
    const contact = demo.querySelector('.landing-shadows');
    const light = demo.querySelector('.hover-light');
    const climbStart = .22;
    const cutoff = climbStart + 1.75;
    const impact = cutoff + .46;
    const settled = impact + .43;
    const ready = prompt.textContent;
    const instruction = caption.textContent;
    const connected = monitor.textContent;
    const launchAt = 1.65;
    const landedAt = launchAt + settled;
    let lastTime;

    // Integrate the motor speed so the blades coast to a stop without snapping
    // back to their starting angle. Use the tour clock so pausing freezes them.
    function spin(t) {
        const coast = .36;
        const up = Math.min(1, Math.max(0, t / climbStart));
        const down = Math.min(1, Math.max(0, (t - cutoff) / coast));
        const turns = .5 * climbStart * up * up
            + Math.max(0, Math.min(t, cutoff) - climbStart)
            + coast * down * (1 - .5 * down);
        drone.style.setProperty('--rotor-phase', (turns * 3200).toFixed(1) + 'deg');
        drone.style.setProperty('--rotor-speed', (up - down).toFixed(3));
    }

    function draw(seconds) {
        // The workbench is stationary before launch and after landing.
        const waiting = seconds < launchAt;
        const t = waiting ? -1 : Math.min(settled, seconds - launchAt);
        if (lastTime === t) return;
        lastTime = t;
        const powered = !waiting && t < cutoff;
        const rising = Math.min(1, Math.max(0, (t - climbStart) / 1.25));
        const fall = Math.min(1, Math.max(0, (t - cutoff) / (impact - cutoff)));
        const bounce = t - impact;
        const lift = rising * rising * (3 - 2 * rising) * (1 - fall * fall);
        // Small corrections in the hover subside as the landing gear touches down.
        let height = lift * (355 + 6 * Math.sin(t * 7));
        let drift = lift * (12 * Math.sin(t * 3) + 4 * Math.sin(t * 5));
        let angle = lift * (1.4 * Math.sin(t * 3) + .55 * Math.sin(t * 10));

        // After the motors cut out, gravity accelerates the drop. Two short
        // rebounds on the landing gear dissipate the remaining energy.
        if (bounce >= 0 && bounce < .28) {
            const first = bounce < .19;
            const p = first ? bounce / .19 : (bounce - .19) / .09;
            height = (first ? 12 : 2.5) * 4 * p * (1 - p);
            angle = (first ? -2.2 : .45) * Math.sin(Math.PI * p);
        }

        if (reduced.matches) {
            height = powered ? 355 : 0;
            drift = 0;
            angle = 0;
        }
        const landed = seconds >= landedAt;
        const stage = waiting ? ready : landed ? 'Your first flight' :
            powered ? 'The drone lifts off' : 'The motors stop';
        const description = waiting ? instruction
            : landed ? 'Your first circuit controls takeoff. Next, you’ll add a button to land the drone.'
            : powered ? 'The controller sends the takeoff command over Wi-Fi.'
            : 'The drone drops back to the table.';
        const output = waiting ? connected : 'Green button pressed';
        if (prompt.textContent !== stage) prompt.textContent = stage;
        if (caption.textContent !== description) caption.textContent = description;
        if (monitor.textContent !== output) monitor.textContent = output;
        demo.classList.toggle('is-ready', waiting || landed);
        press.setAttribute('opacity', powered && t < .22 ? .45 : 0);
        light.setAttribute('opacity', powered ? 1 : 0);
        spin(reduced.matches ? (powered ? climbStart : 0) : t);
        drone.setAttribute('transform', `translate(${888 + drift} ${639 - height}) rotate(${angle})`);
        shadow.setAttribute('cx', 891 + drift - height * .12);
        shadow.setAttribute('rx', 258 + height * .18);
        shadow.setAttribute('ry', 91 + height * .13);
        shadow.setAttribute('opacity', .9 / (1 + height / 66));
        contact.setAttribute('opacity', 1 / (1 + height / 12) ** 2);
    }

    return { draw, duration: landedAt + 5, launchAt, landedAt, preview: 0 };
}
