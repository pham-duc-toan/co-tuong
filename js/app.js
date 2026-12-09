/* Giao diện & điều khiển ván cờ */
(function () {
  'use strict';
  const X = window.Xiangqi;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const HAN = { K: '帥', A: '仕', B: '相', N: '傌', R: '俥', C: '炮', P: '兵', k: '將', a: '士', b: '象', n: '馬', r: '車', c: '砲', p: '卒' };
  const VIET = { k: 'Tướng', a: 'Sĩ', b: 'Tượng', n: 'Mã', r: 'Xe', c: 'Pháo', p: 'Tốt' };
  const SIDE_NAME = { w: 'Đỏ', b: 'Đen' };
  const ARROW_COLORS = ['#1f9d4c', '#2a7fd4', '#d98a1f'];

  /* Cấp độ: Pikafish không có "Skill Level" nên máy được làm yếu đi bằng cách
     giới hạn độ sâu + MultiPV rồi chọn ngẫu nhiên trong các nước "đủ tốt". */
  const LEVELS = [
    { name: 'Tập sự', depth: 1, mpv: 8, tol: 500, temp: 220, blunder: 0.2, desc: 'Đi gần như ngẫu hứng, hay bỏ sót quân. Dành cho người mới học luật.' },
    { name: 'Mới chơi', depth: 2, mpv: 6, tol: 260, temp: 130, blunder: 0.07, desc: 'Nhìn trước rất ngắn, thường mắc sai lầm.' },
    { name: 'Nghiệp dư', depth: 3, mpv: 5, tol: 160, temp: 80, desc: 'Biết ăn quân và phòng thủ cơ bản.' },
    { name: 'Trung bình', depth: 5, mpv: 4, tol: 100, temp: 50, desc: 'Đánh chắc tay hơn, đôi khi đi chưa chuẩn.' },
    { name: 'Khá', depth: 7, mpv: 3, tol: 55, temp: 28, desc: 'Ngang người chơi phong trào khá.' },
    { name: 'Giỏi', depth: 10, mpv: 3, tol: 28, temp: 14, desc: 'Tính toán khá sâu, ít khi sai lầm.' },
    { name: 'Cao thủ', movetime: 800, mpv: 2, tol: 14, temp: 7, desc: 'Pikafish nghĩ ~1 giây, hầu như luôn chọn nước tốt nhất.' },
    { name: 'Kiện tướng', movetime: 2000, mpv: 1, desc: 'Pikafish toàn lực, 2 giây mỗi nước.' },
    { name: 'Đại kiện tướng', movetime: 4000, mpv: 1, desc: 'Pikafish toàn lực, 4 giây mỗi nước.' },
    { name: 'Vô địch', movetime: 8000, mpv: 1, desc: 'Pikafish toàn lực, 8 giây mỗi nước – mạnh hơn mọi kỳ thủ con người.' },
  ];

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* đầy bộ nhớ */ } },
  };

  const settings = Object.assign(
    { style: 'han', hintTime: 2500, autoHint: false, showMoves: true, autoFlip: false, sound: true, engine: null },
    store.get('xq.settings', {}));
  const saveSettings = () => store.set('xq.settings', settings);

  const engine = new window.PikafishEngine();

  const S = {
    game: new X.Game(),
    mode: 'ai',
    human: 'w',
    level: 5,
    flipped: false,
    selected: -1,
    tab: 'play',
    setup: null,       // {board, turn, tool, sel}
    setupDraft: null,
    hint: null,        // {token, side, running, lines, depth, fen}
    aiThinking: false,
    aiDepth: 0,
    token: 0,
    engineReady: false,
    drag: null,
    overShown: false,
  };

  /* ===================== Tiện ích ===================== */
  let toastTimer;
  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2200);
  }

  function modal({ title, html, buttons }) {
    const m = $('#modal');
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = html || '';
    const box = $('#modalBtns');
    box.innerHTML = '';
    (buttons || [{ label: 'Đóng' }]).forEach((b) => {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || '');
      el.textContent = b.label;
      el.onclick = () => {
        const keep = b.onClick && b.onClick() === false;
        if (!keep) m.hidden = true;
      };
      box.appendChild(el);
    });
    m.hidden = false;
    const inp = m.querySelector('input');
    if (inp) { setTimeout(() => { inp.focus(); inp.select(); }, 30); }
    else { const last = box.lastElementChild; last && last.focus(); }
  }
  const closeModal = () => { $('#modal').hidden = true; };
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

  let actx;
  function sound(kind) {
    if (!settings.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t = actx.currentTime;
      const tone = (f0, f1, start, dur, vol, type) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = type || 'triangle';
        o.frequency.setValueAtTime(f0, t + start);
        o.frequency.exponentialRampToValueAtTime(f1, t + start + dur);
        g.gain.setValueAtTime(vol, t + start);
        g.gain.exponentialRampToValueAtTime(0.001, t + start + dur);
        o.connect(g).connect(actx.destination);
        o.start(t + start); o.stop(t + start + dur + 0.02);
      };
      if (kind === 'capture') { tone(260, 70, 0, 0.14, 0.5); tone(520, 120, 0, 0.06, 0.2, 'square'); }
      else if (kind === 'check') { tone(340, 90, 0, 0.1, 0.4); tone(880, 860, 0.08, 0.12, 0.12, 'sine'); tone(1170, 1150, 0.2, 0.16, 0.12, 'sine'); }
      else if (kind === 'end') { [523, 659, 784].forEach((f, i) => tone(f, f, i * 0.12, 0.25, 0.15, 'sine')); }
      else tone(360, 90, 0, 0.1, 0.38);
    } catch (e) { /* bỏ qua */ }
  }

  const curBoard = () => (S.setup ? S.setup.board : S.game.board);
  const isAiSide = (side) => S.mode === 'ai' && side !== S.human;
  const humanCanMove = () => !S.setup && !S.game.result && !isAiSide(S.game.turn);

  function scoreValue(l) {
    if (l.mate !== null && l.mate !== undefined) return l.mate > 0 ? 100000 - l.mate : -100000 - l.mate;
    return l.cp;
  }
  /** Bỏ các dòng MultiPV trùng nước đầu (xảy ra khi vòng tìm kiếm bị dừng giữa chừng). */
  function uniqueLines(lines) {
    const seen = new Set();
    return lines.filter((l) => l.pv && l.pv[0] && !seen.has(l.pv[0]) && seen.add(l.pv[0]))
      .map((l, i) => Object.assign({}, l, { multipv: i + 1 }));
  }
  function fmtScore(l) {
    if (l.mate !== null && l.mate !== undefined) return (l.mate > 0 ? '+M' : '-M') + Math.abs(l.mate);
    const v = l.cp / 100;
    return (v > 0 ? '+' : '') + v.toFixed(2);
  }

  /* ===================== Vẽ bàn cờ ===================== */
  function drawGridSVG(opts) {
    const o = opts || {};
    let s = '';
    const L = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    s += `<rect class="frame" x="36" y="36" width="828" height="928" rx="2"/>`;
    s += '<g class="grid">';
    s += `<rect x="50" y="50" width="800" height="900"/>`;
    for (let r = 1; r < 9; r++) s += L(50, 50 + r * 100, 850, 50 + r * 100);
    for (let c = 1; c < 8; c++) { s += L(50 + c * 100, 50, 50 + c * 100, 450); s += L(50 + c * 100, 550, 50 + c * 100, 950); }
    s += L(350, 50, 550, 250) + L(550, 50, 350, 250) + L(350, 750, 550, 950) + L(550, 750, 350, 950);
    s += '</g>';
    if (!o.thumb) {
      s += '<g class="star">';
      const star = (c, r) => {
        const x = 50 + c * 100, y = 50 + r * 100, d = 10, l = 22;
        let p = '';
        for (const sx of [-1, 1]) {
          if ((sx < 0 && c === 0) || (sx > 0 && c === 8)) continue;
          for (const sy of [-1, 1]) {
            p += `<polyline points="${x + sx * (d + l)},${y + sy * d} ${x + sx * d},${y + sy * d} ${x + sx * d},${y + sy * (d + l)}"/>`;
          }
        }
        return p;
      };
      for (const [c, r] of [[1, 2], [7, 2], [1, 7], [7, 7], [0, 3], [2, 3], [4, 3], [6, 3], [8, 3], [0, 6], [2, 6], [4, 6], [6, 6], [8, 6]]) s += star(c, r);
      s += '</g>';
      const flip = S.flipped;
      const left = flip ? '漢 界' : '楚 河', right = flip ? '楚 河' : '漢 界';
      s += `<text class="river" x="235" y="522" text-anchor="middle" dominant-baseline="middle">${left}</text>`;
      s += `<text class="river" x="665" y="522" text-anchor="middle" dominant-baseline="middle"${''}>${right}</text>`;
    }
    return s;
  }

  function sqToXY(sq) {
    let r = Math.floor(sq / 9), c = sq % 9;
    if (S.flipped) { r = 9 - r; c = 8 - c; }
    return { x: c * 100 + 50, y: r * 100 + 50 };
  }
  function pointToSq(clientX, clientY) {
    const rect = $('#board').getBoundingClientRect();
    const x = (clientX - rect.left) / rect.width * 900;
    const y = (clientY - rect.top) / rect.height * 1000;
    let c = Math.round((x - 50) / 100), r = Math.round((y - 50) / 100);
    if (c < 0 || c > 8 || r < 0 || r > 9) return -1;
    if (S.flipped) { r = 9 - r; c = 8 - c; }
    return r * 9 + c;
  }

  function renderStatic() {
    $('#boardLines').innerHTML = drawGridSVG();
    const nums = (arr) => arr.map((n) => `<span>${n}</span>`).join('');
    $('#labelsTop').innerHTML = nums([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    $('#labelsBottom').innerHTML = nums([9, 8, 7, 6, 5, 4, 3, 2, 1]);
  }

  /* ---- Quân cờ (DOM, có hiệu ứng di chuyển) ---- */
  const els = new Array(90).fill(null);
  function pieceLabel(p) { return settings.style === 'viet' ? VIET[p.toLowerCase()] : HAN[p]; }
  function makePieceEl(p) {
    const el = document.createElement('div');
    el.className = 'piece ' + (X.sideOf(p) === 'w' ? 'red' : 'black') + (settings.style === 'viet' ? ' viet' : '');
    el.dataset.p = p;
    el.innerHTML = `<span class="lbl">${pieceLabel(p)}</span>`;
    return el;
  }
  function placeEl(el, sq) {
    const { x, y } = sqToXY(sq);
    el.style.left = (x / 9 - 4.8) + '%';
    el.style.top = (y / 10 - 4.32) + '%';
  }

  /** anim: {from,to} để trượt quân thay vì vẽ lại. */
  function syncPieces(anim, instant) {
    const board = curBoard();
    const layer = $('#pieces');
    if (anim && els[anim.from]) {
      const el = els[anim.from];
      if (els[anim.to] && els[anim.to] !== el) els[anim.to].remove();
      els[anim.to] = el;
      els[anim.from] = null;
      if (instant) { el.style.transition = 'none'; placeEl(el, anim.to); void el.offsetWidth; el.style.transition = ''; }
    }
    for (let i = 0; i < 90; i++) {
      const p = board[i];
      let el = els[i];
      if (el && (!p || el.dataset.p !== p)) { el.remove(); el = els[i] = null; }
      if (p && !el) {
        el = els[i] = makePieceEl(p);
        placeEl(el, i);
        el.classList.add('appear');
        layer.appendChild(el);
      } else if (el) placeEl(el, i);
    }
  }
  function rebuildPieces() {
    for (let i = 0; i < 90; i++) if (els[i]) { els[i].remove(); els[i] = null; }
    syncPieces();
  }

  function renderMarks() {
    const g = S.game;
    let under = '', over = '';
    const board = curBoard();
    // nước vừa đi
    if (!S.setup && g.history.length) {
      const h = g.history[g.history.length - 1];
      const a = sqToXY(h.from), b = sqToXY(h.to);
      under += `<circle class="mark-from" cx="${a.x}" cy="${a.y}" r="20"/>`;
      under += `<circle class="mark-last" cx="${a.x}" cy="${a.y}" r="44"/>`;
      const s = 50, d = 16;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
        under += `<polyline class="mark-last" fill="none" points="${b.x + sx * s},${b.y + sy * (s - d)} ${b.x + sx * s},${b.y + sy * s} ${b.x + sx * (s - d)},${b.y + sy * s}"/>`;
    }
    // ô được chọn + nước đi hợp lệ
    const sel = S.setup ? S.setup.sel : S.selected;
    els.forEach((el, i) => el && el.classList.toggle('selected', i === sel));
    if (!S.setup && S.selected >= 0 && settings.showMoves) {
      for (const t of g.targets(S.selected)) {
        const { x, y } = sqToXY(t);
        over += board[t] ? `<circle class="ring-cap" cx="${x}" cy="${y}" r="46"/>` : `<circle class="dot-move" cx="${x}" cy="${y}" r="13"/>`;
      }
    }
    // tướng bị chiếu
    els.forEach((el) => el && el.classList.remove('in-check'));
    if (!S.setup) {
      for (const side of ['w', 'b']) {
        if (X.inCheck(g.board, side) && g.turn === side) {
          const k = X.findKing(g.board, side);
          if (k >= 0 && els[k]) els[k].classList.add('in-check');
        }
      }
    }
    // mũi tên gợi ý
    if (!S.setup && S.hint && S.hint.lines && S.hint.lines.length) {
      over += '<defs>' + ARROW_COLORS.map((c, i) =>
        `<marker id="ah${i}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${c}"/></marker>`).join('') + '</defs>';
      const lines = uniqueLines(S.hint.lines).slice(0, 3).reverse();
      lines.forEach((l) => {
        const idx = l.multipv - 1;
        const u = X.fromUci(l.pv[0]);
        const a = sqToXY(u.from), b = sqToXY(u.to);
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
        const ex = b.x - dx / len * 30, ey = b.y - dy / len * 30;
        const sx = a.x + dx / len * 20, sy = a.y + dy / len * 20;
        const w = idx === 0 ? 20 : 13;
        over += `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${ARROW_COLORS[idx]}" stroke-width="${w}" stroke-linecap="round" opacity="${idx === 0 ? 0.85 : 0.6}" marker-end="url(#ah${idx})"/>`;
      });
    }
    $('#boardMarks').innerHTML = under;
    $('#boardOverlay').innerHTML = over;
  }

  /* ---- Thanh người chơi ---- */
  function capturedBy(side) {
    return S.game.history.filter((h) => h.captured && X.sideOf(h.piece) === side).map((h) => h.captured);
  }
  function barHTML(side) {
    const g = S.game;
    const ai = isAiSide(side);
    const lvl = LEVELS[S.level - 1];
    let name, sub;
    if (S.mode === 'ai') {
      name = ai ? 'Máy · Pikafish' : 'Bạn';
      sub = ai ? `Cấp ${S.level} – ${lvl.name}` : `Quân ${SIDE_NAME[side]}`;
    } else {
      name = `Người chơi ${SIDE_NAME[side]}`;
      sub = side === 'w' ? 'Đi trước' : 'Đi sau';
    }
    const myTurn = !S.setup && !g.result && g.turn === side;
    let status = '';
    if (myTurn) {
      if (ai && S.aiThinking) status = `<span class="spinner"></span> Đang suy nghĩ…${S.aiDepth ? ' (độ sâu ' + S.aiDepth + ')' : ''}`;
      else if (ai && !S.engineReady) status = 'Đang chờ engine…';
      else status = `<span class="turn-tag">${X.inCheck(g.board, side) ? 'Bị chiếu!' : 'Đến lượt'}</span>`;
    }
    const caps = capturedBy(side).map((p) =>
      `<span class="cap ${X.sideOf(p) === 'w' ? 'red' : 'black'}${settings.style === 'viet' ? ' viet' : ''}">${settings.style === 'viet' ? VIET[p.toLowerCase()].slice(0, 2) : HAN[p]}</span>`).join('');
    const hintBtn = S.mode === 'pvp' && myTurn
      ? `<button class="btn btn-hint btn-small" data-bar-hint="${side}">💡 Gợi ý</button>` : '';
    return `<div class="avatar ${side === 'w' ? 'red' : 'black'}">${side === 'w' ? '帥' : '將'}</div>
      <div class="who"><div class="name">${esc(name)}</div><div class="sub">${status || esc(sub)}</div></div>
      <div class="caps">${caps}</div>${hintBtn}`;
  }
  function renderBars() {
    const bottom = S.flipped ? 'b' : 'w', top = X.other(bottom);
    const bt = $('#barTop'), bb = $('#barBottom');
    bt.innerHTML = barHTML(top);
    bb.innerHTML = barHTML(bottom);
    const active = !S.setup && !S.game.result ? S.game.turn : null;
    bt.classList.toggle('active', active === top);
    bb.classList.toggle('active', active === bottom);
  }

  /* ---- Biên bản ---- */
  function renderMoveList() {
    const g = S.game;
    const ol = $('#moveList');
    if (!g.history.length) { ol.innerHTML = '<li><span class="empty">Chưa có nước đi nào.</span></li>'; }
    else {
      const startBlack = X.parseFEN(g.startFen).turn === 'b';
      const cells = startBlack ? [null].concat(g.history) : g.history.slice();
      let html = '';
      for (let i = 0; i < cells.length; i += 2) {
        html += `<li><span class="no">${i / 2 + 1}.</span>`;
        for (const j of [i, i + 1]) {
          const h = cells[j];
          if (h === undefined) { html += '<span></span>'; continue; }
          if (h === null) { html += '<span class="mv">…</span>'; continue; }
          const last = j === cells.length - 1 ? ' last' : '';
          html += `<span class="mv ${X.sideOf(h.piece) === 'w' ? 'r' : 'b'}${last}">${esc(h.notation)}${h.check ? '<span class="ck">+</span>' : ''}</span>`;
        }
        html += '</li>';
      }
      ol.innerHTML = html;
      ol.scrollTop = ol.scrollHeight;
    }
    let st;
    if (g.result) st = g.result.winner ? `${SIDE_NAME[g.result.winner]} thắng – ${g.result.reason}` : g.result.reason;
    else st = `Lượt ${SIDE_NAME[g.turn]}${X.inCheck(g.board, g.turn) ? ' – đang bị chiếu!' : ''}`;
    $('#statusText').textContent = st;
  }

  /* ---- Bảng gợi ý ---- */
  function renderHint() {
    const card = $('#hintCard');
    const h = S.hint;
    if (!h) { card.hidden = true; return; }
    card.hidden = false;
    $('#hintTitle').innerHTML = `💡 Gợi ý cho bên <b style="color:${h.side === 'w' ? '#ff8a7a' : '#e9e1d6'}">${SIDE_NAME[h.side]}</b>` +
      (h.depth && h.depth < 100 ? ` <span class="muted small">· độ sâu ${h.depth}</span>` : '');
    const body = $('#hintBody');
    if (h.error) { body.innerHTML = `<div class="lose-banner">${esc(h.error)}</div>`; return; }
    if (!h.lines.length) { body.innerHTML = '<div class="muted small"><span class="spinner"></span> Pikafish đang phân tích…</div>'; return; }
    const best = h.lines[0];
    let html = '';
    if (best.mate !== null && best.mate > 0) {
      html += `<div class="win-banner">🔥 Nước thắng! ${SIDE_NAME[h.side]} chiếu bí được sau ${best.mate} nước.</div>`;
    } else if (best.mate !== null && best.mate < 0) {
      html += `<div class="lose-banner">⚠ Thế nguy: đối phương có thể chiếu bí sau ${-best.mate} nước. Đây là nước chống đỡ lâu nhất.</div>`;
    }
    // thanh đánh giá (theo góc nhìn bên Đỏ)
    const v = scoreValue(best);
    const redV = h.side === 'w' ? v : -v;
    const pct = best.mate !== null ? (redV > 0 ? 100 : 0) : 50 + 50 * (2 / (1 + Math.exp(-redV / 350)) - 1);
    let verdict;
    const adv = Math.abs(redV);
    const who = redV > 0 ? 'Đỏ' : 'Đen';
    if (best.mate !== null) verdict = `${who} có đòn chiếu bí`;
    else if (adv < 40) verdict = 'Thế cân bằng';
    else if (adv < 120) verdict = `${who} hơi ưu`;
    else if (adv < 300) verdict = `${who} ưu thế rõ`;
    else verdict = `${who} thắng thế lớn`;
    const evalTxt = best.mate !== null ? `${who} chiếu bí sau ${Math.abs(best.mate)} nước` : `Đỏ ${redV > 0 ? '+' : ''}${(redV / 100).toFixed(1)}`;
    html += `<div class="eval-row"><span>${verdict}</span><span>${evalTxt}</span></div>`;
    html += `<div class="evalbar"><div style="width:${pct.toFixed(1)}%"></div></div>`;
    const fen = h.fen;
    uniqueLines(h.lines).slice(0, 3).forEach((l) => {
      const names = X.pvToNotation(fen, l.pv, 8);
      if (!names.length) return;
      const sv = scoreValue(l);
      const cls = sv > 30 ? 'pos' : sv < -30 ? 'neg' : 'eq';
      html += `<div class="hint-line" data-uci="${l.pv[0]}" title="Bấm để đi nước này">
        <span class="sw" style="background:${ARROW_COLORS[l.multipv - 1]}"></span>
        <span class="mv">${esc(names[0])}</span>
        <span class="pv">${esc(names.slice(1).join(' '))}</span>
        <span class="sc ${cls}">${fmtScore(l)}</span></div>`;
    });
    if (h.running) html += '<div class="muted small" style="margin-top:6px"><span class="spinner"></span> Đang tính sâu hơn… (bấm một nước để đi luôn)</div>';
    else html += '<div class="muted small" style="margin-top:6px">Bấm vào một dòng để đi nước đó. Điểm tính theo bên được gợi ý (100 ≈ 1 tốt).</div>';
    body.innerHTML = html;
  }

  function renderControls() {
    $$('#segMode button').forEach((b) => b.classList.toggle('active', b.dataset.v === S.mode));
    $$('#segSide button').forEach((b) => b.classList.toggle('active', b.dataset.v === S.human));
    $('#fieldSide').hidden = S.mode !== 'ai';
    $('#fieldLevel').hidden = S.mode !== 'ai';
    $('#modeHelp').textContent = S.mode === 'ai'
      ? 'Bạn đấu với engine Pikafish. Có thể đổi cấp độ hoặc đổi bên bất cứ lúc nào.'
      : 'Hai người chơi chung thiết bị này (hoặc tự đánh với chính mình). Mỗi bên đều có nút 💡 Gợi ý riêng.';
    $('#levelRange').value = S.level;
    $('#levelName').textContent = `${S.level} – ${LEVELS[S.level - 1].name}`;
    $('#levelDesc').textContent = LEVELS[S.level - 1].desc;
    $$('#segStyle button').forEach((b) => b.classList.toggle('active', b.dataset.v === settings.style));
    $$('#segHintTime button').forEach((b) => b.classList.toggle('active', Number(b.dataset.v) === settings.hintTime));
    const variant = engine.variant || settings.engine;
    $$('#segEngine button').forEach((b) => {
      b.classList.toggle('active', b.dataset.v === variant);
      b.disabled = location.protocol === 'file:' && b.dataset.v === 'full';
    });
    $('#engineHelp').innerHTML = location.protocol === 'file:'
      ? 'Bạn đang mở trực tiếp file nên chỉ dùng được bản nhẹ (vẫn rất mạnh). Chạy <b>CHOI-CO-TUONG.bat</b> để dùng bản đầy đủ mạnh nhất.'
      : 'Bản đầy đủ dùng mạng NNUE lớn – mạnh nhất. Bản nhẹ tải nhanh, ít tốn RAM, hợp với điện thoại.';
    $('#optAutoHint').checked = settings.autoHint;
    $('#optShowMoves').checked = settings.showMoves;
    $('#optAutoFlip').checked = settings.autoFlip;
    $('#optSound').checked = settings.sound;
    const g = S.game;
    $('#btnUndo').disabled = !!S.setup || g.history.length === 0;
    $('#btnResign').disabled = !!S.setup || !!g.result || g.history.length === 0;
    $('#btnHint').disabled = !!S.setup || !!g.result || !S.engineReady || isAiSide(g.turn);
    $('#gameActions').style.visibility = S.setup ? 'hidden' : '';
    $('#board').classList.toggle('setup', !!S.setup);
  }

  function render(anim, instant) {
    syncPieces(anim, instant);
    renderMarks();
    renderBars();
    renderMoveList();
    renderHint();
    renderControls();
    if (S.setup) renderSetupPanel();
  }

  /* ===================== Luồng ván đấu ===================== */
  function persist() {
    store.set('xq.current', {
      startFen: S.game.startFen, moves: S.game.uciMoves(), mode: S.mode, human: S.human, level: S.level,
      flipped: S.flipped, result: S.game.result && S.game.result.resigned ? S.game.result : null,
    });
  }

  function invalidate() {
    S.token++;
    S.selected = -1;
    if (S.hint) { if (S.hint.running) engine.stop(); S.hint = null; }
    if (S.aiThinking) { engine.stop(); S.aiThinking = false; }
  }

  function doMove(from, to, opts) {
    const g = S.game;
    const rec = g.move(from, to);
    if (!rec) return false;
    invalidate();
    if (S.mode === 'pvp' && settings.autoFlip && !g.result) {
      const want = g.turn === 'b';
      if (want !== S.flipped) { S.flipped = want; renderStatic(); render(); afterMove(rec); return true; }
    }
    render({ from, to }, opts && opts.instant);
    afterMove(rec);
    return true;
  }

  function afterMove(rec) {
    const g = S.game;
    sound(g.result ? 'end' : rec.check ? 'check' : rec.captured ? 'capture' : 'move');
    persist();
    if (g.result) { setTimeout(showGameOver, 450); return; }
    nextTurn();
  }

  function nextTurn() {
    const g = S.game;
    if (S.setup || g.result) return;
    if (isAiSide(g.turn)) aiMove();
    else if (settings.autoHint && S.engineReady) requestHint(true);
  }

  function pickMove(res, L) {
    const g = S.game;
    const legal = new Set(g.legal().map((m) => X.toUci(m.from, m.to)));
    const lines = uniqueLines(res.lines).filter((l) => legal.has(l.pv[0]));
    if (L.blunder && Math.random() < L.blunder) {
      const all = Array.from(legal);
      return all[Math.floor(Math.random() * all.length)];
    }
    if (!lines.length || (L.mpv || 1) === 1) return legal.has(res.bestmove) ? res.bestmove : (lines[0] && lines[0].pv[0]);
    const best = Math.max(...lines.map(scoreValue));
    const cands = lines.filter((l) => scoreValue(l) >= best - L.tol);
    const weights = cands.map((l) => Math.exp(-(best - scoreValue(l)) / L.temp));
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < cands.length; i++) { r -= weights[i]; if (r <= 0) return cands[i].pv[0]; }
    return cands[0].pv[0];
  }

  async function aiMove() {
    if (!S.engineReady) { renderBars(); return; }
    const g = S.game;
    const token = S.token;
    const L = LEVELS[S.level - 1];
    S.aiThinking = true;
    S.aiDepth = 0;
    renderBars();
    renderControls();
    const t0 = performance.now();
    let lastPaint = 0;
    try {
      const res = await engine.search({
        fen: g.startFen, moves: g.uciMoves(),
        depth: L.depth, movetime: L.movetime, multipv: L.mpv,
        cancelled: () => token !== S.token,
        onInfo: (info) => {
          if (token !== S.token) return;
          S.aiDepth = info.depth;
          const now = performance.now();
          if (now - lastPaint > 150) { lastPaint = now; renderBars(); }
        },
      });
      if (token !== S.token) return;
      const mv = pickMove(res, L);
      const wait = Math.max(0, 450 - (performance.now() - t0));
      await new Promise((r) => setTimeout(r, wait));
      if (token !== S.token) return;
      S.aiThinking = false;
      if (!mv) { toast('Máy không tìm được nước đi'); render(); return; }
      const m = X.fromUci(mv);
      doMove(m.from, m.to);
    } catch (e) {
      if (token !== S.token) return;
      S.aiThinking = false;
      render();
      if (e.message !== 'cancelled') toast('Lỗi engine: ' + e.message, 4000);
    }
  }

  async function requestHint(auto) {
    const g = S.game;
    if (S.setup) return;
    if (g.result) { toast('Ván cờ đã kết thúc'); return; }
    if (!S.engineReady) { toast('Engine chưa sẵn sàng, đợi chút nhé…'); return; }
    if (isAiSide(g.turn)) { toast('Đang là lượt của máy'); return; }
    if (S.hint && S.hint.running) return;
    const token = S.token;
    S.hint = { side: g.turn, running: true, lines: [], depth: 0, fen: g.fen() };
    renderHint();
    if (!auto && window.innerWidth <= 980) $('#hintCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    let lastPaint = 0;
    try {
      const res = await engine.search({
        fen: g.startFen, moves: g.uciMoves(),
        movetime: auto ? Math.min(settings.hintTime, 2500) : settings.hintTime,
        multipv: 3,
        cancelled: () => token !== S.token,
        onInfo: (info, map) => {
          if (token !== S.token || !S.hint) return;
          const now = performance.now();
          if (now - lastPaint < 250) return;
          lastPaint = now;
          S.hint.depth = info.depth;
          S.hint.lines = [...map.values()].sort((a, b) => a.multipv - b.multipv);
          renderHint(); renderMarks();
        },
      });
      if (token !== S.token || !S.hint) return;
      S.hint.running = false;
      S.hint.depth = res.depth;
      S.hint.lines = res.lines.length ? res.lines : [{ multipv: 1, cp: 0, mate: null, pv: [res.bestmove] }];
      renderHint(); renderMarks();
    } catch (e) {
      if (token !== S.token || !S.hint) return;
      S.hint.running = false;
      S.hint.error = e.message === 'cancelled' ? 'Đã hủy' : 'Lỗi engine: ' + e.message;
      renderHint();
    }
  }

  function showGameOver() {
    const r = S.game.result;
    if (!r || S.overShown) return;
    S.overShown = true;
    let title;
    if (!r.winner) title = 'Hòa cờ';
    else if (S.mode === 'ai') title = r.winner === S.human ? '🎉 Bạn thắng!' : 'Máy thắng';
    else title = `🏆 ${SIDE_NAME[r.winner]} thắng!`;
    const lvl = S.mode === 'ai' ? `<p class="muted small">Cấp độ máy: ${S.level} – ${LEVELS[S.level - 1].name} · ${S.game.history.length} nửa nước</p>` : '';
    modal({
      title,
      html: `<p>${esc(r.reason)}</p>${lvl}`,
      buttons: [
        { label: 'Xem bàn cờ' },
        { label: '↶ Hối nước', onClick: () => undo() },
        { label: 'Ván mới', cls: 'btn-primary', onClick: () => newGame(X.START_FEN) },
      ],
    });
  }

  function newGame(fen, opts) {
    invalidate();
    S.game = new X.Game(fen || X.START_FEN);
    S.overShown = false;
    if (!(opts && opts.keepFlip)) S.flipped = S.mode === 'ai' ? S.human === 'b' : false;
    engine.newGame();
    S.game.result = S.game.computeResult();
    renderStatic();
    rebuildPieces();
    render();
    persist();
    if (S.game.result) setTimeout(showGameOver, 300);
    else nextTurn();
  }

  function undo() {
    const g = S.game;
    if (S.setup || !g.history.length) return;
    const wasThinking = S.aiThinking;
    invalidate();
    S.overShown = false;
    const steps = [];
    const pop = () => { const r = g.undo(); if (r) steps.push(r); return r; };
    if (S.mode === 'ai') {
      if (wasThinking) pop();
      else {
        pop();
        // lùi tiếp cho tới lượt người chơi
        while (g.history.length && isAiSide(g.turn)) pop();
      }
    } else pop();
    if (steps.length === 1) render({ from: steps[0].to, to: steps[0].from });
    else { syncPieces(); render(); }
    sound('move');
    persist();
    nextTurn();
  }

  function resign() {
    const g = S.game;
    if (g.result || !g.history.length) return;
    const loser = S.mode === 'ai' ? S.human : g.turn;
    modal({
      title: 'Nhận thua?',
      html: `<p>Bên <b>${SIDE_NAME[loser]}</b> sẽ chịu thua ván này.</p>`,
      buttons: [{ label: 'Hủy' }, {
        label: 'Nhận thua', cls: 'btn-primary', onClick: () => {
          invalidate();
          g.result = { winner: X.other(loser), reason: `${SIDE_NAME[loser]} nhận thua`, resigned: true };
          render(); persist();
          setTimeout(showGameOver, 100);
        },
      }],
    });
  }

  /* ===================== Tương tác bàn cờ ===================== */
  const board = $('#board');
  board.addEventListener('contextmenu', (e) => e.preventDefault());
  board.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    const sq = pointToSq(e.clientX, e.clientY);
    if (S.setup) { setupPointer(sq, e.button === 2); return; }
    if (sq < 0 || e.button === 2) return;
    if (!humanCanMove()) {
      if (S.game.result) toast('Ván cờ đã kết thúc – bấm Ván mới hoặc Hối nước');
      else if (isAiSide(S.game.turn)) toast('Máy đang suy nghĩ…', 1200);
      return;
    }
    const g = S.game;
    const p = g.board[sq];
    if (S.selected >= 0 && sq !== S.selected && g.isLegal(S.selected, sq)) {
      doMove(S.selected, sq);
      return;
    }
    if (p && X.sideOf(p) === g.turn) {
      const already = S.selected === sq;
      S.selected = sq;
      renderMarks();
      board.setPointerCapture(e.pointerId);
      S.drag = { sq, el: els[sq], x: e.clientX, y: e.clientY, moved: false, already };
    } else if (S.selected >= 0) {
      S.selected = -1;
      renderMarks();
    }
  });
  board.addEventListener('pointermove', (e) => {
    const d = S.drag;
    if (!d || !d.el) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true;
    d.el.classList.add('dragging');
    d.el.style.transform = `translate(${dx}px, ${dy}px) scale(1.12)`;
  });
  const endDrag = (e, cancel) => {
    const d = S.drag;
    if (!d) return;
    S.drag = null;
    if (d.el) { d.el.classList.remove('dragging'); d.el.style.transform = ''; }
    if (cancel) return;
    const sq = pointToSq(e.clientX, e.clientY);
    if (d.moved) {
      if (sq >= 0 && sq !== d.sq && S.game.isLegal(d.sq, sq)) doMove(d.sq, sq, { instant: true });
    } else if (d.already) {
      S.selected = -1;
      renderMarks();
    }
  };
  board.addEventListener('pointerup', (e) => endDrag(e));
  board.addEventListener('pointercancel', (e) => endDrag(e, true));

  /* ===================== Xếp quân ===================== */
  function enterSetup(fromGame) {
    invalidate();
    if (fromGame || !S.setupDraft) {
      S.setupDraft = { board: S.game.board.slice(), turn: S.game.turn, tool: 'move', sel: -1 };
    }
    S.setup = S.setupDraft;
    S.setup.sel = -1;
    render();
  }
  function leaveSetup() {
    if (!S.setup) return;
    S.setup = null;
    render();
    nextTurn();
  }

  function countPieces(b) {
    const n = {};
    b.forEach((p) => { if (p) n[p] = (n[p] || 0) + 1; });
    return n;
  }

  function setupPointer(sq, rightClick) {
    const st = S.setup;
    if (sq < 0) return;
    const b = st.board;
    const why = (p) => `${SIDE_NAME[X.sideOf(p)]}: ${X.VN_NAME[p.toLowerCase()]} không thể đứng ở ô này`;
    if (rightClick || st.tool === 'erase') {
      if (b[sq]) { b[sq] = null; st.sel = -1; syncPieces(); renderMarks(); renderSetupPanel(); sound('capture'); }
      return;
    }
    if (st.tool === 'move') {
      if (st.sel < 0) {
        if (b[sq]) { st.sel = sq; renderMarks(); }
        return;
      }
      if (sq === st.sel) { st.sel = -1; renderMarks(); return; }
      const p = b[st.sel];
      if (!X.canStandOn(p, sq)) { toast(why(p)); return; }
      const from = st.sel;
      st.sel = -1;
      b[sq] = p; b[from] = null;
      syncPieces({ from, to: sq });
      renderMarks(); renderSetupPanel(); sound('move');
      return;
    }
    // đặt quân
    const p = st.tool;
    if (b[sq] === p) { b[sq] = null; syncPieces(); renderMarks(); renderSetupPanel(); return; }
    if (!X.canStandOn(p, sq)) { toast(why(p)); return; }
    const cnt = countPieces(b)[p] || 0;
    if (cnt >= X.MAX_COUNT[p.toLowerCase()]) {
      if (p.toLowerCase() === 'k') {
        // chỉ có 1 tướng: di chuyển tướng tới ô mới
        const old = b.indexOf(p);
        b[old] = null; b[sq] = p;
        syncPieces({ from: old, to: sq }); renderMarks(); renderSetupPanel(); sound('move');
        return;
      }
      toast(`Đã đủ ${X.MAX_COUNT[p.toLowerCase()]} quân ${X.VN_NAME[p.toLowerCase()]} ${SIDE_NAME[X.sideOf(p)]}`);
      return;
    }
    b[sq] = p;
    syncPieces(); renderMarks(); renderSetupPanel(); sound('move');
  }

  function renderSetupPanel() {
    const st = S.setup;
    if (!st) return;
    const cnt = countPieces(st.board);
    const pal = $('#palette');
    let html = '';
    for (const side of ['w', 'b']) {
      for (const t of ['k', 'a', 'b', 'n', 'r', 'c', 'p']) {
        const p = side === 'w' ? t.toUpperCase() : t;
        const left = X.MAX_COUNT[t] - (cnt[p] || 0);
        const viet = settings.style === 'viet';
        html += `<button class="pal ${side === 'w' ? 'red' : 'black'}${viet ? ' viet' : ''}${st.tool === p ? ' active' : ''}" data-p="${p}" title="${X.VN_NAME[t]} ${SIDE_NAME[side]}">${viet ? VIET[t] : HAN[p]}<span class="n">${left}</span></button>`;
      }
    }
    pal.innerHTML = html;
    $('#toolMove').classList.toggle('on', st.tool === 'move');
    $('#toolErase').classList.toggle('on', st.tool === 'erase');
    $$('#segSetupTurn button').forEach((b) => b.classList.toggle('active', b.dataset.v === st.turn));
    const errs = X.validatePosition(st.board, st.turn);
    let extra = '';
    if (!errs.length) {
      const moves = X.legalMoves(st.board, st.turn);
      if (!moves.length) extra = `<div class="err">⚠ Bên ${SIDE_NAME[st.turn]} không còn nước đi (đã thua ngay).</div>`;
      else if (X.inCheck(st.board, st.turn)) extra = `<div class="muted">Bên ${SIDE_NAME[st.turn]} đang bị chiếu.</div>`;
    }
    $('#setupValidate').innerHTML = errs.length
      ? errs.map((e) => `<div class="err">✕ ${esc(e)}</div>`).join('')
      : '<div class="ok">✓ Thế cờ hợp lệ, có thể chơi.</div>' + extra;
    $('#setupPlay').disabled = errs.length > 0;
    $('#setupSave').disabled = errs.length > 0;
  }

  function setupFEN() { return X.boardToFEN(S.setup.board, S.setup.turn); }

  function playFromSetup() {
    const fen = setupFEN();
    S.setup = null;
    switchTab('play', true);
    newGame(fen);
    toast('Bắt đầu chơi từ thế đã xếp');
  }

  /* ===================== Thế trận đã lưu ===================== */
  const getSaved = () => store.get('xq.positions', []);
  const setSaved = (list) => { store.set('xq.positions', list); renderSaved(); };

  function savePositionDialog(fen, defName) {
    modal({
      title: 'Lưu thế trận',
      html: `<p class="muted small">Đặt tên để dễ tìm lại và chơi lại nhiều lần.</p>
        <input type="text" id="saveName" maxlength="80" value="${esc(defName || '')}">`,
      buttons: [{ label: 'Hủy' }, {
        label: 'Lưu', cls: 'btn-primary', onClick: () => {
          const name = $('#saveName').value.trim() || 'Thế trận không tên';
          const list = getSaved();
          list.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, fen, created: Date.now() });
          setSaved(list);
          toast('Đã lưu: ' + name);
        },
      }],
    });
    setTimeout(() => {
      const inp = $('#saveName');
      if (inp) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#modalBtns').lastElementChild.click(); });
    }, 0);
  }

  function thumbSVG(fen) {
    let b;
    try { b = X.parseFEN(fen).board; } catch (e) { return ''; }
    let s = `<svg viewBox="0 0 900 1000" class="thumb"><g style="stroke:#6b4521;stroke-width:6;fill:none">${drawGridSVG({ thumb: true }).replace(/class="(frame|grid)"/g, '')}</g>`;
    b.forEach((p, i) => {
      if (!p) return;
      const r = Math.floor(i / 9), c = i % 9;
      const x = c * 100 + 50, y = r * 100 + 50;
      const col = X.sideOf(p) === 'w' ? '#b3261e' : '#1f1b17';
      s += `<circle cx="${x}" cy="${y}" r="44" fill="#f6e5c3" stroke="${col}" stroke-width="7"/>`;
      s += `<text x="${x}" y="${y + 20}" font-size="56" text-anchor="middle" fill="${col}" font-family="KaiTi,SimSun,serif" font-weight="700">${HAN[p]}</text>`;
    });
    return s + '</svg>';
  }

  function renderSaved() {
    const list = getSaved();
    $('#savedCount').textContent = list.length ? `(${list.length})` : '';
    const q = ($('#savedSearch').value || '').trim().toLowerCase();
    const shown = list.filter((x) => !q || x.name.toLowerCase().includes(q));
    const box = $('#savedList');
    if (!list.length) {
      box.innerHTML = '<div class="empty-state">Chưa có thế trận nào.<br>Vào tab <b>Xếp quân</b> để bày thế rồi bấm <b>Lưu thế trận</b>, hoặc bấm <b>Lưu thế hiện tại</b> trong lúc chơi.</div>';
      return;
    }
    if (!shown.length) { box.innerHTML = '<div class="empty-state">Không tìm thấy.</div>'; return; }
    box.innerHTML = shown.map((x) => {
      const turn = X.parseFEN(x.fen).turn;
      const d = new Date(x.created);
      return `<div class="saved-item" data-id="${x.id}">
        ${thumbSVG(x.fen)}
        <div class="meta">
          <div class="title" title="${esc(x.name)}">${esc(x.name)}</div>
          <div class="info">${SIDE_NAME[turn]} đi trước · ${d.toLocaleDateString('vi-VN')}</div>
          <div class="acts">
            <button class="btn btn-primary" data-act="play">▶ Chơi</button>
            <button class="btn" data-act="edit">Sửa</button>
            <button class="btn" data-act="rename">Đổi tên</button>
            <button class="btn" data-act="fen" title="Sao chép FEN">FEN</button>
            <button class="btn btn-ghost" data-act="del" title="Xóa">🗑</button>
          </div>
        </div></div>`;
    }).join('');
  }

  $('#savedList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('.saved-item').dataset.id;
    const list = getSaved();
    const item = list.find((x) => x.id === id);
    if (!item) return;
    const act = btn.dataset.act;
    if (act === 'play') {
      S.setup = null;
      switchTab('play', true);
      newGame(item.fen);
      toast('Đang chơi: ' + item.name);
    } else if (act === 'edit') {
      const { board: b, turn } = X.parseFEN(item.fen);
      S.setupDraft = { board: b, turn, tool: 'move', sel: -1 };
      switchTab('setup');
    } else if (act === 'rename') {
      modal({
        title: 'Đổi tên thế trận',
        html: `<input type="text" id="renameInp" maxlength="80" value="${esc(item.name)}">`,
        buttons: [{ label: 'Hủy' }, {
          label: 'Lưu', cls: 'btn-primary', onClick: () => {
            item.name = $('#renameInp').value.trim() || item.name;
            setSaved(list);
          },
        }],
      });
    } else if (act === 'fen') {
      copyText(item.fen);
    } else if (act === 'del') {
      modal({
        title: 'Xóa thế trận?',
        html: `<p>Xóa “${esc(item.name)}”? Không thể hoàn tác.</p>`,
        buttons: [{ label: 'Hủy' }, { label: 'Xóa', cls: 'btn-primary', onClick: () => setSaved(list.filter((x) => x.id !== id)) }],
      });
    }
  });

  function copyText(t) {
    const done = () => toast('Đã sao chép FEN');
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(done, () => fallback());
    else fallback();
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = t; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { modal({ title: 'FEN', html: `<input type="text" value="${esc(t)}" readonly>` }); }
      ta.remove();
    }
  }

  /* ===================== Tabs & điều khiển ===================== */
  function switchTab(tab, silent) {
    S.tab = tab;
    $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.tab-page').forEach((p) => p.classList.toggle('active', p.dataset.page === tab));
    if (tab === 'setup') enterSetup(false);
    else if (S.setup) { if (silent) { S.setup = null; } else leaveSetup(); }
    if (tab === 'saved') renderSaved();
  }
  $$('.tab').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

  function segHandler(id, fn) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b && !b.disabled) fn(b.dataset.v);
    });
  }
  segHandler('#segMode', (v) => {
    if (v === S.mode) return;
    invalidate();
    S.mode = v;
    if (v === 'ai') S.flipped = S.human === 'b';
    renderStatic(); syncPieces(); render(); persist();
    toast(v === 'ai' ? 'Chế độ đấu với máy' : 'Chế độ hai người – mỗi bên có nút Gợi ý riêng');
    nextTurn();
  });
  segHandler('#segSide', (v) => {
    if (v === S.human) return;
    invalidate();
    S.human = v;
    S.flipped = v === 'b';
    renderStatic(); syncPieces(); render(); persist();
    nextTurn();
  });
  $('#levelRange').addEventListener('input', (e) => {
    S.level = Number(e.target.value);
    renderControls(); renderBars(); persist();
  });
  segHandler('#segStyle', (v) => { settings.style = v; saveSettings(); rebuildPieces(); render(); });
  segHandler('#segHintTime', (v) => { settings.hintTime = Number(v); saveSettings(); renderControls(); });
  segHandler('#segEngine', (v) => {
    if (v === engine.variant) return;
    settings.engine = v; saveSettings();
    invalidate();
    initEngine();
  });
  segHandler('#segSetupTurn', (v) => { if (S.setup) { S.setup.turn = v; renderSetupPanel(); } });
  $('#optAutoHint').addEventListener('change', (e) => { settings.autoHint = e.target.checked; saveSettings(); if (e.target.checked) nextTurn(); });
  $('#optShowMoves').addEventListener('change', (e) => { settings.showMoves = e.target.checked; saveSettings(); renderMarks(); });
  $('#optAutoFlip').addEventListener('change', (e) => { settings.autoFlip = e.target.checked; saveSettings(); });
  $('#optSound').addEventListener('change', (e) => { settings.sound = e.target.checked; saveSettings(); });

  $('#btnUndo').addEventListener('click', undo);
  $('#btnHint').addEventListener('click', () => requestHint(false));
  $('#btnFlip').addEventListener('click', () => { S.flipped = !S.flipped; renderStatic(); syncPieces(); render(); persist(); });
  const confirmNew = (fen) => {
    if (S.game.history.length && !S.game.result) {
      modal({
        title: 'Bắt đầu ván mới?', html: '<p>Ván đang chơi sẽ bị bỏ.</p>',
        buttons: [{ label: 'Hủy' }, { label: 'Ván mới', cls: 'btn-primary', onClick: () => newGame(fen) }],
      });
    } else newGame(fen);
  };
  $('#btnNew').addEventListener('click', () => confirmNew(X.START_FEN));
  $('#btnNew2').addEventListener('click', () => confirmNew(X.START_FEN));
  $('#btnRestart').addEventListener('click', () => confirmNew(S.game.startFen));
  $('#btnResign').addEventListener('click', resign);
  $('#hintClose').addEventListener('click', () => { if (S.hint && S.hint.running) engine.stop(); S.hint = null; S.token++; render(); });
  $('#hintBody').addEventListener('click', (e) => {
    const line = e.target.closest('.hint-line');
    if (!line || !humanCanMove()) return;
    const m = X.fromUci(line.dataset.uci);
    doMove(m.from, m.to);
  });
  document.querySelector('.board-area').addEventListener('click', (e) => {
    const b = e.target.closest('[data-bar-hint]');
    if (b) requestHint(false);
  });
  $('#btnSaveCurrent').addEventListener('click', () => savePositionDialog(S.game.fen(), `Thế cờ sau ${S.game.history.length} nửa nước`));
  $('#btnEditCurrent').addEventListener('click', () => { S.setupDraft = null; switchTab('setup'); });
  $('#btnCopyFen').addEventListener('click', () => copyText(S.game.fen()));

  // Xếp quân
  $('#palette').addEventListener('click', (e) => {
    const b = e.target.closest('.pal');
    if (!b || !S.setup) return;
    S.setup.tool = S.setup.tool === b.dataset.p ? 'move' : b.dataset.p;
    S.setup.sel = -1;
    renderSetupPanel(); renderMarks();
  });
  $('#toolMove').addEventListener('click', () => { if (S.setup) { S.setup.tool = 'move'; renderSetupPanel(); } });
  $('#toolErase').addEventListener('click', () => { if (S.setup) { S.setup.tool = 'erase'; S.setup.sel = -1; renderSetupPanel(); renderMarks(); } });
  const setBoard = (fen) => {
    const { board: b, turn } = X.parseFEN(fen);
    S.setup.board = b; S.setup.turn = turn; S.setup.sel = -1;
    S.setupDraft = S.setup;
    syncPieces(); renderMarks(); renderSetupPanel();
  };
  $('#setupClear').addEventListener('click', () => S.setup && setBoard('9/9/9/9/9/9/9/9/9/9 w'));
  $('#setupInitial').addEventListener('click', () => S.setup && setBoard(X.START_FEN));
  $('#setupKings').addEventListener('click', () => S.setup && setBoard('4k4/9/9/9/9/9/9/9/9/4K4 w'));
  $('#setupPlay').addEventListener('click', () => S.setup && playFromSetup());
  $('#setupSave').addEventListener('click', () => S.setup && savePositionDialog(setupFEN(), 'Thế trận ' + new Date().toLocaleString('vi-VN')));
  $('#fenLoad').addEventListener('click', () => {
    const v = $('#fenInput').value.trim();
    if (!v) return;
    try {
      const parts = v.split(/\s+/);
      setBoard(parts[0] + ' ' + (parts[1] === 'b' ? 'b' : 'w'));
      toast('Đã nạp FEN');
    } catch (err) { toast('FEN không hợp lệ: ' + err.message, 3500); }
  });

  // Sao lưu
  $('#savedSearch').addEventListener('input', renderSaved);
  $('#btnExport').addEventListener('click', () => {
    const list = getSaved();
    if (!list.length) { toast('Chưa có thế trận nào để xuất'); return; }
    const data = JSON.stringify({ app: 'co-tuong-pikafish', version: 1, positions: list }, null, 1);
    const d = new Date();
    const fname = `the-tran-co-tuong-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    modal({
      title: 'Xuất sao lưu thế trận',
      html: `<p class="muted small">${list.length} thế trận. Tải file về, hoặc sao chép nội dung rồi lưu thành file .json để mang sang máy khác (dùng nút <b>Nhập file</b>).</p>`,
      buttons: [
        { label: 'Đóng' },
        {
          label: 'Sao chép', onClick: () => {
            navigator.clipboard && navigator.clipboard.writeText(data).then(() => toast('Đã sao chép nội dung sao lưu'), () => toast('Trình duyệt chặn sao chép'));
          },
        },
        {
          label: '⇩ Tải file', cls: 'btn-primary', onClick: () => {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
            a.download = fname;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          },
        },
      ],
    });
  });
  $('#btnImport').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const json = JSON.parse(await f.text());
      const incoming = Array.isArray(json) ? json : json.positions;
      if (!Array.isArray(incoming)) throw new Error('Sai định dạng');
      const list = getSaved();
      const seen = new Set(list.map((x) => x.name + '|' + x.fen));
      let added = 0;
      for (const x of incoming) {
        if (!x || typeof x.fen !== 'string') continue;
        try { X.parseFEN(x.fen); } catch (err) { continue; }
        const key = (x.name || '') + '|' + x.fen;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), name: String(x.name || 'Thế trận'), fen: x.fen, created: x.created || Date.now() });
        added++;
      }
      setSaved(list);
      toast(`Đã nhập ${added} thế trận`);
    } catch (err) { toast('Không đọc được file: ' + err.message, 3500); }
  });

  // Phím tắt
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea')) return;
    if (!$('#modal').hidden) { if (e.key === 'Escape') closeModal(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    else if (e.key === 'h' || e.key === 'H') requestHint(false);
    else if (e.key === 'f' || e.key === 'F') $('#btnFlip').click();
    else if (e.key === 'Escape') { S.selected = -1; if (S.setup) S.setup.sel = -1; renderMarks(); }
  });

  /* ===================== Engine ===================== */
  function setPill(state, text) {
    const pill = $('#enginePill');
    pill.className = 'engine-pill ' + state;
    $('#engineText').textContent = text;
    pill.title = text;
  }
  const isMobile = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.deviceMemory && navigator.deviceMemory <= 4);

  async function initEngine() {
    S.engineReady = false;
    const variant = location.protocol === 'file:' ? 'lite' : (settings.engine || (isMobile() ? 'lite' : 'full'));
    setPill('busy', 'Đang tải engine Pikafish…');
    renderControls();
    try {
      let used = variant;
      try {
        await engine.init(variant, (msg) => setPill('busy', msg));
      } catch (e) {
        if (variant !== 'full') throw e;
        // bản đầy đủ không có/không tải được (vd. bản đưa lên web) -> dùng bản nhẹ
        console.warn('Bản đầy đủ lỗi, chuyển sang bản nhẹ:', e);
        used = 'lite';
        await engine.init('lite', (msg) => setPill('busy', msg));
      }
      S.engineReady = true;
      setPill('ok', `Pikafish sẵn sàng · bản ${used === 'full' ? 'đầy đủ' : 'nhẹ'}`);
      render();
      nextTurn();
    } catch (e) {
      console.error(e);
      setPill('err', 'Engine lỗi: ' + e.message);
      toast('Không khởi động được engine. Chế độ 2 người vẫn chơi được.', 5000);
      render();
    }
  }

  /* ===================== Khởi động ===================== */
  function restore() {
    const st = store.get('xq.current', null);
    if (!st) { S.flipped = false; return; }
    try {
      S.mode = st.mode === 'pvp' ? 'pvp' : 'ai';
      S.human = st.human === 'b' ? 'b' : 'w';
      S.level = Math.min(10, Math.max(1, st.level || 5));
      S.flipped = !!st.flipped;
      const g = new X.Game(st.startFen);
      for (const u of st.moves || []) if (!g.moveUci(u)) break;
      if (st.result) g.result = st.result;
      S.game = g;
      S.overShown = !!g.result;
    } catch (e) { S.game = new X.Game(); }
  }

  /* Cầu nối cho tính năng nhập thế cờ từ ảnh (js/import.js) */
  window.XQApp = {
    thumbSVG,
    loadIntoSetup(fen) {
      const { board: b, turn } = X.parseFEN(fen);
      S.setupDraft = { board: b, turn, tool: 'move', sel: -1 };
      if (S.tab === 'setup') enterSetup(false); else switchTab('setup');
      toast('Đã xếp quân theo ảnh – kiểm tra lại rồi bấm "Chơi thế này"', 4000);
    },
    play(fen, mode) {
      const turn = X.parseFEN(fen).turn;
      S.setup = null;
      S.mode = mode === 'ai' ? 'ai' : 'pvp';
      if (S.mode === 'ai') S.human = turn;
      switchTab('play', true);
      newGame(fen);
      toast(S.mode === 'ai' ? 'Đấu với máy từ thế trong ảnh' : 'Hai người chơi từ thế trong ảnh – mỗi bên đều có nút Gợi ý', 3500);
    },
    saveDialog: (fen, name) => savePositionDialog(fen, name),
  };

  restore();
  renderStatic();
  render();
  renderSaved();
  initEngine();
})();
