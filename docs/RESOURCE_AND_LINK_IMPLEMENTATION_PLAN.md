# Kế hoạch hoàn thiện Quản lý tài nguyên và Lưu trữ link

02/12/2026 · Đã duyệt. Phase 1–4 đã hoàn tất và được lược bỏ khỏi danh sách. Chỉ giữ lại Phase 5 chưa hoàn thiện.

## Phase 5 — Nghiệm thu tài liệu và bàn giao

- [ ] Tick từng mục đã nghiệm thu kèm ngày, lệnh, mã lượt, môi trường và kết quả. Đồng bộ trạng thái với kế hoạch full-stack.
- [ ] Ghi PASS/FAIL/SKIP theo từng ca vào testing-status và cập nhật Bug ID trong bug-log. Giữ lịch sử, file test cần dùng lại và các ca chưa nghiệm thu theo AGENTS.
- [ ] Đồng bộ SPEC, permissions, API/Swagger, kiến trúc, quy tắc frontend, hướng dẫn migration/deploy và quy trình chuyển dữ liệu link trên trình duyệt.
- [ ] Bàn giao tóm tắt kết quả từng phase, URL/phiên bản triển khai, bảo toàn dữ liệu, các mục chưa đạt, hướng chạy lại và rollback.

## Quyết định cần chốt trước Phase 1

**Đã chốt:** bootstrap admin đã hoàn thiện và chỉ dùng cho database mới. Nâng cấp giữ password hash admin, database/volume và toàn bộ dữ liệu hiện có.
1. **Link localStorage.** Cutover giữ bản cục bộ để tra cứu. Không tự nhập hoặc xóa khóa.
2. **Dữ liệu cấp phát cũ.** Giữ riêng dòng không thể xác minh. Tự backfill khi khóa nguồn xác định được, giữ các dòng còn lại để tra cứu.
3. **Môi trường rollout.** QA dùng Docker biệt lập. Chốt staging/đích triển khai và thời điểm chạy migration trước checklist rollout.
