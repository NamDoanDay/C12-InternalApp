import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../http/errors.js';
import { taskScopeSql } from '../tasks/domain.js';
import { activityFields, formatActivityTitle } from './format.js';

const querySchema = z.object({
  date: z.string().date().optional(), q: z.string().trim().max(180).default(''),
  limit: z.coerce.number().int().min(1).max(100).default(30), cursor: z.string().max(180).optional()
}).strict();
const cursorSchema = z.tuple([z.string().datetime(), z.string().uuid()]);
const invalid = () => new AppError(422,'VALIDATION_ERROR','Ngày, con trỏ hoặc tham số Activity không hợp lệ.');
function decode(cursor) {
  if (!cursor) return null;
  try { return cursorSchema.parse(JSON.parse(Buffer.from(cursor,'base64url').toString())); }
  catch { throw invalid(); }
}
function cursorOf(item) {
  return Buffer.from(JSON.stringify([item.createdAt,item.id])).toString('base64url');
}
function normalize(text) {
  return text.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d');
}
async function read(pool, auth, {date, cursor, id, size}) {
  const scope = taskScopeSql(auth.role, auth.userId, auth.personId);
  const predicates = [`((t.archived_at IS NULL AND t.id IS NOT NULL AND (${scope.sql}))
    OR (r.archived_at IS NULL AND r.id IS NOT NULL)
    OR ((t.archived_at IS NOT NULL OR r.archived_at IS NOT NULL)
      AND (? = 'admin' OR JSON_CONTAINS((SELECT d.deletion_audience_json FROM entity_revisions d
        WHERE d.entity_type=v.entity_type AND d.entity_id=v.entity_id AND d.action='archived'
        ORDER BY d.created_at DESC, d.id DESC LIMIT 1), JSON_QUOTE(?)))))`];
  const params = [...scope.values,auth.role,auth.userId];
  const page = [];
  if (id) { predicates.push('v.id=?'); params.push(id); }
  if (date) {
    const start = new Date(date+'T00:00:00+07:00');
    page.push('createdAt>=? AND createdAt<?');
    params.push(start,new Date(+start+86400000));
  }
  if (cursor) { page.push('(createdAt,id)<(?,?)'); params.push(new Date(cursor[0]),cursor[1]); }
  const [rows] = await pool.execute(`WITH visible AS (SELECT v.id,v.entity_type entityType,v.entity_id entityId,v.action,v.changes_json changes,
      v.created_at createdAt,COALESCE(v.actor_name_at_write,u.display_name) actorName,u.username,
      t.task_code taskCode,t.title taskTitle,r.unit_name unitName,r.system_name systemName,r.managing_agency managingAgency,
      COALESCE(t.archived_at,r.archived_at) archivedAt,v.snapshot_json snapshot,
      CASE WHEN COALESCE(t.archived_at,r.archived_at) IS NOT NULL THEN (
        SELECT d.snapshot_json FROM entity_revisions d
        WHERE d.entity_type=v.entity_type AND d.entity_id=v.entity_id AND d.action='archived'
        ORDER BY d.created_at DESC,d.id DESC LIMIT 1
      ) END deletionSnapshot,
      ROW_NUMBER() OVER (PARTITION BY COALESCE(JSON_UNQUOTE(JSON_EXTRACT(v.snapshot_json,'$.activityGroupId')),v.id) ORDER BY v.created_at DESC,v.id DESC) groupPosition
    FROM entity_revisions v JOIN app_users u ON u.id=v.actor_id
    LEFT JOIN tasks t ON v.entity_type='task' AND t.id=v.entity_id
    LEFT JOIN resources r ON v.entity_type='resource' AND r.id=v.entity_id
    WHERE v.entity_type IN ('task','resource') AND ${predicates.join(' AND ')}
    ) SELECT * FROM visible WHERE groupPosition=1 ${page.length ? 'AND '+page.join(' AND ') : ''}
    ORDER BY createdAt DESC,id DESC LIMIT ?`, [...params,String(size)]);
  return rows;
}
function item(row) {
  return {id:row.id,entityType:row.entityType,entityId:row.entityId,title:formatActivityTitle({...row,
    unitName:row.snapshot?.unitName || row.unitName, systemName:row.snapshot?.systemName || row.systemName}),
    createdAt:row.createdAt.toISOString(),actorName:row.actorName,deleted:Boolean(row.archivedAt)};
}
export function createActivityRouter({pool}) {
  const router=Router();
  router.get('/',async(req,res,next)=>{
    try {
      const parsed=querySchema.safeParse(req.query);
      if (!parsed.success) throw invalid();
      const {date,q,limit}=parsed.data;
      let cursor=decode(parsed.data.cursor);
      const found=[], needle=normalize(q), size=needle ? 200 : limit+1;
      while (found.length<=limit) {
        const rows=await read(pool,req.auth,{date,cursor,size});
        for (const row of rows) {
          const entry=item(row);
          if (!needle || normalize([entry.title,row.taskTitle,row.unitName,row.systemName,row.actorName,row.username,...activityFields(row.changes)].join(' ')).includes(needle)) found.push(entry);
          if(found.length>limit) break;
        }
        if(rows.length<size || !rows.length) break;
        const last=rows.at(-1);
        cursor=[last.createdAt.toISOString(),last.id];
      }
      const items=found.slice(0,limit);
      res.json({data:{items,nextCursor:found.length>limit?cursorOf(items.at(-1)):null}});
    } catch(error){ next(error); }
  });
  router.get('/:id',async(req,res,next)=>{
    try {
      if(!z.string().uuid().safeParse(req.params.id).success) throw invalid();
      const [row]=await read(pool,req.auth,{id:req.params.id,size:1});
      if(!row) throw new AppError(404,'NOT_FOUND','Không tìm thấy hoạt động.');
      const deleted = row.deletionSnapshot;
      const snapshot = row.entityType === 'task'
        ? { taskCode: deleted?.task_code ?? row.taskCode, title: deleted?.title ?? row.taskTitle }
        : { unitName: deleted?.unitName ?? row.unitName, systemName: deleted?.systemName ?? row.systemName, managingAgency: deleted?.managingAgency ?? row.managingAgency };
      res.json({data:{...item(row),snapshot,changes:activityFields(row.changes)}});
    } catch(error){next(error);}
  });
  return router;
}
