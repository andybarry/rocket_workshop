import { sketch, autonomous } from './robotics-sketch.js';
const root = document.getElementById('robotics-experience');
const q = s => root.querySelector(s),
  qa = s => [...root.querySelectorAll(s)];
const svg = (parent, name, attrs) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const k in attrs) node.setAttribute(k, attrs[k]);
  parent.appendChild(node);
  return node;
};
const attr = (node, key, value) => {
  const next = String(value);
  if (node.getAttribute(key) !== next) node.setAttribute(key, next);
};
const limit = x => Math.min(1, Math.max(0, x));
const ease = x => {
  const a = limit(x);
  return a * a * (3 - 2 * a);
};
const opacity = (node, value) => attr(node, 'opacity', value.toFixed(3));
const captions = {
  parts: q('.sg-part-summary'),
  build: q('.sg-build .sr-only'),
  fly: q('.sg-fly .sr-only')
};
const cap = (where, index, fallback) => {
  const label = window.SOI18n?.list('robotics.demo.' + where + 'Steps')?.[index] || fallback;
  const p = captions[where];
  if (p.textContent !== label) p.textContent = label;
};

// Rotate the IDE illustrations independently of the other three demos.
const tray = q('.sg-tray');
const pieces = qa('.sg-tray img');
const partTitle = q('.sg-part-nav strong');
const descriptions = [
  'Receives flight commands over Wi-Fi.',
  'Reads the controls and sends commands to the drone.',
  'Connects buttons, lights and the slider without soldering.',
  'Control takeoff, stopping and programmed flight.',
  'Light up to show which controls are active.',
  'Raises or lowers the drone as you slide it.',
  'Holds the sensor and steering controls.',
  'Detects which way you tilt the controller.',
  'Carry power and signals between parts.',
  'Connects the ESP32 to a laptop for programming.',
  'Recharges the drone’s battery between flights.'
];
const partInterval = 5;
let activePart = 0, nextPart = partInterval, swipeStart = null;
function displayPart(step) {
  const count = pieces.length;
  activePart = (activePart + step + count) % count;
  pieces.forEach((image,i)=>{
    const half = Math.floor(count / 2);
    const side = (i - activePart + count + half) % count - half;
    image.style.setProperty('--side', Math.max(-2,Math.min(2,side)));
    image.dataset.distance = Math.abs(side);
    image.setAttribute('aria-hidden', String(side !== 0));
  });
  partTitle.textContent = pieces[activePart].alt;
  captions.parts.textContent = window.SOI18n?.list('robotics.demo.partDescriptions')?.[activePart] || descriptions[activePart];
}
function movePart(step) {
  nextPart = elapsed + 5;
  displayPart(step);
}
q('.sg-carousel').addEventListener('keydown', e=>{
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    movePart(e.key === 'ArrowLeft' ? -1 : 1);
  }
});
tray.addEventListener('pointerdown',e=>{
  swipeStart = e.clientX;
  tray.setPointerCapture(e.pointerId);
});
tray.addEventListener('pointercancel',()=>{ swipeStart = null; });
tray.addEventListener('pointerup',e=>{
  if (swipeStart === null) return;
  const dx = e.clientX - swipeStart;
  swipeStart = null;
  if (Math.abs(dx) > 24) return movePart(-Math.sign(dx));
  // Tapping either neighbor brings that part to the center.
  const pos = (e.clientX - tray.getBoundingClientRect().left) / tray.clientWidth - .5;
  const distance = Math.abs(pos);
  movePart(Math.sign(pos) * (distance > .36 ? 2 : distance > .18 ? 1 : 0));
});
displayPart(0);

// Page 24 shares the same ESP32 pin locations in the schematic and breadboard views.
// Each step traces its signal path, places the IDE component, then shows its return.
const nets = q('#sg-nets'), remote = q('#sg-remote-step');
const sprite = '/img/robotics-experience/ide-components.svg#';
const buildOps = [];
function wire(parent, d, stroke, start, duration, width = 4.6) {
  const path = svg(parent, 'path', {
    d, stroke, 'stroke-width': width, 'stroke-linecap': 'square',
    pathLength: 1, 'stroke-dasharray': '1 1'
  });
  buildOps.push(t => {
    const fraction = ease((t - start) / duration);
    attr(path, 'stroke-dashoffset', 1 - fraction);
    opacity(path, fraction > 0 ? 1 : 0);
  });
}

const channels = [
  [301.8,550.5,391, '#ccc',    'Button','#167940','Wire the green takeoff button.'],
  [292.9,540.5,426.6,'#099b4d','LED',   '#167940','Add the green takeoff light.'],
  [283.9,530.5,480.5,'#b7b7b7','Button','#f1c232','Wire the yellow stop button.'],
  [274.9,520.7,516.1,'#f1c232','LED',   '#fff',   'Add the stop light.'],
  [265.9,510.8,677,  '#9900ff','Slider','#53575b','Connect the altitude slider.'],
  [256.8,500.9,605.6,'#0000ff','LED',   '#1127ce','Connect the blue LED.'],
  [248,491.2,570,    '#111',   'Button','#1127ce','Wire the autonomous flight button.']
];
function label(x, y, text, fill, start) {
  const g = svg(q('#sg-net-labels'), 'g', {transform: `translate(${x} ${y})`});
  const w = text.length > 3 ? 47 : 29;
  svg(g,'rect',{x:-w/2,y:-9,width:w,height:18,rx:3,fill,stroke:'#555','stroke-width':.8});
  svg(g,'text',{y:4,fill:fill === '#fff' || fill === '#f1c232' ? '#202124' : '#fff','text-anchor':'middle'}).textContent = text;
  buildOps.push(t => opacity(g,ease((t - start) / .3)));
}
channels.forEach(([pin, y, x, color, name, fill],i) => {
  const start = 2.55 * i, slider = i === 4;
  wire(nets,`M${pin} 615V${y}H${x}V${slider ? 622 : 684}`,color,start,1.05);
  if (slider) wire(nets,'M328.2 615V560.4H667.8V622','#ff9900',start+.32,.82);
  const component = svg(nets,'g',{});
  for (const type of ['diagram','physical']) {
    svg(component,'use',{href:sprite+type+'-'+i,class:'sg-'+type});
  }
  // Place the IDE part at the wire end before switching to its symbol.
  const part = svg(nets,'use',{href:sprite+'physical-'+i,class:'sg-diagram'});
  const cx = slider ? 672 : x, cy = slider ? 684 : 715;
  buildOps.push(t=>{
    const local = t - start;
    const placing = view === 0 && local >= 1.14 && local < 1.63;
    opacity(component, view === 0 ? ease((local-1.53)/.1) : 1);
    opacity(part, placing ? ease((local-1.14)/.09)*ease((1.63-local)/.09) : 0);
    if (placing) {
      const drop = 1 - ease((local-1.14)/.2);
      const scale = 1 + (slider ? .32 : 1.05)*ease((1.57-local)/.16);
      attr(part,'transform',`translate(${cx} ${cy-39*drop}) scale(${scale}) translate(${-cx} ${-cy})`);
    }
  });
  label([379,423,470,514,677,612,568][i],slider?598:661,name,fill,start+1.12);
  if (i === 0) {
    wire(nets,'M328.2 708V738','#783f04',1.48,.32);
    for (const type of ['diagram','physical']) {
      const ground = svg(nets,'use',{href:sprite+type+'-7',class:'sg-'+type});
      buildOps.push(t=>opacity(ground,ease((t-1.71)/.32)));
    }
    label(370,761,'Ground','#fff',1.8);
  }
  // The slider already extends the common ground rail past the last two components.
  if (i <= 4) {
    const bus = svg(nets,'g',{class:'sg-diagram'});
    const from = slider ? 668 : x, to = i ? channels[i-1][2] : 328.2;
    wire(bus,`M${from} 738H${to}`,'#555',start+1.64,.7,5.4);
    wire(bus,`M${from} 738H${to}`,'#97cfd8',start+1.64,.7,1.35);
  }
});

// Page 21. The four returns use ground symbols on the schematic and the
// negative rail on the physical board. The ten ribbon conductors arrive together.
const pilotDiagram = q('#sg-remote-wires'), pilotBoard = q('#sg-physical-wires');
const signals = ['#f00','#ff9900','#783f04','#9900ff','#f1c232','#099b4d'];
const targetPins = [149.6,158.6,167.5,176.3,185.2,194.1];
signals.forEach((stroke,i)=>{
  const row = 584 - i*7;
  const sx = [62.3,34.4,81.7,91.3,156.2,189.6][i];
  const sy = [491,480,491,491,477,477][i];
  wire(pilotDiagram,`M${sx} ${sy}V${row}H${targetPins[i]}V615`,stroke,18,.98,3.5);
});
// Page 21 mixes signal and ground pins. Split the returns at the pilot board
// and keep the signal ribbon together across the gap between the boards.
const pilotPins = [91.7,69.4,102.5,107.8,164,192,97.1,175,147,36.1];
const ribbon = [...signals,'#0000ff','#999','#c5c5c5','#111'];
const pinOrder = [9,1,0,6,2,3,8,4,7,5];
const groundPins = [158,166.8,175.7,184.5];
function ribbonLead(pin,d) {
  svg(pilotBoard,'path',{d,stroke:'#fff','stroke-width':5.6});
  svg(pilotBoard,'path',{d,stroke:ribbon[pin],'stroke-width':3.9});
}
[9,6,8,7].forEach((pin,i)=>{
  const x = 25 + pilotPins[pin], y = 522 + i*7;
  const lane = 22 + i*7, bottom = 787 - i*7;
  const end = groundPins[3-i];
  ribbonLead(pin,`M${x} 511 V${y-8} q0 8 -8 8 H${lane+17}
    q-17 0 -17 17 V${bottom-17} q0 17 17 17 H${end-9} q9 0 9 -9 V738`);
});
targetPins.forEach((end,pin)=>{
  const x = 25 + pilotPins[pin];
  const lane = 137 + pin*7;
  ribbonLead(pin,`M${x} 511 V537 C${x} 555 ${lane} 552 ${lane} 570
    C${lane} 590 ${end} 584 ${end} 606 V613`);
});
const panel = q('.sg-build'), input = q('.sg-views input'), options = qa('.sg-options span');
let view = -1, override = -1, drag = null, resumeAt = 0;
function showView(n) {
  if (n !== view) {
    panel.dataset.view = n;
    input.value = n;
    options.forEach((el,i)=>el.classList.toggle('selected', n === i));
    view = n;
  }
  attr(input, 'aria-valuetext', options[n].textContent);
}
function build(t) {
  const userChoice = override >= 0 && (reduced.matches || drag !== null || performance.now() < resumeAt);
  if (userChoice) t = 26;
  else override = -1;
  showView(userChoice ? override : t < 19.5 ? 0 : t < 24 ? 1 : 2);
  buildOps.forEach(fn=>fn(t));
  opacity(remote, ease((t - 17.85) / .65));
  const i = Math.floor(t / 2.55);
  if (i < channels.length) cap('build',i,channels[i][6]);
  else if (t < 20.5) cap('build',7,'Plug in the tilt board and ribbon cable.');
  else cap('build',9,'The flight controller is ready.');
}
function chooseView(value) {
  override = value;
  resumeAt = performance.now() + 5000;
  build(26);
}
function pointView(event) {
  const bounds = input.getBoundingClientRect();
  chooseView(Math.min(2, Math.floor(limit((event.clientX - bounds.left) / bounds.width) * 3)));
}
input.addEventListener('pointerdown', event=>{
  if (event.button !== 0) return;
  event.preventDefault();
  drag = event.pointerId;
  input.setPointerCapture(drag);
  input.focus({preventScroll:true});
  pointView(event);
});
input.addEventListener('pointermove', event=>{ if (event.pointerId === drag) pointView(event); });
input.addEventListener('lostpointercapture', ()=>{
  drag = null;
  resumeAt = performance.now() + 5000;
});
input.addEventListener('input', ()=>chooseView(input.valueAsNumber));

// Show excerpts from the student sketch and the IDE's sample flight, with
// simulated Serial output in the same format as the ESP32 sketch.
const editor = q('.sg-source'), log = q('.sg-log');
const connected = q('.sg-connected'), commandLabel = q('.sg-command-label');
const upload = q('#sg-upload'), serialStatus = q('.sg-monitor [role="status"]');
const pilot = q('.sg-pilot'), commands = q('.sg-auto'), modes = qa('.sg-modes button');
// Illustrative route using the IDE's roll, pitch, throttle, yaw, time and LED arguments.
const flight = [
  ['Take off',50,55,50,500,'blue'],
  ['Forward',65,50,50,1500,'green'],
  ['Right turn · 180°',65,50,100,1500,'purple'],
  ['Return',65,50,50,1500,'orange'],
  ['Land',50,25,50,750,'yellow']
].map(([label,pitch,throttle,yaw,ms,color])=>{
  const command = `holdCommand(50, ${pitch}, ${throttle}, ${yaw}, ${ms}, "${color}");`;
  const line = document.createElement('div');
  line.innerHTML = syntax(command);
  commands.appendChild(line);
  return {command,label,pitch,throttle,yaw,ms,color,line};
});
const cycleSeconds = 18 + flight.length*3;
const edits = [
  [2,'""','"DE6684"'], [3,'false','true'], [4,'false','true'], [5,'false','true'],
  [sketch.findIndex(line=>line.trim()==='duty = 400;')+1,'4','400'],
  [sketch.findIndex(line=>line.includes('Serial.println("Stop/Yellow button pressed")'))+1,
    '"Stop/Yellow button pressed"','"Landing now"'],
  ...flight.map(({command},i)=>[9+i,'',command])
];
function syntax(s) {
  const safe = s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return safe.replace(/"[^"]*"?|\b(?:true|false|const|bool|char|int|void|if|else|return)\b|\b\d+\b/g,
    v => v.startsWith('"') ? '<em>'+v+'</em>' : /^\d/.test(v) ? '<i>'+v+'</i>' : '<b>'+v+'</b>');
}
function sourceRows(lines, editable = []) {
  const container = document.createElement('div');
  container.innerHTML = lines.map((s,i)=>{
    // Reserve the completed edit's width so typing never changes the font size.
    const line = s.trim().replace(/\t/g,'    ');
    const edit = editable.find(([n])=>n===i+1);
    const length = edit ? Math.max(line.length,line.replace(edit[1],edit[2]).length) : line.length;
    return '<div class="sg-line"><small>'+(i+1)+'</small><div style="--chars:'+length+'">'+
      syntax(line)+'</div></div>';
  }).join('');
  return container;
}
const mainRows = sourceRows(sketch,edits.slice(0,6)), flightRows = sourceRows([...autonomous.slice(0,8),...flight.map(step=>step.command)]);
let editing = -1, scrollFrom = 0, activeRow, lastTyped;
function code(index,p) {
  const auto = index >= 6;
  const rows = auto ? flightRows : mainRows;
  const [number,from,to] = edits[index];
  const write = (n,value,original)=>{
    const line = auto ? value : sketch[n-1].trim().replace(original,value);
    rows.children[n-1].lastElementChild.innerHTML = syntax(line);
  };
  if (editing !== index) {
    activeRow?.classList.remove('active');
    if (editor.firstChild !== rows) editor.replaceChildren(rows);
    connected.hidden = auto;
    commandLabel.hidden = !auto;
    edits.forEach(([n,initial,final],i)=>{
      if ((i>=6)===auto) write(n,i<index ? final : initial,i===4 ? final : initial);
    });
    activeRow = rows.children[number-1];
    scrollFrom = editor.scrollTop;
    editing = index;
    lastTyped = null;
  }
  const progress = limit((p-.34)/.42);
  const text = progress ? to.slice(0,Math.ceil(progress*to.length)) : from;
  if (text !== lastTyped) {
    write(number,text,index===4 ? to : from);
    lastTyped = text;
  }
  activeRow.classList.toggle('active',p>=.26);
  const target = Math.max(0,activeRow.offsetTop - editor.clientHeight*.36);
  editor.scrollTop = scrollFrom + (target-scrollFrom)*ease(p/.26);
  upload.classList.toggle('sg-upload',p>.8 && p<.95);
}

// Reproduce the ESP32's Serial.printf output with illustrative flight readings.
function serialMessage(tick) {
  if (tick>=36) {
    const {pitch,throttle,yaw,ms} = flight[Math.floor((tick-36)/6)];
    if ((tick-36)%6===0) return `holdCommand x: 50, y: ${pitch}, throttle: ${throttle}, rotate:${String(yaw).padStart(3)}, time-ms:${String(ms).padStart(4)} (100-center)`;
  }
  const events = {
    0:'Connecting to WiFi network: udirc-WiFi-DE6684',1:'Waiting for WIFI connection...',
    2:'WiFi connected! IP address: 192.168.0.2',3:'Green button pressed',
    4:'Green/Take-Off Button Pressed',5:'Green button released',15:'Stop/Yellow button pressed',
    18:'Green button pressed',19:'Green/Take-Off Button Pressed',20:'Green button released',
    31:'Stop/Yellow button pressed',32:'Landing now',35:'Blue/Autonomous Button Pressed'
  };
  if (events[tick]) return events[tick];
  const flying = tick<15 || (tick>19 && tick<31) || (tick>35 && tick<60);
  const pitch = flying ? 128+Math.round(15*Math.sin(tick)) : 128;
  const roll = flying ? 128+Math.round(10*Math.cos(tick)) : 128;
  const altitude = flying ? 130+Math.round(18*Math.sin(tick/3)) : 0;
  return `${String(tick*10).padStart(4)}: Pitch: ${pitch} Roll: ${roll}, Yaw:128, Altitude: ${String(altitude).padStart(3)}`;
}
function appendSerial(message) {
  const item = document.createElement('div');
  item.textContent = message;
  log.appendChild(item);
  while (log.childElementCount > 14) log.firstChild.remove();
}

// Only the monitor pauses for a replay. Keep the code and flight in sync.
let lastTick = -1, serialTimer = 0;
function clearSerial() {
  clearTimeout(serialTimer);
  log.replaceChildren();
  upload.removeAttribute('aria-busy');
  serialStatus.textContent = 'Serial monitor cleared.';
  serialTimer = setTimeout(() => { serialTimer = 0; }, 1600);
}
q('#sg-clear').addEventListener('click', clearSerial);
upload.addEventListener('click', () => {
  clearTimeout(serialTimer);
  log.replaceChildren();
  upload.setAttribute('aria-busy', 'true');
  const messages = ['Uploading to ESP32...', 'Upload complete.', serialMessage(0), serialMessage(1), serialMessage(2)];
  let step = 0;
  function showNext() {
    const message = messages[step++];
    appendSerial(message);
    log.scrollTop = log.scrollHeight;
    serialStatus.textContent = message;
    if (step < messages.length) {
      serialTimer = setTimeout(showNext, 800);
    } else {
      upload.removeAttribute('aria-busy');
      serialTimer = setTimeout(() => { serialTimer = 0; }, 1600);
    }
  }
  showNext();
});
function serial(index,p) {
  const tick = index*6 + Math.floor(p*6);
  if (tick === lastTick) return;
  const next = tick === (lastTick+1)%(cycleSeconds*2) && lastTick>=0;
  // Skip readings during a user action instead of restoring them after Clear.
  lastTick = tick;
  if (serialTimer) return;
  if (!next) log.replaceChildren();
  for(let i = next ? tick : Math.max(0,tick-10); i<=tick; i++){
    appendSerial(serialMessage(i));
  }
  log.scrollTo({top:log.scrollHeight,behavior:next && !reduced.matches ? 'smooth' : 'instant'});
}
// Use a static copy so changing Build's guidance cannot hide the flight controls.
const diagram = nets.cloneNode(true);
diagram.removeAttribute('id');
diagram.querySelectorAll('.sg-diagram, use[href$="physical-4"]').forEach(node=>node.remove());
diagram.querySelectorAll('[opacity]').forEach(node=>node.removeAttribute('opacity'));
diagram.querySelectorAll('path').forEach(node=>node.removeAttribute('stroke-dasharray'));
q('.sg-wiring').appendChild(diagram);
pinOrder.forEach((pin,i)=>{
  const x = pilotPins[pin]-15;
  svg(q('.sg-tilt-wires'),'path',{d:`M${x} 113V${122+i*4.6}H-6`,stroke:ribbon[pin],'stroke-width':3.2});
});
const aircraft=q('.sg-aircraft'), shadow=q('.sg-shadow'), knob=q('.sg-knob'), tilt=q('.sg-tilt');
const route=q('.sg-route'), paths=qa('.sg-route path'), action=q('.sg-action');
paths.forEach(path=>attr(path,'pathLength',1));
function fly(t) {
  const auto = t >= 18;
  pilot.hidden = auto;
  commands.hidden = !auto;
  // Individual segments set their own visibility, so hide the whole route in Manual.
  attr(route,'display',auto?'inline':'none');
  modes.forEach((button,i)=>attr(button,'aria-pressed',auto === (i === 1)));
  let x,y,angle,label,color;
  let heading = 1;
  if (auto) {
    const i = Math.floor((t-18)/3);
    const phase = ease(((t%3)-.22)/2.5);
    const step = flight[i];
    label = step.label;
    color = step.color;
    flight.forEach(({line},n)=>{
      line.classList.toggle('current',n===i);
      attr(paths[n],'stroke',n===i?'#e75d37':'#aab8c8');
      attr(paths[n],'stroke-dasharray',n<i?'1 0':n===i?phase+' 1':'0 2');
      attr(paths[n],'visibility',n>i?'hidden':'visible');
    });
    const path=paths[i], point=path.getPointAtLength(path.getTotalLength()*phase);
    x=point.x;
    y=point.y;
    heading = i < 2 ? 1 : i === 2 ? Math.cos(Math.PI*phase) : -1;
    angle=[0,-6,17,-5,0][i]*Math.sin(Math.PI*phase);
  } else {
    const u=t%9;
    const height=ease((u-.4)/2)-ease((u-6.8)/1.9);
    const turn=limit((u-2.4)/4.4)*Math.PI*2;
    const bank=Math.sin(turn);
    x=230+108*(1-Math.cos(turn));
    y=200-143*height;
    angle=bank*12;
    color='red';
    attr(knob,'transform',`translate(0 ${711-height*55})`);
    attr(tilt,'transform',`rotate(${bank*12} 96 76)`);
    pilot.classList.toggle('steer',u>=2.4 && u<6.8);
    label=u<2.4?'Slider up':u<4.6?'Tilt right':u<6.8?'Tilt left':'Slider down';
  }
  attr(aircraft,'transform',`translate(${x} ${y}) rotate(${angle}) scale(${heading < 0 ? -1 : 1} 1)`);
  attr(aircraft.lastElementChild,'fill',color);
  attr(shadow,'cx',x);
  attr(shadow,'rx',26+y*.11);
  if(action.textContent!==label) {
    action.textContent=label;
    captions.fly.textContent=label;
  }
}

// The code and flight panels share a clock. Selecting a flight mode doesn't
// interrupt the kit or the visitor's chosen circuit view.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let frame = 0, elapsed = 0, last = 0, visible = false, offset = 0;
function showFlight(t) {
  const index = Math.floor(t / 3), progress = (t % 3) / 3;
  code(index,progress);
  serial(index,progress);
  fly(t);
}
modes.forEach((button,i)=>button.addEventListener('click',()=>{
  const position = (i ? 18 : 0) + (reduced.matches ? 2.8 : 0);
  offset = position - elapsed;
  showFlight(position);
}));
function render() {
  if (elapsed >= nextPart && swipeStart === null) { displayPart(1); nextPart = elapsed + partInterval; }
  // Hold each part for one second before continuing to the ground connection.
  const cycle = elapsed % 37;
  const step = Math.floor(cycle / 3.55);
  build(cycle - Math.min(7, step + limit(cycle - step * 3.55 - 1.38)));
  showFlight((elapsed + offset) % cycleSeconds);
}
function tick(now) {
  if (!last || now - last >= 33) {
    elapsed += last ? Math.min(now-last,120)/1000 : 0;
    last = now;
    render();
  }
  frame = requestAnimationFrame(tick);
}
function sync() {
  cancelAnimationFrame(frame);
  last = 0;
  const playing = visible && !document.hidden && !reduced.matches;
  if (playing) {
    frame = requestAnimationFrame(tick);
  }
  if (reduced.matches) {
    displayPart(0);
    build(23);
    showFlight(modes[1].getAttribute('aria-pressed') === 'true' ? 20.8 : 11.8);
  }
}
document.addEventListener('visibilitychange',sync);
reduced.addEventListener('change',sync);
if (window.jQuery) window.jQuery(document).on('so:languagechange',sync);
render();
new IntersectionObserver(([entry])=>{
  visible = entry.isIntersecting;
  sync();
}).observe(root);
