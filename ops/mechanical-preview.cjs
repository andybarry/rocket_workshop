// Run from the repo root after the Jekyll build. Requires ffmpeg on PATH.
// Pack the tutorial clips into one small movie so the grid needs only one decoder.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const dir = 'jekyll/img/mechanical-experience';
const pages = 'www/cad-tutorial';
const source = id => 'jekyll/cad-tutorial/videos/' + id + '.webm';
const ffmpeg = args => execFileSync('ffmpeg', ['-v', 'error', '-y', '-threads', '2', ...args], { maxBuffer: 8 << 20 });
const encode = ['-an', '-c:v', 'libx264', '-threads', '4', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];

// Filename, tutorial, and the interval with the clearest view of the operation.
const highlights = [
  ['nose', 'nosecone/revolve_nosecone2', 4.5, 11.5],
  ['body', 'middle-body/extrude_body', 2.8, 11.8],
  ['fins', 'lower-body/circular-pattern', 9.2, 20.1],
  ['assembly', 'assembly/mate_nosecone', 6.8, 12.75],
  ['drawing', 'drawing/assembly-iso', 4.1, 10.1],
];

fs.mkdirSync(dir, { recursive: true });
for (const [name, id, from, to] of highlights) {
  // Keep the full CAD window. Hold the result briefly as the camera pulls back.
  const start = Math.max(0, from - 3);
  const crop = 'crop=932:932:(iw-932)/2:28';
  ffmpeg(['-ss', String(start), '-i', source(id), '-vf',
    'fps=24,' + crop + ',scale=800:800:flags=lanczos,tpad=stop_mode=clone:stop_duration=4',
    '-t', String(to - start + 3), ...encode, '-crf', '18', dir + '/cad-' + name + '.mp4']);
}

// Zoom into the G-code tile. Show the upward layer sweep, then the finished toolpath.
const printTile = 'printing/slicer-gcode';
ffmpeg(['-ss','8.9','-i',source('printing/slicer-preview'),'-i',source(printTile),
  '-filter_complex', '[0:v]setpts=PTS-STARTPTS[a];[1:v]trim=duration=2,setpts=PTS-STARTPTS[b];' +
    '[a][b]concat=n=2:v=1:a=0,fps=24,crop=896:896:46:84,scale=800:800:flags=lanczos,' +
    'tpad=start_mode=clone:start_duration=2.8:stop_mode=clone:stop_duration=2.6',
  ...encode, '-crf', '18', dir + '/cad-print.mp4']);

if (process.argv.includes('--highlights-only')) process.exit(0);

const lessons = new Set();
for (const page of fs.readdirSync(pages).filter(p => p.endsWith('.html')).sort()) {
  const html = fs.readFileSync(pages + '/' + page, 'utf8');
  for (const match of html.matchAll(/src="(?:[^"]*?\b)?videos\/([^" ]+)\.(?:webm|mp4)"/gi)) {
    if (fs.existsSync(source(match[1]))) lessons.add(match[1]);
  }
}

// The promo reel and Cura file pickers interrupt the light CAD grid.
for (const id of ['intro-video3','printing/slicer-fins-booster','printing/slicer-fuselage','printing/slicer-nosecone']) {
  lessons.delete(id);
}
// Preserve the lesson-page order within each stage. Fill spare cells with
// adjacent moments from the same operation so every stage starts a new row.
const side = 15, tile = 80, size = side * tile, fps = 10, count = fps * 6;
const tiles = [];
const stages = [
  ['getting-started'], ['middle-body'], ['lower-body'], ['nosecone'],
  ['assembly'], ['drawing'], ['printing']
];
for (const group of stages) {
  const finale = group.includes('printing') ? ['assembly/launch', 'printing/slicer-preview'] : [];
  const ids = [...lessons].filter(id => group.includes(id.split('/')[0]) && id !== 'assembly/launch' && !finale.includes(id));
  const slots = Math.ceil((ids.length + finale.length) / side) * side - finale.length;
  for (let i = 0; i < slots; i++) tiles.push(ids[Math.floor(i * ids.length / slots)]);
  tiles.push(...finale);
}
if (tiles.length !== side ** 2 || new Set(tiles).size !== lessons.size) throw new Error('Check workshop build and grid dimensions');
const positions = Object.fromEntries([...highlights,['print',printTile],['launch','assembly/launch']].map(([name,id])=>[name,tiles.indexOf(id)]));
if (Object.values(positions).includes(-1)) throw new Error('Missing highlight');
let seed = 29;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const bytes = tile * 3;
const frames = Buffer.alloc(size * size * count * 3);
tiles.forEach((id, i) => {
  const launch = id === 'assembly/launch';
  const file = launch ? 'jekyll/cad-tutorial/videos/mechanical-hero.mp4' : source(id);
  const info = require('node:child_process').spawnSync('ffmpeg', ['-hide_banner','-i',file], {encoding:'utf8'}).stderr;
  const [,h,m,sec] = info.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const length = h*3600 + m*60 + Number(sec);
  // Center-crop the tiny previews around the modeling area, skipping blank lead-ins.
  const span = launch ? .72 : Math.min(length, 6 + random() * 3);
  const start = launch ? 12.78 : (length - span) * (.25 + random() * .75);
  const crop = id.includes('drawing/') || id.includes('printing/') ? 940 : 685;
  const edge = 'min(' + crop + '\\,min(iw\\,ih))';
  const data = ffmpeg(['-ss', start.toFixed(3), '-i', file, '-vf',
    'crop=' + edge + ':' + edge + ':0.7*(iw-ow):(ih-oh)/2,fps=' + count / span +
    ',scale=76:76:flags=area,pad=80:80:2:2:color=0xc8d3dd',
    '-frames:v', String(count), '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
  const available = data.length / (tile * bytes);
  if (!available) throw new Error('Empty clip ' + id);
  for (let frame = 0; frame < count; frame++) {
    let src = (frame % available) * tile * bytes;
    let dst = ((frame * side + Math.floor(i / side)) * size + i % side) * bytes;
    for (let row = 0; row < tile; row++) {
      data.copy(frames, dst, src, src + bytes);
      src += bytes;
      dst += size * 3;
    }
  }
});
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', size + 'x' + size,
  '-r', String(fps), '-i', '-', ...encode, '-crf', '23', dir + '/cad-grid.mp4'], { input: frames });
ffmpeg(['-i', dir + '/cad-grid.mp4', '-frames:v', '1', '-q:v', '3', dir + '/cad-grid.jpg']);
fs.writeFileSync('jekyll/js/mechanical-grid.js', '// Generated by ops/mechanical-preview.cjs\nexport const columns = ' + side + ';\nexport const positions = ' + JSON.stringify(positions) + ';\n');
console.log('Built grid with', lessons.size, 'unique clips in', tiles.length, 'cells');
