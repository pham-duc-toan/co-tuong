// Tạo engine/<variant>/bundle.js: nhúng pikafish.js + wasm + data (base64) vào một file .js
// để game chạy được khi mở trực tiếp index.html (file://), nơi trình duyệt chặn fetch.
// Dùng: node tools/build-bundle.js [lite|full]
const fs = require('fs');
const path = require('path');
const variant = process.argv[2] || 'lite';
const dir = path.join(__dirname, '..', 'engine', variant);
const js = fs.readFileSync(path.join(dir, 'pikafish.js'), 'utf8');
const wasm = fs.readFileSync(path.join(dir, 'pikafish.wasm')).toString('base64');
const data = fs.readFileSync(path.join(dir, 'pikafish.data')).toString('base64');
const out = 'window.PIKAFISH_BUNDLE={js:' + JSON.stringify(js) + ',wasm:"' + wasm + '",data:"' + data + '"};\n';
fs.writeFileSync(path.join(dir, 'bundle.js'), out);
console.log('Đã tạo', path.join(dir, 'bundle.js'), (out.length / 1048576).toFixed(1) + ' MB');
