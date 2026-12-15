let adminProducts = loadProductsCatalog();
let salesLogEntries = loadSalesLogLocal();
let selectedAdminCategory = "all";
let currentImages = [];
let unsavedUploadedImages = [];
let toastTimer = null;
let resetModalCloseTimer = null;

const ADMIN_TOKEN_KEY = STORE_CONFIG.adminTokenKey || "crz_admin_access_token";
const ADMIN_REFRESH_TOKEN_KEY = STORE_CONFIG.adminRefreshTokenKey || "crz_admin_refresh_token";

const CATEGORY_LABELS = {
  all: "Todas",
  equipos: "Laptops & PCs",
  moviles: "Teléfonos",
  "repuestos-laptop": "Repuestos Laptop",
  "repuestos-movil": "Repuestos Móviles",
  almacenamiento: "Almacenamiento",
  herramientas: "Herramientas"
};

const adminLoginScreen = document.getElementById("adminLoginScreen");
const adminAppWrapper = document.getElementById("adminAppWrapper");
const adminLoginForm = document.getElementById("adminLoginForm");
const adminEmailInput = document.getElementById("adminEmailInput");
const adminPasswordInput = document.getElementById("adminPasswordInput");
const adminLoginError = document.getElementById("adminLoginError");
const adminLoginBtn = document.getElementById("adminLoginBtn");
const adminLogoutBtn = document.getElementById("adminLogoutBtn");

const productForm = document.getElementById("productForm");
const formHeading = document.getElementById("formHeading");
const cancelEditBtn = document.getElementById("cancelEditBtn");
const saveProductBtn = document.getElementById("saveProductBtn");
const adminInventoryList = document.getElementById("adminInventoryList");
const adminCount = document.getElementById("adminCount");
const adminRateDisplay = document.getElementById("adminRateDisplay");
const adminCategoryFilters = document.getElementById("adminCategoryFilters");

const imageFileInput = document.getElementById("imageFileInput");
const uploadStatusText = document.getElementById("uploadStatusText");
const imageGalleryPreview = document.getElementById("imageGalleryPreview");

const resetDefaultBtn = document.getElementById("resetDefaultBtn");
const resetConfirmModal = document.getElementById("resetConfirmModal");
const closeResetModalBtn = document.getElementById("closeResetModalBtn");
const cancelResetModalBtn = document.getElementById("cancelResetModalBtn");
const resetConfirmInput = document.getElementById("resetConfirmInput");
const confirmResetBaseBtn = document.getElementById("confirmResetBaseBtn");

const statTotalMargin = document.getElementById("statTotalMargin");
const statAvgMarginPct = document.getElementById("statAvgMarginPct");
const statAvgDays = document.getElementById("statAvgDays");
const statTotalUnits = document.getElementById("statTotalUnits");
const statsHistoryBody = document.getElementById("statsHistoryBody");
const clearStatsBtn = document.getElementById("clearStatsBtn");

const fields = {
  id: document.getElementById("productId"),
  sku: document.getElementById("skuInput"),
  partNumber: document.getElementById("partNumberInput"),
  name: document.getElementById("nameInput"),
  category: document.getElementById("categoryInput"),
  type: document.getElementById("typeInput"),
  priceUsd: document.getElementById("priceInput"),
  costUsd: document.getElementById("costInput"),
  stock: document.getElementById("stockInput"),
  arrivedAt: document.getElementById("arrivedAtInput"),
  tags: document.getElementById("tagsInput"),
  compatibleModels: document.getElementById("compatInput"),
  specs: document.getElementById("specsInput")
};

// Notificación flotante tipo carrito al guardar / borrar / importar
const toastEl = document.createElement("div");
toastEl.className = "toast-notification";
toastEl.setAttribute("role", "status");
toastEl.setAttribute("aria-live", "polite");
document.body.appendChild(toastEl);

function showAdminToast(title, message) {
  toastEl.innerHTML = `
    <span class="toast-notification__title">${title}</span>
    <span>${message}</span>
  `;
  toastEl.classList.add("show");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("show");
  }, 2400);
}

function toDatetimeLocalValue(isoOrDate) {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatShortDate(iso) {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return d.toLocaleDateString("es-VE", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit"
  });
}

function formatDaysToSell(days) {
  if (days === null || days === undefined || Number.isNaN(Number(days))) return "--";
  const num = Number(days);
  if (num < 1) {
    const hours = Math.max(1, Math.round(num * 24));
    return `${hours} h`;
  }
  return `${num.toFixed(1)} días`;
}

function escapePdfHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildProductCostSaleRow(item) {
  const cost = Number(item.costUsd) || 0;
  const sale = Number(item.priceUsd) || 0;
  const stock = Number(item.stock) || 0;
  const unitMargin = sale - cost;
  const marginPct = sale > 0 ? (unitMargin / sale) * 100 : 0;
  const stockCost = cost * stock;
  const stockSale = sale * stock;
  const stockMargin = unitMargin * stock;

  return {
    sku: item.sku || "--",
    name: item.name || "Sin nombre",
    category: item.category || "sin-categoria",
    arrived: formatShortDate(item.arrivedAt),
    stock,
    cost,
    sale,
    unitMargin,
    marginPct,
    stockCost,
    stockSale,
    stockMargin
  };
}

function renderPdfProductTableRows(rowsData) {
  return rowsData
    .map(
      (r) => `
      <tr>
        <td class="mono">${escapePdfHtml(r.sku)}</td>
        <td><strong>${escapePdfHtml(r.name)}</strong></td>
        <td class="mono">${escapePdfHtml(r.arrived)}</td>
        <td class="num mono">${r.stock}</td>
        <td class="num mono">$${r.cost.toFixed(2)}</td>
        <td class="num mono"><strong>$${r.sale.toFixed(2)}</strong></td>
        <td class="num mono">$${r.unitMargin.toFixed(2)} (${r.marginPct.toFixed(1)}%)</td>
        <td class="num mono">$${r.stockMargin.toFixed(2)}</td>
      </tr>
    `
    )
    .join("");
}

function exportCatalogCostSalePdf() {
  const sourceProducts =
    selectedAdminCategory && selectedAdminCategory !== "all"
      ? adminProducts.filter((p) => p.category === selectedAdminCategory)
      : adminProducts;

  if (!Array.isArray(sourceProducts) || sourceProducts.length === 0) {
    alert("No hay productos para exportar a PDF en la selección actual.");
    return;
  }

  const allRows = sourceProducts.map(buildProductCostSaleRow);
  const totalCost = allRows.reduce((acc, r) => acc + r.stockCost, 0);
  const totalSale = allRows.reduce((acc, r) => acc + r.stockSale, 0);
  const totalMargin = allRows.reduce((acc, r) => acc + r.stockMargin, 0);
  const avgPct = totalSale > 0 ? (totalMargin / totalSale) * 100 : 0;
  const generatedAt = new Date().toLocaleString("es-VE");

  const sectionOrder = Object.keys(CATEGORY_LABELS).filter((k) => k !== "all");
  const extraCategories = [...new Set(allRows.map((r) => r.category))].filter(
    (cat) => !sectionOrder.includes(cat)
  );
  const orderedCategories = [...sectionOrder, ...extraCategories];

  const sectionsHtml = orderedCategories
    .map((catKey) => {
      const catRows = allRows.filter((r) => r.category === catKey);
      if (catRows.length === 0) return "";

      const sectionLabel = CATEGORY_LABELS[catKey] || catKey;
      const secCost = catRows.reduce((acc, r) => acc + r.stockCost, 0);
      const secSale = catRows.reduce((acc, r) => acc + r.stockSale, 0);
      const secMargin = catRows.reduce((acc, r) => acc + r.stockMargin, 0);
      const secPct = secSale > 0 ? (secMargin / secSale) * 100 : 0;

      return `
        <section class="section-block">
          <div class="section-header">
            <div>
              <span class="section-title">${escapePdfHtml(sectionLabel)}</span>
              <span class="section-count">(${catRows.length} producto${catRows.length === 1 ? "" : "s"})</span>
            </div>
            <div class="section-subtotals mono">
              Costo Stock: <strong>$${secCost.toFixed(2)}</strong> •
              Venta Stock: <strong>$${secSale.toFixed(2)}</strong> •
              Margen: <strong>$${secMargin.toFixed(2)} (${secPct.toFixed(1)}%)</strong>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>SKU</th>
                <th>Producto</th>
                <th>Llegada</th>
                <th class="num">Stock</th>
                <th class="num">Costo Unit.</th>
                <th class="num">Venta Unit.</th>
                <th class="num">Margen Unit.</th>
                <th class="num">Margen Stock</th>
              </tr>
            </thead>
            <tbody>
              ${renderPdfProductTableRows(catRows)}
            </tbody>
          </table>
        </section>
      `;
    })
    .join("");

  const printWindow = window.open("", "_blank", "width=1020,height=740");
  if (!printWindow) {
    alert("Permite las ventanas emergentes en tu navegador para generar el PDF.");
    return;
  }

  printWindow.document.write(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>CRZ TECH - Reporte por Sección (Costo vs. Venta)</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: Inter, Arial, sans-serif;
      color: #111827;
      margin: 24px;
      font-size: 12px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #111827;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    .header h1 {
      margin: 0 0 4px;
      font-size: 18px;
    }
    .meta {
      color: #4b5563;
      font-size: 11px;
    }
    .summary {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-bottom: 18px;
    }
    .box {
      border: 1px solid #d1d5db;
      border-radius: 6px;
      padding: 10px;
      background: #f9fafb;
    }
    .box__label {
      font-size: 10px;
      text-transform: uppercase;
      color: #6b7280;
    }
    .box__val {
      font-size: 15px;
      font-weight: 700;
      margin-top: 3px;
    }
    .section-block {
      margin-bottom: 18px;
      break-inside: avoid;
    }
    .section-header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 8px;
      background: #eef2ff;
      border: 1px solid #c7d2fe;
      border-bottom: none;
      border-radius: 6px 6px 0 0;
      padding: 8px 10px;
    }
    .section-title {
      font-weight: 700;
      font-size: 13px;
      color: #111827;
    }
    .section-count {
      font-size: 11px;
      color: #4b5563;
      margin-left: 6px;
    }
    .section-subtotals {
      font-size: 11px;
      color: #1f2937;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th, td {
      border: 1px solid #e5e7eb;
      padding: 7px 8px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f9fafb;
      font-size: 11px;
    }
    .num { text-align: right; }
    .mono { font-family: "JetBrains Mono", Consolas, monospace; font-size: 11px; }
    @media print {
      body { margin: 12px; }
      @page { size: landscape; margin: 10mm; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>CRZ TECH — Catálogo por Sección: Costo vs. Precio de Venta</h1>
      <div class="meta">Tasa de referencia EUR BCV: ${Number(STORE_CONFIG.exchangeRate).toFixed(2)} VES</div>
    </div>
    <div class="meta" style="text-align: right;">
      Generado: ${escapePdfHtml(generatedAt)}<br />
      Total productos: ${allRows.length}
    </div>
  </div>

  <div class="summary">
    <div class="box">
      <div class="box__label">Valor Inventario (Costo)</div>
      <div class="box__val mono">$${totalCost.toFixed(2)}</div>
    </div>
    <div class="box">
      <div class="box__label">Valor Inventario (Venta)</div>
      <div class="box__val mono">$${totalSale.toFixed(2)}</div>
    </div>
    <div class="box">
      <div class="box__label">Margen Potencial Stock</div>
      <div class="box__val mono">$${totalMargin.toFixed(2)}</div>
    </div>
    <div class="box">
      <div class="box__label">Margen Promedio</div>
      <div class="box__val mono">${avgPct.toFixed(1)}%</div>
    </div>
  </div>

  ${sectionsHtml}

  <script>
    window.addEventListener("load", () => {
      setTimeout(() => {
        window.print();
      }, 150);
    });
  </script>
</body>
</html>`);

  printWindow.document.close();
}

document.getElementById("exportPdfBtn")?.addEventListener("click", exportCatalogCostSalePdf);

function renderStatisticsModule() {
  if (!statsHistoryBody) return;

  const saleEntries = salesLogEntries.filter((e) => Number(e.soldQty) > 0);
  const totalUnits = saleEntries.reduce((sum, e) => sum + (Number(e.soldQty) || 0), 0);
  const totalMargin = saleEntries.reduce((sum, e) => sum + (Number(e.marginUsd) || 0), 0);

  const validPct = saleEntries
    .map((e) => Number(e.marginPct))
    .filter((v) => Number.isFinite(v));
  const avgMarginPct =
    validPct.length > 0 ? validPct.reduce((a, b) => a + b, 0) / validPct.length : 0;

  const validDays = saleEntries
    .map((e) => Number(e.daysToSell))
    .filter((d) => Number.isFinite(d) && d >= 0);
  const avgDays =
    validDays.length > 0 ? validDays.reduce((a, b) => a + b, 0) / validDays.length : null;

  if (statTotalMargin) statTotalMargin.textContent = `$${totalMargin.toFixed(2)}`;
  if (statAvgMarginPct) statAvgMarginPct.textContent = `${avgMarginPct.toFixed(1)}%`;
  if (statAvgDays) statAvgDays.textContent = avgDays !== null ? formatDaysToSell(avgDays) : "-- días";
  if (statTotalUnits) statTotalUnits.textContent = String(totalUnits);

  if (salesLogEntries.length === 0) {
    statsHistoryBody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align: center; color: var(--text-muted); padding: 20px;">
          Sin registros de ventas o cambios de precio todavía.
        </td>
      </tr>
    `;
    return;
  }

  statsHistoryBody.innerHTML = salesLogEntries
    .slice(0, 50)
    .map((entry) => {
      const isSale = Number(entry.soldQty) > 0;
      const badge = isSale
        ? `<span class="badge-sale">VENTA (${entry.soldQty}u)</span>`
        : `<span class="badge-price">PRECIO</span>`;

      const prevP = entry.previousPriceUsd !== null && entry.previousPriceUsd !== undefined
        ? `$${Number(entry.previousPriceUsd).toFixed(2)}`
        : "--";
      const currP = entry.newPriceUsd !== null && entry.newPriceUsd !== undefined
        ? `$${Number(entry.newPriceUsd).toFixed(2)}`
        : "--";

      const marginCell = isSale
        ? `<strong>$${Number(entry.marginUsd).toFixed(2)}</strong> <span class="mono-text" style="color: var(--text-muted);">(${Number(entry.marginPct).toFixed(1)}%)</span>`
        : `<span style="color: var(--text-muted);">--</span>`;

      const rotationCell = isSale ? formatDaysToSell(entry.daysToSell) : `<span style="color: var(--text-muted);">--</span>`;

      return `
        <tr>
          <td>${badge}</td>
          <td><strong>${entry.productName}</strong> <span class="mono-text" style="color: var(--text-muted);">(${entry.sku})</span></td>
          <td class="mono-text">${formatShortDate(entry.arrivedAt)}</td>
          <td class="mono-text">${prevP} → ${currP}</td>
          <td>${marginCell}</td>
          <td class="mono-text">${rotationCell}</td>
          <td class="mono-text">${formatShortDate(entry.soldAt)}</td>
        </tr>
      `;
    })
    .join("");
}

function clearAdminSessionStorage() {
  sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  sessionStorage.removeItem(ADMIN_REFRESH_TOKEN_KEY);
}

function showLoginScreen(errorMsg = "") {
  clearAdminSessionStorage();
  if (adminAppWrapper) adminAppWrapper.style.display = "none";
  if (adminLoginScreen) adminLoginScreen.style.display = "flex";
  if (adminLoginError) {
    adminLoginError.textContent = errorMsg;
    adminLoginError.style.display = errorMsg ? "block" : "none";
  }
}

window.onAdminSessionExpired = function () {
  showLoginScreen("Tu sesión expiró. Inicia sesión nuevamente para continuar.");
};

function showAdminPanel() {
  if (adminLoginScreen) adminLoginScreen.style.display = "none";
  if (adminAppWrapper) adminAppWrapper.style.display = "block";
  updateAdminRateBadge();
  syncAdminEuroBcvRate();
  initAdminCatalog();
}

async function verifyAdminSessionToken(token) {
  if (!token || !hasSupabaseConfig()) return false;
  const { url, anonKey } = STORE_CONFIG.supabase;
  const res = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/user`, {
    method: "GET",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`
    }
  });
  if (res.ok) return true;
  if (res.status === 401 && typeof refreshAdminSessionToken === "function") {
    return await refreshAdminSessionToken();
  }
  return false;
}

async function signInAdminWithSupabase(email, password) {
  const { url, anonKey } = STORE_CONFIG.supabase;
  const res = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ email, password })
  });

  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.msg || "Correo o contraseña incorrectos.");
  }

  sessionStorage.setItem(ADMIN_TOKEN_KEY, data.access_token);
  if (data.refresh_token) {
    sessionStorage.setItem(ADMIN_REFRESH_TOKEN_KEY, data.refresh_token);
  }
  return data.access_token;
}

adminLoginForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (adminLoginError) adminLoginError.style.display = "none";
  if (adminLoginBtn) {
    adminLoginBtn.disabled = true;
    adminLoginBtn.textContent = "Verificando...";
  }

  try {
    await signInAdminWithSupabase(
      adminEmailInput.value.trim(),
      adminPasswordInput.value
    );
    adminPasswordInput.value = "";
    showAdminPanel();
  } catch (err) {
    showLoginScreen(err.message || "No se pudo iniciar sesión.");
  } finally {
    if (adminLoginBtn) {
      adminLoginBtn.disabled = false;
      adminLoginBtn.textContent = "Iniciar Sesión";
    }
  }
});

adminLogoutBtn?.addEventListener("click", async () => {
  await cleanupUnsavedUploads({ keepalive: false });
  const token = sessionStorage.getItem(ADMIN_TOKEN_KEY);
  if (token && hasSupabaseConfig()) {
    const { url, anonKey } = STORE_CONFIG.supabase;
    fetch(`${url.replace(/\/+$/, "")}/auth/v1/logout`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`
      }
    }).catch(() => {});
  }
  showLoginScreen();
});

function updateAdminRateBadge() {
  if (!adminRateDisplay) return;
  adminRateDisplay.textContent = `EUR BCV: ${Number(STORE_CONFIG.exchangeRate).toFixed(2)} VES`;
}

async function syncAdminEuroBcvRate() {
  try {
    const cachedRaw = localStorage.getItem(STORE_CONFIG.rateCacheKey);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (typeof cached.rate === "number" && cached.rate > 0) {
        STORE_CONFIG.exchangeRate = cached.rate;
        updateAdminRateBadge();
      }
      if (cached.timestamp && Date.now() - cached.timestamp < STORE_CONFIG.rateCacheTtlMs) {
        return;
      }
    }

    const response = await fetch(STORE_CONFIG.euroBcvUrl);
    if (!response.ok) throw new Error("Respuesta no válida de la API");

    const data = await response.json();
    const rate = Number(data.promedio ?? data.venta ?? data.compra);

    if (Number.isFinite(rate) && rate > 0) {
      STORE_CONFIG.exchangeRate = rate;
      localStorage.setItem(
        STORE_CONFIG.rateCacheKey,
        JSON.stringify({ rate, timestamp: Date.now() })
      );
      updateAdminRateBadge();
    }
  } catch (error) {
    console.warn("No se pudo actualizar la tasa Euro BCV en el panel admin:", error);
  }
}

function hasSupabaseStorageConfig() {
  const { url, anonKey, bucket } = STORE_CONFIG.supabase || {};
  return Boolean(url && anonKey && bucket && !anonKey.startsWith("PEGA_AQUI_"));
}

function fileToCompressedBlob(file, maxWidth = 800, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer el archivo."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Archivo de imagen no válido."));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);

        const mimeType = file.type === "image/png" ? "image/png" : "image/jpeg";
        canvas.toBlob(
          (blob) => {
            if (!blob) return reject(new Error("No se pudo comprimir la imagen."));
            resolve({ blob, mimeType });
          },
          mimeType,
          quality
        );
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo convertir la imagen."));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

async function uploadImageToSupabase(blob, mimeType, sku = "CRZ", index = 0) {
  const { url, bucket } = STORE_CONFIG.supabase;
  const safeSku = (sku || "CRZ").toLowerCase().replace(/[^a-z0-9-_]/g, "-");
  const ext = mimeType === "image/png" ? "png" : "jpg";
  const filePath = `${safeSku}-${Date.now()}-${index + 1}.${ext}`;
  const baseUrl = url.replace(/\/+$/, "");
  const uploadUrl = `${baseUrl}/storage/v1/object/${bucket}/${filePath}`;

  const res = await supabaseFetchWithAuth(uploadUrl, {
    method: "POST",
    headers: {
      "Content-Type": mimeType,
      "x-upsert": "true"
    },
    body: blob
  });

  if (!res.ok) {
    throw new Error("Falló la subida a Supabase Storage. Verifica sesión y políticas del bucket.");
  }

  return `${baseUrl}/storage/v1/object/public/${bucket}/${filePath}`;
}

function extractStoragePathFromUrl(imageUrl) {
  if (!imageUrl || typeof imageUrl !== "string") return null;
  const { url, bucket } = STORE_CONFIG.supabase || {};
  if (!url || !bucket) return null;

  const prefix = `${url.replace(/\/+$/, "")}/storage/v1/object/public/${bucket}/`;
  if (!imageUrl.startsWith(prefix)) return null;

  return decodeURIComponent(imageUrl.slice(prefix.length).split("?")[0]);
}

async function deleteStoragePaths(paths, { keepalive = false } = {}) {
  const cleanPaths = [...new Set((paths || []).filter(Boolean))];
  if (cleanPaths.length === 0 || !hasSupabaseStorageConfig()) return;

  const { url, bucket } = STORE_CONFIG.supabase;
  const endpoint = `${url.replace(/\/+$/, "")}/storage/v1/object/${bucket}`;

  const res = await supabaseFetchWithAuth(endpoint, {
    method: "DELETE",
    keepalive,
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ prefixes: cleanPaths })
  });

  if (!res.ok) {
    await Promise.all(
      cleanPaths.map(async (filePath) => {
        const singleRes = await supabaseFetchWithAuth(`${endpoint}/${filePath}`, {
          method: "DELETE",
          keepalive
        });
        if (!singleRes.ok) {
          throw new Error(`No se pudo borrar el archivo en Storage: ${filePath}`);
        }
      })
    );
  }
}

async function deleteImageFromSupabaseStorage(imageUrl) {
  const filePath = extractStoragePathFromUrl(imageUrl);
  if (!filePath) return;
  await deleteStoragePaths([filePath]);
}

async function cleanupUnsavedUploads({ keepalive = false } = {}) {
  if (unsavedUploadedImages.length === 0) return;
  const paths = unsavedUploadedImages.map(extractStoragePathFromUrl).filter(Boolean);
  unsavedUploadedImages = [];
  if (paths.length === 0) return;
  try {
    await deleteStoragePaths(paths, { keepalive });
  } catch (err) {
    console.warn("No se pudieron limpiar imágenes no guardadas:", err);
  }
}

async function listAllBucketFilePaths() {
  if (!hasSupabaseStorageConfig()) return [];
  const { url, bucket } = STORE_CONFIG.supabase;
  const endpoint = `${url.replace(/\/+$/, "")}/storage/v1/object/list/${bucket}`;

  const res = await supabaseFetchWithAuth(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      prefix: "",
      limit: 1000,
      offset: 0
    })
  });

  if (!res.ok) return [];
  const items = await res.json();
  if (!Array.isArray(items)) return [];

  return items
    .filter((entry) => entry && typeof entry.name === "string" && entry.id !== null)
    .map((entry) => entry.name);
}

async function clearAllProductsInCloud() {
  if (!hasSupabaseConfig() || !STORE_CONFIG.supabase.table) return;
  const { url, table } = STORE_CONFIG.supabase;
  const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/${table}?id=not.is.null`;

  const res = await supabaseFetchWithAuth(endpoint, {
    method: "DELETE"
  });

  if (!res.ok) {
    throw new Error("No se pudieron eliminar los productos de la tabla en Supabase.");
  }
}

function renderAdminImageGallery() {
  if (!imageGalleryPreview) return;

  if (currentImages.length === 0) {
    imageGalleryPreview.innerHTML = "";
    return;
  }

  imageGalleryPreview.innerHTML = currentImages
    .map(
      (src, idx) => `
      <div style="border: 1px solid ${idx === 0 ? "var(--brand-blue)" : "var(--border-light)"}; border-radius: 8px; padding: 6px; background: var(--bg-surface); width: 112px; display: flex; flex-direction: column; gap: 6px;">
        <img src="${src}" alt="Foto ${idx + 1}" style="width: 100%; height: 68px; object-fit: contain; background: var(--bg-page); border-radius: 4px;" draggable="false" />
        <div style="display: flex; justify-content: space-between; gap: 4px;">
          <button type="button" class="btn btn--outline btn--sm" style="padding: 2px 6px; font-size: 0.68rem;" onclick="makePrimaryImage(${idx})" ${idx === 0 ? "disabled" : ""}>
            ${idx === 0 ? "Principal" : "Hacer 1ª"}
          </button>
          <button type="button" class="btn btn--danger btn--sm" style="padding: 2px 6px; font-size: 0.68rem;" onclick="removeAdminImage(${idx})">
            ×
          </button>
        </div>
      </div>
    `
    )
    .join("");
}

window.makePrimaryImage = function (idx) {
  if (idx <= 0 || idx >= currentImages.length) return;
  const [picked] = currentImages.splice(idx, 1);
  currentImages.unshift(picked);
  renderAdminImageGallery();
};

window.removeAdminImage = async function (idx) {
  const [removedUrl] = currentImages.splice(idx, 1);
  unsavedUploadedImages = unsavedUploadedImages.filter((u) => u !== removedUrl);
  renderAdminImageGallery();

  if (removedUrl) {
    try {
      await deleteImageFromSupabaseStorage(removedUrl);
      if (uploadStatusText) {
        uploadStatusText.textContent = "Imagen eliminada de Supabase Storage.";
      }
    } catch (err) {
      console.warn("No se pudo eliminar la imagen de Supabase Storage:", err);
      alert("Se quitó de la vista previa, pero no se pudo borrar en Supabase Storage. Verifica la política DELETE del bucket.");
    }
  }
};

imageFileInput.addEventListener("change", async (e) => {
  const files = Array.from(e.target.files || []);
  if (files.length === 0) return;

  saveProductBtn.disabled = true;

  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (uploadStatusText) {
        uploadStatusText.textContent = hasSupabaseStorageConfig()
          ? `Subiendo imagen ${i + 1} de ${files.length} a Supabase...`
          : `Procesando imagen ${i + 1} de ${files.length} (modo local)...`;
      }

      const { blob, mimeType } = await fileToCompressedBlob(file);
      const finalUrl = hasSupabaseStorageConfig()
        ? await uploadImageToSupabase(blob, mimeType, fields.sku.value, i)
        : await blobToDataUrl(blob);

      currentImages.push(finalUrl);
      if (hasSupabaseStorageConfig()) {
        unsavedUploadedImages.push(finalUrl);
      }
    }

    renderAdminImageGallery();
    if (uploadStatusText) {
      uploadStatusText.textContent = hasSupabaseStorageConfig()
        ? `${files.length} imagen(es) subida(s) y URL(s) listas.`
        : `${files.length} imagen(es) cargada(s) en modo local.`;
    }
  } catch (err) {
    alert(err.message || "Error al subir las imágenes.");
    if (uploadStatusText) uploadStatusText.textContent = "";
  } finally {
    saveProductBtn.disabled = false;
    imageFileInput.value = "";
  }
});

function persistLocalOnly() {
  localStorage.setItem(STORE_CONFIG.catalogStorageKey, JSON.stringify(adminProducts));
  renderAdminList();
}

function parseLines(text) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function parseSpecs(text) {
  const specs = {};
  parseLines(text).forEach((line) => {
    const idx = line.indexOf(":");
    if (idx > 0) {
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim();
      if (key && val) specs[key] = val;
    }
  });
  return specs;
}

async function resetForm({ discardUnsaved = false } = {}) {
  if (discardUnsaved) {
    await cleanupUnsavedUploads();
  }
  productForm.reset();
  fields.id.value = "";
  if (fields.arrivedAt) {
    fields.arrivedAt.value = toDatetimeLocalValue(new Date());
  }
  if (fields.costUsd) {
    fields.costUsd.value = "";
  }
  imageFileInput.value = "";
  currentImages = [];
  unsavedUploadedImages = [];
  if (uploadStatusText) uploadStatusText.textContent = "";
  renderAdminImageGallery();
  formHeading.textContent = "Nuevo Producto";
  cancelEditBtn.style.display = "none";
}

window.editProduct = async function (id) {
  const item = adminProducts.find((p) => Number(p.id) === Number(id));
  if (!item) return;

  await cleanupUnsavedUploads();
  unsavedUploadedImages = [];

  fields.id.value = item.id;
  fields.sku.value = item.sku;
  fields.partNumber.value = item.partNumber;
  fields.name.value = item.name;
  fields.category.value = item.category;
  fields.type.value = item.type;
  fields.priceUsd.value = item.priceUsd;
  if (fields.costUsd) fields.costUsd.value = item.costUsd ?? 0;
  fields.stock.value = item.stock;
  if (fields.arrivedAt) fields.arrivedAt.value = toDatetimeLocalValue(item.arrivedAt);
  imageFileInput.value = "";

  currentImages =
    Array.isArray(item.images) && item.images.length > 0
      ? [...item.images]
      : item.image
        ? [item.image]
        : [DEFAULT_PRODUCT_IMAGE];
  renderAdminImageGallery();
  if (uploadStatusText) {
    uploadStatusText.textContent = `${currentImages.length} imagen(es) asignada(s).`;
  }

  fields.tags.value = (item.tags || []).join(", ");
  fields.compatibleModels.value = (item.compatibleModels || []).join("\n");
  fields.specs.value = Object.entries(item.specs || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");

  formHeading.textContent = `Editando: ${item.name}`;
  cancelEditBtn.style.display = "inline-flex";
  window.scrollTo({ top: 0, behavior: "smooth" });
};

window.deleteProduct = async function (id) {
  const target = adminProducts.find((p) => Number(p.id) === Number(id));
  adminProducts = adminProducts.filter((p) => Number(p.id) !== Number(id));
  if (Number(fields.id.value) === Number(id)) await resetForm();
  persistLocalOnly();

  try {
    await deleteProductInCloud(id);
    if (target) {
      const urls =
        Array.isArray(target.images) && target.images.length > 0
          ? target.images
          : target.image
            ? [target.image]
            : [];
      await Promise.all(urls.map((imgUrl) => deleteImageFromSupabaseStorage(imgUrl)));
    }
    showAdminToast("ELIMINADO", "Producto y recursos borrados.");
  } catch (err) {
    alert("Se eliminó del catálogo, pero hubo un error al limpiar algún recurso en Supabase.");
  }
};

function renderAdminCategoryFilters() {
  if (!adminCategoryFilters) return;

  const categories = Object.keys(CATEGORY_LABELS);
  adminCategoryFilters.innerHTML = categories
    .map((cat) => {
      const count =
        cat === "all"
          ? adminProducts.length
          : adminProducts.filter((p) => p.category === cat).length;
      const activeClass = selectedAdminCategory === cat ? "active" : "";
      return `
        <button
          type="button"
          class="admin-filter-btn ${activeClass}"
          data-admin-cat="${cat}"
        >
          ${CATEGORY_LABELS[cat]} (${count})
        </button>
      `;
    })
    .join("");
}

function renderAdminList() {
  adminCount.textContent = adminProducts.length;
  renderAdminCategoryFilters();

  const visibleProducts =
    selectedAdminCategory === "all"
      ? adminProducts
      : adminProducts.filter((p) => p.category === selectedAdminCategory);

  if (visibleProducts.length === 0) {
    adminInventoryList.innerHTML = `
      <p style="color: var(--text-muted); text-align: center; padding: 28px 12px; font-size: 0.875rem;">
        No hay productos registrados en esta categoría.
      </p>
    `;
    return;
  }

  adminInventoryList.innerHTML = visibleProducts
    .map((item) => {
      const photosCount = Array.isArray(item.images) && item.images.length > 0 ? item.images.length : 1;
      const arrivedLabel = formatShortDate(item.arrivedAt);
      return `
        <div class="inventory-item">
          <div>
            <strong>${item.name}</strong>
            <div class="inventory-item__meta">
              <span class="inventory-item__cat-badge">${CATEGORY_LABELS[item.category] || item.category}</span>
              ${item.sku} • $${Number(item.priceUsd).toFixed(2)} (Costo: $${Number(item.costUsd || 0).toFixed(2)}) • Stock: ${item.stock} • Llegó: ${arrivedLabel} • ${photosCount} foto(s)
            </div>
          </div>
          <div class="inventory-item__actions">
            <button type="button" class="btn btn--outline btn--sm" onclick="editProduct(${item.id})">Editar</button>
            <button type="button" class="btn btn--danger btn--sm" onclick="deleteProduct(${item.id})">Eliminar</button>
          </div>
        </div>
      `;
    })
    .join("");
}

adminCategoryFilters?.addEventListener("click", (e) => {
  const btn = e.target.closest(".admin-filter-btn");
  if (!btn) return;
  selectedAdminCategory = btn.dataset.adminCat || "all";
  renderAdminList();
});

productForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const isEditing = Boolean(Number(fields.id.value));
  const existingId = Number(fields.id.value);
  const previousProduct = existingId
    ? adminProducts.find((p) => Number(p.id) === existingId)
    : null;

  const nextId =
    existingId ||
    adminProducts.reduce((max, p) => Math.max(max, Number(p.id) || 0), 0) + 1;

  const finalImages = currentImages.length > 0 ? [...currentImages] : [DEFAULT_PRODUCT_IMAGE];
  const newPrice = Number(fields.priceUsd.value) || 0;
  const newCost = fields.costUsd && fields.costUsd.value !== ""
    ? Number(fields.costUsd.value)
    : Number(previousProduct?.costUsd) || 0;
  const newStock = Number(fields.stock.value) || 0;
  const arrivedIso = fields.arrivedAt && fields.arrivedAt.value
    ? toIsoDateOrNow(fields.arrivedAt.value)
    : previousProduct?.arrivedAt || new Date().toISOString();

  const prevPrice = previousProduct ? Number(previousProduct.priceUsd) || 0 : newPrice;
  const previousPriceStored =
    previousProduct && Math.abs(prevPrice - newPrice) > 0.001
      ? prevPrice
      : Number(previousProduct?.previousPriceUsd ?? newPrice);

  const productData = normalizeProductMedia({
    id: nextId,
    sku: fields.sku.value.trim(),
    partNumber: fields.partNumber.value.trim(),
    name: fields.name.value.trim(),
    category: fields.category.value,
    type: fields.type.value,
    priceUsd: newPrice,
    previousPriceUsd: previousPriceStored,
    costUsd: newCost,
    arrivedAt: arrivedIso,
    stock: newStock,
    image: finalImages[0],
    images: finalImages,
    tags: fields.tags.value
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    compatibleModels: parseLines(fields.compatibleModels.value),
    specs: parseSpecs(fields.specs.value)
  });

  if (existingId) {
    adminProducts = adminProducts.map((p) => (Number(p.id) === existingId ? productData : p));
  } else {
    adminProducts.push(productData);
  }

  saveProductBtn.disabled = true;
  persistLocalOnly();

  try {
    const saved = await upsertProductInCloud(productData);
    adminProducts = adminProducts.map((p) => (Number(p.id) === Number(saved.id) ? saved : p));
    unsavedUploadedImages = [];
    persistLocalOnly();

    // Registrar venta si bajó el stock al editar
    const oldStock = previousProduct ? Number(previousProduct.stock) || 0 : newStock;
    const soldQty = previousProduct && newStock < oldStock ? oldStock - newStock : 0;
    const nowIso = new Date().toISOString();

    if (soldQty > 0) {
      const unitMargin = newPrice - newCost;
      const totalMargin = unitMargin * soldQty;
      const marginPct = newPrice > 0 ? (unitMargin / newPrice) * 100 : 0;
      const arrivedMs = new Date(arrivedIso).getTime();
      const soldMs = new Date(nowIso).getTime();
      const daysToSell =
        !Number.isNaN(arrivedMs) && soldMs >= arrivedMs
          ? (soldMs - arrivedMs) / (1000 * 60 * 60 * 24)
          : 0;

      const saleEntry = await recordSalesLogEntry({
        productId: saved.id,
        sku: saved.sku,
        productName: saved.name,
        previousPriceUsd: prevPrice,
        newPriceUsd: newPrice,
        costUsd: newCost,
        soldQty,
        salePriceUsd: newPrice,
        marginUsd: Number(totalMargin.toFixed(2)),
        marginPct: Number(marginPct.toFixed(2)),
        arrivedAt: arrivedIso,
        soldAt: nowIso,
        daysToSell: Number(daysToSell.toFixed(2))
      });

      salesLogEntries = [saleEntry, ...salesLogEntries.filter((x) => x.id !== saleEntry.id)];
      renderStatisticsModule();
    } else if (previousProduct && Math.abs(prevPrice - newPrice) > 0.001) {
      const priceEntry = await recordSalesLogEntry({
        productId: saved.id,
        sku: saved.sku,
        productName: saved.name,
        previousPriceUsd: prevPrice,
        newPriceUsd: newPrice,
        costUsd: newCost,
        soldQty: 0,
        salePriceUsd: newPrice,
        marginUsd: 0,
        marginPct: 0,
        arrivedAt: arrivedIso,
        soldAt: nowIso,
        daysToSell: null
      });

      salesLogEntries = [priceEntry, ...salesLogEntries.filter((x) => x.id !== priceEntry.id)];
      renderStatisticsModule();
    }

    showAdminToast(
      isEditing ? "PRODUCTO ACTUALIZADO" : "PRODUCTO GUARDADO",
      saved.name
    );
    await resetForm({ discardUnsaved: false });
  } catch (err) {
    alert("Se guardó localmente, pero no se pudo sincronizar con la tabla en Supabase. Verifica sesión y políticas.");
  } finally {
    saveProductBtn.disabled = false;
  }
});

cancelEditBtn.addEventListener("click", () => {
  resetForm({ discardUnsaved: true });
});

clearStatsBtn?.addEventListener("click", async () => {
  try {
    await clearAllSalesLogInCloud();
    salesLogEntries = [];
    renderStatisticsModule();
    showAdminToast("HISTORIAL LIMPIO", "Registros de estadísticas eliminados.");
  } catch (err) {
    alert(err.message || "No se pudo limpiar el historial.");
  }
});

window.addEventListener("pagehide", () => {
  cleanupUnsavedUploads({ keepalive: true });
});

document.getElementById("exportJsonBtn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(adminProducts, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "crz-tech-catalogo.json";
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById("importJsonInput").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const imported = JSON.parse(String(reader.result));
      if (Array.isArray(imported)) {
        adminProducts = imported.map(normalizeProductMedia);
        persistLocalOnly();
        await resetForm({ discardUnsaved: true });
        await syncProductsBatchToCloud(adminProducts);
        showAdminToast("CATÁLOGO IMPORTADO", `${adminProducts.length} producto(s) sincronizado(s).`);
      }
    } catch {
      alert("El archivo JSON no es válido o no se pudo sincronizar.");
    }
  };
  reader.readAsText(file);
  e.target.value = "";
});

// Modal de confirmación con escritura exacta de "DELETE"
function openResetConfirmModal() {
  if (!resetConfirmModal) return;
  clearTimeout(resetModalCloseTimer);
  resetConfirmModal.classList.remove("closing");
  if (resetConfirmInput) {
    resetConfirmInput.value = "";
  }
  if (confirmResetBaseBtn) {
    confirmResetBaseBtn.disabled = true;
    confirmResetBaseBtn.textContent = "Borrar todo";
  }
  requestAnimationFrame(() => {
    resetConfirmModal.classList.add("open");
    resetConfirmInput?.focus();
  });
}

function closeResetConfirmModal() {
  if (!resetConfirmModal || !resetConfirmModal.classList.contains("open")) return;
  resetConfirmModal.classList.remove("open");
  resetConfirmModal.classList.add("closing");
  clearTimeout(resetModalCloseTimer);
  resetModalCloseTimer = setTimeout(() => {
    resetConfirmModal.classList.remove("closing");
  }, 210);
}

resetDefaultBtn?.addEventListener("click", openResetConfirmModal);
closeResetModalBtn?.addEventListener("click", closeResetConfirmModal);
cancelResetModalBtn?.addEventListener("click", closeResetConfirmModal);

resetConfirmModal?.addEventListener("click", (e) => {
  if (e.target === resetConfirmModal) closeResetConfirmModal();
});

resetConfirmInput?.addEventListener("input", () => {
  if (!confirmResetBaseBtn) return;
  confirmResetBaseBtn.disabled = resetConfirmInput.value.trim() !== "DELETE";
});

resetConfirmInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !confirmResetBaseBtn?.disabled) {
    e.preventDefault();
    confirmResetBaseBtn.click();
  }
});

confirmResetBaseBtn?.addEventListener("click", async () => {
  if (!resetConfirmInput || resetConfirmInput.value.trim() !== "DELETE") return;

  confirmResetBaseBtn.disabled = true;
  confirmResetBaseBtn.textContent = "Borrando...";
  if (resetDefaultBtn) resetDefaultBtn.disabled = true;

  try {
    const pathsFromProducts = adminProducts.flatMap((p) => {
      const urls = Array.isArray(p.images) && p.images.length > 0 ? p.images : p.image ? [p.image] : [];
      return urls.map(extractStoragePathFromUrl).filter(Boolean);
    });
    const pathsFromForm = currentImages.map(extractStoragePathFromUrl).filter(Boolean);
    const pathsFromBucket = await listAllBucketFilePaths();

    await deleteStoragePaths([...pathsFromProducts, ...pathsFromForm, ...pathsFromBucket]);
    await clearAllProductsInCloud();
    await clearAllSalesLogInCloud();

    adminProducts = [];
    salesLogEntries = [];
    unsavedUploadedImages = [];
    localStorage.setItem(STORE_CONFIG.catalogStorageKey, JSON.stringify([]));
    await resetForm({ discardUnsaved: false });
    renderAdminList();
    renderStatisticsModule();
    closeResetConfirmModal();
    showAdminToast("BASE BORRADA", "Se eliminaron productos, estadísticas e imágenes.");
  } catch (err) {
    console.warn("Error al borrar todo:", err);
    alert("Hubo un problema al borrar todos los datos en Supabase. Revisa las políticas de Storage y de la tabla 'products'.");
  } finally {
    if (resetDefaultBtn) resetDefaultBtn.disabled = false;
    if (confirmResetBaseBtn) {
      confirmResetBaseBtn.textContent = "Borrar todo";
      confirmResetBaseBtn.disabled = resetConfirmInput?.value.trim() !== "DELETE";
    }
  }
});

async function initAdminCatalog() {
  if (fields.arrivedAt && !fields.arrivedAt.value) {
    fields.arrivedAt.value = toDatetimeLocalValue(new Date());
  }
  renderAdminList();
  renderStatisticsModule();
  if (!hasSupabaseConfig()) return;
  try {
    const [cloudProducts, cloudLogs] = await Promise.all([
      fetchProductsFromCloud(),
      fetchSalesLogFromCloud()
    ]);
    if (Array.isArray(cloudProducts)) {
      adminProducts = cloudProducts;
      renderAdminList();
    }
    if (Array.isArray(cloudLogs)) {
      salesLogEntries = cloudLogs;
      renderStatisticsModule();
    }
  } catch (err) {
    console.warn("Cargando catálogo local en panel admin:", err);
  }
}

async function checkAdminAuth() {
  const savedToken = sessionStorage.getItem(ADMIN_TOKEN_KEY);
  if (!savedToken) {
    showLoginScreen();
    return;
  }

  const valid = await verifyAdminSessionToken(savedToken);
  if (valid) {
    showAdminPanel();
  } else {
    showLoginScreen("Tu sesión expiró. Inicia sesión nuevamente.");
  }
}

checkAdminAuth();