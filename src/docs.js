// Traveller cases: identity, vehicle, documents, forgeries and how they render in the folder.
import { COUNTRIES, FOREIGN, HOME, FIRST_M, FIRST_F, LAST, forgeName, PURPOSES, CARGO } from './data.js';
import { randomLook, otherModel } from './character.js';
import { PAINTS, VTYPES } from './vehicles.js';

// ------------------------------------------------------------------ dates
const EPOCH = Date.UTC(1987, 3, 1); // day 1 = 2 Apr 1987
export function dateOfDay(day) { return EPOCH + day * 86400000; }
export function fmtDate(t) {
  const d = new Date(t);
  return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
}
export function fmtLongDate(t) {
  const d = new Date(t);
  const m = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][d.getUTCMonth()];
  return `${d.getUTCDate()} ${m} ${d.getUTCFullYear()}`;
}

const pick = (rng, a) => a[Math.floor(rng() * a.length)];
const LET = 'ABCDEFGHJKLMNPRSTUVXZ';
function plateFor(rng, code) {
  const l = () => LET[Math.floor(rng() * LET.length)];
  const n = () => Math.floor(rng() * 10);
  return code === 'ZV' ? `${l()}${l()} ${n()}${n()}${n()}-${l()}` : `${l()}${l()} ${n()}${n()}${n()}${n()}`;
}
function alterPlate(p, rng) {
  const chars = p.split('');
  const idx = chars.map((c, i) => (/[0-9]/.test(c) ? i : -1)).filter((i) => i >= 0);
  if (rng() < 0.5 && idx.length >= 2) {
    const a = idx[Math.floor(rng() * (idx.length - 1))];
    const b = idx[idx.indexOf(a) + 1];
    if (chars[a] !== chars[b]) { [chars[a], chars[b]] = [chars[b], chars[a]]; return chars.join(''); }
  }
  const i = idx[Math.floor(rng() * idx.length)];
  chars[i] = String((+chars[i] + 1 + Math.floor(rng() * 8)) % 10);
  return chars.join('');
}
function docNumber(rng, code) {
  return `${code}-${Math.floor(10000 + rng() * 89999)}`;
}
function alterNumber(n, rng) {
  const d = n.split('');
  const i = 3 + Math.floor(rng() * 5);
  d[i] = String((+d[i] + 1 + Math.floor(rng() * 8)) % 10);
  return d.join('');
}

const VEH_WEIGHTS = [['kometa', 26], ['volna', 24], ['tundra', 16], ['bubo', 12], ['mamut', 11], ['kasten', 11]];

// Violation catalogue. `serious` ones deserve an arrest.
export const VIOLATIONS = {
  expired_id: { rule: 'id', label: 'ID card expired', serious: false },
  expired_passport: { rule: 'passport', label: 'Passport expired', serious: false },
  photo: { rule: 'photo', label: 'Photo is a different person (impostor)', serious: true },
  plate: { rule: 'plate', label: 'Plate does not match registration', serious: false },
  model: { rule: 'plate', label: 'Vehicle model does not match registration', serious: false },
  color: { rule: 'plate', label: 'Vehicle colour does not match registration', serious: false },
  owner: { rule: 'owner', label: 'Driver is not the registered owner (stolen car?)', serious: true },
  no_permit: { rule: 'permit', label: 'No entry permit', serious: false, foreign: true },
  permit_name: { rule: 'permit', label: 'Name on permit does not match passport', serious: false, foreign: true },
  permit_no: { rule: 'permit', label: 'Passport number on permit does not match', serious: false, foreign: true },
  permit_expired: { rule: 'permit', label: 'Entry permit expired', serious: false, foreign: true },
  fake_stamp: { rule: 'stamp', label: 'Forged ministry stamp', serious: true, foreign: true },
  no_manifest: { rule: 'manifest', label: 'Missing cargo manifest', serious: false, truck: true },
  crates: { rule: 'manifest', label: 'Crate count does not match manifest', serious: false, truck: true },
  no_workpermit: { rule: 'workpermit', label: 'Working without a work permit', serious: false, foreign: true },
  wanted: { rule: null, label: 'Wanted by Zolvanian police', serious: true },
};

/**
 * Build a traveller case.
 * ctx: { day, rng, rules: [], tools: Set, wanted, inspector, forceClean, forceViolation, forceSmuggler }
 */
export function generateCase(ctx) {
  const { day, rng, rules } = ctx;
  const today = dateOfDay(day);
  const foreign = rng() < 0.62;
  const country = foreign ? pick(rng, FOREIGN) : HOME;
  const C = COUNTRIES[country];
  let look = randomLook(Math.floor(rng() * 1e9));
  // nobody else wears the wanted person's face
  if (ctx.wanted && look.model === ctx.wanted.look.model) look.model = otherModel(look);
  let first = pick(rng, look.female ? FIRST_F : FIRST_M);
  let last = pick(rng, LAST);
  const dob = Date.UTC(1922 + Math.floor(rng() * 46), Math.floor(rng() * 12), 1 + Math.floor(rng() * 28));
  // vehicle
  // only models that have finished building (the rest are still meshing in the background)
  let weights = ctx.ready ? VEH_WEIGHTS.filter(([t]) => ctx.ready(t)) : VEH_WEIGHTS;
  if (!weights.length) weights = VEH_WEIGHTS;
  let tot = 0;
  for (const [, w] of weights) tot += w;
  let roll = rng() * tot, vtype = weights[0][0];
  for (const [t, w] of weights) { if ((roll -= w) < 0) { vtype = t; break; } }
  if (day <= 1 && (vtype === 'mamut' || vtype === 'kasten') && rng() < 0.6 && (!ctx.ready || ctx.ready('volna'))) vtype = 'volna';
  const training = ctx.forceClean || ctx.forceViolation || ctx.forceSmuggler;
  if (training) for (const t of ['volna', 'kometa']) if (!ctx.ready || ctx.ready(t)) { vtype = t; break; }
  const truck = VTYPES[vtype].kind === 'truck';
  const paint = pick(rng, PAINTS);
  const plate = plateFor(rng, C.code);
  const purpose = truck ? 'Trade' : foreign ? pick(rng, PURPOSES.filter((p) => p !== 'Trade')) : 'Returning home';

  const c = {
    id: Math.floor(rng() * 1e9),
    day, today, foreign, country,
    person: { first, last, name: `${first} ${last}`, dob, look, city: pick(rng, C.cities) },
    vehicle: { type: vtype, label: VTYPES[vtype].label, paint, plate, plateStyle: foreign ? 'foreign' : 'home', code: C.code, truck },
    purpose,
    docs: [],
    violations: [],
    smuggler: false,
    contraband: [],
    cargo: null,
    wanted: false,
    inspector: !!ctx.inspector,
    personality: pick(rng, ['chatty', 'grumpy', 'cheerful', 'nervous', 'sleepy', 'posh']),
    bribe: 0,
  };
  if (ctx.wanted && ctx.makeWanted) {
    c.wanted = true;
    look = c.person.look = ctx.wanted.look;
    c.person.first = ctx.wanted.first; c.person.last = ctx.wanted.last;
    c.person.name = ctx.wanted.alias || ctx.wanted.name;
    c.violations.push('wanted');
  }
  if (truck) {
    const g = pick(rng, CARGO);
    const crates = 3 + Math.floor(rng() * 3);
    c.cargo = { goods: g.goods, company: g.company, prop: g.prop, crates, actualCrates: crates, weight: crates * (90 + Math.floor(rng() * 60)), dest: pick(rng, COUNTRIES.ZOLVANIA.cities) };
  }

  // --- base documents (all correct)
  const pno = docNumber(rng, C.code);
  const exp = today + (40 + Math.floor(rng() * 1600)) * 86400000;
  if (foreign) {
    c.docs.push({ kind: 'passport', name: c.person.name, dob, country, city: c.person.city, pno, expiry: exp, photo: look, sex: look.female ? 'F' : 'M' });
  } else {
    c.docs.push({ kind: 'idcard', name: c.person.name, dob, country, city: c.person.city, pno, expiry: exp, photo: look, sex: look.female ? 'F' : 'M' });
  }
  c.docs.push({ kind: 'vehicle', plate, model: VTYPES[vtype].label, color: paint.name, owner: c.person.name, reg: `R-${Math.floor(100000 + rng() * 899999)}` });
  if (foreign && rules.includes('permit')) {
    c.docs.push({ kind: 'permit', name: c.person.name, pno, purpose, until: today + (2 + Math.floor(rng() * 40)) * 86400000, stamp: 'ok', duration: pick(rng, ['2 days', '1 week', '2 weeks', '1 month']) });
  }
  if (foreign && purpose === 'Work' && rules.includes('workpermit')) {
    c.docs.push({ kind: 'workpermit', name: c.person.name, employer: pick(rng, ['Pinevar Sawmill', 'Mudlitz Cheese Works', 'Kapusta Farms', 'State Circus of Zolvania', 'Barholm Shipyard']), until: today + (20 + Math.floor(rng() * 200)) * 86400000 });
  }
  if (truck && rules.includes('manifest')) {
    c.docs.push({ kind: 'cargo', company: c.cargo.company, goods: c.cargo.goods, crates: c.cargo.crates, weight: c.cargo.weight, dest: c.cargo.dest });
  }

  // --- forgeries
  let pViol = Math.min(0.5, 0.3 + day * 0.03);
  if (ctx.forceClean) pViol = 0;
  if (ctx.forceSmuggler) pViol = 0;
  // training: an expired document, found by comparing EXPIRES with TODAY
  if (ctx.forceViolation) { pViol = 0; applyViolation(c, foreign ? 'expired_passport' : 'expired_id', rng); }
  if (!c.wanted && rng() < pViol) {
    const options = Object.entries(VIOLATIONS).filter(([k, v]) => {
      if (k === 'wanted' || !v.rule || !rules.includes(v.rule)) return false;
      if (v.foreign && !foreign) return false;
      if (v.truck && !truck) return false;
      if (k === 'expired_id' && foreign) return false;
      if (k === 'expired_passport' && !foreign) return false;
      if (k === 'no_workpermit' && !(purpose === 'Work')) return false;
      return true;
    }).map(([k]) => k);
    if (options.length) applyViolation(c, pick(rng, options), rng);
    if (day >= 4 && rng() < 0.15 && options.length > 1) applyViolation(c, pick(rng, options), rng);
  }

  // --- smuggling
  let pSmug = Math.min(0.5, 0.28 + day * 0.025);
  if (ctx.forceSmuggler) pSmug = 1;
  if (ctx.forceClean || ctx.forceViolation) pSmug = 0; // training cars teach one thing each
  if (c.wanted) pSmug = 0.6;
  if (rng() < pSmug) {
    c.smuggler = true;
    const n = ctx.forceSmuggler ? 1 : 1 + (rng() < 0.35 ? 1 : 0) + (day > 3 && rng() < 0.2 ? 1 : 0);
    c.contrabandCount = n;
    if (truck && c.cargo && rng() < 0.6) {
      // undeclared extra crate
      c.cargo.actualCrates += 1;
      c.extraCrate = true;
      if (rules.includes('manifest') && c.docs.find((d) => d.kind === 'cargo') && !c.violations.includes('crates')) c.violations.push('crates');
    }
    if (rng() < 0.3 && !ctx.forceSmuggler) c.bribe = 40 + Math.floor(rng() * 5) * 20;
  }
  if (c.violations.length && !c.smuggler && !training && rng() < 0.12) c.bribe = 30 + Math.floor(rng() * 4) * 15;
  c.serious = c.violations.some((v) => VIOLATIONS[v]?.serious);
  return c;
}

function applyViolation(c, v, rng) {
  if (c.violations.includes(v)) return;
  const main = c.docs[0];
  const veh = c.docs.find((d) => d.kind === 'vehicle');
  const permit = c.docs.find((d) => d.kind === 'permit');
  switch (v) {
    case 'expired_id': case 'expired_passport':
      main.expiry = c.today - (1 + Math.floor(rng() * 500)) * 86400000; break;
    case 'photo':
    { // someone else's face: never the driver's own model
      const seed = Math.floor(rng() * 1e9);
      main.photo = randomLook(seed, { female: c.person.look.female, old: c.person.look.old, model: otherModel(c.person.look, seed) }); main.photoFake = true; break;
    }
    case 'plate': veh.plate = alterPlate(veh.plate, rng); break;
    case 'model': {
      const others = Object.keys(VTYPES).filter((k) => VTYPES[k].kind === VTYPES[c.vehicle.type].kind && k !== c.vehicle.type && k !== 'police' && k !== 'comet');
      if (!others.length) return applyViolation(c, 'color', rng);
      veh.model = VTYPES[others[Math.floor(rng() * others.length)]].label; break;
    }
    case 'color': {
      const others = PAINTS.filter((p) => p.name !== c.vehicle.paint.name);
      veh.color = others[Math.floor(rng() * others.length)].name; break;
    }
    case 'owner': veh.owner = `${(c.person.look.female ? FIRST_F : FIRST_M)[Math.floor(rng() * 10)]} ${LAST[Math.floor(rng() * LAST.length)]}`; break;
    case 'no_permit': c.docs = c.docs.filter((d) => d.kind !== 'permit'); break;
    case 'permit_name': if (permit) permit.name = forgeName(permit.name, rng); break;
    case 'permit_no': if (permit) permit.pno = alterNumber(permit.pno, rng); break;
    case 'permit_expired': if (permit) permit.until = c.today - (1 + Math.floor(rng() * 30)) * 86400000; break;
    case 'fake_stamp': if (permit) permit.stamp = ['text', 'color', 'star', 'ring'][Math.floor(rng() * 4)]; break;
    case 'no_manifest': c.docs = c.docs.filter((d) => d.kind !== 'cargo'); break;
    case 'crates': {
      const m = c.docs.find((d) => d.kind === 'cargo');
      if (m) c.cargo.actualCrates = m.crates + (rng() < 0.7 ? 1 : -1);
      break;
    }
    case 'no_workpermit': c.docs = c.docs.filter((d) => d.kind !== 'workpermit'); break;
    default: break;
  }
  c.violations.push(v);
}

// ------------------------------------------------------------- rendering
export function stampSVG(variant = 'ok', size = 64) {
  const col = variant === 'color' ? '#2a6a8a' : '#2f7a3a';
  const text = variant === 'text' ? 'MINISTRY OF ENTRANCE' : 'MINISTRY OF ENTRY';
  const glyph = variant === 'star'
    ? '<path d="M32 20l3.5 7.5 8 .8-6 5.4 1.8 8-7.3-4.2-7.3 4.2 1.8-8-6-5.4 8-.8z" fill="COL"/>'
    : '<path d="M32 18l7 9h-4l6 8h-4l6 8H21l6-8h-4l6-8h-4z M30 43h4v5h-4z" fill="COL"/>';
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" style="opacity:.85;transform:rotate(-12deg)">
    <defs><path id="sp${variant}" d="M32,32 m-23,0 a23,23 0 1,1 46,0 a23,23 0 1,1 -46,0"/></defs>
    <circle cx="32" cy="32" r="30" fill="none" stroke="${col}" stroke-width="2.5"/>
    ${variant === 'ring' ? '' : `<circle cx="32" cy="32" r="17" fill="none" stroke="${col}" stroke-width="1.5"/>`}
    <text font-family="Oswald,Arial" font-size="6.6" letter-spacing=".6" fill="${col}"><textPath href="#sp${variant}">${text} · ZOLVANIA ·</textPath></text>
    ${glyph.replace(/COL/g, col)}
  </svg>`;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
function field(k, label, v, extra = '') {
  return `<div class="field" data-k="${k}" data-v="${esc(v)}" ${extra}><label>${label}</label><div class="v">${esc(v)}</div></div>`;
}

// photos: Map(lookSeed -> dataURL) supplied by caller
export function renderDocs(c, photos) {
  const out = [];
  for (const d of c.docs) {
    if (d.kind === 'passport' || d.kind === 'idcard') {
      const C = COUNTRIES[d.country];
      const title = d.kind === 'passport' ? 'PASSPORT' : 'IDENTITY CARD';
      out.push({ kind: d.kind, html: `<div class="doc ${d.kind}" data-doc="${d.kind}">
        <h3 style="color:${C.passport}">${title}</h3><div class="country">${d.kind === 'passport' ? 'REPUBLIC OF ' : ''}${d.country}</div>
        <div class="row">
          <div class="photo field" data-k="photo" data-v="${d.photo.seed}"><img src="${photos.get(d.photo.seed) || ''}" alt=""></div>
          <div style="flex:1;min-width:0">
            ${field('name', 'Name', d.name)}
            ${field('dob', 'Date of birth', fmtDate(d.dob))}
            ${field('nat', d.kind === 'passport' ? 'Nationality' : 'Residence', d.kind === 'passport' ? C.adj : d.city)}
          </div>
        </div>
        <div class="row"><div style="flex:1">${field('pno', d.kind === 'passport' ? 'Passport no.' : 'ID no.', d.pno)}</div><div style="flex:1">${field('expiry', 'Expires', fmtDate(d.expiry), `data-t="${d.expiry}"`)}</div></div>
        ${d.kind === 'passport' ? field('city', 'Issued in', d.city) : ''}
      </div>` });
    } else if (d.kind === 'vehicle') {
      out.push({ kind: d.kind, html: `<div class="doc vehicle" data-doc="vehicle">
        <h3>VEHICLE REGISTRATION</h3>
        ${field('plate', 'Plate', d.plate)}
        <div class="row"><div style="flex:1.3">${field('model', 'Model', d.model)}</div><div style="flex:1">${field('color', 'Colour', d.color)}</div></div>
        ${field('owner', 'Registered owner', d.owner)}
        ${field('reg', 'Registration no.', d.reg)}
      </div>` });
    } else if (d.kind === 'permit') {
      out.push({ kind: d.kind, html: `<div class="doc permit" data-doc="permit">
        <h3>ENTRY PERMIT</h3><div class="country">MINISTRY OF ENTRY · ZOLVANIA</div>
        ${field('name', 'Name', d.name)}
        ${field('pno', 'Passport no.', d.pno)}
        <div class="row"><div style="flex:1">${field('purpose', 'Purpose', d.purpose)}</div><div style="flex:1">${field('duration', 'Duration', d.duration)}</div></div>
        ${field('expiry', 'Valid until', fmtDate(d.until), `data-t="${d.until}"`)}
        <div class="field stampf" data-k="stamp" data-v="${d.stamp}" style="width:76px;height:76px;padding:4px;margin-left:auto">${stampSVG(d.stamp, 66)}</div>
      </div>` });
    } else if (d.kind === 'workpermit') {
      out.push({ kind: d.kind, html: `<div class="doc workpermit" data-doc="workpermit">
        <h3>WORK PERMIT</h3>
        ${field('name', 'Name', d.name)}
        ${field('employer', 'Employer', d.employer)}
        ${field('expiry', 'Valid until', fmtDate(d.until), `data-t="${d.until}"`)}
      </div>` });
    } else if (d.kind === 'cargo') {
      out.push({ kind: d.kind, html: `<div class="doc cargo" data-doc="cargo">
        <h3>CARGO MANIFEST</h3>
        ${field('company', 'Company', d.company)}
        ${field('goods', 'Goods', d.goods)}
        <div class="row"><div style="flex:1">${field('crates', 'Crates', d.crates)}</div><div style="flex:1">${field('weight', 'Weight', d.weight + ' kg')}</div></div>
        ${field('dest', 'Destination', d.dest)}
      </div>` });
    }
  }
  return out;
}

// Compare two selected fields → { ok, text } or null if not comparable
export function compareFields(a, b, c) {
  const pair = (x, y) => (a.k === x && b.k === y) || (a.k === y && b.k === x);
  const A = a.k <= b.k ? a : b, B = a.k <= b.k ? b : a;
  void A; void B;
  const get = (k) => (a.k === k ? a : b.k === k ? b : null);
  if ((a.k === 'name' || a.k === 'owner') && (b.k === 'name' || b.k === 'owner')) {
    const ok = a.v === b.v;
    return { ok, text: ok ? 'Names match' : `Name mismatch: ${a.v} ≠ ${b.v}` };
  }
  if (a.k === b.k && ['pno', 'dob', 'plate', 'model', 'color'].includes(a.k)) {
    const ok = a.v === b.v;
    const nm = { pno: 'Document no.', dob: 'Date of birth', plate: 'Plate', model: 'Model', color: 'Colour' }[a.k];
    return { ok, text: ok ? `${nm} matches` : `${nm} mismatch` };
  }
  if (pair('expiry', 'today')) {
    const e = get('expiry');
    const ok = +e.t >= c.today;
    return { ok, text: ok ? 'Document valid' : `EXPIRED on ${e.v}` };
  }
  if (pair('photo', 'live')) {
    const p = get('photo');
    const ok = +p.v === c.person.look.seed;
    return { ok, text: ok ? 'Photo matches driver' : 'Photo shows a different person!' };
  }
  if (pair('photo', 'wanted')) {
    const ok = !(c.wanted);
    return { ok, text: ok ? 'Not the wanted person' : 'MATCHES THE WANTED POSTER!' };
  }
  if (pair('live', 'wanted')) {
    const ok = !(c.wanted);
    return { ok, text: ok ? 'Not the wanted person' : 'MATCHES THE WANTED POSTER!' };
  }
  if (pair('plate', 'plate-live')) {
    const ok = get('plate').v === c.vehicle.plate;
    return { ok, text: ok ? 'Plate matches vehicle' : 'Plate on vehicle is different!' };
  }
  if (pair('model', 'model-live')) {
    const ok = get('model').v === c.vehicle.label;
    return { ok, text: ok ? 'Model matches vehicle' : 'Wrong vehicle model!' };
  }
  if (pair('color', 'color-live')) {
    const ok = get('color').v === c.vehicle.paint.name;
    return { ok, text: ok ? 'Colour matches vehicle' : 'Wrong vehicle colour!' };
  }
  if (pair('crates', 'crates-live')) {
    const live = get('crates-live');
    if (live.v === '?') return { ok: true, text: 'Open the cargo area to count crates' };
    const ok = +get('crates').v === +live.v;
    return { ok, text: ok ? 'Crate count matches' : `Manifest says ${get('crates').v}, you counted ${live.v}!` };
  }
  if (pair('stamp', 'stamp-ref')) {
    const ok = get('stamp').v === 'ok';
    return { ok, text: ok ? 'Stamp is genuine' : 'Stamp is FORGED!' };
  }
  if (pair('purpose', 'rule-work')) {
    return null;
  }
  return null;
}
