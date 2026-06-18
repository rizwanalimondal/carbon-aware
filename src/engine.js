/**
 * engine.js
 * Pure, side-effect-free carbon footprint logic.
 *
 * All emission factors are kgCO2e per unit and are sourced from publicly
 * documented references (see README "Data & Assumptions"). The engine takes
 * plain user-context objects and returns structured results: per-category
 * breakdowns, a total, a comparison against a regional baseline, and a ranked
 * list of personalised actions with estimated savings.
 *
 * Keeping this layer free of DOM or storage code makes it fully unit-testable
 * and reusable across a web UI, CLI, or API.
 */

// --- Emission factors (kgCO2e per unit) ---------------------------------
// Documented in README. Conservative mid-range public values.
export const FACTORS = Object.freeze({
  // Transport (per km)
  car_petrol_km: 0.192,
  car_diesel_km: 0.171,
  car_electric_km: 0.053, // grid-dependent; uses a mixed-grid mid value
  bus_km: 0.103,
  rail_km: 0.041,
  flight_short_km: 0.158, // < 1500 km, per passenger-km
  flight_long_km: 0.195, // long-haul per passenger-km

  // Home energy
  electricity_kwh: 0.42, // mixed grid average
  natural_gas_kwh: 0.184,

  // Diet (per day, whole-diet proxy values)
  diet_meat_heavy_day: 7.19,
  diet_meat_medium_day: 5.63,
  diet_pescatarian_day: 3.91,
  diet_vegetarian_day: 3.81,
  diet_vegan_day: 2.89,

  // Waste (per kg)
  waste_landfill_kg: 0.586,
  waste_recycled_kg: 0.021,
});

// Regional annual per-capita baselines (tonnes CO2e -> kg) for comparison.
export const BASELINES_KG = Object.freeze({
  global: 4790,
  india: 1900,
  eu: 6200,
  us: 14700,
});

const DAYS_PER_YEAR = 365;
const WEEKS_PER_YEAR = 52;

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Annual transport emissions (kg). Distances are weekly km by mode.
 */
export function transportEmissions(ctx = {}) {
  const t = ctx.transport || {};
  const weekly =
    num(t.carPetrolKm) * FACTORS.car_petrol_km +
    num(t.carDieselKm) * FACTORS.car_diesel_km +
    num(t.carElectricKm) * FACTORS.car_electric_km +
    num(t.busKm) * FACTORS.bus_km +
    num(t.railKm) * FACTORS.rail_km;

  // Flights are entered as total km per year, not weekly.
  const flights =
    num(t.flightShortKm) * FACTORS.flight_short_km +
    num(t.flightLongKm) * FACTORS.flight_long_km;

  return weekly * WEEKS_PER_YEAR + flights;
}

/**
 * Annual home-energy emissions (kg). Inputs are monthly kWh.
 */
export function energyEmissions(ctx = {}) {
  const e = ctx.energy || {};
  const monthly =
    num(e.electricityKwh) * FACTORS.electricity_kwh +
    num(e.gasKwh) * FACTORS.natural_gas_kwh;

  // Renewable share offsets electricity only.
  const renewableShare = Math.min(Math.max(num(e.renewableShare) / 100, 0), 1);
  const offset = num(e.electricityKwh) * FACTORS.electricity_kwh * renewableShare;

  return (monthly - offset) * 12;
}

/**
 * Annual diet emissions (kg) based on a dietary pattern key.
 */
export function dietEmissions(ctx = {}) {
  const pattern = (ctx.diet && ctx.diet.pattern) || 'meat_medium';
  const key = `diet_${pattern}_day`;
  const perDay = FACTORS[key] ?? FACTORS.diet_meat_medium_day;
  return perDay * DAYS_PER_YEAR;
}

/**
 * Annual waste emissions (kg). Inputs are kg per week.
 */
export function wasteEmissions(ctx = {}) {
  const w = ctx.waste || {};
  const landfill = num(w.landfillKg) * FACTORS.waste_landfill_kg;
  const recycled = num(w.recycledKg) * FACTORS.waste_recycled_kg;
  return (landfill + recycled) * WEEKS_PER_YEAR;
}

/**
 * Full breakdown plus total.
 */
export function calculateFootprint(ctx = {}) {
  const transport = transportEmissions(ctx);
  const energy = energyEmissions(ctx);
  const diet = dietEmissions(ctx);
  const waste = wasteEmissions(ctx);
  const total = transport + energy + diet + waste;

  return {
    categories: { transport, energy, diet, waste },
    total,
    totalTonnes: total / 1000,
  };
}

/**
 * Compare a total (kg) against a regional baseline.
 * Returns the baseline, a ratio, and a plain-language verdict.
 */
export function compareToBaseline(totalKg, region = 'global') {
  const baseline = BASELINES_KG[region] ?? BASELINES_KG.global;
  const ratio = baseline > 0 ? totalKg / baseline : 0;
  let verdict;
  if (ratio < 0.75) verdict = 'below';
  else if (ratio <= 1.1) verdict = 'around';
  else verdict = 'above';
  return { baseline, ratio, verdict, region };
}

/**
 * Personalised, ranked recommendations.
 *
 * The logic is context-driven: each rule inspects the user's data and only
 * fires when relevant, then estimates annual kg saved. Results are sorted by
 * impact so the highest-leverage action surfaces first.
 */
export function recommendActions(ctx = {}) {
  const fp = calculateFootprint(ctx);
  const recs = [];

  const t = ctx.transport || {};
  const e = ctx.energy || {};
  const diet = (ctx.diet && ctx.diet.pattern) || 'meat_medium';

  // Transport: shift a share of petrol/diesel car km to rail.
  const carKm = num(t.carPetrolKm) + num(t.carDieselKm);
  if (carKm > 50) {
    const shiftKm = carKm * 0.3; // shift 30% of weekly car km
    const before = shiftKm * FACTORS.car_petrol_km;
    const after = shiftKm * FACTORS.rail_km;
    const saving = (before - after) * WEEKS_PER_YEAR;
    recs.push({
      id: 'shift-to-rail',
      category: 'transport',
      title: 'Move 30% of car trips to rail or bus',
      detail:
        'Swapping a third of your weekly car distance for rail cuts emissions by roughly four-fifths on those journeys.',
      annualSavingKg: saving,
    });
  }

  // Flights: flag long-haul air travel.
  if (num(t.flightLongKm) > 2000) {
    const saving = num(t.flightLongKm) * 0.5 * FACTORS.flight_long_km;
    recs.push({
      id: 'reduce-longhaul',
      category: 'transport',
      title: 'Replace one long-haul flight with a closer trip',
      detail:
        'Long-haul flights are one of the densest sources of personal emissions. Halving them is a large single win.',
      annualSavingKg: saving,
    });
  }

  // Energy: increase renewable share to 100%.
  const renewableShare = num(e.renewableShare);
  if (num(e.electricityKwh) > 0 && renewableShare < 90) {
    const remaining = 1 - renewableShare / 100;
    const saving =
      num(e.electricityKwh) * FACTORS.electricity_kwh * remaining * 12;
    recs.push({
      id: 'green-tariff',
      category: 'energy',
      title: 'Switch to a certified renewable electricity tariff',
      detail:
        'A verified green tariff or rooftop solar can take your electricity emissions close to zero.',
      annualSavingKg: saving,
    });
  }

  // Diet: step down one tier toward plant-based.
  const dietLadder = [
    'meat_heavy',
    'meat_medium',
    'pescatarian',
    'vegetarian',
    'vegan',
  ];
  const idx = dietLadder.indexOf(diet);
  if (idx >= 0 && idx < dietLadder.length - 1) {
    const next = dietLadder[idx + 1];
    const before = FACTORS[`diet_${diet}_day`] * DAYS_PER_YEAR;
    const after = FACTORS[`diet_${next}_day`] * DAYS_PER_YEAR;
    const saving = before - after;
    if (saving > 0) {
      recs.push({
        id: 'diet-step',
        category: 'diet',
        title: `Shift toward a ${next.replace('_', '-')} diet`,
        detail:
          'Reducing the share of red meat and dairy in your week is one of the most reliable per-day reductions available.',
        annualSavingKg: saving,
      });
    }
  }

  // Waste: divert landfill to recycling/compost.
  const w = ctx.waste || {};
  if (num(w.landfillKg) > 2) {
    const divert = num(w.landfillKg) * 0.5;
    const before = divert * FACTORS.waste_landfill_kg;
    const after = divert * FACTORS.waste_recycled_kg;
    const saving = (before - after) * WEEKS_PER_YEAR;
    recs.push({
      id: 'divert-waste',
      category: 'waste',
      title: 'Recycle or compost half of your landfill waste',
      detail:
        'Keeping organic and recyclable material out of landfill avoids methane and disposal emissions.',
      annualSavingKg: saving,
    });
  }

  recs.sort((a, b) => b.annualSavingKg - a.annualSavingKg);

  // Apply actions sequentially against the running remainder so the displayed
  // savings always sum to exactly (current - projected). Each action's saving
  // is capped at what is left, which prevents overlapping rules (e.g. a diet
  // step and a green tariff that each priced off the original total) from
  // double-counting and pushing the projection out of sync with the cards.
  let remaining = fp.total;
  for (const rec of recs) {
    const applied = Math.min(rec.annualSavingKg, remaining);
    rec.annualSavingKg = applied;
    remaining -= applied;
  }

  const totalPotential = fp.total - remaining;
  return {
    recommendations: recs,
    totalPotentialSavingKg: totalPotential,
    currentTotalKg: fp.total,
    projectedTotalKg: remaining,
  };
}

/** Round helper for display, kept here so UI and tests agree. */
export function round(value, dp = 0) {
  const f = 10 ** dp;
  return Math.round((Number(value) || 0) * f) / f;
}
