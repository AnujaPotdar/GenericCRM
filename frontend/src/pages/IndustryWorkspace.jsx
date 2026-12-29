import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';

export default function IndustryWorkspace({ salesOnly = false }) {
  const { tenantId } = useParams();
  const [industry, setIndustry] = useState(null);
  const [categoryId, setCategoryId] = useState('');
  const [values, setValues] = useState({});
  const [pricingConfig, setPricingConfig] = useState({});
  const [menuProducts, setMenuProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [restaurantOrders, setRestaurantOrders] = useState([]);
  const [orderForm, setOrderForm] = useState({ orderType: 'dine-in', tableNumber: '', customerId: '', notes: '', discountPercent: '0' });
  const [menuLine, setMenuLine] = useState({ productId: '', quantity: '1', notes: '', variant: {} });
  const [orderItems, setOrderItems] = useState([]);
  const [invoiceCustomers, setInvoiceCustomers] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(false);
  const [pricingSaved, setPricingSaved] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [response, pricingResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/industry`),
        api.get(`/tenants/${tenantId}/pricing`)
      ]);
      setIndustry(response.data.industry);
      setCategoryId(response.data.categoryId || '');
      setValues(response.data.configuration?.values || {});
      setPricingConfig(pricingResponse.data.configuration || {});
      if (response.data.categoryId === 'restaurant') {
        const [productsResponse, customersResponse, ordersResponse] = await Promise.all([
          api.get(`/tenants/${tenantId}/products`),
          api.get(`/tenants/${tenantId}/customers`),
          api.get(`/tenants/${tenantId}/restaurant/orders`)
        ]);
        setMenuProducts(productsResponse.data.products.filter((product) => product.status !== 'inactive'));
        setCustomers(customersResponse.data.customers.filter((customer) => customer.status !== 'inactive'));
        setRestaurantOrders(ordersResponse.data.orders);
      } else {
        setMenuProducts([]);
        setCustomers([]);
        setRestaurantOrders([]);
      }
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [tenantId]);

  async function save(event) {
    event.preventDefault();
    try {
      await api.put(`/tenants/${tenantId}/industry/configuration`, { configuration: values });
      setSaved(true);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function savePricing(event) {
    event.preventDefault();
    try {
      const response = await api.put(`/tenants/${tenantId}/pricing`, { configuration: pricingConfig });
      setPricingConfig(response.data.configuration);
      setPricingSaved(true);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  function updatePricing(key, value) {
    setPricingConfig((current) => ({ ...current, [key]: value }));
    setPricingSaved(false);
  }

  function addOrderItem(event) {
    event.preventDefault();
    const product = menuProducts.find((item) => item.id === menuLine.productId);
    const quantity = Number(menuLine.quantity);
    if (!product || !Number.isFinite(quantity) || quantity <= 0) {
      setError('Choose an active menu item and a positive quantity.');
      return;
    }
    setOrderItems((current) => [...current, {
      productId: product.id,
      name: product.name,
      quantity,
      variant: menuLine.variant,
      notes: menuLine.notes.trim()
    }]);
    setMenuLine({ productId: '', quantity: '1', notes: '', variant: {} });
    setError('');
  }

  async function createRestaurantOrder(event) {
    event.preventDefault();
    if (orderItems.length === 0) {
      setError('Add at least one menu item to the kitchen ticket.');
      return;
    }
    try {
      await api.post(`/tenants/${tenantId}/restaurant/orders`, {
        ...orderForm,
        discountPercent: Number(orderForm.discountPercent || 0),
        items: orderItems.map(({ productId, quantity, notes, variant }) => ({ productId, quantity, notes, variant }))
      });
      setOrderItems([]);
      setOrderForm({ orderType: 'dine-in', tableNumber: '', customerId: '', notes: '', discountPercent: '0' });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function updateOrderStatus(orderId, status) {
    try {
      await api.patch(`/tenants/${tenantId}/restaurant/orders/${orderId}/status`, { status });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function createInvoiceDraft(order) {
    const customerId = invoiceCustomers[order.id] || order.customerId || '';
    if (!customerId) {
      setError('Select a customer before creating the invoice draft.');
      return;
    }
    try {
      const response = await api.post(`/tenants/${tenantId}/restaurant/orders/${order.id}/invoice`, { customerId });
      await load();
      setError(`Invoice draft ${response.data.invoice.reference} created. Review and post it in Sales & Invoices.`);
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  const nextStatus = { queued: 'preparing', preparing: 'ready', ready: 'served' };

  if (!industry) {
    return <main className="module-page"><p className="eyebrow">Industry extension</p><h1>Industry workspace</h1>{error && <p className="setup-error">{error}</p>}</main>;
  }

  return (
    <main className="module-page industry-page">
      <p className="eyebrow">{salesOnly ? 'Sales module' : 'Industry extension'}</p>
      <h1>{salesOnly ? 'Restaurant Sales & Kitchen' : industry.name}</h1>
      {!salesOnly && <p className="industry-category">Stored category: {categoryId}</p>}
      {!salesOnly && <p>Configure fields and workflows for this tenant's industry extension.</p>}
      {!salesOnly && industry.complianceNote && <div className="industry-note">{industry.complianceNote}</div>}

      {!salesOnly && <><form className="industry-form" onSubmit={save}>
        {industry.fields.map((field) => (
          <label key={field.key}>
            {field.label}
            {field.type === 'select'
              ? <Select loading={loading} value={values[field.key] || ''} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}>
                  <option value="">Select</option>
                  {field.options.map((option) => <option key={option}>{option}</option>)}
                </Select>
              : field.type === 'boolean'
                ? <input type="checkbox" checked={Boolean(values[field.key])} onChange={(event) => setValues({ ...values, [field.key]: event.target.checked })} />
                : <input type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} value={values[field.key] || ''} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })} />}
          </label>
        ))}
        <button type="submit">Save configuration</button>
        {saved && <span className="saved-state">Saved</span>}
      </form>

      <section className="pricing-configuration">
        <h2>Pricing configuration</h2>
        <p>These tenant-specific settings are applied by the server to new sales and bookings.</p>
        <form className="industry-form pricing-config-form" onSubmit={savePricing}>
          {categoryId === 'jewellery' && (
            <>
              {['gold', 'silver', 'platinum', 'mixed'].map((metal) => (
                <label key={metal}>{metal[0].toUpperCase() + metal.slice(1)} rate per gram
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={pricingConfig.metalRates?.[metal] ?? 0}
                    onChange={(event) => updatePricing('metalRates', {
                      ...(pricingConfig.metalRates || {}),
                      [metal]: event.target.value
                    })}
                  />
                </label>
              ))}
              <label>Making charge mode
                <Select value={pricingConfig.makingChargeMode || 'fixed'} onChange={(event) => updatePricing('makingChargeMode', event.target.value)}>
                  <option value="fixed">Fixed amount</option><option value="percentage">Percentage of metal value</option>
                </Select>
              </label>
            </>
          )}
          {categoryId === 'hotel' && (
            <>
              {(pricingConfig.seasonalRates || []).map((season, index) => (
                <div className="hotel-season-rate" key={`${season.name}-${index}`}>
                  <input required aria-label="Season name" placeholder="Season name" value={season.name} onChange={(event) => {
                    const seasonalRates = [...pricingConfig.seasonalRates];
                    seasonalRates[index] = { ...season, name: event.target.value };
                    updatePricing('seasonalRates', seasonalRates);
                  }} />
                  <input required type="date" aria-label="Season start" value={season.startDate} onChange={(event) => {
                    const seasonalRates = [...pricingConfig.seasonalRates];
                    seasonalRates[index] = { ...season, startDate: event.target.value };
                    updatePricing('seasonalRates', seasonalRates);
                  }} />
                  <input required type="date" aria-label="Season end" value={season.endDate} onChange={(event) => {
                    const seasonalRates = [...pricingConfig.seasonalRates];
                    seasonalRates[index] = { ...season, endDate: event.target.value };
                    updatePricing('seasonalRates', seasonalRates);
                  }} />
                  <input required type="number" min="0" step="0.01" aria-label="Season nightly rate" placeholder="Nightly rate" value={season.nightlyRate} onChange={(event) => {
                    const seasonalRates = [...pricingConfig.seasonalRates];
                    seasonalRates[index] = { ...season, nightlyRate: event.target.value };
                    updatePricing('seasonalRates', seasonalRates);
                  }} />
                  <button type="button" className="secondary-button" onClick={() => updatePricing('seasonalRates', pricingConfig.seasonalRates.filter((_, currentIndex) => currentIndex !== index))}>Remove</button>
                </div>
              ))}
              <button type="button" className="secondary-button" onClick={() => updatePricing('seasonalRates', [
                ...(pricingConfig.seasonalRates || []),
                { name: '', startDate: '', endDate: '', nightlyRate: '' }
              ])}>Add seasonal rate</button>
            </>
          )}
          {categoryId === 'restaurant' && (
            <>
              <label>Service charge (%)
                <input required type="number" min="0" max="100" step="0.01" value={pricingConfig.serviceChargePercent ?? 0} onChange={(event) => updatePricing('serviceChargePercent', event.target.value)} />
              </label>
              <label>Menu variant attributes (comma-separated)
                <input
                  placeholder="size, color"
                  value={(pricingConfig.variantAttributes || []).join(', ')}
                  onChange={(event) => updatePricing('variantAttributes', event.target.value.split(',').map((value) => value.trim()).filter(Boolean))}
                />
              </label>
            </>
          )}
          {!['jewellery', 'hotel', 'restaurant'].includes(categoryId) && (
            <label>Variant attributes (comma-separated)
              <input
                placeholder="size, color, brand"
                value={(pricingConfig.variantAttributes || []).join(', ')}
                onChange={(event) => updatePricing('variantAttributes', event.target.value.split(',').map((value) => value.trim()).filter(Boolean))}
              />
            </label>
          )}
          <button type="submit">Save pricing configuration</button>
          {pricingSaved && <span className="saved-state">Pricing saved</span>}
        </form>
      </section>

      <section className="workflow-list">
        <h2>Available workflows</h2>
        {industry.workflows.length
          ? industry.workflows.map((workflow) => <div key={workflow}>{workflow}</div>)
          : <p className="empty-state">No industry-specific workflows configured.</p>}
      </section>
      </>}
      {categoryId === 'restaurant' && (
        <section className="restaurant-workspace">
          <div className="restaurant-heading">
            <div><p className="eyebrow">Restaurant operations</p><h2>Kitchen orders</h2></div>
            <span>{restaurantOrders.filter((order) => !['served', 'cancelled'].includes(order.status)).length} active tickets</span>
          </div>
          <form className="restaurant-order-form" onSubmit={createRestaurantOrder}>
            <label>Service<Select value={orderForm.orderType} onChange={(event) => setOrderForm({ ...orderForm, orderType: event.target.value })}><option value="dine-in">Dine-in</option><option value="takeaway">Takeaway</option><option value="delivery">Delivery</option></Select></label>
            {orderForm.orderType === 'dine-in' && <label>Table<input required maxLength="30" value={orderForm.tableNumber} onChange={(event) => setOrderForm({ ...orderForm, tableNumber: event.target.value })} /></label>}
            <label>Customer (optional)<Select loading={loading} value={orderForm.customerId} onChange={(event) => setOrderForm({ ...orderForm, customerId: event.target.value })}><option value="">Walk-in / choose later</option>{customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}</option>)}</Select></label>
            <label>Order note<input maxLength="500" value={orderForm.notes} onChange={(event) => setOrderForm({ ...orderForm, notes: event.target.value })} /></label>
            <label>Discount (%)<input type="number" min="0" max="100" step="0.01" value={orderForm.discountPercent} onChange={(event) => setOrderForm({ ...orderForm, discountPercent: event.target.value })} /></label>
            <div className="restaurant-menu-line">
              <Select loading={loading} aria-label="Menu item" value={menuLine.productId} onChange={(event) => setMenuLine({ ...menuLine, productId: event.target.value })}><option value="">Menu item</option>{menuProducts.map((product) => <option value={product.id} key={product.id}>{product.name} · {Number(product.price).toFixed(2)}</option>)}</Select>
              <input aria-label="Quantity" type="number" min="0.01" step="0.01" value={menuLine.quantity} onChange={(event) => setMenuLine({ ...menuLine, quantity: event.target.value })} />
              <input aria-label="Item note" maxLength="300" placeholder="Item note" value={menuLine.notes} onChange={(event) => setMenuLine({ ...menuLine, notes: event.target.value })} />
              {(pricingConfig.variantAttributes || []).map((attribute) => <input key={attribute} aria-label={`Menu ${attribute}`} placeholder={attribute} value={menuLine.variant[attribute] || ''} onChange={(event) => setMenuLine({
                ...menuLine,
                variant: { ...menuLine.variant, [attribute]: event.target.value }
              })} />)}
              <button type="button" className="secondary-button" onClick={addOrderItem}>Add item</button>
            </div>
            {orderItems.length > 0 && <div className="restaurant-cart">{orderItems.map((item, index) => <span key={`${item.productId}-${index}`}>{item.quantity} × {item.name}{Object.entries(item.variant || {}).filter(([, value]) => value).map(([key, value]) => ` · ${key}: ${value}`).join('')}{item.notes ? ` · ${item.notes}` : ''}<button type="button" aria-label={`Remove ${item.name}`} onClick={() => setOrderItems((current) => current.filter((_, itemIndex) => itemIndex !== index))}>×</button></span>)}</div>}
            <button disabled={orderItems.length === 0}>Send to kitchen</button>
          </form>

          <div className="restaurant-order-list">
            {restaurantOrders.map((order) => (
              <article className="restaurant-order-card" key={order.id}>
                <header><div><strong>{order.orderType === 'dine-in' ? `Table ${order.tableNumber}` : order.orderType}</strong><small>#{order.id.slice(0, 8)} · {order.status}</small></div><strong>{Number(order.total || 0).toFixed(2)}</strong></header>
                <ul>{order.items.map((item, index) => <li key={`${item.productId}-${index}`}>{item.quantity} × {item.name}{Object.entries(item.variant || {}).filter(([, value]) => value).map(([key, value]) => ` · ${key}: ${value}`).join('')}{item.notes ? ` · ${item.notes}` : ''}</li>)}</ul>
                {order.notes && <p>{order.notes}</p>}
                {order.status === 'cancelled' && order.cancellationReason && <small>Cancelled: {order.cancellationReason}</small>}
                <footer>
                  {nextStatus[order.status] && <button type="button" onClick={() => updateOrderStatus(order.id, nextStatus[order.status])}>Mark {nextStatus[order.status]}</button>}
                  {['queued', 'preparing', 'ready'].includes(order.status) && <button type="button" className="secondary-button" onClick={() => updateOrderStatus(order.id, 'cancelled')}>Cancel</button>}
                  {order.status === 'served' && !order.invoiceId && (
                    <>
                      <Select loading={loading} aria-label={`Invoice customer for order ${order.id}`} value={invoiceCustomers[order.id] || order.customerId || ''} onChange={(event) => setInvoiceCustomers({ ...invoiceCustomers, [order.id]: event.target.value })}>
                        <option value="">Choose customer to bill</option>{customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}</option>)}
                      </Select>
                      <button type="button" onClick={() => createInvoiceDraft(order)}>Create invoice draft</button>
                    </>
                  )}
                  {order.invoiceId && <span className="saved-state">Invoice draft created</span>}
                </footer>
              </article>
            ))}
            {restaurantOrders.length === 0 && <p className="empty-state">No kitchen tickets yet.</p>}
          </div>
        </section>
      )}
      {error && <p className="setup-error">{error}</p>}
    </main>
  );
}
