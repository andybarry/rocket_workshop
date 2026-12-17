(() => {
  const demo = document.getElementById('ai-studio-demo');
  if (!demo || !CSS.supports('width', '1cqw') || !demo.animate) return;

  const find = selector => demo.querySelector(selector);
  const preview = find('.ai-studio-homepage');
  const hero = demo.closest('.home-room-hero__studio');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const animations = [];
  // Start moving the pointer with the first frame of the hero crossfade.
  const inspect = hero ? 16 : 12.5;
  const purple = {
    focus: 1.22, submit: 6.4, color: '#7c3aed',
    lines: ['Change the heading', 'and all orange', 'elements to purple.']
  };
  const orange = {
    focus: inspect + 16.94, submit: inspect + 21.7, color: '#f05f40',
    lines: ['Change the headings', 'and accents back', 'to orange.']
  };
  const duration = hero ? parseFloat(getComputedStyle(hero).animationDuration) : orange.submit + 7.15;
  const ease = 'cubic-bezier(.42,0,.2,1)';

  // One clock keeps the prompt, generated CSS, preview, and cursor in sync.
  function track(element, frames) {
    const keys = frames.map(([time, values, easing = ease]) => ({
      ...values, offset: time / duration, easing
    }));
    const animation = element.animate(keys, { duration: duration * 1000, iterations: Infinity });
    animation.pause();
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

  const theme = find('.studio-theme');
  if (!hero) {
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
  }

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
  const path = hero ? [[0, ...rest], [inspect, ...rest]] : [
    [0, ...rest], [.27, ...rest], ...requestPath(purple), [inspect + .46, 1892, 582],
    [inspect + 1.31, ...tab], [inspect + 2.27, ...tab]
  ];
  const targets = hero ? [
    { tag: 'nav', box: [0, 0, 1265, 56], codeTip: ['var(--studio-swatch-x)', 'var(--studio-swatch-y)'], selector: 'nav', property: 'background' },
    { tag: 'h1', box: [60, 113, 535, 143], tip: [478, 184], selector: 'h1 span' },
    { tag: 'Intro', box: [65, 258, 520, 92], tip: [425, 305], selector: '.intro', property: 'border-color' },
    { tag: 'a', box: [65, 355, 230, 52], tip: [197, 381], selector: '.find-workshop', property: 'background' },
    { tag: 'Berkeley', label: 'Quote', box: [692, 88, 286, 144], tip: [841, 182], selector: '.quote:first-of-type' },
    { tag: 'NewHaven', label: 'Quote', box: [980, 243, 264, 140], tip: [1096, 329], selector: '.quote:last-of-type' },
    { tag: 'Benefits', box: [84, 435, 1097, 202], tip: [514, 504], selector: '.benefits', property: '--accent' },
    { tag: 'h2', box: [106, 665, 1052, 55], tip: [260, 695], selector: '.workshops', property: '--accent' },
    { tag: 'AIWorkshop', box: [106, 731, 345, 200], tip: [312, 764] },
    { tag: 'RoboticsWorkshop', box: [462, 731, 343, 200], tip: [595, 765] },
    { tag: 'MechanicalWorkshop', box: [814, 731, 343, 200], tip: [953, 766] }
  ] : [
    { tag: 'h1', box: [60, 113, 535, 143], tip: [452, 225], start: 3.12, end: 5.22 },
    { tag: 'a', box: [65, 355, 230, 52], tip: [256, 391], start: 5.96, end: 8.02 },
    { tag: 'Benefits', box: [87, 437, 1092, 198], tip: [728, 530], start: 8.9, end: 10.98 },
    { tag: 'AIWorkshop', box: [106, 731, 345, 200], tip: [312, 803], start: 11.8, end: 14 }
  ];

  // Arrive, pause to inspect, then move on. Tour the cards during the crossfade
  // so the first CSS edit lands when the laptop is fully visible.
  const visits = hero ? [
    ['MechanicalWorkshop', .48, 1.19], ['RoboticsWorkshop', 1.52, 2.28], ['AIWorkshop', 2.6, 3.34],
    // One click changes all six benefits. The next click edits the page heading.
    ['Benefits', 3.72, 5.23], ['h1', 5.59, 7.04], ['nav', 7.55, 8.77],
    ['h2', 9.18, 10.49], ['Berkeley', 10.96, 12.11], ['NewHaven', 12.44, 13.52],
    ['Intro', 14.03, 15.21], ['a', 15.53, 16.87], ['Benefits', 17.23, 18.54],
    ['AIWorkshop', 18.9, 19.94], ['RoboticsWorkshop', 20.29, 21.14],
    ['Benefits', 21.45, 22.32], ['h1', 22.71, 24]
  ] : targets.map(({ tag, start, end }) => [tag, start, end]);
  const clicks = hero ? [] : [purple.focus, purple.submit, inspect + 1.68, inspect + 15.17, orange.focus, orange.submit];

  // A CSS value takes effect in a single frame, including its swatch and preview.
  function switchOpacity(element, initial, changes) {
    const frames = [[0, { opacity: initial }, 'step-end']];
    for (const [time, opacity] of changes) frames.push([inspect + time, { opacity }, 'step-end']);
    frames.push([duration, frames[frames.length - 1][1]]);
    track(element, frames);
  }

  function heroRule({ tag, selector, property = 'color' }, start) {
    const template = find('.studio-rule-template');
    const rule = template.content.firstElementChild.cloneNode(true);
    template.before(rule);
    const [before, after] = rule.querySelectorAll('strong');
    rule.querySelector('b').textContent = selector || '.workshop';
    rule.querySelector('em').textContent = selector ? property : 'background';
    // Workshop photos and their charcoal cards stay unchanged.
    if (!selector) {
      before.remove();
      after.textContent = '#424242';
      after.style.color = '#424242';
      return rule;
    }
    const edit = start + .52;
    clicks.push(inspect + edit);
    const accent = theme.querySelector('[data-accent="' + tag + '"]');
    if (accent) {
      track(accent, [
        [0, { color: orange.color }, 'step-end'],
        [inspect + edit, { color: purple.color }], [duration, { color: purple.color }]
      ]);
    }
    if (theme.querySelector('#studio-' + tag)) {
      const region = document.createElementNS(theme.namespaceURI, 'use');
      region.setAttribute('href', '#studio-themed-page');
      region.setAttribute('clip-path', 'url(#studio-' + tag + ')');
      theme.append(region);
      switchOpacity(region, 0, [[edit, 1]]);
    }
    before.textContent = orange.color;
    after.textContent = purple.color;
    switchOpacity(before, 1, [[edit, 0]]);
    switchOpacity(after, 0, [[edit, 1]]);
    return rule;
  }

  for (const target of targets) {
    const { tag, box, label = tag } = target;
    const [left, top, width, height] = box;
    const frame = overlay(preview, 'studio-inspect');
    frame.dataset.tag = tag;
    Object.assign(frame.style, {
      left: left / 1265 * 100 + '%', top: top / 931 * 100 + '%',
      width: width / 1265 * 100 + '%', height: height / 931 * 100 + '%'
    });
    frame.appendChild(document.createElement('span')).textContent = '<' + label + '>';
    const lines = overlay(find('[data-element="' + tag + '"]'), 'studio-lines');
    if (hero) {
      const stops = visits.filter(([name]) => name === tag);
      const highlights = stops.flatMap(([, start, end]) => [[start - .06, 1], [end + .07, 0]]);
      switchOpacity(frame, 0, highlights);
      switchOpacity(lines, 0, highlights);
      const rule = heroRule(target, stops[0][1]);
      switchOpacity(rule, 0, visits.map(([name, start]) => [start - .06, Number(name === tag)]));
      // A visitor can inspect either side throughout the hero slide.
      const display = find('.ai-studio-display');
      const hover = active => {
        display.classList.toggle('is-hovering', active);
        frame.classList.toggle('is-highlighted', active);
        lines.classList.toggle('is-highlighted', active);
        rule.classList.toggle('is-highlighted', active);
      };
      for (const hotspot of [frame, lines]) {
        hotspot.style.pointerEvents = 'auto';
        hotspot.addEventListener('pointermove', event => {
          if (event.pointerType === 'mouse') hover(true);
        });
        hotspot.addEventListener('pointerleave', () => hover(false));
      }
    } else {
      for (const highlight of [frame, lines]) show(highlight, inspect + target.start - .32, inspect + target.end + .08);
    }
  }
  for (const [tag, start, end] of visits) {
    const { tip, codeTip } = targets.find(target => target.tag === tag);
    // Inspect from the editor where the hero crop or feedback hides the preview.
    if (codeTip) {
      path.push([inspect + start, ...codeTip], [inspect + end, ...codeTip]);
      continue;
    }
    const x = 1205 + tip[0] / 1265 * 2229;
    const y = 157 + tip[1] / 931 * 1639;
    path.push([inspect + start, x, y], [inspect + end, x + 17, y + 7]);
  }
  if (hero) {
    path.push([duration, ...rest]);
  } else {
    path.push([inspect + 14.98, ...tab], [inspect + 15.72, ...tab], ...requestPath(orange),
      [duration - 1.5, 1892, 582], [duration - .4, ...rest], [duration, ...rest]);
  }

  // A slightly different acceleration on each axis gives the mouse a curved path.
  track(find('.studio-cursor-x'), path.map(([time, x]) => {
    const position = typeof x === 'number' ? x / 3455 * 100 + '%' : x;
    return [time, { transform: 'translateX(' + position + ')' }, 'cubic-bezier(.34,0,.22,1)'];
  }));
  track(find('.studio-cursor-y'), path.map(([time, , y]) => {
    const position = typeof y === 'number' ? y / 1820 * 100 + '%' : y;
    return [time, { transform: 'translateY(' + position + ')' }, 'cubic-bezier(.48,0,.31,1)'];
  }));

  clicks.sort((a, b) => a - b);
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
      else animation.pause();
    });
  }

  function motionPreference() {
    if (hero) {
      // The hero follows the slide clock even when the viewport changes.
      const fade = hero.getAnimations().find(animation => animation.animationName === 'homeHeroStudio');
      if (!fade || reduced.matches) {
        animations.forEach(animation => animation.pause());
        return;
      }
      fade.ready.then(() => {
        animations.forEach(animation => { animation.startTime = fade.startTime; });
      });
      return;
    }
    // Show a still frame with matching highlights for reduced motion.
    animations.forEach(animation => { animation.currentTime = reduced.matches ? (inspect + 4) * 1000 : 0; });
    update();
  }

  reduced.addEventListener('change', motionPreference);
  if (hero) {
    // The opening video can start after this script finishes loading.
    hero.addEventListener('animationstart', event => {
      if (event.animationName === 'homeHeroStudio') motionPreference();
    });
  } else {
    document.addEventListener('visibilitychange', update);
  }
  motionPreference();

  // Start the tour only after both images are ready and the laptop is in view.
  Promise.all([...demo.querySelectorAll('img')].map(img => img.decode())).then(() => {
    theme.querySelector('image').setAttribute('href', preview.querySelector('img').currentSrc);
    theme.removeAttribute('hidden');
    find('.studio-demo-layer').hidden = false;
    if (hero) return;
    new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= .35;
      update();
    }, { threshold: .35 }).observe(demo);
  }).catch(() => { /* Keep the still preview if either image is unavailable. */ });
})();
