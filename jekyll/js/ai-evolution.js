(() => {
  const deck = document.getElementById('ai-website-covers');
  if (!deck) return;

  const covers = Array.from(deck.querySelectorAll('img'));
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let current = 0;
  let pointer;
  // null follows autoplay, 0 holds for reading, and -1 / 1 browse either edge.
  let browseStep = null;
  let visible = false;
  let timer;
  let request = 0;

  const wrap = index => (index + covers.length) % covers.length;

  function rotationStep() {
    if (!visible || document.hidden || motion.matches || pointer) return 0;
    return browseStep ?? 1;
  }

  function load(image) {
    if (image.dataset.src) {
      image.src = image.dataset.src;
      delete image.dataset.src;
    }
  }

  function positionCovers() {
    // Keep two angled covers and one preloaded cover on each side, including at the loop boundary.
    covers.forEach((image, index) => {
      let slot = wrap(index - current);
      if (slot > covers.length / 2) slot -= covers.length;
      if (Math.abs(slot) > 3) {
        image.removeAttribute('data-slot');
      } else {
        load(image);
        image.dataset.slot = slot;
      }
      if (slot === 0) image.removeAttribute('aria-hidden');
      else image.setAttribute('aria-hidden', 'true');
    });
  }

  function schedule(hoverDelay = 2200) {
    clearTimeout(timer);
    const step = rotationStep();
    if (step) timer = setTimeout(() => move(step, true), browseStep ? hoverDelay : 5500);
  }

  async function move(step, automatic = false) {
    clearTimeout(timer);
    const id = ++request;
    const next = wrap(current + step);
    const image = covers[next];
    load(image);
    // Keep the current website in front until its replacement is ready.
    try {
      await image.decode();
    } catch {
      if (!image.naturalWidth) {
        if (id === request) schedule();
        return;
      }
    }
    if (id !== request || (automatic && step !== rotationStep())) return;
    current = next;
    deck.classList.add('is-ready');
    positionCovers();
    schedule();
  }

  // Use the untransformed center image to keep both hit areas still during a slide.
  function sideAt(x) {
    const bounds = deck.getBoundingClientRect();
    const edge = covers[current].offsetLeft;
    if (x < bounds.left + edge) return -1;
    if (x > bounds.right - edge) return 1;
    return 0;
  }

  function setBrowseStep(side) {
    if (side === browseStep) return;
    browseStep = side;
    if (side) deck.dataset.hover = side;
    else delete deck.dataset.hover;
    schedule(500);
  }

  deck.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse' && !pointer) setBrowseStep(sideAt(event.clientX));
  });
  deck.addEventListener('pointerleave', () => setBrowseStep(null));
  deck.addEventListener('focus', () => {
    if (deck.matches(':focus-visible')) setBrowseStep(0);
  });
  deck.addEventListener('blur', () => {
    if (!deck.matches(':hover')) setBrowseStep(null);
  });
  deck.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setBrowseStep(0);
    move(event.key === 'ArrowRight' ? 1 : -1);
  });

  deck.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    clearTimeout(timer);
    pointer = { x: event.clientX, step: sideAt(event.clientX) };
    deck.setPointerCapture(event.pointerId);
  });
  deck.addEventListener('pointercancel', () => {
    pointer = null;
    schedule();
  });
  deck.addEventListener('pointerup', event => {
    if (!pointer || !event.isPrimary) return;
    const dx = event.clientX - pointer.x;
    const step = Math.abs(dx) > 36 ? Math.sign(-dx) : pointer.step;
    pointer = null;
    if (step) move(step);
    else schedule();
  });

  motion.addEventListener('change', () => schedule());
  document.addEventListener('visibilitychange', () => schedule());
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) positionCovers();
    schedule();
  }, { rootMargin: '0px' }).observe(deck);
})();
