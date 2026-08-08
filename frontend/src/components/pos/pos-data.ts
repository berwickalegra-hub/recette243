export interface PosProduct {
  name: string;
  price: number;
  stock: number | null;
  active: boolean;
  lowStock: boolean;
}

export const POS_PRODUCTS: PosProduct[] = [
  { name: 'Coca-Cola 50cl', price: 1500, stock: 48, active: true, lowStock: false },
  { name: 'Primus 65cl', price: 2000, stock: 12, active: true, lowStock: false },
  { name: 'Fanta Orange', price: 1500, stock: 5, active: true, lowStock: true },
  { name: 'Eau Minérale', price: 500, stock: null, active: true, lowStock: false },
  { name: 'Skol 33cl', price: 1200, stock: 30, active: false, lowStock: false },
];

export const POS_TOP_PRODUCTS = [
  { name: 'Primus 65cl', qty: 47, revenue: 94000 },
  { name: 'Coca-Cola 50cl', qty: 38, revenue: 57000 },
  { name: 'Fanta Orange', qty: 21, revenue: 31500 },
  { name: 'Skol 33cl', qty: 15, revenue: 18000 },
  { name: 'Eau Minérale', qty: 9, revenue: 4500 },
];

export const POS_STOCK_ITEMS = [
  { name: 'Fanta Orange', qty: 5, low: true },
  { name: 'Skol 33cl', qty: 30, low: false },
  { name: 'Primus 65cl', qty: 12, low: false },
  { name: 'Coca-Cola 50cl', qty: 48, low: false },
];

export const POS_REPORT_ROWS = [
  { name: 'Primus 65cl', qty: 47, total: 94000 },
  { name: 'Coca-Cola 50cl', qty: 38, total: 57000 },
  { name: 'Fanta Orange', qty: 21, total: 31500 },
  { name: 'Skol 33cl', qty: 15, total: 18000 },
  { name: 'Eau Minérale', qty: 9, total: 4500 },
];
