import { randomUUID } from 'node:crypto';

export async function up(connection) {
  const [appendices] = await connection.execute(`
    SELECT r.id AS resource_id, l.document_id,
           COALESCE(JSON_LENGTH(r.direct_rows), 0) AS direct_count,
           COALESCE(a.shared_hardware_row_count, 0) AS shared_count,
           COALESCE(JSON_LENGTH(a.shared_rows), 0) AS stored_shared_count,
           COALESCE(JSON_LENGTH(a.private_rows), 0) AS private_count
    FROM resources r
    JOIN resource_document_links l ON l.resource_id = r.id AND l.link_type = 'registration' AND l.ended_at IS NULL
    JOIN documents d ON d.id = l.document_id AND d.document_type = 'Công văn' AND d.archived_at IS NULL
    LEFT JOIN resource_appendices a ON a.resource_id = r.id AND a.document_id = l.document_id
    WHERE r.archived_at IS NULL
    ORDER BY r.id, l.document_id`);

  const sharedCounts = new Map();
  const identities = new Map();
  for (const row of appendices) {
    sharedCounts.set(row.resource_id, Math.max(sharedCounts.get(row.resource_id) || 1,
      Number(row.direct_count), Number(row.shared_count), Number(row.stored_shared_count)));
  }

  for (const row of appendices) {
    const counts = [['shared', sharedCounts.get(row.resource_id)], ['private', Number(row.private_count)]];
    for (const [kind, count] of counts) {
      for (let position = 0; position < count; position++) {
        await connection.execute(`
          INSERT INTO resource_appendix_row_ids (id, resource_id, document_id, row_kind, position)
          VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
        [randomUUID(), row.resource_id, row.document_id, kind, position]);
      }
    }
    const [ids] = await connection.execute(
      'SELECT id, row_kind, position FROM resource_appendix_row_ids WHERE resource_id = ? AND document_id = ? AND position IS NOT NULL',
      [row.resource_id, row.document_id]
    );
    identities.set(JSON.stringify([row.resource_id, row.document_id]), new Map(ids.map(item => [`${item.row_kind}:${item.position}`, item.id])));
  }

  const [allocations] = await connection.execute('SELECT resource_id, document_id, rows_json FROM resource_actual_allocations');
  for (const allocation of allocations) {
    const ids = identities.get(JSON.stringify([allocation.resource_id, allocation.document_id]));
    if (!ids || !Array.isArray(allocation.rows_json)) continue;
    const counts = new Map();
    for (const row of allocation.rows_json) counts.set(row?.sourceKey, (counts.get(row?.sourceKey) || 0) + 1);
    let changed = false;
    const rows = allocation.rows_json.map(row => {
      const rowId = ids.get(row?.sourceKey);
      if (!rowId || row.rowId || counts.get(row.sourceKey) !== 1) return row;
      changed = true;
      return { ...row, rowId };
    });
    if (changed) await connection.execute(
      'UPDATE resource_actual_allocations SET rows_json = ? WHERE resource_id = ? AND document_id = ?',
      [JSON.stringify(rows), allocation.resource_id, allocation.document_id]
    );
  }
}
