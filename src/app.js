/**
 * app.js
 * UI controller. Reads the form into a context object, runs the pure engine,
 * and paints the gauge, breakdown and recommendations. Persists between visits.
 */

import {
  calculateFootprint,
  compareToBaseline,
  recommendActions,
  round,
} from './engine.js';
import { saveContext, loadContext, clearContext } from './storage.js';

const CATEGORY_META = {
  transport: { label: 'Transport', color: '#2f7d4f' },
  energy: { label: 'Home energy', color: '#c79a3a' },
  diet: { label: 'Diet', color: '#46a96b' },
  waste: { label: 'Waste', color: '#b65b3c' },
};

const VERDICT_TEXT = {
  below: 'Below the average where you live. Good place to be.',
  around: 'About average for where you live. There is still room to trim.',
  above: 'Above the average where you live. The actions below are where to start.',
};

const form = document.getElementById('footprint-form');
const gaugeFill = document.getElementById('gauge-fill');
const totalEl = document.getElementById('total-tonnes');
const gaugeDesc = document.getElementById('gauge-desc');
const breakdownEl = document.getElementById('breakdown');
const actionsEl = document.getElementById('actions');
const projectionEl = document.getElementById('projection');
const renewableOut = document.getElementById('renewable-out');

/** Turn the form's flat fields into the engine's nested context shape. */
function readContext() {
  const d = new FormData(form);
  const n = (k) => d.get(k);
  return {
    region: n('region'),
    transport: {
      carPetrolKm: n('carPetrolKm'),
      carDieselKm: n('carDieselKm'),
      carElectricKm: n('carElectricKm'),
      busKm: n('busKm'),
      railKm: n('railKm'),
      flightShortKm: n('flightShortKm'),
      flightLongKm: n('flightLongKm'),
    },
    energy: {
      electricityKwh: n('electricityKwh'),
      gasKwh: n('gasKwh'),
      renewableShare: n('renewableShare'),
    },
    diet: { pattern: n('dietPattern') },
    waste: { landfillKg: n('landfillKg'), recycledKg: n('recycledKg') },
  };
}

/** Apply a saved context back onto the form fields. */
function applyContext(ctx) {
  if (!ctx) return;
  const set = (name, val) => {
    const el = form.elements.namedItem(name);
    if (el != null && val != null) el.value = val;
  };
  set('region', ctx.region);
  const t = ctx.transport || {};
  set('carPetrolKm', t.carPetrolKm);
  set('carDieselKm', t.carDieselKm);
  set('carElectricKm', t.carElectricKm);
  set('busKm', t.busKm);
  set('railKm', t.railKm);
  set('flightShortKm', t.flightShortKm);
  set('flightLongKm', t.flightLongKm);
  const e = ctx.energy || {};
  set('electricityKwh', e.electricityKwh);
  set('gasKwh', e.gasKwh);
  set('renewableShare', e.renewableShare);
  set('dietPattern', ctx.diet && ctx.diet.pattern);
  const w = ctx.waste || {};
  set('landfillKg', w.landfillKg);
  set('recycledKg', w.recycledKg);
}

function renderGauge(total, comparison) {
  totalEl.textContent = round(total / 1000, 2).toFixed(2);
  // Fill is footprint as % of baseline, capped at 130% so the bar stays sane.
  const pct = Math.min((comparison.ratio || 0) * 100, 130);
  gaugeFill.style.setProperty('--pct', `${pct}%`);
  gaugeFill.dataset.state = comparison.verdict;
  const regionLabel = { global: 'the global average', india: 'India', eu: 'the EU', us: 'the US' }[comparison.region] || 'your region';
  gaugeDesc.textContent = `${VERDICT_TEXT[comparison.verdict]} Baseline for ${regionLabel} is ${round(comparison.baseline / 1000, 1)} tonnes.`;
}

function renderBreakdown(categories) {
  const entries = Object.entries(categories);
  const max = Math.max(...entries.map(([, v]) => v), 1);
  breakdownEl.innerHTML = '';
  for (const [key, val] of entries) {
    const meta = CATEGORY_META[key];
    const li = document.createElement('li');

    const label = document.createElement('span');
    label.className = 'breakdown__label';
    const dot = document.createElement('span');
    dot.className = 'breakdown__dot';
    dot.style.background = meta.color;
    label.append(dot, document.createTextNode(meta.label));

    const value = document.createElement('span');
    value.className = 'breakdown__val';
    value.textContent = `${round(val / 1000, 2).toFixed(2)} t`;

    const bar = document.createElement('div');
    bar.className = 'breakdown__bar';
    const fill = document.createElement('span');
    fill.style.width = `${(val / max) * 100}%`;
    fill.style.background = meta.color;
    bar.append(fill);

    li.append(label, value, bar);
    breakdownEl.append(li);
  }
}

function renderActions(result) {
  const { recommendations, totalPotentialSavingKg, projectedTotalKg } = result;
  actionsEl.innerHTML = '';

  if (!recommendations.length) {
    const li = document.createElement('li');
    li.className = 'actions__empty';
    li.textContent =
      'Your inputs are already lean across every category. Keep it up, and revisit if your habits change.';
    actionsEl.append(li);
    projectionEl.textContent = '';
    return;
  }

  projectionEl.textContent = `Acting on all of these could save about ${round(totalPotentialSavingKg / 1000, 2).toFixed(2)} tonnes a year, bringing you to roughly ${round(projectedTotalKg / 1000, 2).toFixed(2)} tonnes.`;

  for (const rec of recommendations) {
    const li = document.createElement('li');
    const title = document.createElement('span');
    title.className = 'action__title';
    title.textContent = rec.title;
    const detail = document.createElement('p');
    detail.className = 'action__detail';
    detail.textContent = rec.detail;
    const saving = document.createElement('span');
    saving.className = 'action__saving';
    saving.textContent = `saves ~${round(rec.annualSavingKg / 1000, 2).toFixed(2)} t / year`;
    li.append(title, detail, saving);
    actionsEl.append(li);
  }
}

let saveTimer = null;
function update() {
  const ctx = readContext();
  renewableOut.textContent = `${ctx.energy.renewableShare}%`;

  const fp = calculateFootprint(ctx);
  const comparison = compareToBaseline(fp.total, ctx.region);
  const actions = recommendActions(ctx);

  renderGauge(fp.total, comparison);
  renderBreakdown(fp.categories);
  renderActions(actions);

  // Debounced persistence so we are not writing on every keystroke.
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveContext(ctx), 400);
}

// --- Wire up -------------------------------------------------------------
form.addEventListener('input', update);
form.addEventListener('change', update);

document.getElementById('reset-btn').addEventListener('click', () => {
  form.reset();
  update();
});

document.getElementById('clear-btn').addEventListener('click', () => {
  clearContext();
  form.reset();
  update();
});

// Restore prior session, then paint.
applyContext(loadContext());
update();
