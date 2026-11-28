import { randomUUID } from 'node:crypto';
import express from 'express';
import { requireRole } from './auth.js';
import { callProcessor, pdfForm } from './processor.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const editable = new Set(['draft', 'rejected']);
const projection = 'id, creator_id, po_number, status, extraction_method, draft_fields, created_at';

function failure(status, message) {
  return Object.assign(new Error(message), { status, publicMessage: message });
}

function canRead(user, po) {
  return (user.roles.includes('creator') && po.creator_id === user.id)
    || (user.roles.includes('approver') && po.status === 'submitted');
}

function draftFields(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw failure(400, 'Send a PO object.');
  }
  const { po_number, po_date, vendor_name, document_total, line_items = [] } = value;
  return { po_number, po_date, vendor_name, document_total, line_items };
}

function isDuplicate(error) {
  return error.code === '23505' && error.constraint === 'purchase_orders_po_number_unique';
}

function draftNumber(fields) {
  const value = fields?.po_number;
  return typeof value === 'string' && value.trim() && value.length <= 100 && !value.includes('\0')
    ? value.trim()
    : null;
}

async function transaction(pool, operation) {
  if (pool.transaction) return pool.transaction(operation);
  const connection = await pool.connect();
  try {
    await connection.query('begin');
    const result = await operation(connection);
    await connection.query('commit');
    return result;
  } catch (error) {
    await connection.query('rollback').catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

export function purchaseOrderRoutes({ pool, storageFor, requireSession }) {
  const router = express.Router();
  const json = express.json({ limit: '256kb' });
  const creator = requireRole('creator');
  const approver = requireRole('approver');

  async function load(db, id, lock = false) {
    if (!uuid.test(id)) throw failure(404, 'Purchase order not found.');
    const { rows } = await db.query(
      `select ${projection}, original_object_key from po_app.purchase_orders where id=$1${lock ? ' for update' : ''}`,
      [id],
    );
    if (!rows[0]) throw failure(404, 'Purchase order not found.');
    return rows[0];
  }

  function ownDraft(request, po) {
    if (po.creator_id !== request.user.id) throw failure(404, 'Purchase order not found.');
    if (!editable.has(po.status)) throw failure(409, 'This purchase order is locked.');
  }

  router.use(requireSession);
  router.get('/', async (request, response) => {
    const { id, roles } = request.user;
    const { rows } = await pool.query(
      `select id, coalesce(po_number, draft_fields->>'po_number') as po_number,
              status, extraction_method, created_at
       from po_app.purchase_orders
       where ($2 and creator_id=$1) or ($3 and status='submitted')
       order by created_at desc`,
      [id, roles.includes('creator'), roles.includes('approver')],
    );
    response.json(rows);
  });

  router.post('/', creator, express.raw({ type: 'application/pdf', limit: '5mb' }), async (request, response) => {
    if (!Buffer.isBuffer(request.body) || !request.body.length) {
      throw failure(400, 'Send a PDF with Content-Type application/pdf.');
    }
    const bucket = storageFor(request)?.from('po-originals');
    if (!bucket) throw failure(503, 'PDF storage is unavailable.');
    const extracted = await callProcessor('/extract', pdfForm(request.body));
    if (extracted.status !== 200) return response.status(extracted.status).json(extracted.data);

    const { extraction_method: method, fields } = extracted.data;
    const poNumber = draftNumber(fields);
    const key = `${request.user.id}/${randomUUID()}.pdf`;
    const upload = await bucket.upload(key, request.body, { contentType: 'application/pdf' });
    if (upload.error) {
      console.error(new Date().toISOString(), 'PO Storage upload failed', upload.error.statusCode || upload.error.name);
      throw failure(503, 'Could not store the original PDF.');
    }
    try {
      const { rows } = await pool.query(
        `insert into po_app.purchase_orders (creator_id,original_object_key,extraction_method,draft_fields,po_number)
         values ($1,$2,$3,$4,$5) returning ${projection}`,
        [request.user.id, key, method, fields || {}, poNumber],
      );
      response.status(201).json(rows[0]);
    } catch (error) {
      // On a transport error the INSERT might have committed. Keep the PDF in that case.
      if (!error.severity) throw error;
      try {
        const cleanup = await bucket.remove([key]);
        if (cleanup.error) console.error(new Date().toISOString(), 'PDF cleanup failed');
      } catch {
        console.error(new Date().toISOString(), 'PDF cleanup failed');
      }
      if (isDuplicate(error)) {
        const { rows } = await pool.query(
          `select id from po_app.purchase_orders
           where creator_id=$1 and upper(btrim(po_number))=upper(btrim($2))`,
          [request.user.id, poNumber],
        );
        if (!rows[0]) return response.status(409).json({ error: 'This PO number already exists.' });

        let incoming;
        try {
          const { data } = await callProcessor('/validate', JSON.stringify(fields), {
            'Content-Type': 'application/json',
          });
          incoming = { method, errors: data.errors, totals: data.totals };
        } catch (validationError) {
          console.error(new Date().toISOString(), 'Duplicate PDF validation unavailable', validationError.name);
        }
        return response.status(409).json({
          error: 'This PO number already exists.',
          existingPoId: rows[0].id,
          incoming,
        });
      }
      throw error;
    }
  });

  router.get('/:id', async (request, response) => {
    const { original_object_key, ...po } = await load(pool, request.params.id);
    if (!canRead(request.user, po)) throw failure(404, 'Purchase order not found.');
    const history = await pool.query(
      'select actor_id, actor_email, action, remark, occurred_at from po_app.action_history where po_id=$1 order by id',
      [po.id],
    );
    response.json({ ...po, history: history.rows });
  });

  router.get('/:id/pdf', async (request, response) => {
    const po = await load(pool, request.params.id);
    if (!canRead(request.user, po)) throw failure(404, 'Purchase order not found.');
    const bucket = storageFor(request)?.from('po-originals');
    if (!bucket) throw failure(503, 'PDF storage is unavailable.');
    const { data, error } = await bucket.createSignedUrl(po.original_object_key, 60);
    if (error) throw failure(503, 'Could not open the original PDF.');
    response.json({ url: data.signedUrl });
  });

  router.patch('/:id', creator, json, async (request, response) => {
    const fields = draftFields(request.body);
    const updated = await transaction(pool, async (db) => {
      const po = await load(db, request.params.id, true);
      ownDraft(request, po);
      const { rows } = await db.query(
        `update po_app.purchase_orders set draft_fields=$2, po_number=$3 where id=$1 returning ${projection}`,
        [po.id, fields, draftNumber(fields)],
      );
      return rows[0];
    });
    response.json(updated);
  });

  router.post('/:id/validate', creator, json, async (request, response) => {
    const po = await load(pool, request.params.id);
    ownDraft(request, po);
    const fields = draftFields(request.body);
    const validation = await callProcessor('/validate', JSON.stringify(fields), { 'Content-Type': 'application/json' });
    if (![200, 422].includes(validation.status)) {
      return response.status(validation.status).json(validation.data);
    }

    const { errors, warnings, totals } = validation.data;
    response.json({ errors, warnings, totals });
  });

  router.post('/:id/submit', creator, json, async (request, response) => {
    const existing = await load(pool, request.params.id);
    ownDraft(request, existing);
    const fields = draftFields(request.body ?? existing.draft_fields);
    const validation = await callProcessor('/validate', JSON.stringify(fields), { 'Content-Type': 'application/json' });
    if (validation.status !== 200) return response.status(validation.status).json(validation.data);
    const { normalized, warnings } = validation.data;

    const updated = await transaction(pool, async (db) => {
      const po = await load(db, existing.id, true);
      ownDraft(request, po);
      if (JSON.stringify(po.draft_fields) !== JSON.stringify(existing.draft_fields)) {
        throw failure(409, 'The draft changed. Reload it before submitting.');
      }
      const { rows } = await db.query(
        `update po_app.purchase_orders
         set po_number=$2, po_date=$3, vendor_name=$4, document_total_paise=$5,
             draft_fields=$6, status='submitted' where id=$1 returning ${projection}`,
        [po.id, normalized.po_number, normalized.po_date, normalized.vendor_name,
          normalized.document_total_paise, fields],
      );
      await db.query('delete from po_app.line_items where po_id=$1', [po.id]);
      await db.query(
        `insert into po_app.line_items (po_id,position,sku,description,quantity,unit_price_paise,line_total_paise)
         select $1, ordinality, item->>'sku', item->>'description',
                (item->>'quantity')::numeric, (item->>'unit_price_paise')::bigint,
                (item->>'line_total_paise')::bigint
         from jsonb_array_elements($2::jsonb) with ordinality as lines(item, ordinality)`,
        [po.id, JSON.stringify(normalized.line_items)],
      );
      await db.query(
        'insert into po_app.action_history (po_id,actor_id,action,actor_email) values ($1,$2,$3,$4)',
        [po.id, request.user.id, po.status === 'rejected' ? 'resubmit' : 'submit', request.user.email || null],
      );
      return rows[0];
    });
    response.json({ ...updated, warnings });
  });

  router.post('/:id/decision', approver, json, async (request, response) => {
    const { action, remark } = request.body || {};
    if (!['approve', 'reject'].includes(action)) throw failure(400, 'Choose approve or reject.');
    const reason = typeof remark === 'string' ? remark.trim() : '';
    if ((action === 'reject' && !reason) || reason.length > 1000) {
      throw failure(400, 'Enter a rejection reason of up to 1,000 characters.');
    }

    const updated = await transaction(pool, async (db) => {
      const po = await load(db, request.params.id, true);
      if (po.creator_id === request.user.id) throw failure(403, 'You cannot decide on your own PO.');
      if (po.status !== 'submitted') throw failure(409, 'This purchase order is no longer awaiting a decision.');
      const status = action === 'approve' ? 'approved' : 'rejected';
      const { rows } = await db.query(
        `update po_app.purchase_orders set status=$2 where id=$1 returning ${projection}`,
        [po.id, status],
      );
      await db.query(
        'insert into po_app.action_history (po_id,actor_id,action,remark,actor_email) values ($1,$2,$3,$4,$5)',
        [po.id, request.user.id, action, reason || null, request.user.email || null],
      );
      return rows[0];
    });
    response.json(updated);
  });

  router.use((error, _request, response, next) => {
    if (isDuplicate(error)) {
      return response.status(409).json({ error: 'This PO number already exists.', field: 'po_number' });
    }
    if (error.publicMessage) return response.status(error.status).json({ error: error.publicMessage });
    next(error);
  });
  return router;
}
