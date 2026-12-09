# Cờ Tướng – đấu với Pikafish

Game cờ tướng chạy trên trình duyệt, máy dùng **Pikafish**, engine cờ tướng mã nguồn mở mạnh nhất hiện nay (nhánh từ Stockfish, đánh giá bằng mạng nơ-ron NNUE). Engine chạy ngay trong trình duyệt (WebAssembly), không cần Internet.

## Cách chạy

| Cách | Engine | Ghi chú |
|---|---|---|
| Bấm đúp **`CHOI-CO-TUONG.bat`** | Bản đầy đủ (mạnh nhất) | Cần Node.js hoặc Python (máy này đã có). Trình duyệt tự mở `http://localhost:8765` |
| Bấm đúp **`index.html`** | Bản nhẹ (nhúng sẵn) | Không cần server. Vẫn mạnh hơn mọi người chơi |
| Điện thoại cùng Wi-Fi | Bản nhẹ (tự chọn) | Khi chạy file .bat, cửa sổ đen sẽ in ra địa chỉ `http://192.168.x.x:8765` để mở trên điện thoại |

Đóng cửa sổ đen để tắt server.

## Tính năng

- **Đấu với máy**: 10 cấp độ, từ *Tập sự* tới *Vô địch*. Cấp 8–10 là Pikafish toàn lực, nghĩ 2, 4 hoặc 8 giây mỗi nước. Có thể chọn cầm Đỏ hoặc Đen, đổi cấp độ hay đổi bên ngay giữa ván.
- **Hai người**: chơi chung một máy, hoặc tự đánh với chính mình. Mỗi bên có nút 💡 **Gợi ý** riêng. Có tùy chọn tự xoay bàn theo lượt đi.
- **Gợi ý** (phím `H`): engine phân tích thế cờ, đưa ra 3 nước tốt nhất kèm mũi tên trên bàn, điểm đánh giá và biến tiếp theo. Nếu có đòn thắng sẽ báo **"Nước thắng! chiếu bí sau N nước"**. Bấm vào dòng gợi ý để đi luôn nước đó. Có thể bật *tự động gợi ý mỗi lượt*.
- **Xếp quân**: đặt quân tự do, kiểm tra hợp lệ (vị trí sĩ/tượng/tốt, số lượng quân, lộ mặt tướng…), chọn bên đi trước, nhập FEN.
- **Nhập thế cờ từ ảnh** (tab *Xếp quân* → 📷): tải ảnh lên, kéo thả, hoặc dán ảnh chụp màn hình bằng `Ctrl+V`. Game tự dò bàn cờ, đọc từng quân (màu + chữ), hiện kết quả chồng lên ảnh. Bạn chọn bên đi trước rồi **Chơi 2 người** ngay, **Đấu với máy**, hoặc **Xếp vào bàn để chỉnh** vài quân nếu đọc sai. Quân đoán không chắc viền cam; kéo 4 chấm vàng nếu lưới lệch. Ảnh chỉ được xử lý trong trình duyệt, không gửi đi đâu.
- **Thế đã lưu**: lưu thế trận để chơi lại nhiều lần (có ảnh thu nhỏ, tìm kiếm, đổi tên, sửa, xóa). Có thể xuất/nhập file `.json` để chuyển sang máy khác.
- Hối nước (`Ctrl+Z`), xoay bàn (`F`), nhận thua, biên bản ký hiệu kiểu Việt (`P2-5`, `M8.7`, `X1/2`…).
- Luật kết thúc ván: chiếu bí, hết nước đi (bị vây khốn = thua), lặp lại 3 lần (bên chiếu mãi bị xử thua, còn lại hòa), 60 nước không ăn quân, hai bên hết quân tấn công.
- Ván đang chơi được tự lưu, tải lại trang vẫn chơi tiếp.

Thế trận và cài đặt lưu trong trình duyệt (localStorage). Mỗi trình duyệt có kho riêng, nên muốn mang sang máy khác thì dùng nút *Xuất file sao lưu*.

## Độ chính xác của việc đọc ảnh

Bộ nhận diện tự viết (không dùng AI đám mây), so khớp chữ trên quân với bộ mẫu chữ đóng gói sẵn (`js/glyph-templates.js`: mẫu vẽ từ nhiều font Hán + mẫu lấy từ ảnh chụp app Cờ Ziga), nên mọi thiết bị cho cùng kết quả, kể cả điện thoại không có font Hán đẹp. Với các thế cờ kiểu Cờ Ziga (đổi chỗ quân, thu nhỏ ảnh tới 472px, nén JPEG): đúng 336/336 quân. Kiểm tra với ảnh chụp từ chính game ở 7 kiểu giao diện (chữ Hán/Việt, đổi font, quân phẳng, quân tô màu, bàn tối, nén JPEG): đúng ~98% số quân khi lưới chuẩn, và tự dò đúng bàn cờ + đọc đúng 100% ở khoảng 70–80% số ảnh. Với 2 ảnh bàn cờ thật tải từ Wikipedia/Commons (phong cách khác hẳn), đọc đúng cả 32/32 quân. Lỗi hay gặp nhất là nhầm Pháo với Xe/Tốt khi app dùng phông chữ rất khác (đậm, thư pháp). Ảnh chụp bàn cờ gỗ thật bằng điện thoại (nghiêng, bóng đổ) chưa được kiểm tra và nhiều khả năng cần chỉnh tay.

## Cấu trúc

```
index.html, css/style.css
js/xiangqi.js      luật cờ, sinh nước (đã kiểm perft chuẩn: 44 / 1920 / 79666 / 3290240)
js/engine.js       điều khiển Pikafish qua Web Worker (giao thức UCI)
js/app.js          giao diện, cấp độ, gợi ý, xếp quân, lưu thế trận
js/vision.js       nhận diện thế cờ từ ảnh (dò bàn, đọc chữ quân bằng so khớp mẫu, ép theo luật)
js/import.js      hộp thoại nhập ảnh (tải/dán/kéo thả, kéo 4 góc, xem kết quả)
engine/full/       Pikafish WASM + mạng NNUE lớn (~52 MB)
engine/lite/       Pikafish WASM + mạng nhỏ (~13 MB), bundle.js = bản nhúng cho file://
server.js          server tĩnh không cần cài thư viện
tools/build-bundle.js  tạo lại engine/lite/bundle.js
tools/gen-templates.js tạo lại js/glyph-templates.js, có thể thêm mẫu từ ảnh chụp app khác (xem hướng dẫn trong file)
tools/deploy.sh        đưa bản web lên GitHub Pages
```

## Bản quyền engine

Pikafish: https://github.com/official-pikafish/Pikafish, giấy phép GPL-3.0 (xem `engine/COPYING-Pikafish.txt`).
Bản WebAssembly lấy từ https://github.com/west-shell/Pikafish-wasm (bản phát hành `pikafish-1.0.0` và `pikafish-mobile-2.0.0`).
