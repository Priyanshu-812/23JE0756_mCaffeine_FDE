import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingStatus } from './loading-status.jsx';

const headings = {
  po_number: 'PO number', po_date: 'PO date', vendor_name: 'Vendor', document_total: 'PO total',
};
const columns = {
  sku: 'SKU', description: 'Description', quantity: 'Quantity',
  unit_price: 'Unit price', line_total: 'Line total',
};

const wholeRupees = new Intl.NumberFormat('en-IN');

function formatPaise(value) {
  const paise = BigInt(value);
  return `₹${wholeRupees.format(paise / 100n)}.${String(paise % 100n).padStart(2, '0')}`;
}

export function PurchaseOrders({ apiBaseUrl, token, profile }) {
  const [orders, setOrders] = useState([]);
  const queueRequest = useRef(0);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [active, setActive] = useState(null);
  const [fields, setFields] = useState({});
  const [requestErrors, setErrors] = useState({});
  const [validation, setValidation] = useState(null);
  const [notice, setNotice] = useState('');
  const [noticeIsError, setNoticeIsError] = useState(false);
  const [incoming, setIncoming] = useState(null);
  const [duplicatePreview, setDuplicatePreview] = useState(false);
  const [operation, setOperation] = useState('');
  const busy = Boolean(operation);
  const [remark, setRemark] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');

  const creator = profile.roles.includes('creator');
  const approver = profile.roles.includes('approver');
  const own = active?.creator_id === profile.id;
  const editable = !duplicatePreview && creator && own && ['draft', 'rejected'].includes(active.status);
  const canDecide = !duplicatePreview && approver && active?.status === 'submitted' && !own;
  const currentValidation = editable && validation?.id === active.id && validation.fields === fields;
  const review = currentValidation ? validation.result : null;
  const errors = { ...review?.errors, ...requestErrors };

  const request = useCallback(async (path, options = {}) => {
    const result = await fetch(`${apiBaseUrl}/api/pos${path}`, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${token}` },
    });
    const data = await result.json();
    if (!result.ok) {
      const errors = data.errors || (data.field ? { [data.field]: data.error } : {});
      throw Object.assign(new Error(data.error || 'Correct the highlighted fields and try again.'), {
        errors, existingPoId: data.existingPoId, incoming: data.incoming,
      });
    }
    return data;
  }, [apiBaseUrl, token]);

  const refreshOrders = useCallback(async () => {
    const id = ++queueRequest.current;
    let latest;
    try {
      latest = await request('');
    } catch (error) {
      if (id === queueRequest.current) throw error;
      return;
    }
    if (id !== queueRequest.current) return;
    setOrders(latest);
    setLoadingQueue(false);
    setActive((selected) => selected && latest.some((po) => po.id === selected.id) ? selected : null);
  }, [request]);

  useEffect(() => {
    refreshOrders().catch((error) => {
      setLoadingQueue(false);
      setNotice(error.message);
      setNoticeIsError(true);
    });
    return () => { queueRequest.current += 1; };
  }, [refreshOrders]);

  useEffect(() => {
    if (busy) return;
    function refreshOnFocus() {
      if (document.visibilityState === 'visible') {
        refreshOrders().catch(() => {});
      }
    }
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnFocus);
    return () => {
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnFocus);
    };
  }, [busy, refreshOrders]);

  useEffect(() => {
    if (!editable) return;
    const controller = new AbortController();
    const id = active.id;
    const delay = setTimeout(async () => {
      try {
        const result = await request(`/${id}/validate`, {
          ...json('POST', fields), signal: controller.signal,
        });
        if (!controller.signal.aborted) setValidation({ id, fields, result });
      } catch {
        if (!controller.signal.aborted) setValidation({ id, fields, result: null });
      }
    }, 300);
    return () => {
      clearTimeout(delay);
      controller.abort();
    };
  }, [active?.id, editable, fields, request]);

  async function run(label, perform) {
    if (busy) return;
    queueRequest.current += 1;
    setOperation(label);
    setErrors({});
    setNotice('');
    setNoticeIsError(false);
    setIncoming(null);
    try {
      await perform();
    } catch (error) {
      setErrors(error.errors || {});
      setNotice(error.message);
      setNoticeIsError(true);
    } finally {
      setOperation('');
    }
  }

  async function open(id, { duplicate = false } = {}) {
    const po = await request(`/${id}`);
    setDuplicatePreview(duplicate);
    setActive(po);
    setFields(po.draft_fields);
    setRemark('');
    setPdfUrl('');
  }

  const json = (method, body) => ({
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  function upload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('pdf');
    run('Uploading and reading PDF…', async () => {
      if (!file?.size || file.size > 5 * 1024 * 1024) throw new Error('Choose a PDF of 5 MB or less.');
      let po;
      try {
        po = await request('', {
          method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file,
        });
      } catch (error) {
        if (!error.existingPoId) throw error;
        await open(error.existingPoId, { duplicate: true });
        await refreshOrders();
        form.reset();
        setIncoming(error.incoming || null);
        setNotice('This PO number already exists. Open the original from your queue to make changes.');
        setNoticeIsError(true);
        return;
      }
      await open(po.id);
      await refreshOrders();
      form.reset();
      if (po.extraction_method === 'manual') setNotice('This PDF could not be read automatically. Enter the details below.');
    });
  }

  function save(submit) {
    if (!editable) return;
    run(submit ? 'Submitting for approval…' : 'Saving draft…', async () => {
      const path = `/${active.id}${submit ? '/submit' : ''}`;
      const updated = await request(path, json(submit ? 'POST' : 'PATCH', fields));
      await open(active.id);
      await refreshOrders();
      setNotice(submit ? ['Submitted for review.', ...updated.warnings].join(' ') : 'Draft saved.');
    });
  }

  function decide(action) {
    run(action === 'approve' ? 'Approving purchase order…' : 'Rejecting purchase order…', async () => {
      await request(`/${active.id}/decision`, json('POST', { action, remark }));
      setActive(null);
      await refreshOrders();
      setNotice(action === 'approve' ? 'Purchase order approved.' : 'Purchase order rejected.');
    });
  }

  function editFields(updated) {
    setErrors({});
    setFields(updated);
  }

  function editRow(index, key, value) {
    editFields({ ...fields, line_items: fields.line_items.map((row, position) =>
      position === index ? { ...row, [key]: value } : row) });
  }

  const rows = Array.isArray(fields.line_items) ? fields.line_items : [];
  const queueTitle = creator ? (approver ? 'My POs and Finance queue' : 'My purchase orders') : 'Finance queue';
  const method = { manual: 'Manual entry', text_layer: 'Digital PDF', ocr: 'OCR' };
  const validationBlocked = Boolean(review && Object.keys(review.errors).length);
  const totals = review?.totals;
  const showTotalComparison = totals?.document_total_paise != null && totals?.calculated_total_paise != null;

  const incomingTotals = incoming?.totals;
  const showIncomingTotals = incomingTotals?.document_total_paise != null
    && incomingTotals?.calculated_total_paise != null;
  const incomingErrors = Object.entries(incoming?.errors ?? {}).map(([field, message]) => {
    const [group, row, name] = field.split('.');
    const label = group === 'line_items'
      ? (row === undefined ? 'Line items' : `Line ${Number(row) + 1} ${columns[name]?.toLowerCase() || 'item'}`)
      : headings[field] || field;
    return { field, label, message };
  });

  return (
    <>
      {busy && <LoadingStatus>{operation}</LoadingStatus>}
      <fieldset className="po-workspace" disabled={busy} aria-label="Purchase order workspace" aria-busy={busy}>
        {notice && <p className={noticeIsError ? 'error' : 'notice'} role={noticeIsError ? 'alert' : 'status'}>{notice}</p>}
        {incoming && (
          <section className={incomingErrors.length ? 'error' : 'notice'} aria-label="Duplicate upload validation">
            <strong>{incoming.method === 'ocr' ? 'Incoming scan (OCR)' : 'Incoming PDF'}</strong>
            {showIncomingTotals && (
              <p>
                Printed total {formatPaise(incomingTotals.document_total_paise)}
                {' · '}Line items add up to {formatPaise(incomingTotals.calculated_total_paise)}
              </p>
            )}
            {incomingErrors.length > 0 && (
              <ul role="alert">{incomingErrors.map(({ field, label, message }) => (
                <li key={field}><strong>{label}</strong> · {message}</li>
              ))}</ul>
            )}
          </section>
        )}
        <div className="po-layout">
          <aside className="panel queue" aria-label={queueTitle}>
            <div className="queue-heading">
              <h3>{queueTitle}</h3>
              <button className="refresh-queue" type="button" onClick={() => run('Refreshing purchase orders…', refreshOrders)}>Refresh</button>
            </div>
            {creator && (
              <form className="queue-upload" onSubmit={upload}>
                <label>PO PDF <input name="pdf" type="file" accept="application/pdf,.pdf" required /></label>
                <button className="primary">Upload PDF</button>
              </form>
            )}
            {orders.length ? (
              <ul className="queue-list">{orders.map((po) => (
                <li key={po.id}>
                  <button className="queue-item" aria-current={active?.id === po.id ? 'true' : undefined}
                    onClick={() => run('Opening purchase order…', () => open(po.id))}>
                    <span>{po.po_number || 'Untitled PO'}</span>
                    <span className="status-chip" data-status={po.status}>{po.status}</span>
                  </button>
                </li>
              ))}</ul>
            ) : loadingQueue ? <LoadingStatus compact>Loading purchase orders…</LoadingStatus>
              : <p className="queue-empty muted">{creator ? 'No purchase orders yet.' : 'No POs awaiting a decision.'}</p>}
          </aside>
          {active ? (
            <article className="panel detail">
              <header className="detail-header">
                <div>
                  <h2>{fields.po_number || 'Untitled purchase order'}</h2>
                  <div className="detail-meta">
                    <span className="status-chip" data-status={active.status}>{active.status}</span>
                    <small>{method[active.extraction_method]}</small>
                    {active.extraction_method === 'ocr' && editable && <small>Check extracted values against the PDF.</small>}
                  </div>
                </div>
                {pdfUrl
                  ? <a className="button-link" href={pdfUrl} target="_blank" rel="noreferrer"
                      onClick={() => setPdfUrl('')}>Open original PDF</a>
                  : <button onClick={() => run('Getting original PDF…', async () => {
                      const { url } = await request(`/${active.id}/pdf`);
                      setPdfUrl(new URL(url, apiBaseUrl || window.location.origin).href);
                    })}>Get PDF link</button>}
              </header>
              <section className="section" aria-labelledby="po-details">
                <h3 id="po-details">Order details</h3>
                <div className="fields">
                  {Object.entries(headings).map(([name, label]) => (
                    <div key={name}>
                      <label>{label} <input readOnly={!editable} value={fields[name] ?? ''}
                        placeholder={name === 'po_date' ? 'DD-MM-YYYY' : undefined}
                        aria-invalid={Boolean(errors[name])}
                        onChange={(event) => editFields({ ...fields, [name]: event.target.value })} /></label>
                      {errors[name] && <p className="field-error" role="alert">{errors[name]}</p>}
                    </div>
                  ))}
                </div>
                {editable && !currentValidation && !busy && <LoadingStatus compact>Checking totals…</LoadingStatus>}
                {showTotalComparison && (
                  <p className={review.errors.document_total ? 'total-comparison mismatch' : 'total-comparison'}
                    role={review.errors.document_total ? 'alert' : undefined}>
                    <strong>{review.errors.document_total ? 'Total mismatch' : 'Totals within tolerance'}</strong>
                    <span>PO total {formatPaise(totals.document_total_paise)}</span>
                    <span>Line items add up to {formatPaise(totals.calculated_total_paise)}</span>
                  </p>
                )}
              </section>
              <section className="section" aria-labelledby="po-items">
                <div className="section-title">
                  <h3 id="po-items">Line items</h3>
                  {editable && <button onClick={() => editFields({ ...fields, line_items: [...rows, {}] })}>Add line</button>}
                </div>
                {rows.length ? (
                  <div className="table-wrap" role="region" aria-label="Line items table" tabIndex={0}>
                    <table>
                      <thead><tr>{Object.values(columns).map((label) => <th key={label} scope="col">{label}</th>)}
                        {editable && <th scope="col">Actions</th>}</tr></thead>
                      <tbody>{rows.map((row, index) => (
                        <tr key={index}>
                          {Object.entries(columns).map(([name, label]) => {
                            const error = errors[`line_items.${index}.${name}`];
                            return <td key={name}><input aria-label={`${label}, line ${index + 1}`}
                              aria-invalid={Boolean(error)} readOnly={!editable} value={row[name] ?? ''}
                              onChange={(event) => editRow(index, name, event.target.value)} />
                              {error && <p className="field-error" role="alert">{error}</p>}</td>;
                          })}
                          {editable && <td><button aria-label={`Remove line ${index + 1}`}
                            onClick={() => editFields({ ...fields, line_items: rows.filter((_, i) => i !== index) })}>Remove</button></td>}
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <p className="muted">Line items not checked</p>}
                {errors.line_items && <p className="field-error" role="alert">{errors.line_items}</p>}
              </section>
              {editable && <div className="section actions">
                <button onClick={() => save(false)}>Save draft</button>
                <button className="primary" disabled={validationBlocked} onClick={() => save(true)}>
                  {active.status === 'rejected' ? 'Resubmit for approval' : 'Submit for approval'}
                </button>
              </div>}
              {canDecide && <section className="section" aria-labelledby="po-decision">
                <h3 id="po-decision">Finance decision</h3>
                <label>Rejection reason <textarea maxLength={1000} value={remark}
                  onChange={(event) => setRemark(event.target.value)} /></label>
                <div className="actions decision-actions">
                  <button className="primary" onClick={() => decide('approve')}>Approve</button>
                  <button className="danger" disabled={!remark.trim()} onClick={() => decide('reject')}>Reject</button>
                </div>
              </section>}
              <section className="section" aria-labelledby="po-history">
                <h3 id="po-history">Action history</h3>
                {active.history.length ? <ol className="history">{active.history.map((entry, index) => (
                  <li key={index}>
                    <strong>{{ submit: 'Submitted', resubmit: 'Resubmitted', approve: 'Approved', reject: 'Rejected' }[entry.action]}</strong>
                    <time dateTime={entry.occurred_at}>{new Date(entry.occurred_at).toLocaleString()}</time>
                    <p>{entry.actor_email || entry.actor_id}</p>
                    {entry.remark && <p>{entry.remark}</p>}
                  </li>
                ))}</ol> : <p className="muted">No actions recorded yet.</p>}
              </section>
            </article>
          ) : (
            <section className="panel empty-state">
              <h2>Select a purchase order</h2>
              <p className="muted">{creator
                ? 'Upload a PDF to start a draft, or open an order from the list.'
                : 'Open an order from the Finance queue to review it.'}</p>
            </section>
          )}
        </div>
      </fieldset>
    </>
  );
}
