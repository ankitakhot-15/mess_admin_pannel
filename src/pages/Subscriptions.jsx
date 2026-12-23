import { useEffect, useState } from 'react';
import { admin } from '../api/client';
import { asList, idOf, useApi } from '../hooks/useApi';
import { useRun } from '../context/ToastContext';
import { Badge, Button, Card, DataTable, Field, FilterBar, Modal, PageHeader, Pagination, Spinner } from '../components/ui';

const plans = ['DAY', 'WEEK', 'MONTH'];
const ref = (o) => o.orderNumber || String(idOf(o)).slice(-6).toUpperCase();

async function loadSubscriptions(params) {
  try {
    return await admin.subscriptions(params);
  } catch (error) {
    if (error.status !== 404) throw error;
    const orders = await admin.orders({
      pincode: params.pincode,
      search: params.search,
      page: params.page,
      limit: params.limit,
    });
    return {
      ...orders,
      data: asList(orders.data).filter((order) => plans.includes(String(order.plan).toUpperCase())),
      meta: { ...orders.meta, subscriptionApiFallback: true },
    };
  }
}

async function loadSubscription(id) {
  try {
    return await admin.subscription(id);
  } catch (error) {
    if (error.status !== 404) throw error;
    const order = await admin.order(id);
    return { ...order, data: { ...order.data, subscriptionApiFallback: true } };
  }
}

function SubscriptionDetail({ subscription, onClose }) {
  const run = useRun();
  const [renew, setRenew] = useState(false);
  const [plan, setPlan] = useState(subscription.plan || 'WEEK');
  const [paymentMethod, setPaymentMethod] = useState('ONLINE');
  const [renewBusy, setRenewBusy] = useState(false);
  const detail = useApi(() => loadSubscription(idOf(subscription)), [idOf(subscription)]);
  const data = detail.data?.subscription ? detail.data.subscription : (detail.data || subscription);
  const fallback = Boolean(data.subscriptionApiFallback);
  const pauseHistory = data.pauseHistory || data.pauses || data.subscription?.pauseHistory || [];
  const pausedDays = data.totalPausedDays ?? data.subscription?.totalPausedDays;
  const subscriptionStatus = fallback ? 'UNKNOWN' : data.subscriptionStatus || data.status || 'ACTIVE';
  const renewalAvailable = !fallback && data.renewalAvailable !== false;

  const submitRenewal = async (e) => {
    e.preventDefault();
    setRenewBusy(true);
    const ok = await run(
      () => admin.renewSubscription(idOf(subscription), { plan, paymentMethod }),
      'Renewal order created',
    );
    setRenewBusy(false);
    if (ok) detail.reload();
  };

  return (
    <Modal title={`Subscription #${ref(subscription)}`} onClose={onClose} wide>
      {detail.loading ? <div className="center"><Spinner /></div> : <>
      {fallback && <p className="subscription-note">The deployed backend does not have the admin subscription endpoints yet. Showing linked order information only; pause history and renewal status are unavailable.</p>}
      <dl className="kv">
        <dt>Customer</dt><dd>{data.customerName || subscription.customerName} <small>{data.customerMobile || subscription.customerMobile}</small></dd>
        <dt>Mess</dt><dd>{data.mavshiName || subscription.mavshiName || '-'}</dd>
        <dt>Plan</dt><dd>{data.plan || subscription.plan || '-'}</dd>
        <dt>Period</dt><dd>{data.startDate || subscription.startDate || '-'} to {data.endDate || subscription.endDate || '-'}</dd>
        <dt>Status</dt><dd><Badge value={subscriptionStatus} /></dd>
        <dt>Paused days</dt><dd>{pausedDays ?? '-'}</dd>
        <dt>Renewal</dt><dd>{fallback ? 'Unknown until the subscription API is deployed' : <Badge value={renewalAvailable ? 'Available' : 'Not available'} />}</dd>
      </dl>
      <h3>Pause history</h3>
      {fallback ? <p className="muted">Pause history is not available from the orders endpoint.</p> : pauseHistory.length ? (
        <DataTable rows={pauseHistory} empty="No scheduled pauses." columns={[
          { header: 'Date', render: (p) => p.pauseStartDate || p.startDate || '-' },
          { header: 'End date', render: (p) => p.pauseEndDate || p.endDate || '-' },
          { header: 'Status', render: (p) => <Badge value={p.status} /> },
          { header: 'Days', render: (p) => p.pausedDays ?? 1 },
          { header: 'Extension', render: (p) => p.extensionApplied ? 'Applied' : 'Pending' },
        ]} />
      ) : <p className="muted">No pause history is available for this subscription.</p>}
      {renew && (
        <form className="form" onSubmit={submitRenewal}>
          <h3>Renew subscription</h3>
          <div className="grid2">
            <Field label="Plan" type="select" value={plan} onChange={(e) => setPlan(e.target.value)}
              options={plans.map((p) => ({ value: p, label: p }))} />
            <Field label="Payment" type="select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}
              options={[{ value: 'ONLINE', label: 'ONLINE' }, { value: 'COD', label: 'COD' }]} />
          </div>
          <div className="actions">
            <Button type="button" variant="ghost" onClick={() => setRenew(false)}>Cancel</Button>
            <Button loading={renewBusy}>Create renewal</Button>
          </div>
        </form>
      )}
      {!fallback && !renew && <div className="actions"><Button variant="ghost" onClick={() => setRenew(true)} disabled={!renewalAvailable}>Renew subscription</Button></div>}
      </>}
    </Modal>
  );
}

function CreateSubscription({ onClose, onDone }) {
  const run = useRun();
  const customers = useApi(() => admin.users({ role: 'CUSTOMER', status: 'ACTIVE', page: 1, limit: 100 }), []);
  const mavshis = useApi(() => admin.mavshis({ status: 'ACTIVE', page: 1, limit: 100 }), []);
  const [customerId, setCustomerId] = useState('');
  const [mavshiId, setMavshiId] = useState('');
  const [plan, setPlan] = useState('WEEK');
  const [startDate, setStartDate] = useState('');
  const [deliveryTime, setDeliveryTime] = useState('12:30');
  const [paymentMethod, setPaymentMethod] = useState('ONLINE');
  const [menuItemId, setMenuItemId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [menu, setMenu] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setMenu([]);
    setMenuItemId('');
    if (!mavshiId) return () => { live = false; };
    admin.mavshi(mavshiId).then((r) => live && setMenu(asList(r.data?.menu))).catch(() => live && setMenu([]));
    return () => { live = false; };
  }, [mavshiId]);

  const selectedCustomer = asList(customers.data).find((c) => idOf(c) === customerId);
  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = {
      customerId,
      order: {
        mavshiId,
        plan,
        startDate,
        deliveryTime,
        items: [{ menuItemId, quantity: Number(quantity) }],
        delivery: {
          address: selectedCustomer?.address || '',
          pincode: selectedCustomer?.pincode || '',
          areaName: selectedCustomer?.areaName || '',
        },
        paymentMethod,
      },
    };
    const ok = await run(() => admin.createSubscription(body), 'Subscription created');
    setBusy(false);
    if (ok) onDone();
  };

  return (
    <Modal title="Create paid subscription" onClose={onClose} wide>
      <form className="form" onSubmit={create}>
        <div className="grid2">
          <Field label="Customer" type="select" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required
            options={[{ value: '', label: 'Select customer' }, ...asList(customers.data).map((c) => ({ value: idOf(c), label: `${c.fullName} (${c.mobile})` }))]} />
          <Field label="Mess" type="select" value={mavshiId} onChange={(e) => setMavshiId(e.target.value)} required
            options={[{ value: '', label: 'Select mess' }, ...asList(mavshis.data).map((m) => ({ value: idOf(m), label: m.messName || m.fullName }))]} />
          <Field label="Plan" type="select" value={plan} onChange={(e) => setPlan(e.target.value)}
            options={plans.map((p) => ({ value: p, label: p }))} />
          <Field label="Payment" type="select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}
            options={[{ value: 'ONLINE', label: 'ONLINE' }, { value: 'COD', label: 'COD' }]} />
          <Field label="Start date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
          <Field label="Delivery time" type="time" value={deliveryTime} onChange={(e) => setDeliveryTime(e.target.value)} required />
          <Field label="Menu item" type="select" value={menuItemId} onChange={(e) => setMenuItemId(e.target.value)} required
            options={[{ value: '', label: menu.length ? 'Select menu item' : 'Select a mess first' }, ...menu.map((item) => ({ value: idOf(item), label: item.name }))]} />
          <Field label="Quantity" type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
        </div>
        {(customers.error || mavshis.error) && <div className="error-box">{customers.error || mavshis.error}</div>}
        <div className="actions"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy}>Create subscription</Button></div>
      </form>
    </Modal>
  );
}

export default function Subscriptions() {
  const [f, setF] = useState({ status: '', plan: '', search: '', pincode: '' });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const { data, meta, loading, error, reload } = useApi(
    () => loadSubscriptions({ status: f.status, plan: f.plan, pincode: f.pincode, search: f.search, page, limit: 10 }),
    [f, page],
  );

  const fallback = Boolean(meta?.subscriptionApiFallback);
  const subscriptions = asList(data).filter((r) => !f.plan || String(r.plan).toUpperCase() === f.plan);
  const close = () => setSelected(null);
  const doneCreating = () => { setCreating(false); reload(); };

  return (
    <>
      <PageHeader title="Subscriptions" sub="Customer meal-plan orders, pauses and renewals">
        {!fallback && <Button onClick={() => setCreating(true)}>Create subscription</Button>}
      </PageHeader>
      <Card>
        {fallback && <p className="subscription-note">Admin subscription routes are not deployed on this backend yet. Showing meal-plan orders as a temporary fallback; subscription-status filtering, pause history, create, and renew actions require the backend update.</p>}
        <FilterBar values={f} onChange={(v) => { setF(v); setPage(1); }} filters={[
          { name: 'status', label: 'Status', type: 'select', options: [{ value: '', label: 'All statuses' }, ...['ACTIVE', 'PAUSED', 'EXPIRED', 'CANCELLED'].map((s) => ({ value: s, label: s }))] },
          { name: 'plan', label: 'Plan', type: 'select', options: [{ value: '', label: 'All plans' }, ...plans.map((p) => ({ value: p, label: p }))] },
          { name: 'pincode', label: 'Pincode', maxLength: 6 },
          { name: 'search', label: 'Search', placeholder: 'Order no., customer, mess' },
        ]} />
        <DataTable
          columns={[
            { header: 'Subscription', render: (r) => <b>#{ref(r)}</b> },
            { header: 'Customer', render: (r) => <>{r.customerName}<small>{r.customerMobile}</small></> },
            { header: 'Mess', render: (r) => r.mavshiName || '-' },
            { header: 'Plan', render: (r) => r.plan || '-' },
            { header: 'Period', render: (r) => <>{r.startDate || '-'}<small>to {r.endDate || '-'}</small></> },
            { header: fallback ? 'Order status' : 'Status', render: (r) => <Badge value={fallback ? r.status : r.subscriptionStatus || r.subscription?.status || 'UNKNOWN'} /> },
            { header: 'Paused', render: (r) => fallback ? '-' : r.totalPausedDays ?? r.subscription?.totalPausedDays ?? 0 },
            { header: 'Renewal', render: (r) => fallback ? '-' : <Badge value={r.renewalAvailable ? 'Available' : 'Not available'} /> },
            { header: 'Actions', render: (r) => <Button size="sm" variant="ghost" onClick={() => setSelected(r)}>View</Button> },
          ]}
          rows={subscriptions}
          loading={loading}
          error={error}
          onRetry={reload}
          empty="No meal-plan subscriptions found."
        />
        <Pagination meta={meta} page={page} onPage={setPage} />
      </Card>
      {creating && <CreateSubscription onClose={() => setCreating(false)} onDone={doneCreating} />}
      {selected && <SubscriptionDetail subscription={selected} onClose={close} />}
    </>
  );
}
