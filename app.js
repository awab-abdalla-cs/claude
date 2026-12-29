(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Calculation ---------- */

  const GOALS = {
    lose:     { factor: 0.8, protein: 2.0 },
    maintain: { factor: 1.0, protein: 1.6 },
    gain:     { factor: 1.1, protein: 1.8 },
  };

  const ACTIVITY = [
    { from: 0,     label: 'Sedentary',       desc: 'Mostly sitting, with short walks around the house or office.' },
    { from: 5000,  label: 'Lightly active',  desc: 'Everyday errands plus a bit of walking.' },
    { from: 7500,  label: 'Somewhat active', desc: 'A good walk most days, or a job that gets you moving.' },
    { from: 10000, label: 'Active',          desc: 'On your feet often, with long walks or runs.' },
    { from: 12500, label: 'Highly active',   desc: 'A physical job, or serious daily mileage.' },
  ];
  const activityFor = (steps) => ACTIVITY.filter((a) => steps >= a.from).pop();

  // 1.2 is the standard sedentary multiplier; each 1,000 steps adds 0.025,
  // so 10,000 steps gives 1.45 and 20,000 gives 1.7.
  const activityFactor = (steps) => 1.2 + (steps / 1000) * 0.025;

  function calculate({ goal, sex, age, heightCm, weightKg, steps }) {
    const bmr = 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
    const tdee = bmr * activityFactor(steps);
    const m2 = (heightCm / 100) ** 2;

    let caution = '';
    let plan = goal;
    if (goal === 'lose' && weightKg / m2 < 18.5) {
      plan = 'maintain';
      caution = 'Your weight is already below the healthy range for your height, so this shows maintenance instead of a deficit. A doctor or dietitian can help you set a goal.';
    }

    let target = tdee * GOALS[plan].factor;
    if (plan === 'lose') {
      const floor = Math.min(sex === 'male' ? 1500 : 1200, tdee);
      if (target < floor) {
        target = floor;
        caution = `A full 20% cut would take you below ${fmt(sex === 'male' ? 1500 : 1200)} kcal, so your target is held higher. Eating less than that is best done with medical guidance.`;
      }
    }
    target = Math.round(target);

    // Protein scales with body weight, capped at the weight for BMI 30 and at
    // 40% of calories. Fats take 27%, and carbs fill the rest.
    const proteinKg = Math.min(weightKg, 30 * m2);
    const protein = Math.round(Math.min(proteinKg * GOALS[plan].protein, (target * 0.4) / 4));
    const fats = Math.round((target * 0.27) / 9);
    const carbs = Math.round((target - protein * 4 - fats * 9) / 4);

    return { bmr, tdee, target, plan, caution, macros: { protein, carbs, fats } };
  }

  /* ---------- State ---------- */

  // Height and weight are stored in metric. Toggling units only changes the
  // display, so switching back and forth never drifts.
  const initial = () => ({ goal: null, sex: null, age: null, heightCm: null, weightKg: null, steps: 7500 });
  let state = initial();
  const units = { height: 'cm', weight: 'kg' };

  const panels = $$('.panel');
  const names = panels.map((p) => p.dataset.step);
  const RESULTS = names.indexOf('results');
  let current = 0;
  let advanceTimer = 0;

  const stage = $('#stage');
  const nav = $('#nav');
  const back = $('#back');
  const next = $('#next');
  const progress = $('#progress');

  /* ---------- Navigation ---------- */

  const KEYS = {
    goal: '↑ ↓ to choose, Enter to continue',
    sex: '↑ ↓ to choose, Enter to continue',
    age: '↑ ↓ to adjust, Enter to continue',
    body: '↑ ↓ to adjust, Enter to continue',
    steps: '← → to adjust, Enter to finish',
  };

  function fitStage() {
    stage.style.height = `${panels[current].offsetHeight}px`;
  }

  function show(index, { focus = true } = {}) {
    clearTimeout(advanceTimer);
    current = index;
    panels.forEach((p, i) => {
      p.dataset.pos = i < index ? 'before' : i > index ? 'after' : 'active';
      p.inert = i !== index;
    });

    const done = index === RESULTS;
    nav.hidden = done;
    back.disabled = index === 0;
    next.textContent = index === RESULTS - 1 ? 'See results' : 'Continue';
    $('#keys').textContent = KEYS[names[index]] || '';
    progress.style.setProperty('--p', index / RESULTS);
    progress.setAttribute('aria-valuenow', index);
    fitStage();
    if (done) scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });

    if (focus) {
      const target = $('#r-title, [role="radio"][tabindex="0"], .fields:not([hidden]) input, .field input, .slider', panels[index]);
      target?.focus({ preventScroll: true });
    }
  }

  function setError(message, input) {
    const panel = panels[current];
    const el = $('.error', panel);
    $$('input', panel).forEach((i) => i.removeAttribute('aria-invalid'));
    if (el) el.textContent = message;
    if (!message) return;
    const shaken = $('.choices, .field-lg', panel) || input?.closest('.measure');
    if (shaken) {
      shaken.classList.remove('shake');
      void shaken.offsetWidth; // restart the animation
      shaken.classList.add('shake');
    }
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      input.focus({ preventScroll: true });
    }
  }

  // Returns [message, input] when the step is not answered properly.
  const validators = {
    goal: () => !state.goal && ['Pick a goal to continue.'],
    sex: () => !state.sex && ['Pick one to continue.'],
    age: () => {
      const a = state.age;
      if (a === null) return ['Enter your age to continue.', ageInput];
      if (a < 18) return ['This equation is for adults, so age needs to be 18 or over.', ageInput];
      if (a > 100) return ['Enter an age between 18 and 100.', ageInput];
    },
    body: () => {
      const metric = units.height === 'cm';
      const h = state.heightCm;
      const w = state.weightKg;
      if (h === null) return ['Enter your height.', metric ? cmInput : ftInput];
      if (!metric && (parse(inInput.value) ?? 0) >= 12) return ['Inches should be less than 12.', inInput];
      if (h < 120 || h > 230) return [metric ? 'Enter a height between 120 and 230 cm.' : 'Enter a height between 4 ft and 7 ft 6 in.', metric ? cmInput : ftInput];
      if (w === null) return ['Enter your weight.', weightInput];
      if (w < 30 || w > 300) return [units.weight === 'kg' ? 'Enter a weight between 30 and 300 kg.' : 'Enter a weight between 67 and 661 lbs.', weightInput];
    },
  };

  function goNext() {
    if (current >= RESULTS) return;
    const problem = validators[names[current]]?.();
    if (problem) return setError(...problem);
    setError('');
    if (current === RESULTS - 1) renderResults();
    show(current + 1);
  }

  function goBack() {
    if (current === 0) return;
    setError('');
    show(current - 1);
  }

  /* ---------- Choice steps ---------- */

  function select(group, value) {
    state[group.dataset.field] = value;
    const radios = $$('[role="radio"]', group);
    radios.forEach((r, i) => {
      const on = r.dataset.value === value;
      r.setAttribute('aria-checked', on);
      r.tabIndex = on || (!value && i === 0) ? 0 : -1;
    });
  }

  function choose(radio) {
    select(radio.closest('.choices'), radio.dataset.value);
    setError('');
    clearTimeout(advanceTimer);
    advanceTimer = setTimeout(goNext, 320); // let the selection register first
  }

  $$('.choices').forEach((group) => {
    select(group, null);
    group.addEventListener('click', (e) => {
      const radio = e.target.closest('[role="radio"]');
      if (radio) choose(radio);
    });
  });

  /* ---------- Number steps ---------- */

  const ageInput = $('#age');
  const cmInput = $('#cm');
  const ftInput = $('#ft');
  const inInput = $('#in');
  const weightInput = $('#weight');
  const LB = 0.45359237;

  const parse = (text) => {
    const n = parseFloat(text);
    return Number.isFinite(n) ? n : null;
  };
  const tidy = (n) => String(Math.round(n * 10) / 10);

  function sanitize(input) {
    const decimal = input.inputMode === 'decimal';
    let v = input.value.replace(/,/g, '.').replace(decimal ? /[^\d.]/g : /\D/g, '');
    const dot = v.indexOf('.');
    if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '');
    if (v !== input.value) input.value = v;
  }

  function readHeight() {
    if (units.height === 'cm') {
      state.heightCm = parse(cmInput.value);
    } else {
      const ft = parse(ftInput.value);
      state.heightCm = ft === null ? null : (ft * 12 + (parse(inInput.value) ?? 0)) * 2.54;
    }
  }

  function readWeight() {
    const w = parse(weightInput.value);
    state.weightKg = w === null ? null : units.weight === 'kg' ? w : w * LB;
  }

  function renderBody() {
    const { heightCm: h, weightKg: w } = state;
    const inches = h === null ? null : Math.round((h / 2.54) * 10) / 10;
    cmInput.value = h === null ? '' : tidy(h);
    ftInput.value = h === null ? '' : Math.floor(inches / 12);
    inInput.value = h === null ? '' : tidy(inches % 12);
    weightInput.value = w === null ? '' : tidy(units.weight === 'kg' ? w : w / LB);
    weightInput.placeholder = units.weight === 'kg' ? '70' : '155';
    $('#weight-unit').textContent = units.weight;
    $('#height-metric').hidden = units.height !== 'cm';
    $('#height-imperial').hidden = units.height !== 'ft';
    $$('.toggle').forEach((t) => $$('button', t).forEach((b) => {
      b.setAttribute('aria-pressed', units[t.dataset.unit] === b.dataset.value);
    }));
  }

  const readers = new Map([
    [ageInput, () => { state.age = parse(ageInput.value); }],
    [cmInput, readHeight], [ftInput, readHeight], [inInput, readHeight],
    [weightInput, readWeight],
  ]);
  readers.forEach((read, input) => input.addEventListener('input', () => {
    sanitize(input);
    read();
    setError('');
  }));

  $$('.toggle').forEach((toggle) => toggle.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    units[toggle.dataset.unit] = button.dataset.value;
    setError('');
    renderBody();
  }));

  // Up/Down arrows nudge a number; an empty field starts from its placeholder.
  function nudge(input, delta) {
    if (input === ftInput || input === inInput) {
      const cm = state.heightCm ?? 67 * 2.54;
      const jump = input === ftInput ? 12 : 1;
      state.heightCm = clamp(cm + (state.heightCm === null ? 0 : delta * jump * 2.54), 122, 229);
      renderBody();
    } else {
      const now = parse(input.value);
      const [lo, hi] = input === ageInput ? [18, 100] : input === cmInput ? [120, 230] : units.weight === 'kg' ? [30, 300] : [67, 661];
      input.value = tidy(now === null ? Number(input.placeholder) : clamp(now + delta, lo, hi));
      readers.get(input)();
    }
    setError('');
  }

  /* ---------- Step slider ---------- */

  const slider = $('#steps');
  const stepsLabel = $('#steps-label');

  function renderSteps() {
    state.steps = Number(slider.value);
    const { label, desc } = activityFor(state.steps);
    const count = fmt(state.steps) + (state.steps === 20000 ? '+' : '');
    slider.style.setProperty('--fill', state.steps / 20000);
    slider.setAttribute('aria-valuetext', `${count} steps, ${label}`);
    $('#steps-num').textContent = count;
    if (stepsLabel.textContent !== label) {
      stepsLabel.textContent = label;
      stepsLabel.classList.remove('pop');
      void stepsLabel.offsetWidth;
      stepsLabel.classList.add('pop');
    }
    $('#steps-desc').textContent = desc;
  }
  slider.addEventListener('input', renderSteps);

  /* ---------- Results ---------- */

  let countFrame = 0;

  // items: [element, finalValue][]
  function countUp(items, duration = 1600) {
    cancelAnimationFrame(countFrame);
    const paint = (t) => items.forEach(([el, to]) => { el.textContent = fmt(to * t); });
    if (reduceMotion.matches) return paint(1);
    paint(0);
    let start;
    const tick = (now) => {
      start ??= now;
      const t = clamp((now - start) / duration, 0, 1);
      paint(1 - (1 - t) ** 4);
      if (t < 1) countFrame = requestAnimationFrame(tick);
    };
    countFrame = requestAnimationFrame(tick);
  }

  function renderResults() {
    const r = calculate(state);
    const diff = Math.abs(Math.round(r.tdee) - r.target);
    $('#r-summary').textContent =
      diff === 0 ? 'Enough to hold your current weight.'
      : r.plan === 'lose' ? `${fmt(diff)} kcal below maintenance, for steady fat loss.`
      : `${fmt(diff)} kcal above maintenance, to fuel muscle growth.`;
    $('#r-target-sr').textContent = fmt(r.target);
    $('#r-bmr').textContent = fmt(r.bmr);
    $('#r-tdee').textContent = fmt(r.tdee);
    $('#r-caution').textContent = r.caution;
    $('#r-caution').hidden = !r.caution;

    const { protein, carbs } = r.macros;
    const share = {
      protein: Math.round((protein * 400) / r.target),
      carbs: Math.round((carbs * 400) / r.target),
    };
    share.fats = 100 - share.protein - share.carbs;

    const counters = [[$('#r-target'), r.target]];
    $$('[data-macro]').forEach((tile) => {
      const key = tile.dataset.macro;
      const grams = r.macros[key];
      counters.push([$('.grams [aria-hidden]', tile), grams]);
      $('.grams .sr-only', tile).textContent = grams;
      $('.tile-note', tile).textContent = `${share[key]}% of calories`;
      const bar = $('.meter i', tile);
      bar.style.setProperty('--v', 0);
      void bar.offsetWidth;
      bar.style.setProperty('--v', share[key]);
    });
    countUp(counters);
  }

  function restart() {
    cancelAnimationFrame(countFrame);
    state = initial();
    $$('.choices').forEach((g) => select(g, null));
    ageInput.value = '';
    slider.value = state.steps;
    renderSteps();
    renderBody();
    show(0);
  }

  /* ---------- Events ---------- */

  next.addEventListener('click', goNext);
  back.addEventListener('click', goBack);
  $('#edit').addEventListener('click', goBack);
  $('#restart').addEventListener('click', restart);

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || current === RESULTS) return;
    const el = e.target;
    const group = $('.choices', panels[current]);
    const inText = el.matches?.('input[type="text"]');

    if (e.key === 'Enter') {
      if (e.repeat) return e.preventDefault();
      const radio = el.closest?.('[role="radio"]');
      if (!radio && el.closest?.('button')) return; // real buttons act natively
      e.preventDefault();
      if (e.shiftKey) return goBack();
      if (radio) select(group, radio.dataset.value);
      return goNext();
    }

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const down = e.key === 'ArrowDown';
      if (group) {
        e.preventDefault();
        clearTimeout(advanceTimer);
        const radios = $$('[role="radio"]', group);
        const at = radios.findIndex((r) => r.getAttribute('aria-checked') === 'true');
        const to = at < 0 ? (down ? 0 : radios.length - 1) : (at + (down ? 1 : -1) + radios.length) % radios.length;
        select(group, radios[to].dataset.value);
        setError('');
        radios[to].focus({ preventScroll: true });
      } else if (inText) {
        e.preventDefault();
        nudge(el, down ? -1 : 1);
      }
      return;
    }

    // Left/Right move between questions unless a field or the slider needs them.
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !el.matches?.('input')) {
      e.preventDefault();
      return e.key === 'ArrowLeft' ? goBack() : goNext();
    }

    if (group && /^[1-9]$/.test(e.key) && !e.repeat) {
      const radio = $$('[role="radio"]', group)[e.key - 1];
      if (radio) choose(radio);
    }
  });

  /* ---------- Cursor spotlight ---------- */

  const spotlight = $('#spotlight');
  const glow = { x: innerWidth / 2, y: innerHeight * 0.35 };
  const aim = { ...glow };
  let glowFrame = 0;
  let glowTime = 0;

  function moveGlow(now) {
    // Time-based easing, so it feels the same at 60 and 144 Hz.
    const dt = glowTime ? Math.min(now - glowTime, 50) : 16;
    glowTime = now;
    const k = reduceMotion.matches ? 1 : 1 - Math.exp(-dt / 110);
    glow.x += (aim.x - glow.x) * k;
    glow.y += (aim.y - glow.y) * k;
    spotlight.style.setProperty('--mx', `${glow.x.toFixed(1)}px`);
    spotlight.style.setProperty('--my', `${glow.y.toFixed(1)}px`);
    const settled = Math.hypot(aim.x - glow.x, aim.y - glow.y) < 0.2;
    glowFrame = settled ? 0 : requestAnimationFrame(moveGlow);
    if (settled) glowTime = 0;
  }

  addEventListener('pointermove', (e) => {
    aim.x = e.clientX;
    aim.y = e.clientY;
    glowFrame ||= requestAnimationFrame(moveGlow);
  }, { passive: true });

  /* ---------- Start ---------- */

  slider.value = state.steps; // browsers may restore old form values on reload
  ageInput.value = '';
  renderSteps();
  renderBody();
  show(0, { focus: false });
  const resize = new ResizeObserver(fitStage);
  panels.forEach((p) => resize.observe(p));
})();
