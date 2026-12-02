const labels = {
  title: 'Tiêu đề', description: 'Mô tả', workflowStatus: 'Trạng thái', managementGroupId: 'Nhóm quản lý',
  assigneeIds: 'Người được giao', dueAt: 'Hạn hoàn thành', startAt: 'Ngày bắt đầu', documentId: 'Văn bản',
  directColumns: 'Cột riêng', directRows: 'Hàng riêng', appendices: 'Phụ lục', appendixColumns: 'Cột công văn', appendixRows: 'Hàng phụ lục',
  actualAllocation: 'Cấp phát thực tế', customTable: 'Bảng tùy chỉnh', customFields: 'Trường tùy chỉnh',
  registeredDocumentIds: 'Công văn đăng ký', assetDocumentIds: 'Văn bản cấp tài nguyên', taskIds: 'Công việc liên kết',
  unitName: 'Tên đơn vị', systemName: 'Tên hệ thống', managingAgency: 'Cơ quan quản lý', levelName: 'Cấp quản lý',
  fileIds: 'Tệp đính kèm', comment: 'Bình luận'
};
export function activityFields(changes) {
  return [...new Set((Array.isArray(changes) ? changes : []).map(c => typeof c === 'string' ? c : c?.field)
    .filter(c => c && !/^[0-9a-f-]{36}$/i.test(c)).map(c => Object.hasOwn(labels, c) ? labels[c] : c))];
}
export function formatActivityTitle({entityType, action, taskCode, unitName, systemName, changes}) {
  const task = entityType === 'task';
  const name = task ? taskCode : [unitName, systemName].filter(Boolean).join(' - ');
  if (['created','created_with_task'].includes(action)) return 'Thêm mới ' + (task ? 'công việc' : 'tài nguyên') + ' - ' + name;
  if (action === 'archived' || action === 'restored') return (action === 'archived' ? 'Xóa ' : 'Khôi phục ') + (task ? 'Task' : 'tài nguyên') + ' - ' + name;
  const fields = activityFields(changes);
  const suffix = fields.slice(0,2).join(', ') + (fields.length > 2 ? ' +' + (fields.length - 2) + ' trường' : '');
  return 'Cập nhật ' + (task ? 'Task' : 'tài nguyên') + ' - ' + name + ' - ' + (suffix || 'Chi tiết trường cập nhật chưa được lưu');
}
