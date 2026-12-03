export const sourceTypes = {
  cpu: { column: 'vCPU', unit: 'vCPU' },
  ram: { column: 'RAM (GB)', unit: 'GB', aliases: ['RAM'] },
  gpu: { column: 'GPU (GB)', unit: 'GB' },
  blockSsd: { column: 'Disk / Block SSD (TB)', unit: 'TB', aliases: ['Block Storage - SSD (TB)'] },
  blockHdd: { column: 'Disk / Block HDD (TB)', unit: 'TB', aliases: ['Block Storage - HDD (TB)'] },
  fileSsd: { column: 'Disk / File Storage SSD (TB)', unit: 'TB', aliases: ['File Storage - SSD (TB)'] },
  fileHdd: { column: 'Disk / File Storage HDD (TB)', unit: 'TB', aliases: ['File Storage - HDD (TB)'] },
  object: { column: 'Disk / Object (TB)', unit: 'TB', aliases: ['Object Storage (TB)'] }
};

export async function loadSourceConfiguration(executor, lock = false) {
  const [[row]] = await executor.execute(lock
    ? 'SELECT types_json, version, updated_at FROM resource_source_configuration WHERE id = 1 FOR UPDATE'
    : 'SELECT types_json, version, updated_at FROM resource_source_configuration WHERE id = 1');
  return {
    version: Number(row.version),
    updatedAt: row.updated_at,
    types: Object.entries(sourceTypes).map(([key, { column, unit }]) => ({
      key, column, unit, enabled: row.types_json?.[key]?.enabled ?? true, limit: row.types_json?.[key]?.limit ?? null
    }))
  };
}

const columnKey = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const quantity = value => {
  if (typeof value === 'string' && /^\d+(?:[.,]\d+)?$/.test(value.trim())) value = Number(value.trim().replace(',', '.'));
  return Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER ? value : null;
};

export function sourceReport(records, configuration, documentIds, detailKey) {
  const totals = configuration.types.map(type => ({ ...type, registered: 0, used: 0 }));
  const rows = [];
  for (const resource of records) {
    for (const doc of resource.registeredDocuments) {
      if (documentIds.length && !documentIds.includes(doc.id)) continue;
      const appendix = resource.appendices[doc.id];
      if (!appendix) continue;
      const actualById = new Map(appendix.actualRows.filter(row => row.rowId).map(row => [row.rowId, row.actual]));
      const columns = totals.map(type => {
        const names = [type.column, ...(sourceTypes[type.key].aliases || [])].map(columnKey);
        return names.map(name => appendix.columns.find(column => columnKey(column) === name)).find(Boolean);
      });
      for (const [kind, registeredRows] of [['shared', appendix.sharedRows], ['private', appendix.privateRows]]) {
        const rowCount = kind === 'shared'
          ? Math.max(registeredRows.length, ...Object.keys(appendix.rowIds).filter(key => key.startsWith('shared:')).map(key => Number(key.slice(7)) + 1))
          : registeredRows.length;
        for (let index = 0; index < rowCount; index++) {
          const sourceKey = `${kind}:${index}`;
          const rowId = appendix.rowIds[sourceKey] || null;
          const original = registeredRows[index];
          const actual = actualById.get(rowId);
          for (const [i, type] of totals.entries()) {
            const column = columns[i];
            if (!column) continue;
            const registered = quantity(original?.[column]), used = quantity(actual?.[column]);
            if (registered == null && used == null) continue;
            type.registered += registered ?? 0;
            type.used += used ?? 0;
            if (detailKey === type.key) rows.push({
              resourceId: resource.id, documentId: doc.id, documentNumber: doc.documentNumber, rowId, sourceKey,
              unit: kind === 'private' ? original?.unit || resource.unitName : resource.unitName,
              agency: kind === 'private' ? original?.agency || resource.managingAgency : resource.managingAgency,
              system: kind === 'private' ? original?.system || resource.systemName : resource.systemName,
              registered, used, documentBalance: (registered ?? 0) - (used ?? 0)
            });
          }
        }
      }
    }
  }
  return {
    version: configuration.version,
    totals: totals.map(type => ({
      ...type, documentBalance: type.registered - type.used, sourceBalance: type.limit == null ? null : type.limit - type.used
    })),
    ...(detailKey ? { rows } : {})
  };
}
