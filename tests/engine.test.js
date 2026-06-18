/**
 * engine.test.js
 * Unit tests for the carbon footprint engine.
 * Run with:  node --test
 * Zero external dependencies — uses Node's built-in test runner + assert.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  FACTORS,
  BASELINES_KG,
  transportEmissions,
  energyEmissions,
  dietEmissions,
  wasteEmissions,
  calculateFootprint,
  compareToBaseline,
  recommendActions,
  round,
} from '../src/engine.js';

const approx = (actual, expected, tol = 0.5) =>
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `expected ~${expected}, got ${actual}`
  );

// --- transport -----------------------------------------------------------
test('transport: petrol car km annualised correctly', () => {
  const ctx = { transport: { carPetrolKm: 100 } };
  const expected = 100 * FACTORS.car_petrol_km * 52;
  approx(transportEmissions(ctx), expected);
});

test('transport: flights are treated as yearly, not weekly', () => {
  const ctx = { transport: { flightLongKm: 1000 } };
  const expected = 1000 * FACTORS.flight_long_km; // no *52
  approx(transportEmissions(ctx), expected);
});

test('transport: empty context is zero', () => {
  assert.equal(transportEmissions({}), 0);
  assert.equal(transportEmissions(), 0);
});

test('transport: negative and garbage inputs are ignored', () => {
  const ctx = { transport: { carPetrolKm: -50, busKm: 'abc', railKm: null } };
  assert.equal(transportEmissions(ctx), 0);
});

// --- energy --------------------------------------------------------------
test('energy: electricity + gas annualised', () => {
  const ctx = { energy: { electricityKwh: 100, gasKwh: 100, renewableShare: 0 } };
  const expected =
    (100 * FACTORS.electricity_kwh + 100 * FACTORS.natural_gas_kwh) * 12;
  approx(energyEmissions(ctx), expected);
});

test('energy: 100% renewable zeroes electricity but not gas', () => {
  const ctx = { energy: { electricityKwh: 200, gasKwh: 50, renewableShare: 100 } };
  const expected = 50 * FACTORS.natural_gas_kwh * 12;
  approx(energyEmissions(ctx), expected);
});

test('energy: renewable share above 100 is clamped', () => {
  const a = energyEmissions({ energy: { electricityKwh: 100, renewableShare: 100 } });
  const b = energyEmissions({ energy: { electricityKwh: 100, renewableShare: 999 } });
  approx(a, b);
});

// --- diet ----------------------------------------------------------------
test('diet: vegan is lower than meat-heavy', () => {
  const vegan = dietEmissions({ diet: { pattern: 'vegan' } });
  const heavy = dietEmissions({ diet: { pattern: 'meat_heavy' } });
  assert.ok(vegan < heavy);
});

test('diet: unknown pattern falls back to meat_medium', () => {
  const unknown = dietEmissions({ diet: { pattern: 'nonsense' } });
  const fallback = dietEmissions({ diet: { pattern: 'meat_medium' } });
  assert.equal(unknown, fallback);
});

test('diet: missing diet defaults sensibly', () => {
  assert.ok(dietEmissions({}) > 0);
});

// --- waste ---------------------------------------------------------------
test('waste: landfill weighs more than recycling per kg', () => {
  const landfill = wasteEmissions({ waste: { landfillKg: 10 } });
  const recycled = wasteEmissions({ waste: { recycledKg: 10 } });
  assert.ok(landfill > recycled);
});

// --- total ---------------------------------------------------------------
test('calculateFootprint: total equals sum of categories', () => {
  const ctx = {
    transport: { carPetrolKm: 80 },
    energy: { electricityKwh: 200, gasKwh: 100, renewableShare: 10 },
    diet: { pattern: 'meat_medium' },
    waste: { landfillKg: 5, recycledKg: 2 },
  };
  const fp = calculateFootprint(ctx);
  const sum =
    fp.categories.transport +
    fp.categories.energy +
    fp.categories.diet +
    fp.categories.waste;
  approx(fp.total, sum, 0.001);
  approx(fp.totalTonnes, sum / 1000, 0.001);
});

test('calculateFootprint: handles completely empty input', () => {
  const fp = calculateFootprint({});
  assert.ok(fp.total > 0); // diet default keeps it non-zero
  assert.ok(Number.isFinite(fp.total));
});

// --- comparison ----------------------------------------------------------
test('compareToBaseline: below / around / above thresholds', () => {
  const base = BASELINES_KG.global;
  assert.equal(compareToBaseline(base * 0.5, 'global').verdict, 'below');
  assert.equal(compareToBaseline(base * 1.0, 'global').verdict, 'around');
  assert.equal(compareToBaseline(base * 1.5, 'global').verdict, 'above');
});

test('compareToBaseline: unknown region falls back to global', () => {
  const r = compareToBaseline(1000, 'atlantis');
  assert.equal(r.baseline, BASELINES_KG.global);
});

// --- recommendations -----------------------------------------------------
test('recommendActions: returns ranked, descending savings', () => {
  const ctx = {
    transport: { carPetrolKm: 300, flightLongKm: 6000 },
    energy: { electricityKwh: 400, renewableShare: 0 },
    diet: { pattern: 'meat_heavy' },
    waste: { landfillKg: 10 },
  };
  const { recommendations } = recommendActions(ctx);
  assert.ok(recommendations.length > 0);
  for (let i = 1; i < recommendations.length; i++) {
    assert.ok(
      recommendations[i - 1].annualSavingKg >= recommendations[i].annualSavingKg,
      'recommendations should be sorted by saving descending'
    );
  }
});

test('recommendActions: low-impact lifestyle yields few or no actions', () => {
  const ctx = {
    transport: { railKm: 10 },
    energy: { electricityKwh: 50, renewableShare: 100 },
    diet: { pattern: 'vegan' },
    waste: { landfillKg: 0, recycledKg: 5 },
  };
  const { recommendations } = recommendActions(ctx);
  assert.ok(recommendations.length <= 1);
});

test('recommendActions: projected total never goes negative', () => {
  const ctx = { diet: { pattern: 'vegan' } };
  const { projectedTotalKg } = recommendActions(ctx);
  assert.ok(projectedTotalKg >= 0);
});

test('recommendActions: summed savings equal current minus projected exactly', () => {
  const ctx = {
    transport: { carPetrolKm: 300, flightLongKm: 6000 },
    energy: { electricityKwh: 400, renewableShare: 0 },
    diet: { pattern: 'meat_heavy' },
    waste: { landfillKg: 10 },
  };
  const r = recommendActions(ctx);
  const summed = r.recommendations.reduce((s, x) => s + x.annualSavingKg, 0);
  // The headline projection must never contradict the sum of the cards.
  approx(summed, r.currentTotalKg - r.projectedTotalKg, 0.001);
  approx(r.totalPotentialSavingKg, summed, 0.001);
});

test('recommendActions: vegan diet does not suggest a further diet step', () => {
  const { recommendations } = recommendActions({ diet: { pattern: 'vegan' } });
  assert.ok(!recommendations.some((r) => r.id === 'diet-step'));
});

// --- utility -------------------------------------------------------------
test('round: respects decimal places', () => {
  assert.equal(round(1.2345, 2), 1.23);
  assert.equal(round(1.2355, 2), 1.24);
  assert.equal(round(10.6), 11);
});

test('round: handles non-numeric input', () => {
  assert.equal(round('abc'), 0);
  assert.equal(round(undefined), 0);
});
