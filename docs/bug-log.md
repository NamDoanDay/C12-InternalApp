# QA bug and coverage log

Cập nhật 04/12/2026. Chỉ theo dõi lỗi và khoảng trống QA còn mở. Xem [trạng thái kiểm thử](testing-status.md).

| Bug ID | Feature / screen | Severity | Suspected area | Reproduction / evidence | Actual result | Expected result | Owner | Status |
|---|---|---|---|---|---|---|---|---|
| P6-QA-001 | Automated browser acceptance matrix | Major | QA / coverage gap | Run browser checks for admin lifecycle, organization, document/task/resource links, dynamic table, history, notifications, permissions, theme/responsive/modal and failure/session cases. | Focused Playwright runs on isolated QA projects `b77d51d166bd` and `c12-e2e-c1562e464df1` each passed 1/1. The latest run covers admin bootstrap/forced password change, linked resource/task/document setup (entity setup writes via `C12Api`), dynamic appendix schema/value, history, refresh 200 after reload, modal scroll lock, theme, 390px overflow, and actual document/task/resource form POST network aborts with visible errors and retained draft values. QA resources were cleaned. Full UI-driven entity creation/update, notification/permission matrix, conflict/realtime-modal, broad responsive/theme/error/session matrix remain unverified. | Critical end-to-end flows and key failure/theme/responsive cases are repeatable and reported. | QA | Open |
