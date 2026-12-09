// Server tĩnh siêu nhỏ để chạy game với engine Pikafish đầy đủ. Không cần cài thư viện.
// Chạy: node server.js   (mặc định cổng 8765)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8765;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm',
  '.data': 'application/octet-stream', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      // file engine lớn: cho phép trình duyệt cache
      'Cache-Control': /\.(wasm|data)$/.test(file) ? 'public, max-age=604800' : 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const url = `http://localhost:${PORT}/`;
  console.log('\n  CỜ TƯỚNG – Pikafish');
  console.log('  Mở trên máy này : ' + url);
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list || [])
      if (a.family === 'IPv4' && !a.internal) console.log(`  Điện thoại/máy khác cùng Wi-Fi: http://${a.address}:${PORT}/`);
  console.log('\n  Đóng cửa sổ này để tắt game.\n');
  if (!process.env.NO_OPEN) {
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    exec(cmd);
  }
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`Cổng ${PORT} đang được dùng – có thể game đã chạy. Mở http://localhost:${PORT}/`);
    if (process.platform === 'win32') exec(`start "" "http://localhost:${PORT}/"`);
  } else console.error(e);
});
