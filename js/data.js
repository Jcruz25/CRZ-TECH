// Configuración global de CRZ TECH
const STORE_CONFIG = {
  exchangeRate: 46.50,
  euroBcvUrl: "https://ve.dolarapi.com/v1/euros/oficial",
  rateCacheKey: "crz_tech_eur_bcv_cache",
  rateCacheTtlMs: 1000 * 60 * 60 * 4,
  catalogStorageKey: "crz_tech_products_v1",
  salesLogStorageKey: "crz_tech_sales_log_v1",
  adminTokenKey: "crz_admin_access_token",
  adminRefreshTokenKey: "crz_admin_refresh_token",
  whatsappNumber: "584246446569",
  supabase: {
    url: "https://lzphiagnzhkpwfrstnde.supabase.co",
    anonKey: "sb_publishable_Qbgt7uiMbxvs3ZWeaGaz7w_PO17AXiO",
    bucket: "productos",
    table: "products",
    salesLogTable: "product_sales_log"
  }
};

const DEFAULT_PRODUCT_IMAGE = "https://placehold.co/300x220/F7F7F7/111827?text=CRZ+TECH";

function toIsoDateOrNow(value) {
  if (!value) return new Date().toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function normalizeProductMedia(product) {
  const gallery =
    Array.isArray(product.images) && product.images.length > 0
      ? product.images.filter(Boolean)
      : product.image
        ? [product.image]
        : [DEFAULT_PRODUCT_IMAGE];

  const priceUsd = Number(product.priceUsd) || 0;
  const prevPrice =
    product.previousPriceUsd !== undefined && product.previousPriceUsd !== null && product.previousPriceUsd !== ""
      ? Number(product.previousPriceUsd)
      : priceUsd;

  return {
    ...product,
    id: Number(product.id),
    priceUsd,
    previousPriceUsd: Number.isFinite(prevPrice) ? prevPrice : priceUsd,
    costUsd: Number(product.costUsd) || 0,
    arrivedAt: toIsoDateOrNow(product.arrivedAt || product.arrived_at),
    stock: Number(product.stock) || 0,
    image: gallery[0],
    images: gallery,
    tags: Array.isArray(product.tags) ? product.tags : [],
    compatibleModels: Array.isArray(product.compatibleModels) ? product.compatibleModels : [],
    specs: product.specs && typeof product.specs === "object" ? product.specs : {}
  };
}

function loadProductsCatalog() {
  try {
    const saved = localStorage.getItem(STORE_CONFIG.catalogStorageKey);
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed.map(normalizeProductMedia);
      }
    }
  } catch (error) {
    console.warn("No se pudo leer el catálogo desde localStorage:", error);
  }
  return PRODUCTS_DB.map(normalizeProductMedia);
}

function loadSalesLogLocal() {
  try {
    const saved = localStorage.getItem(STORE_CONFIG.salesLogStorageKey);
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (error) {
    console.warn("No se pudo leer el historial de estadísticas desde localStorage:", error);
  }
  return [];
}

function saveSalesLogLocal(logs) {
  localStorage.setItem(STORE_CONFIG.salesLogStorageKey, JSON.stringify(logs));
}

function hasSupabaseConfig() {
  const { url, anonKey } = STORE_CONFIG.supabase || {};
  return Boolean(url && anonKey && !anonKey.startsWith("PEGA_AQUI_"));
}

function getSupabaseHeaders(extraHeaders = {}) {
  const { anonKey } = STORE_CONFIG.supabase;
  const adminToken = sessionStorage.getItem(STORE_CONFIG.adminTokenKey);
  const headers = {
    apikey: anonKey,
    ...extraHeaders
  };

  if (adminToken) {
    headers.Authorization = `Bearer ${adminToken}`;
  } else if (anonKey && anonKey.startsWith("eyJ")) {
    headers.Authorization = `Bearer ${anonKey}`;
  }

  return headers;
}

async function refreshAdminSessionToken() {
  const refreshToken = sessionStorage.getItem(STORE_CONFIG.adminRefreshTokenKey);
  if (!refreshToken || !hasSupabaseConfig()) return false;

  const { url, anonKey } = STORE_CONFIG.supabase;
  const res = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ refresh_token: refreshToken })
  });

  if (!res.ok) return false;
  const data = await res.json();
  if (!data.access_token) return false;

  sessionStorage.setItem(STORE_CONFIG.adminTokenKey, data.access_token);
  if (data.refresh_token) {
    sessionStorage.setItem(STORE_CONFIG.adminRefreshTokenKey, data.refresh_token);
  }
  return true;
}

async function supabaseFetchWithAuth(input, init = {}) {
  const baseHeaders = init.headers || {};
  let res = await fetch(input, {
    ...init,
    headers: getSupabaseHeaders(baseHeaders)
  });

  if (res.status === 401 && sessionStorage.getItem(STORE_CONFIG.adminRefreshTokenKey)) {
    const refreshed = await refreshAdminSessionToken();
    if (refreshed) {
      res = await fetch(input, {
        ...init,
        headers: getSupabaseHeaders(baseHeaders)
      });
    }
  }

  if (res.status === 401 && typeof window.onAdminSessionExpired === "function") {
    window.onAdminSessionExpired();
  }

  return res;
}

function mapDbRowToProduct(row) {
  return normalizeProductMedia({
    id: Number(row.id),
    sku: row.sku || "",
    partNumber: row.part_number || "",
    name: row.name || "",
    category: row.category || "equipos",
    type: row.type || "repuesto",
    priceUsd: Number(row.price_usd) || 0,
    previousPriceUsd:
      row.previous_price_usd !== undefined && row.previous_price_usd !== null
        ? Number(row.previous_price_usd)
        : Number(row.price_usd) || 0,
    costUsd: Number(row.cost_usd) || 0,
    arrivedAt: row.arrived_at || row.created_at || new Date().toISOString(),
    stock: Number(row.stock) || 0,
    image: row.image || "",
    images: Array.isArray(row.images) ? row.images : [],
    tags: Array.isArray(row.tags) ? row.tags : [],
    compatibleModels: Array.isArray(row.compatible_models) ? row.compatible_models : [],
    specs: row.specs && typeof row.specs === "object" ? row.specs : {}
  });
}

function mapProductToDbRow(product) {
  const normalized = normalizeProductMedia(product);
  return {
    id: Number(normalized.id),
    sku: normalized.sku,
    part_number: normalized.partNumber,
    name: normalized.name,
    category: normalized.category,
    type: normalized.type,
    price_usd: Number(normalized.priceUsd),
    previous_price_usd: Number(normalized.previousPriceUsd ?? normalized.priceUsd),
    cost_usd: Number(normalized.costUsd ?? 0),
    arrived_at: toIsoDateOrNow(normalized.arrivedAt),
    stock: Number(normalized.stock),
    image: normalized.image,
    images: normalized.images,
    tags: normalized.tags || [],
    compatible_models: normalized.compatibleModels || [],
    specs: normalized.specs || {},
    updated_at: new Date().toISOString()
  };
}

function mapDbRowToSalesLog(row) {
  return {
    id: row.id ?? `${row.product_id}-${row.sold_at || row.created_at || Date.now()}`,
    productId: Number(row.product_id),
    sku: row.sku || "",
    productName: row.product_name || "",
    previousPriceUsd: row.previous_price_usd !== null && row.previous_price_usd !== undefined ? Number(row.previous_price_usd) : null,
    newPriceUsd: row.new_price_usd !== null && row.new_price_usd !== undefined ? Number(row.new_price_usd) : null,
    costUsd: Number(row.cost_usd) || 0,
    soldQty: Number(row.sold_qty) || 0,
    salePriceUsd: Number(row.sale_price_usd) || 0,
    marginUsd: Number(row.margin_usd) || 0,
    marginPct: Number(row.margin_pct) || 0,
    arrivedAt: row.arrived_at || null,
    soldAt: row.sold_at || row.created_at || new Date().toISOString(),
    daysToSell: row.days_to_sell !== null && row.days_to_sell !== undefined ? Number(row.days_to_sell) : null
  };
}

function mapSalesLogToDbRow(entry) {
  return {
    product_id: Number(entry.productId),
    sku: entry.sku || "",
    product_name: entry.productName || "",
    previous_price_usd: entry.previousPriceUsd !== null && entry.previousPriceUsd !== undefined ? Number(entry.previousPriceUsd) : null,
    new_price_usd: entry.newPriceUsd !== null && entry.newPriceUsd !== undefined ? Number(entry.newPriceUsd) : null,
    cost_usd: Number(entry.costUsd) || 0,
    sold_qty: Number(entry.soldQty) || 0,
    sale_price_usd: Number(entry.salePriceUsd) || 0,
    margin_usd: Number(entry.marginUsd) || 0,
    margin_pct: Number(entry.marginPct) || 0,
    arrived_at: entry.arrivedAt ? toIsoDateOrNow(entry.arrivedAt) : null,
    sold_at: toIsoDateOrNow(entry.soldAt),
    days_to_sell: entry.daysToSell !== null && entry.daysToSell !== undefined ? Number(entry.daysToSell) : null
  };
}

async function fetchSalesLogFromCloud() {
  if (!hasSupabaseConfig() || !STORE_CONFIG.supabase.salesLogTable) {
    return loadSalesLogLocal();
  }
  const { url, salesLogTable } = STORE_CONFIG.supabase;
  const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/${salesLogTable}?select=*&sold_at=desc&limit=200`;
  const res = await supabaseFetchWithAuth(endpoint, { method: "GET" });
  if (!res.ok) return loadSalesLogLocal();
  const rows = await res.json();
  if (!Array.isArray(rows)) return loadSalesLogLocal();
  const mapped = rows.map(mapDbRowToSalesLog);
  saveSalesLogLocal(mapped);
  return mapped;
}

async function recordSalesLogEntry(entry) {
  const current = loadSalesLogLocal();
  const localItem = {
    ...entry,
    id: entry.id || `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  };
  const next = [localItem, ...current].slice(0, 300);
  saveSalesLogLocal(next);

  if (!hasSupabaseConfig() || !STORE_CONFIG.supabase.salesLogTable) {
    return localItem;
  }

  const { url, salesLogTable } = STORE_CONFIG.supabase;
  const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/${salesLogTable}`;
  const res = await supabaseFetchWithAuth(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify(mapSalesLogToDbRow(entry))
  });

  if (res.ok) {
    const [saved] = await res.json();
    if (saved) {
      const mapped = mapDbRowToSalesLog(saved);
      const updated = [mapped, ...next.filter((x) => x.id !== localItem.id)];
      saveSalesLogLocal(updated);
      return mapped;
    }
  }
  return localItem;
}

async function clearAllSalesLogInCloud() {
  saveSalesLogLocal([]);
  if (!hasSupabaseConfig() || !STORE_CONFIG.supabase.salesLogTable) return;
  const { url, salesLogTable } = STORE_CONFIG.supabase;
  const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/${salesLogTable}?id=not.is.null`;
  const res = await supabaseFetchWithAuth(endpoint, { method: "DELETE" });
  if (!res.ok) {
    throw new Error("No se pudo limpiar el historial de estadísticas en Supabase.");
  }
}

async function fetchProductsFromCloud() {
  if (!hasSupabaseConfig() || !STORE_CONFIG.supabase.table) {
    return loadProductsCatalog();
  }

  const { url, table } = STORE_CONFIG.supabase;
  const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/${table}?select=*&order=id.asc`;

  const res = await fetch(endpoint, {
    method: "GET",
    headers: getSupabaseHeaders()
  });

  if (!res.ok) {
    throw new Error("No se pudo obtener el catálogo desde Supabase.");
  }

  const rows = await res.json();
  const mapped = Array.isArray(rows) ? rows.map(mapDbRowToProduct) : [];
  localStorage.setItem(STORE_CONFIG.catalogStorageKey, JSON.stringify(mapped));
  return mapped;
}

async function upsertProductInCloud(product) {
  const normalized = normalizeProductMedia(product);

  const currentLocal = loadProductsCatalog();
  const exists = currentLocal.some((p) => Number(p.id) === Number(normalized.id));
  const nextLocal = exists
    ? currentLocal.map((p) => (Number(p.id) === Number(normalized.id) ? normalized : p))
    : [...currentLocal, normalized];
  localStorage.setItem(STORE_CONFIG.catalogStorageKey, JSON.stringify(nextLocal));

  if (!hasSupabaseConfig() || !STORE_CONFIG.supabase.table) {
    return normalized;
  }

  const { url, table } = STORE_CONFIG.supabase;
  const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/${table}?on_conflict=id`;

  const res = await supabaseFetchWithAuth(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation"
    },
    body: JSON.stringify(mapProductToDbRow(normalized))
  });

  if (!res.ok) {
    throw new Error("No se pudo guardar el producto en Supabase.");
  }

  const [savedRow] = await res.json();
  return savedRow ? mapDbRowToProduct(savedRow) : normalized;
}

async function syncProductsBatchToCloud(productsList) {
  const normalizedList = productsList.map(normalizeProductMedia);
  localStorage.setItem(STORE_CONFIG.catalogStorageKey, JSON.stringify(normalizedList));

  if (!hasSupabaseConfig() || !STORE_CONFIG.supabase.table) {
    return normalizedList;
  }

  const { url, table } = STORE_CONFIG.supabase;
  const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/${table}?on_conflict=id`;

  const res = await supabaseFetchWithAuth(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation"
    },
    body: JSON.stringify(normalizedList.map(mapProductToDbRow))
  });

  if (!res.ok) {
    throw new Error("No se pudo sincronizar el lote con Supabase.");
  }

  const rows = await res.json();
  return Array.isArray(rows) ? rows.map(mapDbRowToProduct) : normalizedList;
}

async function deleteProductInCloud(productId) {
  const currentLocal = loadProductsCatalog().filter((p) => Number(p.id) !== Number(productId));
  localStorage.setItem(STORE_CONFIG.catalogStorageKey, JSON.stringify(currentLocal));

  if (!hasSupabaseConfig() || !STORE_CONFIG.supabase.table) return;

  const { url, table } = STORE_CONFIG.supabase;
  const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/${table}?id=eq.${encodeURIComponent(productId)}`;

  const res = await supabaseFetchWithAuth(endpoint, {
    method: "DELETE"
  });

  if (!res.ok) {
    throw new Error("No se pudo eliminar el producto en Supabase.");
  }
}

// Submenús por categoría (marcas, tipos de almacenamiento y subgrupos)
const CATEGORY_SUBMENUS = {
  equipos: {
    title: "Marcas de Equipos",
    items: [
      { label: "Lenovo", query: "Lenovo", meta: "ThinkPad / IdeaPad" },
      { label: "HP", query: "HP", meta: "Pavilion / ProBook" },
      { label: "Dell", query: "Dell", meta: "Latitude / Inspiron" },
      { label: "Apple", query: "MacBook", meta: "MacBook Air / Pro" },
      { label: "ASUS", query: "ASUS", meta: "VivoBook / ZenBook" }
    ]
  },
  moviles: {
    title: "Marcas de Teléfonos",
    items: [
      { label: "Samsung", query: "Samsung", meta: "Galaxy S / A" },
      { label: "Apple", query: "iPhone", meta: "iPhone" },
      { label: "Xiaomi", query: "Xiaomi", meta: "Redmi / POCO" },
      { label: "Motorola", query: "Motorola", meta: "Moto G / Edge" }
    ]
  },
  "repuestos-laptop": {
    title: "Repuestos por Marca",
    items: [
      { label: "HP", query: "HP", meta: "Baterías / LCD" },
      { label: "Lenovo", query: "Lenovo", meta: "Pantallas / Teclados" },
      { label: "Apple", query: "MacBook", meta: "A2179 / A2337" },
      { label: "Dell", query: "Dell", meta: "Pantallas / Cargadores" }
    ]
  },
  "repuestos-movil": {
    title: "Repuestos por Marca",
    items: [
      { label: "Samsung", query: "Samsung", meta: "Módulos / Flex" },
      { label: "Apple", query: "iPhone", meta: "Pantallas / Baterías" },
      { label: "Xiaomi", query: "Xiaomi", meta: "Módulos / Pines" }
    ]
  },
  almacenamiento: {
    title: "Tipo de Almacenamiento",
    items: [
      { label: "SSD M.2 NVMe", query: "NVMe", meta: "PCIe M.2" },
      { label: "SSD SATA 2.5\"", query: "SATA", meta: "2.5 pulg." },
      { label: "Disco Duro HDD", query: "HDD", meta: "Mecánico" },
      { label: "Memoria RAM", query: "RAM", meta: "DDR4 / DDR5" }
    ]
  },
  herramientas: {
    title: "Tipos de Herramienta",
    items: [
      { label: "Precisión y Puntas", query: "64", meta: "Destornilladores" },
      { label: "Soldadura y Calor", query: "Soldadura", meta: "Estaciones / Cautín" },
      { label: "Limpieza y Insumos", query: "Limpieza", meta: "Alcohol / Pasta" }
    ]
  }
};

// Catálogo inicial (Equipos y Repuestos)
const PRODUCTS_DB = [
  {
    id: 1,
    sku: "CRZ-BAT-HT03",
    partNumber: "L11119-855 / HT03XL",
    name: "Batería Interna HP HT03XL (41.9Wh, 11.55V)",
    category: "repuestos-laptop",
    type: "repuesto",
    priceUsd: 35.00,
    previousPriceUsd: 35.00,
    costUsd: 20.00,
    arrivedAt: "2026-11-01T10:00:00.000Z",
    stock: 12,
    tags: ["N/P: L11119-855", "11.55V", "3 Celdas"],
    image: "https://placehold.co/300x220/F7F7F7/111827?text=Bateria+HP+HT03XL",
    images: ["https://placehold.co/300x220/F7F7F7/111827?text=Bateria+HP+HT03XL"],
    compatibleModels: [
      "HP Pavilion 14-CE / 14-CF / 14-CK / 14-CM",
      "HP Pavilion 15-CS / 15-CW / 15-DA / 15-DB",
      "HP 240 G7 / 245 G7 / 250 G7 / 255 G7"
    ],
    specs: {
      "Voltaje Nominal": "11.55V",
      "Capacidad": "41.9Wh / 3615mAh",
      "Disponibilidad": "Entrega inmediata"
    }
  },
  {
    id: 2,
    sku: "CRZ-EQ-S24U",
    partNumber: "SM-S928B",
    name: "Samsung Galaxy S24 Ultra (256GB / 12GB RAM)",
    category: "moviles",
    type: "equipo",
    priceUsd: 1050.00,
    previousPriceUsd: 1050.00,
    costUsd: 880.00,
    arrivedAt: "2026-11-05T10:00:00.000Z",
    stock: 4,
    tags: ["Snapdragon 8 Gen 3", "256GB", "12GB RAM"],
    image: "https://placehold.co/300x220/F7F7F7/111827?text=Galaxy+S24+Ultra",
    images: ["https://placehold.co/300x220/F7F7F7/111827?text=Galaxy+S24+Ultra"],
    compatibleModels: [],
    specs: {
      "Procesador": "Snapdragon 8 Gen 3 for Galaxy",
      "Memoria / Almacenamiento": "12GB RAM / 256GB",
      "Pantalla": "6.8\" Dynamic AMOLED 2X 120Hz"
    }
  },
  {
    id: 3,
    sku: "CRZ-LAP-T14S",
    partNumber: "20W0-T14S",
    name: "Laptop Lenovo ThinkPad T14s Gen 2 (Core i7 / 16GB)",
    category: "equipos",
    type: "equipo",
    priceUsd: 540.00,
    previousPriceUsd: 540.00,
    costUsd: 420.00,
    arrivedAt: "2026-11-08T10:00:00.000Z",
    stock: 3,
    tags: ["Core i7", "512GB NVMe", "16GB RAM"],
    image: "https://placehold.co/300x220/F7F7F7/111827?text=ThinkPad+T14s",
    images: ["https://placehold.co/300x220/F7F7F7/111827?text=ThinkPad+T14s"],
    compatibleModels: [],
    specs: {
      "Procesador": "Intel Core i7-1165G7 (11va Gen)",
      "RAM / SSD": "16GB RAM / 512GB SSD NVMe",
      "Pantalla": "14\" Full HD"
    }
  },
  {
    id: 4,
    sku: "CRZ-LCD-156F",
    partNumber: "NT156FHM-N61",
    name: "Pantalla LCD Repuesto 15.6\" Slim Full HD (30 Pines)",
    category: "repuestos-laptop",
    type: "repuesto",
    priceUsd: 58.00,
    previousPriceUsd: 58.00,
    costUsd: 36.00,
    arrivedAt: "2026-11-10T10:00:00.000Z",
    stock: 7,
    tags: ["30-Pin eDP", "1920x1080", "15.6\""],
    image: "https://placehold.co/300x220/F7F7F7/111827?text=Pantalla+15.6+30p",
    images: ["https://placehold.co/300x220/F7F7F7/111827?text=Pantalla+15.6+30p"],
    compatibleModels: [
      "HP Pavilion 15-CS / 15-DW / 15-DY",
      "Lenovo IdeaPad 3 15ITL6 / 15ADA05",
      "Dell Inspiron 15 3511 / 3520"
    ],
    specs: {
      "Conector": "30 Pines eDP",
      "Resolución": "1920 x 1080 (Full HD)",
      "Acabado": "Mate"
    }
  },
  {
    id: 5,
    sku: "CRZ-MOD-A54",
    partNumber: "GH82-31214A",
    name: "Módulo Pantalla Samsung Galaxy A54 5G con Marco",
    category: "repuestos-movil",
    type: "repuesto",
    priceUsd: 78.00,
    previousPriceUsd: 78.00,
    costUsd: 50.00,
    arrivedAt: "2026-11-12T10:00:00.000Z",
    stock: 2,
    tags: ["Con Marco", "120Hz", "Galaxy A54"],
    image: "https://placehold.co/300x220/F7F7F7/111827?text=Modulo+Galaxy+A54",
    images: ["https://placehold.co/300x220/F7F7F7/111827?text=Modulo+Galaxy+A54"],
    compatibleModels: [
      "Samsung Galaxy A54 5G (SM-A546E / SM-A546B)"
    ],
    specs: {
      "Presentación": "Módulo con Marco",
      "Tasa de Refresco": "120Hz"
    }
  },
  {
    id: 6,
    sku: "CRZ-SSD-1TB",
    partNumber: "SNV2S/1000G",
    name: "Unidad SSD 1TB M.2 2280 PCIe NVMe",
    category: "almacenamiento",
    type: "repuesto",
    priceUsd: 62.00,
    previousPriceUsd: 62.00,
    costUsd: 42.00,
    arrivedAt: "2026-11-14T10:00:00.000Z",
    stock: 15,
    tags: ["PCIe NVMe", "M.2 2280", "1TB"],
    image: "https://placehold.co/300x220/F7F7F7/111827?text=SSD+NVMe+1TB",
    images: ["https://placehold.co/300x220/F7F7F7/111827?text=SSD+NVMe+1TB"],
    compatibleModels: [
      "Laptops y PCs de escritorio con ranura M.2 NVMe"
    ],
    specs: {
      "Interfaz": "PCIe NVMe",
      "Factor de Forma": "M.2 2280",
      "Capacidad": "1TB"
    }
  },
  {
    id: 7,
    sku: "CRZ-KEY-A2179",
    partNumber: "A2179-US-BL",
    name: "Teclado MacBook Air 13\" A2179 (2020)",
    category: "repuestos-laptop",
    type: "repuesto",
    priceUsd: 32.00,
    previousPriceUsd: 32.00,
    costUsd: 18.00,
    arrivedAt: "2026-11-15T10:00:00.000Z",
    stock: 5,
    tags: ["Layout US", "A2179", "13\""],
    image: "https://placehold.co/300x220/F7F7F7/111827?text=Teclado+A2179",
    images: ["https://placehold.co/300x220/F7F7F7/111827?text=Teclado+A2179"],
    compatibleModels: [
      "MacBook Air 13\" Retina A2179 (2020)",
      "MacBook Air 13\" M1 A2337 (2020)"
    ],
    specs: {
      "Distribución": "Inglés (US)",
      "Modelo Base": "A2179"
    }
  },
  {
    id: 8,
    sku: "CRZ-TOOL-64",
    partNumber: "CRZ-PRO-KIT64",
    name: "Kit Destornilladores de Precisión 64 en 1",
    category: "herramientas",
    type: "equipo",
    priceUsd: 24.00,
    previousPriceUsd: 24.00,
    costUsd: 12.00,
    arrivedAt: "2026-11-16T10:00:00.000Z",
    stock: 9,
    tags: ["64 Puntas", "Precisión", "Taller"],
    image: "https://placehold.co/300x220/F7F7F7/111827?text=Kit+Precision+64",
    images: ["https://placehold.co/300x220/F7F7F7/111827?text=Kit+Precision+64"],
    compatibleModels: [
      "Reparación de teléfonos, laptops y electrónica"
    ],
    specs: {
      "Cantidad": "64 puntas + mango",
      "Uso": "Electrónica y precisión"
    }
  }
];