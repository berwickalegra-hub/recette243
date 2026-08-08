export interface PosProduct {
  name: string;
  price: number;
  stock: number | null;
  active: boolean;
  lowStock: boolean;
}
