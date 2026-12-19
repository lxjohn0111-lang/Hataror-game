// The document folder: draggable papers, click-to-compare fields, findings and decision stamps.
import { renderDocs, compareFields, fmtLongDate, stampSVG } from './docs.js';
import { RULES } from './data.js';
import { formatMoney } from './util.js';
import { Input } from './input.js';

const $ = (id) => document.getElementById(id);

export class Folder {
  constructor() {
    this.el = $('folder');
    this.area = $('docs-area');
    this.isOpen = false;
    this.sel = null;
    this.onDecision = null;
    this.onClose = null;
    this.onBribe = null;
    this.findings = [];
    $('btn-approve').onclick = () => this.decide('approve');
    $('btn-deny').onclick = () => this.decide('deny');
    $('btn-arrest').onclick = () => this.decide('arrest');
    $('btn-close').onclick = () => this.close();
    this.el.addEventListener('pointerdown', (e) => { if (e.target === this.el) this.close(); });
    this.zTop = 10;
  }

  // ctx: { case, photos(Map), livePhoto, wanted:{photo,name}|null, rules, found:[], crates, decided, bribe }
  open(ctx) {
    this.ctx = ctx;
    const c = ctx.case;
    this.isOpen = true;
    this.el.classList.remove('hidden');
    this.sel = null;
    // documents
    const docs = renderDocs(c, ctx.photos);
    const areaW = this.area.clientWidth || 900, areaH = this.area.clientHeight || 560;
    this.area.innerHTML = '';
    const slots = [[0.02, 0.03], [0.34, 0.06], [0.64, 0.02], [0.06, 0.52], [0.38, 0.5], [0.66, 0.48]];
    docs.forEach((d, i) => {
      const wrap = document.createElement('div');
      wrap.innerHTML = d.html.trim();
      const el = wrap.firstChild;
      const [sx, sy] = slots[i % slots.length];
      el.style.left = `${Math.round(sx * areaW)}px`;
      el.style.top = `${Math.round(sy * areaH)}px`;
      el.style.transform = `rotate(${((i * 37) % 7) - 3}deg)`;
      el.style.zIndex = String(++this.zTop);
      this.area.appendChild(el);
      this.makeDraggable(el);
    });
    if (!docs.length) this.area.innerHTML = '<div class="nodocs">No documents.</div>';
    // side cards
    const live = $('driver-live');
    live.src = ctx.livePhoto || '';
    $('driver-card').dataset.k = 'live';
    $('calendar-date').innerHTML = `<span class="lf" data-k="today" data-v="${c.today}">${fmtLongDate(c.today)}</span>`;
    $('live-plate').innerHTML = `<span class="lf" data-k="plate-live" data-v="${c.vehicle.plate}">${c.vehicle.plate}</span>`;
    $('live-type').innerHTML = `<span class="lf" data-k="model-live" data-v="${c.vehicle.label}">${c.vehicle.label}</span> · <span class="lf" data-k="color-live" data-v="${c.vehicle.paint.name}">${c.vehicle.paint.name}</span>`;
    this.renderFound(ctx.found || [], ctx.crates);
    // bulletin
    const rules = ctx.rules.map((r) => `<li>${RULES[r].text}</li>`).join('');
    let b = `<ul class="rules-list">${rules}</ul>`;
    if (ctx.rules.includes('stamp')) b += `<div class="stamp-ref">Official stamp: <span class="lf" data-k="stamp-ref" data-v="ok">${stampSVG('ok', 44)}</span></div>`;
    if (ctx.wanted) b += `<div class="wanted lf" data-k="wanted" data-v="1"><img src="${ctx.wanted.photo}" alt=""><div><b>WANTED</b><br>${ctx.wanted.name}<br><small>Reward: arrest on sight</small></div></div>`;
    if (ctx.bribe && !ctx.decided) {
      b += `<div class="bribe-box">The driver slipped an envelope with <b>${formatMoney(ctx.bribe)}</b> between the papers...<br>
        <button class="btn" id="bribe-take">Pocket it</button> <button class="btn" id="bribe-refuse">Refuse</button></div>`;
    }
    $('bulletin').innerHTML = b;
    if (ctx.bribe && !ctx.decided) {
      $('bribe-take').onclick = () => { this.onBribe?.(true); this.refreshBribe(); };
      $('bribe-refuse').onclick = () => { this.onBribe?.(false); this.refreshBribe(); };
    }
    // linking
    this.findings = ctx.findings || [];
    this.renderFindings();
    this.el.querySelectorAll('.field, .lf, #driver-card').forEach((f) => {
      f.onclick = (e) => { e.stopPropagation(); this.pick(f); };
    });
    const dec = !!ctx.decided;
    for (const id of ['btn-approve', 'btn-deny', 'btn-arrest']) $(id).disabled = dec;
    $('link-hint').textContent = dec ? 'Decision made.' : `${Input.touch ? 'Tap' : 'Click'} a field, then a matching field or card to compare them.`;
  }

  refreshBribe() {
    const box = this.el.querySelector('.bribe-box');
    if (box) box.remove();
  }

  renderFound(found, crates) {
    const list = found.map((f) => `<div class="found-item ${f.bad ? 'bad' : ''}"><span>${f.name}</span>${f.value ? `<span>${formatMoney(f.value)}</span>` : ''}</div>`).join('');
    const crateLine = this.ctx?.case?.vehicle.truck ? `<div class="lf" data-k="crates-live" data-v="${crates ?? '?'}">Crates counted: <b>${crates ?? '?'}</b></div>` : '';
    $('found-list').innerHTML = (list || '<i>Nothing yet. Search the vehicle!</i>') + crateLine;
    const cl = $('found-list').querySelector('.lf');
    if (cl) cl.onclick = (e) => { e.stopPropagation(); this.pick(cl); };
  }

  pick(el) {
    if (this.ctx?.decided) return;
    const info = { k: el.dataset.k, v: el.dataset.v, t: el.dataset.t, el };
    if (!info.k) return;
    if (!this.sel) {
      this.clearMarks();
      this.sel = info;
      el.classList.add('sel');
      return;
    }
    if (this.sel.el === el) { el.classList.remove('sel'); this.sel = null; return; }
    const res = compareFields(this.sel, info, this.ctx.case);
    const a = this.sel.el;
    a.classList.remove('sel');
    this.sel = null;
    if (!res) {
      this.flash(a, 'bad', 400); this.flash(el, 'bad', 400);
      this.addFinding({ ok: null, text: 'These can\'t be compared' }, true);
      return;
    }
    a.classList.add(res.ok ? 'good' : 'bad');
    el.classList.add(res.ok ? 'good' : 'bad');
    this.addFinding(res);
    this.onCompare?.(res);
  }

  flash(el, cls, ms) { el.classList.add(cls); setTimeout(() => el.classList.remove(cls), ms); }
  clearMarks() { this.el.querySelectorAll('.good, .bad, .sel').forEach((e) => { if (!e.classList.contains('found-item')) e.classList.remove('good', 'bad', 'sel'); }); }

  addFinding(res, temp = false) {
    if (!temp) {
      if (this.findings.some((f) => f.text === res.text)) { this.renderFindings(); return; }
      this.findings.push(res);
      if (this.findings.length > 6) this.findings.shift();
    }
    this.renderFindings(temp ? res : null);
  }

  renderFindings(extra) {
    const all = extra ? [...this.findings, extra] : this.findings;
    $('findings').innerHTML = all.map((f) => `<span class="finding ${f.ok ? 'ok' : ''}">${f.ok === true ? '✓' : f.ok === false ? '✗' : '?'} ${f.text}</span>`).join('');
  }

  decide(kind) {
    if (!this.ctx || this.ctx.decided) return;
    this.ctx.decided = kind;
    for (const id of ['btn-approve', 'btn-deny', 'btn-arrest']) $(id).disabled = true;
    const first = this.area.querySelector('.doc');
    if (first) {
      const s = document.createElement('div');
      s.className = `stamped ${kind === 'approve' ? 'green' : 'red'}`;
      s.textContent = kind === 'approve' ? 'APPROVED' : kind === 'deny' ? 'DENIED' : 'DETAINED';
      first.appendChild(s);
      requestAnimationFrame(() => s.classList.add('show'));
    }
    this.onStamp?.(kind);
    setTimeout(() => { this.close(); this.onDecision?.(kind); }, 650);
  }

  makeDraggable(el) {
    // pointer events: works for mouse and touch; deltas are divided by the folder's UI zoom
    let sx = 0, sy = 0, ox = 0, oy = 0, drag = null, moved = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || drag !== null) return;
      drag = e.pointerId; moved = false;
      sx = e.clientX; sy = e.clientY;
      ox = parseFloat(el.style.left) || 0; oy = parseFloat(el.style.top) || 0;
      el.style.zIndex = String(++this.zTop);
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== drag) return;
      const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fz')) || 1;
      const dx = (e.clientX - sx) / z, dy = (e.clientY - sy) / z;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      el.classList.add('dragging');
      el.style.left = `${ox + dx}px`;
      el.style.top = `${oy + dy}px`;
    });
    const end = (e) => { if (e.pointerId === drag) { drag = null; el.classList.remove('dragging'); } };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    // prevent field clicks after a drag
    el.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.add('hidden');
    this.onClose?.();
  }
}
