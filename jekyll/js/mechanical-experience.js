import { columns, positions } from './mechanical-grid.js?v=rocket-corner';
// The mosaic is one video. Only its featured tile needs a second, full-resolution stream.
const card = document.querySelector('#mechanical-experience');
const grid = card.querySelector('.me-grid');
const clip = card.querySelector('.me-clip');
const marker = document.createElement('div');
marker.className = 'me-marker';
marker.style.width = marker.style.height = (100 / columns) + '%';
grid.parentElement.appendChild(marker);
const captions = [...card.querySelectorAll('[data-scene]')];
const chapters = card.querySelector('.me-chapters');
const steps = [...chapters.querySelectorAll('button')];
const rocket = card.querySelector('.me-rocket');
const sliceWindow = rocket.querySelector('.me-slice-window');
const layerEdge = rocket.querySelector('.me-layer-edge');
const joints = rocket.querySelectorAll('#me-plug path, #me-coupler path');
const models = [...card.querySelectorAll('[data-model]')];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let paused = reduced.matches;
let inView = false;
let current;
let x, y;
let frame;
let fullSize = false;
let previous = 0, scanStart = 0, scanSteps = 0, scanTime = 0, scanDuration = 0, lastFrame;

function mark(cell) {
  marker.style.transform = `translate(${cell % columns * 100}%, ${Math.floor(cell / columns) * 100}%)`;
}

// Move the three sections along the rocket axis and keep their leaders attached.
function separateParts(amount) {
  const scale = 1 - .19 * amount;
  const center = 218;
  // The receiving rim hides just the portion of each plug that has slid inside.
  for (const joint of joints) joint.setAttribute('transform', `translate(0 ${Math.min(40,76 * amount)})`);
  for (const model of models) {
    const offset = {nose:-76, body:0, fins:76}[model.dataset.model] * amount;
    model.setAttribute('transform', model.tagName === 'use'
      ? `translate(${center} 274) scale(${scale}) translate(-${center} ${offset-274})`
      : `translate(0 ${offset*scale + (274 - ({nose:91,body:207,fins:399}[model.dataset.model]))*(1-scale)})`);
  }
}
separateParts(1);

// Use the selected chapter as the label for the corresponding rocket part.
function connectChapter() {
  const leader = rocket.querySelector('.me-leaders .me-lit');
  if (!leader || !current) return;
  const label = current.querySelector('span').getBoundingClientRect();
  const start = new DOMPoint(label.right + 10, label.top + label.height / 2)
    .matrixTransform(leader.getScreenCTM().inverse());
  const dot = leader.querySelector('circle');
  const x = dot.cx.baseVal.value, y = dot.cy.baseVal.value;
  // Keep the diagonal clear of adjacent labels, even after translation.
  const bend = Math.max(start.x, 65);
  leader.querySelector('path').setAttribute('d', `M${start.x} ${start.y} H${bend} L${x - 28} ${y} H${x}`);
}
const layout = new ResizeObserver(connectChapter);
layout.observe(rocket);
for (const step of steps) layout.observe(step.querySelector('span'));

function selectHighlight(chosen) {
  // Continue in workshop order from the last chapter, including after a jump.
  const next = steps.indexOf(current) + 1;
  current = chosen || steps.slice(next).concat(steps.slice(0, next)).find(step => !step.disabled);
  if (!current) return;
  const part = current.value;
  for (const step of steps) step.setAttribute('aria-pressed', String(step === current));
  for (const el of captions) el.classList.toggle('me-current', el.dataset.scene === part);

  rocket.dataset.phase = part;
  separateParts(['body','fins','nose','assembly'].includes(part) ? 1 : 0);
  if (part === 'print') printLayers(0);
  for (const model of models) {
    model.classList.toggle('me-lit', model.dataset.model === part);
  }
  connectChapter();
  const cell = positions[part];
  scanStart = previous === columns * columns - 1 ? 0 : previous;
  scanSteps = (cell - scanStart + columns * columns) % (columns * columns);
  scanDuration = chosen ? 0 : Math.min(1800, 240 + scanSteps * 22);
  scanTime = 0;
  previous = cell;
  mark(chosen ? cell : scanStart);
  marker.hidden = false;
  x = cell % columns;
  y = Math.floor(cell / columns);
  fullSize = false;
  clip.style.opacity = 0;
  grid.style.transform = 'none';
  clip.src = new URL('cad-' + part + '.mp4?v=sequence4', grid.src).href;
  // A click skips the scan, but keeps the orange marker and zoom into the chosen cell.
  if (chosen && reduced.matches) clip.currentTime = 2.8;
  play();
}

function transform(distance, zoom) {
  return `translate(${x * distance * 100}%, ${y * distance * 100}%) scale(${zoom})`;
}

function printLayers(progress) {
  const y = 515 - 7 * Math.floor(69 * Math.min(1, Math.max(0, progress)));
  sliceWindow.setAttribute('y', y);
  layerEdge.setAttribute('transform', 'translate(0 ' + y + ')');
}

function animate(now) {
  frame = requestAnimationFrame(animate);
  if (scanTime < scanDuration) {
    if (lastFrame !== undefined) scanTime += Math.min(60, now - lastFrame);
    lastFrame = now;
    const progress = Math.min(1, scanTime / scanDuration);
    mark((scanStart + Math.floor(scanSteps * progress)) % (columns * columns));
    if (progress === 1) startVideo(clip);
    return;
  }
  if (clip.readyState < 2) return;
  // Follow the media clock so buffering and pausing also stop the camera.
  const time = clip.currentTime;
  const remaining = clip.duration - time;
  if (current.value === 'assembly') {
    const ease = v => .5 - .5*Math.cos(Math.PI*Math.min(1,Math.max(0,v)));
    separateParts(1 - ease((time-1)/2) + ease((time-4)/1.7) - ease((time-6)/2));
  }
  if (current.value === 'print') printLayers((time - 2.8) / 4.3);
  const t = reduced.matches ? 1 : Math.max(0, Math.min(1, (time - .85) / 1.95, (remaining - .45) / 2.05));
  if (fullSize && t === 1) return;
  fullSize = t === 1;
  marker.hidden = t > 0;

  // Keep the high-resolution layer aligned with its cell as the grid expands.
  const scale = columns ** (t * t * (3 - 2 * t));
  const pan = (1 - scale) / (columns - 1);
  grid.style.transform = fullSize ? 'none' : transform(pan, scale);
  clip.style.transform = transform((1 + pan) / columns, scale / columns);
  clip.style.outlineWidth = (t > 0 ? 2.5 * columns / scale : 0) + 'px';
  clip.style.opacity = reduced.matches ? 1 : Math.min(1, time * 5, remaining * 5);
}

function startVideo(video) {
  video.play().catch(error => {
    if (error.name === 'NotAllowedError') {
      paused = true;
      play();
    }
  });
}

function play() {
  cancelAnimationFrame(frame);
  lastFrame = undefined;
  if (paused || !inView || document.hidden) {
    grid.pause();
    clip.pause();
    return;
  }
  if (!current) return selectHighlight();
  if (!reduced.matches) startVideo(grid);
  if (scanTime >= scanDuration) startVideo(clip);
  frame = requestAnimationFrame(animate);
}

for (const step of steps) {
  step.addEventListener('click', () => {
    paused = false;
    selectHighlight(step);
  });
}
chapters.hidden = false;
clip.addEventListener('ended', () => {
  if (reduced.matches) {
    paused = true;
    play();
  } else {
    selectHighlight();
  }
});
clip.addEventListener('error', () => {
  current.disabled = true;
  clip.style.opacity = 0;
  grid.style.transform = 'none';
  selectHighlight();
});
reduced.addEventListener('change', () => {
  paused = reduced.matches;
  play();
});
document.addEventListener('visibilitychange', play);
new IntersectionObserver(([entry]) => {
  inView = entry.isIntersecting && entry.intersectionRatio >= .25;
  play();
}, { threshold: .25 }).observe(grid.parentElement);
