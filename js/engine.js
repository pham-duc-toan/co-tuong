/* Điều khiển engine Pikafish (WASM, Asyncify, đơn luồng) qua Web Worker bằng giao thức UCI.
 * - Mở qua http(s): tải trực tiếp engine/full hoặc engine/lite.
 * - Mở file trực tiếp (file://): dùng engine/lite/bundle.js (nhúng base64) vì trình duyệt chặn fetch.
 */
(function (global) {
  'use strict';

  const WORKER_PRELUDE = `
self.addEventListener('unhandledrejection', function(e){
  var r=e.reason; self.postMessage({type:'error', data:'UNHANDLED: '+(r?String(r.message||r):'unknown')});
});
console.log=function(){}; console.warn=function(){};
`;

  function buildWorkerSource(pikafishSource) {
    return `${WORKER_PRELUDE}
var _pf=null;
self.onmessage=function(e){
  if(e.data && e.data.type==='init'){
    var wasm=new Uint8Array(e.data.wasm), data=new Uint8Array(e.data.data);
    var Module={
      wasmBinary: wasm,
      getPreloadedPackage: function(name,size){ return data.buffer; },
      locateFile: function(p){ return p; },
      print: function(t){ self.postMessage(t); },
      printErr: function(t){},
      onAbort: function(w){ self.postMessage({type:'error', data:'ABORT: '+w}); }
    };
    try {
      ${pikafishSource}
      Pikafish(Module).then(function(pf){
        _pf=pf;
        self.onmessage=function(ev){
          if(typeof ev.data!=='string') return;
          if(ev.data.indexOf('go')===0) _pf.ccall('command',null,['string'],[ev.data],{async:true});
          else _pf.ccall('command',null,['string'],[ev.data]);
        };
        _pf.ccall('command',null,['string'],['uci']);
      }).catch(function(err){ self.postMessage({type:'error', data:'INIT: '+(err&&err.message||err)}); });
    } catch(err){ self.postMessage({type:'error', data:'LOAD: '+(err&&err.message||err)}); }
  }
};`;
  }

  function b64ToBuffer(b64) {
    const bin = atob(b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8.buffer;
  }

  async function fetchWithProgress(url, onProgress) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status + ' ' + url);
    const total = Number(res.headers.get('Content-Length')) || 0;
    if (!res.body || !res.body.getReader) return res.arrayBuffer();
    const reader = res.body.getReader();
    const chunks = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      onProgress && onProgress(loaded, total);
    }
    const out = new Uint8Array(loaded);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    return out.buffer;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Không tải được ' + src));
      document.head.appendChild(s);
    });
  }

  function parseInfo(line) {
    if (!line.startsWith('info ') || line.indexOf(' pv ') < 0) return null;
    if (/ (lowerbound|upperbound) /.test(line)) return null;
    const num = (re) => { const m = line.match(re); return m ? parseInt(m[1], 10) : null; };
    const mate = num(/score mate (-?\d+)/);
    const cp = num(/score cp (-?\d+)/);
    if (mate === null && cp === null) return null;
    return {
      depth: num(/ depth (\d+)/),
      multipv: num(/ multipv (\d+)/) || 1,
      mate, cp,
      nodes: num(/ nodes (\d+)/),
      pv: line.split(' pv ')[1].trim().split(/\s+/),
    };
  }

  class PikafishEngine {
    constructor() {
      this.worker = null;
      this.ready = false;
      this.variant = null;
      this.job = null;      // tìm kiếm đang chạy
      this.chain = Promise.resolve();
      this.listeners = new Set();
      this.multipv = 1;
    }

    get isFileProtocol() { return location.protocol === 'file:'; }

    /** variant: 'full' | 'lite' */
    async init(variant, onProgress) {
      this.terminate();
      if (this.isFileProtocol) variant = 'lite';
      this.variant = variant;
      const base = `engine/${variant}/`;
      let js, wasm, data;
      if (this.isFileProtocol) {
        onProgress && onProgress('Đang nạp engine nhúng (chế độ mở file)...', null);
        if (!global.PIKAFISH_BUNDLE) await loadScript(base + 'bundle.js');
        const b = global.PIKAFISH_BUNDLE;
        if (!b) throw new Error('Thiếu engine/lite/bundle.js');
        js = b.js; wasm = b64ToBuffer(b.wasm); data = b64ToBuffer(b.data);
      } else {
        const jr = await fetch(base + 'pikafish.js');
        if (!jr.ok) throw new Error(jr.status + ' ' + base + 'pikafish.js');
        js = await jr.text();
        wasm = await fetchWithProgress(base + 'pikafish.wasm');
        data = await fetchWithProgress(base + 'pikafish.data', (l, t) => {
          onProgress && onProgress(`Đang tải mạng nơ-ron NNUE... ${(l / 1048576).toFixed(1)}${t ? ' / ' + (t / 1048576).toFixed(1) : ''} MB`, t ? l / t : null);
        });
      }
      onProgress && onProgress('Đang khởi động Pikafish...', 1);
      const blob = new Blob([buildWorkerSource(js)], { type: 'text/javascript' });
      const url = URL.createObjectURL(blob);
      this.worker = new Worker(url);
      URL.revokeObjectURL(url);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Engine khởi động quá lâu')), 90000);
        this.worker.onmessage = (e) => {
          const d = e.data;
          if (d && typeof d === 'object' && d.type === 'error') {
            clearTimeout(timer);
            reject(new Error(d.data));
            return;
          }
          if (typeof d !== 'string') return;
          for (const line of d.split('\n')) {
            if (line.trim() === 'uciok') {
              clearTimeout(timer);
              this.worker.onmessage = (ev) => this._onMessage(ev.data);
              resolve();
            }
          }
        };
        this.worker.onerror = (err) => { clearTimeout(timer); reject(new Error(err.message || 'Worker lỗi')); };
        this.worker.postMessage({ type: 'init', wasm, data }, [wasm, data]);
      });
      this.worker.postMessage(`setoption name Hash value ${variant === 'full' ? 64 : 32}`);
      this.worker.postMessage('isready');
      this.ready = true;
    }

    terminate() {
      if (this.worker) this.worker.terminate();
      this.worker = null;
      this.ready = false;
      if (this.job) { this.job.reject(new Error('Engine đã dừng')); this.job = null; }
      this.chain = Promise.resolve();
    }

    _onMessage(d) {
      if (d && typeof d === 'object' && d.type === 'error') {
        console.error('[Pikafish]', d.data);
        if (this.job) { this.job.reject(new Error(d.data)); this.job = null; }
        return;
      }
      if (typeof d !== 'string') return;
      for (const raw of d.split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        const job = this.job;
        if (!job) continue;
        if (line.startsWith('bestmove')) {
          const parts = line.split(/\s+/);
          this.job = null;
          clearTimeout(job.timer);
          const lines = [...job.lines.values()].sort((a, b) => a.multipv - b.multipv);
          job.resolve({ bestmove: parts[1], ponder: parts[3], lines, depth: job.depth });
        } else {
          const info = parseInfo(line);
          if (info) {
            // Khi một vòng sâu mới bắt đầu, các dòng multipv cũ vẫn giữ tới khi được thay
            job.lines.set(info.multipv, info);
            if (info.multipv === 1) job.depth = info.depth;
            job.onInfo && job.onInfo(info, job.lines);
          }
        }
      }
    }

    /**
     * opts: {fen, moves[], movetime?, depth?, nodes?, multipv?, onInfo?}
     * Trả về {bestmove, lines:[{multipv,cp,mate,depth,pv}], depth}
     */
    search(opts) {
      const run = () => new Promise((resolve, reject) => {
        if (!this.ready) { reject(new Error('Engine chưa sẵn sàng')); return; }
        if (opts.cancelled && opts.cancelled()) { reject(new Error('cancelled')); return; }
        const mpv = opts.multipv || 1;
        const job = { resolve, reject, lines: new Map(), depth: 0, onInfo: opts.onInfo };
        this.job = job;
        if (mpv !== this.multipv) {
          this.worker.postMessage(`setoption name MultiPV value ${mpv}`);
          this.multipv = mpv;
        }
        const mv = opts.moves && opts.moves.length ? ' moves ' + opts.moves.join(' ') : '';
        this.worker.postMessage(`position fen ${opts.fen}${mv}`);
        let go = 'go';
        if (opts.depth) go += ` depth ${opts.depth}`;
        if (opts.nodes) go += ` nodes ${opts.nodes}`;
        if (opts.movetime) go += ` movetime ${opts.movetime}`;
        if (go === 'go') go += ' movetime 1000';
        // phòng hờ engine treo
        job.timer = setTimeout(() => this.worker && this.worker.postMessage('stop'),
          (opts.movetime || 20000) + 15000);
        this.worker.postMessage(go);
      });
      const p = this.chain.then(run, run);
      this.chain = p.catch(() => {});
      return p;
    }

    /** Dừng tìm kiếm hiện tại (kết quả từng phần vẫn được trả về). */
    stop() {
      if (this.job && this.worker) this.worker.postMessage('stop');
    }

    newGame() {
      if (this.worker && this.ready) this.worker.postMessage('ucinewgame');
    }
  }

  global.PikafishEngine = PikafishEngine;
})(window);
