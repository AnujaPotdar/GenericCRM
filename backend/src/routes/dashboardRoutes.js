import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantContext } from '../middleware/tenantContext.js';
import { requireTenantMembership } from '../middleware/tenantMembership.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requirePermission } from '../middleware/requirePermission.js';
import { getFirestore } from '../config/firebase.js';
import { roundMoney } from '../modules/inventoryCosting.js';
import { summarizeMonthlyPerformance } from '../modules/dashboardSummary.js';

const router = Router();
const guarded = [authenticate, tenantContext, requireTenantMembership];

router.get('/tenants/:tenantId/dashboard/summary', [...guarded, requirePermission('dashboard.view')], asyncHandler(async (req, res) => {
  const db = getFirestore();
  const tenantRef = db.collection('tenants').doc(req.tenantId);
  const canView = (permission) => req.permissions.includes(permission);
  const emptyCount = { data: () => ({ count: 0 }) };
  const emptySnapshot = { docs: [], size: 0 };
  const [
    customersCount,
    products,
    suppliers,
    invoicesCount,
    invoices,
    purchasesCount,
    purchases,
    expensesCount,
    expenses,
    accountsCount,
    stock,
    deals,
    tasks,
    profile
  ] = await Promise.all([
    canView('customers.view') ? tenantRef.collection('customers').count().get() : Promise.resolve(emptyCount),
    canView('inventory.view') ? tenantRef.collection('products').get() : Promise.resolve(emptySnapshot),
    canView('suppliers.view') ? tenantRef.collection('suppliers').get() : Promise.resolve(emptySnapshot),
    canView('billing.view') ? tenantRef.collection('invoices').count().get() : Promise.resolve(emptyCount),
    canView('billing.view') ? tenantRef.collection('invoices').where('status', '==', 'posted').get() : Promise.resolve(emptySnapshot),
    canView('purchases.view') ? tenantRef.collection('purchases').count().get() : Promise.resolve(emptyCount),
    canView('purchases.view') ? tenantRef.collection('purchases').where('status', '==', 'posted').get() : Promise.resolve(emptySnapshot),
    canView('accounts.view') ? tenantRef.collection('expenses').count().get() : Promise.resolve(emptyCount),
    canView('accounts.view') ? tenantRef.collection('expenses').where('status', '==', 'posted').get() : Promise.resolve(emptySnapshot),
    canView('accounts.view') ? tenantRef.collection('accounts').count().get() : Promise.resolve(emptyCount),
    canView('inventory.view') ? tenantRef.collection('stockLevels').get() : Promise.resolve(emptySnapshot),
    canView('deals.view') ? tenantRef.collection('deals').get() : Promise.resolve(emptySnapshot),
    canView('tasks.view') ? tenantRef.collection('tasks').get() : Promise.resolve(emptySnapshot),
    tenantRef.collection('config').doc('profile').get()
  ]);

  const postedInvoices = invoices.docs.map((doc) => doc.data());
  const revenue = postedInvoices.reduce((total, invoice) =>
    total + Math.max(0,
      Number(invoice.subtotal ?? invoice.total ?? 0) -
      Number(invoice.returnsNetTotal ?? invoice.returnsTotal ?? 0)), 0);
  const costOfGoodsSold = postedInvoices.reduce((total, invoice) =>
    total + Number(invoice.costOfGoodsSold || 0), 0);
  const uncostedSalesCount = postedInvoices.filter((invoice) => invoice.costOfGoodsSold === undefined).length;
  const pendingPayments = postedInvoices.reduce((total, invoice) => {
    const balance = Number(invoice.balance ?? invoice.total ?? 0);
    return total + (balance > 0 ? balance : 0);
  }, 0);
  const pendingCustomerCredits = postedInvoices.reduce((total, invoice) =>
    total + Math.max(0, Number(invoice.customerCredit || 0)), 0);
  const pendingSupplierCredits = suppliers.docs.reduce((total, doc) =>
    total + Math.max(0, Number(doc.data().creditBalance || 0)), 0);
  const pendingSupplierPayments = purchases.docs.reduce((total, doc) => {
    const purchase = doc.data();
    if (purchase.status !== 'posted') return total;
    const balance = Number(purchase.balance ??
      Number(purchase.total || 0) - Number(purchase.returnsTotal || 0) -
      Number(purchase.paidAmount || 0) - Number(purchase.creditApplied || 0));
    return total + Math.max(0, balance);
  }, 0);
  const postedExpenses = expenses.docs.map((doc) => doc.data());
  const expenseTotal = postedExpenses.reduce((total, expense) => total + Number(expense.amount || 0), 0);
  const lowStock = stock.docs.filter((doc) => Number(doc.data()?.quantity || 0) <= Number(doc.data()?.reorderLevel || 0)).length;
  const productsById = new Map(products.docs.map((doc) => [doc.id, doc.data()]));
  const inventoryTotals = stock.docs.reduce((totals, doc) => {
    const level = doc.data();
    const quantity = Number(level.quantity || 0);
    if (quantity <= 0) return totals;
    const product = productsById.get(level.productId || doc.id);
    if (!product || !product.costBasisSet) {
      totals.unvaluedInventoryProducts += 1;
      totals.unvaluedInventoryQuantity += quantity;
      return totals;
    }
    totals.inventoryValue += roundMoney(quantity * Number(product.averageCost || 0));
    return totals;
  }, { inventoryValue: 0, unvaluedInventoryProducts: 0, unvaluedInventoryQuantity: 0 });
  const openDeals = deals.docs.filter((doc) => !['won', 'lost'].includes(doc.data().stage));
  const openTasks = tasks.docs.filter((doc) => !['completed', 'cancelled'].includes(doc.data().status));
  const pipelineValue = openDeals.reduce((total, doc) => total + Number(doc.data().value || 0), 0);
  const configuredCurrency = profile.data()?.currency;

  res.json({
    counts: {
      customers: customersCount.data().count,
      products: products.size,
      activeProducts: products.docs.filter((doc) => doc.data().status !== 'inactive').length,
      suppliers: suppliers.size,
      invoices: invoicesCount.data().count,
      purchases: purchasesCount.data().count,
      expenses: expensesCount.data().count,
      accounts: accountsCount.data().count,
      deals: deals.size,
      tasks: tasks.size
    },
    crm: {
      openDeals: openDeals.length,
      pipelineValue: roundMoney(pipelineValue),
      openTasks: openTasks.length
    },
    financial: {
      revenue,
      pendingPayments,
      pendingCustomerCredits,
      pendingSupplierCredits,
      pendingSupplierPayments,
      inventoryValue: roundMoney(inventoryTotals.inventoryValue),
      unvaluedInventoryProducts: inventoryTotals.unvaluedInventoryProducts,
      unvaluedInventoryQuantity: inventoryTotals.unvaluedInventoryQuantity,
      costOfGoodsSold: roundMoney(costOfGoodsSold),
      grossProfit: roundMoney(revenue - costOfGoodsSold),
      uncostedSalesCount,
      expenses: expenseTotal,
      currency: typeof configuredCurrency === 'string' && configuredCurrency.trim()
        ? configuredCurrency.trim()
        : req.tenant?.currency || 'USD'
    },
    monthlyPerformance: summarizeMonthlyPerformance(postedInvoices),
    alerts: {
      lowStock
    },
    availability: {
      sales: invoicesCount.data().count > 0,
      purchases: purchasesCount.data().count > 0
    },
    permissions: req.permissions
  });
}));

export default router;
