# QA bug and coverage log

Updated: 30/11/2026. Entries record bugs and coverage gaps from the Phase 3–7 audit and QA runs. `Fixed` has scoped implementation evidence. `Verified` requires an acceptance retest. See [testing-status.md](testing-status.md) for PASS, FAIL and SKIP by test and workflow.

| Bug ID | Feature / screen | Severity | Suspected area | Reproduction / evidence | Actual result | Expected result | Owner | Status |
|---|---|---|---|---|---|---|---|---|
| P6-QA-001 | Automated browser acceptance matrix | Major | QA / coverage gap | Run browser checks for admin lifecycle, organization, document/task/resource links, dynamic table, history, notifications, permissions, theme/responsive/modal and failure/session cases. | Focused Playwright runs on isolated QA projects `b77d51d166bd` and `c12-e2e-c1562e464df1` each passed 1/1. The latest run covers admin bootstrap/forced password change, linked resource/task/document setup (entity setup writes via `C12Api`), dynamic appendix schema/value, history, refresh 200 after reload, modal scroll lock, theme, 390px overflow, and actual document/task/resource form POST network aborts with visible errors and retained draft values. QA resources were cleaned. Full UI-driven entity creation/update, notification/permission matrix, conflict/realtime-modal, broad responsive/theme/error/session matrix remain unverified. | Critical end-to-end flows and key failure/theme/responsive cases are repeatable and reported. | QA | Open |

## Validation policy

- Do not change an entry to `Fixed` until the code change and scoped test/build evidence are recorded.
- Do not change an entry to `Verified` until the checker reruns the reproduction or acceptance test against the changed code.
- If triage changes owner or suspected area, preserve the finding and record the new owner/status rather than deleting it.

- CAL-OUTBOX-01 · Backend · Critical · Verified 02/12/2026. POST tạo tài nguyên kèm task trả 500 vì INSERT outbox có số giá trị khác số cột. Khôi phục bảy placeholder đúng schema. CAL-WRITE và CAL-RELAY PASS trên MySQL QA ở lượt 5da3a342a8.

- CAL-DETAIL-STALE · Frontend · Major · Verified 02/12/2026. Khi drawer Activity giữ workspace khỏi render lại, mở chi tiết có thể đọc bản ghi cache. Chi tiết từ Activity gọi API theo ID. Playwright 50a78446ba83 kiểm tra mở đúng tên hệ thống vừa sửa từ tab kia.

- MINIO-CUTOVER-ENV · Backend/triển khai · Major · Verified 03/12/2026. Compose implicit ghi đè endpoint từ backend env_file thành rỗng. Xóa biến trùng trong environment và xác nhận cả chế độ gọi Compose mặc định lẫn cutover nạp đúng cấu hình. WSL phải đang chạy trước khi dùng MinIO.

- MINIO-QA-WSL · Triển khai · Major · Tái kiểm QA PASS 03/12/2026. Stack QA không tải được vì tiến trình Ubuntu WSL đã dừng, dẫn tới FILE_STORAGE_UNAVAILABLE. Giữ WSL chạy suốt lượt QA khôi phục kết nối. Kiểm sau reboot Windows còn mở và được ghi SKIP.

- 03/12/2026 · Lưu hồ sơ Calendar và MinIO. Hai plan đã hoàn thành và test riêng đã PASS được dọn sau khi giữ mã ca, mã lượt và phạm vi trong [trạng thái kiểm thử](testing-status.md). Các lỗi cũ và mục SKIP tiếp tục được theo dõi.

- RESOURCE-SOURCE-TASK-01 · Backend · Major · Verified 03/12/2026. POST tạo task xử lý văn bản kèm công văn mới trả 500 trong lượt QA `c12-e2e-it-2a251b2ed7` do gọi helper người nhận chưa định nghĩa. Task dùng chung hàm tạo văn bản với danh mục, giữ transaction và loại revision. Tái kiểm `c12-e2e-it-7995548ade` xác nhận 201 và schema phụ lục đúng cấu hình.

- RESOURCE-SOURCE-P4-THEME-QA · QA · Minor · Verified 03/12/2026. Playwright lượt `c12-e2e-f635855d2273` chờ nút đổi theme khi header đã ẩn nút tại 390px. Chuyển theme ở desktop trước khi kiểm viewport 390px cho từng chế độ. Lượt `c12-e2e-3080052d9339` PASS. Hành vi header hiện tại được giữ.

- RESOURCE-SOURCE-ROLLOUT-01 · Triển khai · Major · Verified 03/12/2026. Frontend trên cổng 8080 gọi API Tài nguyên nguồn mới trong khi image backend đang chạy chưa có ba route. Xác nhận từ OpenAPI trong container, build và recreate riêng backend, sau đó restart Nginx. OpenAPI qua Nginx đã trả đủ ba route, backend healthy và đọc được cấu hình MySQL version 0 với tám loại. Container và volume MySQL được giữ nguyên. Chưa kiểm lại thao tác với phiên đăng nhập của người dùng.
