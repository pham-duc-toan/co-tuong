// Tạo js/glyph-templates.js: bộ mẫu chữ đóng gói sẵn cho bộ nhận diện ảnh.
//  - Mẫu từ font (vẽ trên máy Windows có đủ font Hán: KaiTi, SimSun, SimHei, YaHei, MingLiU...)
//  - Mẫu lấy từ ảnh chụp màn hình thật của các app (tuỳ chọn), kèm file nhãn .json
// Nhờ vậy mọi thiết bị (điện thoại không có font Hán đẹp) đều nhận diện giống nhau.
//
// Cần: server đang chạy (node server.js), Edge/Chrome và gói puppeteer-core:
//   npm i puppeteer-core
//   node tools/gen-templates.js [anh1.png nhan1.json] [anh2.jpg nhan2.json] ...
// File nhãn: {"pieces": [[hàng, cột, "R"], ...]} theo lưới TRONG ẢNH (hàng 0 = trên cùng, cột 0 = trái),
// chữ hoa = Đỏ, chữ thường = Đen; K A B N R C P = Tướng Sĩ Tượng Mã Xe Pháo Tốt.
// Ảnh mẫu thường chứa tên/ảnh người chơi: KHÔNG đưa ảnh lên repo, chỉ đưa file mẫu đã tạo.
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = path.join(__dirname, '..');
const BROWSER = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const URL = process.env.APP_URL || 'http://localhost:8765/';

(async () => {
  const args = process.argv.slice(2);
  const samples = [];
  for (let i = 0; i + 1 < args.length; i += 2) samples.push({ img: args[i], labels: JSON.parse(fs.readFileSync(args[i + 1], 'utf8')).pieces });
  const browser = await puppeteer.launch({ executablePath: BROWSER, headless: 'new' });
  const page = await browser.newPage();
  await page.goto(URL);
  await page.waitForFunction(() => window.XQVision);
  const extra = [];
  for (const s of samples) {
    const ext = path.extname(s.img).slice(1).toLowerCase();
    const b64 = fs.readFileSync(s.img).toString('base64');
    const got = await page.evaluate(async (b64, mime, labels, name) => {
      const im = new Image();
      await new Promise((r) => { im.onload = r; im.src = `data:image/${mime};base64,` + b64; });
      const prep = XQVision.prepare(im);
      const det = XQVision.locateBoard(prep);
      if (!det) return { error: 'không dò được bàn cờ' };
      const { cells } = XQVision.readCells(prep, det.corners);
      const lab = new Map(labels.map(([r, c, p]) => [r * 9 + c, p]));
      const out = [];
      let miss = 0;
      for (const ce of cells) {
        const p = lab.get(ce.r * 9 + ce.c);
        if (!p) { miss++; continue; }
        out.push({ key: ce.r * 9 + ce.c, piece: p });
      }
      window.__cells = cells;
      return { count: out.length, labelled: labels.length, miss, out, name };
    }, b64, ext === 'jpg' ? 'jpeg' : ext, s.labels, path.basename(s.img));
    if (got.error) { console.log(s.img, '->', got.error); continue; }
    console.log(`${s.img}: lấy ${got.count}/${got.labelled} quân làm mẫu${got.miss ? `, ${got.miss} ô không có nhãn` : ''}`);
    extra.push({ name: got.name, items: got.out });
    await page.evaluate((items, name) => {
      window.__extra = window.__extra || [];
      for (const it of items) {
        const ce = window.__cells.find((c) => c.r * 9 + c.c === it.key);
        window.__extra.push({ type: it.piece.toLowerCase(), vec: ce.vec, label: 'app:' + name + ':' + it.piece });
      }
    }, got.out, got.name);
  }
  const pack = await page.evaluate(() => XQVision.exportTemplates(window.__extra || []));
  const out = '/* Bộ mẫu chữ quân cờ đóng gói sẵn cho js/vision.js (tạo bằng tools/gen-templates.js). '
    + `${pack.n} mẫu, vector ${pack.G}x${pack.G}. Không chứa ảnh gốc. */\n`
    + 'window.XQ_GLYPHS=' + JSON.stringify(pack) + ';\n';
  fs.writeFileSync(path.join(ROOT, 'js', 'glyph-templates.js'), out);
  console.log(`Đã ghi js/glyph-templates.js: ${pack.n} mẫu, ${(out.length / 1024).toFixed(0)} KB`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
