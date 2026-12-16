import { sourceTypes } from './modules/resources/source-configuration.js';

const pathId = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const errorResponse = { $ref: '#/components/responses/Error' };

export const openapi = {
  openapi: '3.0.3',
  info: { title: 'C12 Internal App API', version: '1.0.0', description: 'API nội bộ; thao tác ghi lưu MySQL trước khi outbox relay phát sự kiện realtime.' },
  servers: [{ url: '/api/v1' }],
  tags: [
    { name: 'Auth' }, { name: 'Users' }, { name: 'Organization' }, { name: 'Documents' },
    { name: 'Tasks' }, { name: 'Resources' }, { name: 'Knowledge' }, { name: 'Files' }, { name: 'Notifications' }
  ],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      ApiError: { type: 'object', required: ['error'], properties: { error: { type: 'object', required: ['code', 'message', 'scope', 'requestId'], properties: { code: { type: 'string' }, message: { type: 'string' }, scope: { type: 'string', enum: ['Backend', 'Database'] }, details: { type: 'array', items: { type: 'object' } }, requestId: { type: 'string' } } } } },
      Page: { type: 'object', properties: { limit: { type: 'integer' }, offset: { type: 'integer' }, total: { type: 'integer' } } },
      DocumentType: { type: 'string', enum: ['Công văn', 'Thông tư', 'Nghị định', 'Quyết định', 'Luật', 'Nghị quyết', 'Báo cáo', 'Văn bản cấp tài nguyên', 'Các loại văn bản khác'] },
      AggregateStatus: { type: 'string', enum: ['all', 'processing', 'done', 'late'], description: 'Đã hoàn thành được ưu tiên; quá hạn chưa hoàn thành là Chậm muộn; các task còn lại là Đang xử lý.' }
    },
    responses: { Error: { description: 'Lỗi API chuẩn', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } } }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/auth/login': { post: { tags: ['Auth'], security: [], summary: 'Đăng nhập bằng username/email', requestBody: jsonBody({ type: 'object', required: ['identifier', 'password'], properties: { identifier: { type: 'string' }, password: { type: 'string', format: 'password' } } }), responses: { 200: { description: 'Access token và CSRF; refresh nằm trong cookie HttpOnly' }, 401: { $ref: '#/components/responses/Error' }, 429: { $ref: '#/components/responses/Error' } } } },
    '/auth/refresh': { post: { tags: ['Auth'], security: [], summary: 'Rotate refresh cookie, cần CSRF token', responses: { 200: { description: 'Phiên mới' }, 401: { $ref: '#/components/responses/Error' } } } },
    '/auth/logout': { post: { tags: ['Auth'], security: [], summary: 'Thu hồi refresh token', responses: { 200: { description: 'Đã đăng xuất' } } } },
    '/auth/me': { get: { tags: ['Auth'], summary: 'Tài khoản hiện tại', responses: { 200: { description: 'User, role, Person và cờ đổi mật khẩu' } } } },
    '/auth/password': { put: { tags: ['Auth'], summary: 'Đổi mật khẩu', responses: { 200: { description: 'Đổi mật khẩu thành công' }, 422: { $ref: '#/components/responses/Error' } } } },
    '/organization/groups': { get: { tags: ['Organization'], summary: 'Danh sách nhóm', responses: { 200: { description: 'Nhóm hoạt động và quân số' } } }, post: { tags: ['Organization'], summary: 'Tạo nhóm (admin)', responses: { 201: { description: 'Nhóm mới' }, 403: { $ref: '#/components/responses/Error' } } } },
    '/organization/people': { get: { tags: ['Organization'], summary: 'Danh sách/tìm nhân sự', parameters: [queryParam('q', 'Từ khóa')], responses: { 200: { description: 'Danh sách Person với nhóm hiện tại' } } }, post: { tags: ['Organization'], summary: 'Tạo Person (admin)', responses: { 201: { description: 'Person mới' } } } },
    '/organization/people/{id}/group': { post: { tags: ['Organization'], summary: 'Chuyển Person sang một nhóm hoặc bỏ nhóm; lưu membership lịch sử', parameters: [pathId], responses: { 200: { description: 'Membership đã cập nhật' }, 409: { $ref: '#/components/responses/Error' } } } },
    '/documents': { get: { tags: ['Documents'], summary: 'Lọc danh mục văn bản', parameters: [queryParam('q', 'Số/trích yếu'), queryParam('type', 'Loại văn bản')], responses: { 200: { description: 'Danh sách văn bản phân trang' } } }, post: { tags: ['Documents'], summary: 'Tạo văn bản (admin); Công văn tự có schema appendix mặc định', responses: { 201: { description: 'Văn bản mới' }, 409: { $ref: '#/components/responses/Error' } } } },
    '/documents/{id}': { get: { tags: ['Documents'], summary: 'Chi tiết văn bản và quan hệ', parameters: [pathId], responses: { 200: { description: 'Văn bản, task và resource liên quan' } } }, patch: { tags: ['Documents'], summary: 'Cập nhật văn bản với optimistic version', parameters: [pathId], responses: { 200: { description: 'Đã cập nhật' }, 409: { $ref: '#/components/responses/Error' } } } },
    '/documents/{id}/archive': { post: { tags: ['Documents'], summary: 'Lưu trữ văn bản, giữ nguyên links', parameters: [pathId], responses: { 200: { description: 'Đã lưu trữ' } } } },
    '/documents/{id}/restore': { post: { tags: ['Documents'], summary: 'Khôi phục văn bản (admin)', parameters: [pathId], responses: { 200: { description: 'Đã khôi phục' } } } },
    '/tasks': { get: { tags: ['Tasks'], summary: 'Task caller được phép xem; bộ lọc phụ và aggregate status', parameters: [queryParam('q', 'Title, mã task, ngày'), queryParam('aggregateStatus', 'all/processing/done/late'), queryParam('managementGroupId', 'UUID nhóm'), queryParam('documentId', 'UUID văn bản'), queryParam('taskType', 'document/resource/daily'), queryParam('startFrom', 'Ngày bắt đầu từ'), queryParam('endTo', 'Due đến ngày')], responses: { 200: { description: 'Task list và trạng thái tổng hợp' } } }, post: { tags: ['Tasks'], summary: 'Tạo task; task xử lý văn bản có thể tạo/liên kết Document trong cùng transaction', responses: { 201: { description: 'Task và các link đã commit' }, 422: { $ref: '#/components/responses/Error' } } } },
    '/tasks/summary': { get: { tags: ['Tasks'], summary: 'Số task theo trạng thái tổng hợp sau cùng filter', responses: { 200: { description: 'processing/done/late/total' } } } },
    '/tasks/group-summary': { get: { tags: ['Tasks'], summary: 'Tổng hợp task theo nhóm trong phạm vi quyền', responses: { 200: { description: 'Summary theo management group' } } } },
    '/tasks/{id}': { get: { tags: ['Tasks'], summary: 'Chi tiết task', parameters: [pathId], responses: { 200: { description: 'Task, assignee, links' } } }, patch: { tags: ['Tasks'], summary: 'Cập nhật task có kiểm tra quyền/version', parameters: [pathId], responses: { 200: { description: 'Đã cập nhật' }, 409: { $ref: '#/components/responses/Error' } } } },
    '/tasks/{id}/history': { get: { tags: ['Tasks'], summary: 'Revision và lịch sử task', parameters: [pathId], responses: { 200: { description: 'Lịch sử được lọc theo quyền' } } } },
    '/tasks/{id}/comments': { get: { tags: ['Tasks'], summary: 'Danh sách bình luận', parameters: [pathId], responses: { 200: { description: 'Bình luận' } } }, post: { tags: ['Tasks'], summary: 'Thêm bình luận', parameters: [pathId], responses: { 201: { description: 'Bình luận mới' } } } },
    '/resources': { get: { tags: ['Resources'], summary: 'Danh sách resource và liên kết', parameters: [queryParam('q', 'Đơn vị/cơ quan/hệ thống'), queryParam('documentId', 'Một hoặc nhiều document ID'), queryParam('assignedToMe', 'mine/all')], responses: { 200: { description: 'Resource list phân trang' } } }, post: { tags: ['Resources'], summary: 'Tạo resource, tùy chọn tạo task nguyên tử bằng createTask/task', description: 'Phiếu 01 được tải qua POST /files trước rồi liên kết bằng fileIds. Số liệu đã duyệt nằm trong appendices theo ID Công văn đăng ký.', responses: { 201: { description: 'Resource và task (nếu bật) đã commit cùng transaction' } } } },
    '/resources/export.xlsx': { get: { tags: ['Resources'], summary: 'Xuất XLSX resource theo toàn bộ filter hiện tại', responses: { 200: { description: 'Workbook XLSX hợp lệ' } } } },
    '/resources/appendix-defaults/{documentId}': { get: { tags: ['Resources'], summary: 'Lấy schema phụ lục theo Công văn; tạo mặc định nếu chưa có', parameters: [{ name: 'documentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Schema columns' } } } },
    '/resources/{id}': { get: { tags: ['Resources'], summary: 'Chi tiết resource và các liên kết đang hoạt động', parameters: [pathId], responses: { 200: { description: 'Resource' } } }, patch: { tags: ['Resources'], summary: 'Cập nhật resource và links, version check', parameters: [pathId], responses: { 200: { description: 'Đã cập nhật' }, 409: { $ref: '#/components/responses/Error' } } } },
    '/resources/{id}/history': { get: { tags: ['Resources'], summary: 'Revision resource và task caller được phép xem', parameters: [pathId], responses: { 200: { description: 'Timeline' } } } },
    '/resources/{id}/appendices/{documentId}': { patch: { tags: ['Resources'], summary: 'Cập nhật hàng phụ lục theo cặp resource + Công văn', parameters: [pathId, { name: 'documentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Phụ lục đã cập nhật' } } } },
    '/resources/{id}/appendices/{documentId}/schema': { patch: { tags: ['Resources'], summary: 'Quản lý cột phụ lục động với resource và schema version', parameters: [pathId, { name: 'documentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Schema mới' }, 409: { $ref: '#/components/responses/Error' } } } },
    '/resources/{id}/actual-allocations/{documentId}': { patch: { tags: ['Resources'], summary: 'Lưu các hàng cấp phát thực tế độc lập với phụ lục đăng ký', parameters: [pathId, { name: 'documentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Các hàng và phiên bản đã lưu' }, 409: { $ref: '#/components/responses/Error' } } } },
    '/knowledge': { get: { tags: ['Knowledge'], summary: 'Tìm và lọc kiến thức tổ', parameters: [queryParam('q', 'Tiêu đề/số/trích yếu'), queryParam('issuingLevel', 'Cấp ban hành'), queryParam('issuingAgency', 'Cơ quan ban hành'), queryParam('documentType', 'Loại văn bản')], responses: { 200: { description: 'Knowledge list' } } }, post: { tags: ['Knowledge'], summary: 'Tạo kiến thức (admin)', responses: { 201: { description: 'Kiến thức mới' } } } },
    '/knowledge/{id}': { get: { tags: ['Knowledge'], summary: 'Chi tiết kiến thức', parameters: [pathId], responses: { 200: { description: 'Knowledge' } } }, patch: { tags: ['Knowledge'], summary: 'Cập nhật kiến thức (admin)', parameters: [pathId], responses: { 200: { description: 'Đã cập nhật' }, 409: { $ref: '#/components/responses/Error' } } } },
    '/files': { post: { tags: ['Files'], summary: 'Tải binary application/octet-stream (tối đa 60 MB); x-file-name và x-file-media-type', requestBody: { required: true, content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } }, responses: { 201: { description: 'Metadata file' }, 413: { $ref: '#/components/responses/Error' }, 415: { $ref: '#/components/responses/Error' } } } },
    '/files/{id}/content': { get: { tags: ['Files'], summary: 'Tải file sau khi xác thực quyền liên kết', parameters: [pathId], responses: { 200: { description: 'Binary file' }, 404: { $ref: '#/components/responses/Error' } } } },
    '/notifications': { get: { tags: ['Notifications'], summary: 'Danh sách thông báo của user hiện tại', parameters: [queryParam('unread', 'Chỉ lấy chưa đọc'), queryParam('limit', 'Số dòng'), queryParam('offset', 'Vị trí bắt đầu')], responses: { 200: { description: 'Danh sách, phân trang và unreadCount' } } } },
    '/notifications/read': { post: { tags: ['Notifications'], summary: 'Đánh dấu thông báo của user hiện tại đã đọc', requestBody: jsonBody({ type: 'object', properties: { notificationIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } }, all: { type: 'boolean' } } }), responses: { 200: { description: 'Số thông báo đã cập nhật' }, 422: { $ref: '#/components/responses/Error' } } } }
  }
};

Object.assign(openapi.paths, {
  '/registrations': { post: { tags: ['Auth'], security: [], summary: 'Đăng ký tài khoản chờ duyệt', requestBody: jsonBody({ $ref: '#/components/schemas/RegistrationInput' }), responses: { 201: { description: 'Tài khoản pending', content: jsonContent({ $ref: '#/components/schemas/RegistrationResult' }) }, 409: errorResponse, 422: errorResponse } } },
  '/users/me': { patch: { tags: ['Users'], summary: 'Cập nhật hồ sơ của tài khoản hiện tại', requestBody: jsonBody({ $ref: '#/components/schemas/UserProfileInput' }), responses: { 200: successResponse('Hồ sơ hiện tại đã được cập nhật'), 409: errorResponse, 422: errorResponse } } },
  '/admin/users': { get: { tags: ['Users'], summary: 'Danh sách tài khoản (admin)', responses: { 200: successResponse('Danh sách tài khoản') } }, post: { tags: ['Users'], summary: 'Tạo tài khoản (admin)', requestBody: jsonBody({ $ref: '#/components/schemas/UserCreateInput' }), responses: { 201: successResponse('Tài khoản mới và mật khẩu tạm') } } },
  '/admin/ops/outbox': { get: { tags: ['Users'], summary: 'Thống kê outbox và dead letters (admin)', responses: { 200: { description: 'Pending/leased/dead-letter counters and recent failed events', content: jsonContent({ $ref: '#/components/schemas/OutboxDiagnostics' }) }, 403: errorResponse } } },
  '/admin/users/{id}': { patch: { tags: ['Users'], summary: 'Cập nhật tài khoản (admin)', parameters: [pathId], requestBody: jsonBody({ $ref: '#/components/schemas/UserPatchInput' }), responses: { 200: successResponse('Tài khoản đã cập nhật'), 409: errorResponse, 422: errorResponse } } },
  '/admin/users/{id}/archive': { post: { tags: ['Users'], summary: 'Lưu trữ tài khoản (admin)', parameters: [pathId], responses: { 200: successResponse('Tài khoản đã lưu trữ') } } },
  '/admin/users/{id}/restore': { post: { tags: ['Users'], summary: 'Khôi phục tài khoản (admin)', parameters: [pathId], responses: { 200: successResponse('Tài khoản đã khôi phục') } } },
  '/admin/users/{id}/reset-password': { post: { tags: ['Users'], summary: 'Đặt lại mật khẩu (admin)', parameters: [pathId], responses: { 200: successResponse('Mật khẩu tạm') } } },
  '/admin/registrations': { get: { tags: ['Users'], summary: 'Danh sách đăng ký đang chờ (admin)', responses: { 200: successResponse('Danh sách đăng ký') } } },
  '/admin/registrations/{id}/approve': { post: { tags: ['Users'], summary: 'Duyệt đăng ký (admin)', parameters: [pathId], requestBody: jsonBody({ $ref: '#/components/schemas/RegistrationApprovalInput' }), responses: { 200: successResponse('Tài khoản đã duyệt'), 409: errorResponse, 422: errorResponse } } },
  '/admin/registrations/{id}/reject': { post: { tags: ['Users'], summary: 'Từ chối đăng ký (admin)', parameters: [pathId], responses: { 200: successResponse('Đăng ký đã từ chối') } } },
  '/organization/groups/{id}': { patch: { tags: ['Organization'], summary: 'Sửa nhóm (admin)', parameters: [pathId], requestBody: jsonBody({ $ref: '#/components/schemas/GroupMutation' }), responses: { 200: successResponse('Nhóm đã cập nhật'), 409: errorResponse, 422: errorResponse } } },
  '/organization/groups/{id}/archive': { post: { tags: ['Organization'], summary: 'Lưu trữ nhóm (admin)', parameters: [pathId], responses: { 200: successResponse('Nhóm đã lưu trữ') } } },
  '/organization/groups/{id}/restore': { post: { tags: ['Organization'], summary: 'Khôi phục nhóm (admin)', parameters: [pathId], responses: { 200: successResponse('Nhóm đã khôi phục') } } },
  '/organization/people/{id}': { patch: { tags: ['Organization'], summary: 'Sửa hồ sơ nhân sự (admin)', parameters: [pathId], requestBody: jsonBody({ $ref: '#/components/schemas/PersonMutation' }), responses: { 200: successResponse('Hồ sơ đã cập nhật'), 409: errorResponse, 422: errorResponse } } },
  '/organization/people/{id}/archive': { post: { tags: ['Organization'], summary: 'Lưu trữ hồ sơ (admin)', parameters: [pathId], responses: { 200: successResponse('Hồ sơ đã lưu trữ') } } },
  '/organization/people/{id}/restore': { post: { tags: ['Organization'], summary: 'Khôi phục hồ sơ (admin)', parameters: [pathId], responses: { 200: successResponse('Hồ sơ đã khôi phục') } } },
  '/documents/{id}/history': { get: { tags: ['Documents'], summary: 'Lịch sử văn bản', parameters: [pathId], responses: { 200: successResponse('Các phiên bản văn bản') } } },
  '/tasks/{id}/archive': { post: { tags: ['Tasks'], summary: 'Lưu trữ task, bảo toàn liên kết', parameters: [pathId], responses: { 200: successResponse('Task đã lưu trữ') } } },
  '/tasks/{id}/restore': { post: { tags: ['Tasks'], summary: 'Khôi phục task', parameters: [pathId], responses: { 200: successResponse('Task đã khôi phục') } } },
  '/resources/{id}/archive': { post: { tags: ['Resources'], summary: 'Lưu trữ resource', parameters: [pathId], responses: { 200: successResponse('Resource đã lưu trữ') } } },
  '/resources/private-columns': { post: { tags: ['Resources'], summary: 'Thêm cột riêng đồng thời cho các tài nguyên được chọn', responses: { 200: successResponse('Đã lưu cột riêng') } } },
  '/resources/{id}/restore': { post: { tags: ['Resources'], summary: 'Khôi phục resource', parameters: [pathId], responses: { 200: successResponse('Resource đã khôi phục') } } },
  '/shared-links': {
    get: { tags: ['Shared Links'], summary: 'Danh sách link đang hoạt động', responses: { 200: successResponse('Danh sách link') } },
    post: { tags: ['Shared Links'], summary: 'Tạo link', responses: { 201: successResponse('Link mới'), 409: errorResponse, 422: errorResponse } }
  },
  '/shared-links/{id}': { patch: { tags: ['Shared Links'], summary: 'Sửa link của mình hoặc quyền admin', parameters: [pathId], responses: { 200: successResponse('Link đã cập nhật'), 409: errorResponse, 422: errorResponse } } },
  '/shared-links/{id}/archive': { post: { tags: ['Shared Links'], summary: 'Ẩn link của mình hoặc quyền admin', parameters: [pathId], responses: { 200: successResponse('Link đã lưu trữ'), 409: errorResponse, 422: errorResponse } } },
  '/knowledge/{id}/history': { get: { tags: ['Knowledge'], summary: 'Lịch sử kiến thức', parameters: [pathId], responses: { 200: successResponse('Các phiên bản kiến thức') } } },
  '/knowledge/{id}/archive': { post: { tags: ['Knowledge'], summary: 'Lưu trữ kiến thức', parameters: [pathId], responses: { 200: successResponse('Kiến thức đã lưu trữ') } } },
  '/knowledge/{id}/restore': { post: { tags: ['Knowledge'], summary: 'Khôi phục kiến thức', parameters: [pathId], responses: { 200: successResponse('Kiến thức đã khôi phục') } } },
  '/files/{id}/archive': { post: { tags: ['Files'], summary: 'Lưu trữ metadata file', parameters: [pathId], responses: { 200: successResponse('File đã lưu trữ') } } },
  '/files/{id}/restore': { post: { tags: ['Files'], summary: 'Khôi phục file (admin)', parameters: [pathId], responses: { 200: successResponse('File đã khôi phục') } } }
});

Object.assign(openapi.components.schemas, {
  OutboxDiagnostics: { type: 'object', required: ['data'], properties: { data: { type: 'object', required: ['pending', 'leased', 'deadLettered', 'publishedLast24Hours', 'recentDeadLetters'], properties: { pending: { type: 'integer', minimum: 0 }, leased: { type: 'integer', minimum: 0 }, deadLettered: { type: 'integer', minimum: 0 }, publishedLast24Hours: { type: 'integer', minimum: 0 }, oldestPendingAt: { type: 'string', format: 'date-time', nullable: true }, recentDeadLetters: { type: 'array', items: { type: 'object', required: ['id', 'eventType', 'attempts', 'lastErrorCode'], properties: { id: { type: 'string', format: 'uuid' }, eventType: { type: 'string' }, attempts: { type: 'integer' }, lastErrorCode: { type: 'string' }, occurredAt: { type: 'string', format: 'date-time' }, deadLetteredAt: { type: 'string', format: 'date-time' } } } } } } } },
  LoginInput: { type: 'object', additionalProperties: false, required: ['identifier', 'password'], properties: { identifier: { type: 'string', minLength: 1, maxLength: 254 }, password: { type: 'string', format: 'password', minLength: 1, maxLength: 256 } } },
  PasswordChangeInput: { type: 'object', additionalProperties: false, required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string', format: 'password' }, newPassword: { type: 'string', format: 'password', minLength: 12, maxLength: 256 } } },
  RegistrationInput: { type: 'object', additionalProperties: false, required: ['username', 'displayName', 'password'], properties: { username: { type: 'string', minLength: 3, maxLength: 120 }, displayName: { type: 'string', minLength: 1, maxLength: 180 }, email: { type: 'string', format: 'email' }, password: { type: 'string', format: 'password', minLength: 12, maxLength: 256 } } },
  RegistrationResult: { type: 'object', properties: { data: { type: 'object', required: ['id', 'status'], properties: { id: { type: 'string', format: 'uuid' }, status: { type: 'string', enum: ['pending'] } } } } },
  UserCreateInput: { type: 'object', additionalProperties: false, required: ['username', 'displayName'], properties: { username: { type: 'string', minLength: 3, maxLength: 120 }, displayName: { type: 'string', minLength: 1, maxLength: 180 }, email: { type: 'string', format: 'email', maxLength: 254 }, personId: { type: 'string', format: 'uuid', nullable: true }, role: { type: 'string', enum: ['admin', 'user'], default: 'user' } } },
  UserPatchInput: { type: 'object', minProperties: 1, additionalProperties: false, properties: { displayName: { type: 'string', minLength: 1, maxLength: 180 }, email: { type: 'string', format: 'email', nullable: true }, personId: { type: 'string', format: 'uuid', nullable: true }, role: { type: 'string', enum: ['admin', 'user'] } } },
  UserProfileInput: { type: 'object', minProperties: 1, additionalProperties: false, properties: { displayName: { type: 'string', minLength: 1, maxLength: 180 }, email: { type: 'string', format: 'email', nullable: true } }, description: 'Self-service profile fields only; role and person linkage cannot be changed.' },
  RegistrationApprovalInput: { type: 'object', additionalProperties: false, properties: { personId: { type: 'string', format: 'uuid' }, person: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string', minLength: 1, maxLength: 180 }, positionTitle: { type: 'string', maxLength: 180 } } } }, oneOf: [{ required: ['personId'] }, { required: ['person'] }] },
  GroupCreateInput: { type: 'object', additionalProperties: false, required: ['name', 'code', 'groupType'], properties: { name: { type: 'string', minLength: 1, maxLength: 180 }, code: { type: 'string', minLength: 1, maxLength: 32, pattern: '^[A-Za-z0-9_-]+$' }, groupType: { type: 'string', minLength: 1, maxLength: 48 }, leadPersonId: { type: 'string', format: 'uuid', nullable: true } } },
  GroupPatchInput: { type: 'object', additionalProperties: false, minProperties: 2, required: ['version'], properties: { version: { type: 'integer', minimum: 1 }, name: { type: 'string', minLength: 1, maxLength: 180 }, code: { type: 'string', minLength: 1, maxLength: 32 }, groupType: { type: 'string' }, leadPersonId: { type: 'string', format: 'uuid', nullable: true } } },
  PersonCreateInput: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string', minLength: 1, maxLength: 180 }, positionTitle: { type: 'string', maxLength: 180, nullable: true }, graphLevel: { type: 'string', maxLength: 80, nullable: true }, personnelType: { type: 'string', maxLength: 80, nullable: true }, email: { type: 'string', maxLength: 254, nullable: true }, phone: { type: 'string', maxLength: 80, nullable: true }, note: { type: 'string', maxLength: 5000, nullable: true } } },
  PersonPatchInput: { type: 'object', additionalProperties: false, minProperties: 2, required: ['version'], properties: { version: { type: 'integer', minimum: 1 }, name: { type: 'string', minLength: 1, maxLength: 180 }, positionTitle: { type: 'string', maxLength: 180, nullable: true }, graphLevel: { type: 'string', maxLength: 80, nullable: true }, personnelType: { type: 'string', maxLength: 80, nullable: true }, email: { type: 'string', maxLength: 254, nullable: true }, phone: { type: 'string', maxLength: 80, nullable: true }, note: { type: 'string', maxLength: 5000, nullable: true } } },
  GroupMembershipInput: { type: 'object', additionalProperties: false, required: ['groupId'], properties: { groupId: { type: 'string', format: 'uuid', nullable: true } } },
  DocumentMutation: { type: 'object', additionalProperties: false, properties: { version: { type: 'integer', minimum: 1 }, documentType: { $ref: '#/components/schemas/DocumentType' }, documentNumber: { type: 'string', maxLength: 180, nullable: true }, issueDate: { type: 'string', format: 'date', nullable: true }, effectiveDate: { type: 'string', format: 'date', nullable: true }, issuingAgency: { type: 'string', maxLength: 255, nullable: true }, summary: { type: 'string', maxLength: 5000, nullable: true }, note: { type: 'string', maxLength: 5000, nullable: true }, fileIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } } } },
  DocumentCreateInput: { allOf: [{ $ref: '#/components/schemas/DocumentMutation' }, { type: 'object', required: ['documentType'] }] },
  TaskMutation: { type: 'object', additionalProperties: false, required: ['type', 'title', 'workflowStatus', 'managementGroupId', 'assigneeIds'], properties: { version: { type: 'integer', minimum: 1 }, type: { type: 'string', enum: ['daily', 'document', 'resource'] }, title: { type: 'string', minLength: 1, maxLength: 500 }, description: { type: 'string', maxLength: 10000, nullable: true }, workflowStatus: { type: 'string', enum: ['init', 'processing', 'number', 'signing', 'done'] }, managementGroupId: { type: 'string', format: 'uuid' }, assigneeIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string', format: 'uuid' } }, startAt: { type: 'string', format: 'date-time', nullable: true }, dueAt: { type: 'string', format: 'date-time', nullable: true }, documentId: { type: 'string', format: 'uuid' }, document: { type: 'object', additionalProperties: true }, resource: { type: 'object', additionalProperties: true }, customTable: { type: 'object', additionalProperties: true }, customFields: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: true } }, fileIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } } } },
  TaskPatchInput: { type: 'object', additionalProperties: false, required: ['version'], properties: { version: { type: 'integer', minimum: 1 }, title: { type: 'string', minLength: 1, maxLength: 500 }, description: { type: 'string', maxLength: 10000, nullable: true }, workflowStatus: { type: 'string', enum: ['init', 'processing', 'number', 'signing', 'done'] }, managementGroupId: { type: 'string', format: 'uuid' }, assigneeIds: { type: 'array', maxItems: 50, items: { type: 'string', format: 'uuid' } }, startAt: { type: 'string', format: 'date-time', nullable: true }, dueAt: { type: 'string', format: 'date-time', nullable: true }, documentId: { type: 'string', format: 'uuid' }, customTable: { type: 'object', additionalProperties: true }, customFields: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: true } }, fileIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } } } },
  ResourceMutation: { type: 'object', additionalProperties: false, required: ['unitName', 'managingAgency', 'systemName'], properties: { version: { type: 'integer', minimum: 1 }, unitName: { type: 'string', minLength: 1, maxLength: 255 }, managingAgency: { type: 'string', minLength: 1, maxLength: 255 }, systemName: { type: 'string', minLength: 1, maxLength: 255 }, levelName: { type: 'string', maxLength: 80, nullable: true }, directColumns: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 120 } }, directRows: { type: 'array', maxItems: 500, items: { type: 'object', additionalProperties: true } }, customFields: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: true } }, registeredDocumentIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } }, assetDocumentIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } }, createTask: { type: 'boolean' }, task: { $ref: '#/components/schemas/TaskMutation' }, taskIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } }, appendices: { type: 'object', additionalProperties: { $ref: '#/components/schemas/ResourceAppendix' } }, fileIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } } } },
  ResourceAppendix: { type: 'object', additionalProperties: false, required: ['columns', 'sharedRows', 'privateRows'], properties: { columns: { type: 'array', maxItems: 100, items: { type: 'string', minLength: 1, maxLength: 120 } }, sharedHardwareRowCount: { type: 'integer', minimum: 0, maximum: 500 }, sharedRows: { type: 'array', maxItems: 500, items: { type: 'object', additionalProperties: true } }, privateRows: { type: 'array', maxItems: 500, items: { type: 'object', additionalProperties: true } } } },
  ResourceAppendixUpdate: { type: 'object', additionalProperties: false, required: ['version', 'columns', 'sharedRows', 'privateRows'], properties: { version: { type: 'integer', minimum: 1 }, columns: { type: 'array', maxItems: 100, items: { type: 'string', minLength: 1, maxLength: 120 } }, sharedHardwareRowCount: { type: 'integer', minimum: 0, maximum: 500 }, sharedRows: { type: 'array', maxItems: 500, items: { type: 'object', additionalProperties: true } }, privateRows: { type: 'array', maxItems: 500, items: { type: 'object', additionalProperties: true } } } },
  KnowledgeMutation: { type: 'object', additionalProperties: false, properties: { version: { type: 'integer', minimum: 1 }, title: { type: 'string', minLength: 1, maxLength: 500 }, documentNumber: { type: 'string', maxLength: 180, nullable: true }, documentType: { $ref: '#/components/schemas/DocumentType' }, issuingLevel: { type: 'string', maxLength: 80, nullable: true }, issuingAgency: { type: 'string', maxLength: 255, nullable: true }, issueDate: { type: 'string', format: 'date', nullable: true }, effectiveDate: { type: 'string', format: 'date', nullable: true }, summary: { type: 'string', maxLength: 5000, nullable: true }, body: { type: 'string', maxLength: 50000, nullable: true }, relatedDocumentIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } }, customFields: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: true } }, fileIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } } } },
  KnowledgeCreateInput: { allOf: [{ $ref: '#/components/schemas/KnowledgeMutation' }, { type: 'object', required: ['title'] }] },
  AppendixColumnsInput: { type: 'object', additionalProperties: false, required: ['columns'], properties: { columns: { type: 'array', maxItems: 100, items: { type: 'string', minLength: 1, maxLength: 120 } }, version: { type: 'integer', minimum: 1 }, schemaVersion: { type: 'integer', minimum: 1 } } },
  NotificationReadInput: { type: 'object', additionalProperties: false, properties: { notificationIds: { type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } }, all: { type: 'boolean' } } },
  TaskCommentInput: { type: 'object', additionalProperties: false, required: ['body'], properties: { body: { type: 'string', minLength: 1, maxLength: 5000 } } }
});

const bodySchemas = {
  'POST /shared-links': 'SharedLinkInput',
  'PATCH /shared-links/{id}': 'SharedLinkPatch',
  'POST /shared-links/{id}/archive': 'SharedLinkArchive',
  'POST /auth/login': 'LoginInput', 'PUT /auth/password': 'PasswordChangeInput',
  'POST /organization/groups': 'GroupCreateInput', 'PATCH /organization/groups/{id}': 'GroupPatchInput',
  'POST /organization/people': 'PersonCreateInput', 'PATCH /organization/people/{id}': 'PersonPatchInput',
  'POST /organization/people/{id}/group': 'GroupMembershipInput',
  'POST /admin/users': 'UserCreateInput', 'PATCH /admin/users/{id}': 'UserPatchInput',
  'PATCH /users/me': 'UserProfileInput',
  'POST /admin/registrations/{id}/approve': 'RegistrationApprovalInput',
  'POST /documents': 'DocumentCreateInput', 'PATCH /documents/{id}': 'DocumentMutation',
  'POST /tasks': 'TaskMutation', 'PATCH /tasks/{id}': 'TaskPatchInput', 'POST /tasks/{id}/comments': 'TaskCommentInput',
  'POST /resources': 'ResourceMutation', 'PATCH /resources/{id}': 'ResourceMutation',
  'POST /resources/private-columns': 'PrivateResourceColumnInput',
  'PATCH /resources/{id}/appendices/{documentId}': 'ResourceAppendixUpdate',
  'PATCH /resources/{id}/appendices/{documentId}/schema': 'AppendixColumnsInput',
  'PATCH /resources/{id}/actual-allocations/{documentId}': 'ActualAllocationInput',
  'POST /knowledge': 'KnowledgeCreateInput', 'PATCH /knowledge/{id}': 'KnowledgeMutation',
  'POST /notifications/read': 'NotificationReadInput'
};
for (const [key, schema] of Object.entries(bodySchemas)) {
  const [method, route] = key.split(' ', 2);
  const operation = openapi.paths[route]?.[method.toLowerCase()];
  if (operation) operation.requestBody = jsonBody({ $ref: `#/components/schemas/${schema}` });
}

const schemas = openapi.components.schemas;
const str = (format, nullable = false) => ({ type: 'string', ...(format ? { format } : {}), ...(nullable ? { nullable: true } : {}) });
const uuidSchema = str('uuid');
const int = { type: 'integer' }, bool = { type: 'boolean' };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, ...(required.length ? { required } : {}), properties });
const arr = item => ({ type: 'array', items: item });
const ref = name => ({ $ref: `#/components/schemas/${name}` });
const envelope = (name, data, extras = {}) => { schemas[name] = obj({ data, ...extras }); return ref(name); };

Object.assign(schemas, {
  JsonValue: { anyOf: [str(undefined, true), { type: 'number' }, bool, { type: 'array', items: ref('JsonValue') }, { type: 'object', additionalProperties: ref('JsonValue') }] },
  DynamicRow: { type: 'object', additionalProperties: ref('JsonValue'), description: 'Object với khóa động; mỗi ô là một giá trị JSON. API giới hạn tối đa 100 cột khai báo và 500 hàng, hiện không từ chối khóa hàng không có trong danh sách cột.' },
  CustomFieldInput: obj({ id: { type: 'string', maxLength: 80 }, label: { type: 'string', minLength: 1, maxLength: 120 }, value: ref('JsonValue') }, ['label']),
  TaskCustomTableInput: obj({ name: { type: 'string', maxLength: 160 }, columns: { type: 'array', maxItems: 100, items: { type: 'string', minLength: 1, maxLength: 120 } }, rows: { type: 'array', maxItems: 500, items: ref('DynamicRow') } }),
  TaskDocumentInput: obj({ documentType: ref('DocumentType'), documentNumber: { type: 'string', maxLength: 180, nullable: true }, issueDate: { type: 'string', format: 'date', nullable: true }, summary: { type: 'string', maxLength: 5000, nullable: true } }, ['documentType']),
  TaskResourceInput: obj({ resourceId: uuidSchema, unitName: { type: 'string', minLength: 1, maxLength: 255 }, managingAgency: { type: 'string', minLength: 1, maxLength: 255 }, systemName: { type: 'string', minLength: 1, maxLength: 255 }, levelName: { type: 'string', maxLength: 80, nullable: true }, directColumns: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 120 } }, directRows: { type: 'array', maxItems: 500, items: ref('DynamicRow') }, customFields: { type: 'array', maxItems: 100, items: ref('CustomFieldInput') }, registeredDocumentIds: { type: 'array', maxItems: 100, items: uuidSchema }, assetDocumentIds: { type: 'array', maxItems: 100, items: uuidSchema } }),
  UserDto: obj({ id: uuidSchema, username: str(), displayName: str(), email: { ...str(), nullable: true }, role: { type: 'string', enum: ['admin', 'user'] }, status: { type: 'string', enum: ['active', 'pending', 'rejected', 'inactive'] }, personId: { ...uuidSchema, nullable: true }, personName: { ...str(), nullable: true }, mustChangePassword: bool, createdAt: str('date-time'), archivedAt: { ...str('date-time'), nullable: true } }, ['id', 'username', 'displayName', 'role', 'status']),
  GroupDto: obj({ id: uuidSchema, name: str(), code: str(), groupType: str(), leadPersonId: { ...uuidSchema, nullable: true }, memberCount: int, version: int }, ['id', 'name', 'code', 'groupType']),
  PersonDto: obj({ id: uuidSchema, name: str(), positionTitle: { ...str(), nullable: true }, graphLevel: { ...str(), nullable: true }, personnelType: { ...str(), nullable: true }, email: { ...str(), nullable: true }, phone: { ...str(), nullable: true }, note: { ...str(), nullable: true }, groupId: { ...uuidSchema, nullable: true }, groupName: { ...str(), nullable: true }, version: int }, ['id', 'name']),
  DocumentDto: obj({ id: uuidSchema, appendixColumns: arr(str()), documentType: ref('DocumentType'), documentNumber: { ...str(), nullable: true }, issueDate: { type: 'string', format: 'date', nullable: true }, effectiveDate: { type: 'string', format: 'date', nullable: true }, issuingAgency: { ...str(), nullable: true }, summary: { ...str(), nullable: true }, note: { ...str(), nullable: true }, version: int, files: arr(ref('FileDto')), archivedAt: { ...str('date-time'), nullable: true }, relatedTasks: arr(ref('TaskLinkDto')), relatedResources: arr(ref('ResourceLinkDto')) }, ['id', 'documentType', 'version']),
  FileDto: obj({ id: uuidSchema, name: str(), mediaType: str(), size: int, sha256: str() }, ['id', 'name', 'mediaType', 'size']),
  TaskAssigneeDto: obj({ id: uuidSchema, displayName: str(), email: { ...str(), nullable: true } }, ['id', 'displayName']),
  TaskLinkDto: obj({ id: uuidSchema, code: str(), title: str(), workflowStatus: str(), dueAt: { ...str('date-time'), nullable: true }, version: int }, ['id', 'title']),
  ResourceLinkDto: obj({ id: uuidSchema, unitName: str(), managingAgency: str(), systemName: str() }, ['id', 'unitName', 'systemName']),
  TaskDto: obj({ id: uuidSchema, code: str(), type: { type: 'string', enum: ['daily', 'document', 'resource'] }, title: str(), description: { ...str(), nullable: true }, workflowStatus: { type: 'string', enum: ['init', 'processing', 'number', 'signing', 'done'] }, aggregateStatus: { type: 'string', enum: ['processing', 'done', 'late'] }, managementGroupId: uuidSchema, managementGroupName: str(), documentId: { ...uuidSchema, nullable: true }, resourceId: { ...uuidSchema, nullable: true }, startAt: { ...str('date-time'), nullable: true }, dueAt: { ...str('date-time'), nullable: true }, customTable: ref('TaskCustomTableInput'), customFields: arr(ref('CustomFieldInput')), assignees: arr(ref('TaskAssigneeDto')), files: arr(ref('FileDto')), createdBy: uuidSchema, createdAt: str('date-time'), updatedAt: str('date-time'), version: int }, ['id', 'code', 'type', 'title', 'workflowStatus', 'managementGroupId', 'version']),
  AppendixDto: obj({ columns: { type: 'array', items: str() }, sharedHardwareRowCount: int, sharedRows: arr(ref('DynamicRow')), privateRows: arr(ref('DynamicRow')), version: int, schemaVersion: int }),
  ResourceDto: obj({ id: uuidSchema, identityKey: str(), unitName: str(), managingAgency: str(), systemName: str(), levelName: { ...str(), nullable: true }, directColumns: { type: 'array', items: str() }, directRows: arr(ref('DynamicRow')), customFields: arr(ref('CustomFieldInput')), createdBy: uuidSchema, createdAt: str('date-time'), updatedAt: str('date-time'), version: int, archivedAt: { ...str('date-time'), nullable: true }, registeredDocuments: arr(ref('DocumentLinkDto')), assetDocuments: arr(ref('DocumentLinkDto')), tasks: arr(ref('TaskLinkDto')), files: arr(ref('FileDto')), appendices: { type: 'object', additionalProperties: ref('AppendixDto') } }, ['id', 'unitName', 'managingAgency', 'systemName', 'version']),
  DocumentLinkDto: obj({ id: uuidSchema, documentType: ref('DocumentType'), documentNumber: { ...str(), nullable: true }, issueDate: { type: 'string', format: 'date', nullable: true }, summary: { ...str(), nullable: true } }, ['id', 'documentType']),
  KnowledgeDto: obj({ id: uuidSchema, title: str(), documentNumber: { ...str(), nullable: true }, documentType: { ...ref('DocumentType'), nullable: true }, issuingLevel: { ...str(), nullable: true }, issuingAgency: { ...str(), nullable: true }, issueDate: { type: 'string', format: 'date', nullable: true }, effectiveDate: { type: 'string', format: 'date', nullable: true }, summary: { ...str(), nullable: true }, body: { ...str(), nullable: true }, relatedDocumentIds: { type: 'array', items: uuidSchema }, customFields: arr(ref('DynamicRow')), createdBy: uuidSchema, createdAt: str('date-time'), updatedAt: str('date-time'), version: int, files: arr(ref('FileDto')) }, ['id', 'title', 'version']),
  HistoryDto: obj({ id: uuidSchema, entityType: str(), entityId: uuidSchema, action: str(), changes: ref('JsonValue'), snapshot: { ...ref('JsonValue'), nullable: true }, createdAt: str('date-time'), actorName: str() }, ['id', 'entityType', 'entityId', 'action', 'createdAt']),
  CommentDto: obj({ id: uuidSchema, taskId: uuidSchema, authorId: uuidSchema, authorName: str(), body: str(), createdAt: str('date-time') }, ['id', 'taskId', 'authorId', 'body']),
  NotificationDto: obj({ id: uuidSchema, type: str(), entityType: str(), entityId: uuidSchema, message: str(), readAt: { ...str('date-time'), nullable: true }, createdAt: str('date-time') }, ['id', 'type', 'message', 'createdAt']),
  LoginResultData: obj({ user: ref('UserDto'), accessToken: str(), expiresIn: int, csrfToken: str(), sessionId: uuidSchema, sessionExpiresAt: str('date-time') }, ['user', 'accessToken', 'expiresIn', 'csrfToken', 'sessionId', 'sessionExpiresAt']),
  IdResultData: obj({ id: uuidSchema, updated: bool, archived: bool, status: str(), personId: { ...uuidSchema, nullable: true }, version: int }, ['id']),
  GroupMutationData: obj({ id: uuidSchema, name: str(), code: str(), groupType: str(), leadPersonId: { ...uuidSchema, nullable: true }, memberCount: int, version: int, archived: bool }, ['id']),
  PersonMutationData: obj({ id: uuidSchema, name: str(), positionTitle: { ...str(), nullable: true }, graphLevel: { ...str(), nullable: true }, personnelType: { ...str(), nullable: true }, email: { ...str(), nullable: true }, phone: { ...str(), nullable: true }, note: { ...str(), nullable: true }, groupId: { ...uuidSchema, nullable: true }, version: int, archived: bool }, ['id']),
  KnowledgeMutationData: obj({ id: uuidSchema, title: str(), documentNumber: { ...str(), nullable: true }, documentType: { ...ref('DocumentType'), nullable: true }, issuingLevel: { ...str(), nullable: true }, issuingAgency: { ...str(), nullable: true }, issueDate: { type: 'string', format: 'date', nullable: true }, effectiveDate: { type: 'string', format: 'date', nullable: true }, summary: { ...str(), nullable: true }, body: { ...str(), nullable: true }, relatedDocumentIds: { type: 'array', items: uuidSchema }, customFields: arr(ref('DynamicRow')), fileIds: { type: 'array', items: uuidSchema }, version: int, archived: bool }, ['id']),
  CreateUserResultData: obj({ id: uuidSchema, username: str(), temporaryPassword: str(), mustChangePassword: bool }, ['id', 'username', 'temporaryPassword', 'mustChangePassword']),
  ResetPasswordResultData: obj({ id: uuidSchema, temporaryPassword: str(), mustChangePassword: bool }, ['id', 'temporaryPassword', 'mustChangePassword']),
  RegistrationDto: obj({ id: uuidSchema, username: str(), displayName: str(), email: { ...str(), nullable: true }, createdAt: str('date-time') }, ['id', 'username', 'displayName']),
  RegistrationMutationData: obj({ id: uuidSchema, status: { type: 'string', enum: ['pending', 'active', 'rejected'] }, personId: { ...uuidSchema, nullable: true } }, ['id', 'status']),
  CommentCreatedData: obj({ id: uuidSchema, taskId: uuidSchema }, ['id', 'taskId']),
  FileUploadData: obj({ id: uuidSchema, name: str(), mediaType: str(), size: int, sha256: str() }, ['id', 'name', 'mediaType', 'size', 'sha256']),
  NotificationReadData: obj({ updated: int }, ['updated']),
  TaskSummaryData: obj({ total: int, processing: int, done: int, late: int }, ['total', 'processing', 'done', 'late']),
  TaskCreateData: obj({ id: uuidSchema, code: str(), type: { type: 'string', enum: ['daily', 'document', 'resource'] }, title: str(), status: str(), managementGroupId: uuidSchema, assigneeIds: { type: 'array', items: uuidSchema }, primaryDocumentId: { ...uuidSchema, nullable: true }, resourceId: { ...uuidSchema, nullable: true }, fileIds: { type: 'array', items: uuidSchema }, startAt: { ...str('date-time'), nullable: true }, dueAt: { ...str('date-time'), nullable: true }, version: int }, ['id', 'code', 'type', 'title', 'status', 'managementGroupId', 'assigneeIds', 'version']),
  TaskPatchData: obj({ id: uuidSchema, changes: { type: 'array', items: str() }, version: int }, ['id', 'changes', 'version']),
  TaskMutationData: obj({ id: uuidSchema, changes: { type: 'array', items: str() }, version: int, archived: bool }, ['id']),
  DocumentMutationData: obj({ id: uuidSchema, documentType: ref('DocumentType'), documentNumber: { ...str(), nullable: true }, issueDate: { type: 'string', format: 'date', nullable: true }, effectiveDate: { type: 'string', format: 'date', nullable: true }, issuingAgency: { ...str(), nullable: true }, summary: { ...str(), nullable: true }, note: { ...str(), nullable: true }, fileIds: { type: 'array', items: uuidSchema, maxItems: 100 }, version: int, archived: bool }, ['id']),
  ResourceCreateData: obj({ id: uuidSchema, unitName: str(), managingAgency: str(), systemName: str(), taskId: { ...uuidSchema, nullable: true }, merged: bool, version: int, assetDocumentIds: arr(uuidSchema) }, ['id', 'unitName', 'managingAgency', 'systemName', 'version']),
  ResourcePatchData: obj({ id: uuidSchema, changes: { type: 'array', items: str() }, version: int }, ['id', 'changes', 'version']),
  ResourceMutationData: obj({ id: uuidSchema, changes: { type: 'array', items: str() }, version: int, archived: bool, taskId: { ...uuidSchema, nullable: true }, assetDocumentIds: arr(uuidSchema) }, ['id']),
  PrivateResourceColumnData: obj({ updatedCount: int }, ['updatedCount']),
  GroupSummaryDto: obj({ groupId: uuidSchema, groupName: str(), total: int, processing: int, done: int, late: int }, ['groupId', 'groupName', 'total', 'processing', 'done', 'late']),
  AppendixDefaultsData: obj({ documentId: uuidSchema, columns: { type: 'array', items: str() } }, ['documentId', 'columns']),
  AppendixSchemaData: obj({ id: uuidSchema, documentId: uuidSchema, columns: { type: 'array', items: str() }, version: int, schemaVersion: int }, ['id', 'documentId', 'columns', 'version', 'schemaVersion']),
  AppendixUpdateData: obj({ id: uuidSchema, documentId: uuidSchema, version: int }, ['id', 'documentId', 'version']),
  OutboxDiagnostics: schemas.OutboxDiagnostics
});
// The API wraps diagnostics once at `data`; keep this component as the payload DTO.
schemas.OutboxDiagnostics = schemas.OutboxDiagnostics.properties.data;

for (const [name, data] of Object.entries({
  CurrentUserResponse: obj({ user: ref('UserDto') }, ['user']), UserProfileResponse: ref('UserDto'), LoginResponse: ref('LoginResultData'), RefreshResponse: ref('LoginResultData'), LogoutResponse: obj({ loggedOut: bool }, ['loggedOut']), PasswordChangeResponse: obj({ passwordChanged: bool, reauthenticationRequired: bool }, ['passwordChanged', 'reauthenticationRequired']),
  UserListResponse: arr(ref('UserDto')), UserCreateResponse: ref('CreateUserResultData'), UserPatchResponse: ref('IdResultData'), UserArchiveResponse: ref('IdResultData'), UserRestoreResponse: ref('IdResultData'), PasswordResetResponse: ref('ResetPasswordResultData'), RegistrationListResponse: arr(ref('RegistrationDto')), RegistrationResultResponse: ref('RegistrationMutationData'), RegistrationApprovalResponse: ref('RegistrationMutationData'), RegistrationRejectResponse: ref('RegistrationMutationData'),
  GroupListResponse: arr(ref('GroupDto')), GroupMutationResponse: ref('GroupMutationData'), PersonListResponse: arr(ref('PersonDto')), PersonMutationResponse: ref('PersonMutationData'), MembershipResponse: obj({ personId: uuidSchema, groupId: { ...uuidSchema, nullable: true } }, ['personId']),
  DocumentListResponse: arr(ref('DocumentDto')), DocumentDetailResponse: ref('DocumentDto'), DocumentMutationResponse: ref('DocumentMutationData'), DocumentHistoryResponse: arr(ref('HistoryDto')),
  TaskListResponse: arr(ref('TaskDto')), TaskDetailResponse: ref('TaskDto'), TaskMutationResponse: ref('TaskMutationData'), TaskCreateResponse: ref('TaskCreateData'), TaskSummaryResponse: ref('TaskSummaryData'), GroupTaskSummaryResponse: arr(ref('GroupSummaryDto')), TaskHistoryResponse: arr(ref('HistoryDto')), CommentListResponse: arr(ref('CommentDto')), CommentCreateResponse: ref('CommentCreatedData'),
  ResourceListResponse: arr(ref('ResourceDto')), ResourceDetailResponse: ref('ResourceDto'), ResourceMutationResponse: ref('ResourceMutationData'), ResourceCreateResponse: ref('ResourceCreateData'), ResourceHistoryResponse: arr(ref('HistoryDto')), AppendixDefaultsResponse: ref('AppendixDefaultsData'), AppendixSchemaResponse: ref('AppendixSchemaData'), AppendixMutationResponse: ref('AppendixUpdateData'),
  PrivateResourceColumnResponse: ref('PrivateResourceColumnData'),
  KnowledgeListResponse: arr(ref('KnowledgeDto')), KnowledgeDetailResponse: ref('KnowledgeDto'), KnowledgeMutationResponse: ref('KnowledgeMutationData'), KnowledgeHistoryResponse: arr(ref('HistoryDto')),
  FileUploadResponse: ref('FileUploadData'), FileMutationResponse: ref('IdResultData'), NotificationListResponse: arr(ref('NotificationDto')), NotificationReadResponse: ref('NotificationReadData'), OutboxResponse: ref('OutboxDiagnostics')
})) {
  const paged = ['UserListResponse', 'RegistrationListResponse', 'GroupListResponse', 'PersonListResponse', 'DocumentListResponse', 'TaskListResponse', 'ResourceListResponse', 'KnowledgeListResponse', 'NotificationListResponse'].includes(name);
  const extra = { ...(paged ? { page: ref('Page') } : {}), ...(name === 'NotificationListResponse' ? { unreadCount: int } : {}) };
  envelope(name, data, extra);
}

const responseNames = {
  'GET /activity':'ActivityList','GET /activity/{id}':'ActivityDetail',
  'GET /shared-links': 'SharedLinkList',
  'POST /shared-links': 'SharedLinkResponse',
  'PATCH /shared-links/{id}': 'SharedLinkResponse',
  'POST /shared-links/{id}/archive': 'SharedLinkResponse',
  'PATCH /resources/{id}/actual-allocations/{documentId}': 'ActualAllocationResponse',
  'POST /resources/private-columns':'PrivateResourceColumnResponse',
  'GET /auth/me':'CurrentUserResponse','POST /auth/login':'LoginResponse','POST /auth/refresh':'RefreshResponse','POST /auth/logout':'LogoutResponse','PUT /auth/password':'PasswordChangeResponse',
  'POST /registrations':'RegistrationResultResponse','PATCH /users/me':'UserProfileResponse','GET /admin/users':'UserListResponse','POST /admin/users':'UserCreateResponse','PATCH /admin/users/{id}':'UserPatchResponse','POST /admin/users/{id}/archive':'UserArchiveResponse','POST /admin/users/{id}/restore':'UserRestoreResponse','POST /admin/users/{id}/reset-password':'PasswordResetResponse','GET /admin/registrations':'RegistrationListResponse','POST /admin/registrations/{id}/approve':'RegistrationApprovalResponse','POST /admin/registrations/{id}/reject':'RegistrationRejectResponse','GET /admin/ops/outbox':'OutboxResponse',
  'GET /organization/groups':'GroupListResponse','POST /organization/groups':'GroupMutationResponse','PATCH /organization/groups/{id}':'GroupMutationResponse','POST /organization/groups/{id}/archive':'GroupMutationResponse','POST /organization/groups/{id}/restore':'GroupMutationResponse','GET /organization/people':'PersonListResponse','POST /organization/people':'PersonMutationResponse','PATCH /organization/people/{id}':'PersonMutationResponse','POST /organization/people/{id}/archive':'PersonMutationResponse','POST /organization/people/{id}/restore':'PersonMutationResponse','POST /organization/people/{id}/group':'MembershipResponse',
  'GET /documents':'DocumentListResponse','POST /documents':'DocumentMutationResponse','GET /documents/{id}':'DocumentDetailResponse','PATCH /documents/{id}':'DocumentMutationResponse','GET /documents/{id}/history':'DocumentHistoryResponse','POST /documents/{id}/archive':'DocumentMutationResponse','POST /documents/{id}/restore':'DocumentMutationResponse',
  'GET /tasks':'TaskListResponse','POST /tasks':'TaskCreateResponse','GET /tasks/summary':'TaskSummaryResponse','GET /tasks/group-summary':'GroupTaskSummaryResponse','GET /tasks/{id}':'TaskDetailResponse','PATCH /tasks/{id}':'TaskMutationResponse','GET /tasks/{id}/history':'TaskHistoryResponse','GET /tasks/{id}/comments':'CommentListResponse','POST /tasks/{id}/comments':'CommentCreateResponse','POST /tasks/{id}/archive':'TaskMutationResponse','POST /tasks/{id}/restore':'TaskMutationResponse',
  'GET /resources':'ResourceListResponse','POST /resources':'ResourceCreateResponse','GET /resources/appendix-defaults/{documentId}':'AppendixDefaultsResponse','GET /resources/{id}':'ResourceDetailResponse','PATCH /resources/{id}':'ResourceMutationResponse','GET /resources/{id}/history':'ResourceHistoryResponse','PATCH /resources/{id}/appendices/{documentId}':'AppendixMutationResponse','PATCH /resources/{id}/appendices/{documentId}/schema':'AppendixSchemaResponse','POST /resources/{id}/archive':'ResourceMutationResponse','POST /resources/{id}/restore':'ResourceMutationResponse',
  'GET /knowledge':'KnowledgeListResponse','POST /knowledge':'KnowledgeMutationResponse','GET /knowledge/{id}':'KnowledgeDetailResponse','PATCH /knowledge/{id}':'KnowledgeMutationResponse','GET /knowledge/{id}/history':'KnowledgeHistoryResponse','POST /knowledge/{id}/archive':'KnowledgeMutationResponse','POST /knowledge/{id}/restore':'KnowledgeMutationResponse',
  'POST /files':'FileUploadResponse','POST /files/{id}/archive':'FileMutationResponse','POST /files/{id}/restore':'FileMutationResponse','GET /notifications':'NotificationListResponse','POST /notifications/read':'NotificationReadResponse'
};

openapi.paths['/activity'] = { get: { tags: ['Activity'], summary: 'Lịch sử theo phạm vi được xem', responses: { 200: successResponse('Các mốc mới nhất trước') } } };
openapi.paths['/activity/{id}'] = { get: { tags: ['Activity'], summary: 'Xem chi tiết mốc', parameters: [pathId], responses: { 200: successResponse('Chi tiết lịch sử') } } };
const activityProperties = { id: uuidSchema, entityType: {type:'string',enum:['task','resource']}, entityId:uuidSchema,
  title:str(), createdAt:str('date-time'), actorName:str(), deleted:{type:'boolean'} };
schemas.ActivityItem = obj(activityProperties, Object.keys(activityProperties));
envelope('ActivityList', obj({items:arr(ref('ActivityItem')), nextCursor:{type:'string',nullable:true}},['items','nextCursor']));
envelope('ActivityDetail', obj({...activityProperties, snapshot:ref('JsonValue'), changes:arr(str())}, [...Object.keys(activityProperties),'snapshot','changes']));
const allocationCells = { type: 'object', additionalProperties: { oneOf: [{ type: 'number', minimum: 0 }, str()] } };
schemas.ActualAllocationRow = obj({ original: allocationCells, actual: allocationCells, remaining: allocationCells }, ['original', 'actual', 'remaining']);
const sourceAllocationRow = obj({ sourceKey: { type: 'string', pattern: '^(shared|private):[0-9]+$' }, rowId: uuidSchema, actual: allocationCells, remaining: allocationCells }, ['sourceKey', 'actual', 'remaining']);
const allocationRows = { ...arr(sourceAllocationRow), maxItems: 1000 };
schemas.ActualAllocationInput = obj({ version: int, schemaVersion: int, rows: allocationRows }, ['version', 'schemaVersion', 'rows']);
schemas.ActualAllocationResponse = obj({ id: uuidSchema, documentId: uuidSchema, version: int, rows: allocationRows }, ['id', 'documentId', 'version', 'rows']);
schemas.AppendixColumnsInput.properties.numericColumns = arr(str());
schemas.AppendixDto.properties.numericColumns = arr(str());
schemas.AppendixDto.properties.actualRows = arr({ oneOf: [ref('ActualAllocationRow'), sourceAllocationRow] });
schemas.AppendixDto.properties.rowIds = { type: 'object', additionalProperties: uuidSchema };
const linkFields = { title: { type: 'string', maxLength: 160 }, url: { type: 'string', maxLength: 2048 }, description: { type: 'string', maxLength: 1000 } };
schemas.SharedLinkInput = obj(linkFields, ['title', 'url']);
schemas.SharedLinkPatch = obj({ ...linkFields, version: int }, ['title', 'url', 'version']);
schemas.SharedLinkArchive = obj({ version: int }, ['version']);
schemas.SharedLinkDto = obj({ ...linkFields, id: uuidSchema, createdBy: uuidSchema, createdAt: str('date-time'), updatedAt: str('date-time'), archivedAt: str('date-time', true), version: int });
envelope('SharedLinkResponse', ref('SharedLinkDto'));
envelope('SharedLinkList', arr(ref('SharedLinkDto')), { page: obj({ total: int, limit: int, offset: int }) });

for (const [path, operations] of Object.entries(openapi.paths)) for (const [method, operation] of Object.entries(operations)) {
  const key = `${method.toUpperCase()} ${path}`;
  if (key === 'GET /resources/export.xlsx' || key === 'GET /files/{id}/content') continue;
  const responseName = responseNames[key];
  if (!responseName) throw new Error(`Missing concrete OpenAPI success DTO for ${key}`);
  const status = operation.responses['201'] ? '201' : '200';
  operation.responses[status].content = jsonContent(ref(responseName));
}

Object.assign(schemas.TaskMutation.properties, { document: ref('TaskDocumentInput'), resource: ref('TaskResourceInput'), customTable: ref('TaskCustomTableInput'), customFields: { type: 'array', maxItems: 100, items: ref('CustomFieldInput') } });
Object.assign(schemas.TaskPatchInput.properties, { customTable: ref('TaskCustomTableInput'), customFields: { type: 'array', maxItems: 100, items: ref('CustomFieldInput') } });
Object.assign(schemas.ResourceMutation.properties, { directRows: { type: 'array', maxItems: 500, items: ref('DynamicRow') }, customFields: { type: 'array', maxItems: 100, items: ref('CustomFieldInput') }, appendices: { type: 'object', additionalProperties: ref('ResourceAppendix') } });
for (const appendixName of ['ResourceAppendix', 'ResourceAppendixUpdate']) for (const rowKey of ['sharedRows', 'privateRows']) schemas[appendixName].properties[rowKey].items = ref('DynamicRow');
schemas.QuickAssetDocumentInput = {
  type: 'object',
  additionalProperties: false,
  properties: Object.fromEntries(['documentNumber', 'issueDate', 'issuingAgency', 'summary', 'note', 'fileIds']
    .map(key => [key, schemas.DocumentMutation.properties[key]]))
};
schemas.ResourceMutation.properties.quickAssetDocument = ref('QuickAssetDocumentInput');
schemas.PrivateResourceColumnInput = {
  type: 'object', additionalProperties: false, required: ['name', 'resources'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 120 },
    resources: { type: 'array', minItems: 1, items: {
      type: 'object', additionalProperties: false, required: ['id', 'version'],
      properties: { id: uuidSchema, version: { type: 'integer', minimum: 1 } }
    } }
  }
};
delete schemas.TaskMutation.properties.version;
schemas.TaskMutation.required = ['type', 'title', 'workflowStatus', 'managementGroupId', 'assigneeIds'];
schemas.DocumentCreateInput = { ...schemas.DocumentMutation, required: ['documentType'], properties: Object.fromEntries(Object.entries(schemas.DocumentMutation.properties).filter(([key]) => key !== 'version')) };
schemas.DocumentPatchInput = { ...schemas.DocumentMutation, required: ['version'], minProperties: 2 };
schemas.KnowledgeCreateInput = { ...schemas.KnowledgeMutation, required: ['title'], properties: Object.fromEntries(Object.entries(schemas.KnowledgeMutation.properties).filter(([key]) => key !== 'version')) };
schemas.KnowledgePatchInput = { ...schemas.KnowledgeMutation, required: ['version'], minProperties: 2 };
schemas.ResourcePatchInput = {
  ...schemas.ResourceMutation,
  required: ['version', 'unitName', 'managingAgency', 'systemName'],
  properties: Object.fromEntries(Object.entries(schemas.ResourceMutation.properties).concat([['version', { type: 'integer', minimum: 1 }]]))
};
schemas.ResourcePatchInput.properties.version = { type: 'integer', minimum: 1 };
openapi.paths['/documents'].post.requestBody = jsonBody(ref('DocumentCreateInput'));
openapi.paths['/documents/{id}'].patch.requestBody = jsonBody(ref('DocumentPatchInput'));
openapi.paths['/knowledge'].post.requestBody = jsonBody(ref('KnowledgeCreateInput'));
openapi.paths['/knowledge/{id}'].patch.requestBody = jsonBody(ref('KnowledgePatchInput'));
schemas.PersonCreateInput.properties.groupId = { ...uuidSchema, nullable: true };
schemas.PersonPatchInput.properties.groupId = { ...uuidSchema, nullable: true };
schemas.GroupMembershipInput.properties.version = { type: 'integer', minimum: 1 };
schemas.MembershipResponse.properties.data.properties.version = int;
schemas.PersonListResponse.properties.history = arr(obj({
  id: uuidSchema, personId: uuidSchema, actorId: uuidSchema, at: str('date-time'),
  oldGroupId: { ...uuidSchema, nullable: true }, newGroupId: { ...uuidSchema, nullable: true },
  taskChanges: arr(obj({ taskId: uuidSchema, oldCode: str(), newCode: str() }))
}));
openapi.paths['/organization/people/{id}/archive'].post.requestBody = {
  ...jsonBody({ type: 'object', additionalProperties: false, properties: { unlinkAccount: { type: 'boolean', description: 'Gỡ liên kết tài khoản, giữ tài khoản và lịch sử.' } } }),
  required: false
};
openapi.paths['/resources/{id}'].patch.requestBody = jsonBody(ref('ResourcePatchInput'));

const parameter = (name, description, schema) => ({ name, in: 'query', description, required: false, schema });
const pagingParams = [parameter('limit', 'Số bản ghi tối đa trả về.', { type: 'integer', minimum: 1, maximum: 200, default: 50 }), parameter('offset', 'Vị trí bắt đầu, tính từ 0.', { type: 'integer', minimum: 0, default: 0 })];
const queryDefinitions = {
  '/activity': [parameter('date','Ngày Việt Nam, bỏ trống cho tất cả ngày.',str('date')),parameter('q','Tên người, mã, tiêu đề hoặc trường thay đổi.',{type:'string',maxLength:180}),parameter('cursor','Con trỏ từ trang trước.',str()),parameter('limit','Số mốc mỗi trang.',{type:'integer',minimum:1,maximum:100,default:30})],
  '/shared-links': [parameter('q', 'Tìm theo tiêu đề, URL hoặc mô tả.', { type: 'string', maxLength: 180 }), ...pagingParams],
  '/organization/people': [parameter('q', 'Tìm theo tên, email hoặc thông tin nhân sự.', { type: 'string', maxLength: 180 })],
  '/documents': [parameter('q', 'Tìm số, trích yếu hoặc cơ quan ban hành.', { type: 'string', maxLength: 180 }), parameter('type', 'Lọc theo loại văn bản.', ref('DocumentType')), ...pagingParams],
  '/tasks': [parameter('q', 'Tìm tiêu đề, mã task hoặc ngày.', { type: 'string', maxLength: 180 }), parameter('aggregateStatus', 'Trạng thái tổng hợp.', { type: 'string', enum: ['all', 'processing', 'done', 'late'] }), parameter('managementGroupId', 'Một hoặc nhiều UUID nhóm, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 4000 }), parameter('documentId', 'Một hoặc nhiều UUID văn bản, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 4000 }), parameter('taskType', 'Một hoặc nhiều loại task, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 100 }), parameter('workflowStatus', 'Một hoặc nhiều trạng thái workflow, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 100 }), parameter('startFrom', 'Ngày bắt đầu từ (ISO date/datetime).', { type: 'string' }), parameter('endTo', 'Hạn đến ngày (ISO date/datetime).', { type: 'string' }), ...pagingParams],
  '/tasks/summary': [parameter('q', 'Tìm tiêu đề, mã task hoặc ngày.', { type: 'string', maxLength: 180 }), parameter('aggregateStatus', 'Trạng thái tổng hợp.', { type: 'string', enum: ['all', 'processing', 'done', 'late'] }), parameter('managementGroupId', 'Một hoặc nhiều UUID nhóm, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 4000 }), parameter('documentId', 'Một hoặc nhiều UUID văn bản, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 4000 }), parameter('taskType', 'Một hoặc nhiều loại task, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 100 }), parameter('workflowStatus', 'Một hoặc nhiều trạng thái workflow, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 100 }), parameter('startFrom', 'Ngày bắt đầu từ.', { type: 'string' }), parameter('endTo', 'Hạn đến ngày.', { type: 'string' })],
  '/tasks/group-summary': [parameter('q', 'Tìm tiêu đề, mã task hoặc ngày.', { type: 'string', maxLength: 180 }), parameter('aggregateStatus', 'Trạng thái tổng hợp.', { type: 'string', enum: ['all', 'processing', 'done', 'late'] }), parameter('managementGroupId', 'Một hoặc nhiều UUID nhóm.', { type: 'string', maxLength: 4000 }), parameter('documentId', 'Một hoặc nhiều UUID văn bản.', { type: 'string', maxLength: 4000 }), parameter('taskType', 'Một hoặc nhiều loại task, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 100 }), parameter('workflowStatus', 'Một hoặc nhiều trạng thái workflow, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 100 }), parameter('startFrom', 'Ngày bắt đầu từ.', { type: 'string' }), parameter('endTo', 'Hạn đến ngày.', { type: 'string' })],
  '/resources': [parameter('q', 'Tìm đơn vị, cơ quan quản lý hoặc hệ thống.', { type: 'string', maxLength: 180 }), parameter('documentId', 'Một hoặc nhiều UUID văn bản, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 4000 }), parameter('assignedToMe', 'Giới hạn tài nguyên có task giao cho user hiện tại.', { type: 'string', enum: ['true', 'false', 'mine', 'all'] }), ...pagingParams],
  '/resources/export.xlsx': [parameter('q', 'Tìm đơn vị, cơ quan quản lý hoặc hệ thống.', { type: 'string', maxLength: 180 }), parameter('documentId', 'Một hoặc nhiều UUID văn bản, phân cách bằng dấu phẩy.', { type: 'string', maxLength: 4000 }), parameter('assignedToMe', 'Giới hạn tài nguyên có task giao cho user hiện tại.', { type: 'string', enum: ['true', 'false', 'mine', 'all'] })],
  '/knowledge': [parameter('q', 'Tìm tiêu đề, số văn bản hoặc trích yếu.', { type: 'string', maxLength: 180 }), parameter('issuingLevel', 'Lọc cấp ban hành.', { type: 'string', maxLength: 255 }), parameter('issuingAgency', 'Lọc cơ quan ban hành.', { type: 'string', maxLength: 255 }), parameter('documentType', 'Lọc loại văn bản.', ref('DocumentType')), ...pagingParams],
  '/notifications': [parameter('unread', 'Chỉ lấy thông báo chưa đọc.', { type: 'boolean', default: false }), ...pagingParams]
};
for (const [path, methods] of Object.entries(openapi.paths)) for (const [method, operation] of Object.entries(methods)) {
  const isPublicCookieOrRegistration = (path === '/auth/login' || path === '/auth/refresh' || path === '/auth/logout' || (path === '/registrations' && method === 'post'));
  if (isPublicCookieOrRegistration) operation.security = [];
  if (path.startsWith('/shared-links')) {
    operation['x-authorization'] = 'Active authenticated user. Updates and archival require link owner or admin.';
    operation['x-data-policy'] = 'Archived links excluded from listing. Writes use optimistic versions, revision and post-commit outbox.';
  }
  if (path === '/auth/login') operation['x-authorization'] = 'Public endpoint; applies login rate limiting. Returns short-lived access JWT and sets HttpOnly refresh/CSRF cookies.';
  if (path === '/auth/refresh' || path === '/auth/logout') {
    operation['x-authorization'] = 'Refresh cookie plus matching CSRF cookie/header required; refresh token is rotated or revoked server-side.';
    operation.parameters = [{ name: 'x-csrf-token', in: 'header', required: true, schema: str() }, { name: 'refresh_token', in: 'cookie', required: true, schema: str() }, { name: 'csrf_token', in: 'cookie', required: true, schema: str() }];
  }
  if (path === '/registrations' && method === 'post') operation['x-authorization'] = 'Public registration endpoint; creates a pending account only.';
  if (path === '/users/me' && method === 'patch') {
    operation['x-authorization'] = 'Bearer JWT required; actor can update only their own profile.';
    operation['x-data-policy'] = 'Only displayName and email are accepted; role and person linkage remain server-controlled. The update and user.updated outbox record commit together.';
  }
  if (path === '/files' && method === 'post') operation.parameters = [
    { name: 'x-file-name', in: 'header', required: true, schema: { type: 'string', maxLength: 255 } },
    { name: 'x-file-media-type', in: 'header', required: true, schema: { type: 'string' } }
  ];
  const query = queryDefinitions[path];
  if (query && ['get'].includes(method)) {
    const pathParameters = (operation.parameters || []).filter(item => item.in === 'path');
    operation.parameters = [...pathParameters, ...query];
  }
  const adminOnly = path.startsWith('/admin/') || (path.startsWith('/organization/') && method !== 'get') || ((path.startsWith('/documents') || path.startsWith('/knowledge')) && method !== 'get') || (path.includes('/restore') && (path.startsWith('/files/') || path.startsWith('/resources/') || path.startsWith('/tasks/')));
  if (adminOnly) {
    operation['x-authorization'] = 'Admin role required; enforced by API middleware/route.';
    operation['x-data-policy'] = 'Administrative write/read operation; every mutation is committed with its audit/outbox effects transactionally.';
  } else if (path.startsWith('/tasks')) {
    operation['x-authorization'] = 'Authenticated user; task data is visible to admin, creator, assignee, management-group members, and current assignee-group members. Mutations use the task owner/assignee policy.';
    operation['x-data-policy'] = 'Task list, summary, detail, history and comments share task visibility scope; mutation permissions are narrower than read scope.';
  } else if (path.startsWith('/resources')) {
    operation['x-authorization'] = 'Authenticated user; resource reads are available to all active roles. Writes require admin, resource creator, or creator/assignee of a linked task; restore is admin-only.';
    operation['x-data-policy'] = 'Resource filters and XLSX export use the same read-visible filtered dataset; optimistic resource version guards writes.';
  } else if (path.startsWith('/files')) {
    operation['x-authorization'] = 'Authenticated user; uploader/admin or user authorized through an active linked task/resource/document/knowledge may read file content. Archive is uploader/admin; restore is admin-only.';
    operation['x-data-policy'] = 'File content and lifecycle events follow the linked-record visibility audience; file bytes are stored outside MySQL.';
  } else if (path.startsWith('/notifications')) {
    operation['x-authorization'] = 'Authenticated user; only the current user’s notification records are returned or changed.';
    operation['x-data-policy'] = 'Notification queries and read markers are scoped by the authenticated user ID.';
  } else if (path.startsWith('/documents') || path.startsWith('/knowledge')) {
    operation['x-authorization'] = 'Authenticated user; mutations are admin-only.';
    operation['x-data-policy'] = 'Catalog/knowledge reads are authenticated; write operations are restricted to admin.';
  }
  if (['post', 'patch', 'put'].includes(method) && !path.startsWith('/auth/login') && !path.startsWith('/registrations')) operation.responses['409'] ||= errorResponse;
}
// A resource POST may either create (201) or merge an existing identity (200).
openapi.paths['/resources'].post.responses['200'] = { description: 'Resource đã tồn tại được hợp nhất và phiên bản được tăng.', content: jsonContent(ref('ResourceCreateResponse')) };

for (const [route, operations] of Object.entries(openapi.paths)) {
  for (const [method, operation] of Object.entries(operations)) {
    if (!operation.responses) operation.responses = {};
    if (!operation.responses.default) operation.responses.default = errorResponse;
    operation.responses['400'] ||= errorResponse;
    operation.responses['401'] ||= errorResponse;
    operation.responses['422'] ||= errorResponse;
    operation.responses['403'] ||= errorResponse;
    operation.responses['404'] ||= errorResponse;
    operation.responses['503'] ||= errorResponse;
    operation['x-authorization'] ||= 'Bearer JWT; role and actor are derived from the authenticated session.';
    operation['x-data-policy'] ||= 'Server-side authorization is enforced before returning or mutating domain data.';
  }
}
openapi.paths['/resources/export.xlsx'].get.responses['200'].content = {
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { schema: { type: 'string', format: 'binary' } }
};
openapi.paths['/files/{id}/content'].get.responses['200'].content = {
  'application/octet-stream': { schema: { type: 'string', format: 'binary' } }
};

function jsonContent(schema) { return { 'application/json': { schema } }; }
function successResponse(description) { return { description }; }

function jsonBody(schema) { return { required: true, content: { 'application/json': { schema } } }; }
function queryParam(name, description) { return { name, in: 'query', description, schema: { type: 'string' } }; }

const sourceKey = { type: 'string', enum: Object.keys(sourceTypes) };
const sourceVersion = { type: 'integer', minimum: 0, maximum: 4294967294 };
const sourceLimit = { type: 'number', nullable: true, minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const sourceTypeInput = { key: sourceKey, enabled: { type: 'boolean' }, limit: sourceLimit };
const sourceTypeOutput = { ...sourceTypeInput, column: { type: 'string' }, unit: { type: 'string', enum: ['vCPU', 'GB', 'TB'] } };
const sourceAmounts = { registered: { type: 'number' }, used: { type: 'number' }, documentBalance: { type: 'number' } };
const sourceTotals = arr(obj({
  ...sourceTypeOutput, ...sourceAmounts, sourceBalance: { type: 'number', nullable: true }
}, [...Object.keys(sourceTypeOutput), ...Object.keys(sourceAmounts), 'sourceBalance']));
const sourceDetail = obj({
  resourceId: { type: 'string', format: 'uuid' }, documentId: { type: 'string', format: 'uuid' },
  documentNumber: { type: 'string', nullable: true }, rowId: { type: 'string', format: 'uuid', nullable: true },
  sourceKey: { type: 'string' }, unit: { type: 'string' }, agency: { type: 'string' }, system: { type: 'string' },
  ...sourceAmounts, registered: { type: 'number', nullable: true }, used: { type: 'number', nullable: true }
});
Object.assign(openapi.components.schemas, {
  SourceConfigurationInput: obj({
    version: sourceVersion,
    types: { ...arr(obj(sourceTypeInput, ['key', 'enabled'])), minItems: sourceKey.enum.length, maxItems: sourceKey.enum.length }
  }, ['version', 'types']),
  SourceConfigurationResponse: obj({ data: obj({
    version: { type: 'integer', minimum: 0 }, updatedAt: { type: 'string', format: 'date-time', nullable: true },
    types: arr(obj(sourceTypeOutput, Object.keys(sourceTypeOutput)))
  }, ['version', 'updatedAt', 'types']) }, ['data']),
  SourceSummaryResponse: obj({ data: obj({ version: { type: 'integer' }, totals: sourceTotals }, ['version', 'totals']) }, ['data']),
  SourceDetailsResponse: obj({ data: obj({ version: { type: 'integer' }, totals: sourceTotals, rows: arr(sourceDetail) }, ['version', 'totals', 'rows']) }, ['data'])
});
const sourceReportParams = [
  queryParam('q', 'Tìm đơn vị, cơ quan quản lý, hệ thống; tối đa 180 ký tự'),
  { name: 'documentId', in: 'query', description: 'UUID công văn, tối đa 100. Chấp nhận danh sách lặp tham số hoặc phân cách dấu phẩy.', schema: arr({ type: 'string', format: 'uuid' }), style: 'form', explode: true },
  { name: 'assignedToMe', in: 'query', schema: { type: 'string', enum: ['mine', 'all', 'true', 'false'] } }
];
const sourceOperation = (summary, schema, extra = {}) => ({
  tags: ['Resources'], summary,
  'x-authorization': 'JWT của tài khoản đang hoạt động đã đổi mật khẩu khởi tạo. Mọi vai trò có quyền đọc và sửa cấu hình nguồn.',
  responses: {
    200: { description: summary, content: jsonContent(ref(schema)) },
    400: errorResponse, 401: errorResponse, 403: errorResponse, 409: errorResponse, 422: errorResponse, 503: errorResponse, default: errorResponse
  },
  ...extra
});
Object.assign(openapi.paths, {
  '/resources/source/configuration': {
    get: sourceOperation('Đọc cấu hình tài nguyên nguồn', 'SourceConfigurationResponse'),
    put: sourceOperation('Lưu cấu hình nguồn theo phiên bản', 'SourceConfigurationResponse', {
      requestBody: jsonBody(ref('SourceConfigurationInput'))
    })
  },
  '/resources/source/summary': {
    get: sourceOperation('Tổng hợp tài nguyên nguồn theo bộ lọc', 'SourceSummaryResponse', { parameters: sourceReportParams })
  },
  '/resources/source/details/{type}': {
    get: sourceOperation('Chi tiết tài nguyên theo loại và bộ lọc', 'SourceDetailsResponse', {
      parameters: [{ name: 'type', in: 'path', required: true, schema: sourceKey }, ...sourceReportParams]
    })
  }
});
