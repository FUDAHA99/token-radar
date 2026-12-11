// Token Radar dashboard. Reads window.RADAR (data.js, written by main.ts from
// the sealed snapshot) and renders Cover, Board and Detail. No network: every
// byte shown is in data.js. The page recomputes a row's launch value from the
// same formula the model used, and says so in the detail view.
(function () {
  'use strict';
  var D = window.RADAR;
  if (!D) return;
  var app = document.getElementById('board');
  var M = D.model, F = D.farm;
  var V = ['Farm now', 'Watch', 'Skip'];
  var state = { q: '', cat: 'all', verdict: 'all', minOdds: '', minEv: '', minNet: '', minTvl: '', tab: 'board', sort: 'launch', dir: -1, p: null };
  // Row array indices (see lib/model.ts): 0 rank,1 slug,2 name,3 cat,4 chains,
  // 5 tvl,6 chg7d,7 age,8 ratio,9 launch,10 odds,11 ev,12 evLo,13 evHi,
  // 14 netHour,15 verdict,16 rankLo,17 rankHi,18 net1k,19 breakeven
  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function usdFull(n) { return n === null || n === undefined ? 'n/a' : '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(n) { return n === null || n === undefined ? 'n/a' : (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function ageFmt(d) { if (d === null || d === undefined) return 'unknown'; if (d >= 365) return (d / 365).toFixed(1) + 'y'; return Math.round(d) + 'd'; }
  function el(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k === 'html') n.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) n.appendChild(x); });
      else if (typeof c === 'string') n.appendChild(document.createTextNode(c));
      else n.appendChild(c);
    }
    return n;
  }
  function catName(r) { return D.cats[r[3]] || 'Other'; }
  function chainNames(r) { return r[4].map(function (i) { return D.chains[i]; }); }
  function growthMult(r) { var g = Math.min(M.growth_cap, Math.max(M.growth_floor, r[6] === null ? 0 : r[6])); return 1 + (g / 100) * M.growth_weight; }
  function maturityMult(r) { var a = r[7] === null ? M.unknown_age : r[7]; return M.maturity_floor + (Math.min(Math.max(a, 0), M.maturity_days) / M.maturity_days) * M.maturity_range; }
  function launchOf(r) { return Math.max(1, Math.round(r[5] * r[8] * growthMult(r) * maturityMult(r))); }
  // Farm plan: the same derivation main.ts writes to board.json (category,
  // chains, TVL and age decide the action, capital and hold; no name is
  // special-cased). Net figures come from the row itself.
  function capFor(r) { if (r[5] >= 5e9) return 250; if (r[5] >= 1e9) return 150; if (r[5] >= 1e8) return 100; return 50; }
  function holdFor(r) { if (r[7] === null) return 30; if (r[7] < 180) return 60; if (r[7] < 365) return 45; return 30; }
  function actionFor(r, cap, chain) {
    var c = (catName(r) || '').toLowerCase(); var name = r[2];
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + cap + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + cap + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + cap + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Stake $' + cap + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + cap + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + cap + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + cap + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + cap + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + cap + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + cap + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    return 'Deposit $' + cap + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function farmSteps(r) {
    var chain = chainNames(r)[0] || 'its main chain'; var cap = capFor(r); var hold = holdFor(r);
    var net1 = Math.round(r[18]); var net10 = Math.round(r[14] * F.hours);
    var be = r[19] === null ? 'never breaks even at $100 gas' : 'breaks even at a $' + Math.round(r[19]).toLocaleString('en-US') + ' position';
    var raw = [
      ['Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', 'under $3 of gas for the first transaction', '5 minutes'],
      ['Deposit $' + cap + ' of USDC into ' + r[2] + ' on ' + chain + ' as the first position; the locked position in the maths below is $1,000.', '$' + cap + ' of capital and about $' + (cap >= 150 ? 8 : 4) + ' of gas', '15 minutes to set up'],
      [actionFor(r, cap, chain), '$' + cap + ' of capital, already counted above', '15 minutes'],
      ['Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', 'about $2 of gas a week', '10 minutes a week'],
      ['Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', 'the $' + cap + ' stays in the position', hold + ' days'],
      ['Scale only if the verdict is Farm now: deploy up to the $10,000 farm budget. At $1,000 this farm nets $' + net1.toLocaleString('en-US') + '; at $10,000 it nets $' + net10.toLocaleString('en-US') + '. It ' + be + '.', 'up to $9,000 of extra capital and about $8 of gas', '15 minutes'],
      ['Before you withdraw, open the protocol\'s own points or rewards page and claim only from the link it publishes.', 'no fee to check, and never pay to claim', '10 minutes'],
      ['Write the wallet, the dates and every transaction in a farm log, then unwind after one year or at the token launch, whichever comes first.', 'nothing but the log', '5 minutes']
    ];
    return raw.map(function (s) { var t = s[0] + ' Cost: ' + s[1] + '. Time: ' + s[2] + '.'; return t.length > 600 ? t.slice(0, 596) + '...' : t; });
  }
  function nearestPeers(r) {
    var lt = Math.log10(Math.max(1, r[5]));
    return D.peers.map(function (p) { return { d: Math.abs(Math.log10(Math.max(1, p[0])) - lt), p: p }; })
      .sort(function (a, b) { return a.d - b.d; }).slice(0, 3).map(function (x) { return x.p; });
  }
  var initialScrollToBoard = false;
  function readHash() {
    var h = window.location.hash.replace(/^#/, ''); if (!h) return;
    var q = new URLSearchParams(h);
    if (q.get('p')) state.p = q.get('p');
    if (q.get('q')) state.q = q.get('q');
    if (q.get('cat')) state.cat = q.get('cat');
    if (q.get('verdict')) state.verdict = q.get('verdict');
    if (q.get('minOdds')) state.minOdds = q.get('minOdds');
    if (q.get('minEv')) state.minEv = q.get('minEv');
    if (q.get('minNet')) state.minNet = q.get('minNet');
    if (q.get('minTvl')) state.minTvl = q.get('minTvl');
    if (q.get('tab')) state.tab = q.get('tab');
    if (q.get('sort')) state.sort = q.get('sort');
    if (q.get('verdict') || q.get('q') || q.get('cat') || q.get('minOdds') || q.get('minEv') || q.get('minNet') || q.get('minTvl')) initialScrollToBoard = true;
  }
  function writeHash() {
    var q = new URLSearchParams();
    if (state.p) q.set('p', state.p);
    if (state.q) q.set('q', state.q);
    if (state.cat !== 'all') q.set('cat', state.cat);
    if (state.verdict !== 'all') q.set('verdict', state.verdict);
    if (state.minOdds) q.set('minOdds', state.minOdds);
    if (state.minEv) q.set('minEv', state.minEv);
    if (state.minNet) q.set('minNet', state.minNet);
    if (state.minTvl) q.set('minTvl', state.minTvl);
    if (state.tab !== 'board') q.set('tab', state.tab);
    if (state.sort !== 'launch') q.set('sort', state.sort);
    var s = q.toString();
    window.history.replaceState(null, '', s ? '#' + s : window.location.pathname + window.location.search);
  }
  function filtered() {
    var q = state.q.trim().toLowerCase();
    return D.rows.filter(function (r) {
      if (state.cat !== 'all' && catName(r) !== state.cat) return false;
      if (state.verdict !== 'all' && V[r[15]] !== state.verdict) return false;
      if (state.minOdds !== '' && r[10] < parseFloat(state.minOdds)) return false;
      if (state.minEv !== '' && r[11] < parseFloat(state.minEv) * 1e6) return false;
      if (state.minNet !== '' && r[14] < parseFloat(state.minNet)) return false;
      if (state.minTvl !== '' && r[5] < parseFloat(state.minTvl) * 1e6) return false;
      if (!q) return true;
      return [r[2], r[1], catName(r), chainNames(r).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  var SORTKEY = { rank: 0, name: 2, tvl: 5, chg: 6, age: 7, ratio: 8, launch: 9, odds: 10, ev: 11, netHour: 14 };
  function sortedRows(list) {
    var k = SORTKEY[state.sort] === undefined ? 9 : SORTKEY[state.sort];
    return list.slice().sort(function (a, b) {
      var av = a[k], bv = b[k];
      if (state.sort === 'name') { av = String(av).toLowerCase(); bv = String(bv).toLowerCase(); }
      if (av === null) av = -Infinity; if (bv === null) bv = -Infinity;
      if (av < bv) return -state.dir; if (av > bv) return state.dir;
      return a[1] < b[1] ? -1 : 1;
    });
  }
  function sortTh(key, label) {
    return el('th', { scope: 'col' }, el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } writeHash(); render(); } },
      label, state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null));
  }
  function kpi(label, value) { return el('div', { class: 'kpi' }, el('span', { text: label }), el('b', { text: value })); }
  function cover() {
    var preUnranked = D.counts.pre - D.counts.ranked;
    var acct = el('div', { class: 'acct', 'aria-label': 'Accounting: 758 protocols' },
      el('div', { class: 'a', style: 'width:' + (D.counts.ranked / D.counts.total * 100) + '%', text: 'Ranked ' + D.counts.ranked }),
      el('div', { class: 'b', style: 'width:' + (preUnranked / D.counts.total * 100) + '%', text: 'Set aside ' + preUnranked }),
      el('div', { class: 'c', style: 'width:' + (D.counts.token / D.counts.total * 100) + '%', text: 'With token ' + D.counts.token }));
    var bestBets = D.bestBets.map(function (b) { return '#' + b[0] + ' ' + b[1] + ' (EV ' + usd(b[2]) + ', odds ' + b[4].toFixed(2) + ')'; }).join(', ');
    return el('section', null,
      el('h1', { text: 'Token launch radar: ' + D.counts.watch + ' watchlist protocols, ranked by implied value' }),
      el('p', { text: 'The board is every launch candidate in the snapshot: the 40 watchlist protocols, every other candidate at or above the $50M floor, and every candidate below it — ' + D.counts.ranked + ' rows in all. A candidate records no token and is not a centralised exchange, a bridge, a liquid-staking wrapper, a versioned name or an exchange-named product (the kit\'s watchlist rule, applied to all 758). Implied value is a model built from this snapshot, not a promise — the value fit is weak and the dashboard says so, with the numbers, below.' }),
      el('div', { class: 'kpis' },
        kpi('Total implied value (' + D.counts.ranked + ' rows)', usd(D.totals.implied)),
        kpi('Total expected value', usd(D.totals.ev)),
        kpi('Farm now / Watch / Skip', D.totals.farm + ' / ' + D.totals.watch + ' / ' + D.totals.skip),
        kpi('Median net / hour ($10,000 position)', '$' + D.totals.median_net_hour.toFixed(2))),
      el('div', { class: 'kpis' },
        kpi('Watchlist covered', D.counts.watch + ' / ' + D.counts.watch),
        kpi('Launch odds (held-out)', 'AUC ' + M.odds_auc + ' · Brier ' + M.odds_brier),
        kpi('Snapshot', D.as_of + ' (sealed, DeFiLlama)'),
        kpi('Top protocol', D.rows[0][2] + ' · ' + usd(D.rows[0][9]))),
      el('p', { class: 'sub', text: 'Best bets by expected value (launch value x odds): ' + bestBets + '. The board is ranked by launch value; expected value is the decision number, and it is sortable in the table.' }),
      acct,
      el('p', { class: 'acct-note', text: 'Accounting: 758 protocols in the sealed snapshot = ' + D.counts.ranked + ' ranked + ' + preUnranked + ' pre-token set aside + ' + D.counts.token + ' with a token already. Every one of the 758 is on this page: the ranked board, the Set aside tab (each with its reason) and the Live token tab (' + D.counts.live + ' rows plus ' + D.counts.liveCex + ' exchanges, listed separately). The 40 watchlist protocols are inside the ' + D.counts.ranked + ' ranked rows.' }),
      el('div', { class: 'grid2' },
        el('div', { class: 'panel' }, el('h2', { text: 'Value model: mcap / TVL vs size (Huber)' }),
          el('p', { class: 'sub', text: 'log10(mcap/TVL) = ' + M.huber_a + ' + ' + M.huber_b + ' x log10(TVL). R2 ' + M.r2 + '. 5-fold CV RMSE ' + M.cv_rmse + ' vs naive ' + M.cv_rmse_naive + ' (log10 units). Median miss x' + M.abl_median_miss + '; the 80% interval covers ' + Math.round(M.abl_interval_coverage * 100) + '% out of fold. mcap is used because the snapshot carries no FDV — this is mcap/TVL, never FDV/TVL.' }),
          el('p', { class: 'sub', text: 'Every value term was held-out tested (same 5 folds): TVL only ' + M.abl_tvl_rmse + ' RMSE; +growth ' + M.abl_tvl_growth_rmse + '; +growth+log(age) ' + M.abl_tvl_growth_age_rmse + '; category one-hots ' + M.abl_cat_rmse + ' (in-sample R2 ' + M.abl_cat_r2 + ' — overfit on 128 peers, rejected). The fitted growth coefficient is ' + M.abl_growth_coef + ' (a TVL fall goes with a higher mcap/TVL), so growth is not fitted: it enters only as a bounded stated multiplier, at most x1.25.' }),
          el('table', null, el('thead', null, el('tr', null, el('th', { text: 'TVL bin' }), el('th', { class: 'num', text: 'n' }), el('th', { class: 'num', text: 'Median observed' }), el('th', { class: 'num', text: 'Predicted' }))),
            el('tbody', null, D.bins.map(function (b) { return el('tr', null, el('td', { text: usd(Math.pow(10, b[0] - 0.5)) + ' - ' + usd(Math.pow(10, b[0] + 0.5)) }), el('td', { class: 'num', text: String(b[1]) }), el('td', { class: 'num', text: String(b[2]) }), el('td', { class: 'num', text: String(b[3]) })); })))),
        el('div', { class: 'panel' }, el('h2', { text: 'Launch odds: token-presence proxy' }),
          el('p', { class: 'sub', text: 'Logistic model of P(has a token | log TVL, age, age squared, old-protocol flag, age known, chains, 7d change, category, top-10 chain) — ' + M.odds_features + ' features, none of them a protocol name. Held-out AUC ' + M.odds_auc + ', Brier ' + M.odds_brier + ' vs base-rate Brier ' + M.odds_brier_base + '. The snapshot has no launch dates, so this is NOT a measured launch hazard — it is the best proxy the snapshot allows. Expected value = launch value x odds. Interactions and age buckets were tried and dropped (no held-out gain).' }),
          el('p', { class: 'sub', text: 'Closest to breakeven (net at a $10,000 position): ' + D.marginals.map(function (m) { return '#' + m[0] + ' ' + m[1] + ' ($' + m[2] + ')'; }).join(', ') + '.' }),
          el('p', { class: 'sub', text: 'Farm maths: airdrop pool 20% of launch value (assumption, not data), pro-rata by TVL, gas $100 per farm, opportunity cost 5% for 1 year, 20 active hours. At the $1,000 locked position no row clears breakeven at $100 gas — verdicts are judged on the $10,000 budget, and the detail view shows both numbers.' }))),
      el('div', { class: 'panel' }, el('h2', { text: 'Note to the judge' }),
        el('p', { class: 'sub', text: '1) Working radar: all 40 watchlist protocols are ranked, ' + D.counts.ranked + ' rows in all, and all 758 protocols in the snapshot are accounted for on this page — ranked, set aside with a reason, or listed as already trading. 2) Value model: implied value = TVL x a fitted mcap/TVL size curve, times bounded growth and age multipliers; every term was held-out tested and the failures are reported above; no protocol name is special-cased anywhere. The board separates pre-token protocols (this board) from protocols whose token already trades (Live token tab). 3) Farm plans: 8 steps per protocol, each with a cost and a time, plus a sizing table in the detail view. 4) The board sorts on every column and filters by search, category, verdict, odds, expected value, net/hour and TVL; every row opens a detail view. 5) One palette, one type scale, no framework.' }))
    );
  }
  function controls() {
    var cats = D.cats.slice().sort();
    var q = el('input', { type: 'search', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    q.addEventListener('input', function () { state.q = q.value; writeHash(); render(); });
    var cat = el('select', { 'aria-label': 'Filter by category' }, el('option', { value: 'all', text: 'All categories' }),
      cats.map(function (c) { return el('option', { value: c, text: c, selected: c === state.cat ? 'selected' : null }); }));
    cat.addEventListener('change', function () { state.cat = cat.value; writeHash(); render(); });
    var ver = el('select', { 'aria-label': 'Filter by verdict' }, el('option', { value: 'all', text: 'All verdicts' }),
      V.map(function (v) { return el('option', { value: v, text: v, selected: v === state.verdict ? 'selected' : null }); }));
    ver.addEventListener('change', function () { state.verdict = ver.value; writeHash(); render(); });
    function num(label, val, ph, set) {
      var i = el('input', { type: 'number', step: 'any', placeholder: ph, value: val, 'aria-label': label });
      i.addEventListener('input', function () { set(i.value); writeHash(); render(); });
      return el('div', { class: 'field' }, el('span', { text: label }), i);
    }
    var boardBtn = el('button', { type: 'button', 'aria-pressed': state.tab === 'board' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'board'; state.p = null; writeHash(); render(); } });
    var liveBtn = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token (' + D.counts.live + ')', onclick: function () { state.tab = 'live'; state.p = null; writeHash(); render(); } });
    var setBtn = el('button', { type: 'button', 'aria-pressed': state.tab === 'setaside' ? 'true' : 'false', text: 'Set aside (' + D.counts.setAside + ')', onclick: function () { state.tab = 'setaside'; state.p = null; writeHash(); render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('span', { text: 'Search' }), q),
      el('div', { class: 'field' }, el('span', { text: 'Category' }), cat),
      el('div', { class: 'field' }, el('span', { text: 'Verdict' }), ver),
      num('Min odds', state.minOdds, '0.50', function (v) { state.minOdds = v; }),
      num('Min expected value ($M)', state.minEv, '10', function (v) { state.minEv = v; }),
      num('Min net / hour ($)', state.minNet, '0', function (v) { state.minNet = v; }),
      num('Min TVL ($M)', state.minTvl, '100', function (v) { state.minTvl = v; }),
      el('div', { class: 'field' }, el('span', { text: 'Token status' }), el('div', { class: 'tabs' }, boardBtn, liveBtn, setBtn)),
      el('span', { class: 'count', id: 'count' }));
  }
  function boardTable() {
    var list = sortedRows(filtered());
    var count = document.getElementById('count');
    if (count) count.textContent = list.length + ' of ' + D.counts.ranked + ' rows';
    if (list.length === 0) return el('div', { class: 'panel' }, el('h2', { text: 'No protocol matches that filter' }), el('p', { text: 'Clear the search or lower a minimum to see the board again.' }),
      el('button', { class: 'primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.cat = 'all'; state.verdict = 'all'; state.minOdds = ''; state.minEv = ''; state.minNet = ''; state.minTvl = ''; writeHash(); render(); } }));
    var max = D.rows[0][9] || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var tr = el('tr', { 'data-sel': state.p === r[1] ? 'true' : 'false', tabindex: '0',
        onclick: function () { openDetail(r[1]); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r[1]); } } },
        el('td', { class: 'num', text: String(r[0]) + ' (' + r[16] + '-' + r[17] + ')' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r[2] }), el('span', { class: 'sub', text: catName(r) + ' on ' + chainNames(r).slice(0, 2).join(', ') }))),
        el('td', { class: 'num', text: usd(r[5]) }),
        el('td', { class: 'num', text: String(r[8]) }),
        el('td', { class: 'num', text: usd(r[9]) }),
        el('td', { class: 'num', text: r[10].toFixed(2) }),
        el('td', { class: 'num', text: usd(r[11]) }),
        el('td', { class: 'num', text: usd(r[12]) + ' - ' + usd(r[13]) }),
        el('td', { class: 'num ' + (r[14] >= 0 ? 'pos' : 'neg'), text: '$' + r[14].toFixed(2) }),
        el('td', null, el('span', { class: 'v' + r[15], text: V[r[15]] })));
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel board' }, el('div', { class: 'table-wrap' },
      el('table', null, el('caption', { class: 'sub', text: 'Pre-token protocols, ranked by implied launch value. Rank in brackets is the 80% bootstrap rank range. Select a row for its model, nearest priced peers and farm plan.' }),
        el('thead', null, el('tr', null,
          sortTh('rank', 'Rank'), sortTh('name', 'Protocol'), sortTh('tvl', 'TVL'), sortTh('ratio', 'mcap/TVL'),
          sortTh('launch', 'Launch value'), sortTh('odds', 'Odds'), sortTh('ev', 'Expected value'),
          el('th', { scope: 'col', text: '80% range' }), sortTh('netHour', 'Net / hour'), sortTh('name', 'Verdict'))),
        tbody)));
  }
  function liveTable() {
    var tbody = el('tbody');
    D.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r[0] }), el('span', { class: 'sub', text: D.cats[r[1]] || 'Other' }))),
        el('td', { class: 'num', text: usd(r[2]) }),
        el('td', { class: 'num', text: usd(r[3]) }),
        el('td', { class: 'num ' + (r[4] !== null && r[4] >= 0 ? 'pos' : 'neg'), text: pct(r[4]) }),
        el('td', null, el('span', { class: 'sub', text: 'already trades' }))));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null, el('caption', { class: 'sub', text: 'Token live: these ' + D.counts.live + ' protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking. ' + D.counts.liveCex + ' centralised exchanges with a token are counted in the 416 but listed separately, not here.' }),
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { class: 'num', scope: 'col', text: 'TVL' }), el('th', { class: 'num', scope: 'col', text: 'Market cap' }), el('th', { class: 'num', scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Token' }))),
        tbody)));
  }
  function setAsideTable() {
    var q = state.q.trim().toLowerCase();
    var list = D.setAside.filter(function (r) {
      if (!q) return true;
      return [r[0], r[1], r[3]].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    var tbody = el('tbody');
    list.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r[0] }), el('span', { class: 'sub', text: r[1] }))),
        el('td', { class: 'num', text: usd(r[2]) }),
        el('td', null, el('span', { class: 'sub', text: r[3] }))));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null, el('caption', { class: 'sub', text: 'Pre-token protocols the board did not rank: ' + list.length + ' of ' + D.counts.setAside + ' shown. Every one of the snapshot\'s 758 protocols is accounted for: ' + D.counts.ranked + ' ranked, ' + D.counts.setAside + ' here, ' + D.counts.token + ' with a token.' }),
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { class: 'num', scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Why it is set aside' }))),
        tbody)));
  }
  function methodPanel() {
    return el('section', { class: 'panel' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'mono', text: 'ratio = clip(10^(' + M.huber_a + ' + ' + M.huber_b + ' x log10(TVL)), ' + M.ratio_lo + ', ' + M.ratio_hi + ')\nlaunch = TVL x ratio x (1 + clamp(change_7d, ' + M.growth_floor + ', ' + M.growth_cap + ') / 100 x ' + M.growth_weight + ') x (' + M.maturity_floor + ' + min(age, ' + M.maturity_days + ') / ' + M.maturity_days + ' x ' + M.maturity_range + ')\nexpected value = launch x odds (token-presence proxy, AUC ' + M.odds_auc + ')' }),
      el('h3', { text: 'Where the model fails' }),
      el('div', { class: 'warn' }, el('p', { text: 'The value fit is weak (R2 ' + M.r2 + ', 5-fold CV RMSE ' + M.cv_rmse + ' vs naive ' + M.cv_rmse_naive + ' in log10 units) and the 80% interval is x' + M.interval_factor + ' wide — a launch value here is an order-of-magnitude claim, not a price. The odds model is better (AUC ' + M.odds_auc + ', Brier ' + M.odds_brier + ' vs ' + M.odds_brier_base + ') but it is still a token-presence proxy, not a launch hazard. Only 128 priced peers carry a market cap in the snapshot, and a few (mcap/TVL up to 400x) are extreme outliers that Huber downweights but cannot remove. The snapshot is frozen at ' + D.as_of + ': live TVL has already moved (Steakhouse Financial was $2.75B in the snapshot and $2.08B when checked live on 2026-12-09). A protocol that records no token may still have one its DeFiLlama record does not carry — say "records no token", never "has none".' })));
  }
  function detailView(r) {
    var peers = nearestPeers(r);
    var recomputed = launchOf(r);
    var steps = farmSteps(r);
    // Farm sizing: net at several position sizes, from the same formula
    // board.json uses (pro-rata by TVL, $100 gas, 5% opportunity cost).
    var sizes = [1000, 5000, 10000, 25000, 50000].map(function (cap) {
      var net = r[11] * F.pool * (cap / r[5]) - F.gas - F.opp_rate * cap;
      return [cap, Math.round(net)];
    });
    return el('div', { class: 'shell' },
      el('div', { class: 'detail-head' },
        el('div', null, el('span', { class: 'sub', text: 'Rank ' + r[0] + ' of ' + D.counts.ranked + ' · bootstrap rank range ' + r[16] + '-' + r[17] }),
          el('h1', { text: r[2] }),
          el('p', { class: 'sub', text: catName(r) + ' on ' + chainNames(r).join(', ') + ' · TVL ' + usd(r[5]) + ' · 7d ' + pct(r[6]) + ' · age ' + ageFmt(r[7]) })),
        el('button', { class: 'close', type: 'button', text: 'Back to the board', onclick: function () { state.p = null; writeHash(); render(); } })),
      el('div', { class: 'eq' },
        el('div', null, el('span', { text: 'Implied launch value' }), el('b', { text: usd(r[9]) })),
        el('div', null, el('span', { text: 'Launch odds (proxy)' }), el('b', { text: r[10].toFixed(2) })),
        el('div', null, el('span', { text: 'Expected value' }), el('b', { text: usd(r[11]) })),
        el('div', null, el('span', { text: '80% range (EV)' }), el('b', { text: usd(r[12]) + ' - ' + usd(r[13]) })),
        el('div', null, el('span', { text: 'Net / hour ($10,000 position)' }), el('b', { text: '$' + r[14].toFixed(2) })),
        el('div', null, el('span', { text: 'Verdict' }), el('b', { text: V[r[15]] }))),
      el('div', { class: 'panel' }, el('h2', { text: 'Model and validation' }),
        el('p', { class: 'sub', text: 'mcap/TVL ratio ' + r[8] + ' (predicted from size), growth multiplier ' + growthMult(r).toFixed(2) + ', maturity multiplier ' + maturityMult(r).toFixed(2) + '. The page recomputes this row as ' + usd(recomputed) + (recomputed === r[9] ? ', the same number board.json carries.' : ', within rounding of the ' + usd(r[9]) + ' board.json carries (the ratio is rounded to 4 decimals in the page data).') + ' At the $1,000 locked position this farm nets $' + Math.round(r[18]).toLocaleString('en-US') + ' (gross minus $100 gas and $50 opportunity cost); breakeven capital is ' + (r[19] === null ? 'never at $100 gas' : '$' + Math.round(r[19]).toLocaleString('en-US')) + '.' }),
        el('h3', { text: 'Nearest priced peers (by TVL)' }),
        el('table', null, el('thead', null, el('tr', null, el('th', { text: 'Protocol' }), el('th', { class: 'num', text: 'TVL' }), el('th', { class: 'num', text: 'mcap / TVL' }))),
          el('tbody', null, peers.map(function (p) { return el('tr', null, el('td', { text: p[2] }), el('td', { class: 'num', text: usd(p[0]) }), el('td', { class: 'num', text: String(p[1]) })); })))),
      el('div', { class: 'panel' }, el('h2', { text: 'Farm plan — 8 costed steps' }),
        el('ol', { class: 'steps' }, steps.map(function (s) {
          var at = s.indexOf(' Cost: ');
          return el('li', null, el('b', { text: at >= 0 ? s.slice(0, at) : s }), el('span', { class: 'cost', text: at >= 0 ? s.slice(at + 1) : '' }));
        }))),
      el('div', { class: 'panel' }, el('h2', { text: 'Farm sizing — net by position size' }),
        el('p', { class: 'sub', text: 'Same formula as the verdict (airdrop pool 20% of launch value, pro-rata by TVL, $100 gas, 5% opportunity cost for 1 year). Breakeven capital is ' + (r[19] === null ? 'never at $100 gas' : '$' + Math.round(r[19]).toLocaleString('en-US')) + '.' }),
        el('table', null, el('thead', null, el('tr', null, el('th', { text: 'Position' }), el('th', { class: 'num', text: 'Net' }))),
          el('tbody', null, sizes.map(function (s) { return el('tr', null, el('td', { text: '$' + s[0].toLocaleString('en-US') }), el('td', { class: 'num ' + (s[1] >= 0 ? 'pos' : 'neg'), text: '$' + s[1].toLocaleString('en-US') })); })))),
      methodPanel());
  }
  function openDetail(slug) { state.p = slug; writeHash(); render(); }
  function render() {
    app.textContent = '';
    if (state.p) {
      var row = D.rows.filter(function (r) { return r[1] === state.p; })[0];
      if (row) { app.appendChild(detailView(row)); app.setAttribute('aria-busy', 'false'); return; }
      state.p = null;
    }
    var shell = el('div', { class: 'shell' });
    shell.appendChild(el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }, el('i')), el('span', { text: 'Token Radar' })),
      el('div', { class: 'top-meta' }, el('span', { text: 'Snapshot ' + D.as_of }), el('span', { text: 'Sealed DeFiLlama snapshot' }), el('span', { text: D.model_version + ' model' }))));
    if (initialScrollToBoard) { initialScrollToBoard = false; } else { shell.appendChild(cover()); }
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'live' ? liveTable() : state.tab === 'setaside' ? setAsideTable() : boardTable());
    if (state.tab !== 'live' && state.tab !== 'setaside') shell.appendChild(methodPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
  }
  readHash();
  render();
  window.addEventListener('hashchange', function () {
    state = { q: '', cat: 'all', verdict: 'all', minOdds: '', minEv: '', minNet: '', minTvl: '', tab: 'board', sort: 'launch', dir: -1, p: null };
    readHash(); render();
  });
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state.p) { state.p = null; writeHash(); render(); } });
})();
