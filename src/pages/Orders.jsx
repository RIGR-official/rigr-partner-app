import { useState } from 'react';
import { db } from '../lib/db.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { t, useLang } from '../lib/i18n.js';
import { Chip, Spinner, fmtDate, fmtMoney, statusKind, useToast } from '../components/ui.jsx';

const ORDER_LABEL = { confirmed: 'Confirmed', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' };

export default function Orders() {
  useLang();
  const { profile } = useAuth();
  const { rows: orders } = useRows('orders', { eq: { owner_id: profile.id }, order: ['created_at', false], limit: 20 });
  const { rows: machines } = useRows('equipment', { eq: { owner_id: profile.id } });
  const [, setToast, toastEl] = useToast();
  const [busy, setBusy] = useState('');
  const name = (id) => machines?.find((m) => m.id === id)?.make_model || 'Machine';
  const download = async (o) => {
    setBusy(o.id);
    try {
      // A short-lived link is made at the moment of the tap, so nothing permanent is ever shared.
      const url = await db.url('owner-docs', o.advice_path);
      if (!url) throw new Error('not ready');
      window.open(url, '_blank', 'noopener');
    } catch { setToast('The advice is not ready yet. Please try again later.'); }
    setBusy('');
  };
  return (
    <div className="stack">
      {toastEl}
      <h1>{t('Order History')}</h1>
      <p className="small muted">The renter's name is not shown. RIGR handles the renter and sends you the payment advice.</p>
      {!orders ? <Spinner /> : orders.length === 0 ? (
        <div className="card center"><p><strong>No orders yet.</strong></p><p className="small muted">When RIGR places one of your machines on hire, it shows up here with its payment advice.</p></div>
      ) : orders.map((o) => (
        <article key={o.id} className="card stack">
          <div className="row between"><strong>Order {o.order_no}</strong><strong>{fmtMoney(o.amount)}</strong></div>
          <div className="small">{name(o.equipment_id)}{o.site_city ? ` · ${o.site_city}` : ''}{o.site_type ? ` · ${o.site_type}` : ''}</div>
          <div className="small muted">{fmtDate(o.start_date)}{o.end_date ? ` to ${fmtDate(o.end_date)}` : ''}</div>
          <div className="row wrap-r"><Chip kind={statusKind(o.order_status)}>{ORDER_LABEL[o.order_status]}</Chip><Chip kind={o.payment_status === 'paid' ? 'ok' : 'warn'}>{o.payment_status === 'paid' ? 'Paid' : 'Payment pending'}</Chip></div>
          {o.payment_status === 'paid' && (o.advice_path
            ? <button className="btn small" disabled={busy === o.id} onClick={() => download(o)}>{busy === o.id ? '...' : t('Download advice')}</button>
            : <p className="small muted">Payment advice is being prepared.</p>)}
        </article>
      ))}
    </div>
  );
}
