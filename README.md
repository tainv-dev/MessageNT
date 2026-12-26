# MessageNT

Zalo, Telegram, Facebook và các trang web hay dùng, gom vào một cửa sổ nhẹ trên Windows.

**[Tải bộ cài mới nhất](https://github.com/tainv-dev/MessageNT/releases/latest)**

## Tính năng

**Nhắn tin**
- Mỗi tài khoản là trang web gốc của Zalo, Telegram hoặc Facebook, đăng nhập một lần.
- Dùng nhiều tài khoản cùng lúc trên một ứng dụng, mỗi tài khoản đăng nhập riêng.
- Thêm được trang web bất kỳ, ví dụ trello.com.
- Chia đôi cửa sổ để xem hai trang cạnh nhau.
- File tải xuống nằm trong thư mục `Downloads\MessageNT`, đổi được sang thư mục khác.

**Thông báo**
- Báo tin mới qua thông báo của Windows và đếm tin chưa đọc ở cột trái.
- Đóng cửa sổ thì app vẫn chạy ngầm cạnh đồng hồ để nhận tin.
- Đặt giờ không làm phiền mỗi ngày, hoặc im lặng từng tài khoản.

**Nhẹ máy**
- Tắt tài khoản chưa cần để trả lại RAM, bật lại không phải đăng nhập.
- Trang web tự ngủ sau 15 phút không xem, lúc ngủ không báo tin. Tắt được cho từng trang.
- Luôn thấy app đang dùng bao nhiêu RAM, CPU và GPU.

**Trang chủ**
- Đồng hồ, thời tiết, lịch dương và lịch âm Việt Nam.
- Bôi đen chữ trong tin nhắn rồi bấm `Ctrl+Shift+A` để thêm vào việc cần làm.
- Việc cần làm có nhắc giờ, nhắc được theo ngày âm hằng tháng hoặc hằng năm.
- Mười bộ hình nền, mỗi bộ có ảnh riêng cho nền sáng và nền tối.

## Cài đặt

Cần Windows 10 hoặc 11, bản 64-bit.

1. Vào trang [Releases](https://github.com/tainv-dev/MessageNT/releases/latest), tải file `MessageNT-Setup-….exe` rồi mở lên.
2. Nếu Windows hiện cảnh báo xanh, bấm **More info**, rồi **Run anyway**. Bộ cài chưa có chữ ký số nên Windows chưa nhận ra.
3. Bấm **Tiếp** để cài. Không cần mật khẩu quản trị.

Máy thiếu Microsoft Edge WebView2 thì bộ cài tự tải từ Microsoft.

App không tự cập nhật. Khi có bản mới, tải bộ cài mới về cài đè, tài khoản đã đăng nhập vẫn còn. Muốn tắt hẳn app, bấm chuột phải vào biểu tượng cạnh đồng hồ rồi chọn **Thoát**.

## Dữ liệu của bạn

- Danh sách tài khoản, dữ liệu đăng nhập và việc cần làm nằm trong `%LOCALAPPDATA%\messagent.desktop` trên máy bạn. MessageNT không có máy chủ riêng.
- Nội dung thông báo ở trang chủ không được ghi xuống ổ đĩa.
- Thời tiết lấy từ [Open-Meteo](https://open-meteo.com), theo thành phố bạn chọn.
- Gỡ app không xoá thư mục trên. Muốn xoá sạch thì xoá thư mục đó sau khi gỡ.

## Tự build

Cần [Rust](https://rustup.rs) (bản MSVC) và [Inno Setup 6](https://jrsoftware.org/isinfo.php). Giao diện trong `ui/` là HTML, CSS và JavaScript thuần, không có bước build riêng.

```powershell
cargo build --release
& "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" installer.iss
```

App nằm ở `target\release\MessageNT.exe`, bộ cài ở `dist\`. Nếu Inno Setup được cài cho mọi người dùng thì `ISCC.exe` nằm trong `C:\Program Files (x86)\Inno Setup 6`.

Chạy test (các file `.mjs` cần Node.js):

```powershell
cargo test
node tests/curtain.mjs
node tests/lunar.mjs
node tests/remind.mjs
```

## Cấu trúc

| Đường dẫn | Nội dung |
|---|---|
| `src/main.rs` | Cửa sổ, tài khoản, thông báo, lưu dữ liệu |
| `src/native.rs` | Các lệnh gọi thẳng Windows và WebView2 |
| `src/usage.rs` | Đo RAM, CPU, GPU |
| `ui/` | Giao diện |
| `installer.iss` | Script bộ cài |

Viết bằng Rust và [Tauri](https://tauri.app). MessageNT là dự án cá nhân, không liên kết với Zalo, Telegram hay Facebook.
