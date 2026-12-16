(() => {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const laptop = document.querySelector('.ai-laptop');
  if (!laptop || !CSS.supports('width', '1cqw')) return;

  const slides = Array.from(laptop.querySelectorAll('.ai-laptop__screen img'));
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

  motion.addEventListener('change', schedule);
  document.addEventListener('visibilitychange', schedule);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(laptop);

  // The homepage uses the same slideshow as a non-interactive background.
  if (!laptop.hasAttribute('tabindex')) return;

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
})();
