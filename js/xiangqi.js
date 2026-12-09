/* Luật cờ tướng: sinh nước đi, kiểm tra chiếu, kết thúc ván, ký hiệu tiếng Việt.
 * Bàn cờ: mảng 90 ô, index = row*9 + col. row 0 = phía Đen (trên), row 9 = phía Đỏ (dưới).
 * Quân theo FEN: chữ hoa = Đỏ (w), chữ thường = Đen (b).
 * K tướng, A sĩ, B tượng, N mã, R xe, C pháo, P tốt.
 */
(function (global) {
  'use strict';

  const FILES = 'abcdefghi';
  const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';
  const MAX_COUNT = { k: 1, a: 2, b: 2, n: 2, r: 2, c: 2, p: 5 };
  const VN_LETTER = { k: 'Tg', a: 'S', b: 'T', n: 'M', r: 'X', c: 'P', p: 'B' };
  const VN_NAME = { k: 'Tướng', a: 'Sĩ', b: 'Tượng', n: 'Mã', r: 'Xe', c: 'Pháo', p: 'Tốt' };

  const sideOf = (p) => (p ? (p === p.toUpperCase() ? 'w' : 'b') : null);
  const other = (s) => (s === 'w' ? 'b' : 'w');
  const inBoard = (r, c) => r >= 0 && r < 10 && c >= 0 && c < 9;
  const inPalace = (r, c, side) => c >= 3 && c <= 5 && (side === 'w' ? r >= 7 : r <= 2);
  const ownHalf = (r, side) => (side === 'w' ? r >= 5 : r <= 4);

  const sqName = (sq) => FILES[sq % 9] + (9 - Math.floor(sq / 9));
  const nameSq = (s) => (9 - parseInt(s.slice(1), 10)) * 9 + FILES.indexOf(s[0]);
  const toUci = (from, to) => sqName(from) + sqName(to);
  const fromUci = (u) => ({ from: nameSq(u.slice(0, 2)), to: nameSq(u.slice(2, 4)) });

  /** Ô hợp lệ cho từng loại quân (dùng khi xếp quân). */
  function canStandOn(piece, sq) {
    const side = sideOf(piece);
    const t = piece.toLowerCase();
    const r = Math.floor(sq / 9), c = sq % 9;
    // quy đổi về góc nhìn bên Đỏ (hàng 9 = hàng cuối của mình)
    const rr = side === 'w' ? r : 9 - r;
    switch (t) {
      case 'k': return c >= 3 && c <= 5 && rr >= 7;
      case 'a': return (rr === 7 || rr === 9) ? (c === 3 || c === 5) : (rr === 8 && c === 4);
      case 'b': return [[9, 2], [9, 6], [7, 0], [7, 4], [7, 8], [5, 2], [5, 6]].some(([a, b]) => a === rr && b === c);
      case 'p':
        if (rr >= 7) return false;
        if (rr >= 5) return c % 2 === 0; // chưa qua sông: chỉ ở cột 1,3,5,7,9
        return true;
      default: return true;
    }
  }

  function parseFEN(fen) {
    const parts = fen.trim().split(/\s+/);
    const rows = parts[0].split('/');
    if (rows.length !== 10) throw new Error('FEN phải có 10 hàng');
    const board = new Array(90).fill(null);
    for (let r = 0; r < 10; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (/\d/.test(ch)) c += parseInt(ch, 10);
        else {
          if (!/[kabnrcpKABNRCP]/.test(ch)) throw new Error('Ký tự quân không hợp lệ: ' + ch);
          if (c > 8) throw new Error('Hàng ' + (r + 1) + ' quá dài');
          board[r * 9 + c] = ch;
          c++;
        }
      }
      if (c !== 9) throw new Error('Hàng ' + (r + 1) + ' không đủ 9 cột');
    }
    const turn = parts[1] === 'b' ? 'b' : 'w';
    return { board, turn };
  }

  function boardToFEN(board, turn) {
    const rows = [];
    for (let r = 0; r < 10; r++) {
      let s = '', e = 0;
      for (let c = 0; c < 9; c++) {
        const p = board[r * 9 + c];
        if (!p) e++;
        else { if (e) { s += e; e = 0; } s += p; }
      }
      if (e) s += e;
      rows.push(s);
    }
    return rows.join('/') + ' ' + turn + ' - - 0 1';
  }

  /** Các ô đích giả hợp lệ (chưa xét tự chiếu) của quân ở ô sq. */
  function pseudoTargets(board, sq) {
    const p = board[sq];
    if (!p) return [];
    const side = sideOf(p);
    const t = p.toLowerCase();
    const r = Math.floor(sq / 9), c = sq % 9;
    const out = [];
    const add = (rr, cc) => {
      if (!inBoard(rr, cc)) return;
      const q = board[rr * 9 + cc];
      if (q && sideOf(q) === side) return;
      out.push(rr * 9 + cc);
    };
    switch (t) {
      case 'k':
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]])
          if (inPalace(r + dr, c + dc, side)) add(r + dr, c + dc);
        break;
      case 'a':
        for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]])
          if (inPalace(r + dr, c + dc, side)) add(r + dr, c + dc);
        break;
      case 'b':
        for (const [dr, dc] of [[-2, -2], [-2, 2], [2, -2], [2, 2]]) {
          const rr = r + dr, cc = c + dc;
          if (!inBoard(rr, cc) || !ownHalf(rr, side)) continue;
          if (board[(r + dr / 2) * 9 + c + dc / 2]) continue; // cản mắt tượng
          add(rr, cc);
        }
        break;
      case 'n':
        for (const [dr, dc, lr, lc] of [
          [-2, -1, -1, 0], [-2, 1, -1, 0], [2, -1, 1, 0], [2, 1, 1, 0],
          [-1, -2, 0, -1], [1, -2, 0, -1], [-1, 2, 0, 1], [1, 2, 0, 1]]) {
          const rr = r + dr, cc = c + dc;
          if (!inBoard(rr, cc)) continue;
          if (board[(r + lr) * 9 + c + lc]) continue; // cản chân mã
          add(rr, cc);
        }
        break;
      case 'r':
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          let rr = r + dr, cc = c + dc;
          while (inBoard(rr, cc)) {
            const q = board[rr * 9 + cc];
            if (!q) out.push(rr * 9 + cc);
            else { if (sideOf(q) !== side) out.push(rr * 9 + cc); break; }
            rr += dr; cc += dc;
          }
        }
        break;
      case 'c':
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          let rr = r + dr, cc = c + dc, jumped = false;
          while (inBoard(rr, cc)) {
            const q = board[rr * 9 + cc];
            if (!jumped) {
              if (!q) out.push(rr * 9 + cc);
              else jumped = true;
            } else if (q) {
              if (sideOf(q) !== side) out.push(rr * 9 + cc);
              break;
            }
            rr += dr; cc += dc;
          }
        }
        break;
      case 'p': {
        const f = side === 'w' ? -1 : 1;
        add(r + f, c);
        if (!ownHalf(r, side)) { add(r, c - 1); add(r, c + 1); }
        break;
      }
    }
    return out;
  }

  function findKing(board, side) {
    const k = side === 'w' ? 'K' : 'k';
    for (let i = 0; i < 90; i++) if (board[i] === k) return i;
    return -1;
  }

  function kingsFacing(board) {
    const a = findKing(board, 'w'), b = findKing(board, 'b');
    if (a < 0 || b < 0 || a % 9 !== b % 9) return false;
    for (let i = b + 9; i < a; i += 9) if (board[i]) return false;
    return true;
  }

  /** side đang bị chiếu? (gồm cả lộ mặt tướng) */
  function inCheck(board, side) {
    const k = findKing(board, side);
    if (k < 0) return true;
    if (kingsFacing(board)) return true;
    const enemy = other(side);
    for (let i = 0; i < 90; i++) {
      const p = board[i];
      if (!p || sideOf(p) !== enemy) continue;
      const t = p.toLowerCase();
      if (t === 'a' || t === 'b' || t === 'k') continue; // không thể chiếu tướng đối phương
      if (pseudoTargets(board, i).includes(k)) return true;
    }
    return false;
  }

  function legalTargets(board, sq) {
    const p = board[sq];
    if (!p) return [];
    const side = sideOf(p);
    const res = [];
    for (const to of pseudoTargets(board, sq)) {
      const cap = board[to];
      board[to] = p; board[sq] = null;
      if (!inCheck(board, side)) res.push(to);
      board[sq] = p; board[to] = cap;
    }
    return res;
  }

  function legalMoves(board, side) {
    const res = [];
    for (let i = 0; i < 90; i++) {
      const p = board[i];
      if (p && sideOf(p) === side) for (const to of legalTargets(board, i)) res.push({ from: i, to });
    }
    return res;
  }

  /** Ký hiệu kiểu Việt Nam: P2-5, M8.7, X1/2, Pt.3 ... (. tiến, / thoái, - bình) */
  function moveNotation(board, from, to) {
    const p = board[from];
    if (!p) return '?';
    const side = sideOf(p);
    const t = p.toLowerCase();
    const fr = Math.floor(from / 9), fc = from % 9;
    const tr = Math.floor(to / 9), tc = to % 9;
    const fileNo = (c) => (side === 'w' ? 9 - c : c + 1);
    // phân biệt quân cùng loại trên cùng cột
    const same = [];
    for (let r = 0; r < 10; r++) if (board[r * 9 + fc] === p) same.push(r);
    let head;
    if (same.length > 1 && t !== 'a' && t !== 'b') {
      // sắp xếp từ trước ra sau theo hướng tiến của bên đi
      const ordered = side === 'w' ? same.slice().sort((a, b) => a - b) : same.slice().sort((a, b) => b - a);
      const idx = ordered.indexOf(fr);
      let tag;
      if (ordered.length === 2) tag = idx === 0 ? 't' : 's';
      else if (ordered.length === 3) tag = ['t', 'g', 's'][idx];
      else tag = String(idx + 1);
      head = VN_LETTER[t] + tag;
    } else {
      head = VN_LETTER[t] + fileNo(fc);
    }
    const forward = side === 'w' ? tr < fr : tr > fr;
    if (tr === fr) return head + '-' + fileNo(tc);
    const sym = forward ? '.' : '/';
    const straight = t === 'r' || t === 'c' || t === 'k' || t === 'p';
    return head + sym + (straight ? Math.abs(tr - fr) : fileNo(tc));
  }

  function boardKey(board, turn) {
    let s = '';
    for (let i = 0; i < 90; i++) s += board[i] || '.';
    return s + turn;
  }

  /** Kiểm tra thế cờ có hợp lệ để bắt đầu chơi. Trả về mảng lỗi (rỗng = OK). */
  function validatePosition(board, turn) {
    const errs = [];
    const count = {};
    for (let i = 0; i < 90; i++) {
      const p = board[i];
      if (!p) continue;
      count[p] = (count[p] || 0) + 1;
      if (!canStandOn(p, i)) errs.push(`${sideOf(p) === 'w' ? 'Đỏ' : 'Đen'}: ${VN_NAME[p.toLowerCase()]} đứng sai vị trí (${sqName(i)})`);
    }
    for (const s of ['w', 'b']) {
      const nm = s === 'w' ? 'Đỏ' : 'Đen';
      for (const t of Object.keys(MAX_COUNT)) {
        const p = s === 'w' ? t.toUpperCase() : t;
        const n = count[p] || 0;
        if (t === 'k' && n !== 1) errs.push(`${nm} phải có đúng 1 Tướng`);
        else if (n > MAX_COUNT[t]) errs.push(`${nm} có quá nhiều ${VN_NAME[t]} (${n}/${MAX_COUNT[t]})`);
      }
    }
    if (errs.length) return errs;
    if (kingsFacing(board)) errs.push('Hai tướng đang đối mặt nhau (lộ mặt tướng)');
    else if (inCheck(board, other(turn))) errs.push(`Bên ${turn === 'w' ? 'Đen' : 'Đỏ'} đang bị chiếu nhưng lại không phải lượt đi`);
    return errs;
  }

  class Game {
    constructor(fen) { this.load(fen || START_FEN); }

    load(fen) {
      const { board, turn } = parseFEN(fen);
      this.startFen = boardToFEN(board, turn);
      this.board = board;
      this.turn = turn;
      this.history = []; // {from,to,piece,captured,uci,notation,check,keyBefore}
      this.keys = [boardKey(board, turn)];
      this.result = null;
    }

    fen() { return boardToFEN(this.board, this.turn); }
    uciMoves() { return this.history.map((h) => h.uci); }
    targets(sq) {
      const p = this.board[sq];
      if (!p || sideOf(p) !== this.turn) return [];
      return legalTargets(this.board, sq);
    }
    legal() { return legalMoves(this.board, this.turn); }
    inCheck(side) { return inCheck(this.board, side || this.turn); }
    isLegal(from, to) { return this.targets(from).includes(to); }

    move(from, to) {
      if (!this.isLegal(from, to)) return null;
      const piece = this.board[from];
      const captured = this.board[to];
      const notation = moveNotation(this.board, from, to);
      this.board[to] = piece;
      this.board[from] = null;
      this.turn = other(this.turn);
      const rec = {
        from, to, piece, captured, notation,
        uci: toUci(from, to),
        check: inCheck(this.board, this.turn),
      };
      this.history.push(rec);
      this.keys.push(boardKey(this.board, this.turn));
      this.result = this.computeResult();
      return rec;
    }

    moveUci(u) { const m = fromUci(u); return this.move(m.from, m.to); }

    undo() {
      const rec = this.history.pop();
      if (!rec) return null;
      this.board[rec.from] = rec.piece;
      this.board[rec.to] = rec.captured;
      this.turn = sideOf(rec.piece);
      this.keys.pop();
      this.result = null;
      return rec;
    }

    /** Kết quả ván: null nếu chưa xong; {winner:'w'|'b'|null, reason} */
    computeResult() {
      const side = this.turn;
      if (legalMoves(this.board, side).length === 0) {
        const checked = inCheck(this.board, side);
        return { winner: other(side), reason: checked ? 'Chiếu bí' : 'Hết nước đi (bị vây khốn)' };
      }
      // Lặp lại thế cờ
      const key = this.keys[this.keys.length - 1];
      const idxs = [];
      this.keys.forEach((k, i) => { if (k === key) idxs.push(i); });
      if (idxs.length >= 3) {
        const start = idxs[idxs.length - 2];
        const cycle = this.history.slice(start); // nước đi trong chu kỳ
        const checksBy = { w: true, b: true };
        const moved = { w: false, b: false };
        for (const h of cycle) {
          const s = sideOf(h.piece);
          moved[s] = true;
          if (!h.check) checksBy[s] = false;
        }
        const wPerp = moved.w && checksBy.w, bPerp = moved.b && checksBy.b;
        if (wPerp && !bPerp) return { winner: 'b', reason: 'Đỏ trường chiếu (chiếu mãi) – xử thua' };
        if (bPerp && !wPerp) return { winner: 'w', reason: 'Đen trường chiếu (chiếu mãi) – xử thua' };
        return { winner: null, reason: 'Lặp lại thế cờ 3 lần – hòa' };
      }
      // 60 nước (120 nửa nước) không ăn quân
      let quiet = 0;
      for (let i = this.history.length - 1; i >= 0 && !this.history[i].captured; i--) quiet++;
      if (quiet >= 120) return { winner: null, reason: '60 nước không ăn quân – hòa' };
      // Không còn quân tấn công
      let attackers = 0;
      for (const p of this.board) if (p && /[nrcpNRCP]/.test(p)) attackers++;
      if (attackers === 0) return { winner: null, reason: 'Cả hai không còn quân tấn công – hòa' };
      return null;
    }

    clone() {
      const g = new Game(this.startFen);
      for (const h of this.history) g.move(h.from, h.to);
      return g;
    }
  }

  /** Chuyển chuỗi nước UCI (PV) sang ký hiệu Việt, bắt đầu từ fen. */
  function pvToNotation(fen, uciList, max) {
    const { board, turn } = parseFEN(fen);
    const out = [];
    let t = turn;
    for (const u of uciList.slice(0, max || 99)) {
      const m = fromUci(u);
      const p = board[m.from];
      if (!p || sideOf(p) !== t) break;
      if (!legalTargets(board, m.from).includes(m.to)) break;
      out.push(moveNotation(board, m.from, m.to));
      board[m.to] = p; board[m.from] = null;
      t = other(t);
    }
    return out;
  }

  global.Xiangqi = {
    START_FEN, MAX_COUNT, VN_NAME, VN_LETTER, FILES,
    sideOf, other, sqName, nameSq, toUci, fromUci,
    parseFEN, boardToFEN, pseudoTargets, legalTargets, legalMoves,
    inCheck, kingsFacing, findKing, canStandOn, validatePosition,
    moveNotation, pvToNotation, Game,
  };
})(typeof window !== 'undefined' ? window : globalThis);
