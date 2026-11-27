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
  return (
    <fieldset disabled={busy}>
      <legend>Purchase orders</legend>
      {creator && (
        <form onSubmit={upload}>
          <label>PO PDF <input name="pdf" type="file" accept="application/pdf,.pdf" required /></label>
          <button>Upload PDF</button>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
      <ul>{orders.map((po) => (
        <li key={po.id}>
          <button onClick={() => run(() => open(po.id))}>{po.po_number || 'Untitled PO'} · {po.status}</button>
        </li>
      ))}</ul>
      {active && (
        <article>
          <h2>{fields.po_number || 'Purchase order'}</h2>
          <p>{active.status} · {active.extraction_method.replace('_', ' ')}</p>
          <button onClick={() => run(async () => {
            const { url } = await request(`/${active.id}/pdf`);
            setPdfUrl(url);
          })}>Get PDF link</button>
          {pdfUrl && <a href={pdfUrl} target="_blank" rel="noreferrer">Open original PDF</a>}
          {Object.entries(headings).map(([name, label]) => (
            <div key={name}>
              <label>{label} <input readOnly={!editable} value={fields[name] ?? ''}
                aria-invalid={Boolean(errors[name])}
                onChange={(event) => setFields({ ...fields, [name]: event.target.value })} /></label>
              {errors[name] && <p role="alert">{errors[name]}</p>}
            </div>
          ))}
          {!rows.length && <p>Line items not checked</p>}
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
                    {error && <p role="alert">{error}</p>}</td>;
                })}
                {editable && <td><button onClick={() => setFields({ ...fields, line_items: rows.filter((_, i) => i !== index) })}>Remove</button></td>}
              </tr>
            ))}</tbody>
          </table>
          {errors.line_items && <p role="alert">{errors.line_items}</p>}
          {editable && <>
            <button onClick={() => setFields({ ...fields, line_items: [...rows, {}] })}>Add line</button>
            <button onClick={() => save(false)}>Save draft</button>
            <button onClick={() => save(true)}>{active.status === 'rejected' ? 'Resubmit' : 'Submit'}</button>
          </>}
          {canDecide && <>
            <label>Rejection reason <textarea maxLength={1000} value={remark} onChange={(event) => setRemark(event.target.value)} /></label>
            <button onClick={() => decide('approve')}>Approve</button>
            <button disabled={!remark.trim()} onClick={() => decide('reject')}>Reject</button>
          </>}
          <h3>Action history</h3>
          <ul>{active.history.map((entry, index) => <li key={index}>
            {entry.action} · {entry.actor_email || entry.actor_id} · {new Date(entry.occurred_at).toLocaleString()}
            {entry.remark && ` · ${entry.remark}`}
          </li>)}</ul>
        </article>
      )}
    </fieldset>
  );
}
