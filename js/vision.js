/* Nhận diện thế cờ từ ảnh chụp màn hình – chạy hoàn toàn trong trình duyệt, không gửi ảnh đi đâu.
 *
 * Quy trình:
 *  1. prepare(ảnh)            -> bản đủ nét (full) + bản thu nhỏ (small) để dò nhanh.
 *  2. autoDetect(prep)        -> tìm 4 góc bàn cờ: dò hình tròn quân (Hough) -> khớp lưới -> chấm điểm đường kẻ.
 *  3. analyze(prep, corners)  -> cắt từng giao điểm, xác định có quân không, màu (đỏ/đen), đọc chữ trên quân
 *                                bằng so khớp mẫu chữ (vẽ từ font hệ thống), rồi ép theo luật (số lượng, vị trí).
 */
(function (global) {
  'use strict';
  const X = global.Xiangqi;
  const TYPES = ['k', 'a', 'b', 'n', 'r', 'c', 'p'];
  const GLYPHS = {
    k: ['帥', '帅', '將', '将'], a: ['仕', '士'], b: ['相', '象'], n: ['傌', '馬', '马'],
    r: ['俥', '車', '车'], c: ['炮', '砲', '包'], p: ['兵', '卒'],
  };
  const WORDS = { k: ['Tướng', 'TƯỚNG'], a: ['Sĩ', 'SĨ'], b: ['Tượng', 'TƯỢNG'], n: ['Mã', 'MÃ'], r: ['Xe', 'XE'], c: ['Pháo', 'PHÁO'], p: ['Tốt', 'TỐT'] };
  const FONTS = ['KaiTi', 'STKaiti', 'SimSun', 'SimHei', 'Microsoft YaHei', 'Microsoft JhengHei', 'PMingLiU', 'DFKai-SB',
    'Noto Serif CJK SC', 'Noto Sans CJK SC', 'PingFang SC', 'Songti SC', 'Heiti SC', 'serif', 'sans-serif'];
  const G = 20;      // cạnh vector đặc trưng chữ
  const PS = 64;     // cạnh ảnh cắt cho mỗi giao điểm

  const median = (a) => { const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1]; };

  /* ---------- hình học ---------- */
  function solveHomography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    for (let i = 0; i < 8; i++) {
      let p = i;
      for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      const d = A[i][i] || 1e-12;
      for (let r = i + 1; r < 8; r++) {
        const f = A[r][i] / d;
        for (let c = i; c < 8; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    const h = new Array(8);
    for (let i = 7; i >= 0; i--) {
      let s = b[i];
      for (let c = i + 1; c < 8; c++) s -= A[i][c] * h[c];
      h[i] = s / (A[i][i] || 1e-12);
    }
    return h.concat([1]);
  }
  function applyH(h, x, y) {
    const w = h[6] * x + h[7] * y + 1;
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  }

  /* ---------- ảnh ---------- */
  function prepare(source) {
    const sw = source.naturalWidth || source.width, sh = source.naturalHeight || source.height;
    const mk = (maxDim) => {
      const s = Math.min(1, maxDim / Math.max(sw, sh));
      const w = Math.max(1, Math.round(sw * s)), h = Math.max(1, Math.round(sh * s));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(source, 0, 0, w, h);
      return { data: ctx.getImageData(0, 0, w, h).data, w, h, s };
    };
    const full = mk(2400), small = mk(800);
    const gray = new Float32Array(small.w * small.h);
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = 0.299 * small.data[j] + 0.587 * small.data[j + 1] + 0.114 * small.data[j + 2];
    small.gray = gray;
    return { full, small };
  }

  function sampleAt(img, x, y, out) {
    const { data, w, h } = img;
    x = Math.min(w - 1.001, Math.max(0, x - 0.5)); y = Math.min(h - 1.001, Math.max(0, y - 0.5));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
    const i00 = (y0 * w + x0) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
    const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
    out[0] = data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11;
    out[1] = data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11;
    out[2] = data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11;
  }

  function grayAt(g, w, h, x, y) {
    x = Math.min(w - 1.001, Math.max(0, x)); y = Math.min(h - 1.001, Math.max(0, y));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
    return g[i] * (1 - fx) * (1 - fy) + g[i + 1] * fx * (1 - fy) + g[i + w] * (1 - fx) * fy + g[i + w + 1] * fx * fy;
  }

  /* ---------- mẫu chữ ---------- */
  const RAD = new Float32Array(PS * PS);
  for (let y = 0; y < PS; y++) for (let x = 0; x < PS; x++) RAD[y * PS + x] = Math.hypot((x + 0.5) / PS - 0.5, (y + 0.5) / PS - 0.5);

  /** weights: Float32Array w*h trong [0,1] (1 = mực). Trả về vector chuẩn hoá G*G hoặc null. */
  function glyphVector(wt, w, h, thr) {
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    const colCnt = new Int32Array(w), rowCnt = new Int32Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (wt[y * w + x] > thr) { colCnt[x]++; rowCnt[y]++; }
    for (let x = 0; x < w; x++) if (colCnt[x] >= 2) { if (x < x0) x0 = x; x1 = x; }
    for (let y = 0; y < h; y++) if (rowCnt[y] >= 2) { if (y < y0) y0 = y; y1 = y; }
    if (x1 < x0 || y1 < y0) return null;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < 3 || bh < 3) return null;
    const v = new Float32Array(G * G);
    const SS = 4;
    for (let ty = 0; ty < G; ty++) for (let tx = 0; tx < G; tx++) {
      let s = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const px = x0 + Math.min(bw - 1, Math.floor((tx + (sx + 0.5) / SS) * bw / G));
        const py = y0 + Math.min(bh - 1, Math.floor((ty + (sy + 0.5) / SS) * bh / G));
        const q = wt[py * w + px];
        s += q < 0.12 ? 0 : q;
      }
      v[ty * G + tx] = s / (SS * SS);
    }
    // làm mờ 3x3 để chịu được nét dày/mỏng khác nhau
    const t = new Float32Array(G * G), o = new Float32Array(G * G);
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      const l = v[y * G + Math.max(0, x - 1)], c = v[y * G + x], r = v[y * G + Math.min(G - 1, x + 1)];
      t[y * G + x] = (l + 2 * c + r) / 4;
    }
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      const u = t[Math.max(0, y - 1) * G + x], c = t[y * G + x], d = t[Math.min(G - 1, y + 1) * G + x];
      o[y * G + x] = (u + 2 * c + d) / 4;
    }
    let mean = 0;
    for (let i = 0; i < o.length; i++) mean += o[i];
    mean /= o.length;
    let n = 0;
    for (let i = 0; i < o.length; i++) { o[i] -= mean; n += o[i] * o[i]; }
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < o.length; i++) o[i] /= n;
    o.aspect = bw / bh;
    o.cx = (x0 + x1 + 1) / 2 / w - 0.5; o.cy = (y0 + y1 + 1) / 2 / h - 0.5;
    return o;
  }

  /** Làm mảnh nét (Zhang-Suen): bin = Uint8Array w*h (0/1), sửa tại chỗ. */
  function thin(bin, w, h) {
    const g = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : bin[y * w + x]);
    let changed = true, guard = 0;
    while (changed && guard++ < 40) {
      changed = false;
      for (let step = 0; step < 2; step++) {
        const del = [];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          if (!bin[y * w + x]) continue;
          const p2 = g(x, y - 1), p3 = g(x + 1, y - 1), p4 = g(x + 1, y), p5 = g(x + 1, y + 1), p6 = g(x, y + 1), p7 = g(x - 1, y + 1), p8 = g(x - 1, y), p9 = g(x - 1, y - 1);
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let A = 0;
          for (let k = 0; k < 8; k++) if (!seq[k] && seq[k + 1]) A++;
          if (A !== 1) continue;
          if (step === 0 ? (p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0) : (p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0)) del.push(y * w + x);
        }
        if (del.length) { changed = true; for (const i of del) bin[i] = 0; }
      }
    }
  }

  /** Vector "xương" của chữ: không phụ thuộc độ dày nét. */
  function skeletonVector(wt, w, h, thr) {
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < bin.length; i++) bin[i] = wt[i] > thr ? 1 : 0;
    thin(bin, w, h);
    let x0 = w, x1 = -1, y0 = h, y1 = -1, n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bin[y * w + x]) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (n < 6) return null;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    let v = new Float32Array(G * G);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!bin[y * w + x]) continue;
      const fx = (x - x0 + 0.5) / bw * G - 0.5, fy = (y - y0 + 0.5) / bh * G - 0.5;
      const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy;
      for (const [dx, dy, wgt] of [[0, 0, (1 - ax) * (1 - ay)], [1, 0, ax * (1 - ay)], [0, 1, (1 - ax) * ay], [1, 1, ax * ay]]) {
        const X1 = Math.min(G - 1, Math.max(0, ix + dx)), Y1 = Math.min(G - 1, Math.max(0, iy + dy));
        v[Y1 * G + X1] += wgt;
      }
    }
    const k5 = [1, 2, 3, 2, 1];
    for (let pass = 0; pass < 2; pass++) {
      const t = new Float32Array(G * G);
      for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
        let a = 0, z = 0;
        for (let d = -2; d <= 2; d++) { const xx = x + d; if (xx < 0 || xx >= G) continue; a += v[y * G + xx] * k5[d + 2]; z += k5[d + 2]; }
        t[y * G + x] = a / z;
      }
      const o = new Float32Array(G * G);
      for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
        let a = 0, z = 0;
        for (let d = -2; d <= 2; d++) { const yy = y + d; if (yy < 0 || yy >= G) continue; a += t[yy * G + x] * k5[d + 2]; z += k5[d + 2]; }
        o[y * G + x] = a / z;
      }
      v = o;
    }
    let mean = 0;
    for (let i = 0; i < v.length; i++) mean += v[i];
    mean /= v.length;
    let nn = 0;
    for (let i = 0; i < v.length; i++) { v[i] -= mean; nn += v[i] * v[i]; }
    nn = Math.sqrt(nn) || 1;
    for (let i = 0; i < v.length; i++) v[i] /= nn;
    return v;
  }

  /* Mã hoá vector mẫu thành chuỗi base64 (int8) để đóng gói sẵn, không phụ thuộc font của máy người dùng. */
  function encVec(v) {
    let m = 0;
    for (let i = 0; i < v.length; i++) m = Math.max(m, Math.abs(v[i]));
    const q = new Int8Array(v.length);
    for (let i = 0; i < v.length; i++) q[i] = Math.round(v[i] / (m || 1) * 127);
    let bin = '';
    const u = new Uint8Array(q.buffer);
    for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]);
    return btoa(bin);
  }
  function decVec(b64) {
    const bin = atob(b64);
    const q = new Int8Array(bin.length);
    for (let i = 0; i < bin.length; i++) q[i] = (bin.charCodeAt(i) << 24) >> 24;
    const v = new Float32Array(q.length);
    let mean = 0;
    for (let i = 0; i < q.length; i++) { v[i] = q[i]; mean += q[i]; }
    mean /= q.length;
    let n = 0;
    for (let i = 0; i < v.length; i++) { v[i] -= mean; n += v[i] * v[i]; }
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < v.length; i++) v[i] /= n;
    return v;
  }
  /** Xuất toàn bộ mẫu (để tạo js/glyph-templates.js). extra: [{type:'k', vec}] mẫu lấy từ ảnh thật. */
  function exportTemplates(extra) {
    const list = buildTemplatesFromFonts();
    const out = [];
    list.forEach((arr, ti) => arr.forEach((t) => out.push([TYPES[ti], +t.aspect.toFixed(3), encVec(t), t.sk ? encVec(t.sk) : '', t.label || ''])));
    for (const e of extra || []) out.push([e.type, +e.vec.aspect.toFixed(3), encVec(e.vec), e.vec.sk ? encVec(e.vec.sk) : '', e.label || '']);
    return { G, n: out.length, t: out };
  }

  let TEMPLATES = null;
  /** Ưu tiên bộ mẫu đóng gói sẵn (js/glyph-templates.js) để mọi thiết bị cho cùng kết quả. */
  function buildTemplates() {
    if (TEMPLATES) return TEMPLATES;
    const pack = global.XQ_GLYPHS;
    if (pack && pack.G === G && Array.isArray(pack.t) && pack.t.length) {
      const list = TYPES.map(() => []);
      for (const [type, aspect, v, sk, label] of pack.t) {
        const ti = TYPES.indexOf(type);
        if (ti < 0) continue;
        const vec = decVec(v);
        vec.aspect = aspect;
        if (sk) vec.sk = decVec(sk);
        vec.label = label;
        list[ti].push(vec);
      }
      TEMPLATES = list;
      return list;
    }
    TEMPLATES = buildTemplatesFromFonts();
    return TEMPLATES;
  }

  function buildTemplatesFromFonts() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 96;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const list = TYPES.map(() => []);
    const render = (text, font, weight, latin) => {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 96, 96);
      ctx.fillStyle = '#000'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      let size = 66;
      ctx.font = `${weight} ${size}px ${font}`;
      if (latin) { const m = ctx.measureText(text).width; if (m > 88) size = Math.floor(size * 88 / m); ctx.font = `${weight} ${size}px ${font}`; }
      ctx.fillText(text, 48, 50);
      const d = ctx.getImageData(0, 0, 96, 96).data;
      const wt = new Float32Array(96 * 96);
      for (let i = 0; i < wt.length; i++) wt[i] = (255 - d[i * 4 + 1]) / 255;
      const gv = glyphVector(wt, 96, 96, 0.4);
      if (gv) gv.sk = skeletonVector(wt, 96, 96, 0.45);
      return gv;
    };
    const add = (ti, v) => {
      if (!v) return;
      for (const e of list[ti]) { let d = 0; for (let i = 0; i < v.length; i++) d += v[i] * e[i]; if (d > 0.995) return; }
      list[ti].push(v);
    };
    TYPES.forEach((t, ti) => {
      for (const ch of GLYPHS[t]) for (const f of FONTS) for (const wgt of ['400', '700']) { const v = render(ch, `"${f}", serif`, wgt, false); if (v) v.label = ch + '|' + f + '|' + wgt; add(ti, v); }
      for (const wd of WORDS[t]) for (const f of ['"Segoe UI", Arial, sans-serif', 'Georgia, serif']) for (const wgt of ['400', '700']) { const v = render(wd, f, wgt, true); if (v) v.label = wd + '|' + f + '|' + wgt; add(ti, v); }
    });
    return list;
  }

  function rot180(v) { const o = new Float32Array(v.length); for (let i = 0; i < v.length; i++) o[i] = v[v.length - 1 - i]; o.aspect = v.aspect; if (v.sk) { o.sk = new Float32Array(v.sk.length); for (let i = 0; i < v.sk.length; i++) o.sk[i] = v.sk[v.sk.length - 1 - i]; } return o; }

  function matchGlyph(vec, detail) {
    const tpl = buildTemplates();
    const vr = rot180(vec);
    return tpl.map((arr, ti) => {
      let best = -1;
      for (const t of arr) {
        const before = best;
        let a = 0, b = 0;
        for (let i = 0; i < t.length; i++) { a += vec[i] * t[i]; b += vr[i] * t[i]; }
        if (vec.sk && t.sk) {
          let a2 = 0, b2 = 0;
          for (let i = 0; i < t.sk.length; i++) { a2 += vec.sk[i] * t.sk[i]; b2 += vr.sk[i] * t.sk[i]; }
          a = (a + a2) / 2; b = (b + b2) / 2;
        }
        const pen = 0.15 * Math.abs(Math.log(vec.aspect / t.aspect));
        if (a - pen > best) best = a - pen;
        if (b - pen > best) best = b - pen;
        if (detail && best > before) detail[ti] = t.label;
      }
      return best;
    });
  }

  /* ---------- phân tích từng giao điểm ---------- */
  const dist3 = (a, b, c, d, e, f) => Math.sqrt((a - d) * (a - d) + (b - e) * (b - e) + (c - f) * (c - f));
  const chroma = (c) => c[0] - (c[1] + c[2]) / 2;   // độ "đỏ" của một màu

  function samplePatch(img, H, c, r) {
    const out = new Uint8ClampedArray(PS * PS * 3), px = [0, 0, 0];
    for (let y = 0; y < PS; y++) for (let x = 0; x < PS; x++) {
      const [ix, iy] = applyH(H, c + (x + 0.5) / PS - 0.5, r + (y + 0.5) / PS - 0.5);
      sampleAt(img, ix, iy, px);
      const o = (y * PS + x) * 3;
      out[o] = px[0]; out[o + 1] = px[1]; out[o + 2] = px[2];
    }
    return out;
  }

  function estimateBackground(img, H) {
    const rs = [], gs = [], bs = [], px = [0, 0, 0];
    for (let r = 0; r < 9; r++) {
      if (r === 4) continue;
      for (let c = 0; c < 8; c++) {
        if ((c === 3 || c === 4) && (r <= 1 || r >= 7)) continue;
        const [x, y] = applyH(H, c + 0.5, r + 0.5);
        sampleAt(img, x, y, px);
        rs.push(px[0]); gs.push(px[1]); bs.push(px[2]);
      }
    }
    const med = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1];
    const bg = [med(rs), med(gs), med(bs)];
    const ds = rs.map((_, i) => dist3(rs[i], gs[i], bs[i], bg[0], bg[1], bg[2])).sort((p, q) => p - q);
    const spread = ds[Math.floor(ds.length * 0.9)] || 0;
    return { bg, T: Math.max(45, spread * 2) };
  }

  function presence(patch, bgi, extra) {
    let tot = 0, diff = 0;
    const bgs = [bgi.bg].concat(extra || []);
    for (let i = 0; i < PS * PS; i++) {
      if (RAD[i] >= 0.36) continue;
      tot++;
      let m = 1e9;
      for (const b of bgs) { const d = dist3(patch[i * 3], patch[i * 3 + 1], patch[i * 3 + 2], b[0], b[1], b[2]); if (d < m) m = d; }
      if (m > bgi.T) diff++;
    }
    return diff / tot;
  }

  /** Số cung (trong 24) có cạnh hướng tâm ở bán kính viền quân: quân có đường viền tròn; đường kẻ đi xuyên tâm thì không. */
  function circleHits(patch, R) {
    const gray = new Float32Array(PS * PS);
    for (let i = 0; i < PS * PS; i++) gray[i] = 0.299 * patch[i * 3] + 0.587 * patch[i * 3 + 1] + 0.114 * patch[i * 3 + 2];
    const best = new Float32Array(24);
    for (let y = 1; y < PS - 1; y++) for (let x = 1; x < PS - 1; x++) {
      const i = y * PS + x, r = RAD[i];
      if (r < 0.84 * R || r > 1.12 * R) continue;
      const gx = (gray[i - PS + 1] + 2 * gray[i + 1] + gray[i + PS + 1]) - (gray[i - PS - 1] + 2 * gray[i - 1] + gray[i + PS - 1]);
      const gy = (gray[i + PS - 1] + 2 * gray[i + PS] + gray[i + PS + 1]) - (gray[i - PS - 1] + 2 * gray[i - PS] + gray[i - PS + 1]);
      const m = Math.hypot(gx, gy);
      if (m < 60) continue;
      const rx = (x + 0.5) / PS - 0.5, ry = (y + 0.5) / PS - 0.5;
      if (Math.abs((gx * rx + gy * ry) / (m * Math.hypot(rx, ry))) < 0.75) continue;
      const k = Math.floor((Math.atan2(ry, rx) + Math.PI) / (2 * Math.PI) * 24) % 24;
      if (m > best[k]) best[k] = m;
    }
    let n = 0;
    for (let k = 0; k < 24; k++) if (best[k] > 0) n++;
    return n;
  }

  function pieceRadius(patches, bgi) {
    const rs = [];
    const [br, bgc, bb] = bgi.bg;
    for (const p of patches) {
      const tot = new Float32Array(50), cnt = new Float32Array(50);
      for (let i = 0; i < PS * PS; i++) {
        const b = Math.floor(RAD[i] * 100);
        if (b >= 50) continue;
        tot[b]++;
        if (dist3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], br, bgc, bb) > bgi.T) cnt[b]++;
      }
      let R = 0;
      for (let b = 15; b < 50; b++) if (tot[b] && cnt[b] / tot[b] >= 0.55) R = (b + 1) / 100;
      if (R) rs.push(R);
    }
    if (!rs.length) return 0.42;
    rs.sort((a, b) => a - b);
    return Math.min(0.5, Math.max(0.3, rs[rs.length >> 1]));
  }

  /** Tách chữ khỏi nền quân: k-means 2 màu (nền quân = đa số, chữ = thiểu số) rồi tính độ đậm mềm của từng điểm. */
  function extractGlyph(patch, R) {
    const lim = 0.84 * R;
    const idx = [];
    for (let i = 0; i < PS * PS; i++) if (RAD[i] < lim) idx.push(i);
    const col = (i) => [patch[i * 3], patch[i * 3 + 1], patch[i * 3 + 2]];
    const hist = new Map();
    for (const i of idx) { const k = ((patch[i * 3] >> 4) << 8) | ((patch[i * 3 + 1] >> 4) << 4) | (patch[i * 3 + 2] >> 4); hist.set(k, (hist.get(k) || 0) + 1); }
    let mk = 0, mc = -1;
    for (const [k, v] of hist) if (v > mc) { mc = v; mk = k; }
    let c0 = [((mk >> 8) & 15) * 16 + 8, ((mk >> 4) & 15) * 16 + 8, (mk & 15) * 16 + 8];
    let far = idx[0], fd = -1;
    for (const i of idx) { const d = dist3(patch[i * 3], patch[i * 3 + 1], patch[i * 3 + 2], c0[0], c0[1], c0[2]); if (d > fd) { fd = d; far = i; } }
    let c1 = col(far);
    const asg = new Uint8Array(PS * PS);
    for (let it = 0; it < 8; it++) {
      const s = [[0, 0, 0, 0], [0, 0, 0, 0]];
      for (const i of idx) {
        const p = col(i);
        const a = dist3(p[0], p[1], p[2], c0[0], c0[1], c0[2]) <= dist3(p[0], p[1], p[2], c1[0], c1[1], c1[2]) ? 0 : 1;
        asg[i] = a; s[a][0] += p[0]; s[a][1] += p[1]; s[a][2] += p[2]; s[a][3]++;
      }
      if (s[0][3]) c0 = [s[0][0] / s[0][3], s[0][1] / s[0][3], s[0][2] / s[0][3]];
      if (s[1][3]) c1 = [s[1][0] / s[1][3], s[1][1] / s[1][3], s[1][2] / s[1][3]];
    }
    let n1 = 0;
    for (const i of idx) n1 += asg[i];
    let fill = c0, inkId = 1;
    if (n1 > idx.length / 2) { fill = c1; inkId = 0; }
    // màu mực "đậm nhất": trung bình 30% điểm xa màu nền quân nhất trong nhóm mực
    const inkPix = idx.filter((i) => asg[i] === inkId)
      .map((i) => ({ i, d: dist3(patch[i * 3], patch[i * 3 + 1], patch[i * 3 + 2], fill[0], fill[1], fill[2]) }))
      .sort((a, b) => b.d - a.d);
    const take = Math.max(1, Math.ceil(inkPix.length * 0.3));
    const ink = [0, 0, 0];
    for (let q = 0; q < take; q++) { const i = inkPix[q].i; ink[0] += patch[i * 3]; ink[1] += patch[i * 3 + 1]; ink[2] += patch[i * 3 + 2]; }
    ink[0] /= take; ink[1] /= take; ink[2] /= take;
    const dv = [ink[0] - fill[0], ink[1] - fill[1], ink[2] - fill[2]];
    const dd = dv[0] * dv[0] + dv[1] * dv[1] + dv[2] * dv[2] || 1;
    const mask = new Float32Array(PS * PS);
    const all = [];
    for (let i = 0; i < PS * PS; i++) if (RAD[i] < 0.98 * R) all.push(i);
    for (const i of all) {
      const t = ((patch[i * 3] - fill[0]) * dv[0] + (patch[i * 3 + 1] - fill[1]) * dv[1] + (patch[i * 3 + 2] - fill[2]) * dv[2]) / dd;
      mask[i] = Math.min(1, Math.max(0, (t - 0.22) / 0.6));
    }
    // Tâm thật của quân có thể lệch vài điểm ảnh so với lưới: tìm độ lệch làm vòng viền trong "tròn" nhất.
    const rad = new Float32Array(PS * PS);
    const radAt = (dx, dy) => { for (const i of all) { const x = i % PS, y = (i / PS) | 0; rad[i] = Math.hypot((x + 0.5 - dx) / PS - 0.5, (y + 0.5 - dy) / PS - 0.5); } };
    const ringScore = () => {
      const tot = new Float32Array(16), cov = new Float32Array(16);
      const w = 0.03 * R;
      for (const i of all) {
        const r = rad[i];
        if (r < 0.55 * R || r >= 0.55 * R + 16 * w) continue;
        const b = Math.floor((r - 0.55 * R) / w);
        tot[b]++; if (mask[i] > 0.3) cov[b]++;
      }
      let best = 0;
      for (let b = 0; b < 16; b++) if (tot[b] >= 10) best = Math.max(best, cov[b] / tot[b]);
      return best;
    };
    radAt(0, 0);
    let bestS = ringScore(), bdx = 0, bdy = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      if (!dx && !dy) continue;
      radAt(dx, dy);
      const sc = ringScore();
      if (sc > bestS + 0.04) { bestS = sc; bdx = dx; bdy = dy; }
    }
    radAt(bdx, bdy);
    // bỏ vòng tròn viền trong của quân: lớp bán kính hẹp mà mực phủ (gần) mọi hướng quanh tâm
    let cut = 0.84 * R;
    for (let rr = 0.5; rr < 0.95; rr += 0.02) {
      const lo = rr * R, hi = (rr + 0.05) * R;
      const sect = new Uint8Array(24);
      let nsec = 0;
      for (const i of all) {
        if (rad[i] < lo || rad[i] >= hi || mask[i] <= 0.12) continue;
        const x = i % PS, y = (i / PS) | 0;
        const k = Math.floor((Math.atan2(y + 0.5 - bdy - PS / 2, x + 0.5 - bdx - PS / 2) + Math.PI) / (2 * Math.PI) * 24) % 24;
        if (!sect[k]) { sect[k] = 1; nsec++; }
      }
      if (nsec >= 20) {
        for (const i of all) if (rad[i] >= lo - 0.03 * R && rad[i] < hi + 0.04 * R) mask[i] = 0;
        if (lo - 0.03 * R < cut) cut = lo - 0.03 * R;
      }
    }
    for (const i of all) if (rad[i] >= cut) mask[i] = 0;
    // loại các mảnh liên thông chỉ nằm ở rìa quân (phần còn sót của vòng viền, bóng, hoa văn)
    const lab = new Int32Array(PS * PS);
    let nl = 0;
    for (const i0 of all) {
      if (mask[i0] <= 0.3 || lab[i0]) continue;
      nl++;
      const stack = [i0], pix = [];
      lab[i0] = nl;
      let minR = 9;
      while (stack.length) {
        const i = stack.pop();
        pix.push(i);
        if (rad[i] < minR) minR = rad[i];
        const x = i % PS, y = (i / PS) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= PS || ny >= PS) continue;
          const j = ny * PS + nx;
          if (mask[j] > 0.3 && !lab[j]) { lab[j] = nl; stack.push(j); }
        }
      }
      if (minR >= 0.6 * R) for (const i of pix) mask[i] = 0;
    }
    let cnt = 0;
    for (const i of all) if (mask[i] > 0.5) cnt++;
    return { mask, cnt, area: idx.length, fill, ink };
  }

  /** Trả về mảng ô: {c, r, side, scores[7], conf} cho mỗi giao điểm có quân (toạ độ lưới theo ảnh). */
  function readCells(prep, corners) {
    const img = prep.full;
    const H = solveHomography([[0, 0], [8, 0], [0, 9], [8, 9]], corners);
    const bgi = estimateBackground(img, H);
    const patches = [], fr = [], special = [];
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const p = samplePatch(img, H, c, r);
      patches.push(p);
      fr.push(presence(p, bgi));
      // ô sát mép/cung/sông có nền khác nền sân: không tin phép so màu nền
      special.push(c === 0 || c === 8 || r === 0 || r === 9 || r === 4 || r === 5 || (c >= 3 && c <= 5 && (r <= 2 || r >= 7)));
    }
    const R = pieceRadius(patches.filter((_, i) => fr[i] > 0.6 && !special[i]).concat(patches.filter((_, i) => fr[i] > 0.75 && special[i])), bgi);
    const cir = patches.map((p) => circleHits(p, R));
    const cells = [], present = new Array(90).fill(0);
    for (let i = 0; i < 90; i++) {
      if (!((!special[i] && fr[i] >= 0.56) || cir[i] >= 16)) continue;
      present[i] = 1;
      const gl = extractGlyph(patches[i], R);
      if (gl.cnt / gl.area < 0.03) continue;
      const vec = glyphVector(gl.mask, PS, PS, 0.4);
      if (!vec) continue;
      vec.sk = skeletonVector(gl.mask, PS, PS, 0.45);
      const scores = matchGlyph(vec);
      const red = chroma(gl.ink) > 38 || chroma(gl.fill) > 95;
      cells.push({ c: i % 9, r: Math.floor(i / 9), side: red ? 'w' : 'b', scores, presence: fr[i], circle: cir[i], ink: gl.ink, fill: gl.fill, gcx: vec.cx, gcy: vec.cy, vec });
    }
    return { cells, present, R, bg: bgi.bg, fr: cir.map((n, i) => present[i] ? Math.max(0.9, fr[i]) : Math.min(0.3, fr[i])), circle: cir };
  }

  /** Đọc các ô; nếu lưới lệch nhẹ thì dịch lưới theo độ lệch trung vị của tâm chữ so với tâm ô rồi đọc lại. */
  function readRefined(prep, corners, noRefine) {
    let cur = corners, r = readCells(prep, cur);
    if (!noRefine && r.cells.length >= 5) {
      const dx = median(r.cells.map((c) => c.gcx)), dy = median(r.cells.map((c) => c.gcy));
      const d = Math.hypot(dx, dy);
      if (d > 0.012 && d < 0.2) {
        const H = solveHomography([[0, 0], [8, 0], [0, 9], [8, 9]], cur);
        cur = [[0, 0], [8, 0], [0, 9], [8, 9]].map(([u, v]) => applyH(H, u + dx, v + dy));
        r = readCells(prep, cur);
      }
    }
    r.corners = cur;
    return r;
  }

  /** Gán loại quân cho từng ô theo luật (số lượng, vị trí đứng). Trả về {items, cost}; cost càng thấp càng hợp lý. */
  function assignCells(cells, flipped) {
    const startBoard = X.parseFEN(X.START_FEN).board;
    let cost = 0;
    const items = cells.map((ce) => {
      const sq = flipped ? (9 - ce.r) * 9 + (8 - ce.c) : ce.r * 9 + ce.c;
      const sc = ce.scores.slice();
      const sp = startBoard[sq];
      if (sp && X.sideOf(sp) === ce.side) sc[TYPES.indexOf(sp.toLowerCase())] += 0.05;   // thiên nhẹ về vị trí xuất phát
      const order = TYPES.map((_, i) => i).sort((a, b) => sc[b] - sc[a]);
      return { cell: ce, sq, sc, order, best: sc[order[0]], type: null, flag: false };
    }).sort((a, b) => b.best - a.best);
    const counts = {};
    const pieceOf = (it, t) => (it.cell.side === 'w' ? TYPES[t].toUpperCase() : TYPES[t]);
    for (const it of items) {
      let placed = false;
      for (const t of it.order) {
        const p = pieceOf(it, t);
        if ((counts[p] || 0) < X.MAX_COUNT[TYPES[t]] && X.canStandOn(p, it.sq)) {
          it.type = t; counts[p] = (counts[p] || 0) + 1; placed = true; break;
        }
      }
      if (!placed) { it.type = it.order[0]; it.flag = true; cost += 6; const p = pieceOf(it, it.type); counts[p] = (counts[p] || 0) + 1; }
      else if (it.type !== it.order[0]) { it.flag = true; cost += 1; }
      if (it.best < 0.42 || it.best - it.sc[it.order[1]] < 0.04) it.flag = true;
    }
    // mỗi bên phải có đúng 1 tướng: nếu thiếu, chọn quân nằm trong cung có điểm "tướng" cao nhất
    for (const side of ['w', 'b']) {
      const kp = side === 'w' ? 'K' : 'k';
      if (items.some((it) => it.cell.side === side && it.type === 0)) continue;
      cost += 4;
      let cand = null;
      for (const it of items) {
        if (it.cell.side !== side || !X.canStandOn(kp, it.sq)) continue;
        if (!cand || it.sc[0] > cand.sc[0]) cand = it;
      }
      if (cand) { cand.type = 0; cand.flag = true; }
    }
    return { items, cost, pieceOf };
  }

  /** corners: [a9, i9, a0, i0] = 4 giao điểm ngoài cùng (trên-trái, trên-phải, dưới-trái, dưới-phải theo ảnh). */
  function analyze(prep, corners, opts) {
    opts = opts || {};
    const { cells, present, R, fr, corners: refined, circle } = readRefined(prep, corners, opts.noRefine);
    const A = assignCells(cells, false), B = assignCells(cells, true);
    let flipped;
    if (opts.flip === 'flipped') flipped = true;
    else if (opts.flip === 'normal') flipped = false;
    else if (A.cost !== B.cost) flipped = B.cost < A.cost;
    else {
      // hoà: dựa vào vị trí tướng đỏ
      let best = null;
      for (const ce of cells) if (ce.side === 'w' && ce.scores[0] > 0.4 && (!best || ce.scores[0] > best.scores[0])) best = ce;
      flipped = !!best && best.r < 5;
    }
    const { items, pieceOf } = flipped ? B : A;
    const board = new Array(90).fill(null);
    const marks = [];
    for (const it of items) {
      const p = pieceOf(it, it.type);
      if (board[it.sq]) continue;
      board[it.sq] = p;
      marks.push({ c: it.cell.c, r: it.cell.r, sq: it.sq, piece: p, flag: it.flag, conf: it.best });
    }
    return { board, marks, flipped, pieceRadius: R, presence: fr, refined, circle,
      unread: present.map((v, i) => v && !cells.some((ce) => ce.r * 9 + ce.c === i) ? { c: i % 9, r: Math.floor(i / 9) } : null).filter(Boolean), count: marks.length, flagged: marks.filter((m) => m.flag).length };
  }

  /* ---------- tự dò bàn cờ ---------- */
  function lineHit(g, w, h, x, y, nx, ny, k) {
    const c = grayAt(g, w, h, x, y), a = grayAt(g, w, h, x + nx * k, y + ny * k), b = grayAt(g, w, h, x - nx * k, y - ny * k);
    const d = Math.abs(c - (a + b) / 2);
    return d > 14 && Math.abs(a - b) < 0.7 * d;
  }

  function fitAxis(vals, R) {
    const s = vals.slice().sort((a, b) => a - b);
    const cl = [];
    for (const v of s) {
      const last = cl[cl.length - 1];
      if (last && v - last.sum / last.n <= 0.3 * R) { last.sum += v; last.n++; } else cl.push({ sum: v, n: 1 });
    }
    const m = cl.map((c) => c.sum / c.n);
    if (m.length < 2) return null;
    let gmin = Infinity;
    for (let i = 1; i < m.length; i++) gmin = Math.min(gmin, m[i] - m[i - 1]);
    const k = gmin <= 3.0 * R ? 1 : Math.round(gmin / (2.45 * R));
    let p = gmin / k;
    const idx = m.map((v) => Math.round((v - m[0]) / p));
    for (let i = 1; i < idx.length; i++) if (idx[i] === idx[i - 1]) return null;
    // hồi quy để tinh chỉnh bước lưới
    const n = idx.length;
    const mi = idx.reduce((a, b) => a + b, 0) / n, mv = m.reduce((a, b) => a + b, 0) / n;
    let num = 0, den = 0;
    idx.forEach((q, i) => { num += (q - mi) * (m[i] - mv); den += (q - mi) * (q - mi); });
    p = den ? num / den : p;
    return { p, o: mv - p * mi, idx };
  }

  function houghCenters(sm) {
    const { w, h, gray: g } = sm;
    const mag = new Float32Array(w * h), gxA = new Float32Array(w * h), gyA = new Float32Array(w * h);
    let mx = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = (g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - 1] + g[i + w - 1]);
      const gy = (g[i + w - 1] + 2 * g[i + w] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - w] + g[i - w + 1]);
      gxA[i] = gx; gyA[i] = gy; const m = Math.hypot(gx, gy); mag[i] = m; if (m > mx) mx = m;
    }
    const bins = new Int32Array(256);
    for (let i = 0; i < mag.length; i++) bins[Math.min(255, Math.floor(mag[i] / (mx || 1) * 255))]++;
    let acc = 0, thr = 0;
    for (let b = 0; b < 256; b++) { acc += bins[b]; if (acc > mag.length * 0.88) { thr = b / 255 * mx; break; } }
    thr = Math.max(30, thr);
    const ex = [], ey = [], ux = [], uy = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (mag[i] > thr) { ex.push(x); ey.push(y); ux.push(gxA[i] / mag[i]); uy.push(gyA[i] / mag[i]); }
    }
    const Rmin = 6, Rmax = Math.min(46, Math.floor(Math.min(w, h) / 6));
    const A = new Uint16Array(w * h);
    const perR = [];
    for (let r = Rmin; r <= Rmax; r++) {
      A.fill(0);
      for (let e = 0; e < ex.length; e++) {
        let x1 = Math.round(ex[e] + ux[e] * r), y1 = Math.round(ey[e] + uy[e] * r);
        if (x1 >= 0 && x1 < w && y1 >= 0 && y1 < h) A[y1 * w + x1]++;
        x1 = Math.round(ex[e] - ux[e] * r); y1 = Math.round(ey[e] - uy[e] * r);
        if (x1 >= 0 && x1 < w && y1 >= 0 && y1 < h) A[y1 * w + x1]++;
      }
      const need = 0.4 * 2 * Math.PI * r, cand = [];
      for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        if (A[i] < 3) continue;
        const v = A[i - 1] + A[i] + A[i + 1] + A[i - w - 1] + A[i - w] + A[i - w + 1] + A[i + w - 1] + A[i + w] + A[i + w + 1];
        if (v >= need) cand.push({ x, y, v, r });
      }
      cand.sort((a, b) => b.v - a.v);
      const kept = [];
      for (const c of cand) { if (kept.length > 80) break; if (!kept.some((k) => Math.abs(k.x - c.x) < 0.8 * r && Math.abs(k.y - c.y) < 0.8 * r)) kept.push(c); }
      perR.push({ r, kept });
    }
    // bán kính đúng = bán kính cho nhiều tâm tròn nằm trên cùng một lưới đều (ưu tiên vòng tròn lớn)
    let pick = null;
    for (const e of perR) {
      e.lat = e.kept.length >= 3 ? latticeInliers(e.kept, e.r) : null;
      e.n = e.lat ? e.lat.inliers.length : 0;
      e.val = e.n * e.r;
      if (e.n >= 3 && (!pick || e.val > pick.val * 1.0001)) pick = e;
    }
    if (!pick) return null;
    return { centers: pick.lat.inliers, R: pick.r, lat: pick.lat };
  }

  /** Chọn các tâm quân nằm trên cùng một lưới đều (loại logo, nút tròn… không thuộc bàn cờ). */
  function latticeInliers(centers, R) {
    const Dx = [], Dy = [];
    for (let i = 0; i < centers.length; i++) for (let j = i + 1; j < centers.length; j++) {
      const dx = Math.abs(centers[i].x - centers[j].x), dy = Math.abs(centers[i].y - centers[j].y);
      if (dy < 0.25 * R && dx > 1.7 * R && dx < 3.3 * R) Dx.push(dx);
      if (dx < 0.25 * R && dy > 1.7 * R && dy < 3.3 * R) Dy.push(dy);
    }
    if (!Dx.length && !Dy.length) return null;
    const px0 = Dx.length ? median(Dx) : median(Dy), py0 = Dy.length ? median(Dy) : px0;
    let best = null;
    for (const a of centers) {
      const inl = centers.filter((c) => {
        const u = (c.x - a.x) / px0, v = (c.y - a.y) / py0;
        return Math.abs(u - Math.round(u)) < 0.2 && Math.abs(v - Math.round(v)) < 0.2 && Math.abs(Math.round(u)) <= 8 && Math.abs(Math.round(v)) <= 9;
      });
      if (!best || inl.length > best.length) { best = inl; best.anchor = a; }
    }
    return best && best.length >= 3 ? { inliers: best, px0, py0, anchor: best.anchor } : null;
  }

  function autoDetect(prep) {
    const sm = prep.small;
    const hc = houghCenters(sm);
    if (!hc) return null;
    const lat = hc.lat;
    const R = hc.R;
    let px = lat.px0, py = lat.py0, ox = lat.anchor.x, oy = lat.anchor.y;
    // chọn cửa sổ 9x10 chứa nhiều tâm nhất (loại logo/nút tròn lạc vào lưới), rồi tinh chỉnh bước lưới bằng hồi quy
    const idxOf = (c) => [Math.round((c.x - ox) / px), Math.round((c.y - oy) / py)];
    const raw = lat.inliers.map(idxOf);
    const cLo = Math.min(...raw.map((q) => q[0])), cHi = Math.max(...raw.map((q) => q[0]));
    const rLo = Math.min(...raw.map((q) => q[1])), rHi = Math.max(...raw.map((q) => q[1]));
    let win = null;
    for (let c0 = cLo - 8; c0 <= cHi; c0++) for (let r0 = rLo - 9; r0 <= rHi; r0++) {
      let n = 0;
      for (const q of raw) if (q[0] >= c0 && q[0] <= c0 + 8 && q[1] >= r0 && q[1] <= r0 + 9) n++;
      if (!win || n > win.n) win = { n, c0, r0 };
    }
    const centers = lat.inliers.filter((_, i) => raw[i][0] >= win.c0 && raw[i][0] <= win.c0 + 8 && raw[i][1] >= win.r0 && raw[i][1] <= win.r0 + 9);
    if (centers.length < 3) return null;
    const refit = (vals, idxs, p0, o0) => {
      const n = vals.length;
      const mi = idxs.reduce((a, b) => a + b, 0) / n, mv = vals.reduce((a, b) => a + b, 0) / n;
      let num = 0, den = 0;
      idxs.forEach((q, i) => { num += (q - mi) * (vals[i] - mv); den += (q - mi) * (q - mi); });
      if (!den) return { p: p0, o: o0 };
      const p = num / den;
      return Math.abs(p / p0 - 1) < 0.1 ? { p, o: mv - p * mi } : { p: p0, o: o0 };
    };
    const kept = centers.map(idxOf);
    const fx = refit(centers.map((c) => c.x), kept.map((q) => q[0]), px, ox), fy = refit(centers.map((c) => c.y), kept.map((q) => q[1]), py, oy);
    px = fx.p; ox = fx.o; py = fy.p; oy = fy.o;
    const ci = centers.map((c) => Math.round((c.x - ox) / px)), ri = centers.map((c) => Math.round((c.y - oy) / py));
    const cmin = Math.min(...ci), cmax = Math.max(...ci), rmin = Math.min(...ri), rmax = Math.max(...ri);
    if (cmax - cmin > 8 || rmax - rmin > 9) return null;
    const { w, h, gray: g } = sm;
    const kx = Math.max(1.5, 0.1 * px), ky = Math.max(1.5, 0.1 * py);
    const memoH = new Map(), memoV = new Map();
    // đường ngang nối giao điểm (i,j)-(i+1,j); đường dọc nối (i,j)-(i,j+1)
    const hPres = (j, i) => {
      const key = j * 1000 + i; if (memoH.has(key)) return memoH.get(key);
      const y = oy + j * py; let n = 0;
      for (const f of [0.46, 0.5, 0.54]) { const x = ox + (i + f) * px; if (x < 0 || x >= w || y < 0 || y >= h) continue; if (lineHit(g, w, h, x, y, 0, 1, ky)) n++; }
      const v = n >= 2 ? 1 : 0; memoH.set(key, v); return v;
    };
    const vPres = (i, j) => {
      const key = i * 1000 + j; if (memoV.has(key)) return memoV.get(key);
      const x = ox + i * px; let n = 0;
      for (const f of [0.46, 0.5, 0.54]) { const y = oy + (j + f) * py; if (x < 0 || x >= w || y < 0 || y >= h) continue; if (lineHit(g, w, h, x, y, 1, 0, kx)) n++; }
      const v = n >= 2 ? 1 : 0; memoV.set(key, v); return v;
    };
    let best = null, second = -9;
    const cands = [];
    for (let oc = cmax - 8; oc <= cmin; oc++) for (let or = rmax - 9; or <= rmin; or++) {
      let rows = 0, cols = 0, outR = 0, outC = 0;
      for (let j = or; j <= or + 9; j++) { let s = 0; for (let i = oc; i < oc + 8; i++) s += hPres(j, i); rows += s / 8; }
      for (let i = oc; i <= oc + 8; i++) { let s = 0, n = 0; for (let j = or; j < or + 9; j++) { if (j === or + 4) continue; s += vPres(i, j); n++; } cols += s / n; }
      for (const j of [or - 1, or + 10]) { let s = 0; for (let i = oc; i < oc + 8; i++) s += hPres(j, i); outR += s / 8; }
      for (const i of [oc - 1, oc + 9]) { let s = 0, n = 0; for (let j = or; j < or + 9; j++) { if (j === or + 4) continue; s += vPres(i, j); n++; } outC += s / n; }
      const sc = rows / 10 + cols / 9 - outR / 2 - outC / 2 - 0.002 * (Math.abs(oc - (cmax - 8 + cmin) / 2) + Math.abs(or - (rmax - 9 + rmin) / 2));
      cands.push({ sc, oc, or });
      if (!best || sc > best.sc) { if (best) second = best.sc; best = { sc, oc, or }; } else if (sc > second) second = sc;
    }
    cands.sort((a, b) => b.sc - a.sc);
    if (!best) return null;
    const sf = prep.full.w / sm.w;
    const at = (i, j) => [(ox + i * px) * sf, (oy + j * py) * sf];
    const cornersOf = (c) => [at(c.oc, c.or), at(c.oc + 8, c.or), at(c.oc, c.or + 9), at(c.oc + 8, c.or + 9)];
    return {
      corners: cornersOf(best), candidates: cands.slice(0, 6).map((c) => ({ score: c.sc, corners: cornersOf(c) })),
      score: best.sc, margin: best.sc - second, pieces: centers.length,
      sure: best.sc > 0.9 && best.sc - second > 0.05,
    };
  }

  /** Dò bàn cờ rồi, nếu vị trí còn mơ hồ, chọn phương án cho ra thế cờ hợp lệ nhất. */
  function locateBoard(prep) {
    const det = autoDetect(prep);
    if (!det) return null;
    const near = det.candidates.slice(0, 4);
    if (near.length < 2) { det.corners = analyze(prep, det.corners, {}).refined; return det; }
    let best = null, first = 0;
    for (const c of near) {
      const a = analyze(prep, c.corners, {});
      const errs = Math.min(X.validatePosition(a.board, 'w').length, X.validatePosition(a.board, 'b').length);
      const val = c.score - 0.35 * errs - 0.03 * a.flagged;
      if (!best || val > best.val) best = { val, c };
      if (c === near[0]) first = val;
    }
    if (best.c !== near[0] && best.val > first + 0.2) { det.corners = best.c.corners; det.reranked = true; }
    det.sure = det.sure && !det.reranked;
    det.corners = analyze(prep, det.corners, {}).refined;
    return det;
  }

  global.XQVision = { prepare, autoDetect, locateBoard, analyze, readCells, solveHomography, applyH, buildTemplates, exportTemplates,
    _dbg: { samplePatch, estimateBackground, presence, pieceRadius, extractGlyph, glyphVector, matchGlyph, PS, houghCenters, latticeInliers, fitAxis } };
})(window);
