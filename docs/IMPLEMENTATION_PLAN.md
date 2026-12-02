# Plan chuyển C12 Internal App sang Full-stack

Ngày lập: 28/11/2026. **Cập nhật 02/12/2026: Phase 0–5 và Phase 7 đã hoàn thành và được lược bỏ. Chỉ giữ lại Phase 6 còn các mục nghiệm thu trình duyệt chưa hoàn thiện.** Scope chuẩn tại [SPEC.md](SPEC.md), API tại [API_CONTRACT.md](API_CONTRACT.md), quy tắc backend tại [BACKEND_RULES.md](BACKEND_RULES.md).

## Quy tắc quản lý phase

- Mỗi phase có checklist, điều kiện nghiệm thu và bằng chứng. Chỉ đánh dấu `[x]` sau khi công việc và kiểm chứng của phase đó hoàn tất; ghi ngày/kết quả bên dưới phase.
- Không chuyển phase nếu còn lỗi Critical/Major hoặc schema/API chưa tương thích với phase trước.
- Khi phát hiện đổi nghiệp vụ, cập nhật SPEC/API contract/plan trước code liên quan.
- Tests/build là yêu cầu của dự án này: chạy loại test được liệt kê ở phase tương ứng. Không dùng DB hoặc Docker volume người dùng cho test.
- Không chạy `docker compose down -v`, drop database hoặc reset dữ liệu trong luồng chạy thường. Script xóa cũ chỉ dành cho thao tác khởi tạo một lần, giới hạn schema `c12_internalapp`.

## Phase 6 — Integration QA và E2E

**Trạng thái: Đang thực hiện**

Kết quả theo file và trạng thái PASS/FAIL/SKIP, gồm các file đã dọn sau khi xác nhận, nằm trong [testing-status.md](testing-status.md).

- [ ] E2E Playwright qua browser cho admin bootstrap/login/change password, thiết lập tổ chức, tạo document/task/resource, liên kết, sửa cột/hàng, history, notification và user permission.
- [ ] Hoàn thiện browser acceptance matrix: tạo entity bằng form UI đầy đủ (hiện chủ yếu setup qua `C12Api`), update qua form, notification/permission, LIGHT/DARK toàn màn hình, responsive rộng hơn, validation/DB/session-expiry, stale-version conflict và realtime khi form Task/Tài nguyên mở.
- [ ] Checker chạy lại các mục đã sửa; cập nhật Fixed/Verified/Open theo bằng chứng, không xóa lỗi chưa giải quyết khỏi log.

**Nghiệm thu:** toàn bộ critical flow pass; không còn lỗi Critical/Major; report nêu rõ môi trường, dữ liệu và test chưa chạy.

**Cập nhật nghiệm thu 30/11:** `c12-e2e-72a5933dcec1` PASS kịch bản trước khi mở rộng ma trận. `c12-e2e-074d8fbdd7ed` PASS tạo nhóm và nhân sự bằng form, FAIL bước điều hướng Trang chính sau đổi viewport, và SKIP các bước sau điểm dừng. Các mã `UI-02`, `UI-13`–`UI-17` trong [testing-status.md](testing-status.md) ghi phạm vi và bước retest. Giữ checklist nghiệm thu tổng mở cho đến khi có kết quả ma trận và xác nhận quyền người dùng trong lượt mở rộng.

**Bằng chứng/kết quả:** Integration suite trước đó chạy trên MySQL 8.4 container tạm, DB `c12_integration_verify`, không mount volume: 9 pass, 0 fail, 0 skip; regression PATCH giữ nguyên file links đã được sửa và khóa bằng assertion. Browser E2E thủ công chạy trên stack biệt lập tại `localhost:18080`: đăng nhập; tạo văn bản và nhóm; tạo task có assignee; tạo resource kèm task; kiểm tra task ở Kanban/Table, bộ đếm, resource/document/task links và lịch sử không bị nhân đôi; đăng nhập lại xác nhận dữ liệu vẫn tồn tại. Hai lượt focused instrumented Playwright lần lượt chạy trên QA projects `b77d51d166bd` và `c12-e2e-c1562e464df1`, mỗi lượt 1/1 và được dọn: bao phủ admin bootstrap/forced-password-change, group/person/document/resource+linked-task setup (setup entity qua `C12Api`), dynamic appendix schema/value, history, refresh sau reload `200`, data reload, modal scroll lock, theme toggle, viewport 390px không tràn ngang và không có runtime exception. Lượt thứ hai abort POST qua thao tác submit form trực tiếp của Văn bản/Tạo công việc/Tạo tài nguyên; cả ba form báo lỗi mạng và giữ draft. Đây là bằng chứng cho subset; chưa bao phủ đầy đủ việc tạo entity qua form UI, update, notification/permission, stale-version conflict, realtime khi form Task/Tài nguyên mở, full theme/responsive/error/session matrix. QA runner `npm run test:e2e:qa` dùng project/volume/secret riêng; cần kiểm tra port collision và hậu kiểm đúng project nếu cleanup báo lỗi. Phase 6 vẫn mở.

## Rủi ro và điều kiện an toàn

- Dữ liệu `localStorage` cũ sẽ không được chuyển sang DB và sẽ bị bỏ khỏi luồng app mới theo xác nhận; sao lưu ngoài scope nếu người dùng muốn giữ.
- Dọn database hiện hữu là destructive, chỉ nhắm `c12_internalapp`, không backup theo Q21; không thực thi ngoài phase có script riêng và xác nhận schema target.
- Admin password mặc định là credential đã công bố trong yêu cầu; chỉ bootstrap một lần và bắt đổi ngay.
- Cần Docker Desktop + MySQL image phù hợp; test không được kết nối volume/database đang dùng.
- Plan chưa tuyên bố bất kỳ phase backend nào đã hoàn thành cho tới khi có code và bằng chứng kiểm tra.
