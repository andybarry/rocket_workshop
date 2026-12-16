(() => {
  const demo = document.getElementById('ai-studio-demo');
  if (!demo || !CSS.supports('width', '1cqw') || !demo.animate) return;

  const find = selector => demo.querySelector(selector);
  const preview = find('.ai-studio-homepage');
  const intro = demo.hasAttribute('data-studio-intro');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const animations = [];
  const inspect = 12.5;
  const purple = {
    focus: 1.22, submit: 6.4, color: '#7c3aed',
    lines: ['Change the heading', 'and all orange', 'elements to purple.']
  };
  const orange = {
    focus: inspect + 16.94, submit: inspect + 21.7, color: '#f05f40',
    lines: ['Change the headings', 'and accents back', 'to orange.']
  };
  const duration = orange.submit + 7.15;
  const ease = 'cubic-bezier(.42,0,.2,1)';

  // One clock keeps the prompt, generated CSS, preview, and cursor in sync.
  function track(element, frames) {
    if (intro) {
      // Hold the purple result through the homepage crossfade.
      frames = frames.filter(([time]) => time <= inspect);
      if (!frames.length) return;
      frames.push([duration, frames[frames.length - 1][1]]);
    }
    const keys = frames.map(([time, values, easing = ease]) => ({
      ...values, offset: time / duration, easing
    }));
    const animation = element.animate(keys, { duration: duration * 1000, iterations: Infinity });
    animation.pause();
    // The hero is fully visible from 5 to 11 seconds into this excerpt.
    if (intro) animation.playbackRate = 1.25;
    animations.push(animation);
  }

  function show(element, start, end, fade = .15) {
    track(element, [
      [0, { opacity: 0 }], [start, { opacity: 0 }], [start + .14, { opacity: 1 }],
      [end, { opacity: 1 }], [end + fade, { opacity: 0 }], [duration, { opacity: 0 }]
    ]);
  }

  function overlay(parent, className) {
    const el = document.createElement('span');
    el.className = className;
    parent.append(el);
    return el;
  }

  // Both edits use the same Website input, Go button and code response.
  function requestScene({ focus, submit, lines, color }, until) {
    const template = find('.studio-request-template');
    const scene = document.importNode(template.content, true);
    const box = scene.querySelector('.studio-prompt');
    const chat = scene.querySelector('.studio-chat');
    template.before(scene);
    show(box, focus, submit + .15);
    chat.querySelector('.studio-request span').textContent = lines.join(' ');
    let next = focus + .37;
    lines.forEach((line, index) => {
      const text = overlay(box.querySelector('.studio-typing'), 'studio-input-line');
      text.textContent = line;
      const end = next + line.length * .071;
      const caretEnd = index === lines.length - 1 ? submit : end + .12;
      const empty = { width: '0ch', borderColor: 'transparent' };
      const typed = { width: line.length + 'ch', borderColor: '#147bec' };
      track(text, [
        [0, empty, 'step-end'], [next, { ...empty, borderColor: typed.borderColor }, 'steps(' + line.length + ')'],
        [end, typed], [caretEnd, typed], [caretEnd + .01, { ...typed, borderColor: 'transparent' }],
        [duration, { ...typed, borderColor: 'transparent' }]
      ]);
      next = caretEnd;
    });
    track(box.querySelector('strong'), [
      [0, { transform: 'scale(1)' }], [submit - .1, { transform: 'scale(1)' }],
      [submit, { transform: 'scale(.87)' }], [submit + .14, { transform: 'scale(1)' }]
    ]);

    const ruleEnds = [];
    const output = chat.querySelector('.studio-css-output');
    output.style.setProperty('--generated-color', color);
    output.querySelectorAll('i').forEach(value => { value.textContent = color; });
    let time = submit + .95;
    output.querySelectorAll('div').forEach(line => {
      const length = line.textContent.length;
      const end = time + .065 + length * .019;
      const blank = { clipPath: 'inset(0 100% 0 0)' };
      const complete = { clipPath: 'inset(0 0% 0 0)' };
      track(line, [
        [0, blank], [time, blank, 'steps(' + length + ')'], [end, complete], [duration, complete]
      ]);
      if (line.textContent === '}') ruleEnds.push(end);
      time = end + .065;
    });

    const writing = submit + .55;
    const done = time + .4;
    show(chat, submit + .19, until, .45);
    show(chat.querySelector('.studio-reply'), writing, until, .45);
    show(chat.querySelector('.studio-writing'), writing, done - .15);
    show(chat.querySelector('.studio-done'), done, until, .45);
    track(chat.querySelector('.studio-writing i'), [
      [writing, { transform: 'rotate(0deg)' }, 'linear'], [done, { transform: 'rotate(5turn)' }]
    ]);
    return ruleEnds;
  }

  // Each section stays purple until the second response finishes its CSS rule.
  const theme = find('.studio-theme');
  const toPurple = requestScene(purple, inspect + 2.36);
  const toOrange = requestScene(orange, duration - .85);
  theme.querySelectorAll('use').forEach((section, index) => {
    track(section, [
      [0, { opacity: 0 }], [toPurple[index], { opacity: 0 }], [toPurple[index] + .45, { opacity: 1 }],
      [toOrange[index], { opacity: 1 }], [toOrange[index] + .45, { opacity: 0 }], [duration, { opacity: 0 }]
    ]);
  });

  // Expand the original Code column toward the left, keeping Live Preview fixed.
  const closed = { clipPath: 'inset(0 0 0 80%)', opacity: 0 };
  const open = { clipPath: 'inset(0 0 0 0%)', opacity: 1 };
  show(find('.studio-code-tab'), inspect + 1.15, inspect + 1.77);
  track(find('.studio-editor'), [
    [0, closed], [inspect + 1.73, closed], [inspect + 2.31, open],
    [inspect + 15.22, open], [inspect + 15.8, closed], [duration, closed]
  ]);

  // Cursor coordinates are in the 3455 x 1820 Studio capture. Each inspection
  // uses the 1265 x 931 homepage's coordinates for its bounds and pointer tip.
  const rest = [1610, 878];
  const tab = [1130, 140];
  function requestPath({ focus, submit }) {
    return [
      [focus - .18, 455, 1567], [focus + .13, 455, 1567],
      [focus + .93, 368, 1610], [submit - .85, 379, 1614],
      [submit - .23, 826, 1622], [submit + .22, 826, 1622],
      [submit + 1.21, 1084, 1179], [submit + 2.62, 1105, 1163], [submit + 3.77, 1872, 579]
    ];
  }
  const path = [
    [0, ...rest], [.27, ...rest], ...requestPath(purple), [inspect + .46, 1892, 582],
    [inspect + 1.31, ...tab], [inspect + 2.27, ...tab]
  ];
  const targets = [
    { tag: 'h1', box: [60, 113, 535, 143], tip: [452, 225], start: 3.12, end: 5.22 },
    { tag: 'a', box: [65, 355, 230, 52], tip: [256, 391], start: 5.96, end: 8.02 },
    { tag: 'Benefits', box: [87, 437, 1092, 198], tip: [728, 530], start: 8.9, end: 10.98 },
    { tag: 'AIWorkshop', box: [106, 731, 345, 200], tip: [312, 803], start: 11.8, end: 14 }
  ];

  for (const { tag, box, tip, start, end } of targets) {
    const [left, top, width, height] = box;
    const frame = overlay(preview, 'studio-inspect');
    frame.dataset.tag = tag;
    Object.assign(frame.style, {
      left: left / 1265 * 100 + '%', top: top / 931 * 100 + '%',
      width: width / 1265 * 100 + '%', height: height / 931 * 100 + '%'
    });
    frame.appendChild(document.createElement('span')).textContent = '<' + tag + '>';
    const lines = overlay(find('[data-element="' + tag + '"]'), 'studio-lines');
    for (const highlight of [frame, lines]) show(highlight, inspect + start - .32, inspect + end + .08);
    const x = 1205 + tip[0] / 1265 * 2229;
    const y = 157 + tip[1] / 931 * 1639;
    path.push([inspect + start, x, y], [inspect + end, x + 17, y + 7]);
  }
  path.push([inspect + 14.98, ...tab], [inspect + 15.72, ...tab], ...requestPath(orange),
    [duration - 1.5, 1892, 582], [duration - .4, ...rest], [duration, ...rest]);

  // A slightly different acceleration on each axis gives the mouse a curved path.
  track(find('.studio-cursor-x'), path.map(([time, x]) =>
    [time, { transform: 'translateX(' + x / 3455 * 100 + '%)' }, 'cubic-bezier(.34,0,.22,1)']));
  track(find('.studio-cursor-y'), path.map(([time, , y]) =>
    [time, { transform: 'translateY(' + y / 1820 * 100 + '%)' }, 'cubic-bezier(.48,0,.31,1)']));

  const clicks = [purple.focus, purple.submit, inspect + 1.68, inspect + 15.17, orange.focus, orange.submit];
  const idle = { transform: 'scale(1)' };
  const hidden = { transform: 'scale(.2)', opacity: 0 };
  track(find('.studio-pointer svg'), [
    [0, idle], ...clicks.flatMap(time => [
      [time - .1, idle], [time, { transform: 'scale(.8)' }], [time + .14, idle]
    ]), [duration, idle]
  ]);
  track(overlay(find('.studio-pointer'), 'studio-click'), [
    [0, hidden], ...clicks.flatMap(time => [
      [time, hidden], [time + .07, { transform: 'scale(.32)', opacity: 1 }],
      [time + .55, { transform: 'scale(1)', opacity: 0 }]
    ]), [duration, hidden]
  ]);

  let visible = false;

  function update() {
    const running = visible && !reduced.matches && !document.hidden;
    animations.forEach(animation => {
      if (running) animation.play();
      else {
        animation.pause();
        if (intro && !visible) animation.currentTime = 0;
      }
    });
  }

  function motionPreference() {
    // Show a still frame with matching highlights for reduced motion.
    animations.forEach(animation => { animation.currentTime = reduced.matches ? (inspect + 4) * 1000 : 0; });
    update();
  }

  reduced.addEventListener('change', motionPreference);
  document.addEventListener('visibilitychange', update);
  motionPreference();

  // Start the tour only after both images are ready and the laptop is in view.
  Promise.all([...demo.querySelectorAll('img')].map(img => img.decode())).then(() => {
    theme.querySelector('image').setAttribute('href', preview.querySelector('img').currentSrc);
    theme.removeAttribute('hidden');
    find('.studio-demo-layer').hidden = false;
    new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= .35;
      update();
    }, { threshold: .35 }).observe(demo);
  }).catch(() => { /* Keep the still preview if either image is unavailable. */ });
})();
