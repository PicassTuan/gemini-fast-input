# ⚡ Gemini Virtual Fast Input

![Downloads](https://img.shields.io/github/downloads/PicassTuan/gemini-fast-input/total?style=flat-square&color=blue&v=2)
![Release](https://img.shields.io/github/v/release/PicassTuan/gemini-fast-input?style=flat-square&color=green)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-orange?style=flat-square)

Extension giúp **hết lag ô gõ khi chat dài trên Gemini**, đặc biệt khi dùng bộ gõ tiếng Việt (UniKey, EVKey). Hoạt động bằng cách thay thế ruột ô nhập liệu gốc bằng `<textarea>` cô lập trong Shadow DOM, chỉ đẩy chữ sang Gemini lúc bấm gửi.

---

## ✨ Tính năng chính

- **Gõ mượt 100% ở hội thoại dài:** Không còn khựng phím hay delay dấu tiếng Việt khi lịch sử chat quá nặng.
- **Giao diện như gốc:** Tự đồng bộ Dark/Light mode, font chữ, cỡ chữ, tự giãn chiều cao theo số dòng.
- **Hỗ trợ đủ ảnh & file:** Vẫn dùng nút `+` tải file và dán ảnh trực tiếp (`Ctrl + V`), tự động giữ con trỏ chuột để gõ tiếp ngay sau khi dán ảnh.
- **Dán text / link mượt:** `Ctrl + V` văn bản và đường dẫn thẳng vào ô gõ, hỗ trợ hoàn tác (`Ctrl + Z`).
- **Dễ nhận biết trạng thái:** Hiện biểu tượng `⚡` sau dòng `Hỏi Gemini` khi extension đang hoạt động.
- **An toàn & riêng tư:** Chạy hoàn toàn local trên trình duyệt, không thu thập hay gửi dữ liệu ra ngoài.

---

## 📥 Tải xuống

👉 **[Tải bản mới nhất (`gemini-fast-input.zip`)](https://github.com/PicassTuan/gemini-fast-input/releases/download/v1.0/gemini-fast-input.zip)**

Hoặc xem danh sách tất cả phiên bản tại trang **[Releases](https://github.com/PicassTuan/gemini-fast-input/releases/latest)**.


---

## 🛠️ Hướng dẫn cài đặt (Chrome / Edge / Arc / Brave / Cốc Cốc)

1. **Giải nén** file `gemini-fast-input.zip` vào một thư mục cố định *(không xóa thư mục này sau khi cài)*.
2. Mở trình duyệt, truy cập trang quản lý tiện ích:
   - Chrome / Arc / Brave / Cốc Cốc: `chrome://extensions`
   - Microsoft Edge: `edge://extensions`
3. Bật công tắc **Developer mode** *(Chế độ dành cho nhà phát triển)* ở góc trên.
4. Bấm **Load unpacked** *(Tải tiện ích đã giải nén)* -> chọn thư mục vừa giải nén.
5. Quay lại tab **Gemini** và bấm **F5** để tải lại trang. Thấy chữ `Hỏi Gemini ⚡` là cài thành công.

---

## ⌨️ Phím tắt & Sử dụng

| Thao tác | Phím tắt |
| :--- | :--- |
| Gửi tin nhắn | `Enter` |
| Xuống dòng | `Shift + Enter` |
| Bật / tắt nhanh (chuyển về ô gốc) | `Alt + G` |
| Dán ảnh / văn bản / link | `Ctrl + V` |

---

## ⚙️ Tùy chỉnh nâng cao (Tùy chọn)

Mở file `content.js`, chỉnh cụm `TYPEWRITER_CONFIG` ở đầu file rồi bấm **Reload** extension:
- `enabled: true` — Bật hiệu ứng gõ chữ Typewriter (mặc định `false`).
- `placeholderBadge: " ⚡"` — Đổi hoặc xóa ký hiệu nhận biết sau chữ `Hỏi Gemini`.
- `monospaceFont: true` — Đổi sang font máy đánh chữ (khi bật Typewriter).

---

## 💸 DONATE

- **Ngân hàng:** MB Bank
- **Chủ tài khoản:** PHAM MANH TUAN
- **STK:** 8701012008
