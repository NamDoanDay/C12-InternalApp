# Đặc tả chuẩn — C12 / P4 - T1 Internal App

> Cập nhật 28/11/2026. Đây là nguồn nghiệp vụ chuẩn hiện hành. Hãy đọc cùng [INDEX.md](INDEX.md), [PERMISSIONS.md](PERMISSIONS.md), [TECH_ARCHITECTURE.md](TECH_ARCHITECTURE.md) và [FRONTEND_RULES.md](FRONTEND_RULES.md). Source hiện tại đã có frontend API client, auth/workspace API, một phần mutation nghiệp vụ, MySQL và Socket.IO outbox. Đây không đồng nghĩa mọi endpoint, response schema, event delivery hoặc E2E đã hoàn thiện; các khoảng thiếu và bằng chứng nằm trong `API_CONTRACT.md`, `IMPLEMENTATION_PLAN.md` và `bug-log.md`.
>
> Quy ước: **Chuẩn đã chốt** là yêu cầu người dùng xác nhận; **Hiện trạng code** là hành vi đọc thấy trong phiên bản hiện tại; **Lệch/chưa hỗ trợ** ghi rõ phần không nên suy diễn thành đã triển khai. Khi hai phần khác nhau, giữ nguyên chuẩn và báo khoảng lệch.

## 1. Sản phẩm và phân hệ

C12 / P4 - T1 Internal App là workspace nội bộ quản lý công việc, văn bản, tài nguyên, kiến thức và nhân sự. Giao diện dùng tiếng Việt, HTML, Tailwind CSS và JavaScript thuần. **Source hiện hành:** SPA nạp API client; đăng nhập/workspace và nhiều mutation đi qua Node.js/Express API, dữ liệu lưu MySQL, Socket.IO dùng cho realtime/outbox. `localStorage` còn dùng cho theme/preferences, không phải nguồn workspace/session nghiệp vụ. OpenAPI DTO/query/policy/error metadata và outbox relay reliability đã nghiệm thu theo Phase 3–4; một số màn legacy vẫn dùng adapter tuần tự. Browser E2E, kiểm thử UI form conflict/network, LIGHT/DARK responsive và Docker lifecycle/persistence chưa nghiệm thu đầy đủ. **Kiến trúc đã chốt** là Node.js/Express, MySQL 8.4, JWT, Socket.IO, Docker Compose/Nginx; trạng thái từng năng lực phải căn theo evidence trong [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), không suy từ yêu cầu.

Các view: Trang chính; For you (Công việc) gồm Quản lý công việc, Thống kê, Quản lý tài nguyên, Danh mục văn bản; Chuyên môn tổ gồm Kiến thức tổ và Cây sơ đồ tổ; Quản lý nhân sự dành cho admin. Header có tìm kiếm, chuyển LIGHT/DARK, chủ đề cá nhân, thông báo và tài khoản.

### 1.1 Đăng nhập và tài khoản

**Source hiện tại:** đăng nhập và account lifecycle gọi auth/account API; session dùng token/cookie theo backend. Không chọn User demo tự động làm nguồn đăng nhập nghiệp vụ. Các gạch đầu dòng demo bên dưới mô tả prototype cũ, chỉ để nhận diện dữ liệu local legacy.

**Lịch sử prototype local (không phải hành vi hiện hành):**

- Lần chạy đầu, nếu chưa có `c12-local-session`, code chọn User demo `demo-u-g-HT` (hoặc user đầu tiên) và ghi ID đó vào localStorage; vì vậy lần đầu thường vào thẳng Trang chính dưới vai trò User mà không hiện form đăng nhập.
- Form đăng nhập cục bộ tìm theo email hoặc tên hiển thị của User đã được duyệt. Dù có ô mật khẩu, hiện tại code không xác minh mật khẩu và không lưu mật khẩu. Checkbox “Ghi nhớ đăng nhập” chưa điều khiển hành vi phiên.
- Form đăng ký yêu cầu tên/email/mật khẩu trên giao diện, nhưng handler chỉ lưu tên/email với trạng thái `pending`; mật khẩu bị bỏ qua. Admin có thể duyệt hoặc từ chối yêu cầu; khi duyệt có thể liên kết Person có sẵn hoặc tạo hồ sơ Person mới. User pending/rejected không đăng nhập được.
- Admin có thể tạo tài khoản demo đã duyệt, chọn role và liên kết Person; không có mật khẩu đăng nhập. Menu tài khoản cho đổi tên hiển thị, chuyển vai trò demo, đăng xuất; admin có thể khôi phục seed, việc này thay thế workspace hiện lưu trong trình duyệt sau khi xác nhận.
- Đây là luồng mô phỏng phục vụ demo. Không coi là xác thực, quản lý mật khẩu, ghi nhớ phiên bảo mật hoặc quy trình phê duyệt production.

Chuẩn thiết kế là **Floating Glassmorphism tối giản**: nền kính vừa phải, blur có kiểm soát, viền sáng mảnh, shadow mềm, chữ tương phản cao, surfaces gom nhóm theo chức năng, khoảng đệm ngang thoáng, responsive và scrollbar gọn. Chi tiết ở `FRONTEND_RULES.md`.

## 2. Thuật ngữ và mô hình nghiệp vụ

- **User** là tài khoản đăng nhập; **Person** là hồ sơ nhân sự. Một Person có thể chưa có User. Chức vụ không phải role.
- Chỉ có role ứng dụng **admin** và **user**.
- **Group** là nhóm chuyên môn. Một Person thuộc tối đa một nhóm tại một thời điểm.
- **Nhóm quản lý task** dùng quản lý/phân loại task và sinh mã; không đồng nghĩa với bộ lọc nhóm khi chọn người nhận.
- **Assignee** là người được giao cụ thể. Chọn nhóm chỉ lọc danh sách thành viên, không giao task tự động cho cả nhóm.
- **Task** có ID nội bộ ổn định, mã hiển thị và loại: xử lý văn bản, quản lý tài nguyên hoặc task thường.
- **Workflow status** là trạng thái nhập/lưu trên task. **Aggregate status** được suy ra từ workflow và due date để lọc, thống kê và hiển thị.
- **Văn bản** là thực thể danh mục duy nhất; công văn là một loại văn bản, không phải danh mục độc lập.
- **Tệp đính kèm** là file vật lý; bản ghi văn bản có thể tồn tại không có file.
- **Resource appendix** là dữ liệu tài nguyên phần cứng trong phiếu Tạo tài nguyên. Resource độc lập về collection; chỉ tạo task khi người dùng bật rõ “Tạo kèm công việc”.

### Quan hệ giữa Task, Resource và Văn bản

| Quan hệ | Khóa/liên kết chuẩn | Ý nghĩa |
|---|---|---|
| Task xử lý văn bản → Văn bản | `task.documentId` | Một task chỉ định văn bản chính; nếu chưa có bản ghi cùng loại + số, lưu task tạo bản ghi văn bản trong catalog. |
| Resource → Công văn đăng ký | `resource.registeredDocumentIds[]` | Các Công văn mà resource khai báo nhu cầu; phụ lục tương ứng nằm tại `resource.documentAppendices[documentId]`. |
| Resource → Văn bản cấp tài nguyên | `resource.assetDocumentIds[]` (alias tương thích `exchangeDocumentIds`) | Văn bản cấp/trao đổi về tài nguyên; đây là loại catalog riêng, không phải Công văn đăng ký. |
| Resource → Task | `resource.taskIds[]` và ngược lại `task.resourceId` | Một resource có thể có nhiều task liên kết; một task loại Quản lý tài nguyên gắn đúng một resource. Khi tạo từ task, resource được tìm theo ID/khóa Đơn vị + Cơ quan + Hệ thống hoặc được tạo mới. |

`state.documents` là catalog duy nhất và ID văn bản là định danh liên kết. Không tự suy ra liên kết resource chỉ vì một task xử lý văn bản đang trỏ đến cùng một Công văn; resource phải có `registeredDocumentIds` tương ứng. Văn bản cấp tài nguyên cũng không sinh nhóm appendix Công văn.

## 3. Quản lý công việc

Lên lịch thực hiện trên form task và task tạo kèm tài nguyên dùng ô chọn ngày. Task mới mặc định bắt đầu hôm nay lúc 00:01. Khi chọn ngày, giờ bắt đầu là 00:01 và hạn là 23:59 theo giờ Việt Nam. Nếu sửa task đã có và giữ nguyên ngày, giữ timestamp đang lưu.


### 3.1 Tạo task

Task thường và task xử lý văn bản đều có title, mô tả, workflow status, nhóm quản lý, assignee cụ thể, lịch thực hiện (start/due), file đính kèm, bảng dữ liệu tùy chỉnh và custom fields. Title, start date, due date và ít nhất một assignee bắt buộc; due không được trước start. User chỉ tạo task giao cho chính mình; admin có thể chọn nhiều người thuộc nhiều nhóm. Bộ lọc nhóm trong picker chỉ giúp tìm người.

Task xử lý văn bản có thêm loại văn bản (Công văn, Thông tư, Nghị định, Quyết định, Luật, Nghị quyết, Báo cáo, Văn bản cấp tài nguyên, Các loại văn bản khác), số văn bản và trích yếu. Số và trích yếu tùy chọn. Khi tạo task, cặp loại + số trùng văn bản đã có thì liên kết bản ghi đó; khác thì thêm mục mới vào Danh mục văn bản. Văn bản mới được thêm từ phiếu cũng xuất hiện trong danh mục. Không yêu cầu upload file để tạo task. “Văn bản liên quan” là custom table, không phải bảng/danh mục thứ hai.

Task **Quản lý tài nguyên** gắn với đúng một resource. Task dùng chung workflow status, nhóm quản lý, assignee, lịch, title/description; thông tin hệ thống, Công văn đăng ký, Văn bản cấp tài nguyên, phụ lục theo công văn, file và custom fields lấy từ resource liên kết. Một resource có thể liên kết nhiều task; tệp và custom fields được đồng bộ dùng chung. Có thể tạo task từ form task hoặc bật “Tạo kèm công việc” trong form resource; ở luồng sau, resource và task được lưu cùng thao tác. Nếu không bật, task không được tạo.

Phiếu tạo task không có bảng Công văn đăng ký, Văn bản chỉ đạo hay Phụ lục tài nguyên phần cứng. Phần custom table ở card trái; trạng thái, nhóm, người nhận, lịch và custom fields ở card phải.

### 3.2 Workflow và aggregate status

Workflow status hiện dùng: Khởi tạo, Đang xử lý, Đang lấy số, Đang trình ký, Đã hoàn thành. Tổng hợp:

1. Workflow `Đã hoàn thành` luôn là **Đã hoàn thành**, bất kể due date.
2. Nếu chưa hoàn thành và hiện tại đã quá due date thì **Chậm muộn**.
3. Còn lại là **Đang xử lý**. Task chưa tới start date vẫn thuộc nhóm này.

Quá hạn được tính theo thời điểm ngày + giờ/phút. Tại đúng due time chưa trễ; trễ một phần ngày tính 1 ngày, sau 24 giờ tính 2 ngày (ceiling theo khoảng thời gian quá hạn). Form tạo/sửa dùng thời gian local của trình duyệt; model client so sánh timestamp ISO theo epoch UTC. Chưa có cấu hình timezone nghiệp vụ riêng cho ngày hạn.

### 3.3 Danh sách, bộ lọc, biểu đồ

Bốn tab tiếng Việt tương ứng Tổng công việc, Đang xử lý, Đã hoàn thành, Chậm muộn; tab là bộ lọc aggregate status, không phải workflow status. Không có Upcoming/Paused trong bộ tab chuẩn. Chuyển giữa Kanban và Table giữ cùng tập task đã lọc. Kanban luôn có đúng ba cột: Đang xử lý, Đã hoàn thành, Chậm muộn; task không khớp filter không xuất hiện nhưng khung cột giữ nguyên.

Bộ lọc phụ gồm tìm title/mã/ngày, Nhóm quản lý, Văn bản và loại task (Xử lý văn bản, Quản lý tài nguyên, Task thường). Chỉ tính task mà user được phép xem. Donut hiển thị ba aggregate status của phạm vi filter hiện hành; tổng ở tâm là số task trong phạm vi. Số lượng task nhiều assignee vẫn đếm một lần.

Các bộ lọc đa chọn dùng OR giữa nhiều lựa chọn trong cùng một nhóm filter, và AND giữa các nhóm filter khác nhau. Chọn/bỏ/chọn tất cả cập nhật đồng thời tab, donut, Kanban và Table; tab chỉ lọc theo aggregate status. Tìm kiếm task so khớp title, mã, ngày bắt đầu và ngày kết thúc. Bản Table của admin dùng một danh sách; User thấy các nhóm “Nhiệm vụ cá nhân”, “Được giao cho tôi” và “Công việc cùng nhóm” trong phạm vi được phép xem.

### 3.4 Chi tiết, bình luận, nhật ký và nhập phụ lục

- Task mở drawer chi tiết với thông tin loại, workflow status, nhóm quản lý, assignee, lịch, người tạo; task resource có thêm thông tin hệ thống, Công văn đăng ký, Văn bản cấp tài nguyên và phụ lục; task xử lý văn bản hiển thị loại/số/trích yếu. Custom table, file và custom fields hiện có được hiển thị.
- Drawer có danh sách revision, bản hiện tại và bản lịch sử chỉ đọc. Nhật ký ghi actor, thời gian, hành động và các trường cũ/mới theo thao tác đã được model ghi revision; đây không phải audit log máy chủ và không bảo đảm mọi thay đổi có revision.
- Người có quyền sửa task có thể thêm bình luận; bình luận được lưu cùng task và tạo revision. Admin hoặc creator có thể lưu trữ task; lịch sử được giữ. Đóng modal/drawer bằng X, backdrop hoặc Esc không lưu form đang sửa.
- Task editor cho phép thêm/xóa cột, hàng trong custom table và quản lý tệp. Luồng “Nhập phụ lục tài nguyên” trong task yêu cầu nhập đơn vị/cơ quan và chọn Công văn trước; đọc DOCX/XLSX, xem/chỉnh preview, chỉ thêm vào draft sau khi xác nhận, rồi dữ liệu chỉ được ghi cùng lần lưu task. Các snapshot không khớp cặp đơn vị/cơ quan hoặc Công văn đã chọn bị bỏ qua.
- Không có nút xuất danh sách task trong view Quản lý công việc hiện tại. Export XLSX hiện có ở bảng Tài nguyên cấp phát theo công văn; nó dùng tập resource đang lọc và thư viện nạp CDN.

### 3.5 Mã task và chuyển nhóm

Task xử lý văn bản dùng tiền tố theo nhóm (ví dụ `Task-HT-01`, `Task-HPCAI-01`, `Task-HTM-01`); task thường dùng `Task-DAILY-01`. Mã là nhãn tra cứu, ID nội bộ không đổi khi mã được cấp lại.

Nhóm khởi tạo: Hạ tầng (HT), Mạng/Hạ tầng mạng (HTM), Điện nước (DN), Máy chủ (MC), HPC-AI đề án (HPCAI), Quản lý văn bản (QLVB). Hạ tầng và Mạng là hai nhóm riêng.

Khi chuyển assignee duy nhất sang nhóm khác, task vẫn giao cho người đó, Nhóm quản lý chuyển theo nhóm mới và mã task được cấp lại theo prefix mới. Task nhiều assignee giữ mã; nhóm mới của thành viên cho phép thành viên nhóm mới nhìn thấy task theo quy tắc quyền. Task thường vẫn mang mã DAILY. Lịch sử ghi người chuyển, thành viên, nhóm cũ/mới và thời điểm; thay đổi mã ghi cùng sự kiện liên quan.

## 4. Danh mục văn bản

Chỉ có một danh mục tên **Danh mục văn bản**, phân loại bằng chín loại: Công văn, Thông tư, Nghị định, Quyết định, Luật, Nghị quyết, Báo cáo, Văn bản cấp tài nguyên, Các loại văn bản khác. Các tab loại văn bản lọc cùng danh sách; không có danh mục Công văn độc lập và không có bảng “Khác” riêng. Bản ghi có loại, số, ngày phát hành, trích yếu, ghi chú/file nếu có. Số, ngày và trích yếu có thể để trống trong danh mục; riêng form liên kết task không bắt buộc nhập số/trích yếu.

CRUD văn bản độc lập với task. Khi task xử lý văn bản lưu, nếu loại + số khớp thì dùng bản ghi hiện có; nếu không thì tạo bản ghi trong danh mục. Không tự thêm loại “Thông tư liên tịch”.

**Hiện trạng code:** `state.documents` là danh sách chuẩn; alias `officials`/`docs` còn để tương thích dữ liệu cũ. Trùng lặp được kiểm tra theo loại + số đã chuẩn hóa. Có thể tạo bản ghi không số.

Task xử lý văn bản lưu ID văn bản chính (`documentId`); các màn hình chi tiết/danh mục tra văn bản theo ID này. Khi sửa văn bản, record catalog cùng ID được cập nhật nên các liên kết vẫn trỏ cùng bản ghi. Catalog detail tổng hợp task liên quan trực tiếp và task đi qua Resource. Catalog item chưa có revision/audit log riêng như task/resource. Nếu xóa một văn bản chưa liên kết, record bị xóa; nếu đang được Task/Resource tham chiếu, code archive để giữ ID, nhưng UI chọn/bảng chỉ hiển thị item active (xem khoảng lệch tại mục 5).

**Khoảng lệch code:** nếu Task đổi khỏi loại Xử lý văn bản, `saveTask()` không gọi lại `catalogDocumentForTask()` và hiện không xóa rõ `documentId` cũ; catalog detail có thể còn tính Task đó là liên quan. Cần xử lý/kiểm tra nếu quan hệ văn bản chính chỉ nên tồn tại trên Task Xử lý văn bản.

## 5. Quản lý tài nguyên

Mục Quản lý tài nguyên mở mặc định tab **Cấp phát theo công văn**. Tab **Cấp phát thực tế** đọc và sửa cùng hàng phụ lục công văn ở bảng nguồn, lưu số thực tế riêng và hiển thị tỷ lệ Đã dùng trong ô số. Chi tiết bố cục, công thức, dữ liệu demo cũ và đồng bộ xem tại [RESOURCE_ALLOCATION_DEMO.md](RESOURCE_ALLOCATION_DEMO.md).

### Tên bảng trên giao diện

| Tab | Tên bảng | Số liệu trên biểu đồ |
| --- | --- | --- |
| Cấp phát theo công văn | **Tài nguyên cấp phát theo công văn** | Đăng ký |
| Cấp phát thực tế | **Tài nguyên cấp phát theo công văn** | Đăng ký |
| Cấp phát thực tế | **Tài nguyên thực tế đã sử dụng** | Đã sử dụng |

Quản lý tài nguyên có collection riêng, đồng thời hỗ trợ tạo task loại **Quản lý tài nguyên** trong form task hoặc bật **Tạo kèm công việc** ngay trong form tài nguyên. Ở luồng kèm task, tài nguyên và task được lưu cùng thao tác; một resource có thể liên kết nhiều task, còn một resource task liên kết đúng một resource (đơn vị/cơ quan/hệ thống). Tệp đính kèm và trường tùy chỉnh dùng chung giữa resource và các task liên kết. Mã resource task theo Nhóm quản lý.

Form tài nguyên có thông tin hệ thống, Công văn đăng ký, Văn bản cấp tài nguyên (loại văn bản dùng chung trong Danh mục văn bản), phụ lục phần cứng, tệp đính kèm và trường tùy chỉnh. Có thể tạo nhanh Văn bản cấp tài nguyên trong form; nếu cùng loại và số đã có thì liên kết bản ghi sẵn, nếu chưa có thì thêm vào Danh mục văn bản khi lưu tài nguyên.

Tài nguyên được nhận diện/gộp theo bộ Tên đơn vị + Cơ quan quản lý + Hệ thống sau chuẩn hóa. Khi lưu form mới trùng bộ này, code cập nhật/gộp vào resource hiện hữu thay vì tạo một resource trùng; giữ các liên kết/tệp/dòng phụ lục sẵn có theo logic merge. Khi tạo Quản lý tài nguyên từ form task, code dùng resourceId đang có hoặc tìm resource cùng bộ nhận diện; nếu không có thì tạo resource. Bởi vậy “tạo task loại Quản lý tài nguyên” cũng có thể tạo/cập nhật Resource kèm theo, không chỉ tạo một task độc lập.

**Các đường tạo và liên kết:**

1. **Tạo Resource riêng:** nhập thông tin hệ thống, chọn Công văn đăng ký và Văn bản cấp tài nguyên; phụ lục lưu theo ID Công văn. Khi bật “Tạo kèm công việc”, form mở thêm thông tin task; một lần Lưu tạo/cập nhật Resource và tạo task liên kết. Tắt lựa chọn chỉ lưu Resource. Lỗi ở bước lưu kèm task phục hồi snapshot state client.
2. **Tạo Task Quản lý tài nguyên:** nhập title/status/nhóm/assignee/lịch cùng thông tin Resource, chọn các Công văn và Văn bản cấp tài nguyên; lưu Task rồi tạo/cập nhật Resource, nối `task.resourceId` ↔ `resource.taskIds`. Phụ lục theo Công văn được merge vào Resource tương ứng.
3. **Quản lý liên kết hiện có:** cột “Công việc (Task)” cho phép chọn/bỏ nhiều task loại Quản lý tài nguyên cho Resource; task chỉ thuộc một Resource tại một thời điểm. Cột “Công văn đăng ký” và “Văn bản cấp tài nguyên” mở picker riêng; các liên kết chỉ thay đổi khi lưu.
4. **Đồng bộ dữ liệu dùng chung:** Resource là nguồn hiển thị thông tin hệ thống, tài liệu liên kết, phụ lục, attachments và custom fields. Khi lưu resource, attachments/custom fields/resource snapshot được đồng bộ cho task Quản lý tài nguyên liên kết và có revision nếu thay đổi. Task status, assignee, lịch, title, description và bảng custom của từng task vẫn là dữ liệu task riêng.

`Công văn đăng ký` và `Văn bản cấp tài nguyên` luôn là hai tập ID khác nhau. Chỉ Công văn đăng ký cấp các nhóm cột appendix trong bảng; Văn bản cấp tài nguyên chỉ hiển thị ở cột liên kết riêng. Resource attachments cũng tách khỏi file đính kèm của bản ghi Document; không tự coi file của văn bản là file của resource.

Bảng tổng hợp gộp theo Tên đơn vị → Cơ quan quản lý → Hệ thống và có các cột liên kết Công văn đăng ký, Văn bản cấp tài nguyên, Công việc (Task). Mỗi Công văn đăng ký trong danh mục có nhóm cột con riêng, nhóm cha mang số văn bản và cột con chỉ mang tên trường; bộ lọc Văn bản giới hạn resource và các nhóm đang hiển thị. Công văn 952 và 4651 giữ schema đặc thù hiện có. Các công văn khác tự nhận schema mặc định `vGPU`, `RAM (GB)`, `Disk / Block (TB)`, `Disk / File Storage (TB)`, `Disk / Object (TB)`, `License`; schema cũ/column data nếu có được hợp nhất và giữ sau các cột mặc định. Header `colspan`, ô dữ liệu, chi tiết và Excel dùng cùng schema; xóa cột có xác nhận và xóa giá trị của cột đó khỏi các hàng thuộc đúng công văn. Người dùng chỉ thấy/xóa điều khiển schema nếu có quyền sửa mọi resource đang liên kết với công văn đó; admin luôn có quyền. Các cột định danh/thao tác cố định không xóa được. Không tạo “phụ lục riêng” tách ngoài nhóm Công văn.

#### Tự tạo nhóm cột khi có Công văn mới

Mỗi lần render workspace tài nguyên, code lấy **toàn bộ văn bản đang hoạt động có loại Công văn** làm danh sách nhóm header. Vì vậy Công văn mới được tạo từ Danh mục văn bản hoặc tự sinh khi lưu task Xử lý văn bản sẽ được thêm nhóm vào bảng ở lần render/khi mở lại màn tài nguyên. Nếu Công văn không phải 952/4651 và chưa có schema tùy chỉnh, sáu cột mặc định được tính từ schema helper; đây là schema mặc định phía client, không phải một Resource hay phụ lục đã được tạo. 952/4651 lấy schema đặc thù; schema đã lưu và tên cột đã có trên phụ lục được hợp nhất để giữ dữ liệu.

Tạo Công văn **không** tự tạo dòng tài nguyên, không tự đăng ký Công văn cho các resource cũ/mới và không tự điền số liệu. Ô nhóm đó hiển thị rỗng/“—” cho resource chưa có ID Công văn trong `registeredDocumentIds`; sau khi chọn Công văn cho resource và nhập phụ lục, giá trị mới được lưu dưới đúng ID Công văn. Tạo nhanh “Văn bản cấp tài nguyên” trong form resource chỉ thêm/liên kết loại văn bản cấp tài nguyên, không tạo nhóm cột appendix.

Thao tác bảng gồm thêm cột chung (chọn một Công văn đăng ký), cột riêng, hàng chung (chọn đơn vị/cơ quan/hệ thống) và hàng riêng. Bộ lọc gồm tìm đơn vị/cơ quan/hệ thống, văn bản liên kết và phạm vi “Được giao cho tôi / Tất cả”. Export Excel phản ánh tập dữ liệu đang lọc, merge đơn vị/cơ quan/hệ thống và toàn bộ nhóm cột theo văn bản. Không được giả danh file XLSX bằng CSV/HTML; nếu thư viện XLSX không tải được thì báo yêu cầu tải lại trang.

Hàng phụ lục chung được dùng chung theo số dòng của các Công văn đã chọn; hàng phụ lục riêng lưu theo đúng Công văn đăng ký và có thể nhập các giá trị định danh riêng. Cột riêng nằm ngoài các nhóm Công văn. Render bảng, chỉnh sửa ô và export đọc schema/các hàng chung-riêng từ cùng state resource; khi xuất, code dựng XLSX với các dòng phụ lục chung và riêng, các nhóm/cột con và merge ô định danh. Nút mắt ở cột Thao tác là đường mở chi tiết; click vào phần còn lại của hàng không mở drawer. Hover chỉ nhấn hàng đang trỏ chuột.

### Hiện trạng và khoảng lệch tài nguyên

- V7 lưu resource records riêng và hỗ trợ liên kết resource/task; quyền sửa resource xét admin, người tạo resource, hoặc người tạo/được giao ít nhất một task liên kết.
- Bộ lọc “Được giao cho tôi” lọc resource có task liên kết đang giao cho user hiện tại.
- API xuất XLSX theo các bộ lọc và quyền đang áp dụng. Workbook có tiêu đề hai tầng, nhóm cột theo Công văn, gộp các ô định danh và liên kết theo hàng, giữ riêng từng dòng phụ lục chung/riêng. Integration kiểm tra cấu trúc và giá trị ô bằng ExcelJS.
- Schema mặc định và schema theo Công văn được lưu trong MySQL. SPA dựng bảng từ dữ liệu trả về và dùng API có kiểm tra quyền, phiên bản tài nguyên và phiên bản schema khi thay đổi cấu trúc cột.
- Cột riêng của bảng hiện được lưu trên các tài nguyên người dùng có quyền chỉnh sửa. Thao tác này cần ít nhất một tài nguyên phù hợp để có nơi lưu cấu trúc.
- Khi một văn bản đang được Resource/Task tham chiếu bị xóa, code lưu trữ thay vì hard-delete để giữ ID liên kết. Tuy vậy, bảng tài nguyên và bộ chọn chỉ lấy văn bản active; Công văn lưu trữ vì thế không còn nhóm appendix trong bảng/export dù liên kết và dữ liệu phụ lục vẫn còn trong state. Cần xác nhận có nên tiếp tục hiển thị nhóm archived/read-only để tránh dữ liệu bị khuất.

## 6. Lịch sử và liên kết Resource–Task

Resource là bản ghi độc lập, không phải projection từ task. Mỗi resource lưu revision có actor, thời điểm, thao tác, trường thay đổi và snapshot dữ liệu. Task resource lưu `resourceId`/`resourceData`; resource lưu `taskIds`. Màn chi tiết resource ghép lịch sử resource và revisions của các task liên kết thành timeline, cho phép mở chi tiết task. Khi cập nhật resource, thông tin resource, file và custom fields được đồng bộ sang task loại Quản lý tài nguyên liên kết và ghi revision task nếu nội dung dùng chung thay đổi. Khi bỏ liên kết/xóa resource, task được giữ lại; liên kết bị gỡ và task có revision ghi nhận việc đó.

Trong chế độ API, khi tạo mới hoặc cập nhật resource với tùy chọn “Tạo kèm công việc”, MySQL lưu thay đổi resource, task mới, các liên kết và lịch sử trong cùng một transaction. Nếu khởi tạo task thất bại, transaction rollback. Khi sửa resource và tạo thêm task, các task đã liên kết tiếp tục được giữ theo lựa chọn hiện tại của form.

## 7. Cây sơ đồ tổ

Graph thể hiện Lãnh đạo phòng → Tổ trưởng → nhánh nhóm chuyên môn; mỗi nhánh có Tổ phó/người phụ trách và thành viên. Nhóm hiển thị trong graph với khung và nhãn riêng. Nhân sự chưa thuộc nhóm hiển thị chung trong card chưa phân nhóm, có thể kéo sang nhóm. Kéo thả/chọn nhóm cập nhật nhóm hiện tại của Person. Nhóm CRUD và thành viên/loại nhân sự (cán bộ, tạm tuyển, hợp đồng) được quản lý theo quyền. Cấu trúc graph theo nhóm là quyết định mới nhất; nhánh chỉ theo chức vụ là nội dung cũ đã thay thế.

Chuyển nhóm không gỡ assignee khỏi task hiện có. Quy tắc mã, Nhóm quản lý task và lịch sử liên quan ở mục 3.4.

## 8. Kiến thức tổ

Danh sách bài kiến thức có cấp ban hành (Trung ương/Địa phương), cơ quan ban hành, loại văn bản, tiêu đề/nội dung, ngày và file đính kèm nếu có. Có filter theo cấp, cơ quan và loại; CRUD và xem chi tiết. Cơ quan/loại là metadata nội dung, không tự tạo văn bản trong danh mục văn bản trừ khi người dùng thao tác riêng ở danh mục.

Form hiện có số ký hiệu, loại văn bản, cấp, cơ quan, ngày ban hành, ngày hiệu lực, trích yếu và ghi chú/nguồn. Detail có các vùng thuộc tính, toàn văn, văn bản liên quan và tệp. Hành vi CRUD không được giới hạn rõ theo admin/user trong UI hiện tại; xem mục “Điểm cần xác nhận” dưới đây và không suy diễn đây là quyền đã chốt.

### Lưu trữ link

- Mục **Lưu trữ link** nằm trong **Chuyên môn tổ**. Màn **Danh sách link ứng dụng** có bộ tìm theo tiêu đề, URL hoặc mô tả. Bảng hiển thị STT, tiêu đề, URL, mô tả và thao tác, mặc định link mới trước. URL mở tab trình duyệt mới.
- Drawer bên phải dùng cho thêm và sửa. Tiêu đề và URL bắt buộc. Mô tả tùy chọn. Chấp nhận HTTP(S), gồm địa chỉ nội bộ; tự thêm HTTPS nếu thiếu giao thức. URL chuẩn hóa bị trùng trong danh sách đang hoạt động thì báo lỗi. Xóa có xác nhận và đánh dấu lưu trữ.
- Tài khoản hoạt động hoàn thành đổi mật khẩu xem và thêm link. Người tạo sửa/xóa link của mình, admin quản lý mọi link. API kiểm quyền và version trong transaction.
- Link hoạt động lưu ở MySQL và cập nhật qua Socket.IO sau commit. Drawer giữ nội dung nhập và báo xung đột khi bản ghi đã thay đổi. `c12-shared-links-v1` chỉ dùng để tra cứu ở hồ sơ trình duyệt cũ. Không tự nhập hoặc xóa khóa.
- Chưa có màn hình khôi phục link đã xóa.

## 9. Nhân sự và tài khoản

Person và User là hai đối tượng riêng có thể liên kết. Admin quản lý hồ sơ, tài khoản, duyệt đăng ký và nhóm. Cây dùng hồ sơ Person; task assignment cần tài khoản phù hợp để đăng nhập. Chức vụ hiển thị không tạo quyền ngoài role admin/user.

Hồ sơ Person lưu tên, chức vụ, cấp graph, loại nhân sự (cán bộ/tạm tuyển/hợp đồng), nhóm chuyên môn, email, điện thoại và ghi chú. Xóa Person giữ User và gỡ liên kết `personId`. Tài khoản admin tạo có trạng thái approved; yêu cầu đăng ký công khai tạo tài khoản pending. User tạo từ hồ sơ/duyệt đăng ký không đồng nghĩa có mật khẩu.

## 10. Thông báo, lịch sử và tìm kiếm

Task mới: thông báo admin, assignee và actor, khử trùng người nhận. Thêm assignee: thông báo người mới. Người cùng nhóm chỉ xem không nhận thông báo giao việc. Có tab Tất cả/Chưa đọc, đánh dấu đọc; click mở chi tiết task và phải kiểm tra quyền.

Tìm kiếm toàn cục và tìm kiếm từng màn phải chỉ trả kết quả user được phép xem. Task revisions/lịch sử trạng thái, bình luận và chỉnh sửa nằm trong chi tiết task.

**Hiện trạng giao diện:** phím `/` đưa focus vào tìm kiếm toàn cục khi focus không ở input/textarea/select. Kết quả workspace search hiện tìm task theo title, mã, mô tả và aliases, có lọc quyền qua `visibleTasks()`; nó không phải tìm kiếm hợp nhất toàn bộ entity. Một implementation cũ trong `app-shell.js` từng tìm resource/catalog/person/knowledge, nhưng view override hiện hành dùng `workspaceSearch()` nên không được xem các loại đó là kết quả tìm kiếm toàn cục đang hoạt động.

Thông báo hiện chỉ được tạo từ luồng task create/assignment; không có bằng chứng mọi cập nhật resource/document/knowledge đều sinh notification. Drawer cho lọc tất cả/chưa đọc, đánh dấu từng mục hoặc tất cả đã đọc; click thông báo đánh dấu đã đọc và mở task tương ứng nếu task còn tồn tại/quyền cho phép.

## 11. Trang chính và thống kê

Trang chính hiển thị thông tin tổ (tên tổ, quân số từ nhân sự, số nhóm và người phụ trách), phiên bản Cloud Console 1.0, số task theo dõi và task trễ; có quick access và văn bản gần đây.

Trang chính tính summary task trong phạm vi được xem; các nút truy cập nhanh điều hướng tới task, resource, catalog, graph, knowledge và stats. Số quân số tính theo toàn bộ `state.people`, số nhóm theo nhóm chưa archive; tên tổ/phiên bản là nội dung tĩnh trong view.

Thống kê task tính summary theo task user được xem và áp dụng bộ lọc task đang có. Card “Tổng công việc” mở màn task với tab tổng. Theo nhóm quản lý là accordion có số task/hoàn thành/chậm muộn và bảng chi tiết. Calendar và Activity lấy dữ liệu qua API theo quyền. Xem quy tắc Calendar và Activity bên dưới.

## 12. Quyền

Ma trận chi tiết tại [PERMISSIONS.md](PERMISSIONS.md). Quy tắc cốt lõi: admin xem/sửa toàn cục; người tạo/assignee xem task; user thuộc nhóm quản lý hoặc nhóm assignee có thể xem task nhưng chỉ xem. User chỉ được chỉnh sửa các trường task theo vai trò đã nêu; admin hoặc người tạo được đổi due date. Nhóm chỉ lọc picker, không assign tự động.

**Hiện trạng:** API xác thực JWT và áp dụng quyền phía server theo account/domain data; frontend cũng có các kiểm tra hiển thị nhưng không phải ranh giới bảo mật. Cấu hình chi tiết hiện hành và giới hạn theo endpoint được ghi trong [PERMISSIONS.md](PERMISSIONS.md), [API_CONTRACT.md](API_CONTRACT.md) và bug log.

**Quy tắc đã chốt:** mọi quyền trên API phải được server kiểm tra từ JWT và dữ liệu DB; không nhận role/actor từ payload để ủy quyền. Catalog/Knowledge ghi chỉ dành admin. Dùng archive/deactivate thay xóa vật lý; giữ nguyên mọi quan hệ nghiệp vụ, lịch sử và FK. Archived record mặc định không dùng cho liên kết mới nhưng vẫn xem được trong lịch sử/chi tiết; admin có thể khôi phục. Backend đã có một phần các quy tắc này; endpoint coverage chưa được xem là đầy đủ cho tới khi hoàn tất OpenAPI/permission matrix và nghiệm thu, xem [API_CONTRACT.md](API_CONTRACT.md) và [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## 13. Dữ liệu, migrations và giới hạn

Phiên đăng nhập hết hạn cố định sau 120 phút, cảnh báo trước 5 phút. Hết hạn hoặc đăng xuất đưa các tab của phiên về đăng nhập, dọn dữ liệu phiên C12 trong trình duyệt và giữ theme/màu chữ. Dữ liệu đã lưu qua API/MySQL giữ nguyên. Nếu trình duyệt đóng khi hết hạn, lần mở tiếp theo dọn dữ liệu còn lại.

**Lịch sử prototype local:** `c12-workspace-v7`, `c12-local-session`, `demo-workspace.js`, `seedTaskDemo()` và `migrateResourceColumnsV7()` thuộc luồng demo cũ; không mô tả chúng là nguồn workspace/session của source hiện tại. Theme/palette vẫn lưu cục bộ. **Source full-stack hiện tại:** MySQL migration/bootstrap, JWT và Socket.IO đã có; DB bootstrap không seed mock business rows. Frontend không import workspace localStorage cũ. XLSX/Mammoth có phụ thuộc thư viện; thiếu thư viện phải được báo rõ. Một số luồng frontend legacy vẫn đi qua save adapter, và các hạn chế kiểm thử/API còn mở được theo dõi tại [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) và [bug-log.md](bug-log.md).

**Rủi ro dữ liệu legacy:** augmentation `seedTaskDemo()` từng thay fixture trong workspace local demo; Migration V7 từng chuẩn hóa và điều chỉnh bộ resource demo theo điều kiện nhận diện. Đây là rủi ro của prototype local khi mở dữ liệu cũ, không phải startup hiện tại của MySQL. Không nhập workspace local cũ vào DB tự động. Migration SQL hiện tại là append-only/versioned theo backend rules; không giả định mọi migration có rollback tự động.

Không dùng các key workspace/session local legacy làm nguồn dữ liệu; không tự xóa key ngoài phạm vi ứng dụng. Tùy chọn giao diện local hiện có gồm LIGHT/DARK, palette chữ và theme. Các key prototype cũ như `c12-workspace-v7`/`c12-local-session` có thể còn trong trình duyệt nhưng frontend API hiện tại không import chúng. Reset seed UI chỉ thuộc prototype, không phải thao tác database.

### Điểm cần xác nhận khi thay đổi nghiệp vụ

- Quyền CRUD của User thường với Danh mục văn bản và Kiến thức tổ chưa được chốt thành ma trận rõ. Code UI hiện cho thao tác thêm/sửa/xóa ở một số luồng mà không kiểm tra `admin()` đồng nhất. Tài liệu ghi nhận hành vi này, không khẳng định đó là chuẩn phân quyền cuối.
- Ô mật khẩu/“Ghi nhớ đăng nhập” trên trang đăng nhập chưa có hành vi xác thực/lưu tương ứng; cần quyết định nếu muốn chuyển prototype thành đăng nhập thực.
- Tìm kiếm toàn cục hiện hành chỉ tìm task; các entity khác có tìm kiếm riêng theo màn. Nếu yêu cầu tìm kiếm hợp nhất, cần chốt loại entity và quyền hiển thị.
- Trong giai đoạn chuyển đổi, xác thực và dữ liệu cục bộ chưa được thay bằng server cho đến khi Phase 2/5 hoàn tất; xem [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) để biết trạng thái thực.

## Calendar, Activity và lịch sử Task/Tài nguyên

- Widget hiển thị tối đa 5 mốc mới nhất trong ngày đã chọn. Mở Thống kê chọn hôm nay theo Asia/Ho_Chi_Minh. Ngày Activity là ngày giao dịch lưu thành công. Đổi tháng chỉ đổi tháng hiển thị. Bấm lại ngày đang chọn vẫn giữ bộ lọc.
- View All mở drawer bên phải theo ngày đang chọn, có Tất cả ngày, tải thêm, mới nhất trước. Tìm theo người thao tác, mã/tên task, đơn vị, hệ thống và tiêu đề hoạt động.
- Activity và lịch sử chi tiết dùng chung tiêu đề theo các mẫu dưới đây. Subtitle dùng tên người thực hiện tại thời điểm thao tác và thời gian theo dạng «Nguyễn Văn A · 02/12/2026 | 14:05».

| Thao tác | Task | Tài nguyên |
|---|---|---|
| Tạo | Thêm mới công việc - Mã task | Thêm mới tài nguyên - Tên đơn vị - Tên hệ thống |
| Sửa | Cập nhật Task - Mã task - Trường thay đổi | Cập nhật tài nguyên - Tên đơn vị - Tên hệ thống - Trường thay đổi |
| Xóa | Xóa Task - Mã task | Xóa tài nguyên - Tên đơn vị - Tên hệ thống |

- Mỗi lần lưu tạo một mục cho mỗi bản ghi thực sự thay đổi. Tạo tài nguyên kèm task sinh hai mục. Tiêu đề dài hiện hai trường đầu và +N trường, lịch sử liệt kê đầy đủ.
- Bao phủ sửa ô, thêm/xóa hàng hoặc cột, liên kết task/công văn, tệp, trường tùy chỉnh và cả hai tab cấp phát. Giá trị còn lại tự tính thuộc cùng mốc sửa nguồn. Thay đổi cột nhiều hệ thống tạo một mục tổng hợp theo công văn/phạm vi bảng.
- Admin xem toàn bộ. Với bản ghi hiện hữu, quyền xem hiện tại chi phối danh sách, tìm kiếm, số đếm và chi tiết. Với bản ghi đã xóa, dùng phạm vi quyền tại thời điểm xóa. Mục tổng hợp chỉ tiết lộ dữ liệu trong phạm vi được xem.
- Bấm hoạt động mở drawer chi tiết hiện tại. Bản ghi đã xóa hiển thị snapshot chỉ đọc và nhãn Đã xóa. Quay lại khôi phục ngày, từ khóa và vị trí cuộn.
- Mốc cũ được đưa vào khi xác định được đối tượng và quyền. Thiếu thông tin trường thì hiện “Chi tiết trường cập nhật chưa được lưu”. Socket.IO cập nhật widget và drawer sau commit theo ngày, bộ lọc và quyền, bảo toàn draft và vị trí đang đọc.


## Tệp đính kèm và MinIO

- Tệp nghiệp vụ tải qua ứng dụng, giữ tên gốc và liên kết với Task, Tài nguyên, Văn bản hoặc Kiến thức theo luồng tương ứng. Giới hạn mỗi tệp là 60 MB (60.000.000 byte). Áp chính sách định dạng và quyền ở API.
- Máy hiện tại ghi tệp mới vào bucket riêng tư c12-attachments trên MinIO AIStor ngoài Docker. MySQL giữ metadata, SHA-256, nơi lưu và liên kết. Ứng dụng dùng ID tệp để tải xuống, giữ nguyên liên kết khi chuyển kho. Các bản ghi filesystem còn được đọc từ volume cũ theo provider.
- Lưu trữ tệp bằng archive ẩn tệp khỏi luồng đọc thông thường. Admin có thể khôi phục. Bytes vẫn được giữ trong kho trong cả hai thao tác.
- Người dùng tải tệp qua ứng dụng theo quyền. Quản trị kho và phục hồi theo [DEPLOYMENT](DEPLOYMENT.md#vận-hành-minio-sau-cutover).

## Tài nguyên nguồn và tổng hợp cấp phát

Hiện trạng đã nghiệm thu Phase 4 trên QA. Card Tài nguyên nguồn hiển thị trong tab Cấp phát theo công văn. Hạn mức ghi qua API vào MySQL. Biểu đồ và drawer lấy số liệu từ API tổng hợp/chi tiết theo bộ lọc của bảng. Sự kiện Socket.IO cập nhật các số liệu theo phạm vi lọc và giữ nội dung form đang nhập. Khi cấu hình bị cập nhật đồng thời, giao diện hiển thị dữ liệu máy chủ và yêu cầu người dùng xác nhận trước khi áp dụng lại bản nháp.

- Tài nguyên nguồn là hạn mức chung theo loại. Mọi người dùng đã đăng nhập có thể cập nhật trong drawer Settings. Các loại gồm vCPU, RAM (GB), GPU (GB), Block Storage SSD/HDD, File Storage SSD/HDD và Object Storage. Storage dùng TB. vCPU và GPU (GB) là hai trường riêng.
- Từ Phase 2, sau lần lưu cấu hình đầu tiên, công văn mới tạo cột theo loại đang tick và tự thêm License. Giữ các cột công văn đã tồn tại. Bỏ tick giữ số nguồn để có thể bật lại. Header con theo cấu trúc số công văn → Disk (TB) → Block Storage, File Storage, Object Storage. Block và File chia SSD/HDD.
### Nguồn số liệu và tên hiển thị

| Chỉ số trên biểu đồ | Bảng nguồn | Tab |
| --- | --- | --- |
| Đăng ký | Tài nguyên cấp phát theo công văn | Cấp phát theo công văn |
| Đăng ký | Tài nguyên cấp phát theo công văn | Cấp phát thực tế |
| Đã sử dụng | Tài nguyên thực tế đã sử dụng | Cấp phát thực tế |

Hai bảng Đăng ký là hai cách xem và sửa cùng dữ liệu phụ lục công văn. Một ô đăng ký được nhận diện theo tài nguyên, công văn, ID hàng nguồn và loại tài nguyên. Tổng hợp tính mỗi ô một lần. Số Đã sử dụng lưu riêng và đối chiếu theo cùng định danh. Các tên bảng trên giao diện được giữ để dễ tìm.

- Trong phạm vi công văn được chọn, cộng đăng ký và thực tế theo từng loại. Còn lại theo công văn bằng tổng đăng ký trừ tổng thực tế. Còn lại tại nguồn bằng nguồn chung trừ tổng thực tế của phạm vi lọc. Khi chọn Tất cả, dùng tổng thực tế của tất cả công văn thuộc phạm vi. Tạo tài nguyên cập nhật tổng đăng ký, số đã dùng thay đổi khi ghi thực tế.
- Mỗi card dùng tên loại làm tiêu đề và huy hiệu Tổng dưới tiêu đề, lấy từ cấu hình Tài nguyên nguồn. Donut có hai lát Đã sử dụng và Còn lại tại nguồn. Legend gồm Đăng ký, Đã sử dụng, Còn lại theo công văn, Còn lại tại nguồn. Ba dòng đầu mở chi tiết theo công văn và đơn vị. Dòng Còn lại tại nguồn chỉ hiển thị tổng. Khi vượt nguồn, vòng hiển thị đầy và số còn lại hiện âm. Nguồn thiếu hiện Chưa khai báo.
- Số thực tế dùng để tính Đã sử dụng là dữ liệu của bảng **Tài nguyên thực tế đã sử dụng** trong tab **Cấp phát thực tế**. Card Tài nguyên nguồn nằm ở tab Cấp phát theo công văn. Ô số ở bảng Tài nguyên thực tế đã sử dụng hiển thị Đã dùng theo tỷ lệ thực tế / đăng ký cùng hàng và cột, định dạng 52,04%. Xanh dưới 90%, đỏ từ 90%, cho phép vượt 100%. Thiếu số hoặc mẫu số bằng 0 hiện dấu gạch, báo vượt khi mẫu số 0 và đã cấp. Ô chữ không tính tỷ lệ. Dữ liệu chữ của bảng còn lại cũ được giữ.
- Cột cũ vẫn hiển thị theo công văn tương ứng. Chỉ cộng vào loại chuẩn khi xác định được đơn vị và loại. Cột Disk cũ chưa phân loại và vGPU cũ giữ nguyên dữ liệu, chờ ánh xạ rõ ràng.

- Tab Cấp phát theo công văn có bốn hàng theo thứ tự. Tiêu đề và nút Tạo tài nguyên, thanh lọc, card Tài nguyên nguồn và bảng Tài nguyên cấp phát theo công văn. Tìm theo đơn vị, cơ quan hoặc hệ thống và lọc theo Văn bản, Phạm vi. Bảng, biểu đồ và drawer chi tiết dùng chung tập dữ liệu đã lọc.
- Tài nguyên cấp phát theo công văn nằm trong một bảng. Giữ các cột định danh và liên kết, gom theo đơn vị → cơ quan → hệ thống, đặt nhóm cột công văn cạnh nhau. Lọc công văn chỉ giữ nhóm cột được chọn và dữ liệu tương ứng. Giữ Phóng to, Thêm cột và Thêm hàng. Công văn được tạo ở Danh mục văn bản.
- Khi lưu thành công một chỉnh sửa ở bất kỳ bảng nào trong ba bảng trên, tính lại biểu đồ và drawer trong phạm vi lọc hiện tại. Sửa Đăng ký ở một bảng phải phản ánh sang bảng Đăng ký còn lại, đồng thời đổi Đăng ký và Còn lại theo công văn. Sửa Đã sử dụng phải cập nhật Đã sử dụng, Còn lại theo công văn, Còn lại tại nguồn và lát donut. Còn lại tại nguồn vẫn bằng Tổng nguồn trừ Đã sử dụng, vì vậy giữ nguyên giá trị khi chỉ sửa Đăng ký. Sau khi nhận sự kiện thay đổi từ phiên khác, tải lại dữ liệu theo quyền để áp cùng quy tắc. Số âm được giữ khi vượt hạn mức. Định dạng vi-VN dùng dấu chấm phân cách hàng nghìn và dấu phẩy thập phân. Ví dụ RAM đăng ký 1.090 GB, thực tế 675,096 GB và nguồn 1.200 GB thì còn lại theo công văn 414,904 GB và còn lại tại nguồn 524,904 GB.

Xem [kế hoạch cập nhật tài nguyên nguồn](implementation_update_main_resource_plan.md).
