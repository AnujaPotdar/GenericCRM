export const industryCatalog = Object.freeze({
  jewellery: {
    id: 'jewellery',
    name: 'Jewellery',
    requiredModules: ['dashboard', 'customers', 'inventory', 'billing'],
    fields: [
      { key: 'metalType', label: 'Metal type', type: 'select', options: ['Gold', 'Silver', 'Platinum', 'Mixed'] },
      { key: 'purity', label: 'Purity', type: 'text' },
      { key: 'makingChargeMode', label: 'Making charge mode', type: 'select', options: ['Fixed', 'Percentage'] }
    ],
    workflows: ['estimate', 'job-card', 'purchase-rate-update']
  },
  clothing: {
    id: 'clothing',
    name: 'Clothing & Fashion',
    requiredModules: ['dashboard', 'customers', 'inventory', 'billing'],
    fields: [
      { key: 'size', label: 'Size', type: 'text' },
      { key: 'color', label: 'Color', type: 'text' },
      { key: 'variantSku', label: 'Variant SKU', type: 'text' }
    ],
    workflows: ['variant-sale', 'size-stock', 'seasonal-return']
  },
  hotel: {
    id: 'hotel',
    name: 'Hotel & Resort',
    requiredModules: ['dashboard', 'customers', 'accounts'],
    fields: [
      { key: 'roomType', label: 'Room type', type: 'text' },
      { key: 'roomNumber', label: 'Room number', type: 'text' },
      { key: 'stayType', label: 'Stay type', type: 'select', options: ['Night', 'Hourly', 'Package'] }
    ],
    workflows: ['reservation', 'check-in', 'check-out', 'folio']
  },
  restaurant: {
    id: 'restaurant',
    name: 'Restaurant & Cafe',
    requiredModules: ['dashboard', 'customers', 'inventory', 'billing'],
    fields: [
      { key: 'menuCategory', label: 'Menu category', type: 'text' },
      { key: 'tableNumber', label: 'Table number', type: 'text' },
      { key: 'kitchenStation', label: 'Kitchen station', type: 'text' }
    ],
    workflows: ['table-order', 'kitchen-ticket', 'split-bill']
  },
  grocery: {
    id: 'grocery',
    name: 'Grocery',
    requiredModules: ['dashboard', 'customers', 'inventory', 'purchases', 'billing'],
    fields: [
      { key: 'unit', label: 'Unit', type: 'text' },
      { key: 'batchNumber', label: 'Batch number', type: 'text' },
      { key: 'expiryDate', label: 'Expiry date', type: 'date' }
    ],
    workflows: ['batch-stock', 'expiry-alert', 'purchase-receipt']
  },
  electronics: {
    id: 'electronics',
    name: 'Electronics',
    requiredModules: ['dashboard', 'customers', 'inventory', 'purchases', 'billing'],
    fields: [
      { key: 'serialNumber', label: 'Serial number', type: 'text' },
      { key: 'warrantyMonths', label: 'Warranty months', type: 'number' },
      { key: 'brand', label: 'Brand', type: 'text' }
    ],
    workflows: ['serial-sale', 'warranty-claim', 'service-ticket']
  },
  medical: {
    id: 'medical',
    name: 'Medical',
    requiredModules: ['dashboard', 'customers', 'inventory', 'purchases', 'billing'],
    fields: [
      { key: 'batchNumber', label: 'Batch number', type: 'text' },
      { key: 'expiryDate', label: 'Expiry date', type: 'date' },
      { key: 'requiresPrescription', label: 'Requires prescription', type: 'boolean' }
    ],
    workflows: ['batch-stock', 'expiry-alert', 'prescription-flag'],
    complianceNote: 'Regulatory and controlled-substance workflows require jurisdiction-specific review.'
  },
  general: {
    id: 'general',
    name: 'General Business',
    requiredModules: ['dashboard', 'customers', 'inventory', 'billing'],
    fields: [],
    workflows: []
  }
});
