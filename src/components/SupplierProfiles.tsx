'use client';
// Supplier Profiles panel for the Sari School Supplies admin page (TypeScript version).
// The admin page passes in its Supabase client:  <SupplierProfiles supabase={supabase} />
// Needs the "suppliers" table from procurement_schema_v2.sql + supplier_profiles.sql.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Supplier = {
  id: string;
  supplier_name: string;
  contact_person: string | null;
  contact_no: string | null;
  email: string | null;
  address: string | null;
  categories_supplied: string | null;
  notes: string | null;
  is_active: boolean;
};

type FieldKey =
  | 'supplier_name' | 'contact_person' | 'contact_no' | 'email'
  | 'address' | 'categories_supplied' | 'notes';
type FormState = Record<FieldKey, string> & { id?: string };
type Field = { key: FieldKey; label: string; required?: boolean; type?: string; wide?: boolean; area?: boolean };

const FIELDS: Field[] = [
  { key: 'supplier_name', label: 'Supplier name', required: true },
  { key: 'contact_person', label: 'Contact person' },
  { key: 'contact_no', label: 'Contact number', type: 'tel' },
  { key: 'email', label: 'Email', type: 'email' },
  { key: 'address', label: 'Address', wide: true },
  { key: 'categories_supplied', label: 'Items supplied (example: Notebooks, Filler Paper)', wide: true },
  { key: 'notes', label: 'Notes (delivery days, payment terms)', wide: true, area: true },
];

const EMPTY: FormState = {
  supplier_name: '', contact_person: '', contact_no: '', email: '',
  address: '', categories_supplied: '', notes: '',
};

function friendly(error: { code?: string; message: string }): string {
  if (error.code === '23505') return 'A supplier with this name already exists.';
  if (error.code === '42501') return 'You do not have permission. Check that your email is in admin_users.';
  if (error.code === '42P01') return 'The suppliers table is missing. Run procurement_schema_v2.sql in Supabase first.';
  return error.message;
}

export default function SupplierProfiles({ supabase }: { supabase: SupabaseClient | null }) {
  const [rows, setRows] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [form, setForm] = useState<FormState | null>(null); // null = form closed
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) { setLoading(false); return; }
    setLoading(true);
    const { data, error: err } = await supabase.from('suppliers').select('*').order('supplier_name');
    if (err) setError(friendly(err));
    else setRows((data as Supplier[]) || []);
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (!showInactive && !r.is_active) return false;
      if (!q) return true;
      return [r.supplier_name, r.contact_person, r.categories_supplied]
        .filter(Boolean).join(' ').toLowerCase().includes(q);
    });
  }, [rows, query, showInactive]);

  function openEdit(r: Supplier) {
    setError('');
    setForm({
      id: r.id,
      supplier_name: r.supplier_name || '',
      contact_person: r.contact_person || '',
      contact_no: r.contact_no || '',
      email: r.email || '',
      address: r.address || '',
      categories_supplied: r.categories_supplied || '',
      notes: r.notes || '',
    });
  }

  async function save() {
    if (!form || !supabase) return;
    if (!form.supplier_name.trim()) { setError('Enter the supplier name.'); return; }
    setSaving(true);
    setError('');
    const { id, ...fields } = form;
    const payload = {
      ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.trim() || null])),
      updated_at: new Date().toISOString(),
    };
    const { error: err } = id
      ? await supabase.from('suppliers').update(payload).eq('id', id)
      : await supabase.from('suppliers').insert(payload);
    setSaving(false);
    if (err) { setError(friendly(err)); return; }
    setForm(null);
    void load();
  }

  async function toggleActive(r: Supplier) {
    if (!supabase) return;
    setError('');
    const { error: err } = await supabase
      .from('suppliers')
      .update({ is_active: !r.is_active, updated_at: new Date().toISOString() })
      .eq('id', r.id);
    if (err) setError(friendly(err));
    else void load();
  }

  if (!supabase) {
    return (
      <section className="sp-wrap">
        <style>{css}</style>
        <p className="sp-muted">Suppliers need the live Supabase connection. Add your Supabase keys to .env.local, then reload.</p>
      </section>
    );
  }

  return (
    <section className="sp-wrap" aria-labelledby="sp-title">
      <style>{css}</style>
      <header className="sp-head">
        <div>
          <h2 id="sp-title">Suppliers</h2>
          <p>Who to contact when stock needs replenishing.</p>
        </div>
        <button type="button" className="sp-btn sp-primary" onClick={() => { setError(''); setForm({ ...EMPTY }); }}>
          + Add Supplier
        </button>
      </header>

      {error && <p role="alert" className="sp-error">{error}</p>}

      {form && (
        <form className="sp-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <h3>{form.id ? 'Edit supplier' : 'New supplier'}</h3>
          <div className="sp-grid">
            {FIELDS.map((f) => (
              <label key={f.key} className={f.wide ? 'sp-wide' : ''}>
                <span>{f.label}{f.required ? ' *' : ''}</span>
                {f.area ? (
                  <textarea rows={2} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                ) : (
                  <input type={f.type || 'text'} value={form[f.key]} required={f.required}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                )}
              </label>
            ))}
          </div>
          <div className="sp-actions">
            <button type="submit" className="sp-btn sp-primary" disabled={saving}>{saving ? 'Saving...' : 'Save supplier'}</button>
            <button type="button" className="sp-btn" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      )}

      <div className="sp-tools">
        <input type="search" placeholder="Search by name, contact or item" aria-label="Search suppliers"
          value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="sp-check">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Show inactive
        </label>
      </div>

      {loading ? <p className="sp-muted">Loading suppliers...</p> : visible.length === 0 ? (
        <p className="sp-muted">No suppliers yet. Select Add Supplier to create the first profile.</p>
      ) : (
        <ul className="sp-list">
          {visible.map((r) => (
            <li key={r.id} className={r.is_active ? '' : 'sp-off'}>
              <div className="sp-main">
                <strong>{r.supplier_name}</strong>
                {!r.is_active && <em>Inactive</em>}
                <span>{[r.contact_person, r.contact_no, r.email].filter(Boolean).join(', ') || 'No contact details yet'}</span>
                {r.categories_supplied && <span className="sp-items">Supplies: {r.categories_supplied}</span>}
                {r.address && <span className="sp-muted">{r.address}</span>}
                {r.notes && <span className="sp-muted">{r.notes}</span>}
              </div>
              <div className="sp-actions">
                <button type="button" className="sp-btn" onClick={() => openEdit(r)}>Edit</button>
                <button type="button" className="sp-btn" onClick={() => void toggleActive(r)}>
                  {r.is_active ? 'Deactivate' : 'Reactivate'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const css = `
.sp-wrap{--g:var(--green,#1f3d30);--ink:var(--green,#1c2a24);--mut:var(--muted,#68766e);--line:#e1e4de;--tint:#eef3ef;color:var(--ink);max-width:880px;margin:0 auto;padding:24px 16px}
.sp-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;margin-bottom:16px}
.sp-head h2{font-family:Georgia,'Times New Roman',serif;font-size:28px;font-weight:500;margin:0 0 4px}
.sp-head p,.sp-muted{color:var(--mut);margin:0;font-size:14px}
.sp-btn{font:inherit;font-size:14px;padding:8px 14px;border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:8px;cursor:pointer}
.sp-btn:hover{background:var(--tint)}
.sp-primary{background:var(--g);border-color:var(--g);color:#fff;font-weight:600}
.sp-primary:hover{background:#17332a}
.sp-btn:disabled{opacity:.6;cursor:wait}
.sp-btn:focus-visible,.sp-wrap input:focus-visible,.sp-wrap textarea:focus-visible{outline:2px solid var(--g);outline-offset:2px}
.sp-error{background:#fbeceb;color:#8a2a22;border:1px solid #efc7c3;border-radius:8px;padding:10px 12px;font-size:14px}
.sp-form{background:#fff;border:1px solid var(--line);border-radius:10px;padding:18px;margin-bottom:20px}
.sp-form h3{font-family:Georgia,serif;font-weight:500;font-size:20px;margin:0 0 14px}
.sp-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.sp-grid label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--mut)}
.sp-wide{grid-column:1/-1}
.sp-wrap input[type=text],.sp-wrap input[type=tel],.sp-wrap input[type=email],.sp-wrap input[type=search],.sp-wrap textarea{font:inherit;font-size:15px;color:var(--ink);padding:9px 10px;border:1px solid var(--line);border-radius:8px;background:#fff}
.sp-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
.sp-tools{display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
.sp-tools input[type=search]{flex:1;min-width:220px}
.sp-check{display:flex;gap:6px;align-items:center;font-size:14px;color:var(--mut)}
.sp-list{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:10px;background:#fff}
.sp-list li{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:14px 16px;border-bottom:1px solid var(--line)}
.sp-list li:last-child{border-bottom:0}
.sp-main{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:14px}
.sp-main strong{font-size:16px}
.sp-main em{font-style:normal;font-size:12px;color:#8a2a22}
.sp-items{color:var(--g);font-weight:600}
.sp-off{background:#f7f7f5}
.sp-list .sp-actions{margin-top:0;align-self:center}
@media (max-width:560px){.sp-grid{grid-template-columns:1fr}}
`;
