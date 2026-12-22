import { useState } from 'react';
import { CalendarDays, CircleCheck, Clock3, Download, MapPin, ReceiptText } from 'lucide-react';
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
  const [payment, setPayment] = useState('all');
  const shown = orders?.filter((order) => payment === 'all' || (order.payment_status === 'paid' ? 'paid' : 'pending') === payment);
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
    <div className="owner-page stack">
      {toastEl}
      <div className="owner-heading">
        <h1>{t('Order History')}</h1>
      </div>
      {!orders ? <Spinner /> : orders.length === 0 ? (
        <div className="owner-empty">
          <ReceiptText size={34} aria-hidden />
          <h2>No orders yet.</h2>
          <p>Orders appear here with payment advice.</p>
        </div>
      ) : (
        <>
          <div className="order-filters" role="group" aria-label={t('Order History')}>
            {Object.entries({ all: 'All', pending: 'Payment pending', paid: 'Paid' }).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={payment === key} onClick={() => setPayment(key)}>{t(label)}</button>
            ))}
          </div>
          {!shown.length && <p className="owner-empty" role="status">No matching orders.</p>}
          {shown.map((o) => {
            const paid = o.payment_status === 'paid';
            const PaymentIcon = paid ? CircleCheck : Clock3;
            return (
              <article key={o.id} className="owner-order">
                <div className="row between wrap-r">
                  <span className="small muted">{t('Order')} <span data-no-translate>{o.order_no}</span></span>
                  <Chip kind={statusKind(o.order_status)}>{ORDER_LABEL[o.order_status]}</Chip>
                </div>
                <div className="row between wrap-r">
                  <h2>{name(o.equipment_id)}</h2>
                  <strong className="order-amount">{fmtMoney(o.amount)}</strong>
                </div>
                {(o.site_city || o.site_type) && (
                  <div className="row small muted"><MapPin size={16} aria-hidden />{[o.site_city, o.site_type].filter(Boolean).join(' · ')}</div>
                )}
                {(o.start_date || o.end_date) && (
                  <div className="row small muted"><CalendarDays size={16} aria-hidden />{[o.start_date, o.end_date].filter(Boolean).map(fmtDate).join(' – ')}</div>
                )}
                <div className="row between wrap-r order-payment">
                  <strong className={paid ? 'paid' : ''}><PaymentIcon size={17} aria-hidden />{paid ? t('Paid') : t('Payment pending')}</strong>
                  {paid && (o.advice_path
                    ? <button type="button" className="btn small" disabled={!!busy} aria-busy={busy === o.id} onClick={() => download(o)}>
                        <Download size={16} aria-hidden />{t('Download advice')}
                      </button>
                    : <span className="small muted">Payment advice is being prepared.</span>)}
                </div>
              </article>
            );
          })}
        </>
      )}
    </div>
  );
}
