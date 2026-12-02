# Ma trận quyền

Cập nhật 28/11/2026. Chuẩn nghiệp vụ tại [SPEC.md](SPEC.md). Backend hiện xác thực tài khoản/role bằng JWT và áp dụng authorization ở API; frontend cũng ẩn/hiện thao tác tương ứng nhưng chỉ là lớp UX. Bảng dưới mô tả chuẩn đã chốt; coverage endpoint cần đối chiếu phần trạng thái bên dưới.

**Quy tắc đã chốt:** cùng ma trận phải được kiểm tra tại mọi API; role/actor chỉ lấy từ JWT. Các mục archived giữ liên kết và lịch sử; User inactive không đăng nhập/nhận phân công mới. Endpoint coverage còn được bổ sung/kiểm chứng; xem [BACKEND_RULES.md](BACKEND_RULES.md) và [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

| Hành động | Admin | User tạo task | User được giao (không tạo) | User chỉ xem qua nhóm |
|---|---|---|---|---|
| Xem task | Tất cả | Có | Có | Có nếu thuộc nhóm quản lý hoặc nhóm của assignee |
| Xem Resource | Toàn bộ | Toàn bộ trong view hiện tại | Toàn bộ trong view hiện tại | Toàn bộ trong view hiện tại |
| Tạo task | Giao cho người phù hợp | Chỉ tự giao mình | Task mới chỉ tự giao mình | Task mới chỉ tự giao mình |
| Chọn nhiều assignee/nhóm | Có; nhóm chỉ lọc người | Không | Không | Không |
| Sửa title/mô tả/start/nhóm/assignee của task người khác | Có | Task tự tạo theo rule | Không | Không |
| Sửa due date | Tất cả task | Task tự tạo | Không | Không |
| Cập nhật workflow status/bình luận | Có | Có | Có | Không |
| Sửa tài liệu/phụ lục/custom field trong task được phép | Có | Có | Có | Không |
| Xóa task | Có | Task mình tạo | Không | Không |
| Sửa Resource | Toàn bộ | Nếu là người tạo Resource, hoặc người tạo/assignee của ít nhất một task liên kết | Nếu là người tạo Resource, hoặc người tạo/assignee của ít nhất một task liên kết | Không chỉ từ quyền xem task theo nhóm |
| Quản lý nhóm, nhân sự, tài khoản/duyệt | Có | Không | Không | Không |
| Sửa tên hiển thị/email tài khoản hiện tại | Có (hồ sơ của mình) | Có (hồ sơ của mình) | Có (hồ sơ của mình) | Có (hồ sơ của mình) |
| Đọc/đánh dấu notification | Notification của chính mình | Notification của chính mình | Notification của chính mình | Notification của chính mình |

### Danh mục văn bản và Kiến thức tổ

| Hành động | Chuẩn nghiệp vụ / ghi chú hiện trạng |
|---|---|
| Xem/tìm văn bản và kiến thức | Frontend tải dữ liệu qua API vào state hiển thị; quyền API được kiểm tra server-side. Cần đối chiếu từng route/coverage tại API contract và bug log |
| Thêm/sửa/xóa văn bản hoặc kiến thức | Một số handler không kiểm tra `admin()`; user thường có thể thao tác nếu đi tới điều khiển tương ứng |

Quyền CRUD catalog/knowledge không được suy rộng từ quyền task; đối chiếu endpoint hiện hành trong API contract và phase evidence. Nếu code hiện tại lệch quyền đã chốt, ghi thành bug và không biến hành vi cũ trong UI thành quy tắc chuẩn.

Resource hiện được tải qua API; filter “Được giao cho tôi” giới hạn bản ghi có task liên kết đang assign cho user hiện tại. Frontend dùng `canEditResourceV7()` để điều khiển UX; server authorization là ranh giới thực tế và cần coverage test theo endpoint.

Quyền xem task theo chuẩn: admin OR creator OR assignee OR user thuộc nhóm quản lý task OR user thuộc nhóm hiện tại của một assignee. Chỉ xem qua nhóm không cấp quyền sửa. Mọi search, count, export, notification và drawer phải áp dụng cùng phạm vi xem.

## Phân hệ danh mục và kiến thức

Các quyết định quyền đã xác nhận được ghi ở ma trận trên. Một số thao tác frontend legacy có thể không nhất quán; quyền backend/route phải là nguồn enforce, và sai lệch đã xác minh cần được ghi trong `bug-log.md`.

## Lưu trữ link

Tài khoản hoạt động hoàn thành đổi mật khẩu được xem, mở và thêm link. Chủ sở hữu sửa/xóa link do mình tạo. Admin sửa/xóa mọi link. API kiểm JWT và quyền chủ sở hữu hoặc admin trong transaction. Frontend ẩn thao tác ngoài quyền.

## Hiện trạng triển khai

- Auth và các API miền hiện đã có; quyền phải dựa trên JWT và dữ liệu backend. Không dùng role được gửi trong payload để authorize.
- Một số thao tác frontend legacy/adapter còn cần kiểm thử xuyên suốt; xem `docs/bug-log.md` và phase 5–6 trong implementation plan.
- Không kết luận coverage quyền hoàn chỉnh chỉ từ kiểm tra UI; integration coverage và OpenAPI authorization metadata còn là đầu việc.

## Quyền backend và phần còn nghiệm thu

- User thường chỉ đọc/ghi theo ma trận phía trên; catalog/knowledge chỉ admin được tạo/sửa/archive. Admin tạo User hoặc duyệt đăng ký.
- Mọi thao tác archive/restore được authorize server-side và audit; archive không xóa FK/link table, revision hay lịch sử. Không có hard-delete/purge trong phiên bản đầu.
- Resource view hiện vẫn toàn bộ role; sửa Resource theo creator resource hoặc creator/assignee của ít nhất một task liên kết; API phải áp cùng điều kiện.
- Socket.IO audience dùng cùng policy; client không tự join group/user room. Event không thay thế quyền API.
- Các nguyên tắc này đã được triển khai một phần trong backend; không tuyên bố coverage toàn diện cho tới khi permission matrix theo endpoint và kiểm thử Phase 3–6 được hoàn tất.


## Activity và nội dung tệp

- Activity của bản ghi hiện hữu áp quyền xem task hoặc tài nguyên tương ứng. Bản ghi archive dùng phạm vi được lưu tại lần archive gần nhất. Admin vẫn xem được mốc cũ thiếu phạm vi. Trả 404 cho chi tiết Activity ngoài phạm vi.
- Truy cập nội dung tệp đang hoạt động qua API. Admin, người tải lên và người có liên kết phù hợp được xem. Liên kết Task được kiểm theo phạm vi task, còn liên kết Tài nguyên, Văn bản và Kiến thức đang có hiệu lực dùng phạm vi xem toàn workspace hiện hành. Chủ tệp hoặc admin có thể archive. Chỉ admin khôi phục. Kho MinIO riêng tư và dùng tài khoản dịch vụ.
