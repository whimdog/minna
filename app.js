// みんなの目標：専用画面の動き（index.html から読み込まれる）
(function () {
  'use strict';
  var CONFIG = window.MINNA_CONFIG || {};
  var app = document.getElementById('app');
  var LIMIT = { theme: 40, text: 8000 };
  var DRAFT_KEY = 'minna-draft';
  // saved＝保存済みの内容、draft＝いま画面に入っている内容、card＝項目ごとの保存の状態
  var S = { data: null, view: 'answer', saved: null, draft: null, card: {}, recapsule: false, unlockedNow: false };

  // ── 小さな道具 ──
  function h(tag, attrs) {
    var el = document.createElement(tag);
    for (var k in (attrs || {})) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
  }
  function show(nodes, keepScroll) {
    var y = window.scrollY;
    app.replaceChildren.apply(app, nodes.filter(function (n) { return n != null && n !== false; }));
    window.scrollTo(0, keepScroll ? y : 0);
  }
  function param(name) {
    var q = new URLSearchParams(location.search);
    if (q.get(name)) return q.get(name);
    var state = q.get('liff.state'); // LINEから開いた直後は、ここに元のクエリが入っている
    return state ? new URLSearchParams(state.replace(/^[^?]*\?/, '')).get(name) : null;
  }
  // 書きかけは端末に控えておき、保存せずに閉じても次に開いたときに戻す
  function loadLocal() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function storeLocal() {
    try {
      var d = S.draft, sv = S.saved, out = {};
      if (d.score !== sv.score) out.score = d.score;
      ['review', 'goal', 'theme'].forEach(function (k) { if (d[k].trim() !== sv[k]) out[k] = d[k]; });
      if (d.capsule.trim()) out.capsule = d.capsule;
      if (Object.keys(out).length) localStorage.setItem(DRAFT_KEY, JSON.stringify(out)); else localStorage.removeItem(DRAFT_KEY);
    } catch (e) {}
  }

  async function api(action, data) {
    var res = await fetch(CONFIG.apiUrl, { method: 'POST', body: JSON.stringify({ action: action, token: liff.getAccessToken(), data: data || {} }) });
    var json = await res.json();
    if (!json.ok) { var err = new Error(json.message || '通信に失敗しました'); err.code = json.error; throw err; }
    return json;
  }

  // ── 起動 ──
  // 左上の名前の横に、ロゴを置く（読み込めなければ文字だけ）
  (function () {
    var tag = document.querySelector('.tag');
    if (!tag) return;
    var img = h('img', { src: 'logo.png', alt: '', width: '40', height: '40' });
    img.addEventListener('error', function () { img.remove(); });
    tag.insertBefore(img, tag.firstChild);
  })();

  async function boot() {
    if (!CONFIG.liffId || CONFIG.liffId.indexOf('ここに') === 0 || !CONFIG.apiUrl || CONFIG.apiUrl.indexOf('ここに') === 0) {
      return fatal('設定がまだ入っていません（config.js の liffId と apiUrl）。');
    }
    try { await liff.init({ liffId: CONFIG.liffId }); } catch (e) { return fatal('LINEとの接続に失敗しました。LINEアプリから開き直してください。'); }
    if (!liff.isLoggedIn()) { liff.login({ redirectUri: location.href }); return; }
    var v = param('view');
    if (['answer', 'mine', 'trend', 'trivia'].indexOf(v) >= 0) S.view = v;
    try { setData(await api('init', { view: S.view })); } catch (e) {
      if (e.code === 'auth' && !sessionStorage.getItem('minna-relogin')) { // ログインが切れていたら、一度だけ入り直す
        try { sessionStorage.setItem('minna-relogin', '1'); } catch (x) {}
        liff.logout(); liff.login({ redirectUri: location.href }); return;
      }
      return fatal(e.code === 'auth' ? 'LINEのログインを確認できませんでした。LINEアプリから開き直してください。' : '読み込みに失敗しました。少し待ってから開き直してください。');
    }
    render();
  }
  function fatal(message) { show([h('div', { class: 'card' }, h('h2', { text: 'うまく開けませんでした' }), h('p', { text: message }))]); }

  function setData(d) {
    S.data = d;
    document.getElementById('who').textContent = d.linked ? d.name : '';
    if (!d.linked) return;
    var a = d.answer;
    S.saved = { score: a.score, review: a.review || '', goal: a.goal || '', theme: a.theme || '' };
    if (S.draft) return; // 2回目以降は、ほかの項目の書きかけを消さない
    var local = loadLocal();
    S.draft = {
      score: 'score' in local ? local.score : a.score,
      review: typeof local.review === 'string' ? local.review : S.saved.review,
      goal: typeof local.goal === 'string' ? local.goal : S.saved.goal,
      theme: typeof local.theme === 'string' ? local.theme : S.saved.theme,
      capsule: typeof local.capsule === 'string' ? local.capsule : '',
    };
  }

  function render(keepScroll) {
    var d = S.data;
    if (!d.linked) return show([unlinked(), about(null)]);
    if (S.view === 'mine') return show(mine(), keepScroll);
    if (S.view === 'trend') return show(d.trend ? trend() : [soon('みんなの傾向', 'みんながどんな目標を立てているかを、名前を出さずにまとめるよ。')]);
    if (S.view === 'trivia') return show(trivia());
    return show(answer(), keepScroll);
  }

  function unlinked() {
    return h('div', { class: 'card' },
      h('h2', { text: 'まずは合言葉を送ってね' }),
      h('p', { text: '届いた6けたの合言葉を、「みんなの目標」のトークに送ると使えるようになるよ。' }),
      h('p', { class: 'muted', text: 'まだ届いていない人は、個別に連絡するので少し待っててね。' }),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', text: 'トークに戻る', onclick: closeWindow })));
  }
  // はじめての人への説明。合言葉がまだの人と、過去の記録がない人に見せる
  function about(years) {
    var page = function (file) { try { return new URL(file, location.href.split('?')[0]).href; } catch (e) { return file; } };
    return h('div', { class: 'card about' },
      h('h2', { text: 'みんなの目標って？' }),
      h('p', { text: '年のはじめに目標を聞いて、1年後に「去年こう言ってたよ」と届ける、毎年恒例の企画。2015年から続いているよ。' }),
      h('ul', null,
        h('li', { text: (years ? years.next + '年の' : '来年の') + '目標を書く（1年後に、ここから届くよ）' }),
        h('li', { text: '3年後の自分にタイムカプセルを預ける' + (years ? '（' + years.open + '年の元日に開封）' : '') }),
        h('li', { text: 'みんなの傾向や、目標の雑学を見る' })),
      h('p', { class: 'src' }, outLink('利用規約', page('terms.html')), '・', outLink('プライバシーポリシー', page('privacy.html'))));
  }
  function soon(title, text) {
    return h('div', { class: 'card' }, h('h2', { text: title }), h('p', { text: text }), h('p', { class: 'muted', text: 'ここは準備中。もう少し待っててね。' }));
  }
  function closeWindow() { try { liff.closeWindow(); } catch (e) { history.back(); } }

  // ── 振り返りと来年の目標：4つの項目を1つの画面に並べ、どこからでも書けて、項目ごとに保存する ──
  function sections() { return S.data.hasPast ? ['score', 'review', 'goal', 'capsule'] : ['goal', 'capsule']; }
  function title(key) {
    var y = S.data.years;
    return { score: y.target + '年の自己採点', review: 'ひとこと振り返り', goal: y.next + '年の目標', capsule: 'タイムカプセル' }[key];
  }
  function isDone(key) {
    var sv = S.saved;
    if (key === 'score') return sv.score != null;
    if (key === 'capsule') return S.data.capsule.saved;
    return !!sv[key];
  }
  function isDirty(key) {
    var d = S.draft, sv = S.saved;
    if (key === 'score') return d.score !== sv.score;
    if (key === 'review') return d.review.trim() !== sv.review;
    if (key === 'goal') return d.goal.trim() !== sv.goal || d.theme.trim() !== sv.theme;
    return !!d.capsule.trim();
  }
  function canSave(key) { return isDirty(key) && (key !== 'goal' || !!S.draft.goal.trim()); }
  function markOf(key) {
    if (isDirty(key)) return { text: '未保存', cls: 'mark dirty' };
    return isDone(key) ? { text: '済み', cls: 'mark done' } : { text: 'まだ', cls: 'mark' };
  }

  function answer() {
    var d = S.data, y = d.years, keys = sections();
    var list = h('ul', { class: 'status', 'aria-label': 'いまの状況' });
    keys.forEach(function (k) {
      list.appendChild(h('li', null, h('a', { href: '#sec-' + k, onclick: function (e) { e.preventDefault(); document.getElementById('sec-' + k).scrollIntoView(); } }, h('span', { text: { score: '自己採点', review: '振り返り', goal: y.next + '年の目標', capsule: 'タイムカプセル' }[k] }), h('span', { class: markOf(k).cls, id: 'top-' + k, text: markOf(k).text }))));
    });
    var nodes = [
      d.hasPast ? h('h1', null, h('span', { class: 'nb', text: y.target + '年の振り返りと' }), h('span', { class: 'nb', text: y.next + '年の目標' })) : h('h1', { text: y.next + '年の目標' }),
      h('p', { class: 'lead', text: 'どこからでも、書けるところだけでOK。項目ごとに「保存」を押すと残るよ。' }),
      list,
    ];
    if (!d.hasPast && !d.historyCount) nodes.splice(2, 0, about(y)); // はじめての人には、最初に企画の説明を見せる
    keys.forEach(function (k) { nodes.push(section(k)); });
    return nodes;
  }

  // 項目のカードを1つ作る。入力のたびに、ボタンと「済み／未保存」の表示だけを更新する
  function section(key) {
    var d = S.data, y = d.years, dr = S.draft, st = S.card[key] || {};
    var mark = h('span', { class: 'mark' });
    var button = h('button', { class: 'btn primary', type: 'button', onclick: function () { save(key); } });
    function paintMark() {
      var m = markOf(key), top = document.getElementById('top-' + key);
      mark.className = m.cls; mark.textContent = m.text;
      if (top) { top.className = m.cls; top.textContent = m.text; }
    }
    function refresh() {
      paintMark();
      button.disabled = !!st.busy || !canSave(key);
      button.textContent = st.busy ? '保存中…' : (key === 'capsule' ? '封印して預ける' : '保存');
      storeLocal();
    }
    var body = [];

    if (key === 'score') {
      var out = h('output', { for: 'score' });
      var paint = function () { out.replaceChildren(dr.score == null ? '–' : String(dr.score), h('small', { text: '点' })); };
      var range = h('input', { type: 'range', id: 'score', min: '0', max: '100', step: '5', value: String(dr.score == null ? 50 : dr.score), 'aria-label': title(key),
        oninput: function () { dr.score = Number(range.value); paint(); refresh(); } });
      paint();
      body = [
        h('details', { class: 'past', open: true }, h('summary', { text: y.target + '年のはじめ、こう言ってました' }), h('p', { class: 'words', text: d.past.goal })),
        h('p', { class: 'note', text: '100点満点で、何点だった？' }),
        h('div', { class: 'score' }, out, range, h('div', { class: 'scale' }, h('span', { text: '0' }), h('span', { text: '50' }), h('span', { text: '100' }))),
        h('button', { class: 'link', type: 'button', text: '採点しない', onclick: function () { dr.score = null; paint(); refresh(); } }),
      ];
    } else if (key === 'review') {
      var ta = h('textarea', { id: 'review', maxlength: String(LIMIT.text), placeholder: 'できたこと、できなかったこと、なんでも', 'aria-label': title(key), oninput: function () { dr.review = ta.value; refresh(); } });
      ta.value = dr.review;
      body = [h('p', { class: 'muted', text: y.target + '年はどんな1年だった？ 書かなくてもOK。' }), ta];
    } else if (key === 'goal') {
      var count = h('span', { class: 'count' });
      var tg = h('textarea', { id: 'goal', maxlength: String(LIMIT.text), placeholder: 'いくつでも、どんな書き方でもOK', oninput: function () { dr.goal = tg.value; refresh(); } });
      tg.value = dr.goal;
      var th = h('input', { type: 'text', id: 'theme', maxlength: String(LIMIT.theme), placeholder: '例：攻める／整える／とにかく健康', oninput: function () { dr.theme = th.value; count.textContent = dr.theme.length + '/' + LIMIT.theme; refresh(); } });
      th.value = dr.theme;
      count.textContent = dr.theme.length + '/' + LIMIT.theme;
      body = [
        h('label', { class: 'field' }, h('span', { text: y.next + '年の目標を教えてね' }), tg),
        h('label', { class: 'field' }, h('span', { text: y.next + '年のテーマ' }), h('small', { text: 'どんな年にしたいかをひとことで。書かなくてもOK' }), th),
        count,
      ];
    } else {
      if (d.capsule.saved && !S.recapsule) {
        body = [
          h('div', { class: 'sealed' }, h('b', { text: '封印中' }), h('span', { text: y.open + '年の元日に開封' })),
          h('p', { class: 'muted', text: '預かった中身は、開封の日まで自分でも見られないよ。' }),
          h('button', { class: 'link', type: 'button', text: '入れ直す', onclick: function () { S.recapsule = true; redraw('capsule'); } }),
        ];
        button = null;
      } else {
        var tc = h('textarea', { id: 'capsule', maxlength: String(LIMIT.text), placeholder: y.open + '年の自分へ', oninput: function () { dr.capsule = tc.value; refresh(); } });
        tc.value = dr.capsule;
        body = [h('label', { class: 'field' }, h('span', { text: d.capsuleYears + '年後の自分は、どうなっていたい？' }),
          h('small', { text: (d.capsule.saved ? '預けると、前の中身と入れ替わるよ。' : '書かなくてもOK。') + '書いたものは封印して、' + y.open + '年の元日に届けるね。' }), tc)];
      }
    }

    var card = h('section', { class: 'card' + (key === 'capsule' ? ' sky' : ''), id: 'sec-' + key, 'aria-labelledby': 'h-' + key },
      h('div', { class: 'head' }, h('h2', { id: 'h-' + key, text: title(key) }), mark));
    body.forEach(function (n) { card.appendChild(n); });
    if (st.error) card.appendChild(h('p', { class: 'error', role: 'alert', text: st.error }));
    if (button) card.appendChild(h('div', { class: 'row' }, button));
    if (key === 'goal' && S.unlockedNow) {
      card.appendChild(h('p', { class: 'note', text: 'たしかに受け取ったよ。これまでの目標（年表）が開いたよ。' }));
      card.appendChild(h('button', { class: 'link', type: 'button', text: '年表を見る', onclick: function () { S.view = 'mine'; render(); } }));
    }
    if (button) refresh(); else paintMark();
    return card;
  }

  function redraw(key) {
    var old = S.view === 'answer' && document.getElementById('sec-' + key);
    if (old) old.replaceWith(section(key));
  }

  async function save(key) {
    var dr = S.draft, st = S.card[key] = S.card[key] || {};
    if (st.busy || !canSave(key)) return;
    var send = {};
    if (key === 'score') send.score = dr.score;
    if (key === 'review') send.review = dr.review;
    if (key === 'goal') { send.goal = dr.goal; send.theme = dr.theme; }
    if (key === 'capsule') send.capsule = dr.capsule;
    var wasAnswered = S.data.answered;
    st.busy = true; st.error = ''; redraw(key);
    try {
      setData(await api('save', send));
      // 保存した項目だけ、整えられた内容（前後の空白を除いたもの）にそろえる
      if (key === 'score') dr.score = S.saved.score;
      if (key === 'review') dr.review = S.saved.review;
      if (key === 'goal') { dr.goal = S.saved.goal; dr.theme = S.saved.theme; if (!wasAnswered) S.unlockedNow = true; }
      if (key === 'capsule') { dr.capsule = ''; S.recapsule = false; }
    } catch (e) {
      st.error = e.code === 'auth' ? 'ログインが切れました。画面を開き直してください。書いた内容は残っています。' : (e.message || '保存できませんでした。もう一度押してください。');
    }
    st.busy = false;
    storeLocal();
    redraw(key);
  }

  // ── わたしの目標 ──
  function mine() {
    var d = S.data, y = d.years, nodes = [h('h1', { text: 'わたしの目標' })];
    var toAnswer = function () { S.view = 'answer'; render(); };

    if (!d.answered) {
      if (d.latest) nodes.push(h('div', { class: 'card' }, h('span', { class: 'label', text: d.latest.year + '年の目標' }), h('p', { class: 'words', text: d.latest.goal })));
      else nodes.push(h('div', { class: 'card' }, h('p', { text: 'まだ目標の記録がないみたい。今年から一緒に始めよう！' })));
      nodes.push(h('div', { class: 'card sun' },
        h('h2', { text: d.historyCount > 1 ? 'これまでの目標（' + d.historyCount + '年分）' : 'これまでの目標' }),
        h('p', { text: y.next + '年の目標を書くと、年表が開くよ。' }),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', text: y.next + '年の目標を書く', onclick: toAnswer }))));
      return nodes;
    }

    nodes.push(h('div', { class: 'card' },
      h('span', { class: 'label', text: y.next + '年の目標' }),
      d.answer.theme ? h('span', { class: 'chip', text: 'テーマ：' + d.answer.theme }) : null,
      h('p', { class: 'words', text: d.answer.goal })));

    if (d.capsule.opened) nodes.push(h('div', { class: 'card sky' }, h('h2', { text: 'タイムカプセルが開いたよ' }), h('p', { class: 'words', text: d.capsule.text })));
    else if (d.capsule.saved) nodes.push(h('div', { class: 'card sky' },
      h('span', { class: 'label', text: 'タイムカプセル' }),
      h('div', { class: 'sealed' }, h('b', { text: 'あと' + d.capsule.daysLeft + '日' }), h('span', { text: y.open + '年の元日に開封' }))));

    if (d.history && d.history.length) {
      var list = h('div', { class: 'list' });
      d.history.slice().reverse().forEach(function (g) {
        list.appendChild(h('div', { class: 'item' }, h('span', { class: 'year', text: g.year + '年' }), h('p', { class: 'words', text: g.goal })));
      });
      nodes.push(h('h2', { text: 'これまでの目標' }), h('div', { class: 'card' }, list));
    }
    return nodes;
  }

  // ── グラフの部品 ──
  var NS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs) {
    var el = document.createElementNS(NS, tag);
    for (var k in (attrs || {})) { if (attrs[k] != null) { if (k === 'text') el.textContent = attrs[k]; else el.setAttribute(k, attrs[k]); } }
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) el.appendChild(arguments[i]);
    return el;
  }
  function niceMax(v) { var step = v <= 20 ? 5 : v <= 60 ? 20 : v <= 150 ? 50 : 100; return Math.max(step, Math.ceil(v / step) * step); }

  // 棒（kind='col'）か折れ線（kind='line'）。点を押す・なぞると、上の数字が切り替わる。数字の表もつける
  function chart(kind, points, unit, heading) {
    var W = 320, H = 150, top = 20, bottom = 22, left = 22, right = 4;
    var max = niceMax(Math.max.apply(null, points.map(function (p) { return p.value || 0; })));
    var slot = (W - left - right) / points.length, plotH = H - top - bottom;
    var x = function (i) { return left + slot * (i + 0.5); };
    var y = function (v) { return top + plotH * (1 - v / max); };
    var svg = sv('svg', { class: 'chart', viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': heading });
    [0, max / 2, max].forEach(function (g) {
      svg.appendChild(sv('line', { class: 'grid', x1: left, x2: W - right, y1: y(g), y2: y(g) }));
      svg.appendChild(sv('text', { class: 'tick', x: left - 5, y: y(g) + 3.5, 'text-anchor': 'end', text: String(g) })); // 目盛りは左の余白に置き、棒と重ねない
    });
    var marks = [], valueLabel = sv('text', { class: 'val', 'text-anchor': 'middle' });
    if (kind === 'line') {
      var ok = points.map(function (p, i) { return p.value == null ? null : [x(i), y(p.value)]; }).filter(Boolean);
      var path = ok.map(function (c, i) { return (i ? 'L' : 'M') + c[0].toFixed(1) + ' ' + c[1].toFixed(1); }).join(' ');
      if (ok.length > 1) {
        svg.appendChild(sv('path', { class: 'area', d: path + ' L' + ok[ok.length - 1][0].toFixed(1) + ' ' + y(0) + ' L' + ok[0][0].toFixed(1) + ' ' + y(0) + ' Z' }));
        svg.appendChild(sv('path', { class: 'line', d: path }));
      }
    }
    points.forEach(function (p, i) {
      var m = null;
      if (p.value != null) {
        if (kind === 'line') m = sv('circle', { class: 'dot', cx: x(i), cy: y(p.value), r: 4 });
        else {
          var bw = Math.min(18, slot - 6), bh = Math.max(2, y(0) - y(p.value)), r = Math.min(4, bh);
          var x0 = x(i) - bw / 2, y0 = y(0) - bh; // 上の角だけ丸め、足もとは四角のまま
          m = sv('path', { class: 'bar', d: 'M' + x0 + ' ' + y(0) + ' V' + (y0 + r) + ' Q' + x0 + ' ' + y0 + ' ' + (x0 + r) + ' ' + y0 + ' H' + (x0 + bw - r) + ' Q' + (x0 + bw) + ' ' + y0 + ' ' + (x0 + bw) + ' ' + (y0 + r) + ' V' + y(0) + ' Z' });
        }
        svg.appendChild(m);
      }
      marks.push(m);
      svg.appendChild(sv('text', { class: 'xl', x: x(i), y: H - 6, 'text-anchor': 'middle', text: p.short }));
    });
    svg.appendChild(valueLabel);
    var big = h('b'), small = h('span'), readout = h('p', { class: 'readout', 'aria-live': 'polite' }, big, small);
    function select(i) {
      var p = points[i];
      marks.forEach(function (m, j) { if (m) m.setAttribute('class', (kind === 'line' ? 'dot' : 'bar') + (j === i ? ' on' : '')); });
      big.textContent = p.value == null ? '–' : p.value + unit;
      small.textContent = p.label + (p.value == null ? '（少人数のため非表示）' : '');
      if (p.value == null) { valueLabel.textContent = ''; return; }
      valueLabel.textContent = p.value;
      valueLabel.setAttribute('x', Math.min(W - 12, Math.max(12, x(i))));
      valueLabel.setAttribute('y', y(p.value) - (kind === 'line' ? 9 : 5));
    }
    points.forEach(function (p, i) { // 押せる範囲は、その年の列ぜんぶ
      var hit = sv('rect', { class: 'hit', x: left + slot * i, y: 0, width: slot, height: H, tabindex: '0', role: 'button', 'aria-label': p.label + ' ' + (p.value == null ? '非表示' : p.value + unit) });
      ['pointerenter', 'focus', 'click'].forEach(function (ev) { hit.addEventListener(ev, function () { select(i); }); });
      svg.appendChild(hit);
    });
    select(points.length - 1);
    var tb = h('tbody');
    points.forEach(function (p) { tb.appendChild(h('tr', null, h('th', { scope: 'row', text: p.label }), h('td', { text: p.value == null ? '非表示' : p.value + unit }))); });
    return [readout, svg, h('details', { class: 'table' }, h('summary', { text: '数字で見る' }), h('table', null, tb))];
  }

  // 名前・横棒・数字の一覧。value が null の行は「少人数のため非表示」
  function meters(items, unit, max) {
    var ul = h('ul', { class: 'meters' });
    items.forEach(function (it) {
      var fill = h('span', { class: 'fill' });
      fill.style.width = it.value == null ? '0' : Math.max(1, it.value * 100 / max) + '%';
      ul.appendChild(h('li', null,
        h('span', { class: 'name', text: it.name }),
        h('span', { class: 'track' }, it.value == null ? null : fill),
        it.value == null ? h('span', { class: 'num none', text: '少人数のため非表示' }) : h('span', { class: 'num', text: it.value + unit })));
    });
    return ul;
  }

  // ── みんなの傾向 ──
  function trend() {
    var d = S.data, t = d.trend, y = d.years, nodes = [];
    nodes.push(h('h1', { text: 'みんなの傾向' }));
    nodes.push(h('p', { class: 'lead', text: t.total.from + '年から' + t.total.years + '年分。みんなの目標を、名前を出さずにまとめたよ。' }));

    var stat = function (num, unit, label) { return h('div', { class: 'stat' }, h('b', null, String(num), h('small', { text: unit })), h('span', { text: label })); };
    nodes.push(h('div', { class: 'card' }, h('div', { class: 'stats' },
      stat(t.total.years, '年', '続いてる'), stat(t.total.people, '人', '参加した'), stat(t.total.goals, '個', '集まった目標'))));

    // いまの集まり具合
    var now = t.now, nowCard = h('div', { class: 'card sun' }, h('span', { class: 'label', text: now.year + '年の目標' }),
      h('p', { class: 'hero' }, String(now.n), h('small', { text: '人が書いたよ' })));
    if (!now.open) {
      nowCard.appendChild(h('p', { text: 'あなたが書くと、みんなの自己採点のまとめが見られるよ。' }));
      nowCard.appendChild(h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', text: now.year + '年の目標を書く', onclick: function () { S.view = 'answer'; render(); } })));
    } else if (!now.score) {
      nowCard.appendChild(h('p', { text: 'みんなの自己採点のまとめは、5人そろったら出るよ。' }));
    } else {
      nowCard.appendChild(h('p', { class: 'note' }, h('span', { class: 'nb', text: y.target + '年の自己採点　' }), h('span', { class: 'nb', text: 'みんなの平均は ' + now.score.avg + '点（' + now.score.n + '人）' })));
      if (now.score.bins) nowCard.appendChild(meters(now.score.bins.map(function (b) { return { name: b.label, value: b.pct }; }), '%', 100));
    }
    nodes.push(nowCard);

    // 人数の移り変わり
    var years = t.years.map(function (r) { return { label: r.year + '年', short: "'" + String(r.year).slice(2), value: r.n }; });
    var c1 = h('div', { class: 'card' }, h('h2', { text: '目標を書いた人数' }));
    chart('col', years, '人', '年ごとの、目標を書いた人数').forEach(function (n) { c1.appendChild(n); });
    nodes.push(c1);

    // 分野
    if (t.periods.length) {
      var order = t.periods[t.periods.length - 1].cats.slice().sort(function (a, b) { return (b.pct || 0) - (a.pct || 0); }).map(function (c) { return c.name; });
      var top = Math.max.apply(null, t.periods.map(function (p) { return Math.max.apply(null, p.cats.map(function (c) { return c.pct || 0; })); }));
      var scale = niceMax(top), pick = t.periods.length - 1, holder = h('div'), seg = h('div', { class: 'seg', role: 'group', 'aria-label': '期間' });
      var drawCats = function () {
        var p = t.periods[pick];
        holder.replaceChildren(meters(order.map(function (name) {
          var c = p.cats.filter(function (x) { return x.name === name; })[0];
          return { name: name, value: c ? c.pct : null };
        }), '%', scale));
        Array.prototype.forEach.call(seg.children, function (b, i) { b.setAttribute('aria-pressed', String(i === pick)); });
      };
      t.periods.forEach(function (p, i) {
        seg.appendChild(h('button', { type: 'button', text: p.from + '〜' + String(p.to).slice(2) + '年', onclick: function () { pick = i; drawCats(); } }));
      });
      drawCats();
      var c2 = h('div', { class: 'card' }, h('h2', { text: 'なにについて書いてる？' }),
        h('p', { class: 'muted', text: 'その分野にふれた人の割合。1つの目標がいくつもの分野にまたがるので、足すと100%を超えるよ。' }), seg, holder);
      var first = t.periods[0], last = t.periods[t.periods.length - 1], best = null;
      last.cats.forEach(function (c) {
        var f = first.cats.filter(function (x) { return x.name === c.name; })[0];
        if (t.periods.length > 1 && c.pct != null && f && f.pct != null && (!best || c.pct - f.pct > best.diff)) best = { name: c.name, from: f.pct, to: c.pct, diff: c.pct - f.pct };
      });
      if (best && best.diff > 0) c2.appendChild(h('p', { class: 'note', text: 'いちばん増えたのは「' + best.name + '」。' + best.from + '% → ' + best.to + '%' }));
      c2.appendChild(h('p', { class: 'src', text: '分野は、2023〜2025年は手作業でつけたもの、ほかの年はAIが文章を読んでつけたもの。ざっくりした目安として見てね。' }));
      nodes.push(c2);
    }

    // よく出てくる言葉
    if (t.words.length) {
      var ol = h('ol', { class: 'rank' });
      t.words.forEach(function (w) { ol.appendChild(h('li', null, h('span', { text: w.label }), h('b', { text: w.n + '回' }))); });
      nodes.push(h('div', { class: 'card' }, h('h2', { text: 'よく出てくる言葉' }), h('p', { class: 'muted', text: t.total.years + '年分の目標に出てきた回数。' }), ol));
    }

    // 長さ
    var lens = t.years.map(function (r) { return { label: r.year + '年', short: "'" + String(r.year).slice(2), value: r.median }; });
    var c3 = h('div', { class: 'card' }, h('h2', { text: '目標は、だんだん長くなってる' }), h('p', { class: 'muted', text: 'その年の目標の、まんなかの長さ（文字数）。' }));
    chart('line', lens, '文字', '年ごとの、目標の文字数の中央値').forEach(function (n) { c3.appendChild(n); });
    c3.appendChild(h('div', { class: 'stats two' }, stat(t.length.short, '%', 'ひとこと派（20文字まで）'), stat(t.length.long, '%', 'じっくり派（100文字から）')));
    nodes.push(c3);

    // 回数
    var tmax = Math.max.apply(null, t.tenure.map(function (b) { return b.n || 0; }));
    var times = t.mine.times + (d.answered ? 1 : 0);
    nodes.push(h('div', { class: 'card' }, h('h2', { text: 'みんな、何回目？' }),
      h('p', { class: 'muted', text: t.total.to + '年までに目標を書いた回数。' }),
      meters(t.tenure.map(function (b) { return { name: b.label, value: b.n }; }), '人', niceMax(tmax)),
      h('span', { class: 'chip', text: times ? 'あなたは' + (d.answered ? '今回で' : 'これまでに') + times + '回' : '今回がはじめて！' })));

    nodes.push(h('p', { class: 'src', text: 'だれのことか分かってしまわないように、5人に満たない項目は出していないよ。' }));
    return nodes;
  }

  // ── 目標の雑学 ──
  // どれも元の論文や大学の発表を確かめたもの。数字は元の資料のまま
  var TRIVIA = [
    { title: '目標を立てた人は、立てなかった人の10倍以上続いた',
      body: '年始に目標を立てた159人と、変えたいことはあるけれど目標にはしなかった123人を追いかけた、アメリカの調査。半年後も続いていたのは、立てた人の46%、立てなかった人の4%だった。',
      tryIt: 'まずは口に出す。それだけで、もう一歩目。',
      src: 'Norcross・Mrykalo・Blagys（2002）Journal of Clinical Psychology', url: 'https://pubmed.ncbi.nlm.nih.gov/11920693/' },
    { title: '「やめる」より「始める」のほうが続く',
      body: 'スウェーデンで1,066人の新年の目標を1年間追いかけた実験。「〜を始める」という形の目標は58.9%が1年後に「うまくいっている」と答え、「〜をやめる」という形の目標は47.1%だった。',
      tryIt: '「お菓子をやめる」を「おやつは果物にする」に言いかえてみる。',
      src: 'Oscarsson ほか（2020）PLOS ONE', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7725288' },
    { title: '「いつ・どこで」まで決めると、動き出しやすい',
      body: '「もし〇〇になったら、△△する」と、場面と行動をセットで決めておく方法。94の研究をまとめた分析で、目標の達成をはっきり後押しすることが確かめられている（効果の大きさ d = 0.65）。',
      tryIt: '「歯をみがいたら、スクワットを10回」。',
      src: 'Gollwitzer・Sheeran（2006）Advances in Experimental Social Psychology', url: 'https://doi.org/10.1016/S0065-2601(06)38002-1' },
    { title: '年始に目標を立てたくなるのには、わけがある',
      body: '「ダイエット」の検索、ジムに行く回数、目標の宣言。どれも、週・月・年のはじめや誕生日のあとに増えることが分かっている。節目は、うまくいかなかった自分を「前の期間」に置いてこさせてくれる。',
      tryIt: '1月を逃しても大丈夫。月曜日も、誕生日も、節目はまた来る。',
      src: 'Dai・Milkman・Riis（2014）Management Science', url: 'https://doi.org/10.1287/mnsc.2014.1901' },
    { title: '習慣になるまでは、平均66日',
      body: '96人が新しい習慣を毎日続けた、イギリスの実験。考えなくても体が動くようになるまでは平均66日で、早い人は18日、遅い人は254日（見込み）と大きな差があった。1日ぬけても、ほとんど影響はなかった。',
      tryIt: '3週間で身につかなくても、ふつう。休んだら、また明日。',
      src: 'Lally ほか（2010）European Journal of Social Psychology', url: 'https://www.ucl.ac.uk/news/2009/aug/how-long-does-it-take-form-habit' },
    { title: '進み具合は、記録して人に見せると効く',
      body: '138の研究、約2万人分をまとめた分析。進み具合をこまめに確かめる人ほど、目標を達成しやすかった。記録に残したり、人に報告したりすると、効果はさらに大きかった。',
      tryIt: 'カレンダーに丸をつける。月に1回、だれかに話す。',
      src: 'Harkin ほか（2016）Psychological Bulletin', url: 'https://www.apa.org/news/press/releases/2015/10/progress-goals' },
    { title: '目標は「一目置いている人」に話す',
      body: '4つの実験で、目標を「自分より上だ」と感じる相手に伝えた人は、目標への本気度が上がり、結果も良くなった。その人にどう見られるかが気になるから、らしい。',
      tryIt: '尊敬している先輩や友だちに、ひとこと宣言してみる。',
      src: 'Klein ほか（2020）Journal of Applied Psychology', url: 'https://pubmed.ncbi.nlm.nih.gov/31414830/' },
    { title: '「目標を紙に書いた3%が成功した」は、実在しない研究',
      body: 'ハーバードやイェールの卒業生を追いかけたとされる有名な話。大学の図書館が何度調べても、そんな研究は見つかっていない。ただ、別の小さな実験（149人・4週間）では、目標を書いた人のほうが達成度が高く、友だちに毎週報告した人がいちばん高かった。',
      tryIt: 'いい話ほど、出どころを見てみる。',
      src: 'ハーバード大学図書館の回答', url: 'https://ask.library.harvard.edu/faq/82314',
      src2: 'Matthews（ドミニカン大学の研究概要。査読を受けた論文ではない）', url2: 'https://www.dominican.edu/sites/default/files/2020-02/gailmatthews-harvard-goals-researchsummary.pdf' },
  ];
  function outLink(text, url) {
    return h('a', { href: url, target: '_blank', rel: 'noopener', text: text, onclick: function (e) {
      try { if (liff.openWindow) { e.preventDefault(); liff.openWindow({ url: url, external: true }); } } catch (x) {}
    } });
  }
  function triviaCard(item, no) {
    return h('article', { class: 'card' },
      h('span', { class: 'label', text: '雑学 ' + no }),
      h('h2', { text: item.title }),
      h('p', { text: item.body }),
      h('p', { class: 'try' }, h('b', { text: 'ためすなら' }), item.tryIt),
      h('p', { class: 'src' }, '出どころ：', outLink(item.src, item.url), item.src2 ? '／' : null, item.src2 ? outLink(item.src2, item.url2) : null));
  }
  function trivia() {
    var nodes = [h('h1', { text: '目標の雑学' }), h('p', { class: 'lead', text: '目標について、研究で分かっていること。元の資料もたどれるよ。' })];
    TRIVIA.forEach(function (item, i) { nodes.push(triviaCard(item, i + 1)); });
    nodes.push(h('p', { class: 'src', text: 'どれも「平均するとこうだった」という話。自分に当てはまるとは限らないので、気になったものだけ試してみてね。' }));
    return nodes;
  }

  boot();
})();
