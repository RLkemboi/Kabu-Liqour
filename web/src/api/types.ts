// Shapes returned by the LIQA KABU API (backend/src). Money is whole KES.
export type SizeKey = 'QUARTER' | 'HALF' | 'MZINGA';

export interface PublicSize { id: number; size: SizeKey; label: string; volumeMl: number; priceKes: number; inStock: boolean; lowStock: boolean }
export interface Product {
  id: number; slug: string; name: string; kind: string; abv: number; description: string;
  imageUrl: string | null; videoUrl: string | null; fromPriceKes: number; sizes: PublicSize[];
}
export interface Category { id: number; slug: string; name: string; products: Product[] }
export interface BundleItem { productSizeId: number; qty: number; productName: string; size: SizeKey; sizeLabel: string; unitPriceKes: number }
export interface Bundle {
  id: number; slug: string; name: string; description: string; imageUrl: string | null;
  priceKes: number; separateKes: number; saveKes: number; savePct: number; inStock: boolean; items: BundleItem[];
}
export interface Catalog { sizes: { size: SizeKey; label: string; ml: number }[]; categories: Category[]; bundles: Bundle[] }

export interface Block { code: string; message: string; nextOpening?: { weekday: number; opensAt: string; inDays: number } | null }
export interface StoreInfo {
  storeName: string; salesMode: 'DELIVERY' | 'SHOWCASE'; tillNumber: string; whatsappNumber: string;
  pickupEnabled: boolean; minAge: number; serviceFeeKes: number;
  deliveryFee: { baseKes: number; perKmKes: number; stepM: number };
  canOrder: boolean; blocks: Block[]; licensed: boolean;
  hours: { weekday: number; opensAt: string; closesAt: string; closed: boolean }[]; notice: string;
}
export interface Place { id: number; name: string; distanceM: number; deliveryFeeKes: number }

export type CartLine = { type: 'single'; productSizeId: number; qty: number } | { type: 'bundle'; bundleId: number; qty: number };
export interface QuoteLine { type: 'single' | 'bundle'; productSizeId?: number; bundleId?: number; name: string; sizeLabel: string | null; qty: number; unitSellPriceKes: number; lineTotalKes: number }
export interface Problem { code: string; message: string; productSizeId?: number; available?: number; ref?: CartLine }
export interface Quote {
  lines: QuoteLine[]; subtotalKes: number; deliveryFeeKes: number; serviceFeeKes: number; totalKes: number;
  place: { id: number; name: string; distanceM: number } | null; problems: Problem[]; canOrder: boolean; blocks: Block[];
}

export type CustomerStatus = 'PLACED' | 'PAYMENT_PROBLEM' | 'PAYMENT_CONFIRMED' | 'PREPARING' | 'READY_FOR_PICKUP' | 'ON_THE_WAY' | 'DELIVERED' | 'COLLECTED' | 'NOT_DELIVERED' | 'CANCELLED';
export interface CustomerOrder {
  id: string; ref: string; status: CustomerStatus; fulfilment: 'DELIVERY' | 'PICKUP';
  place: { id: number; name: string } | null; room: string | null; floor: string | null; dropOff: 'DOOR' | 'GATE' | null;
  items: { name: string; sizeLabel: string | null; qty: number; unitPriceKes: number; isBundle: boolean }[];
  subtotalKes: number; deliveryFeeKes: number; serviceFeeKes: number; totalKes: number; mpesaCode: string;
  rider: { name: string; phone: string } | null; paymentProblem: string | null; createdAt: string;
}

export interface Me { id: string; name: string; phone: string; dateOfBirth: string; role: 'ADMIN' | 'CUSTOMER' }
export interface MeResponse { user: Me | null; needs: { profile: boolean; accessCode: boolean; adminCode: boolean } }

// ---- Admin ----
export type OrderStatus = 'NEW' | 'PAYMENT_REJECTED' | 'PAID' | 'PACKING' | 'RIDER_ASSIGNED' | 'READY_FOR_PICKUP' | 'ON_THE_WAY' | 'DELIVERED' | 'REFUSED' | 'CANCELLED';
export interface AdminOrder {
  id: string; ref: string; status: OrderStatus; customerStatus: CustomerStatus; paymentStatus: 'PENDING' | 'MATCHED' | 'REJECTED';
  rejectReason: string | null; fulfilment: 'DELIVERY' | 'PICKUP'; place: { id: number; name: string; distanceM: number } | null;
  room: string | null; floor: string | null; dropOff: 'DOOR' | 'GATE' | null; note: string | null; mpesaCode: string;
  subtotalKes: number; deliveryFeeKes: number; serviceFeeKes: number; totalKes: number; distanceM: number | null;
  riderName: string | null; riderPhone: string | null; createdAt: string; paidAt: string | null;
  user: { id: string; name: string; phone: string; dateOfBirth?: string };
  items: { id: number; name: string; sizeLabel: string | null; qty: number; unitSellPriceKes: number; unitBuyPriceKes: number; bundleId: number | null }[];
  checks: { id: number; result: string; notes: string | null; createdAt: string }[];
}
export interface AdminSize { id: number; productId: number; size: SizeKey; volumeMl: number; sellPriceKes: number; buyPriceKes: number; stockQty: number; lowStockAt: number; active: boolean }
export interface AdminProduct { id: number; slug: string; name: string; kind: string; abv: string; active: boolean; imageUrl: string | null; videoUrl: string | null; category: { id: number; name: string }; sizes: AdminSize[] }
export interface AdminBundle {
  id: number; slug: string; name: string; priceKes: number; active: boolean; separateKes: number; saveKes: number; savePct: number; available: number;
  items: { productSizeId: number; qty: number; productSize: AdminSize & { product: { name: string } } }[];
}
export interface AdminSettings {
  storeName: string; tillNumber: string; whatsappNumber: string; licenceNo: string | null; licenceExpiry: string | null;
  salesMode: 'DELIVERY' | 'SHOWCASE'; pickupEnabled: boolean; deliveryBaseKes: number; deliveryPerKmKes: number; deliveryStepM: number;
  serviceFeeKes: number; minAge: number; licence: { valid: boolean; daysLeft: number | null };
}
export interface Hours { weekday: number; opensAt: string; closesAt: string; closed: boolean }
export interface AdminPlace { id: number; name: string; distanceM: number; blocked: boolean; blockReason: string | null; sortOrder: number }
export interface Dashboard { ordersByStatus: Record<string, number>; lowStock: { id: number; name: string; size: SizeKey; stockQty: number }[]; alerts: { level: string; code: string; message: string }[]; canOrder: boolean; blocks: Block[] }
