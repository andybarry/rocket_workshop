(() => {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  document.querySelectorAll('.ai-evolution__film-art').forEach(strip => {
    const sheet = strip.querySelector('.ai-evolution__film-sheet');
    // The angled film sheet has ten rows, with a second copy for continuous travel.
    const steps = 10;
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
      if (lastTime !== undefined) position += Math.min(time - lastTime, 64) / 6000;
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

  const laptop = document.querySelector('.ai-evolution__laptop');
  if (!laptop || !CSS.supports('width', '1cqw')) return;

  const slides = Array.from(laptop.querySelectorAll('.ai-evolution__screen img'));
  if (slides.length < 2) return;
  let current = 0;
  let visible = false;
  let changing = false;
  let pointer;
  let hover = 0;
  let timer;

  function neighbor(direction) {
    const image = slides[(current + direction + slides.length) % slides.length];
    if (image.dataset.src) {
      image.src = image.dataset.src;
      delete image.dataset.src;
    }
    return image;
  }

  function schedule() {
    clearTimeout(timer);
    if (slides.length < 2 || !visible || changing || pointer || document.hidden || motion.matches || laptop.matches(':focus-visible')) return;
    // Prefetch only the next site during the four-second hold.
    neighbor(hover || 1);
    timer = setTimeout(() => move(hover || 1), hover ? 1000 : 4000);
  }

  async function move(direction) {
    if (changing || slides.length < 2) return;
    clearTimeout(timer);
    changing = true;
    const previous = slides[current];
    const next = neighbor(direction);
    try {
      await next.decode();
      next.hidden = false;
      if (!motion.matches) {
        // Both images travel together, including the last-to-first transition.
        const timing = { duration: 1000, easing: 'cubic-bezier(.65, 0, .35, 1)' };
        const offset = step => ({ transform: 'translateY(' + step * 100 + '%)' });
        await Promise.all([
          previous.animate([offset(0), offset(-direction)], timing).finished,
          next.animate([offset(direction), offset(0)], timing).finished
        ]);
      }
      previous.hidden = true;
      current = slides.indexOf(next);
    } catch {
      // Skip a missing thumbnail without blanking the laptop screen.
      next.hidden = true;
      slides.splice(slides.indexOf(next), 1);
      current = slides.indexOf(previous);
    } finally {
      changing = false;
      schedule();
    }
  }

  function sideAt(x) {
    const bounds = laptop.getBoundingClientRect();
    const fraction = (x - bounds.left) / bounds.width;
    return fraction < .2 ? -1 : fraction > .8 ? 1 : 0;
  }

  function setHover(side) {
    if (side === hover) return;
    hover = side;
    laptop.style.cursor = side ? 'pointer' : '';
    schedule();
  }

  laptop.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse' && !pointer) setHover(sideAt(event.clientX));
  });
  laptop.addEventListener('pointerleave', () => setHover(0));
  laptop.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    move(event.key === 'ArrowRight' ? 1 : -1);
  });
  laptop.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    clearTimeout(timer);
    pointer = { x: event.clientX, step: sideAt(event.clientX) };
    laptop.setPointerCapture(event.pointerId);
  });
  laptop.addEventListener('pointerup', event => {
    if (!pointer || !event.isPrimary) return;
    const dx = event.clientX - pointer.x;
    const step = Math.abs(dx) > 36 ? Math.sign(-dx) : pointer.step;
    pointer = null;
    if (step) move(step);
    else schedule();
  });
  laptop.addEventListener('lostpointercapture', () => {
    if (!pointer) return;
    pointer = null;
    schedule();
  });

  laptop.addEventListener('focus', schedule);
  laptop.addEventListener('blur', schedule);
  motion.addEventListener('change', schedule);
  document.addEventListener('visibilitychange', schedule);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(laptop);
})();
