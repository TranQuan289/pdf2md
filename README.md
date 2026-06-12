# PDF to MD — Chrome Extension

Convert any PDF tab to Markdown, entirely inside your browser.  
Chuyển đổi PDF sang Markdown ngay trong trình duyệt, không cần server.

---

## English

### What it does

Opens a PDF tab in Chrome → click the extension → downloads a `.md` file. No files leave your machine.

Powered by **pdfplumber** (Python) running inside **Pyodide** (WebAssembly). Same conversion quality as a Python backend.

### Features

- 100% local — no uploads, no servers, no account required
- Extracts text, headings, bullet lists, numbered lists, tables
- Preserves **bold** / *italic*, inline `code`, and `[hyperlinks](…)`
- Multi-column layout reordering
- Page number / header / footer filtering
- Complex tables rendered as HTML (`colspan`, `rowspan`)
- Multilingual: Latin, Vietnamese, Chinese, Japanese, Korean
- Preview the result, then **Copy** or **Download** — your choice
- Export as **Markdown, JSON (structured) or HTML**, with an optional auto **Table of Contents** (anchor links from headings)
- **Cancel** a running conversion at any time
- Detects scanned / image-only PDFs and tells you instead of saving a blank file
- Interface localized in English and Vietnamese (follows your browser language)
- Light & dark mode (follows your system theme)

### Install (Developer Mode)

1. Go to `chrome://extensions/`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** → select the `extension-pyodide/` folder
4. Open any PDF tab → click the extension icon → **Convert to .md**

> First load takes 5–8 seconds (Pyodide initialising). Subsequent opens are instant.

### Requirements

- Chrome 116 or later

### Opening local PDF files (`file://`)

To convert PDFs opened directly from your computer (e.g. `file:///Users/.../doc.pdf`):

1. Go to `chrome://extensions/`
2. Click **Details** on **PDF to MD**
3. Toggle on **Allow access to file URLs**

Without this, Chrome blocks the extension from reading local files and the popup will show an error.

### Develop & test

```bash
npm install && ./scripts/setup-libs.sh   # populate the git-ignored lib/
npm run test:all                          # JS (vitest) + Python (pytest)
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full build/release flow.

### Bundle size

~21 MB. Breakdown:

| Component | Size | Purpose |
|---|---|---|
| `pyodide.asm.wasm` | 8.3 MB | Python interpreter (WebAssembly) |
| `pdfminer_six.whl` | 6.3 MB | PDF parsing engine |
| `python_stdlib.zip` | 2.3 MB | Python standard library |
| `pyodide.asm.js` | 1.0 MB | JS ↔ WASM glue |
| Everything else | ~4 MB | Dependencies |

### Limitations

- **No OCR** — scanned/image-only PDFs produce no text (the extension detects this and warns instead of saving a blank file)
- **No SVG/diagrams** — visual elements are skipped
- **Encrypted PDFs** — not supported; shows an error message

### Project structure

```
pdf-to-md/
├── extension-pyodide/
│   ├── manifest.json          # MV3, Chrome 116+
│   ├── popup.html / popup.js / popup.css  # Extension UI
│   ├── offscreen.html / offscreen.js      # Pyodide runtime
│   ├── background.js          # Service worker
│   ├── python/
│   │   └── converter.py       # PDF → Markdown logic
│   ├── lib/
│   │   ├── pyodide/           # Pyodide core (~12 MB)
│   │   └── wheels/            # Pre-bundled Python packages (~7 MB)
│   └── icons/
└── tests/
    └── test_converter.py      # pytest tests for converter.py
```

---

## Tiếng Việt

### Chức năng

Mở tab PDF trong Chrome → bấm vào extension → tải file `.md` về máy. Toàn bộ xử lý diễn ra cục bộ, không có byte nào rời khỏi máy tính của bạn.

Sử dụng **pdfplumber** (Python) chạy bên trong **Pyodide** (WebAssembly) — chất lượng chuyển đổi tương đương backend Python thực sự.

### Tính năng

- 100% cục bộ — không upload, không server, không cần tài khoản
- Trích xuất văn bản, tiêu đề, danh sách, bảng biểu
- Giữ định dạng **đậm** / *nghiêng*, `code` inline và `[liên kết](…)`
- Tự động sắp xếp lại bố cục nhiều cột
- Lọc số trang, header, footer
- Bảng phức tạp được render HTML (`colspan`, `rowspan`)
- Đa ngôn ngữ: Latin, Tiếng Việt, Trung, Nhật, Hàn
- Xem trước kết quả rồi **Copy** hoặc **Download** tuỳ ý
- Xuất ra **Markdown, JSON (có cấu trúc) hoặc HTML**, kèm tuỳ chọn **Mục lục** tự sinh (anchor link từ heading)
- **Hủy** chuyển đổi đang chạy bất cứ lúc nào
- Nhận diện PDF scan / chỉ có ảnh và báo rõ thay vì lưu tệp rỗng
- Giao diện song ngữ Anh / Việt (theo ngôn ngữ trình duyệt)
- Giao diện sáng & tối (theo chủ đề hệ thống)

### Cài đặt (Developer Mode)

1. Mở `chrome://extensions/`
2. Bật **Developer mode** (góc trên bên phải)
3. Bấm **Load unpacked** → chọn thư mục `extension-pyodide/`
4. Mở tab PDF bất kỳ → bấm icon extension → **Convert to .md**

> Lần đầu mở mất 5–8 giây để Pyodide khởi động. Các lần sau nhanh hơn nhờ cache.

### Yêu cầu

- Chrome 116 trở lên

### Mở file PDF từ máy tính (`file://`)

Để chuyển đổi PDF mở trực tiếp từ máy (ví dụ `file:///Users/.../doc.pdf`):

1. Mở `chrome://extensions/`
2. Bấm **Details** (Chi tiết) trên **PDF to MD**
3. Bật **Allow access to file URLs** (Cho phép truy cập URL tệp)

Nếu không bật, Chrome sẽ chặn extension đọc file local và popup sẽ hiện lỗi.

### Giới hạn

- **Không có OCR** — PDF scan (toàn hình ảnh) sẽ không trích xuất được text (tiện ích nhận diện và cảnh báo thay vì lưu tệp rỗng)
- **Không xử lý SVG/biểu đồ** — bỏ qua các thành phần đồ họa
- **PDF mã hoá** — không hỗ trợ, sẽ hiện thông báo lỗi

---

with ❤ by **[Poji](https://www.facebook.com/po.jii01)**
