# Carbon Aware

A personal carbon footprint platform that helps individuals **understand** where their
emissions come from, **track** them against a regional baseline, and **reduce** them through
a short list of personalised, ranked actions.

Built for **Challenge 3 — Carbon Footprint Awareness Platform.**

It runs entirely in the browser. There is no backend, no account, and no data ever leaves
the user's device.

---

## Chosen vertical

**Carbon Footprint Awareness Platform** — the everyday individual who wants a realistic
picture of their annual footprint without filling in a forty-question audit, and who wants
to know which one or two changes actually matter for *their* lifestyle rather than a generic
checklist.

The persona is deliberately broad: a person who knows roughly how far they drive, what their
electricity bill says, how they eat, and how much they throw away. From that, the platform
produces a defensible annual figure and a ranked plan.

---

## Approach and logic

The product is split into a **pure logic engine** and a **thin UI layer**. This separation is
the core design decision and it drives most of the quality, testability and security
properties below.

### 1. The engine (`src/engine.js`)

A set of pure, side-effect-free functions. Given a plain "user context" object, it returns:

- a per-category breakdown (transport, home energy, diet, waste)
- an annual total in kgCO₂e and tonnes
- a comparison against a per-capita regional baseline (`below` / `around` / `above`)
- a ranked list of personalised actions, each with an estimated annual saving

Each input is multiplied by a published **emission factor** (kgCO₂e per unit), summed by
category, then annualised. Weekly inputs are multiplied by 52, monthly energy by 12, daily
diet by 365, and flights are entered directly as annual km.

### 2. Context-driven recommendations

This is the "smart, dynamic assistant" requirement. The recommendation engine is a set of
rules that each **inspect the user's actual data and only fire when relevant**, then estimate
the kg saved by a concrete change:

| Rule | Fires when | Logic |
|------|-----------|-------|
| Move car trips to rail | Weekly car km > 50 | Shifts 30% of car distance to rail and prices the difference |
| Cut a long-haul flight | Long-haul km/yr > 2000 | Halves long-haul air travel |
| Green electricity tariff | Electricity used and renewable share < 90% | Removes remaining grid electricity emissions |
| Step down the diet ladder | Diet is not already vegan | Moves one tier toward plant-based and prices the per-day difference |
| Divert waste from landfill | Landfill > 2 kg/week | Recycles/composts half of landfill waste |

Results are **sorted by impact** so the highest-leverage action always surfaces first, and the
UI shows the combined projected total if every action is taken. A low-impact lifestyle (cycles,
green tariff, vegan, recycles) correctly produces few or no suggestions instead of inventing
busywork.

### 3. The UI layer (`src/app.js`, `index.html`, `styles.css`)

Reads the form into the engine's context shape, runs the engine on every input, and paints
three things: a **live budget gauge** that fills against the user's regional baseline, a
colour-coded category breakdown, and the ranked action cards. State is restored on the next
visit via a guarded `localStorage` wrapper.

---

## How the solution works

1. The user picks their region and fills in a handful of fields about transport, home energy,
   diet and waste. Sensible defaults are pre-filled so there is always something to react to.
2. On every keystroke the form is read into a context object and passed to the engine.
3. The gauge fills to show the footprint as a percentage of the regional baseline, turning
   green when comfortably below, gold when around, and clay when above.
4. The breakdown shows which category dominates.
5. The action list shows the few changes that would cut the most, each with an estimated
   annual saving and a combined projection.
6. Inputs are saved locally and restored next time. "Clear saved data" wipes them.

### Run it locally

```bash
# serve the static site (any static server works)
npm start                # python3 -m http.server 8080
# then open http://localhost:8080

# run the test suite (no dependencies to install)
npm test                 # node --test
```

There is **no build step**. The repo is plain ES modules and static files, which keeps it well
under the 10 MB limit and trivially deployable to GitHub Pages, Netlify, Vercel or any static
host.

### Deploy

The deployed link points at the same `index.html`. For GitHub Pages: enable Pages on the
repository, serve from the root of the single branch, and the site is live.

---

## Data and assumptions

All emission factors live in `FACTORS` in `src/engine.js` and use conservative mid-range
public values, expressed in **kgCO₂e per unit**.

**Transport (per km):** petrol car 0.192, diesel car 0.171, electric car 0.053 (mixed grid),
bus 0.103, rail 0.041, short-haul flight 0.158, long-haul flight 0.195 (per passenger-km).

**Home energy:** grid electricity 0.42 per kWh (mixed-grid average), natural gas 0.184 per kWh.

**Diet (per day, whole-diet proxy):** meat-heavy 7.19, meat-medium 5.63, pescatarian 3.91,
vegetarian 3.81, vegan 2.89.

**Waste (per kg):** landfill 0.586, recycled 0.021.

**Regional baselines (annual per-capita, tonnes):** global 4.79, India 1.9, EU 6.2, US 14.7.

### Assumptions made

- **Estimates, not accounting.** The goal is to guide decisions, so factors are representative
  averages rather than location-specific or appliance-specific values. The UI states this.
- **Grid-average electricity.** The electric-car and electricity factors assume a mixed grid.
  A user on a fully renewable tariff captures that via the renewable-share slider.
- **Diet is modelled as a whole-diet daily proxy** keyed to a pattern, rather than summing
  individual foods, to keep input effort low while preserving the correct ordering between
  diets.
- **Renewable share offsets electricity only**, not gas.
- **Flights are entered as annual km**; everything else is per week or per month and annualised.
- **Negative or non-numeric inputs are treated as zero** so the figure can never be corrupted
  by bad input.

Swapping in regional or year-specific factors is a one-object change in `engine.js` and is
covered by the existing tests.

---

## How this maps to the evaluation criteria

- **Code Quality** — engine and UI are cleanly separated; the engine is pure and documented;
  no framework, no build, no dead code.
- **Security** — no backend and no network calls, so no injection or data-exfiltration surface.
  All user input is coerced to safe numbers before use, and all DOM updates use
  `textContent` / `createElement` rather than `innerHTML` with user data, so user input can
  never be interpreted as markup. `localStorage` access is fully guarded against private-mode
  failures.
- **Efficiency** — pure synchronous functions, no dependencies, debounced persistence, instant
  recompute on input.
- **Testing** — 21 unit tests in `tests/engine.test.js` covering every category, edge cases
  (empty, negative and garbage input), comparison thresholds, recommendation ranking and the
  no-further-step-for-vegan case. Run with `node --test`, zero install.
- **Accessibility** — semantic landmarks, a skip link, real `<form>` / `<fieldset>` / `<legend>`
  structure, labelled controls, visible keyboard focus, `aria-live` result regions, the gauge
  exposed as a labelled image, and `prefers-reduced-motion` respected.
- **Problem Statement Alignment** — directly delivers understand (breakdown), track (gauge vs
  baseline, saved between visits) and reduce (ranked, context-driven actions with savings).

---

## Project structure

```
carbon-aware/
├── index.html            # markup and layout
├── styles.css            # visual system
├── package.json          # test + start scripts, no runtime deps
├── README.md
└── src/
│   ├── engine.js         # pure footprint + recommendation logic
│   ├── app.js            # UI controller
│   └── storage.js        # guarded localStorage wrapper
└── tests/
    └── engine.test.js    # 21 unit tests (node --test)
```

## License

MIT
