// Silent, self-contained previews. Only draw over the approved 800px homepages.
// No participant scripts, embeds, external navigation or simulated DOM clicks.
(() => {
  const strip = document.querySelector('.ai-workshop-hero__sites');
  const sample = strip?.querySelector('[data-demo]');
  if (!sample || !window.IntersectionObserver || !window.ResizeObserver || !window.CanvasRenderingContext2D ||
      !CanvasRenderingContext2D.prototype.roundRect) return;

  const clamp = n => Math.max(0, Math.min(1, n));
  const ramp = (t, a, b) => clamp((t - a) / (b - a));
  function ease(t, a, b) {
    const u = ramp(t, a, b);
    return u * u * (3 - 2 * u);
  }
  const windowAt = (t, a, b, c, d) => ease(t, a, b) - ease(t, c, d);
  const white = '#fff';
  const gold = '#ffcf53';
  const mint = '#5dece5';
  const navy = '#0a1426';
  const pictures = new Map();
  const activeFraction = .68;
  const pageOpen = .10, pageClose = .90;

  // Existing tab positions, widths and colors on each project's own header.
  const tabs = {
    15: [32, 533, 73, 'Home', 626, 96, 'Play Game', '#fff', '#1771db', '#50617a', white],
    37: [34, 320, 54, 'Home', 378, 60, 'History', '#f7f9f8', '#e0ebea', '#273d45', navy],
    9: [27, 386, 68, 'Home', 487, 126, 'Range & History', '#22233b', white, white, '#22233b'],
    23: [60, 54, 69, 'Home', 276, 83, 'Discover', '#0b0c12', '#9281f7', white, white],
    28: [42, 435, 92, 'History', 730, 90, 'Origami', '#fcf9f1', '#18281f', '#18281f', white],
    29: [34, 320, 74, 'Home', 397, 75, 'Games', '#0c0d13', '#c6fa19', white, navy],
    21: [37, 304, 148, 'History of Glasses', 438, 117, 'Glasses Today', '#eae4d7', '#2a5b52', '#384840', white]
  };

  // Coordinates are relative to the project's original screenshot.
  function surface(ctx, home) {
    function box(x, y, w, h, fill, radius = 0) {
      ctx.fillStyle = fill;
      if (!radius) return ctx.fillRect(x, y, w, h);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, radius);
      ctx.fill();
    }
    function dot(x, y, r, fill) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    function poly(fill, ...points) {
      ctx.beginPath();
      for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    function text(str, x, y, size, color, font = 'bold', align = 'left', max = 780) {
      ctx.font = font + ' ' + size + 'px ' + (font === 'italic' ? 'Georgia' : 'Arial');
      ctx.textAlign = align;
      ctx.fillStyle = color;
      ctx.fillText(str, x, y, max);
    }
    function center(str, y, size, color, x = 400, max = 750) {
      text(str, x, y, size, color, 'bold', 'center', max);
    }
    function gradient(y, h, top, bottom) {
      const fill = ctx.createLinearGradient(0, y, 0, y + h);
      fill.addColorStop(0, top);
      fill.addColorStop(1, bottom);
      return fill;
    }
    function crop(src, sx, sy, sw, sh, x, y, w, h, radius = 0) {
      ctx.save();
      if (radius) {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, radius);
        ctx.clip();
      }
      ctx.drawImage(src, sx, sy, sw, sh, x, y, w, h);
      ctx.restore();
    }
    function photo(name, x, y, width, height, fallback) {
      const img = pictures.get(name);
      if (!img?.naturalWidth) {
        crop(home, ...fallback, x, y, width, height, 20);
        return;
      }
      const scale = Math.max(width / img.width, height / img.height);
      const w = width / scale, h = height / scale;
      crop(img, (img.width - w) / 2, (img.height - h) / 2, w, h, x, y, width, height, 20);
    }
    // Brief pressed state on the control itself. The visitor keeps their own cursor.
    function press(t, x, y, w, h, color = white) {
      if (t < .07 || t >= pageOpen) return;
      box(x, y, w, h, color, 10);
      crop(home, x + 2, y + 2, w - 4, h - 4, x + 2, y + 2, w - 4, h - 4, 8);
      box(x, y, w, h, 'rgba(0,0,0,.14)', 10);
    }
    function scroll(t, height, header, color, section) {
      const offset = height * windowAt(t, .08, .43, .64, .98);
      if (offset <= 0) return;
      ctx.save();
      ctx.translate(0, -offset);
      ctx.drawImage(home, 0, 0, 800, 800);
      ctx.translate(0, 799);
      box(0, 0, 800, height + 2, color);
      section();
      ctx.restore();
      crop(home, 0, 0, 800, header, 0, 0, 800, header);
    }
    // The new tab and its entire page appear together on the same frame.
    function page(t, top, bg, render) {
      if (t < pageOpen || t >= pageClose) return;
      const id = home.parentElement.dataset.demo;
      if (tabs[id]) {
        const [y, x, w, first, to, width, next, paper, selected, ink, active] = tabs[id];
        box(x - w / 2, y - 20, w, 40, paper);
        center(first, y + 5, 14, ink, x, w - 8);
        box(to - width / 2, y - 17, width, 34, selected, 17);
        center(next, y + 5, 14, active, to, width - 8);
      }
      if (id === '36' || id === '35') {
        const photoArchive = id === '36';
        box(265, top - 6, 106, 6, photoArchive ? '#151514' : '#040e13');
        box(photoArchive ? 395 : 350, top - 5, photoArchive ? 120 : 52, 4, photoArchive ? '#ef7649' : mint);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, 800, 800 - top);
      ctx.clip();
      box(0, top, 800, 800 - top, bg);
      render(ramp(t, .185, .88));
      ctx.restore();
    }
    return { ctx, home, box, dot, poly, text, center, gradient, crop, photo, press, scroll, page };
  }

  // Each sequence starts and ends with its original, unmodified home view.
  const scenes = {
    // Digital Cat Cafe, Cats of the Month
    1({scroll, photo, center}, t) {
      scroll(t, 596, 66, '#fdf9f8', () => {
        center('Two tiny guests have arrived for cuddles, treats, and a little double trouble.', 18, 16, '#665962');
        photo('cafe-kittens', 47, 48, 706, 420, [417, 144, 335, 313]);
        center('NEW CAFE GUESTS', 509, 15, '#c94b7f');
        center('Twice the tiny paws', 555, 38, '#22233b');
      });
    },

    // Pirate Crossing
    13({press, scroll, box, poly, dot, text}, t) {
      press(t, 65, 421, 187, 45, gold);
      scroll(t, 621, 65, '#061e29', () => {
        const u = ramp(t, .26, .81);
        box(20, 24, 760, 510, '#1482b8', 18);
        for (let r = 0; r < 6; r++) {
          const y = 38 + 78 * r;
          box(21, y, 758, 76, r % 2 ? '#0c6598' : '#1087bd');
          for (let j = 0; j < 13; j++) {
            const x = 32 + ((j * 57 + r * 36 + 96 * u) % 698);
            box(x, y + 6 + j % 4 * 17, 27, 4, '#51bcdb', 2);
          }
          for (let i = 0; i < 2; i++) {
            const x = 49 + ((r * 53 + i * 509 + (r % 2 ? 115 : -110) * u + 300) % 223) + i * 415;
            box(x, y + 27, 66, 33, '#acdded', 9);
            box(x, y + 18, 66, 30, white, 9);
            box(x + 17, y + 6, 26, 25, '#eafcff', 5);
          }
        }
        box(302, 22, 197, 36, '#e1ae63', 5);
        for (let i = 1; i <= 4; i++) {
          if (u * 5 < i) dot(400, 487 - 81 * i, 12, gold);
        }
        const y = 487 - 405 * u;
        box(396, y - 47, 7, 60, '#382135');
        poly('#ffebce', 391, y - 44, 391, y + 2, 358, y + 2);
        poly('#ff654c', 407, y - 42, 445, y - 29, 407, y - 19);
        poly('#532f29', 353, y + 5, 447, y + 5, 428, y + 30, 373, y + 30);
        text('Treasure Run', 30, 583, 30, '#ffe7a4');
        text(Math.min(4, Math.floor(u * 5)) + ' / 4', 660, 583, 28, gold);
      });
    },

    // Neon Rush
    'neon-rush'({press, page, gradient, box, poly, text, ctx, crop, home}, t) {
      press(t, 324, 471, 152, 48, gold);
      page(t, 175, '#08071b', u => {
        box(0, 204, 800, 360, gradient(204, 360, '#0b0826', '#501985'));
        for (let i = 0; i < 6; i++) {
          const x = i * 210 - (u * 340 % 210) - 80;
          poly('#140b39', x - 155, 565, x, 353 + (i % 2) * 86, x + 174, 565);
        }
        box(0, 562, 800, 6, '#60fffe');
        const run = u * 3;
        for (let i = 0; i < 5; i++) {
          const x = 150 + (i + .5 - run) * 351;
          poly('#ff4d9c', x - 27, 561, x, 492, x + 27, 561);
          poly('#180e3f', x - 19, 561, x, 511, x + 19, 561);
        }
        const j = clamp((run % 1 - .21) / .58);
        ctx.save();
        ctx.translate(151, 544 - 135 * 4 * j * (1 - j));
        ctx.rotate(j * Math.PI * 2);
        crop(home, 133, 526, 36, 36, -20, -20, 40, 40, 4);
        ctx.restore();
        text('LEVEL 01', 47, 651, 21, mint);
        box(175, 636, 500 * u, 10, gold, 5);
      });
      if (t > .18 && t < pageClose) box(161, 97, 292 * ramp(t, .18, .88), 9, mint, 4);
    },

    // Earworm Catcher, a local search with no lyrics or audio playback
    40({box, text, center, press, dot}, t) {
      const query = 'Dancing Queen';
      if (t < .95) {
        box(111, 333, 515, 48, '#edf9f5');
        text(query.slice(0, Math.ceil(query.length * windowAt(t, 0, .35, .85, .95))), 123, 367, 25, '#074b3f');
      }
      press(t - .33, 655, 335, 86, 45, '#53e8b9');
      if (t < .43 || t >= .87) return;
      box(36, 568, 728, 232, '#062d26');
      box(58, 591, 145, 145, '#75f5c4', 18);
      dot(130, 663, 55, '#0e4138');
      dot(130, 663, 17, '#75f5c4');
      text('Dancing Queen', 234, 651, 42, white);
      text('ABBA', 234, 702, 27, '#80ffcc');
      center('DISCO', 674, 18, '#80ffcc', 673);
    },

    'movie-finder'({press, page, text, dot, box, gradient, poly}, t) {
      press(t, 18, 419, 147, 41, '#ef4742');
      page(t, 65, '#101013', u => {
        text('EXPLORE MOVIES', 36, 144, 17, '#ff5553');
        text('Find a movie for every mood.', 36, 211, 46, white);
        const titles = ['Midnight Horizon', 'The Last Signal', 'Golden Summer', 'Deep Blue', 'Neon Streets'];
        const colors = ['#8656c3', '#b93829', '#dc9633', '#147697', '#e03e83'];
        titles.forEach((title, i) => {
          const x = 35 + 250 * i - ease(u, .25, .8) * 500;
          box(x, 265, 229, 325, gradient(265, 325, colors[i], '#151627'), 13);
          dot(x + 63 + i * 24, i % 2 ? 352 : 384, 34 + i * 6, '#ffe3b0');
          if (i % 2) {
            for (let j = 0; j < 10; j++) {
              const y = 334 + (j * 107 + i * 16) % 138;
              box(x + 8 + j * 22, y, 20, 521 - y, '#131427');
              box(x + 11 + j * 22, y + 11, 7, 9, colors[i]);
            }
          } else if (i === 2) {
            for (let j = 0; j < 7; j++) box(x, 422 + j * 12, 229, 6 + j, '#714328');
          } else {
            poly('#121426', x, 506, x + 81, 412, x + 108, 441, x + 154, 389, x + 229, 481, x + 229, 582, x, 582);
          }
          text(title, x + 8, 539, 24, white, 'bold', 'left', 210);
          text('+  Watchlist', x, 645, 22, '#ff7268');
        });
      });
    },

    15({press, page, gradient, box, dot, center, ctx}, t) {
      press(t, 582, 14, 95, 38, '#1973dc');
      page(t, 62, gradient(62, 738, '#d4e8ff', '#fff'), u => {
        center('JUMPY FAN', 150, 49, '#102243');
        const phase = (u * 3) % 1;
        const x = 155 + 490 * (.5 - .5 * Math.cos(u * 3 * Math.PI));
        const y = 565 - 321 * 4 * phase * (1 - phase);
        for (const fan of [155, 645]) {
          box(fan - 92, 634, 184, 41, '#243955', 20);
          ctx.save();
          ctx.translate(fan, 626);
          ctx.scale(1, .28);
          ctx.rotate(u * 58);
          for (let i = 0; i < 4; i++) {
            box(0, -17, 99, 34, '#4284bd', 17);
            ctx.rotate(Math.PI / 2);
          }
          ctx.restore();
        }
        dot(x, y, 48, '#156ed9');
        dot(x - 12, y - 16, 17, '#409af6');
        for (const d of [-13, 13]) dot(x + d, y, 6, navy);
        center('⌣', y + 30, 32, navy, x);
      });
    },

    10({press, scroll, box, center, dot, ctx}, t) {
      press(t, 30, 505, 161, 49, '#c1ef48');
      scroll(t, 570, 70, '#f6f2e7', () => {
        center('How does it work?', 77, 62, '#122619');
        const a = ease(t, .27, .67);
        ctx.save();
        ctx.translate(400, 280 - Math.sin(a * Math.PI) * 56);
        ctx.rotate(Math.PI * 2 * a);
        box(-111, -111, 222, 222, '#19241d', 32);
        box(-104, -104, 208, 208, '#fc7749', 28);
        const pips = [[-59,-59],[59,59],[0,0],[-59,59],[59,-59]];
        pips.slice(0, 1 + Math.floor(4 * a)).forEach(([x,y]) => dot(x, y, 17, '#172317'));
        ctx.restore();
        center(['Pick it up', 'Give it a roll', 'Read and groan'][Math.round(a * 2)], 479, 39, '#162619');
      });
    },

    'carpathian-quest'({home, crop, box, text, dot}, t) {
      const run = ramp(t, .01, .89);
      const x = 82 + 230 * Math.min(run * 1.7, 1) - 49 * ease(run, .84, 1);
      const jump = ramp(run, .08, .51);
      const y = 561 - 4 * jump * (1 - jump) * 146 - 77 * ease(run, .60, .84);
      box(69, 519, 28, 43, '#20332e');
      if (run > .91) {
        box(251, 442, 26, 25, '#192033');
        dot(263, 432 - (run - .91) * 360, 9, gold);
      }
      crop(home, 69, 519, 28, 43, x - 14, y - 43, 28, 43);
      box(37, 237, 145 * run, 6, gold, 3);
      box(28, 250, 126, 19, '#151f38');
      text(Math.round(1 + 17 * run) + '% TO BRAN CASTLE', 37, 265, 12, white);
    },

    37({page, press, text, box, dot}, t) {
      press(t, 352, 14, 61, 39, '#bde7ee');
      page(t, 68, '#edf6f7', u => {
        text('THE WORLD OF AVIATION', 54, 142, 20, '#365361');
        text('The history of flight', 54, 212, 58, '#142b38');
        box(96, 276, 5, 450, '#afced7');
        const events = [['1783','Humans take to the air'], ['1903','The first powered flight'],
          ['1914','The first scheduled airline'], ['1919','Crossing the Atlantic']];
        events.forEach(([year, label], i) => {
          const y = 306 + i * 126;
          const focus = Math.floor(u * 3.99) === i;
          dot(98, y, focus ? 20 : 11, focus ? '#116b85' : '#afced7');
          text(year, 150, y, 38, '#133342');
          text(label, 150, y + 40, 25, '#355964', 'normal');
        });
      });
    },

    'trivia-bowl'({press, box, text, center}, t) {
      press(t, 469, 648, 152, 145, '#89e7ff');
      if (t > .1 && t < .81) {
        box(15, 553, 785, 247, '#0d1521');
        text('QUICK PASS', 47, 601, 23, gold);
        text('How many yards for a first down?', 47, 649, 35, white);
        ['5 yards','10 yards','15 yards'].forEach((answer, i) => {
          const chosen = i === 1 && t > .4;
          box(46 + 243 * i, 678, 218, 79, chosen ? '#0e916e' : '#1b2939', 8);
          center(answer, 728, 28, white, 155 + 243 * i);
        });
      }
      if (t > .42 && t < .88) {
        const x = 250 + 96 * ease(t, .44, .68);
        box(214, 319, 75, 79, '#22623c');
        box(247, 405, 19, 19, '#22623c');
        box(x - 15, 320, 30, 55, '#b85025', 11);
        center('1', 355, 20, white, x);
        box(x - 44, 372, 88, 20, '#f9e4ab');
        center('BOLTS', 387, 14, navy, x);
        box(x - 8, 411, 20, 12, '#8e442a', 6);
        box(225, 492, 375, 23, '#0c1520');
        center('FIRST DOWN    +15 YARDS', 511, 17, gold);
      }
    },

    6({press, page, box, text, center, dot, poly}, t) {
      press(t, 57, 383, 160, 46, '#ff592c');
      page(t, 71, '#101115', u => {
        text('OLYMPUS BASE', 38, 151, 22, '#ff784c');
        text('Build your first outpost', 38, 219, 53, white);
        box(38, 263, 724, 322, '#773328', 24);
        for (let i = 0; i < 28; i++) dot(75 + i * 79 % 650, 298 + i * 193 % 259, i % 5 + 6, '#883e30');
        const buildings = ['Habitat Pod', 'Solar Array', 'Hydroponic Lab'];
        buildings.forEach((label, i) => {
          const x = 151 + 248 * i;
          const a = ease(u, .05 + i * .27, .22 + i * .27);
          box(x - 110, 623, 220, 80, a > 0 ? '#ec5928' : '#2d3037', 12);
          center(label, 674, 23, white, x);
          if (!a) return;
          const y = 469 - 100 * (1 - a);
          if (i === 1) {
            box(x - 6, y - 5, 12, 76, '#c9c4bd');
            for (let j = 0; j < 5; j++) {
              const l = x - 73 + j * 29;
              poly('#7fbedf',l,y,l + 25,y,l + 49,y - 86,l + 24,y - 86);
            }
          } else {
            dot(x, y - 22, 89, '#fff2d6');
            box(x - 94, y - 28, 188, 88, '#bdaba2', 15);
            box(x - 61, y - 75, 122, 41, i ? '#47b689' : '#2d364f', 16);
            box(x - 27, y, 54, 60, '#493934', 7);
          }
        });
      });
    },

    9({press, page, text, photo, box}, t) {
      press(t, 430, 8, 115, 35, '#ffd963');
      page(t, 53, '#f5eee4', u => {
        text('RANGE & HISTORY', 48, 121, 19, '#956f18');
        text('Where jaguars roam', 45, 196, 62, '#133432', 'italic');
        photo('jaguar-habitat', 48, 234, 704, 508, [350, 123, 433, 339]);
        box(48, 762, 704 * u, 6, '#b7954d');
      });
    },

    23({press, page, text, box, dot}, t) {
      press(t, 238, 44, 77, 34, '#9985ff');
      page(t, 90, '#12131d', u => {
        text('DISCOVER', 40, 182, 20, '#a593ff');
        text('Choose your next direction.', 40, 255, 49, white);
        const n = Math.min(2, Math.floor(u * 3));
        ['Create','Explore','Reflect'].forEach((label, i) => {
          box(40 + i * 242, 312, 225, 80, n === i ? '#8b79f6' : '#242536', 17);
          text(label, 99 + i * 242, 364, 28, white);
        });
        box(40, 435, 707, 282, '#202233', 22);
        dot(112, 514, 32, gold);
        text('✦', 96, 526, 36, '#1b1b2d');
        text(['Make room for new ideas.', 'Follow what makes you curious.', 'Pause long enough to notice.'][n], 79, 610, 38, white);
        text(['Collect a spark','Choose a direction','Notice the details'][n], 79, 661, 24, '#cabdff', 'normal');
      });
    },

    31({press, page, box, dot, poly, center}, t) {
      press(t, 319, 514, 177, 45, '#ff6a5b');
      page(t, 62, '#f7f3e9', u => {
        center(u < .4 ? 'Remember these shapes' : 'Paint from memory', 150, 42, '#162338');
        box(72, 204, 656, 462, white, 24);
        const example = u < .4;
        if (example || u >= .51) dot(259, 352, 94, '#ff695d');
        if (example || u >= .68) box(395, 370, 205, 205, '#4c8bf7', 33);
        if (example || u >= .85) poly('#ffca43', 211, 576, 353, 369, 457, 576);
        ['#ff695d','#ffca43','#4c8bf7','#122336'].forEach((c, i) => dot(296 + i * 70, 723, 22, c));
      });
    },

    robohop({box, crop, home, text, dot}, t) {
      const steps = [[70,577],[170,609],[329,548],[457,466],[632,397],[710,397]];
      const coins = [[170,579],[329,518],[457,431],[632,363]];
      const p = ramp(t, .02, .88) * 5;
      const i = Math.min(4, Math.floor(p)), u = p - i;
      const [x, y] = steps[i], [nx, ny] = steps[i + 1];
      const rx = x + (nx - x) * u, ry = y + (ny - y) * u - 4 * u * (1 - u) * (i < 4 ? 102 : 33);
      box(52, 533, 36, 47, '#172449');
      const count = Math.min(4, Math.floor(p + .09));
      for (let n = 0; n < count; n++) {
        const [cx,cy] = coins[n];
        crop(home, cx - 54, cy - 21, 36, 40, cx - 18, cy - 21, 36, 40, 14);
        if (n === count - 1 && u < .32) dot(cx, cy - 110 * u, 11 - 25 * u, gold);
      }
      crop(home, 52, 533, 36, 47, rx - 18, ry - 47, 36, 47, 12);
      box(27, 244, 148, 24, '#101935');
      text(String(count * 100).padStart(4, '0'), 33, 263, 20, white);
      text(count + '/6', 135, 263, 20, gold);
    },

    32({press, scroll, text, box, dot}, t) {
      press(t, 78, 587, 182, 35);
      scroll(t, 685, 57, '#1c1916', () => {
        text('A SHARED HISTORY', 65, 81, 19, gold);
        text('The first partnership', 60, 160, 63, '#fff4df', 'italic');
        box(77, 209, 2, 385, '#927858');
        const moments = [['40,000–20,000 BCE','Wolves approach human camps'],
          ['14,200 BCE','A bond preserved'],['9,000 BCE','Dogs travel across the world']];
        moments.forEach(([year,title], i) => {
          const y = 235 + 150 * i;
          dot(78, y, 11, gold);
          text(year, 129, y, 21, '#c4a775');
          text(title, 129, y + 54, 38, '#fcf6ef', 'normal');
        });
      });
    },

    // Boardroom Chess, 1.e4 e5 2.Nf3 Nc6
    8({box, crop, home}, t) {
      const size = 61.65, colors = ['#e7d9b6', '#728b72'];
      const moves = [[4,6,4,4],[4,1,4,3],[6,7,5,5],[1,0,2,2]];
      moves.forEach(([a,b,c,d], i) => {
        const start = .03 + i * .2;
        if (t < start) return;
        const f = ease(t, start, start + .12);
        const x = 30 + a * size, y = 278 + b * size;
        const tx = 30 + c * size, ty = 278 + d * size;
        box(x, y, size, size, colors[(a + b) % 2]);
        box(tx, ty, size, size, '#bfc86b');
        crop(home, x + 4, y + 4, 53, 53, x + (tx - x) * f + 4, y + (ty - y) * f + 4, 53, 53, 17);
      });
    },

    35({press, page, center, box}, t) {
      press(t, 345, 14, 60, 41, mint);
      page(t, 64, '#08141b', u => {
        center('PONG', 151, 50, white);
        box(46, 211, 708, 489, '#0b2330', 22);
        for (let y = 225; y < 690; y += 33) box(398, y, 4, 16, '#34545b');
        const x = 400 - Math.asin(Math.sin(u * 5 * Math.PI)) * 590 / Math.PI;
        const y = 449 + Math.asin(Math.sin(u * 3.6 * Math.PI)) * 141;
        center('3', 294, 59, mint, 330);
        center('5', 294, 59, gold, 470);
        box(82, Math.max(215, Math.min(568, y - 63 + (x - 104) * .13)), 15, 126, mint, 6);
        box(703, Math.max(215, Math.min(568, y - 63 - (696 - x) * .11)), 15, 126, gold, 6);
        box(x - 9, y - 9, 18, 18, white);
      });
    },

    25({press, scroll, text, dot}, t) {
      press(t, 237, 451, 143, 35, '#94e5fe');
      scroll(t, 487, 70, '#0b263a', () => {
        text('FIELD GUIDE', 56, 90, 19, '#a3f1ff');
        text('A master of the frozen north', 54, 155, 46, white);
        ['Built for the cold', 'Life on the tundra', 'An adaptable hunter'].forEach((s, i) => {
          const y = 229 + i * 86;
          dot(84, y, 27, '#184c68');
          text('0' + (i + 1), 72, y + 7, 22, '#a5f0fc');
          text(s, 139, y + 11, 33, white);
        });
      });
    },

    36({press, page, text, dot, box, crop, home}, t) {
      press(t, 389, 19, 131, 39, '#fa7044');
      page(t, 75, '#171615', u => {
        text('02   CAMERA EVOLUTION', 49, 156, 20, '#da7451');
        text('Camera evolution', 45, 241, 70, '#fff5e7', 'italic');
        const i = Math.min(2, Math.floor(u * 3));
        if (i === 2) crop(home, 72, 515, 342, 277, 225, 273, 350, 284);
        else {
          box(220, 330, 360, 204, '#473b31', 9);
          box(230, 339, 340, 185, '#261e19', 8);
          if (i === 1) {
            box(319, 372, 162, 101, '#a87a48', 9);
            dot(400, 421, 76, '#bc9359');
            dot(400, 421, 56, '#172626');
            dot(418, 401, 12, '#568683');
          } else {
            dot(400, 431, 7, '#f3e9d8');
          }
        }
        box(95, 635, 610, 3, '#756357');
        ['Camera obscura', 'Daguerreotype', 'Film'].forEach((label, n) => {
          const x = 120 + n * 280;
          dot(x, 636, i === n ? 16 : 8, '#ec7455');
          text(label, x, 705, 23, i === n ? white : '#b69e88', 'normal', 'center');
        });
      });
    },

    28({press, page, text, center, poly, box}, t) {
      press(t, 685, 19, 94, 46, '#99ae93');
      page(t, 84, '#97ad99', u => {
        text('ORIGAMI', 58, 171, 20, '#202b22');
        text('Crane', 54, 246, 73, '#192a20', 'italic');
        const fold = ease(u, .21, .63);
        poly('#fff7e6',225,290,575,290,575,640,225,640);
        poly('#97ad99',225,290,225 + 350 * fold,290,225,290 + 350 * fold);
        poly('#eeb07c',225 + 350 * fold,290,225 + 350 * fold,290 + 350 * fold,225,290 + 350 * fold);
        if (u > .64) {
          box(225, 290, 350, 350, '#fff6e3');
          poly('#e2c1a2',225,290,400,461,575,290);
          poly('#f3d5ab',225,640,400,465,575,640);
        }
        center(u < .26 ? 'Start with a square' : 'Mark the diagonals', 727, 37, '#172719');
      });
    },

    'monkey-maze'({box, crop, home, text}, t) {
      // Follow the open maze corridors from the original starting square.
      const path = [[407,745],[407,705],[447,705],[488,705],[488,665],[528,665],
        [568,665],[568,624],[568,584],[608,584],[649,584],[649,544],[649,504],[689,504],[729,504]];
      const step = ramp(t, .03, .88) * (path.length - 1);
      const index = Math.floor(step);
      const [x,y] = path[index], [nx,ny] = path[index + 1] || path[index];
      for (let i = 0; i <= index; i++) box(path[i][0] - 18, path[i][1] - 18, 36, 36, '#0b172d', 9);
      crop(home, 389, 727, 36, 36, x - 18 + (nx - x) * (step - index), y - 18 + (ny - y) * (step - index), 36, 36, 13);
      box(26, 307, 105, 24, '#10213c');
      box(225, 307, 84, 24, '#10213c');
      text(index * 10, 30, 326, 21, gold);
      text(140 - index, 230, 326, 21, white);
    },

    29({press, page, center, box}, t) {
      const lime = '#c6fa19';
      press(t, 65, 389, 130, 44, lime);
      page(t, 69, '#0a0e13', u => {
        center('NUMBER RUSH', 164, 46, lime);
        const round = u >= .5 ? 1 : 0, answered = (u - .5 * round) > .28;
        center('SCORE   ' + 100 * (round + Number(answered)), 235, 24, '#adbbcd');
        box(68, 286, 664, 205, '#161e26', 25);
        center(round ? '7 × 8' : '28 + 14', 426, 105, white);
        const choices = round ? [56, 48, 63] : [44, 42, 32];
        choices.forEach((n, i) => {
          const match = answered && i === 1 - round;
          box(68 + i * 228, 534, 207, 104, match ? lime : '#29303c', 15);
          center(n, 605, 52, match ? navy : white, 171 + i * 228);
        });
      });
    },

    21({press, page, text, box, dot, ctx}, t) {
      press(t, 386, 18, 107, 39, '#539585');
      page(t, 75, '#f5f1e4', u => {
        text('GLASSES TODAY', 49, 167, 19, '#a07848');
        text('Precision meets', 45, 239, 61, '#21483f', 'italic');
        text('personal style.', 45, 312, 61, '#ab7b48', 'italic');
        const finishes = ['#26564d','#ae693a','#222432'];
        const selected = Math.min(2, Math.floor(u * 3));
        const color = finishes[selected];
        box(330, 482, 140, 12, color, 7);
        box(77, 464, 646, 11, color, 6);
        for (const x of [242,558]) {
          ctx.save();
          ctx.translate(x, 507);
          ctx.scale(1, .78);
          dot(0, 0, 142, color);
          dot(0, 0, 126, '#e1efea');
          ctx.restore();
        }
        finishes.forEach((fill, i) => {
          dot(315 + 85 * i, 711, 23, fill);
          if (i === selected) dot(315 + 85 * i, 711, 9, white);
        });
      });
    }
  };

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const extraImages = { 1: 'cafe-kittens', 9: 'jaguar-habitat' };
  // Skip unchanged frames while a page rests or a tab stays selected.
  const holds = {
    1: [[.43, .64]], 25: [[.43, .64]], 32: [[.43, .64]],
    21: [[.19, .41], [.42, .64], [.65, .88]],
    23: [[.19, .41], [.42, .64], [.65, .88]],
    37: [[.19, .35], [.36, .53], [.54, .70], [.71, .88]],
    40: [[.43, .84]], 29: [[.19, .37], [.39, .53], [.54, .72], [.74, .88]]
  };
  const visible = new Set();
  const tiles = new Map();
  let frame, last = 0;
  const interval = 1000 / 24;

  // All tiles share a size. Resize only visible demos when the gallery moves
  // between the hero and navigation, keeping each demo's clock running.
  let size = 0;
  new ResizeObserver(([entry]) => {
    size = Math.min(512, Math.ceil(entry.contentRect.width * Math.min(devicePixelRatio, 2)));
  }).observe(sample);

  function loadPhoto(name) {
    if (!name || pictures.has(name)) return;
    const img = new Image();
    img.decoding = 'async';
    img.fetchPriority = 'low';
    img.src = '/img/ai-evolution/demos/' + name + '.webp';
    pictures.set(name, img);
  }

  function release(tile) {
    if (!tile.canvas) return;
    tile.canvas.remove();
    tile.canvas.width = 0;
    tile.canvas = tile.paint = null;
    tile.hold = null;
  }

  function render(tile, now) {
    const { el, image, duration, draw } = tile;
    if (!size || !image.naturalWidth || tile.disabled) return;
    const phase = ((now - tile.start) / duration) % 1;
    // Leave a generous still interval between demonstrations.
    if (phase < 0 || phase >= activeFraction) {
      if (tile.canvas && !tile.canvas.hidden) tile.canvas.hidden = true;
      tile.hold = null;
      return;
    }
    if (!tile.canvas || tile.canvas.width !== size) {
      const canvas = tile.canvas || document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d', {alpha: false});
      if (!ctx) {
        tile.disabled = true;
        return;
      }
      ctx.scale(size / 800, size / 800);
      tile.canvas = canvas;
      tile.paint = surface(ctx, image);
      tile.hold = null;
      if (!canvas.parentNode) el.append(canvas);
    }
    const {canvas, paint} = tile;
    const t = phase / activeFraction;
    const hold = holds[el.dataset.demo]?.find(([a,b]) => t >= a && t <= b);
    if (hold && hold === tile.hold) return;
    tile.hold = hold;
    if (canvas.hidden) canvas.hidden = false;
    paint.ctx.drawImage(image, 0, 0, 800, 800);
    draw(paint, t);
  }

  function tick(now) {
    if (now - last >= interval) {
      last = now - ((now - last) % interval);
      for (const tile of visible) {
        try {
          render(tile, now);
        } catch (error) {
          // A failed preview must never hide its homepage or stop the others.
          tile.disabled = true;
          release(tile);
          console.warn('Website preview unavailable', tile.el.dataset.demo, error);
        }
      }
    }
    frame = requestAnimationFrame(tick);
  }

  function update() {
    cancelAnimationFrame(frame);
    if (document.hidden || reduceMotion.matches) {
      visible.forEach(release);
      return;
    }
    if (!visible.size) return;
    visible.forEach(tile => loadPhoto(extraImages[tile.el.dataset.demo]));
    frame = requestAnimationFrame(tick);
  }

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const tile = tiles.get(entry.target);
      if (entry.intersectionRatio > .01) visible.add(tile);
      else {
        visible.delete(tile);
        release(tile);
      }
    }
    update();
  }, {threshold: .01});

  const origin = performance.now();
  strip.querySelectorAll('[data-demo]').forEach(el => {
    const draw = scenes[el.dataset.demo];
    if (!draw) return;
    // The two physical copies share a clock so the diagonal wrap is seamless.
    const index = Array.prototype.indexOf.call(el.parentElement.children, el);
    const duration = 7950 + (index * 571 % 2500);
    const start = origin - (index * .381966 % 1) * duration;
    tiles.set(el, {el, image: el.querySelector('img'), draw, start, duration});
    observer.observe(el);
  });

  // A tap advances the demonstration under it without capturing page scrolling.
  strip.addEventListener('click', event => {
    const tile = tiles.get(event.target.closest('[data-demo]'));
    if (!tile || reduceMotion.matches || !strip.closest('.ai-workshop-hero')) return;
    const now = performance.now();
    const phase = (now - tile.start) / tile.duration % 1;
    // Tapping a resting homepage goes directly to its first action.
    const t = phase / activeFraction;
    const target = t < pageOpen || t >= pageClose
      ? pageOpen * activeFraction
      : Math.min(phase + .12, activeFraction);
    for (const other of tiles.values()) {
      if (other.draw === tile.draw) other.start = now - target * tile.duration;
    }
  });
  document.addEventListener('visibilitychange', update);
  reduceMotion.addEventListener('change', update);
})();
