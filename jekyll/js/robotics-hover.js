export function createFlight(demo, reduced) {
    const prompt = demo.querySelector('#flight-prompt');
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
    const launchAt = 1.25;

    function draw(seconds) {
        // Leave the aircraft on the table until the physical button is pressed.
        const t = seconds < launchAt ? settled + 1 : seconds - launchAt;
        const powered = t < cutoff;
        const rising = Math.min(1, Math.max(0, t - climbStart));
        const fall = Math.max(0, (t - cutoff) / (impact - cutoff));
        const bounce = t - impact;
        let height = 355 * (rising * rising * (3 - 2 * rising) - Math.min(1, fall * fall));
        let angle = 0;

        // After the motors cut out, gravity accelerates the drop. Two short
        // rebounds on the landing gear dissipate the remaining energy.
        if (t >= impact && t < settled) {
            const first = bounce < .28;
            const p = first ? bounce / .28 : (bounce - .28) / .15;
            height = (first ? 34 : 7) * 4 * p * (1 - p);
            angle = (first ? -9 : 3) * Math.sin(Math.PI * p);
        }

        if (reduced.matches) {
            height = powered ? 355 : 0;
            angle = 0;
        }
        const stage = powered ? 'Vertical takeoff' : t < settled + .8 ? 'Crash landing' : ready;
        if (prompt.textContent !== stage) prompt.textContent = stage;
        demo.classList.toggle('is-running', t < impact && !reduced.matches);
        demo.classList.toggle('is-ready', t >= settled);
        press.setAttribute('opacity', t < .22 ? .45 : 0);
        light.setAttribute('opacity', powered ? 1 : 0);
        drone.setAttribute('transform', 'translate(906 ' + (605 - height) + ') rotate(' + angle + ')');
        shadow.setAttribute('rx', 246 + height * .16);
        shadow.setAttribute('opacity', .94 - height * .0021);
        contact.setAttribute('opacity', Math.max(0, 1 - height / 36));
    }

    return { draw, duration: launchAt + settled + 1.1, preview: 0, launchAt };
}
