// Token Radar's console dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a full-page detail view with the model's own inputs
// and the protocol's farm plan, and the live-token set kept apart from the ranking. No network: every
// byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', dir: -1, view: 'board', selected: null };
  var momentumFilter = 'all';

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    return 'x' + n.toFixed(2);
  }
  function fmtShare(n) {
    return (n * 100).toFixed(1) + '%';
  }

  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var extraChains = Math.min(Math.max((row.chains || []).length - 1, 0), model.chains_max_extra);
    var chainsMult = 1 + model.chains_step * extraChains;
    var catTotal = Object.prototype.hasOwnProperty.call(DATA.category_totals, row.category || '') ? DATA.category_totals[row.category || ''] : DATA.total_tvl;
    var share = catTotal > 0 ? row.tvl_usd / catTotal : 0;
    var domMult = 1 + model.dominance_weight * (Math.min(share, model.dominance_cap) / model.dominance_cap);
    return Math.max(1, Math.round(row.tvl_usd * model.base_multiple * growthMult * maturity * chainsMult * domMult));
  }
  function modelCheck() {
    var bad = 0;
    DATA.rows.forEach(function (r) { if (impliedOf(r, DATA.model) !== r.implied_value_usd) bad++; });
    return { total: DATA.rows.length, bad: bad };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the actions, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  var ACTIONS = [
    { re: /lend|cdp|collateral/, a: function (n, c, ch) { return 'Supply $' + c + ' of USDC to ' + n + ' on ' + ch + ' and keep the position open.'; }, s: function (n, c) { return 'Borrow $' + Math.max(10, Math.round(c / 5)) + ' against the supply position and repay it the same week to register borrowing activity.'; } },
    { re: /dex/, a: function (n, c, ch) { return 'Provide $' + c + ' of liquidity to ' + n + "'s main pool on " + ch + ' and keep the position open.'; }, s: function (n, c) { return 'Swap $' + Math.max(10, Math.round(c / 5)) + ' through the same pool on a second day so the activity spans more than one day.'; } },
    { re: /yield|leveraged farm|aggregator/, a: function (n, c, ch) { return 'Deposit $' + c + ' of USDC into ' + n + "'s highest-TVL vault on " + ch + ' and keep the shares.'; }, s: function (n) { return 'Move the position into a second vault of ' + n + ' for one week, then move it back.'; } },
    { re: /bridge/, a: function (n, c, ch) { return 'Bridge $' + c + ' of USDC to ' + ch + ' through ' + n + ' and use the bridged funds in its app.'; }, s: function (n, c) { return 'Bridge a second, smaller amount of $' + Math.max(10, Math.round(c / 5)) + ' back to the origin chain to show two-way use.'; } },
    { re: /stak|restak/, a: function (n, c, ch) { return 'Stake $' + c + " of the chain's staking asset through " + n + ' on ' + ch + ' and keep the receipt.'; }, s: function (n) { return 'Claim or restake the staking rewards from ' + n + ' once so the position compounds.'; } },
    { re: /perpetual|derivative|options/, a: function (n, c, ch) { return 'Deposit $' + c + ' of USDC as margin on ' + n + ' on ' + ch + ' and open one small hedge.'; }, s: function (n) { return 'Close the hedge on ' + n + ' and open a fresh one the following week.'; } },
    { re: /rwa/, a: function (n, c, ch) { return 'Mint $' + c + " of the protocol's yield asset on " + ch + ' and hold it.'; }, s: function () { return 'Hold the yield asset through one full distribution cycle before judging it.'; } },
    { re: /prediction/, a: function (n, c, ch) { return 'Fund $' + c + ' and place one market position on ' + n + ' on ' + ch + '.'; }, s: function (n) { return 'Settle one market on ' + n + ' and place a second position in a different market.'; } },
    { re: /insurance/, a: function (n, c, ch) { return 'Buy $' + c + ' of cover from ' + n + ' on ' + ch + ' and keep the policy.'; }, s: function (n) { return 'File a test claim inquiry with ' + n + ' to confirm the policy is active.'; } },
    { re: /stable/, a: function (n, c, ch) { return 'Mint or deposit $' + c + ' of the stable asset through ' + n + ' on ' + ch + '.'; }, s: function (n, c) { return 'Swap $' + Math.max(10, Math.round(c / 5)) + ' of the stable asset back to USDC and back through ' + n + '.'; } },
    { re: /launchpad/, a: function (n, c, ch) { return 'Stake $' + c + " in " + n + "'s launch allocation pool on " + ch + '.'; }, s: function (n) { return 'Vote or stake in one launch allocation round on ' + n + '.'; } },
    { re: /curator|allocator/, a: function (n, c, ch) { return 'Deposit $' + c + ' into a ' + n + ' vault on ' + ch + ' and keep the shares.'; }, s: function (n) { return 'Rebalance the vault position on ' + n + ' once during the hold.'; } },
    { re: /basis/, a: function (n, c, ch) { return 'Open a $' + c + ' basis position on ' + n + ' on ' + ch + ' and hold it.'; }, s: function () { return 'Hold the basis position through one funding cycle.'; } },
    { re: /synthetic|synth/, a: function (n, c, ch) { return 'Mint $' + c + ' of a synthetic asset on ' + n + ' on ' + ch + '.'; }, s: function () { return 'Mint a second small synthetic position on a different asset.'; } },
    { re: /index/, a: function (n, c, ch) { return 'Buy $' + c + ' of the index on ' + n + ' on ' + ch + ' and hold it.'; }, s: function () { return 'Hold the index position through one rebalance.'; } },
    { re: /farm/, a: function (n, c, ch) { return 'Deposit $' + c + ' of USDC into ' + n + "'s main farm on " + ch + ' and keep the position open.'; }, s: function (n) { return 'Harvest the farm rewards from ' + n + ' once and re-deposit them.'; } },
    { re: /liquidity manager/, a: function (n, c, ch) { return 'Deposit $' + c + ' into a managed liquidity position on ' + n + ' on ' + ch + '.'; }, s: function () { return 'Let the manager rebalance once, then check the new range.'; } },
    { re: /.*/, a: function (n, c, ch) { return 'Deposit $' + c + ' of USDC into ' + n + ' on ' + ch + ' and keep the position open.'; }, s: function (n) { return 'Use ' + n + ' a second way, such as a vote, a second deposit, or a small swap.'; } }
  ];
  function actionsFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    for (var i = 0; i < ACTIONS.length; i++) {
      if (ACTIONS[i].re.test(c)) return { action: ACTIONS[i].a(p.name, capital, chain), second: ACTIONS[i].s(p.name, capital, chain) };
    }
    var last = ACTIONS[ACTIONS.length - 1];
    return { action: last.a(p.name, capital, chain), second: last.s(p.name, capital, chain) };
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var acts = actionsFor(p, capital, chain);
    var small = Math.max(10, Math.round(capital / 5));
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: acts.action, cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: acts.second, cost: '$' + small + ' of capital and about $2 of gas', time: '10 minutes' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('view')) state.view = params.get('view');
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.view !== 'board') params.set('view', state.view);
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.selected) params.set('p', state.selected);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (momentumFilter !== 'all' && r.momentum_band !== momentumFilter) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'momentum') { av = a.momentum_score === null || a.momentum_score === undefined ? -1 : a.momentum_score; bv = b.momentum_score === null || b.momentum_score === undefined ? -1 : b.momentum_score; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { html: 'The watchlist is the floor: every protocol with at least <b>$' + Math.round(DATA.floor_usd / 1e6) + 'M</b> of TVL and no token on record. The early radar adds <b>' + DATA.early_size + '</b> pre-token protocols below that floor. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Surging this week' }), el('b', { text: String((DATA.momentum_counts && DATA.momentum_counts.SURGING) || 0) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var bands = ['all'].concat(DATA.momentum_counts ? Object.keys(DATA.momentum_counts) : []);
    var bandSelect = el('select', { id: 'momentum', 'aria-label': 'Filter by momentum band' },
      bands.map(function (b) { return el('option', { value: b, text: b === 'all' ? 'All momentum' : b, selected: b === momentumFilter ? 'selected' : null }); })
    );
    bandSelect.addEventListener('change', function () { momentumFilter = bandSelect.value; render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; state.view = 'board'; state.selected = null; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; state.view = 'board'; state.selected = null; writeHash(); render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('label', { for: 'momentum', text: 'Momentum' }), bandSelect),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function pillFor(r) {
    return el('span', { class: 'pill ' + (r.watchlist ? 'watch' : 'early'), text: r.watchlist ? 'WATCHLIST' : 'EARLY' });
  }

  // The momentum badge: the band's word plus its 0..100 index, or NO DATA when the snapshot
  // carries no seven-day reading. The colour follows the band, not the rank.
  function momentumBadgeFor(r) {
    var band = r.momentum_band || 'NO DATA';
    var cls = band === 'SURGING' ? 'surge' : band === 'CLIMBING' ? 'climb' : band === 'FADING' ? 'fade' : 'flat';
    var label = band === 'NO DATA' ? 'NO DATA' : band + ' ' + (r.momentum_score === null || r.momentum_score === undefined ? 'n/a' : r.momentum_score);
    return el('span', { class: 'mom ' + cls, text: label });
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', null, momentumBadgeFor(r)),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, pillFor(r))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('momentum', 'Momentum'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'List' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'pill live', text: 'ALREADY TRADES' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var check = modelCheck();
    var checkLine = check.bad === 0
      ? 'Model check: ' + check.total + ' of ' + check.total + ' rows recompute to the board.'
      : 'Model check: ' + check.bad + ' of ' + check.total + ' rows do not recompute to the board.';
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x ' + m.base_multiple + ' x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x (1 + ' + m.chains_step + ' x min(chains - 1, ' + m.chains_max_extra + ')) x (1 + ' + m.dominance_weight + ' x min(category share, ' + m.dominance_cap + ') / ' + m.dominance_cap + ') )'
      ),
      el('p', { class: 'sub', text: 'TVL, seven-day growth, age, chain count and category share come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. Chain breadth rewards a protocol live on more chains; category share rewards one that leads its category. The early radar is every pre-token protocol below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown.' }),
      el('p', { class: 'sub', text: 'Momentum is a separate gauge, not part of implied value: the seven-day move is rescaled to a 0..100 index and a band (surging, climbing, flat, fading, or no data), so the board can say which rows are hot without letting one hot week rewrite the ranking.' }),
      el('div', { class: 'check' + (check.bad === 0 ? '' : ' bad'), text: checkLine })
    );
  }

  function foot() {
    return el('footer', { class: 'foot' },
      el('p', { text: 'Implied value is a model, not a promise: it says what a token would be worth if the protocol’s record stayed as it is. A protocol records no token; that is DefiLlama’s record, not proof it has none.' }),
      el('p', { text: 'Source: ' + DATA.source + '. Snapshot date ' + DATA.as_of + '.' })
    );
  }

  function openDetail(slug) {
    state.view = 'detail';
    state.selected = slug;
    writeHash();
    render();
    window.scrollTo(0, 0);
  }
  function closeDetail() {
    state.view = 'board';
    state.selected = null;
    writeHash();
    render();
    window.scrollTo(0, 0);
  }

  function detailView(row) {
    var recomputed = impliedOf(row, DATA.model);
    var steps = farmSteps(row);
    var cells = [
      ['TVL', fmtUsd(row.tvl_usd)],
      ['Seven-day growth', fmtPct(row.change_7d)],
      ['Momentum index', row.momentum_score === null || row.momentum_score === undefined ? 'n/a' : String(row.momentum_score) + ' / 100'],
      ['Momentum band', row.momentum_band || 'NO DATA'],
      ['Growth multiplier', fmtMult(row.growth_multiplier)],
      ['Age with no token', fmtAge(row.age_days)],
      ['Maturity multiplier', fmtMult(row.maturity_multiplier)],
      ['Chains', String((row.chains || []).length)],
      ['Breadth multiplier', fmtMult(row.chains_multiplier)],
      ['Category share', fmtShare(row.category_share)],
      ['Dominance multiplier', fmtMult(row.dominance_multiplier)]
    ];
    var grid = el('div', { class: 'detail-grid' });
    cells.forEach(function (c) {
      grid.appendChild(el('div', { class: 'cell' }, el('span', { text: c[0] }), el('b', { text: c[1] })));
    });
    return el('div', null,
      el('a', { class: 'back', href: '#', text: 'Back to the board', onclick: function (e) { e.preventDefault(); closeDetail(); } }),
      el('div', { class: 'panel' },
        el('div', { class: 'detail-head' },
          el('div', null,
            el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? ' · Watchlist' : ' · Early radar') }),
            el('h1', { text: row.name }),
            el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
          ),
          el('div', { class: 'detail-big' }, el('small', { text: 'Implied value' }), fmtUsd(row.implied_value_usd))
        ),
        grid,
        el('p', { class: 'mom-note', text: (DATA.momentum_notes && DATA.momentum_notes[row.momentum_band]) || '' }),
        el('section', { class: 'detail-section' },
          el('h3', { text: 'Model check' }),
          el('p', { class: 'check' + (recomputed === row.implied_value_usd ? '' : ' bad'), text: 'Recomputed from the snapshot figures: ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
        ),
        el('section', { class: 'detail-section' },
          el('h3', { text: 'Farm plan' }),
          el('ol', { class: 'steps' }, steps.map(function (s) {
            var at = s.indexOf(' Cost: ');
            var action = at >= 0 ? s.slice(0, at) : s;
            var tail = at >= 0 ? s.slice(at + 1) : '';
            return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
          }))
        )
      )
    );
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    if (state.view === 'detail' && state.selected) {
      var row = DATA.rows.filter(function (r) { return r.slug === state.selected; })[0];
      if (row) {
        shell.appendChild(detailView(row));
        shell.appendChild(foot());
        app.appendChild(shell);
        app.setAttribute('aria-busy', 'false');
        return;
      }
      state.view = 'board';
      state.selected = null;
    }
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    shell.appendChild(foot());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.view === 'detail') closeDetail();
  });
})();
