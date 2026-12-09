/* Nhập thế cờ từ ảnh: tải/dán/kéo thả ảnh -> tự dò bàn cờ -> đọc quân -> chỉnh 4 góc nếu cần -> xếp quân hoặc chơi ngay. */
(function () {
  'use strict';
  const X = window.Xiangqi;
  const V = window.XQVision;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const HAN = { K: '帥', A: '仕', B: '相', N: '傌', R: '俥', C: '炮', P: '兵', k: '將', a: '士', b: '象', n: '馬', r: '車', c: '砲', p: '卒' };
  const SIDE = { w: 'Đỏ', b: 'Đen' };
  const app = () => window.XQApp;

  const st = {
    img: null, prep: null, corners: null, turn: 'w', flip: 'auto', result: null,
    busy: false, drag: -1, url: null, det: null,
  };
  const cv = $('#impCanvas');
  const ctx = cv.getContext('2d');
  let view = { w: 0, h: 0, k: 1 };   // k: từ toạ độ ảnh (full) sang px CSS của canvas

  const toast = (m, ms) => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), ms || 2600); };
  const setBusy = (on, text) => { $('#impBusy').hidden = !on; if (text) $('#impBusyText').textContent = text; st.busy = on; };

  function open() { $('#imp').hidden = false; document.body.style.overflow = 'hidden'; }
  function close() { $('#imp').hidden = true; document.body.style.overflow = ''; }
  function showDrop() { $('#impDrop').hidden = false; $('#impWork').hidden = true; }

  /* ---------- nạp ảnh ---------- */
  function loadBlob(blob) {
    if (!blob || !/^image\//.test(blob.type)) { toast('Đây không phải file ảnh'); return; }
    if (!V) { toast('Không nạp được bộ nhận diện ảnh'); return; }
    open();
    if (st.url) URL.revokeObjectURL(st.url);
    st.url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      st.img = img;
      $('#impDrop').hidden = true; $('#impWork').hidden = false;
      layout();
      setBusy(true, 'Đang đọc ảnh…');
      drawAll();
      setTimeout(() => {
        try {
          st.prep = V.prepare(img);
          setBusy(true, 'Đang dò bàn cờ…');
        } catch (e) { setBusy(false); toast('Không đọc được ảnh: ' + e.message, 4000); showDrop(); return; }
        setTimeout(autoFind, 30);
      }, 30);
    };
    img.onerror = () => { toast('Không mở được ảnh này (định dạng lạ?)', 4000); };
    img.src = st.url;
  }

  function autoFind() {
    const f = st.prep.full;
    let det = null;
    try { det = V.locateBoard(st.prep); } catch (e) { console.error(e); }
    st.det = det;
    if (det) st.corners = det.corners;
    else {
      st.corners = [[0.1 * f.w, 0.08 * f.h], [0.9 * f.w, 0.08 * f.h], [0.1 * f.w, 0.92 * f.h], [0.9 * f.w, 0.92 * f.h]];
    }
    runAnalyze();
  }

  function runAnalyze() {
    if (!st.prep) return;
    setBusy(true, 'Đang đọc các quân…');
    setTimeout(() => {
      try { st.result = V.analyze(st.prep, st.corners, { flip: st.flip }); }
      catch (e) { console.error(e); st.result = null; toast('Lỗi khi đọc ảnh: ' + e.message, 4000); }
      setBusy(false);
      drawAll();
      updatePanel();
    }, 20);
  }

  /* ---------- vẽ ---------- */
  function layout() {
    if (!st.img) return;
    const stage = $('#impStage');
    const maxW = Math.max(240, stage.clientWidth || 600);
    const maxH = Math.max(260, window.innerHeight * 0.7);
    const ar = st.img.naturalWidth / st.img.naturalHeight;
    let w = maxW, h = w / ar;
    if (h > maxH) { h = maxH; w = h * ar; }
    const dpr = window.devicePixelRatio || 1;
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    view = { w, h, dpr, k: w / (st.prep ? st.prep.full.w : st.img.naturalWidth) };
    if (!st.prep) view.k = w / st.img.naturalWidth;
  }

  function gridPoint(H, c, r) { const [x, y] = V.applyH(H, c, r); return [x * view.k, y * view.k]; }

  function drawAll() {
    if (!st.img) return;
    const d = view.dpr || 1;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);
    ctx.drawImage(st.img, 0, 0, view.w, view.h);
    if (!st.corners) return;
    const H = V.solveHomography([[0, 0], [8, 0], [0, 9], [8, 9]], st.corners);
    // lưới
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(255, 213, 74, .85)';
    ctx.beginPath();
    for (let r = 0; r <= 9; r++) { const a = gridPoint(H, 0, r), b = gridPoint(H, 8, r); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    for (let c = 0; c <= 8; c++) { const a = gridPoint(H, c, 0), b = gridPoint(H, c, 9); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    ctx.stroke();
    // quân đã đọc
    const res = st.result;
    const pitch = Math.hypot(st.corners[1][0] - st.corners[0][0], st.corners[1][1] - st.corners[0][1]) / 8 * view.k;
    if (res) {
      for (const m of res.marks) {
        const [x, y] = gridPoint(H, m.c, m.r);
        const red = X.sideOf(m.piece) === 'w';
        ctx.beginPath(); ctx.arc(x, y, pitch * 0.34, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,.86)'; ctx.fill();
        ctx.lineWidth = m.flag ? 3 : 2; ctx.strokeStyle = m.flag ? '#ff8a00' : red ? '#c9302a' : '#222'; ctx.stroke();
        ctx.fillStyle = red ? '#b3261e' : '#1f1b17';
        ctx.font = `700 ${Math.round(pitch * 0.42)}px KaiTi, STKaiti, SimSun, "Noto Serif CJK SC", serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(HAN[m.piece], x, y + pitch * 0.02);
      }
      for (const u of res.unread || []) {
        const [x, y] = gridPoint(H, u.c, u.r);
        ctx.beginPath(); ctx.arc(x, y, pitch * 0.3, 0, Math.PI * 2); ctx.setLineDash([4, 3]); ctx.strokeStyle = '#ff8a00'; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#ff8a00'; ctx.font = `700 ${Math.round(pitch * 0.4)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', x, y);
      }
    }
    // 4 tay nắm kéo góc
    st.corners.forEach((c, i) => {
      const x = c[0] * view.k, y = c[1] * view.k;
      ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2);
      ctx.fillStyle = st.drag === i ? 'rgba(255,255,255,.55)' : 'rgba(255,213,74,.28)'; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = '#3a2a10'; ctx.stroke();
      ctx.lineWidth = 2.2; ctx.strokeStyle = '#ffd54a'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 5, y); ctx.lineTo(x + 5, y); ctx.moveTo(x, y - 5); ctx.lineTo(x, y + 5); ctx.lineWidth = 1.6; ctx.strokeStyle = '#ffd54a'; ctx.stroke();
    });
  }

  /* ---------- bảng điều khiển ---------- */
  function currentFen() { return st.result ? X.boardToFEN(st.result.board, st.turn) : null; }

  function updatePanel() {
    $$('#impTurn button').forEach((b) => b.classList.toggle('active', b.dataset.v === st.turn));
    $$('#impFlip button').forEach((b) => b.classList.toggle('active', b.dataset.v === st.flip));
    const res = st.result;
    const status = $('#impStatus');
    if (!res) { status.innerHTML = '<b>Chưa đọc được.</b> Kéo 4 chấm vàng vào 4 góc bàn cờ.'; return; }
    let w = 0, b = 0;
    res.board.forEach((p) => { if (p) { if (X.sideOf(p) === 'w') w++; else b++; } });
    const bits = [`Đã nhận <b>${res.count}</b> quân (Đỏ ${w}, Đen ${b})`];
    if (st.flip === 'auto') bits.push(res.flipped ? 'Đỏ đang ở phía trên ảnh' : 'Đỏ đang ở phía dưới ảnh');
    let html = `<div>${bits.join(' · ')}.</div>`;
    if (res.flagged) html += `<div class="warn">${res.flagged} quân viền cam là đoán không chắc.</div>`;
    if (res.unread && res.unread.length) html += `<div class="warn">${res.unread.length} ô có quân nhưng chưa đọc được (dấu ?).</div>`;
    if (st.det && !st.det.sure) html += '<div class="warn">Kiểm tra lưới: 4 chấm vàng phải nằm đúng 4 giao điểm ngoài cùng của bàn cờ (kéo để chỉnh).</div>';
    else if (!st.det) html += '<div class="warn">Không tự dò được bàn cờ – hãy kéo 4 chấm vàng vào 4 góc ngoài cùng (giao điểm đường kẻ).</div>';
    html += '<div class="muted small">Nhận sai thì bấm <b>Xếp vào bàn để chỉnh</b>: sửa vài quân là xong.</div>';
    status.innerHTML = html;
    const fen = currentFen();
    $('#impPreview').innerHTML = res.count && app() ? app().thumbSVG(fen) : '';
    const errs = res.count ? X.validatePosition(res.board, st.turn) : ['Chưa nhận được quân nào'];
    $('#impValidate').innerHTML = errs.length
      ? errs.map((e) => `<div class="err">✕ ${e.replace(/[&<>]/g, '')}</div>`).join('')
      : '<div class="ok">✓ Thế cờ hợp lệ.</div>';
    $('#impPvp').disabled = $('#impAi').disabled = errs.length > 0;
    $('#impSave').disabled = errs.length > 0;
    $('#impEdit').disabled = !res.count;
  }

  /* ---------- kéo 4 góc ---------- */
  function ptr(e) { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / view.k * (r.width ? view.w / r.width : 1), (e.clientY - r.top) / view.k * (r.height ? view.h / r.height : 1)]; }
  cv.addEventListener('pointerdown', (e) => {
    if (!st.corners || st.busy) return;
    const [x, y] = ptr(e);
    let best = -1, bd = (e.pointerType === 'touch' ? 34 : 24) / view.k;
    st.corners.forEach((c, i) => { const d = Math.hypot(c[0] - x, c[1] - y); if (d < bd) { bd = d; best = i; } });
    if (best >= 0) { st.drag = best; cv.setPointerCapture(e.pointerId); drawAll(); e.preventDefault(); }
  });
  cv.addEventListener('pointermove', (e) => {
    if (st.drag < 0) return;
    const f = st.prep.full;
    const [x, y] = ptr(e);
    st.corners[st.drag] = [Math.min(f.w, Math.max(0, x)), Math.min(f.h, Math.max(0, y))];
    drawAll();
  });
  const endDrag = () => { if (st.drag < 0) return; st.drag = -1; if (st.det) st.det.sure = true; runAnalyze(); };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);

  /* ---------- sự kiện ---------- */
  $('#btnImportImg').addEventListener('click', () => { open(); if (!st.img) showDrop(); });
  $('#impClose').addEventListener('click', close);
  $('#imp').addEventListener('click', (e) => { if (e.target.id === 'imp') close(); });
  $('#impDrop').addEventListener('click', () => $('#impFile').click());
  $('#impDrop').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') $('#impFile').click(); });
  $('#impOther').addEventListener('click', () => { $('#impFile').click(); });
  $('#impFile').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) loadBlob(f); });

  const imp = $('#imp');
  ['dragenter', 'dragover'].forEach((ev) => imp.addEventListener(ev, (e) => { e.preventDefault(); $('#impDrop').classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => imp.addEventListener(ev, (e) => { e.preventDefault(); $('#impDrop').classList.remove('over'); }));
  imp.addEventListener('drop', (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) loadBlob(f); });
  document.addEventListener('dragover', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', (e) => { if ($('#imp').hidden && e.dataTransfer && e.dataTransfer.files.length && /^image\//.test(e.dataTransfer.files[0].type)) { e.preventDefault(); loadBlob(e.dataTransfer.files[0]); } });
  document.addEventListener('paste', (e) => {
    const items = (e.clipboardData && e.clipboardData.items) || [];
    for (const it of items) if (it.kind === 'file' && /^image\//.test(it.type)) { e.preventDefault(); loadBlob(it.getAsFile()); return; }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#imp').hidden) close(); });
  window.addEventListener('resize', () => { if (!$('#imp').hidden && st.img) { layout(); drawAll(); } });

  $('#impTurn').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { st.turn = b.dataset.v; updatePanel(); } });
  $('#impFlip').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { st.flip = b.dataset.v; updatePanel(); runAnalyze(); } });

  const withFen = (fn) => () => { const fen = currentFen(); if (fen && app()) fn(fen); };
  $('#impEdit').addEventListener('click', withFen((fen) => { close(); app().loadIntoSetup(fen); }));
  $('#impPvp').addEventListener('click', withFen((fen) => { close(); app().play(fen, 'pvp'); }));
  $('#impAi').addEventListener('click', withFen((fen) => { close(); app().play(fen, 'ai'); }));
  $('#impSave').addEventListener('click', withFen((fen) => { app().saveDialog(fen, 'Thế từ ảnh ' + new Date().toLocaleString('vi-VN')); }));

  // để kiểm thử tự động
  window.XQImport = { loadBlob, state: st };
})();
