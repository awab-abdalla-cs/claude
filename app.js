(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Calculation ---------- */

  const GOALS = {
    lose:     { protein: 2.0 },
    maintain: { protein: 1.6, factor: 1.0 },
    gain:     { protein: 1.8, factor: 1.1 },
  };
  const PACES = { slow: 0.9, default: 0.8, fast: 0.7 };
  const MIN_KCAL = { female: 1200, male: 1500 };
  const ADULT = 18; // below this, weight loss shows maintenance instead of a deficit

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

  // Lifting averages about 5 METs with rests. One of those is resting energy,
  // which BMR already covers, leaving 4 kcal per kg per hour.
  const liftingKcal = (hours, weightKg) => (hours * 4 * weightKg) / 7;

  // Katch-McArdle when body fat is known, otherwise Mifflin-St Jeor.
  function restingKcal({ sex, age, heightCm, weightKg, bodyFat }) {
    if (bodyFat !== null) return 370 + 21.6 * weightKg * (1 - bodyFat / 100);
    return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
  }

  // Protein scales with body weight, capped at the weight for BMI 30 and at
  // 40% of calories. Fats take 27%, and carbs fill the rest.
  function macrosFor(kcal, plan, weightKg, m2) {
    const proteinKg = Math.min(weightKg, 30 * m2);
    const protein = Math.round(Math.min(proteinKg * GOALS[plan].protein, (kcal * 0.4) / 4));
    const fats = Math.round((kcal * 0.27) / 9);
    const carbs = Math.round((kcal - protein * 4 - fats * 9) / 4);
    return { protein, carbs, fats };
  }

  // Returns one target, or one per pace when the plan is weight loss.
  function calculate(answers) {
    const { goal, sex, age, heightCm, weightKg, steps, liftHours } = answers;
    const bmr = restingKcal(answers);
    const lifting = liftingKcal(liftHours, weightKg);
    const tdee = bmr * activityFactor(steps) + lifting;
    const m2 = (heightCm / 100) ** 2;

    let caution = '';
    let plan = goal;
    if (goal === 'lose' && age < ADULT) {
      plan = 'maintain';
      caution = 'You’re still growing, so this shows maintenance instead of a deficit. If you’d like to change your weight, a doctor or dietitian can help you do it safely.';
    } else if (goal === 'lose' && weightKg / m2 < 18.5) {
      plan = 'maintain';
      caution = 'Your weight is already below the healthy range for your height, so this shows maintenance instead of a deficit. A doctor or dietitian can help you set a goal.';
    }

    const targets = {};
    const add = (name, kcal) => {
      const rounded = Math.round(kcal);
      targets[name] = { kcal: rounded, macros: macrosFor(rounded, plan, weightKg, m2) };
    };
    if (plan === 'lose') {
      const floor = Math.min(MIN_KCAL[sex], tdee);
      const held = Object.keys(PACES).filter((pace) => tdee * PACES[pace] < floor);
      Object.keys(PACES).forEach((pace) => add(pace, Math.max(tdee * PACES[pace], floor)));
      if (held.length) {
        const list = new Intl.ListFormat('en').format(held.map((p) => p[0].toUpperCase() + p.slice(1)));
        caution = `${list} would drop below ${fmt(MIN_KCAL[sex])} kcal, so ${held.length > 1 ? 'they’re' : 'it’s'} held higher. Eating less than that is best done with medical guidance.`;
      }
    } else {
      add('default', tdee * GOALS[plan].factor);
    }
    return { bmr, tdee, lifting, plan, caution, targets };
  }

  /* ---------- State ---------- */

  // Height and weight are stored in metric. Toggling units only changes the
  // display, so switching back and forth never drifts.
  const initial = () => ({ goal: null, sex: null, age: null, heightCm: null, weightKg: null, steps: 7500, liftHours: 0, bodyFat: null, bodyFatSkipped: false, pace: 'default' });
  let state = initial();
  const units = { height: 'cm', weight: 'kg' };

  const panels = $$('.panel');
  const names = panels.map((p) => p.dataset.step);
  const RESULTS = names.indexOf('results');
  let current = 0;
  let returnTo = null; // where Continue leads after jumping back from the summary
  let hovered = null;  // goal card under the pointer
  const done = new Set();

  const stage = $('#stage');
  const nav = $('#nav');
  const back = $('#back');
  const next = $('#next');
  const progress = $('#progress');

  /* ---------- Navigation ---------- */

  // Refreshes everything that depends on the current step and answers.
  function sync() {
    const name = names[current];
    // Choice steps need an answer before Continue is available.
    const group = $('.choices', panels[current]);
    next.disabled = Boolean(group) && !state[group.dataset.field];
    const themes = { goal: hovered || state.goal || 'start', results: state.goal };
    document.documentElement.dataset.theme = themes[name] || name;
    renderSummary();
  }

  /* ---------- Summary ---------- */

  const summary = $('#summary');
  const summaryToggle = $('#summary-toggle');

  function heightText() {
    if (units.height === 'cm') return `${tidy(state.heightCm)} cm`;
    const inches = Math.round(state.heightCm / 2.54);
    return `${Math.floor(inches / 12)}′${inches % 12}″`;
  }
  const weightText = () => `${tidy(units.weight === 'kg' ? state.weightKg : state.weightKg / LB)} ${units.weight}`;
  const liftText = () => (state.liftHours ? `${state.liftHours}${state.liftHours === 10 ? '+' : ''} h / week` : 'None');

  const SUMMARY = {
    goal: ['Goal', () => ({ lose: 'Lose weight', maintain: 'Maintain', gain: 'Gain muscle' })[state.goal]],
    sex: ['Sex', () => (state.sex === 'male' ? 'Male' : 'Female')],
    age: ['Age', () => `${state.age} years`],
    body: ['Height and weight', () => `${heightText()} · ${weightText()}`],
    steps: ['Daily steps', () => fmt(state.steps) + (state.steps === 20000 ? '+' : '')],
    lifting: ['Lifting', liftText],
    bodyfat: ['Body fat', () => (state.bodyFat === null ? 'Skipped' : `${state.bodyFat}%`)],
  };

  // Items are built once and toggled, so focus and animations survive updates.
  const summaryItems = Object.entries(SUMMARY).map(([name, [label, text]], index) => {
    const li = document.createElement('li');
    li.hidden = true;
    li.innerHTML = `<button type="button" class="summary-item"><small>${label}</small><b></b></button>`;
    const button = li.firstChild;
    button.addEventListener('click', () => jumpTo(index));
    $('#summary-list').append(li);
    return { name, li, button, value: $('b', li), text };
  });

  function renderSummary() {
    let count = 0;
    summaryItems.forEach(({ name, li, button, value, text }, i) => {
      const shown = (done.has(name) || i === current) && !validators[name]?.();
      li.hidden = !shown;
      if (!shown) return;
      count++;
      const now = text();
      if (value.textContent !== now) value.textContent = now;
      button.dataset.theme = name === 'goal' ? state.goal : name;
      button.setAttribute('aria-current', i === current ? 'step' : 'false');
    });
    $('#summary-empty').hidden = count > 0;
    $('#summary-count').textContent = `${count} / ${RESULTS}`;
  }

  function toggleSummary(open) {
    summary.classList.toggle('open', open);
    summaryToggle.setAttribute('aria-expanded', open);
  }

  function jumpTo(index) {
    toggleSummary(false);
    if (index === current) return;
    setError('');
    const from = Math.max(current, returnTo ?? 0);
    returnTo = index < from ? from : null;
    show(index);
  }

  function fitStage() {
    stage.style.height = `${panels[current].offsetHeight}px`;
  }

  function show(index, { focus = true } = {}) {
    current = index;
    hovered = null;
    panels.forEach((p, i) => {
      p.dataset.pos = i < index ? 'before' : i > index ? 'after' : 'active';
      p.inert = i !== index;
    });

    const done = index === RESULTS;
    nav.hidden = done;
    back.disabled = index === 0;
    next.textContent = (returnTo ?? index + 1) === RESULTS ? 'See results' : 'Continue';
    if (names[index] === 'lifting') renderLifting(); // its estimate uses body weight
    sync();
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
      if (a < 13) return ['Age needs to be 13 or over.', ageInput];
      if (a > 100) return ['Enter an age between 13 and 100.', ageInput];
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
    bodyfat: () => {
      const f = state.bodyFat;
      if (f === null) return state.bodyFatSkipped ? undefined : ['Enter a percentage, or skip this step.', bodyFatInput];
      if (f < 3 || f > 60) return ['Enter a percentage between 3 and 60, or skip this step.', bodyFatInput];
    },
  };

  function goNext() {
    if (current >= RESULTS) return;
    const problem = validators[names[current]]?.();
    if (problem) return setError(...problem);
    setError('');
    done.add(names[current]);
    const to = returnTo ?? current + 1;
    returnTo = null;
    if (to === RESULTS) {
      // An earlier answer may have been cleared since it was given.
      const broken = names.findIndex((name) => validators[name]?.());
      if (broken >= 0) {
        show(broken);
        return setError(...validators[names[broken]]());
      }
      renderResults();
    }
    show(to);
  }

  function goBack() {
    if (current === 0) return;
    setError('');
    returnTo = null;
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
    sync();
  }

  function choose(radio) {
    select(radio.closest('.choices'), radio.dataset.value);
    setError('');
    radio.focus({ preventScroll: true }); // so Enter acts on the selected card
    if (current === RESULTS) renderTarget();
  }

  $$('.choices').forEach((group) => {
    select(group, state[group.dataset.field]);
    group.addEventListener('click', (e) => {
      const radio = e.target.closest('[role="radio"]');
      if (radio) choose(radio);
    });
  });

  // Hovering a goal previews its colours.
  const goalGroup = $('[data-field="goal"]');
  goalGroup.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    hovered = e.target.closest('.choice')?.dataset.value ?? null;
    sync();
  });
  goalGroup.addEventListener('pointerleave', () => {
    hovered = null;
    sync();
  });

  /* ---------- Number steps ---------- */

  const ageInput = $('#age');
  const cmInput = $('#cm');
  const ftInput = $('#ft');
  const inInput = $('#in');
  const weightInput = $('#weight');
  const bodyFatInput = $('#bodyfat');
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
    [bodyFatInput, () => { state.bodyFat = parse(bodyFatInput.value); state.bodyFatSkipped = false; }],
  ]);
  readers.forEach((read, input) => input.addEventListener('input', () => {
    sanitize(input);
    read();
    setError('');
    sync();
  }));

  $$('.toggle').forEach((toggle) => toggle.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    units[toggle.dataset.unit] = button.dataset.value;
    setError('');
    renderBody();
    sync();
  }));

  $('#skip').addEventListener('click', () => {
    state.bodyFat = null;
    state.bodyFatSkipped = true;
    bodyFatInput.value = '';
    goNext();
  });

  // Up/Down arrows nudge a number; an empty field starts from its placeholder.
  function nudge(input, delta) {
    if (input === ftInput || input === inInput) {
      const cm = state.heightCm ?? 67 * 2.54;
      const jump = input === ftInput ? 12 : 1;
      state.heightCm = clamp(cm + (state.heightCm === null ? 0 : delta * jump * 2.54), 122, 229);
      renderBody();
    } else {
      const now = parse(input.value);
      const [lo, hi] = input === ageInput ? [13, 100] : input === bodyFatInput ? [3, 60] : input === cmInput ? [120, 230] : units.weight === 'kg' ? [30, 300] : [67, 661];
      input.value = tidy(now === null ? Number(input.placeholder) : clamp(now + delta, lo, hi));
      readers.get(input)();
    }
    setError('');
    sync();
  }

  /* ---------- Sliders ---------- */

  const slider = $('#steps');
  const liftSlider = $('#lifting');

  function setLabel(el, text) {
    if (el.textContent === text) return;
    el.textContent = text;
    el.classList.remove('pop');
    void el.offsetWidth; // restart the animation
    el.classList.add('pop');
  }

  function renderSteps() {
    state.steps = Number(slider.value);
    const { label, desc } = activityFor(state.steps);
    const count = fmt(state.steps) + (state.steps === 20000 ? '+' : '');
    slider.style.setProperty('--fill', state.steps / 20000);
    slider.setAttribute('aria-valuetext', `${count} steps, ${label}`);
    $('#steps-num').textContent = count;
    setLabel($('#steps-label'), label);
    $('#steps-desc').textContent = desc;
  }

  function renderLifting() {
    const hours = state.liftHours = Number(liftSlider.value);
    const label = hours === 0 ? 'No lifting' : hours < 3 ? 'Light' : hours < 6 ? 'Regular' : hours < 9 ? 'Serious' : 'High volume';
    const count = hours + (hours === 10 ? '+' : '');
    liftSlider.style.setProperty('--fill', hours / 10);
    liftSlider.setAttribute('aria-valuetext', `${count} hours, ${label}`);
    $('#lifting-num').textContent = count;
    setLabel($('#lifting-label'), label);
    $('#lifting-desc').textContent = hours && state.weightKg
      ? `Adds about ${fmt(liftingKcal(hours, state.weightKg))} kcal a day to what you burn.`
      : 'Nothing extra gets added to your daily burn.';
  }

  slider.addEventListener('input', () => { renderSteps(); sync(); });
  liftSlider.addEventListener('input', () => { renderLifting(); sync(); });

  /* ---------- Results ---------- */

  let countFrame = 0;

  // items: [element, finalValue, startValue = 0][]
  function countUp(items, duration = 1600) {
    cancelAnimationFrame(countFrame);
    const paint = (t) => items.forEach(([el, to, from = 0]) => { el.textContent = fmt(from + (to - from) * t); });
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

  let result = null;

  function renderResults() {
    result = calculate(state);
    const { bmr, tdee, lifting, plan, caution, targets } = result;
    const losing = plan === 'lose';
    $('#targets').hidden = !losing;
    $('#r-single').hidden = losing;
    $('#r-summary').textContent = {
      lose: 'Pick a pace. Your macros update to match.',
      maintain: 'Enough to hold your current weight.',
      gain: `${fmt(targets.default.kcal - Math.round(tdee))} kcal above maintenance, to fuel muscle growth.`,
    }[plan];

    if (losing) {
      $$('.target').forEach((card) => {
        const { kcal } = targets[card.dataset.value];
        const kg = ((tdee - kcal) * 7) / 7700; // about 7,700 kcal per kg of fat
        const rate = units.weight === 'kg' ? kg : kg / LB;
        $('.target-kcal', card).textContent = fmt(kcal);
        $('.target-rate', card).textContent = rate < 0.05 ? 'Holds steady' : `−${rate.toFixed(rate < 0.1 ? 2 : 1)} ${units.weight === 'kg' ? 'kg' : 'lb'} / week`;
      });
    }

    $('#r-bmr').textContent = fmt(bmr);
    $('#r-tdee').textContent = fmt(tdee);
    $('#r-formula').textContent = state.bodyFat === null ? 'Mifflin-St Jeor' : 'Katch-McArdle, from lean mass';
    $('#r-lifting').textContent = lifting ? `Includes ${fmt(lifting)} from lifting` : 'Resting plus daily movement';
    $('#r-caution').textContent = caution;
    $('#r-caution').hidden = !caution;
    renderTarget(true);
  }

  // Shows the macros for the chosen pace, counting from the numbers on screen.
  function renderTarget(fresh = false) {
    const { kcal, macros } = result.targets[state.pace] ?? result.targets.default;
    const { protein, carbs, fats } = macros;
    const share = { protein: Math.round((protein * 400) / kcal), carbs: Math.round((carbs * 400) / kcal) };
    share.fats = 100 - share.protein - share.carbs;
    const shown = (el) => (fresh ? 0 : Number(el.textContent.replace(/\D/g, '')));

    $('#r-target-sr').textContent = fmt(kcal);
    const counters = [[$('#r-target'), kcal, shown($('#r-target'))]];
    $$('[data-macro]').forEach((tile) => {
      const key = tile.dataset.macro;
      const number = $('.grams [aria-hidden]', tile);
      counters.push([number, macros[key], shown(number)]);
      $('.grams .sr-only', tile).textContent = macros[key];
      $('.tile-note', tile).textContent = `${share[key]}% of calories`;
      const bar = $('.meter i', tile);
      if (fresh) {
        bar.style.setProperty('--v', 0);
        void bar.offsetWidth;
      }
      bar.style.setProperty('--v', share[key]);
    });
    $('#r-live').textContent = fresh ? '' : `${fmt(kcal)} kcal: ${protein} g protein, ${carbs} g carbs, ${fats} g fats`;
    countUp(counters, fresh ? 1600 : 500);
  }

  function resetInputs() {
    ageInput.value = '';
    bodyFatInput.value = '';
    slider.value = state.steps;
    liftSlider.value = state.liftHours;
    renderSteps();
    renderLifting();
    renderBody();
  }

  function restart() {
    cancelAnimationFrame(countFrame);
    state = initial();
    $$('.choices').forEach((g) => select(g, state[g.dataset.field]));
    done.clear();
    returnTo = null;
    resetInputs();
    show(0);
  }

  /* ---------- Events ---------- */

  next.addEventListener('click', goNext);
  back.addEventListener('click', goBack);
  $('#edit').addEventListener('click', goBack);
  $('#restart').addEventListener('click', restart);
  summaryToggle.addEventListener('click', () => toggleSummary(!summary.classList.contains('open')));
  document.addEventListener('click', (e) => { if (!summary.contains(e.target)) toggleSummary(false); });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const el = e.target;
    if (e.key === 'Escape' && summary.classList.contains('open')) {
      toggleSummary(false);
      return summaryToggle.focus();
    }
    // The summary and the results use keys natively, except inside the pace cards.
    if (summary.contains(el) || (current === RESULTS && !(el.closest?.('.targets') && e.key.startsWith('Arrow')))) return;
    const group = $('.choices', panels[current]);
    const inText = el.matches?.('input[type="text"]');

    if (e.key === 'Enter') {
      if (e.repeat) return e.preventDefault();
      const radio = el.closest?.('[role="radio"]');
      if (!radio && el.closest?.('button')) return; // real buttons act natively
      e.preventDefault();
      if (e.shiftKey) return goBack();
      if (radio && radio.getAttribute('aria-checked') !== 'true') return choose(radio);
      return goNext();
    }

    if (e.key.startsWith('Arrow')) {
      const down = e.key === 'ArrowDown' || (group && e.key === 'ArrowRight');
      if (group) {
        e.preventDefault();
        const radios = $$('[role="radio"]', group);
        const at = radios.findIndex((r) => r.getAttribute('aria-checked') === 'true');
        const to = at < 0 ? (down ? 0 : radios.length - 1) : (at + (down ? 1 : -1) + radios.length) % radios.length;
        choose(radios[to]);
      } else if (inText && (down || e.key === 'ArrowUp')) {
        e.preventDefault();
        nudge(el, down ? -1 : 1);
      }
      return;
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

  resetInputs(); // browsers may restore old form values on reload
  show(0, { focus: false });
  const resize = new ResizeObserver(fitStage);
  panels.forEach((p) => resize.observe(p));
})();
