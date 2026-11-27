// Token Radar dashboard. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail view with the
// model's own inputs and the protocol's farm plan, and the Live tab. No network: every
// byte it shows is in data.js. All data reaches the page as text, never as HTML.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var rows = DATA.rows || [];
  var live = DATA.live || [];
  var model = DATA.model || {};
  var watch = {};
  (DATA.watchlist || []).forEach(function (s) { watch[s] = true; });

  var state = { q: '', cat: 'all', chain: 'all', watchOnly: false, tab: 'board', sort: 'implied', dir: -1, sel: null };
  var boardEl = document.getElementById('board');
  var countEl = document.getElementById('count');
  var metaEl = document.getElementById('meta');

  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function usdFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function ageFmt(d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return d + 'd';
  }
  function mult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (Math.round(n * 10000) / 10000).toString();
  }
  function ratio(mcap, tvl) {
    if (mcap === null || mcap === undefined || !tvl) return 'n/a';
    return (mcap / tvl).toFixed(3);
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== null && text !== undefined) n.textContent = text;
    return n;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  // The page recomputes a row from the snapshot figures and the four multipliers the board
  // carries, so the page's code and the board's data are visibly the same arithmetic.
  function recompute(row) {
    var m = row.model || {};
    return Math.max(1, Math.round(row.tvl_usd * (m.base_multiple || 0) * (m.growth_multiplier || 1) * (m.maturity_multiplier || 1) * (m.breadth_multiplier || 1)));
  }

  function sortVal(row, key) {
    switch (key) {
      case 'rank': return row.rank;
      case 'name': return (row.name || '').toLowerCase();
      case 'category': return (row.category || '').toLowerCase();
      case 'tvl': return row.tvl_usd;
      case 'change': return row.change_7d === null || row.change_7d === undefined ? -Infinity : row.change_7d;
      case 'age': return row.age_days === null || row.age_days === undefined ? -Infinity : row.age_days;
      case 'mult': return row.model ? row.model.base_multiple : 0;
      case 'implied': return row.implied_value_usd;
      default: return row.rank;
    }
  }
  function sortRows(list) {
    var key = state.sort, dir = state.dir;
    return list.slice().sort(function (a, b) {
      var va = sortVal(a, key), vb = sortVal(b, key);
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return rows.filter(function (r) {
      if (state.watchOnly && !watch[r.slug]) return false;
      if (state.cat !== 'all' && (r.category || '(none)') !== state.cat) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q && (r.name || '').toLowerCase().indexOf(q) < 0 && (r.slug || '').indexOf(q) < 0) return false;
      return true;
    });
  }

  function th(label, key, cls) {
    var c = el('th', cls || '', label);
    if (key) {
      c.setAttribute('data-sort', key);
      if (state.sort === key) c.textContent = label + (state.dir === 1 ? ' ▲' : ' ▼');
      c.addEventListener('click', function () {
        if (state.sort === key) state.dir = -state.dir;
        else {
          state.sort = key;
          state.dir = (key === 'rank' || key === 'name' || key === 'category') ? 1 : -1;
        }
        render();
      });
    }
    return c;
  }

  function boardTable(list) {
    var wrap = el('div', 'wrap');
    var table = el('table');
    var head = el('tr');
    head.appendChild(th('#', 'rank'));
    head.appendChild(th('Protocol', 'name'));
    head.appendChild(th('Category', 'category'));
    head.appendChild(th('TVL', 'tvl', 'num'));
    head.appendChild(th('7d', 'change', 'num'));
    head.appendChild(th('Age', 'age', 'num'));
    head.appendChild(th('Mult ×', 'mult', 'num'));
    head.appendChild(th('Implied value', 'implied', 'num'));
    table.appendChild(el('thead')).appendChild(head);
    var body = el('tbody');
    list.forEach(function (r) {
      var tr = el('tr');
      if (state.sel === r.slug) tr.className = 'sel';
      tr.addEventListener('click', function () {
        state.sel = state.sel === r.slug ? null : r.slug;
        render();
        if (state.sel) {
          var d = document.getElementById('detail');
          if (d) d.scrollIntoView({ block: 'nearest' });
        }
      });
      tr.appendChild(el('td', 'num', String(r.rank)));
      var name = el('td', 'name');
      name.appendChild(document.createTextNode(r.name + ' '));
      if (watch[r.slug]) {
        var s = el('span', 'star', '★');
        s.setAttribute('title', 'On the watchlist');
        name.appendChild(s);
        name.appendChild(document.createTextNode(' '));
      }
      name.appendChild(el('span', 'slug', r.slug));
      tr.appendChild(name);
      tr.appendChild(el('td', '', r.category || '—'));
      tr.appendChild(el('td', 'num', usd(r.tvl_usd)));
      var ch = el('td', 'num ' + (r.change_7d === null ? 'mut' : r.change_7d >= 0 ? 'pos' : 'neg'), pct(r.change_7d));
      tr.appendChild(ch);
      tr.appendChild(el('td', 'num', ageFmt(r.age_days)));
      tr.appendChild(el('td', 'num', mult(r.model ? r.model.base_multiple : null)));
      tr.appendChild(el('td', 'num', usd(r.implied_value_usd)));
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    return wrap;
  }

  function liveTable() {
    var wrap = el('div', 'wrap');
    var table = el('table');
    var head = el('tr');
    ['#', 'Protocol', 'Category', 'TVL', 'Market cap', 'Mcap / TVL', '7d'].forEach(function (h, i) {
      head.appendChild(el('th', i >= 3 ? 'num' : '', h));
    });
    table.appendChild(el('thead')).appendChild(head);
    var body = el('tbody');
    live.forEach(function (r, i) {
      var tr = el('tr');
      tr.appendChild(el('td', 'num', String(i + 1)));
      var name = el('td', 'name');
      name.appendChild(document.createTextNode(r.name + ' '));
      name.appendChild(el('span', 'slug', r.slug));
      tr.appendChild(name);
      tr.appendChild(el('td', '', r.category || '—'));
      tr.appendChild(el('td', 'num', usd(r.tvl_usd)));
      tr.appendChild(el('td', 'num', usd(r.mcap_usd)));
      tr.appendChild(el('td', 'num', ratio(r.mcap_usd, r.tvl_usd)));
      tr.appendChild(el('td', 'num ' + (r.change_7d === null ? 'mut' : r.change_7d >= 0 ? 'pos' : 'neg'), pct(r.change_7d)));
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    return wrap;
  }

  function bar(label, value, max, note) {
    var box = el('div', 'bar');
    var lab = el('div', 'lab');
    lab.appendChild(el('span', '', label));
    lab.appendChild(el('b', '', mult(value) + (note ? '  ' + note : '')));
    box.appendChild(lab);
    var track = el('div', 'track');
    var fill = el('i');
    fill.style.width = Math.max(2, Math.min(100, (value / max) * 100)).toFixed(1) + '%';
    track.appendChild(fill);
    box.appendChild(track);
    return box;
  }

  function detailView(row) {
    var sec = el('section', 'detail');
    sec.id = 'detail';
    var head = el('header');
    var h = el('h2');
    h.appendChild(el('span', 'rank', '#' + row.rank));
    h.appendChild(document.createTextNode(row.name + ' '));
    if (watch[row.slug]) h.appendChild(el('span', 'star', '★ watchlist'));
    head.appendChild(h);
    head.appendChild(el('span', 'cats', (row.category || 'No category') + ' · ' + (row.chains || []).join(', ')));
    var close = el('button', 'close', 'Close ✕');
    close.setAttribute('type', 'button');
    close.addEventListener('click', function () { state.sel = null; render(); });
    head.appendChild(close);
    sec.appendChild(head);

    var stats = el('div', 'stats');
    [['TVL', usdFull(row.tvl_usd)], ['7-day change', pct(row.change_7d)],
     ['Age', row.age_days === null ? 'unknown' : row.age_days + ' days'],
     ['Implied value', usdFull(row.implied_value_usd)]].forEach(function (kv) {
      var st = el('div', 'stat');
      st.appendChild(el('span', '', kv[0]));
      st.appendChild(el('b', '', kv[1]));
      stats.appendChild(st);
    });
    sec.appendChild(stats);

    sec.appendChild(el('h3', '', 'Model breakdown — ' + (model.version || 'radar-3.0')));
    var m = row.model || {};
    var bars = el('div', 'bars');
    bars.appendChild(bar('Base multiple (peer median)', m.base_multiple, 5, 'clamped 0.05–5'));
    bars.appendChild(bar('Growth multiplier', m.growth_multiplier, 1.6, '7d ' + pct(row.change_7d)));
    bars.appendChild(bar('Maturity multiplier', m.maturity_multiplier, 1, 'age ' + ageFmt(row.age_days)));
    bars.appendChild(bar('Breadth multiplier', m.breadth_multiplier, 1.12, (row.chains || []).length + ' chains'));
    sec.appendChild(bars);
    var f = el('p', 'formula');
    f.appendChild(document.createTextNode('implied = TVL '));
    f.appendChild(el('b', '', usdFull(row.tvl_usd)));
    f.appendChild(document.createTextNode(' × base '));
    f.appendChild(el('b', '', mult(m.base_multiple)));
    f.appendChild(document.createTextNode(' × growth '));
    f.appendChild(el('b', '', mult(m.growth_multiplier)));
    f.appendChild(document.createTextNode(' × maturity '));
    f.appendChild(el('b', '', mult(m.maturity_multiplier)));
    f.appendChild(document.createTextNode(' × breadth '));
    f.appendChild(el('b', '', mult(m.breadth_multiplier)));
    f.appendChild(document.createTextNode('  =  '));
    f.appendChild(el('b', '', usdFull(row.implied_value_usd)));
    sec.appendChild(f);
    var re = recompute(row);
    var diff = row.implied_value_usd ? Math.abs(re - row.implied_value_usd) / row.implied_value_usd * 100 : 0;
    sec.appendChild(el('p', 'checkline', 'Check: this page recomputes ' + usdFull(re) + ' from the same four multipliers — within ' + diff.toFixed(2) + '% of the board.'));

    var comps = row.comparables || [];
    var compGlobal = comps.length > 0 && comps.every(function (c) { return c.scope === 'global'; });
    sec.appendChild(el('h3', '', compGlobal
      ? 'Comparables — no live-token peer in ' + (row.category || 'this category') + '; closest live-token protocols by TVL'
      : 'Comparables — live-token peers in ' + (row.category || 'this category')));
    var rm = row.model || {};
    if (rm.peer_source === 'global') {
      var pc = rm.peer_count || 0;
      sec.appendChild(el('p', 'note', (row.category || 'This category') + ' has ' + pc + ' live-token peer' + (pc === 1 ? '' : 's') + ' — fewer than the ' + (model.peer_min_count || 3) + ' needed for a category multiple, so the global median (' + mult(DATA.peer_global) + ') sets the base multiple.'));
    }
    if (comps.length === 0) {
      sec.appendChild(el('p', 'note', 'No live-token protocol in this category records a market cap to compare against.'));
    } else {
      var wrap = el('div', 'wrap');
      var t = el('table', 'mini');
      var hr = el('tr');
      ['Protocol', 'TVL', 'Market cap', 'Mcap / TVL'].forEach(function (x, i) { hr.appendChild(el('th', i > 0 ? 'num' : '', x)); });
      t.appendChild(el('thead')).appendChild(hr);
      var tb = el('tbody');
      row.comparables.forEach(function (c) {
        var tr = el('tr');
        tr.appendChild(el('td', '', c.name));
        tr.appendChild(el('td', 'num', usd(c.tvl_usd)));
        tr.appendChild(el('td', 'num', usd(c.mcap_usd)));
        tr.appendChild(el('td', 'num', ratio(c.mcap_usd, c.tvl_usd)));
        tb.appendChild(tr);
      });
      t.appendChild(tb);
      wrap.appendChild(t);
      sec.appendChild(wrap);
    }

    sec.appendChild(el('h3', '', 'Farm plan — seven steps'));
    var ol = el('ol', 'farm');
    (row.farm_steps || []).forEach(function (s) { ol.appendChild(el('li', '', s)); });
    sec.appendChild(ol);
    return sec;
  }

  function methodology() {
    var sec = document.getElementById('method');
    clear(sec);
    sec.appendChild(el('h2', '', 'How ' + model.version + ' values a protocol'));
    var intro = el('p', '', 'Every row is a protocol that records no token. The board ranks all ' + rows.length + ' of them the snapshot holds — the ' + (DATA.watchlist_size || 0) + ' on the watchlist, which is the floor, never the ceiling, plus every other rankable protocol above and below it. A protocol is rankable when it records no token and is not a wrapped, staked or bridged product of a token that already trades, not an exchange, and its name carries no version marker. No protocol name is ever special-cased.');
    sec.appendChild(intro);
    var ul = el('ul');
    [
      'Base multiple: the median market-cap-to-TVL ratio of the live-token protocols in the same category; the global median (' + mult(DATA.peer_global) + ') when a category has fewer than ' + model.peer_min_count + ' live peers. Clamped to [' + model.peer_clamp_low + ', ' + model.peer_clamp_high + ']. Wrapped, staked and bridged products never count as peers.',
      'Comparables: the live-token peers in the same category, by TVL — the same peer rule as the multiple, so a detail view never shows as a peer what the model refused as one; a category with no qualifying peer shows the closest live-token protocols by TVL, marked global.',
      'Farm plans: seven steps per protocol, each with a cost and a time, derived from its category family, chains, TVL and age — ending in a risk check for its own family.',
      'Growth: 1 + clamp(7-day TVL change, ' + model.growth_floor + '%, ' + model.growth_cap + '%) / 100 × ' + model.growth_weight + '. A missing 7-day change counts as 0.',
      'Maturity: ' + model.maturity_floor + ' + min(age in days, ' + model.maturity_days + ') / ' + model.maturity_days + ' × ' + model.maturity_range + '. Age unknown counts as ' + model.unknown_age_days + ' days.',
      'Breadth: 1 + min(chains − 1, ' + model.breadth_max_extra + ') × ' + model.breadth_step + '.',
      'Implied value = TVL × base multiple × growth × maturity × breadth, rounded to whole dollars.',
      'Live-token protocols are never ranked: they are set aside in the Live tab at the market\'s own values, with their mcap/TVL ratios — the same ratios the base multiples come from.'
    ].forEach(function (s) { ul.appendChild(el('li', '', s)); });
    sec.appendChild(ul);
    var note = el('p', 'note', 'Snapshot as of ' + DATA.as_of + ' · watchlist floor $' + (DATA.floor_usd || 0).toLocaleString('en-US') + ' TVL · ' + rows.length + ' ranked · ' + live.length + ' live set aside. An implied value is this entry\'s own claim from the snapshot\'s figures, never a prediction that a token launches.');
    sec.appendChild(note);
  }

  function render() {
    metaEl.textContent = 'Snapshot as of ' + DATA.as_of + ' · ' + rows.length + ' ranked · ' + (DATA.watchlist_size || 0) + ' on the watchlist · ' + live.length + ' live set aside';
    var line = document.getElementById('modelline');
    if (line) line.textContent = 'Implied = TVL × peer multiple × growth × maturity × breadth — the peer multiple is the live-token mcap/TVL median of the category (global ' + mult(DATA.peer_global) + ' when a category has fewer than ' + (model.peer_min_count || 3) + ' live peers).';
    var tabs = document.querySelectorAll('#tabs button');
    tabs.forEach(function (b) { b.className = b.getAttribute('data-tab') === state.tab ? 'on' : ''; });
    var filters = document.getElementById('filters');
    filters.style.display = state.tab === 'board' ? '' : 'none';
    clear(boardEl);
    boardEl.setAttribute('aria-busy', 'false');
    if (state.tab === 'live') {
      countEl.textContent = live.length + ' live tokens · not ranked';
      boardEl.appendChild(el('p', 'note', 'Tokens that already trade, by market cap. They are not ranked here: the market has already priced them. Their mcap/TVL ratios are the peer multiples the pre-token board is valued from (wrapped, staked and bridged products excluded from the peer set).'));
      boardEl.appendChild(liveTable());
      return;
    }
    var list = sortRows(filtered());
    countEl.textContent = 'Showing ' + list.length + ' of ' + rows.length + (state.watchOnly ? ' · watchlist only' : '');
    if (list.length === 0) {
      boardEl.appendChild(el('p', 'note', 'No protocol matches these filters. Clear the search or widen the category and chain.'));
      return;
    }
    boardEl.appendChild(boardTable(list));
    if (state.sel) {
      var row = null;
      rows.forEach(function (r) { if (r.slug === state.sel) row = r; });
      if (row) boardEl.appendChild(detailView(row));
      else state.sel = null;
    }
  }

  function fillOptions() {
    var cats = {}, chains = {};
    rows.forEach(function (r) {
      cats[r.category || '(none)'] = true;
      (r.chains || []).forEach(function (c) { chains[c] = true; });
    });
    var catSel = document.getElementById('cat');
    Object.keys(cats).sort().forEach(function (c) {
      var o = el('option', '', c);
      o.value = c;
      catSel.appendChild(o);
    });
    var chSel = document.getElementById('chain');
    Object.keys(chains).sort().forEach(function (c) {
      var o = el('option', '', c);
      o.value = c;
      chSel.appendChild(o);
    });
  }

  document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; render(); });
  document.getElementById('cat').addEventListener('change', function (e) { state.cat = e.target.value; render(); });
  document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; render(); });
  document.getElementById('watch').addEventListener('change', function (e) { state.watchOnly = e.target.checked; render(); });
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { state.tab = b.getAttribute('data-tab'); render(); });
  });

  fillOptions();
  methodology();
  render();
})();
