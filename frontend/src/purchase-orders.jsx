import React, { useEffect, useState } from 'react';

const headings = {
  po_number: 'PO number', po_date: 'PO date', vendor_name: 'Vendor', document_total: 'PO total',
};
const columns = {
  sku: 'SKU', description: 'Description', quantity: 'Quantity',
  unit_price: 'Unit price', line_total: 'Line total',
};

export function PurchaseOrders({ apiBaseUrl, token, profile }) {
  const [orders, setOrders] = useState([]);
  const [active, setActive] = useState(null);
  const [fields, setFields] = useState({});
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [remark, setRemark] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');

  const creator = profile.roles.includes('creator');
  const approver = profile.roles.includes('approver');
  const own = active?.creator_id === profile.id;
  const editable = creator && own && ['draft', 'rejected'].includes(active.status);
  const canDecide = approver && active?.status === 'submitted' && !own;

  async function request(path, options = {}) {
    const result = await fetch(`${apiBaseUrl}/api/pos${path}`, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${token}` },
    });
    const data = await result.json();
    if (!result.ok) {
      const errors = data.errors || (data.field ? { [data.field]: data.error } : {});
      throw Object.assign(new Error(data.error || 'Correct the highlighted fields and try again.'), { errors });
    }
    return data;
  }

  useEffect(() => {
    let ignore = false;
    request('').then((value) => { if (!ignore) setOrders(value); })
      .catch((error) => { if (!ignore) setNotice(error.message); });
    return () => { ignore = true; };
  }, [apiBaseUrl, token]);

  async function run(operation) {
    setBusy(true);
    setErrors({});
    setNotice('');
    try {
      await operation();
    } catch (error) {
      setErrors(error.errors || {});
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function open(id) {
    const po = await request(`/${id}`);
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
    run(async () => {
      if (!file?.size || file.size > 5 * 1024 * 1024) throw new Error('Choose a PDF of 5 MB or less.');
      const po = await request('', {
        method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file,
      });
      await open(po.id);
      setOrders(await request(''));
      form.reset();
      if (po.extraction_method === 'manual') setNotice('This PDF could not be read automatically. Enter the details below.');
    });
  }

  function save(submit) {
    run(async () => {
      const path = `/${active.id}${submit ? '/submit' : ''}`;
      const updated = await request(path, json(submit ? 'POST' : 'PATCH', fields));
      await open(active.id);
      setOrders(await request(''));
      setNotice(submit ? ['Submitted for review.', ...updated.warnings].join(' ') : 'Draft saved.');
    });
  }

  function decide(action) {
    run(async () => {
      await request(`/${active.id}/decision`, json('POST', { action, remark }));
      setActive(null);
      setOrders(await request(''));
      setNotice(action === 'approve' ? 'Purchase order approved.' : 'Purchase order rejected.');
    });
  }

  function editRow(index, key, value) {
    setFields({ ...fields, line_items: fields.line_items.map((row, position) =>
      position === index ? { ...row, [key]: value } : row) });
  }

  const rows = Array.isArray(fields.line_items) ? fields.line_items : [];
  const queueTitle = creator ? (approver ? 'My POs and Finance queue' : 'My purchase orders') : 'Finance queue';
  const method = { manual: 'Manual entry', text_layer: 'Digital PDF', ocr: 'OCR' };
  const hasErrors = Object.keys(errors).length > 0;

  return (
    <fieldset className="po-workspace" disabled={busy} aria-label="Purchase order workspace" aria-busy={busy}>
      {notice && <p className={hasErrors ? 'error' : 'notice'} role={hasErrors ? 'alert' : 'status'}>{notice}</p>}
      <div className="po-layout">
        <aside className="panel queue" aria-label={queueTitle}>
          <div className="queue-heading">
            <h3>{queueTitle}</h3>
            <small>{orders.length} {orders.length === 1 ? 'purchase order' : 'purchase orders'}</small>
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
                  onClick={() => run(() => open(po.id))}>
                  <span>{po.po_number || 'Untitled PO'}</span>
                  <span className="status-chip" data-status={po.status}>{po.status}</span>
                </button>
              </li>
            ))}</ul>
          ) : <p className="queue-empty muted">{creator ? 'No purchase orders yet.' : 'No POs awaiting a decision.'}</p>}
        </aside>
        {active ? (
          <article className="panel detail">
            <header className="detail-header">
              <div>
                <h2>{fields.po_number || 'Untitled purchase order'}</h2>
                <div className="detail-meta">
                  <span className="status-chip" data-status={active.status}>{active.status}</span>
                  <small>{method[active.extraction_method]}</small>
                </div>
              </div>
              {pdfUrl
                ? <a className="button-link" href={pdfUrl} target="_blank" rel="noreferrer"
                    onClick={() => setPdfUrl('')}>Open original PDF</a>
                : <button onClick={() => run(async () => {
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
                      onChange={(event) => setFields({ ...fields, [name]: event.target.value })} /></label>
                    {errors[name] && <p className="field-error" role="alert">{errors[name]}</p>}
                  </div>
                ))}
              </div>
            </section>
            <section className="section" aria-labelledby="po-items">
              <div className="section-title">
                <h3 id="po-items">Line items</h3>
                {editable && <button onClick={() => setFields({ ...fields, line_items: [...rows, {}] })}>Add line</button>}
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
                          onClick={() => setFields({ ...fields, line_items: rows.filter((_, i) => i !== index) })}>Remove</button></td>}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : <p className="muted">Line items not checked</p>}
              {errors.line_items && <p className="field-error" role="alert">{errors.line_items}</p>}
            </section>
            {editable && <div className="section actions">
              <button onClick={() => save(false)}>Save draft</button>
              <button className="primary" onClick={() => save(true)}>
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
              ? 'Choose an order from the list or upload a PDF to start a draft.'
              : 'Choose a submitted order to review its details and make a decision.'}</p>
          </section>
        )}
      </div>
    </fieldset>
  );
}
