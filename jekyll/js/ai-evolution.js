(() => {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  document.querySelectorAll('.ai-evolution__film-art').forEach(strip => {
    const sheet = strip.querySelector('.ai-evolution__film-sheet');
    // The angled film sheet has ten rows, with a second copy for continuous travel.
    const steps = 10;
    const msPerRow = 10000;
    let pitch, frame, lastTime, drag;
    let visible = false;
    let position = 0;

    function render() {
      position %= steps;
      if (position < 0) position += steps;
      sheet.style.transform = `translate3d(0, ${position * 50 / steps}%, 0)`;
    }

    function resize() {
      pitch = sheet.offsetHeight / (2 * steps);
    }

    function glide(time) {
      if (lastTime !== undefined) position += Math.min(time - lastTime, 64) / msPerRow;
      lastTime = time;
      render();
      frame = requestAnimationFrame(glide);
    }

    function updateMotion() {
      cancelAnimationFrame(frame);
      lastTime = undefined;
      if (visible && !document.hidden && !motion.matches && !drag && !strip.matches(':focus-visible')) {
        frame = requestAnimationFrame(glide);
      }
    }

    resize();
    new ResizeObserver(resize).observe(strip);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      updateMotion();
    }).observe(strip);

    strip.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      drag = { x: event.clientX, y: event.clientY, position };
      strip.setPointerCapture(event.pointerId);
      updateMotion();
    });
    strip.addEventListener('pointermove', event => {
      if (!drag || !event.isPrimary) return;
      const dx = drag.x - event.clientX;
      const dy = event.clientY - drag.y;
      position = drag.position + (dx * .545 + dy * .839) / pitch;
      render();
    });
    strip.addEventListener('lostpointercapture', () => {
      drag = null;
      updateMotion();
    });
    strip.addEventListener('wheel', event => {
      const dx = event.shiftKey ? event.deltaY : event.deltaX;
      if (!dx || (!event.shiftKey && Math.abs(dx) < Math.abs(event.deltaY))) return;
      event.preventDefault();
      position += dx / pitch;
      render();
    }, { passive: false });
    strip.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      position = Math.round(position) + (event.key === 'ArrowRight' ? 1 : -1);
      render();
    });
    strip.addEventListener('focus', updateMotion);
    strip.addEventListener('blur', updateMotion);
    motion.addEventListener('change', updateMotion);
    document.addEventListener('visibilitychange', updateMotion);
  });

  document.querySelectorAll('.ai-evolution__missions').forEach(collage => {
    const frames = collage.querySelectorAll('.ai-evolution__mission');
    const queue = collage.querySelector('template').content;
    // Fade one poster at a time, skipping the neighboring frame.
    const order = [0, 2, 4, 1, 3];
    let cursor = 0;
    let visible = false;
    let changing = false;
    let timer;

    function schedule(delay = 2600) {
      clearTimeout(timer);
      if (visible && !changing && !document.hidden && !motion.matches && !collage.matches(':focus')) {
        timer = setTimeout(() => change(1), delay);
      }
    }

    async function change(direction) {
      if (changing || !queue.childElementCount) return;
      changing = true;
      const back = direction < 0;
      const slot = back ? (cursor + order.length - 1) % order.length : cursor;
      const frame = frames[order[slot]];
      const previous = frame.firstElementChild;
      const next = back ? queue.lastElementChild : queue.firstElementChild;
      next.loading = 'eager';
      next.setAttribute('aria-hidden', 'true');
      frame.append(next);
      try {
        // Leave the old poster fully visible until its replacement is ready.
        await next.decode();
        if (!motion.matches) {
          await next.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: 1000, easing: 'ease-in-out'
          }).finished;
        }
        if (back) queue.prepend(previous);
        else queue.append(previous);
        next.removeAttribute('aria-hidden');
        cursor = back ? slot : (cursor + 1) % order.length;
      } catch {
        next.remove();
      } finally {
        changing = false;
        schedule(1150);
      }
    }

    collage.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      change(event.key === 'ArrowRight' ? 1 : -1);
    });
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    }).observe(collage);
    collage.addEventListener('focus', () => schedule());
    collage.addEventListener('blur', () => schedule());
    motion.addEventListener('change', () => schedule());
    document.addEventListener('visibilitychange', () => schedule());
  });
})();
