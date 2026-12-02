const priceKey = (key: string, id: string) => `${key}:price:${id}`;

export function savedCartPrice(key: string, id: string) {
  try { return localStorage.getItem(priceKey(key, id)); } catch { return null; }
}

export function saveCartPrice(key: string, id: string, price: string | null) {
  if (price === null) localStorage.removeItem(priceKey(key, id));
  else localStorage.setItem(priceKey(key, id), price);
}
