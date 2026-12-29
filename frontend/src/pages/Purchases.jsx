import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { CustomFieldInputs, CustomFieldRecordEditor, useCustomFieldDefinitions } from '../components/CustomFields';

const NEW_PRODUCT = '__new_product__';

function emptyNewProduct() {
  return { name: '', sku: '', category: '', price: '', customFields: {} };
}

function NewProductFields({
  product,
  setProduct,
  inventoryFields,
  inventoryFieldsLoading,
  inventoryFieldsError,
  creatingProduct,
  onCreate
}) {
  function update(field, value) {
    setProduct((current) => ({ ...current, [field]: value }));
  }

  return (
    <div className="purchase-new-product-fields">
      <h3>New inventory product</h3>
      <input required minLength="2" maxLength="160" placeholder="Product name" value={product.name} onChange={(event) => update('name', event.target.value)} />
      <input maxLength="80" placeholder="SKU (optional)" value={product.sku} onChange={(event) => update('sku', event.target.value)} />
      <input maxLength="80" placeholder="Category (optional)" value={product.category} onChange={(event) => update('category', event.target.value)} />
      <input required type="number" min="0" step="0.01" placeholder="Selling price" value={product.price} onChange={(event) => update('price', event.target.value)} />
      <CustomFieldInputs
        fields={inventoryFields}
        values={product.customFields}
        onChange={(customFields) => update('customFields', customFields)}
        loading={inventoryFieldsLoading}
        error={inventoryFieldsError}
      />
      <button type="button" disabled={creatingProduct} onClick={onCreate}>
        {creatingProduct ? 'Adding product…' : 'Add product to inventory'}
      </button>
    </div>
  );
}

function defaultDueDate() {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function Purchases() {
  const { tenantId } = useParams();
  const { fields: customFields, loading: customFieldsLoading, error: customFieldsError } = useCustomFieldDefinitions(tenantId, 'purchases');
  const { fields: inventoryFields, loading: inventoryFieldsLoading, error: inventoryFieldsError } = useCustomFieldDefinitions(tenantId, 'inventory');
  const [purchases, setPurchases] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState({ supplierId: '', productId: '', quantity: '1', unitCost: '', reference: '', dueDate: defaultDueDate() });
  const [newPurchaseProduct, setNewPurchaseProduct] = useState(emptyNewProduct);
  const [customValues, setCustomValues] = useState({});
  const [orderForm, setOrderForm] = useState({ supplierId: '', reference: '' });
  const [orderCustomValues, setOrderCustomValues] = useState({});
  const [orderLine, setOrderLine] = useState({ productId: '', quantity: '1', unitCost: '' });
  const [newOrderProduct, setNewOrderProduct] = useState(emptyNewProduct);
  const [orderItems, setOrderItems] = useState([]);
  const [creatingProduct, setCreatingProduct] = useState(false);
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

  function validateNewProduct(product) {
    const name = product.name.trim();
    const price = Number(product.price);
    if (name.length < 2 || name.length > 160) return 'Product name must contain 2-160 characters.';
    if (product.price === '' || !Number.isFinite(price) || price < 0) return 'Enter a valid non-negative selling price.';
    return '';
  }

  async function createInventoryProduct(product) {
    const validationError = validateNewProduct(product);
    if (validationError) throw new Error(validationError);

    setCreatingProduct(true);
    try {
      const { data } = await api.post(`/tenants/${tenantId}/products`, {
        name: product.name.trim(),
        sku: product.sku.trim(),
        category: product.category.trim(),
        price: Number(product.price),
        quantity: 0,
        reorderLevel: 0,
        customFields: product.customFields
      });
      setProducts((current) => [...current.filter((item) => item.id !== data.product.id), data.product]);
      return data.product;
    } finally {
      setCreatingProduct(false);
    }
  }

  async function addDirectPurchaseProduct() {
    try {
      const product = await createInventoryProduct(newPurchaseProduct);
      setForm((current) => ({ ...current, productId: product.id }));
      setNewPurchaseProduct(emptyNewProduct());
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function addOrderProduct() {
    try {
      const product = await createInventoryProduct(newOrderProduct);
      setOrderLine((current) => ({ ...current, productId: product.id }));
      setNewOrderProduct(emptyNewProduct());
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function createPurchase(event) {
    event.preventDefault();
    if (form.productId === NEW_PRODUCT) {
      setError('Add the new product to inventory before posting the purchase.');
      return;
    }
    try {
      await api.post(`/tenants/${tenantId}/purchases`, {
        supplierId: form.supplierId,
        reference: form.reference,
        dueDate: form.dueDate,
        customFields: customValues,
        items: [{
          productId: form.productId,
          quantity: Number(form.quantity),
          unitCost: Number(form.unitCost)
        }]
      });
      setForm({ supplierId: '', productId: '', quantity: '1', unitCost: '', reference: '', dueDate: defaultDueDate() });
      setNewPurchaseProduct(emptyNewProduct());
      setCustomValues({});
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
        customFields: orderCustomValues,
        items: orderItems.map(({ productId, quantity, unitCost }) => ({ productId, quantity, unitCost }))
      });
      setOrderForm({ supplierId: '', reference: '' });
      setOrderCustomValues({});
      setOrderLine({ productId: '', quantity: '1', unitCost: '' });
      setNewOrderProduct(emptyNewProduct());
      setOrderItems([]);
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  function addPurchaseOrderLine() {
    if (orderLine.productId === NEW_PRODUCT) {
      setError('Add the new product to inventory before adding it to the purchase order.');
      return;
    }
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
      <h1>Purchasing & Receiving</h1>
      <section className="purchase-order-panel">
        <div className="purchase-order-heading">
          <div><p className="eyebrow">Procurement</p><h2>Create purchase order</h2></div>
          <span>Receiving updates stock and accounts payable.</span>
        </div>
        <form className="purchase-form purchase-order-form" onSubmit={createPurchaseOrder}>
          <Select loading={loading} required value={orderForm.supplierId} onChange={(event) => setOrderForm({ ...orderForm, supplierId: event.target.value })}>
            <option value="">Supplier</option>{suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}
          </Select>
          <input maxLength="80" placeholder="PO reference" value={orderForm.reference} onChange={(event) => setOrderForm({ ...orderForm, reference: event.target.value })} />
          <div className="purchase-order-line-entry">
            <Select loading={loading} aria-label="Purchase order product" value={orderLine.productId} onChange={(event) => setOrderLine({ ...orderLine, productId: event.target.value })}>
              <option value="">Product</option>{products.filter((product) => product.status !== 'inactive').map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}
              <option value={NEW_PRODUCT}>+ Create new product</option>
            </Select>
            <input aria-label="Ordered quantity" type="number" min="0.01" step="0.01" placeholder="Quantity" value={orderLine.quantity} onChange={(event) => setOrderLine({ ...orderLine, quantity: event.target.value })} />
            <input aria-label="Unit cost" type="number" min="0" step="0.01" placeholder="Unit cost" value={orderLine.unitCost} onChange={(event) => setOrderLine({ ...orderLine, unitCost: event.target.value })} />
            <button type="button" className="secondary-button" onClick={addPurchaseOrderLine}>Add item</button>
          </div>
          {orderLine.productId === NEW_PRODUCT && (
            <NewProductFields
              product={newOrderProduct}
              setProduct={setNewOrderProduct}
              inventoryFields={inventoryFields}
              inventoryFieldsLoading={inventoryFieldsLoading}
              inventoryFieldsError={inventoryFieldsError}
              creatingProduct={creatingProduct}
              onCreate={addOrderProduct}
            />
          )}
          {orderItems.length > 0 && <div className="purchase-order-cart">{orderItems.map((item) => <span key={item.productId}>{item.description} · {item.quantity} × {Number(item.unitCost).toFixed(2)}<button type="button" aria-label={`Remove ${item.description}`} onClick={() => setOrderItems((current) => current.filter((line) => line.productId !== item.productId))}>×</button></span>)}</div>}
          <CustomFieldInputs fields={customFields} values={orderCustomValues} onChange={setOrderCustomValues} loading={customFieldsLoading} error={customFieldsError} />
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
              <CustomFieldRecordEditor
                tenantId={tenantId}
                module="purchases"
                recordType="purchaseOrders"
                record={order}
                fields={customFields}
                onSaved={(values) => setPurchaseOrders((current) => current.map((item) => item.id === order.id ? { ...item, customFields: values } : item))}
              />
            </div>
          ))}
          {purchaseOrders.length === 0 && <p className="customer-empty">No purchase orders yet.</p>}
        </div>
      </section>

      <h2 className="direct-purchase-heading">Post an immediate purchase</h2>
      <form className="purchase-form purchase-direct-form" onSubmit={createPurchase}>
        <Select loading={loading} required value={form.supplierId} onChange={(event) => setForm({ ...form, supplierId: event.target.value })}>
          <option value="">Supplier</option>
          {suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}
        </Select>
        <Select loading={loading} required value={form.productId} onChange={(event) => setForm({ ...form, productId: event.target.value })}>
          <option value="">Product</option>
          {products.map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}
          <option value={NEW_PRODUCT}>+ Create new product</option>
        </Select>
        <input required type="number" min="0.01" step="0.01" placeholder="Quantity" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} />
        <input required type="number" min="0" step="0.01" placeholder="Unit cost" value={form.unitCost} onChange={(event) => setForm({ ...form, unitCost: event.target.value })} />
        <input placeholder="Reference" value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} />
        <input required type="date" aria-label="Due date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
        {form.productId === NEW_PRODUCT && (
          <NewProductFields
            product={newPurchaseProduct}
            setProduct={setNewPurchaseProduct}
            inventoryFields={inventoryFields}
            inventoryFieldsLoading={inventoryFieldsLoading}
            inventoryFieldsError={inventoryFieldsError}
            creatingProduct={creatingProduct}
            onCreate={addDirectPurchaseProduct}
          />
        )}
        <CustomFieldInputs fields={customFields} values={customValues} onChange={setCustomValues} loading={customFieldsLoading} error={customFieldsError} />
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
            <CustomFieldRecordEditor
              tenantId={tenantId}
              module="purchases"
              record={purchase}
              fields={customFields}
              onSaved={(values) => setPurchases((current) => current.map((item) => item.id === purchase.id ? { ...item, customFields: values } : item))}
            />
          </div>
        ))}
        {!loading && purchases.length === 0 && <div className="customer-empty">No purchases found.</div>}
      </div>
    </main>
  );
}
