/* Pixel-art icons. Each frame is a list of text rows, one character per pixel:
   a, b = theme colours, w = white, g = grey, anything else = empty.
   Frames become <g> layers in an inline SVG and styles.css flips through them. */
(() => {
  'use strict';

  const W = 24;
  const at = (rows, x, y) => rows.map((r) => ' '.repeat(x) + r).reduce((all, r, i) => (all[y + i] = r, all), Array(y).fill(''));
  const clip = (rows, width) => rows.map((r) => r.slice(0, width));

  // Later layers draw over earlier ones.
  function merge(...layers) {
    const height = Math.max(...layers.map((l) => l.length));
    return Array.from({ length: height }, (_, y) => Array.from({ length: W }, (_, x) =>
      layers.reduce((c, l) => (/[abwg]/.test(l[y]?.[x] ?? '') ? l[y][x] : c), '.')).join(''));
  }

  /* Lose: a falling trendline and a flame */
  const trend = [
    '', '', 'ww', 'www', '.www', '...ww..w', '....wwwww', '.....ww.www', '.........www', '...........ww',
    '............ww', '.............ww', '..............ww..w', '...............ww.w', '................www', '..............wwwww',
  ];
  const flameA = at(['....b', '....bb', '...bbb.b', '..bbbb.bb', '..bbabbbb', '.bbaaabbbb', '.bbaaaabbb', '.baawwaabb', '.baawwwaab', '..baawwab', '...bbbbb'], 14, 0);
  const flameB = at(['.....b', '...b.bb', '..bb.bb', '..bbbbbb', '.bbbabbbb', '.bbaaabbb', 'bbbaaaabbb', 'bbaawwaab', 'bbaawwwab', '.bbaawab', '...bbbb'], 14, 0);

  /* Maintain: a balance scale; tilt > 0 lowers the left pan */
  function scale(tilt) {
    const grid = Array.from({ length: 16 }, () => Array(W).fill('.'));
    const put = (x, y, c) => { grid[y][x] = c; };
    for (let y = 2; y < 14; y++) { put(11, y, 'w'); put(12, y, 'w'); }
    for (let x = 7; x < 17; x++) put(x, 14, 'w');
    for (let x = 5; x < 19; x++) put(x, 15, 'w');
    for (let x = 3; x < 21; x++) put(x, Math.round(3 + (tilt * (11.5 - x)) / 8.5), 'a');
    [[0, tilt], [1, -tilt]].forEach(([right, drop]) => {
      const side = (x, y, c) => put(right ? 23 - x : x, y + 3 + drop, c);
      [[3, 4], [3, 4], [2, 5], [2, 5], [1, 6]].forEach((xs, i) => xs.forEach((x) => side(x, i + 1, 'g')));
      for (let x = 0; x < 8; x++) side(x, 6, 'b');
      for (let x = 1; x < 7; x++) side(x, 7, 'b');
    });
    return grid.map((r) => r.join(''));
  }

  /* Gain: a dumbbell curl */
  const armDown = [
    '', '', '', '', '', '..................ggggg', '..................ggggg', '..................ggggg',
    '....aaaa..........aaaaa', '..aaaaaaaaa.......bbbba', '.aaaaaaaaaaaaaaaaaaaaaa', 'aaaaaaaaaaaaaaaaaabbbba',
    'aaaaaaaaaaaaaaaaaaaaaab', 'aaabaaaaaaabbbbbb.ggggg', 'aabbbbbbbb........ggggg', 'bb..bbbb..........ggggg',
  ];
  const curled = [
    '........ggg.......ggg', '........ggg.aaaaa.ggg', '........gggwababawggg', '........gggwababawggg',
    '........ggg.aaaaa.ggg', '.............aaa', '.............aaab', '............aaaab', '............aaaaab', '..aaa......aaaaaab',
    '.aaaaaaaaaaaaaaaab', 'aaaaaaaaaaaaaaaaab', 'aaaaaaaaaaaaaaabb', 'aaabaaaaaaaaabbb', 'aabbbbbbbbbbbb', 'bb..bbbbbb',
  ];
  const armUp = merge(curled, at(['.aaaa', 'aaaaaa', 'aaaaaaa'], 4, 7));
  const armPeak = merge(curled, at(['..aaa', '.awwaa', 'awaaaaa', 'aaaaaaa', 'aaaaaaaa'], 3, 5), at(['w', '', '..w'], 1, 2));

  /* Accents for the other steps */
  const sneaker = [
    '...aaa', '..aaaaa', '..aaaaaa', '..aaaaaaaw', '..aaaaaaaaw', '..aaaabaaaaw', '.aaaabbaaaaaaaa', '.aaabbbbaaaaaaaaaa',
    '.aabbbbbbbaaaaaaaaa', '.aaaaaaaaaaaaaaaaaaa', 'wwwwwwwwwwwwwwwwwwww', '.wwwwwwwwwwwwwwwwww',
  ];
  const plates = '..aabb............bbaa..';
  const cap = '....bb............bb....';
  const bar = 'wwaabbwwwwwwwwwwwwbbaaww';
  const barbell = [cap, plates, plates, plates, bar, bar, plates, plates, plates, cap];
  const drop = ['.....a', '.....a', '....aaa', '....aaa', '...aaaaa', '..aaaaaaa', '..awaaaab', '.awwaaaabb', '.awaaaaabb', '.aaaaaaabb', '..aaaaabb', '...bbbbb'];

  const ICONS = {
    lose: { rest: 3, frames: [merge(clip(trend, 6), flameA), merge(clip(trend, 11), flameB), merge(clip(trend.slice(0, 15), 15), flameA), merge(trend, flameB)] },
    maintain: { rest: 1, frames: [scale(2), scale(0), scale(-2), scale(0)] },
    gain: { rest: 2, frames: [armDown, armUp, armPeak, armUp] },
    steps: { rest: 0, frames: [at(sneaker, 2, 4), at(sneaker, 2, 2), merge(at(sneaker, 3, 0), at(['gg', '', '.g'], 0, 12)), at(sneaker, 2, 2)] },
    lifting: { rest: 0, frames: [at(barbell, 0, 5), at(barbell, 0, 3), at(barbell, 0, 1), at(barbell, 0, 3)] },
    bodyfat: { rest: 0, frames: [at(drop, 7, 3), at(drop, 7, 2), at(drop, 7, 1), at(drop, 7, 2)] },
  };

  function paint(rows) {
    const paths = {};
    rows.forEach((row, y) => {
      for (const m of row.matchAll(/a+|b+|w+|g+/g)) {
        paths[m[0][0]] = `${paths[m[0][0]] ?? ''}M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`;
      }
    });
    return Object.entries(paths).map(([c, d]) => `<path class="px-${c}" d="${d}"/>`).join('');
  }

  document.querySelectorAll('[data-icon]').forEach((slot) => {
    const { rest, frames } = ICONS[slot.dataset.icon];
    slot.setAttribute('aria-hidden', 'true');
    slot.innerHTML = `<svg class="pix" viewBox="0 0 ${W} 16" shape-rendering="crispEdges">${
      frames.map((f, i) => `<g style="--i:${i}"${i === rest ? ' class="rest"' : ''}>${paint(f)}</g>`).join('')}</svg>`;
  });
})();
