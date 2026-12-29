import { useEffect, useState } from 'react';
import Select from '../components/Select.jsx';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { CustomFieldInputs, CustomFieldRecordEditor, useCustomFieldDefinitions } from '../components/CustomFields';

export default function Inventory() {
  const { tenantId } = useParams();
  const { fields: customFields, loading: customFieldsLoading, error: customFieldsError } = useCustomFieldDefinitions(tenantId, 'inventory');
  const [products, setProducts] = useState([]);
  const [stock, setStock] = useState({});
  const [stockCounts, setStockCounts] = useState([]);
  const [form, setForm] = useState({ name: '', sku: '', category: '', price: '', averageCost: '', quantity: '', reorderLevel: '' });
  const [customValues, setCustomValues] = useState({});
  const [countLine, setCountLine] = useState({ productId: '', countedQuantity: '' });
  const [countItems, setCountItems] = useState([]);
  const [countReason, setCountReason] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [productsResponse, inventoryResponse, countsResponse] = await Promise.all([
        api.get(`/tenants/${tenantId}/products`),
        api.get(`/tenants/${tenantId}/inventory`),
        api.get(`/tenants/${tenantId}/stock-counts`)
      ]);
      setProducts(productsResponse.data.products);
      setStock(Object.fromEntries(inventoryResponse.data.stockLevels.map((item) => [item.productId, item])));
      setStockCounts(countsResponse.data.stockCounts);
      setError('');
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (tenantId) load(); }, [tenantId]);

  async function createProduct(event) {
    event.preventDefault();
    try {
      await api.post(`/tenants/${tenantId}/products`, {
        ...form,
        price: Number(form.price),
        averageCost: Number(form.averageCost),
        quantity: Number(form.quantity),
        reorderLevel: Number(form.reorderLevel),
        customFields: customValues
      });
      setForm({ name: '', sku: '', category: '', price: '', averageCost: '', quantity: '', reorderLevel: '' });
      setCustomValues({});
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function updateAverageCost(product) {
    const input = window.prompt('New average unit cost', product.averageCost ?? 0);
    if (input === null) return;
    const averageCost = Number(input);
    if (!Number.isFinite(averageCost) || averageCost < 0) {
      setError('Average cost must be a non-negative number.');
      return;
    }
    try {
      await api.put(`/tenants/${tenantId}/products/${product.id}/cost`, { averageCost });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  async function updateStock(productId) {
    const quantity = Number(window.prompt('New stock quantity', stock[productId]?.quantity ?? 0));
    if (!Number.isFinite(quantity) || quantity < 0) return;
    try {
      await api.put(`/tenants/${tenantId}/inventory/${productId}`, {
        quantity,
        reorderLevel: Number(stock[productId]?.reorderLevel || 0)
      });
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  function addCountLine() {
    const product = products.find((item) => item.id === countLine.productId);
    const countedQuantity = Number(countLine.countedQuantity);
    if (!product || countLine.countedQuantity === '' || !Number.isFinite(countedQuantity) || countedQuantity < 0) {
      setError('Choose a product and enter a non-negative counted quantity.');
      return;
    }
    if (countItems.some((item) => item.productId === product.id)) {
      setError('Each product can appear only once in a stock count.');
      return;
    }
    setCountItems((current) => [...current, {
      productId: product.id,
      name: product.name,
      expectedQuantity: Number(stock[product.id]?.quantity || 0),
      countedQuantity
    }]);
    setCountLine({ productId: '', countedQuantity: '' });
    setError('');
  }

  async function createStockCount(event) {
    event.preventDefault();
    if (countItems.length === 0) {
      setError('Add at least one product to the stock count.');
      return;
    }
    try {
      await api.post(`/tenants/${tenantId}/stock-counts`, {
        reason: countReason,
        items: countItems.map(({ productId, countedQuantity }) => ({ productId, countedQuantity }))
      });
      setCountItems([]);
      setCountReason('');
      await load();
    } catch (cause) {
      setError(cause.response?.data?.error?.message || cause.message);
    }
  }

  function displayDate(value) {
    const date = value?._seconds ? new Date(value._seconds * 1000) : new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
  }

  return (
    <main className="module-page inventory-page">
      <p className="eyebrow">Core module</p>
      <h1>Products & Inventory</h1>
      <form className="inventory-form" onSubmit={createProduct}>
        <input required minLength="2" placeholder="Product name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        <input placeholder="SKU" value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} />
        <input placeholder="Category" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} />
        <input required type="number" min="0" step="0.01" placeholder="Price" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
        <input required type="number" min="0" step="0.0001" placeholder="Average unit cost" value={form.averageCost} onChange={(event) => setForm({ ...form, averageCost: event.target.value })} />
        <input type="number" min="0" placeholder="Opening stock" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} />
        <input type="number" min="0" placeholder="Reorder level" value={form.reorderLevel} onChange={(event) => setForm({ ...form, reorderLevel: event.target.value })} />
        <CustomFieldInputs fields={customFields} values={customValues} onChange={setCustomValues} loading={customFieldsLoading} error={customFieldsError} />
        <button>Add product</button>
      </form>
      {error && <p className="setup-error">{error}</p>}
      {loading && <p className="customer-loading">Loading inventory…</p>}
      <div className="inventory-table">
        <div className="inventory-head"><span>Product</span><span>SKU</span><span>Category</span><span>Price</span><span>Average cost</span><span>Stock</span><span>Reorder</span><span>Status</span></div>
        {products.map((product) => {
          const level = stock[product.id] || {};
          const low = Number(level.quantity || 0) <= Number(level.reorderLevel ?? product.reorderLevel ?? 0);
          return (
            <div className="inventory-row" key={product.id}>
              <strong>{product.name}</strong>
              <span>{product.sku || '—'}</span>
              <span>{product.category || '—'}</span>
              <strong>{Number(product.price || 0).toFixed(2)}</strong>
              {product.costBasisSet
                ? <span>{Number(product.averageCost || 0).toFixed(4)}</span>
                : <button className="cost-button" onClick={() => updateAverageCost(product)}>Set cost</button>}
              <button className={low ? 'stock-button low' : 'stock-button'} onClick={() => updateStock(product.id)}>{Number(level.quantity || 0)}</button>
              <span>{Number(level.reorderLevel ?? product.reorderLevel ?? 0)}</span>
              <span className="stage">{product.status}</span>
              <CustomFieldRecordEditor
                tenantId={tenantId}
                module="inventory"
                record={product}
                fields={customFields}
                onSaved={(values) => setProducts((current) => current.map((item) => item.id === product.id ? { ...item, customFields: values } : item))}
              />
            </div>
          );
        })}
        {!loading && products.length === 0 && <div className="customer-empty">No products found.</div>}
      </div>
      <section className="stock-count-panel">
        <div className="stock-count-heading"><div><p className="eyebrow">Inventory control</p><h2>Physical stock count</h2></div><span>Variances post to inventory and the ledger together.</span></div>
        <div className="stock-count-add">
          <Select loading={loading} aria-label="Counted product" value={countLine.productId} onChange={(event) => setCountLine({ ...countLine, productId: event.target.value })}>
            <option value="">Select product</option>{products.filter((product) => product.status !== 'inactive').map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}
          </Select>
          <input aria-label="Counted quantity" type="number" min="0" step="0.01" placeholder="Counted quantity" value={countLine.countedQuantity} onChange={(event) => setCountLine({ ...countLine, countedQuantity: event.target.value })} />
          <button type="button" className="secondary-button" onClick={addCountLine}>Add count line</button>
        </div>
        {countItems.length > 0 && (
          <form className="stock-count-form" onSubmit={createStockCount}>
            <div className="stock-count-lines">
              {countItems.map((item) => (
                <div className="stock-count-line" key={item.productId}>
                  <strong>{item.name}</strong><span>Expected {item.expectedQuantity}</span><span>Counted {item.countedQuantity}</span>
                  <button type="button" aria-label={`Remove ${item.name}`} onClick={() => setCountItems((current) => current.filter((line) => line.productId !== item.productId))}>Remove</button>
                </div>
              ))}
            </div>
            <input required minLength="2" maxLength="250" placeholder="Count reason (e.g. monthly cycle count)" value={countReason} onChange={(event) => setCountReason(event.target.value)} />
            <button>Post stock count</button>
          </form>
        )}
        <div className="stock-count-history">
          <h3>Recent counts</h3>
          {stockCounts.map((count) => (
            <div className="stock-count-history-row" key={count.id}>
              <span>{displayDate(count.createdAt)}</span><strong>{count.reason}</strong>
              <span>{count.lines?.length || 0} products</span>
              <span>Surplus {Number(count.totals?.increaseValue || 0).toFixed(2)}</span>
              <span>Shortage {Number(count.totals?.decreaseValue || 0).toFixed(2)}</span>
            </div>
          ))}
          {stockCounts.length === 0 && <p className="empty-state">No stock counts recorded.</p>}
        </div>
      </section>
    </main>
  );
}
