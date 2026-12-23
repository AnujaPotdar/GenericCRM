import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';

function defaultDueDate() {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function Purchases() {
  const { tenantId } = useParams();
  const [purchases, setPurchases] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState({ supplierId: '', productId: '', quantity: '1', unitCost: '', reference: '', dueDate: defaultDueDate() });
  const [orderForm, setOrderForm] = useState({ supplierId: '', reference: '' });
  const [orderLine, setOrderLine] = useState({ productId: '', quantity: '1', unitCost: '' });
  const [orderItems, setOrderItems] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [purchaseResponse, orderResponse, supplierResponse, productResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/purchases`),
        api.get(`/tenants/${tenantId}/purchase-orders`),
        api.get(`/tenants/${tenantId}/suppliers`),
        api.get(`/tenants/${tenantId}/products`)
      ]);
      setPurchases(purchaseResponse.data.purchases);
      setPurchaseOrders(orderResponse.data.purchaseOrders);
      setSuppliers(supplierResponse.data.suppliers);
      setProducts(productResponse.data.products);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  async function createPurchase(event) {
    event.preventDefault();
    try {
      await api.post(`/tenants/${tenantId}/purchases`, {
        supplierId: form.supplierId,
        reference: form.reference,
        dueDate: form.dueDate,
        items: [{
          productId: form.productId,
          quantity: Number(form.quantity),
          unitCost: Number(form.unitCost)
        }]
      });
      setForm({ supplierId: '', productId: '', quantity: '1', unitCost: '', reference: '', dueDate: defaultDueDate() });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function createPurchaseOrder(event) {
    event.preventDefault();
    if (orderItems.length === 0) {
      setError('Add at least one product to the purchase order.');
      return;
    }
    try {
      await api.post(`/tenants/${tenantId}/purchase-orders`, {
        supplierId: orderForm.supplierId,
        reference: orderForm.reference,
        items: orderItems.map(({ productId, quantity, unitCost }) => ({ productId, quantity, unitCost }))
      });
      setOrderForm({ supplierId: '', reference: '' });
      setOrderLine({ productId: '', quantity: '1', unitCost: '' });
      setOrderItems([]);
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  function addPurchaseOrderLine() {
    const product = products.find((item) => item.id === orderLine.productId);
    const quantity = Number(orderLine.quantity);
    const unitCost = Number(orderLine.unitCost);
    if (!product || !Number.isFinite(quantity) || quantity <= 0 ||
        orderLine.unitCost === '' || !Number.isFinite(unitCost) || unitCost < 0) {
      setError('Choose a product and enter a positive quantity and non-negative unit cost.');
      return;
    }
    if (orderItems.some((item) => item.productId === product.id)) {
      setError('Each product can appear only once in a purchase order.');
      return;
    }
    setOrderItems((current) => [...current, {
      productId: product.id,
      description: product.name,
      quantity,
      unitCost
    }]);
    setOrderLine({ productId: '', quantity: '1', unitCost: '' });
    setError('');
  }

  async function receivePurchaseOrder(orderId) {
    try {
      await api.post(`/tenants/${tenantId}/purchase-orders/${orderId}/receive`);
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function cancelPurchaseOrder(orderId) {
    try {
      await api.post(`/tenants/${tenantId}/purchase-orders/${orderId}/cancel`);
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  return (
    <main className="module-page purchase-page">
      <p className="eyebrow">Core module</p>
      <h1>Purchasing & Receiving · {tenantId}</h1>
      <section className="purchase-order-panel">
        <div className="purchase-order-heading">
          <div><p className="eyebrow">Procurement</p><h2>Create purchase order</h2></div>
          <span>Receiving updates stock and accounts payable.</span>
        </div>
        <form className="purchase-form purchase-order-form" onSubmit={createPurchaseOrder}>
          <select required value={orderForm.supplierId} onChange={(event) => setOrderForm({ ...orderForm, supplierId: event.target.value })}>
            <option value="">Supplier</option>{suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}
          </select>
          <input maxLength="80" placeholder="PO reference" value={orderForm.reference} onChange={(event) => setOrderForm({ ...orderForm, reference: event.target.value })} />
          <div className="purchase-order-line-entry">
            <select aria-label="Purchase order product" value={orderLine.productId} onChange={(event) => setOrderLine({ ...orderLine, productId: event.target.value })}>
              <option value="">Product</option>{products.filter((product) => product.status !== 'inactive').map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}
            </select>
            <input aria-label="Ordered quantity" type="number" min="0.01" step="0.01" placeholder="Quantity" value={orderLine.quantity} onChange={(event) => setOrderLine({ ...orderLine, quantity: event.target.value })} />
            <input aria-label="Unit cost" type="number" min="0" step="0.01" placeholder="Unit cost" value={orderLine.unitCost} onChange={(event) => setOrderLine({ ...orderLine, unitCost: event.target.value })} />
            <button type="button" className="secondary-button" onClick={addPurchaseOrderLine}>Add item</button>
          </div>
          {orderItems.length > 0 && <div className="purchase-order-cart">{orderItems.map((item) => <span key={item.productId}>{item.description} · {item.quantity} × {Number(item.unitCost).toFixed(2)}<button type="button" aria-label={`Remove ${item.description}`} onClick={() => setOrderItems((current) => current.filter((line) => line.productId !== item.productId))}>×</button></span>)}</div>}
          <button disabled={orderItems.length === 0}>Create order</button>
        </form>
        <div className="purchase-order-list">
          <div className="purchase-order-row purchase-order-head"><span>Reference</span><span>Supplier</span><span>Items / received</span><span>Total</span><span>Status</span><span>Actions</span></div>
          {purchaseOrders.map((order) => (
            <div className="purchase-order-row" key={order.id}>
              <strong>{order.reference || order.id}</strong>
              <span>{order.supplierName || order.supplierId}</span>
              <span>{order.items?.map((item) => `${item.description}: ${item.receivedQuantity}/${item.orderedQuantity}`).join(', ')}</span>
              <strong>{Number(order.total || 0).toFixed(2)}</strong>
              <span className="stage">{order.status}</span>
              <span className="purchase-order-actions">
                {['open', 'partially_received'].includes(order.status) && <button type="button" onClick={() => receivePurchaseOrder(order.id)}>Receive remaining</button>}
                {['open', 'partially_received'].includes(order.status) && <button type="button" className="secondary-button" onClick={() => cancelPurchaseOrder(order.id)}>Cancel remaining</button>}
              </span>
            </div>
          ))}
          {purchaseOrders.length === 0 && <p className="customer-empty">No purchase orders yet.</p>}
        </div>
      </section>

      <h2 className="direct-purchase-heading">Post an immediate purchase</h2>
      <form className="purchase-form purchase-direct-form" onSubmit={createPurchase}>
        <select required value={form.supplierId} onChange={(event) => setForm({ ...form, supplierId: event.target.value })}>
          <option value="">Supplier</option>
          {suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}
        </select>
        <select required value={form.productId} onChange={(event) => setForm({ ...form, productId: event.target.value })}>
          <option value="">Product</option>
          {products.map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}
        </select>
        <input required type="number" min="0.01" step="0.01" placeholder="Quantity" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} />
        <input required type="number" min="0" step="0.01" placeholder="Unit cost" value={form.unitCost} onChange={(event) => setForm({ ...form, unitCost: event.target.value })} />
        <input placeholder="Reference" value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} />
        <input required type="date" aria-label="Due date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
        <button>Post purchase</button>
      </form>
      {error && <p className="setup-error">{error}</p>}
      {loading && <p className="customer-loading">Loading purchases…</p>}
      <div className="purchase-table">
        <div className="purchase-head"><span>Reference</span><span>Supplier</span><span>Items</span><span>Net total</span><span>Balance</span><span>Due date</span><span>Status</span></div>
        {purchases.map((purchase) => (
          <div className="purchase-row" key={purchase.id}>
            <strong>{purchase.reference || purchase.id}</strong>
            <span>{purchase.supplierName || purchase.supplierId}</span>
            <span>{purchase.items?.length || 0}</span>
            <strong>{Math.max(0, Number(purchase.total || 0) - Number(purchase.returnsTotal || 0)).toFixed(2)}</strong>
            <strong>{Number(purchase.balance ?? Math.max(0, Number(purchase.total || 0) - Number(purchase.returnsTotal || 0) - Number(purchase.paidAmount || 0) - Number(purchase.creditApplied || 0))).toFixed(2)}</strong>
            <span>{purchase.dueDate || '—'}</span>
            <span className="stage">{purchase.status}</span>
          </div>
        ))}
        {!loading && purchases.length === 0 && <div className="customer-empty">No purchases found.</div>}
      </div>
    </main>
  );
}
