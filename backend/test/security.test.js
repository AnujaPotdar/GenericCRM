import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';

test('protected tenant routes reject requests without a Bearer token', async () => {
  const server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/tenants`, { method: 'GET' });
    assert.equal(response.status, 401);
    const body = await response.json();
    assert.equal(body.error.code, 'UNAUTHORIZED');

    const createPlatformTenantResponse = await fetch(`http://127.0.0.1:${port}/api/v1/platform/tenants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId: 'client-one', name: 'Client One' })
    });
    assert.equal(createPlatformTenantResponse.status, 401);

    const acceptInvitationResponse = await fetch(`http://127.0.0.1:${port}/api/v1/invitations/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'not-a-token' })
    });
    assert.equal(acceptInvitationResponse.status, 401);

    const returnResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/sales-returns`);
    assert.equal(returnResponse.status, 401);
    const postReturnResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/sales-returns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoiceId: 'invoice-1', items: [{ itemIndex: 0, quantity: 1 }] })
    });
    assert.equal(postReturnResponse.status, 401);
    const refundResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/sales-returns/return-1/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 10, method: 'cash' })
    });
    assert.equal(refundResponse.status, 401);
    const supplierReturnResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/supplier-returns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purchaseId: 'purchase-1', items: [{ itemIndex: 0, quantity: 1 }] })
    });
    assert.equal(supplierReturnResponse.status, 401);
    const supplierReturnsListResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/supplier-returns`);
    assert.equal(supplierReturnsListResponse.status, 401);
    const supplierPaymentResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/supplier-payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purchaseId: 'purchase-1', amount: 10, method: 'cash' })
    });
    assert.equal(supplierPaymentResponse.status, 401);
    const supplierCreditResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/supplier-credit-applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ supplierId: 'supplier-1', purchaseId: 'purchase-1', amount: 10 })
    });
    assert.equal(supplierCreditResponse.status, 401);
    const purchaseOrdersResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/purchase-orders`);
    assert.equal(purchaseOrdersResponse.status, 401);
    const createPurchaseOrderResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/purchase-orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ supplierId: 'supplier-1', items: [{ productId: 'item-1', quantity: 2, unitCost: 1 }] })
    });
    assert.equal(createPurchaseOrderResponse.status, 401);
    const receivePurchaseOrderResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/purchase-orders/order-1/receive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.equal(receivePurchaseOrderResponse.status, 401);
    const expenseResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'Office supplies', category: 'Office', amount: 25, paymentMethod: 'cash' })
    });
    assert.equal(expenseResponse.status, 401);
    const stockCountsResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/stock-counts`);
    assert.equal(stockCountsResponse.status, 401);
    const createStockCountResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/stock-counts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Cycle count', items: [{ productId: 'item-1', countedQuantity: 3 }] })
    });
    assert.equal(createStockCountResponse.status, 401);
    const updateCustomerResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/customers/customer-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'inactive' })
    });
    assert.equal(updateCustomerResponse.status, 401);
    const customerActivitiesResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/customers/customer-1/activities`);
    assert.equal(customerActivitiesResponse.status, 401);
    const createCustomerActivityResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/customers/customer-1/activities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'note', summary: 'Follow up next week' })
    });
    assert.equal(createCustomerActivityResponse.status, 401);
    const taxSettingsResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/tax-settings`);
    assert.equal(taxSettingsResponse.status, 401);
    const updateTaxSettingsResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/tax-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'exclusive', rates: [] })
    });
    assert.equal(updateTaxSettingsResponse.status, 401);
    const dealsResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/deals`);
    assert.equal(dealsResponse.status, 401);
    const createDealResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/deals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'New opportunity', value: 100 })
    });
    assert.equal(createDealResponse.status, 401);
    const tasksResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/tasks`);
    assert.equal(tasksResponse.status, 401);
    const reportResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/reports/activity?from=2026-01-01&to=2026-01-31`);
    assert.equal(reportResponse.status, 401);
    const receivablesAgingResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/reports/receivables-aging?asOf=2026-01-31`);
    assert.equal(receivablesAgingResponse.status, 401);
    const payablesAgingResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/reports/payables-aging?asOf=2026-01-31`);
    assert.equal(payablesAgingResponse.status, 401);
    const restaurantOrdersResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/restaurant/orders`);
    assert.equal(restaurantOrdersResponse.status, 401);
    const createRestaurantOrderResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/restaurant/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderType: 'takeaway', items: [{ productId: 'item-1', quantity: 1 }] })
    });
    assert.equal(createRestaurantOrderResponse.status, 401);
    const createTaskResponse = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/test-tenant/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Follow up with customer' })
    });
    assert.equal(createTaskResponse.status, 401);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
