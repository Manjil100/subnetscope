/* app.js — UI for SubnetScope. All maths lives in subnet.js. */
(function () {
  'use strict';

  const S = window.Subnet;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
  const fmt = (n) => Number(n).toLocaleString('en-NZ');
  const ipStr = S.ipToString;
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const PALETTE = ['#3ee6c1', '#ffb547', '#7cb7ff', '#c9a7ff', '#ff8fa3', '#9be564', '#5ad1ff', '#ffd166', '#f4a261', '#b8c0ff'];

  const el = {
    form: $('#ip-form'),
    input: $('#ip-input'),
    field: $('#ip-field'),
    error: $('#ip-error'),
    summary: $('#summary'),
    stats: $('#stats'),
    binary: $('#binary'),
    slider: $('#prefix-slider'),
    sliderOut: $('#prefix-out'),
    map: $('#addr-map'),
    mapTitle: $('#map-title'),
    mapCaption: $('#map-caption'),
    working: $('#working'),
    splitBase: $('#split-base'),
    splitPrefix: $('#split-prefix'),
    splitSummary: $('#split-summary'),
    splitTable: $('#split-table tbody'),
    splitNote: $('#split-note'),
    vlsmBase: $('#vlsm-base'),
    reqList: $('#req-list'),
    vlsmOut: $('#vlsm-output'),
    p2p: $('#vlsm-p2p'),
    toast: $('#toast'),
  };

  const state = { ip: 0, prefix: 24, assumed: false, result: null };

  /* ================= helpers ================= */

  let toastTimer;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 1600);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast(`Copied ${text}`);
    } catch {
      toast('Copy not available in this browser');
    }
  }

  function download(filename, rows) {
    const csv = rows
      .map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function reverseZone(network, prefix) {
    const o = ipStr(network).split('.');
    const keep = Math.floor(prefix / 8);
    return [...o.slice(0, keep)].reverse().concat('in-addr.arpa').join('.');
  }

  function loadCidr(cidr) {
    el.input.value = cidr;
    update();
  }

  /* ================= tabs ================= */

  const tabsEl = $('.tabs');
  const pill = $('.tab-pill');

  /** Slide the highlight pill under the active tab. */
  function movePill(animate = true) {
    const active = $('.tab.is-active');
    if (!active) return;
    if (!animate) tabsEl.classList.add('no-anim');
    pill.style.width = `${active.offsetWidth}px`;
    pill.style.transform = `translateX(${active.offsetLeft}px)`;
    if (!animate) {
      pill.offsetWidth; // apply the jump before re-enabling transitions
      tabsEl.classList.remove('no-anim');
    }
  }

  function showTab(name) {
    $$('.tab').forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on);
    });
    movePill();
    $$('.panel').forEach((p) => (p.hidden = p.id !== `panel-${name}`));
    if (name === 'vlsm' && !vlsmTouched) {
      el.vlsmBase.value = state.result ? `${ipStr(state.result.network)}/${state.result.prefix}` : el.vlsmBase.value;
      renderVlsm();
    }
  }

  $$('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));

  /* ================= main input ================= */

  function update({ writeHash = true } = {}) {
    const parsed = S.parseInput(el.input.value);
    if (!parsed.ok) {
      el.field.classList.add('is-invalid');
      el.error.textContent = parsed.error;
      return;
    }
    el.field.classList.remove('is-invalid');
    el.error.textContent = '';
    state.ip = parsed.ip;
    state.prefix = parsed.prefix;
    state.assumed = parsed.assumed;
    state.result = S.calculate(parsed.ip, parsed.prefix);
    renderCalc();
    renderSplit();
    if (writeHash) history.replaceState(null, '', `#${ipStr(state.ip)}/${state.prefix}`);
  }

  el.input.addEventListener('input', () => update());
  el.form.addEventListener('submit', (e) => {
    e.preventDefault();
    update();
  });
  $$('[data-example]').forEach((b) =>
    b.addEventListener('click', () => {
      loadCidr(b.dataset.example);
      showTab('calc');
    })
  );

  /* ================= calculator ================= */

  function renderCalc() {
    renderSummary();
    renderStats();
    renderBinary();
    renderSlider();
    renderMap();
    renderWorking();
  }

  function renderSummary() {
    const r = state.result;
    const t = r.type;
    let role = '';
    if (r.role === 'network') role = `<span class="pill role-network">${ipStr(r.ip)} is the network address</span>`;
    else if (r.role === 'broadcast') role = `<span class="pill role-broadcast">${ipStr(r.ip)} is the broadcast address — not assignable</span>`;
    else role = `<span class="pill">${ipStr(r.ip)} is a usable host</span>`;

    const notes = [];
    if (state.assumed) notes.push(`No prefix given, so the classful default /${r.prefix} for a Class ${r.ipClass} address was assumed.`);
    if (r.note) notes.push(r.note);

    el.summary.innerHTML = `
      <span class="cidr">${r.cidr}</span>
      <span class="pill ${t.kind}">${esc(t.label)}${t.rfc ? ` · ${esc(t.rfc)}` : ''}</span>
      <span class="pill">Class ${esc(r.ipClass)}</span>
      ${role}
      ${notes.map((n) => `<span class="note">${esc(n)}</span>`).join('')}
    `;
  }

  function renderStats() {
    const r = state.result;
    const noBcast = r.prefix >= 31;
    const cards = [
      ['Network address', ipStr(r.network), true],
      ['Broadcast address', noBcast ? 'none' : ipStr(r.broadcast)],
      ['First usable host', ipStr(r.firstHost)],
      ['Last usable host', ipStr(r.lastHost)],
      ['Usable hosts', fmt(r.usable), true],
      ['Total addresses', fmt(r.total)],
      ['Subnet mask', ipStr(r.mask)],
      ['Wildcard mask', ipStr(r.wildcard)],
      ['IP in hex', S.toHex(r.ip)],
      ['Reverse DNS zone', reverseZone(r.network, r.prefix)],
    ];
    el.stats.innerHTML = cards
      .map(
        ([k, v, hl]) => `
        <button type="button" class="stat${hl ? ' hl' : ''}" data-copy="${esc(v)}" title="Click to copy">
          <span class="k">${k}</span>
          <span class="v">${esc(v)}</span>
          <span class="copy-hint">copy</span>
        </button>`
      )
      .join('');
  }

  el.stats.addEventListener('click', (e) => {
    const card = e.target.closest('[data-copy]');
    if (card) copy(card.dataset.copy.replace(/,/g, ''));
  });

  function bitsHtml(value, prefix, isRuler = false) {
    const bin = S.toBinary(value);
    let html = '';
    for (let o = 0; o < 4; o++) {
      html += '<span class="octet">';
      for (let i = o * 8; i < o * 8 + 8; i++) {
        const cls = [i < prefix ? 'n' : 'h'];
        if (i === prefix && prefix > 0 && prefix < 32) cls.push('edge');
        if (!isRuler && bin[i] === '0') cls.push('zero');
        html += `<span class="bit ${isRuler ? '' : cls.join(' ')}${isRuler && i === prefix && prefix > 0 && prefix < 32 ? ' edge' : ''}">${isRuler ? i + 1 : bin[i]}</span>`;
      }
      html += '</span>';
    }
    return html;
  }

  function renderBinary() {
    const r = state.result;
    const rows = [
      ['IP address', r.ip],
      ['Subnet mask', r.mask],
      ['Network', r.network],
      ['Broadcast', r.broadcast],
    ];
    el.binary.innerHTML =
      `<div class="brow ruler"><span class="lbl">Bit</span><span class="bits">${bitsHtml(0, r.prefix, true)}</span><span class="dec"></span></div>` +
      rows
        .map(
          ([label, v]) => `
        <div class="brow">
          <span class="lbl">${label}</span>
          <span class="bits">${bitsHtml(v, r.prefix)}</span>
          <span class="dec">${ipStr(v)}</span>
        </div>`
        )
        .join('');
  }

  function renderSlider() {
    el.slider.value = state.prefix;
    el.sliderOut.textContent = `/${state.prefix}`;
    el.slider.style.setProperty('--fill', `${(state.prefix / 32) * 100}%`);
  }

  el.slider.addEventListener('input', () => {
    el.input.value = `${ipStr(state.ip)}/${el.slider.value}`;
    update();
  });

  function renderMap() {
    const r = state.result;
    const p = r.prefix;
    if (p === 0) {
      el.mapTitle.textContent = 'Address map';
      el.mapCaption.textContent = '';
      el.map.className = 'addr-map big';
      el.map.style.gridTemplateColumns = '1fr';
      el.map.innerHTML = '<div class="cell on">0.0.0.0/0 — the entire IPv4 address space</div>';
      return;
    }
    const parent = p > 24 ? 24 : p > 16 ? 16 : p > 8 ? 8 : 0;
    const parentNet = (r.network & S.prefixToMask(parent)) >>> 0;
    const cells = 2 ** (p - parent);
    const size = 2 ** (32 - p);
    const labelled = cells <= 64;
    const narrow = window.innerWidth < 720;
    const cols = cells <= 8 ? cells : labelled && narrow ? 8 : 16;

    el.mapTitle.textContent = `Where ${r.cidr} sits inside ${ipStr(parentNet)}/${parent}`;
    el.mapCaption.textContent = `${fmt(cells)} × /${p} blocks — click one to jump to it`;
    el.map.className = `addr-map${labelled ? '' : ' dense'}${cells <= 4 ? ' big' : ''}`;
    el.map.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;

    const keep = parent / 8; // how many leading octets are shared
    let html = '';
    for (let i = 0; i < cells; i++) {
      const net = parentNet + i * size;
      const octets = ipStr(net).split('.');
      const label = keep === 0 ? octets.join('.') : '.' + octets.slice(keep).join('.');
      const on = net === r.network;
      html += `<button type="button" class="cell${on ? ' on' : ''}" data-cidr="${ipStr(net)}/${p}" title="${ipStr(net)}/${p}" aria-label="${ipStr(net)}/${p}${on ? ' (current)' : ''}">${labelled ? label : ''}</button>`;
    }
    el.map.innerHTML = html;
  }

  el.map.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cidr]');
    if (c) loadCidr(c.dataset.cidr);
  });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.result) renderMap();
      movePill(false);
    }, 150);
  });

  function renderWorking() {
    const r = state.result;
    const b = S.toDottedBinary;
    const line = (op, v, label, cls = '') =>
      `<span class="op">${op.padEnd(4)}</span><span class="${cls}">${b(v)}</span>   ${ipStr(v).padEnd(17)}<span class="c">${label}</span>`;
    const rule = `    <span class="c">${'─'.repeat(35)}</span>`;

    const hostBits = 32 - r.prefix;
    let hostsText;
    if (r.prefix === 32) hostsText = 'A /32 has no host bits at all — it identifies exactly one address, typically used for loopbacks and host routes.';
    else if (r.prefix === 31)
      hostsText = 'A /31 has 1 host bit = 2 addresses. RFC 3021 lets point-to-point links use both, because a link with only two ends needs no broadcast address.';
    else
      hostsText = `With <strong>${hostBits} host bits</strong> there are 2<sup>${hostBits}</sup> = <strong>${fmt(r.total)}</strong> addresses. Subtract the network and broadcast addresses: <strong>${fmt(r.total)} − 2 = ${fmt(r.usable)} usable hosts</strong>.`;

    el.working.innerHTML = `
      <pre>${line('', r.ip, 'IP address')}
${line('AND', r.mask, 'Subnet mask')}
${rule}
${line('  =', r.network, 'Network address', 'res')}

${line('', r.network, 'Network address')}
${line(' OR', r.wildcard, 'Wildcard (NOT mask)')}
${rule}
${line('  =', r.broadcast, r.prefix >= 31 ? 'Last address' : 'Broadcast address', 'res')}</pre>
      <p><strong>AND</strong> keeps a bit only when both bits are 1, so the mask wipes out the host bits and leaves the network address.
      <strong>OR</strong> with the wildcard switches every host bit on, giving the last address in the block.</p>
      <p>${hostsText}</p>
      <p>This is exactly what a router does with every packet: AND the destination address with each route's mask and check whether the result matches that route's network.</p>
    `;
  }

  /* ================= split ================= */

  const SPLIT_DISPLAY_LIMIT = 512;

  function renderSplit() {
    const r = state.result;
    el.splitBase.textContent = r.cidr;
    const current = Number(el.splitPrefix.value);

    if (r.prefix >= 32) {
      el.splitPrefix.innerHTML = '';
      el.splitPrefix.disabled = true;
      el.splitSummary.textContent = 'A /32 is a single address — it cannot be split any further.';
      el.splitTable.innerHTML = '';
      el.splitNote.textContent = '';
      return;
    }
    el.splitPrefix.disabled = false;

    let options = '';
    for (let p = r.prefix + 1; p <= 32; p++) {
      const n = 2 ** (p - r.prefix);
      options += `<option value="${p}">/${p} — ${fmt(n)} subnets</option>`;
    }
    el.splitPrefix.innerHTML = options;
    const chosen = current > r.prefix && current <= 32 ? current : Math.min(32, r.prefix + 2);
    el.splitPrefix.value = chosen;

    const res = S.split(r.network, r.prefix, chosen, SPLIT_DISPLAY_LIMIT);
    const each = S.calculate(r.network, chosen);
    el.splitSummary.innerHTML = `Creates <strong>${fmt(res.count)}</strong> subnets of /${chosen}, each with <strong>${fmt(each.usable)}</strong> usable host${each.usable === 1 ? '' : 's'} (mask <code>${ipStr(each.mask)}</code>).`;

    el.splitTable.innerHTML = res.subnets
      .map((s, i) => {
        const cur = ((state.ip & s.mask) >>> 0) === s.network;
        return `<tr class="${cur ? 'current' : ''}" data-cidr="${s.cidr}">
          <td>${i + 1}</td>
          <td>${s.cidr}</td>
          <td>${ipStr(s.firstHost)} – ${ipStr(s.lastHost)}</td>
          <td>${s.prefix >= 31 ? '—' : ipStr(s.broadcast)}</td>
          <td class="num">${fmt(s.usable)}</td>
        </tr>`;
      })
      .join('');

    el.splitNote.textContent = res.truncated
      ? `Showing the first ${fmt(SPLIT_DISPLAY_LIMIT)} of ${fmt(res.count)} subnets. Export CSV for up to 65,536 rows.`
      : 'Click a row to open that subnet in the calculator.';
  }

  el.splitPrefix.addEventListener('change', renderSplit);
  el.splitTable.addEventListener('click', (e) => {
    const row = e.target.closest('[data-cidr]');
    if (!row) return;
    loadCidr(row.dataset.cidr);
    showTab('calc');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  $('#split-csv').addEventListener('click', () => {
    const r = state.result;
    const p = Number(el.splitPrefix.value);
    if (!p) return;
    const res = S.split(r.network, r.prefix, p, 65536);
    const rows = [['#', 'Subnet', 'Network', 'First usable', 'Last usable', 'Broadcast', 'Mask', 'Usable hosts']];
    res.subnets.forEach((s, i) =>
      rows.push([i + 1, s.cidr, ipStr(s.network), ipStr(s.firstHost), ipStr(s.lastHost), s.prefix >= 31 ? '' : ipStr(s.broadcast), ipStr(s.mask), s.usable])
    );
    download(`subnets-${ipStr(r.network)}-${r.prefix}-to-${p}.csv`, rows);
  });

  /* ================= VLSM ================= */

  let vlsmTouched = false;
  let reqs = [
    { name: 'Staff LAN', hosts: 50 },
    { name: 'Guest Wi-Fi', hosts: 25 },
    { name: 'Servers', hosts: 10 },
    { name: 'Router link', hosts: 2 },
  ];
  let lastVlsm = null;

  const EXAMPLE = {
    base: '192.168.10.0/24',
    reqs: [
      { name: 'Reception & waiting', hosts: 50 },
      { name: 'Consult rooms', hosts: 28 },
      { name: 'Admin office', hosts: 14 },
      { name: 'Servers', hosts: 6 },
      { name: 'Printers', hosts: 4 },
      { name: 'WAN link to ISP', hosts: 2 },
    ],
  };

  function renderReqRows() {
    el.reqList.innerHTML = reqs
      .map(
        (r, i) => `
      <div class="req-row" data-i="${i}">
        <input class="text-input name" type="text" value="${esc(r.name)}" aria-label="Subnet ${i + 1} name" data-field="name" />
        <input class="text-input mono" type="number" min="1" step="1" value="${esc(r.hosts)}" aria-label="Subnet ${i + 1} hosts needed" data-field="hosts" />
        <button type="button" class="del" aria-label="Remove subnet ${i + 1}" data-del="${i}">×</button>
      </div>`
      )
      .join('');
  }

  el.reqList.addEventListener('input', (e) => {
    const row = e.target.closest('.req-row');
    if (!row) return;
    const i = Number(row.dataset.i);
    const field = e.target.dataset.field;
    reqs[i][field] = field === 'hosts' ? e.target.value : e.target.value;
    renderVlsm();
  });

  el.reqList.addEventListener('click', (e) => {
    const d = e.target.closest('[data-del]');
    if (!d) return;
    reqs.splice(Number(d.dataset.del), 1);
    renderReqRows();
    renderVlsm();
  });

  $('#vlsm-add').addEventListener('click', () => {
    reqs.push({ name: `Subnet ${reqs.length + 1}`, hosts: 10 });
    renderReqRows();
    renderVlsm();
    const inputs = $$('.req-row input.name', el.reqList);
    inputs[inputs.length - 1]?.select();
  });

  $('#vlsm-example').addEventListener('click', () => {
    vlsmTouched = true;
    el.vlsmBase.value = EXAMPLE.base;
    reqs = EXAMPLE.reqs.map((r) => ({ ...r }));
    renderReqRows();
    renderVlsm();
  });

  el.vlsmBase.addEventListener('input', () => {
    vlsmTouched = true;
    renderVlsm();
  });
  el.p2p.addEventListener('change', renderVlsm);

  function renderVlsm() {
    const base = S.parseInput(el.vlsmBase.value);
    el.vlsmBase.classList.toggle('is-invalid', !base.ok);
    if (!base.ok) {
      el.vlsmOut.innerHTML = `<div class="vlsm-errors"><p>${esc(base.error)}</p></div>`;
      lastVlsm = null;
      return;
    }
    if (!reqs.length) {
      el.vlsmOut.innerHTML = '<p class="muted">Add at least one subnet to plan.</p>';
      lastVlsm = null;
      return;
    }

    // Colour by the order the user entered them, so colours stay put when sizes change.
    const res = S.vlsm(base.ip, base.prefix, reqs, { p2p: el.p2p.checked });
    if (!res.ok) {
      el.vlsmOut.innerHTML = `<div class="vlsm-errors">${res.errors.map((e) => `<p>${esc(e)}</p>`).join('')}</div>`;
      lastVlsm = null;
      return;
    }
    lastVlsm = res;

    const colour = (a) => PALETTE[a.index % PALETTE.length];
    const pct = (n) => (n / res.baseSize) * 100;
    const blockEnd = res.base + res.baseSize - 1;
    const spare = res.allocations.reduce((s, a) => s + a.wasted, 0);

    const segs =
      res.allocations
        .map(
          (a) => `<div class="seg" style="flex:${a.size};background:${colour(a)}" title="${esc(a.name)} — ${a.cidr} (${fmt(a.usable)} usable)">${pct(a.size) > 9 ? esc(a.name) : ''}</div>`
        )
        .join('') +
      (res.freeAddresses > 0
        ? `<div class="seg free" style="flex:${res.freeAddresses}" title="Free — ${fmt(res.freeAddresses)} addresses">${pct(res.freeAddresses) > 9 ? 'free' : ''}</div>`
        : '');

    el.vlsmOut.innerHTML = `
      <div class="vstats">
        <div class="vstat"><div class="k">Block</div><div class="v">/${res.basePrefix}</div></div>
        <div class="vstat"><div class="k">Allocated</div><div class="v">${fmt(res.used)}</div></div>
        <div class="vstat"><div class="k">Free</div><div class="v">${fmt(res.freeAddresses)}</div></div>
        <div class="vstat"><div class="k">Used</div><div class="v">${(res.utilisation * 100).toFixed(1)}%</div></div>
      </div>
      <div class="vlsm-bar" role="img" aria-label="Address space usage">${segs}</div>
      <div class="bar-scale"><span>${ipStr(res.base)}</span><span>${ipStr(blockEnd)}</span></div>

      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Subnet</th><th class="num">Needs</th><th>Allocated</th><th>Mask</th><th>Usable range</th><th>Broadcast</th><th class="num">Spare</th></tr></thead>
          <tbody>
            ${res.allocations
              .map(
                (a) => `<tr data-cidr="${a.cidr}">
                <td class="name"><span class="dot" style="background:${colour(a)}"></span>${esc(a.name)}</td>
                <td class="num">${fmt(a.hosts)}</td>
                <td>${a.cidr}</td>
                <td>${ipStr(a.mask)}</td>
                <td>${ipStr(a.firstHost)} – ${ipStr(a.lastHost)}</td>
                <td>${a.prefix >= 31 ? '—' : ipStr(a.broadcast)}</td>
                <td class="num">${fmt(a.wasted)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <p class="muted small">${fmt(res.requestedHosts)} hosts requested, ${fmt(spare)} spare host addresses inside the allocated subnets. Click a row to inspect it.</p>
      ${
        res.free.length
          ? `<h3 class="sub-h">Free blocks for future growth</h3><div class="free-list">${res.free.map((f) => `<code>${f.cidr}</code>`).join('')}</div>`
          : '<p class="muted small">The block is fully used — no free space left.</p>'
      }
    `;
  }

  el.vlsmOut.addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-cidr]');
    if (!row) return;
    loadCidr(row.dataset.cidr);
    showTab('calc');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  $('#vlsm-csv').addEventListener('click', () => {
    if (!lastVlsm) return toast('Fix the errors first');
    const rows = [['Subnet', 'Hosts needed', 'Allocated', 'Network', 'Mask', 'First usable', 'Last usable', 'Broadcast', 'Usable hosts', 'Spare']];
    lastVlsm.allocations.forEach((a) =>
      rows.push([a.name, a.hosts, a.cidr, ipStr(a.network), ipStr(a.mask), ipStr(a.firstHost), ipStr(a.lastHost), a.prefix >= 31 ? '' : ipStr(a.broadcast), a.usable, a.wasted])
    );
    lastVlsm.free.forEach((f) => rows.push(['(free)', '', f.cidr, ipStr(f.network), ipStr(S.prefixToMask(f.prefix)), '', '', '', '', '']));
    download(`vlsm-${ipStr(lastVlsm.base)}-${lastVlsm.basePrefix}.csv`, rows);
  });

  /* ================= init ================= */

  function init() {
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash && S.parseInput(hash).ok) el.input.value = hash;
    update({ writeHash: false });
    renderReqRows();
    renderVlsm();
    movePill(false);
    if (document.fonts) document.fonts.ready.then(() => movePill(false));
  }

  window.addEventListener('hashchange', () => {
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash && hash !== `${ipStr(state.ip)}/${state.prefix}` && S.parseInput(hash).ok) {
      el.input.value = hash;
      update({ writeHash: false });
    }
  });

  init();
})();
