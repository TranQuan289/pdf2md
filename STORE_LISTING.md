# Chrome Web Store listing — PDF to MD (v0.1.5)

Copy/paste the fields below into the Web Store developer dashboard.

---

## English

### Name
PDF to MD

### Short description (≤132 chars)
Convert the PDF in your current tab to clean Markdown — 100% local, no uploads, no servers. Your files never leave your browser.

### Category
Productivity (alternative: Developer Tools)

### Detailed description
PDF to MD turns the PDF you're viewing into a clean Markdown (.md) file with one click, entirely inside your browser. No uploads, no servers, no account — everything is converted locally on your device, so your files never leave your computer.

Features
- One click: open any PDF tab, click the icon, get Markdown.
- Preview the result, then copy it or download the .md file.
- Keeps structure: headings, bullet and numbered lists, paragraphs.
- Tables, including complex merged cells (colspan and rowspan).
- Preserves bold, italic, inline code and hyperlinks.
- Removes page numbers and repeated headers/footers, and reorders multi-column layouts.
- Multilingual: Latin, Vietnamese, Chinese, Japanese, Korean.
- Light and dark mode, following your system theme.
- Fully offline and private once installed.

How to use
1. Open a PDF in a Chrome tab (online or a local file).
2. Click the PDF to MD icon.
3. Click "Convert to .md", then copy or download the result.
For local file:// PDFs, turn on "Allow access to file URLs" on the extension's Details page.

Privacy
Your files are processed entirely on your device and are never uploaded or shared. The only network request is fetching the PDF you already opened. No analytics, no tracking, no account.

Limitations
- Scanned or image-only PDFs produce no text (no OCR).
- Images and vector diagrams are skipped.
- Password-protected PDFs are not supported.

Requires Chrome 116 or later. The first conversion takes a few seconds to get ready; later conversions are fast.

By Poji.

### Single-purpose description (required field)
PDF to MD converts the PDF document in the user's active tab into a downloadable Markdown (.md) file, processed entirely on the user's device.

### Permission justifications
- activeTab + host permission (<all_urls>): Required to read and download the PDF in the tab where the user clicks the extension. A PDF can be hosted on any website, so access to the current tab's URL is needed to fetch and convert it. The extension only acts on the tab the user explicitly invokes it on.
- downloads: To save the generated Markdown (.md) file to the user's computer.
- offscreen: To run the conversion in a background document, which the in-browser processing requires.
- storage: To remember lightweight UI state (e.g. whether the converter is ready) so the extension starts faster.

### What's new in 0.1.5
- More dependable conversions: the runtime no longer shuts down mid-convert, and a stuck job recovers cleanly.
- Fully localized status messages (no stray English text).
- Faster handling of dense, multi-column PDFs.

### What's new in 0.1.4
- Preview your Markdown, then choose copy or download (no more forced download).
- Preserves bold, italic, inline code and hyperlinks.
- Light and dark mode, plus accessibility improvements.
- More reliable conversion — no more stuck "Converting…".
- Smaller package and a refreshed PDF-to-.md icon.

---

## Tiếng Việt

### Tên (Name)
PDF to MD

### Mô tả ngắn (Short description, ≤132 ký tự)
Chuyển PDF ở tab hiện tại sang Markdown — 100% cục bộ, không upload, không server. Tệp của bạn không rời khỏi trình duyệt.

### Danh mục (Category)
Productivity (Năng suất) — hoặc Developer Tools

### Mô tả chi tiết (Detailed description)
PDF to MD biến file PDF bạn đang xem thành file Markdown (.md) gọn gàng chỉ với một cú nhấp, hoàn toàn bên trong trình duyệt. Không upload, không server, không cần tài khoản — mọi thứ được chuyển đổi cục bộ ngay trên thiết bị của bạn, nên tài liệu không bao giờ rời khỏi máy.

Tính năng
- Một cú nhấp: mở tab PDF bất kỳ, bấm icon, nhận Markdown.
- Xem trước kết quả rồi copy hoặc tải file .md về.
- Giữ cấu trúc: tiêu đề, danh sách (gạch đầu dòng và đánh số), đoạn văn.
- Bảng biểu, kể cả bảng phức tạp có ô gộp (colspan và rowspan).
- Giữ in đậm, in nghiêng, code inline và liên kết.
- Bỏ số trang, header/footer lặp lại, và sắp xếp lại bố cục nhiều cột.
- Đa ngôn ngữ: Latin, Tiếng Việt, Trung, Nhật, Hàn.
- Giao diện sáng và tối, theo chủ đề hệ thống.
- Hoàn toàn ngoại tuyến và riêng tư sau khi cài đặt.

Cách dùng
1. Mở một file PDF trong tab Chrome (trên mạng hoặc file trên máy).
2. Bấm vào icon PDF to MD.
3. Bấm "Convert to .md", rồi copy hoặc tải kết quả về.
Với PDF cục bộ file://, hãy bật "Allow access to file URLs" trong trang Chi tiết của tiện ích.

Quyền riêng tư
Tệp của bạn được xử lý hoàn toàn trên thiết bị, không bao giờ được tải lên hay chia sẻ. Yêu cầu mạng duy nhất là để tải chính file PDF bạn đã mở. Không thống kê, không theo dõi, không tài khoản.

Giới hạn
- PDF scan hoặc chỉ có hình ảnh sẽ không trích xuất được chữ (không có OCR).
- Bỏ qua hình ảnh và biểu đồ vector.
- Không hỗ trợ PDF có mật khẩu.

Yêu cầu Chrome 116 trở lên. Lần chuyển đổi đầu tiên cần vài giây để sẵn sàng; các lần sau rất nhanh.

Bởi Poji.

### Mô tả mục đích đơn nhất (Single-purpose — trường bắt buộc)
PDF to MD chuyển file PDF ở tab đang hoạt động của người dùng thành file Markdown (.md) tải về được, xử lý hoàn toàn trên thiết bị của người dùng.

### Giải trình quyền (Permission justifications)
- activeTab + quyền host (<all_urls>): Cần để đọc và tải file PDF trong tab nơi người dùng bấm tiện ích. PDF có thể được lưu trên bất kỳ trang web nào nên cần truy cập URL của tab hiện tại để tải và chuyển đổi. Tiện ích chỉ hoạt động trên tab mà người dùng chủ động kích hoạt.
- downloads: Để lưu file Markdown (.md) đã tạo về máy người dùng.
- offscreen: Để chạy quá trình chuyển đổi trong một tài liệu nền, cần thiết cho việc xử lý ngay trong trình duyệt.
- storage: Để ghi nhớ trạng thái giao diện nhẹ (vd: bộ chuyển đổi đã sẵn sàng chưa) giúp tiện ích khởi động nhanh hơn.

### Có gì mới ở 0.1.5 (What's new)
- Chuyển đổi đáng tin cậy hơn: runtime không còn tự tắt giữa chừng, và tác vụ bị treo được khôi phục gọn gàng.
- Thông báo trạng thái dịch đầy đủ (không còn sót chữ tiếng Anh).
- Xử lý nhanh hơn với PDF nhiều cột, dày đặc chữ.

### Có gì mới ở 0.1.4 (What's new)
- Xem trước Markdown rồi chọn copy hoặc download (không còn tự động tải).
- Giữ in đậm, in nghiêng, code inline và liên kết.
- Giao diện sáng và tối, cải thiện khả năng tiếp cận (a11y).
- Chuyển đổi ổn định hơn — không còn kẹt ở "Converting…".
- Gói nhẹ hơn và icon PDF→.md mới.
