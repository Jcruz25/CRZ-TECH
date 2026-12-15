// Estado de la aplicación
let currentCategory = "all";
let searchQuery = "";
let onlyInStock = false;
let sortBy = "featured";
let catalogProducts = loadProductsCatalog();
let cart = [];
let modalCloseTimer = null;
let cartCloseTimer = null;
let toastTimer = null;
let bumpTimer = null;

// Estado de galería dentro del modal de ficha técnica
let modalGalleryImages = [];
let modalGalleryIndex = 0;
let modalSwapTimer = null;

// Referencias al DOM
const productGrid = document.getElementById("productGrid");
const resultsCount = document.getElementById("resultsCount");
const searchInput = document.getElementById("searchInput");
const categoryTabs = document.getElementById("categoryTabs");
const categoryNavList = document.getElementById("categoryNavList");
const onlyStockCheckbox = document.getElementById("onlyStockCheckbox");
const sortSelect = document.getElementById("sortSelect");
const exchangeRateDisplay = document.getElementById("exchangeRateDisplay");

// Modal y Carrito
const productModal = document.getElementById("productModal");
const modalBody = document.getElementById("modalBody");
const closeModalBtn = document.getElementById("closeModalBtn");

const cartBackdrop = document.getElementById("cartBackdrop");
const openCartBtn = document.getElementById("openCartBtn");
const closeCartBtn = document.getElementById("closeCartBtn");
const cartItemsContainer = document.getElementById("cartItemsContainer");
const cartCount = document.getElementById("cartCount");
const cartTotalUsd = document.getElementById("cartTotalUsd");
const cartTotalVes = document.getElementById("cartTotalVes");
const checkoutWhatsappBtn = document.getElementById("checkoutWhatsappBtn");

// Notificación flotante al añadir al carrito
const toastEl = document.createElement("div");
toastEl.className = "toast-notification";
toastEl.setAttribute("role", "status");
toastEl.setAttribute("aria-live", "polite");
document.body.appendChild(toastEl);

// Bloquear arrastre de imágenes
document.addEventListener("dragstart", (e) => {
  if (e.target && e.target.tagName === "IMG") {
    e.preventDefault();
  }
});

// Formateadores de moneda
function formatUsd(amount) {
  return `$${Number(amount).toFixed(2)} USD`;
}

function formatVes(amountUsd) {
  const ves = Number(amountUsd) * STORE_CONFIG.exchangeRate;
  return `${ves.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} VES`;
}

function updateRateBadge() {
  exchangeRateDisplay.textContent = `EUR BCV: ${STORE_CONFIG.exchangeRate.toFixed(2)} VES`;
}

// Consultar y actualizar automáticamente la tasa Euro del BCV
async function syncEuroBcvRate() {
  try {
    const cachedRaw = localStorage.getItem(STORE_CONFIG.rateCacheKey);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (typeof cached.rate === "number" && cached.rate > 0) {
        STORE_CONFIG.exchangeRate = cached.rate;
        updateRateBadge();
      }
      if (cached.timestamp && Date.now() - cached.timestamp < STORE_CONFIG.rateCacheTtlMs) {
        renderProducts();
        updateCartUI();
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
      updateRateBadge();
      renderProducts();
      updateCartUI();
    }
  } catch (error) {
    console.warn("No se pudo actualizar la tasa Euro BCV automáticamente:", error);
  }
}

// Sincronizar catálogo desde Supabase en segundo plano
async function syncCatalogFromCloud() {
  if (!hasSupabaseConfig()) return;
  try {
    const cloudProducts = await fetchProductsFromCloud();
    if (Array.isArray(cloudProducts)) {
      catalogProducts = cloudProducts;
      renderProducts();
      updateCartUI();
    }
  } catch (error) {
    console.warn("Usando catálogo local por respaldo:", error);
  }
}

// Generar enlace de WhatsApp para consulta de un producto
function buildWhatsAppProductUrl(product) {
  const text = `Hola CRZ TECH, quisiera consultar compatibilidad y disponibilidad de:\n• *${product.name}*\n• SKU: ${product.sku}\n• N/P: ${product.partNumber}`;
  return `https://wa.me/${STORE_CONFIG.whatsappNumber}?text=${encodeURIComponent(text)}`;
}

// Renderizar submenús desplegables de categorías
function renderCategorySubmenus() {
  if (!categoryNavList || typeof CATEGORY_SUBMENUS === "undefined") return;

  categoryNavList.querySelectorAll(".nav-item").forEach((navItem) => {
    const category = navItem.dataset.category;
    const dropdown = navItem.querySelector(".nav-dropdown");
    const config = CATEGORY_SUBMENUS[category];
    if (!dropdown || !config) return;

    const itemsHtml = config.items
      .map(
        (sub) => `
        <li>
          <button
            type="button"
            class="nav-dropdown__link"
            data-target-category="${category}"
            data-target-query="${sub.query}"
          >
            <span>${sub.label}</span>
            <span class="nav-dropdown__meta">${sub.meta}</span>
          </button>
        </li>
      `
      )
      .join("");

    dropdown.innerHTML = `
      <div class="nav-dropdown__header">${config.title}</div>
      <ul class="nav-dropdown__list">${itemsHtml}</ul>
      <div class="nav-dropdown__all">
        <button
          type="button"
          class="nav-dropdown__link"
          data-target-category="${category}"
          data-target-query=""
        >
          <span>Ver toda la categoría</span>
          <span class="nav-dropdown__meta">→</span>
        </button>
      </div>
    `;
  });
}

// Filtrar y ordenar productos
function getFilteredProducts() {
  const filtered = catalogProducts.filter((item) => {
    const matchCategory = currentCategory === "all" || item.category === currentCategory;
    const matchStock = !onlyInStock || item.stock > 0;

    const q = searchQuery.toLowerCase().trim();
    const matchSearch =
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.sku.toLowerCase().includes(q) ||
      item.partNumber.toLowerCase().includes(q) ||
      (item.tags || []).some((tag) => tag.toLowerCase().includes(q)) ||
      (item.compatibleModels || []).some((model) => model.toLowerCase().includes(q));

    return matchCategory && matchStock && matchSearch;
  });

  if (sortBy === "price-asc") {
    filtered.sort((a, b) => a.priceUsd - b.priceUsd);
  } else if (sortBy === "price-desc") {
    filtered.sort((a, b) => b.priceUsd - a.priceUsd);
  }

  return filtered;
}

function getProductGalleryList(product) {
  if (Array.isArray(product.images) && product.images.length > 0) {
    return product.images.filter(Boolean);
  }
  return [product.image || DEFAULT_PRODUCT_IMAGE];
}

// Renderizar tarjetas de producto
function renderProducts() {
  const products = getFilteredProducts();
  const activeFilterLabel = searchQuery.trim() ? ` para "${searchQuery.trim()}"` : "";
  resultsCount.textContent = `Mostrando ${products.length} ${products.length === 1 ? "resultado" : "resultados"}${activeFilterLabel}`;

  if (products.length === 0) {
    productGrid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 48px 20px; background: var(--bg-surface); border-radius: var(--radius-md);">
        <h3 style="margin-bottom: 8px;">No encontramos coincidencias exactas</h3>
        <p style="color: var(--text-secondary); margin-bottom: 16px;">Intenta buscar por otro número de parte, marca o consúltanos directamente por WhatsApp.</p>
        <a href="https://wa.me/${STORE_CONFIG.whatsappNumber}" target="_blank" rel="noopener noreferrer" class="btn btn--primary-blue">Consultar repuesto por WhatsApp</a>
      </div>
    `;
    return;
  }

  productGrid.innerHTML = products
    .map((product) => {
      const gallery = getProductGalleryList(product);
      const primaryImg = gallery[0];
      const stockClass = product.stock > 3 ? "stock-badge--in" : "stock-badge--low";
      const stockText = product.stock > 3 ? `En Stock (${product.stock})` : `Últimas ${product.stock} u.`;
      const detailBtnLabel = product.type === "repuesto" ? "Compatibilidad" : "Ver specs";
      const multiPhotoBadge =
        gallery.length > 1
          ? `<span class="product-card__img-count">${gallery.length} fotos</span>`
          : "";
      const encodedGallery = encodeURIComponent(JSON.stringify(gallery));

      return `
        <article class="product-card" data-product-id="${product.id}">
          <div>
            <div
              class="product-card__media"
              data-images="${encodedGallery}"
              data-default-image="${primaryImg}"
            >
              <span class="product-card__sku">${product.sku}</span>
              <img class="product-card__img" src="${primaryImg}" alt="${product.name}" loading="lazy" draggable="false" />
              ${multiPhotoBadge}
            </div>
            <h3 class="product-card__title">${product.name}</h3>
            <div class="product-card__tags">
              ${(product.tags || []).map((tag) => `<span class="tech-tag">${tag}</span>`).join("")}
            </div>
          </div>

          <div>
            <div class="product-card__pricing">
              <div>
                <div class="price-usd">${formatUsd(product.priceUsd)}</div>
                <div class="price-ves">Ref. ${formatVes(product.priceUsd)}</div>
              </div>
              <span class="stock-badge ${stockClass}">${stockText}</span>
            </div>

            <div class="product-card__actions">
              <button class="btn btn--primary-dark btn--sm" onclick="event.stopPropagation(); addToCart(${product.id})">
                + Añadir
              </button>
              <button class="btn btn--outline btn--sm" onclick="event.stopPropagation(); openProductModal(${product.id})">
                ${detailBtnLabel}
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

// =========================================================================
// ROTACIÓN AUTOMÁTICA DE FOTOS AL PONER EL MOUSE ENCIMA EN TARJETAS (IMAGEN 2)
// =========================================================================
const cardHoverTimers = new WeakMap();
const cardFadeTimers = new WeakMap();

function stopCardSlideshow(mediaEl) {
  const timerId = cardHoverTimers.get(mediaEl);
  if (timerId) {
    clearInterval(timerId);
    cardHoverTimers.delete(mediaEl);
  }

  const fadeId = cardFadeTimers.get(mediaEl);
  if (fadeId) {
    clearTimeout(fadeId);
    cardFadeTimers.delete(mediaEl);
  }

  const imgEl = mediaEl.querySelector("img");
  const defaultSrc = mediaEl.getAttribute("data-default-image");
  if (imgEl && defaultSrc) {
    imgEl.style.opacity = "1";
    imgEl.src = defaultSrc;
  }
}

function startCardSlideshow(mediaEl) {
  const raw = mediaEl.getAttribute("data-images");
  if (!raw) return;

  let gallery = [];
  try {
    gallery = JSON.parse(decodeURIComponent(raw));
  } catch {
    return;
  }

  if (!Array.isArray(gallery) || gallery.length <= 1) return;

  stopCardSlideshow(mediaEl);
  const imgEl = mediaEl.querySelector("img");
  if (!imgEl) return;

  let currentIdx = 0;

  const timerId = setInterval(() => {
    currentIdx = (currentIdx + 1) % gallery.length;
    imgEl.style.opacity = "0.35";

    const fadeId = setTimeout(() => {
      imgEl.src = gallery[currentIdx];
      imgEl.style.opacity = "1";
    }, 120);

    cardFadeTimers.set(mediaEl, fadeId);
  }, 1150);

  cardHoverTimers.set(mediaEl, timerId);
}

document.addEventListener(
  "mouseenter",
  (e) => {
    const mediaEl = e.target.closest?.(".product-card__media");
    if (mediaEl) startCardSlideshow(mediaEl);
  },
  true
);

document.addEventListener(
  "mouseleave",
  (e) => {
    const mediaEl = e.target.closest?.(".product-card__media");
    if (mediaEl && !mediaEl.contains(e.relatedTarget)) {
      stopCardSlideshow(mediaEl);
    }
  },
  true
);

// =========================================================================
// CAMBIO DE IMAGEN EN MODAL CON FLECHAS Y MINIATURAS (IMAGEN 1)
// =========================================================================
function setModalGalleryImage(index, productName = "Producto") {
  if (!Array.isArray(modalGalleryImages) || modalGalleryImages.length === 0) return;

  const total = modalGalleryImages.length;
  modalGalleryIndex = ((index % total) + total) % total;
  const nextSrc = modalGalleryImages[modalGalleryIndex];

  const mainImgEl = document.getElementById("modalMainImg");
  if (mainImgEl) {
    clearTimeout(modalSwapTimer);
    mainImgEl.classList.add("is-swapping");
    modalSwapTimer = setTimeout(() => {
      mainImgEl.src = nextSrc;
      mainImgEl.alt = `${productName} - vista ${modalGalleryIndex + 1}`;
      mainImgEl.classList.remove("is-swapping");
    }, 90);
  }

  document.querySelectorAll("#modalThumbs .modal-thumb-btn").forEach((btn, idx) => {
    btn.classList.toggle("active", idx === modalGalleryIndex);
  });
}

// Abrir modal al tocar la tarjeta, imagen o cuadro del producto
productGrid.addEventListener("click", (e) => {
  if (e.target.closest("button, a")) return;
  const card = e.target.closest(".product-card[data-product-id]");
  if (!card) return;
  const productId = Number(card.dataset.productId);
  if (Number.isFinite(productId)) {
    openProductModal(productId);
  }
});

// Abrir modal de Ficha Técnica con animación suave, flechas y miniaturas
window.openProductModal = function (productId) {
  const product = catalogProducts.find((p) => Number(p.id) === Number(productId));
  if (!product) return;

  clearTimeout(modalCloseTimer);
  productModal.classList.remove("closing");

  const images = getProductGalleryList(product);
  modalGalleryImages = images;
  modalGalleryIndex = 0;
  const showArrows = images.length > 1;

  const thumbsHtml = showArrows
    ? `
      <div class="modal-thumbs" id="modalThumbs">
        ${images
          .map(
            (imgUrl, idx) => `
          <button
            type="button"
            class="modal-thumb-btn ${idx === 0 ? "active" : ""}"
            data-img-index="${idx}"
            aria-label="Ver imagen ${idx + 1}"
          >
            <img src="${imgUrl}" alt="${product.name} - vista ${idx + 1}" draggable="false" />
          </button>
        `
          )
          .join("")}
      </div>
    `
    : "";

  const compatHtml =
    product.compatibleModels && product.compatibleModels.length > 0
      ? `
      <div class="compat-box">
        <strong>Modelos Compatibles:</strong>
        <ul style="padding-left: 18px; margin-top: 4px;">
          ${product.compatibleModels.map((m) => `<li>${m}</li>`).join("")}
        </ul>
      </div>
    `
      : "";

  const specsRows = Object.entries(product.specs || {})
    .map(([key, val]) => `<tr><td>${key}</td><td><strong>${val}</strong></td></tr>`)
    .join("");

  modalBody.innerHTML = `
    <div class="modal-grid">
      <div class="modal-img-box">
        <div class="detail-gallery__stage">
          ${
            showArrows
              ? `<button type="button" class="gallery-arrow gallery-arrow--prev" id="modalGalleryPrevBtn" aria-label="Imagen anterior">‹</button>`
              : ""
          }
          <img id="modalMainImg" src="${images[0]}" alt="${product.name}" draggable="false" />
          ${
            showArrows
              ? `<button type="button" class="gallery-arrow gallery-arrow--next" id="modalGalleryNextBtn" aria-label="Siguiente imagen">›</button>`
              : ""
          }
        </div>
        ${thumbsHtml}
        <p class="mono-text" style="font-size: 0.75rem; color: var(--text-muted); margin-top: 12px;">
          SKU: ${product.sku} | N/P: ${product.partNumber}
        </p>
      </div>
      <div>
        <h2 style="font-family: var(--font-display); font-size: 1.35rem; margin-bottom: 6px;">${product.name}</h2>
        <div style="display: flex; align-items: baseline; gap: 12px; margin-bottom: 12px;">
          <span class="price-usd" style="font-size: 1.4rem;">${formatUsd(product.priceUsd)}</span>
          <span class="price-ves">Ref. ${formatVes(product.priceUsd)}</span>
        </div>

        ${compatHtml}

        <table class="spec-table">
          <tbody>${specsRows}</tbody>
        </table>

        <div style="display: flex; flex-direction: column; gap: 10px;">
          <button class="btn btn--primary-dark btn--full" onclick="addToCart(${product.id}); closeModal();">
            Añadir al Carrito
          </button>
          <a href="${buildWhatsAppProductUrl(product)}" target="_blank" rel="noopener noreferrer" class="btn btn--primary-blue btn--full">
            Consultar por WhatsApp
          </a>
        </div>
      </div>
    </div>
  `;

  document.getElementById("modalGalleryPrevBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    setModalGalleryImage(modalGalleryIndex - 1, product.name);
  });

  document.getElementById("modalGalleryNextBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    setModalGalleryImage(modalGalleryIndex + 1, product.name);
  });

  const thumbsContainer = document.getElementById("modalThumbs");
  if (thumbsContainer) {
    thumbsContainer.addEventListener("click", (e) => {
      const btn = e.target.closest(".modal-thumb-btn");
      if (!btn) return;
      const idx = Number(btn.dataset.imgIndex);
      if (Number.isFinite(idx)) {
        setModalGalleryImage(idx, product.name);
      }
    });
  }

  requestAnimationFrame(() => {
    productModal.classList.add("open");
  });
};

window.closeModal = function () {
  if (!productModal.classList.contains("open")) return;
  productModal.classList.remove("open");
  productModal.classList.add("closing");

  clearTimeout(modalCloseTimer);
  modalCloseTimer = setTimeout(() => {
    productModal.classList.remove("closing");
  }, 210);
};

// Feedback visual al añadir un artículo
function triggerCartAddedFeedback(productName) {
  openCartBtn.classList.remove("is-bumping");
  void openCartBtn.offsetWidth;
  openCartBtn.classList.add("is-bumping");

  clearTimeout(bumpTimer);
  bumpTimer = setTimeout(() => {
    openCartBtn.classList.remove("is-bumping");
  }, 360);

  toastEl.innerHTML = `
    <span class="toast-notification__title">AÑADIDO AL CARRITO</span>
    <span>${productName}</span>
  `;
  toastEl.classList.add("show");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("show");
  }, 2200);
}

// Lógica del Carrito
window.addToCart = function (productId) {
  const product = catalogProducts.find((p) => Number(p.id) === Number(productId));
  if (!product || product.stock <= 0) return;

  const existing = cart.find((item) => Number(item.id) === Number(productId));
  if (existing) {
    if (existing.qty >= product.stock) return;
    existing.qty++;
  } else {
    cart.push({ ...product, qty: 1 });
  }
  updateCartUI();
  triggerCartAddedFeedback(product.name);
};

window.changeQty = function (productId, delta) {
  const index = cart.findIndex((item) => Number(item.id) === Number(productId));
  if (index === -1) return;

  cart[index].qty += delta;
  if (cart[index].qty <= 0) {
    cart.splice(index, 1);
  }
  updateCartUI();
};

function updateCartUI() {
  const totalItems = cart.reduce((acc, item) => acc + item.qty, 0);
  const totalUsd = cart.reduce((acc, item) => acc + item.priceUsd * item.qty, 0);

  cartCount.textContent = totalItems;
  cartTotalUsd.textContent = formatUsd(totalUsd);
  cartTotalVes.textContent = formatVes(totalUsd);

  if (cart.length === 0) {
    cartItemsContainer.innerHTML = `<p style="color: var(--text-muted); text-align: center; margin-top: 40px;">Tu orden está vacía.</p>`;
    return;
  }

  cartItemsContainer.innerHTML = cart
    .map(
      (item) => `
      <div class="cart-item">
        <div class="cart-item__info">
          <h4>${item.name}</h4>
          <span>${item.sku} • ${formatUsd(item.priceUsd)} c/u</span>
        </div>
        <div class="cart-item__controls">
          <button class="qty-btn" onclick="changeQty(${item.id}, -1)">-</button>
          <strong>${item.qty}</strong>
          <button class="qty-btn" onclick="changeQty(${item.id}, 1)">+</button>
        </div>
      </div>
    `
    )
    .join("");
}

// Animación de apertura y cierre del Carrito
function openCartDrawer() {
  clearTimeout(cartCloseTimer);
  cartBackdrop.classList.remove("closing");
  cartBackdrop.classList.add("open");
}

function closeCartDrawer() {
  if (!cartBackdrop.classList.contains("open")) return;
  cartBackdrop.classList.remove("open");
  cartBackdrop.classList.add("closing");

  clearTimeout(cartCloseTimer);
  cartCloseTimer = setTimeout(() => {
    cartBackdrop.classList.remove("closing");
  }, 250);
}

// Enviar orden completa por WhatsApp
checkoutWhatsappBtn.addEventListener("click", () => {
  if (cart.length === 0) return;

  const lines = cart.map(
    (item) => `• ${item.qty}x ${item.name} [${item.sku}] — $${(item.priceUsd * item.qty).toFixed(2)}`
  );
  const totalUsd = cart.reduce((acc, item) => acc + item.priceUsd * item.qty, 0);

  const message = `Hola *CRZ TECH*, quiero realizar el siguiente pedido:\n\n${lines.join("\n")}\n\n*Total: $${totalUsd.toFixed(2)} USD* (Ref. ${formatVes(totalUsd)})\n¿Me confirman disponibilidad y datos de pago?`;

  window.open(`https://wa.me/${STORE_CONFIG.whatsappNumber}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
});

// Eventos de navegación y filtros
function setCategory(cat, queryOverride = null) {
  currentCategory = cat;
  if (queryOverride !== null) {
    searchQuery = queryOverride;
    searchInput.value = queryOverride;
  }
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.category === cat);
  });
  renderProducts();
}

categoryTabs.addEventListener("click", (e) => {
  if (e.target.classList.contains("tab-btn")) {
    setCategory(e.target.dataset.category);
  }
});

if (categoryNavList) {
  categoryNavList.addEventListener("click", (e) => {
    const subBtn = e.target.closest(".nav-dropdown__link");
    if (subBtn) {
      e.preventDefault();
      const cat = subBtn.dataset.targetCategory || "all";
      const q = subBtn.dataset.targetQuery ?? "";
      setCategory(cat, q);
      document.getElementById("catalogo").scrollIntoView();
      return;
    }

    const triggerLink = e.target.closest(".nav-item__trigger");
    if (triggerLink) {
      setCategory(triggerLink.dataset.filter, "");
    }
  });
}

document.getElementById("heroBtnEquipos").addEventListener("click", () => {
  setCategory("equipos", "");
  document.getElementById("catalogo").scrollIntoView();
});

document.getElementById("heroBtnRepuestos").addEventListener("click", () => {
  setCategory("repuestos-laptop", "");
  searchInput.focus();
});

document.getElementById("heroBtnAll").addEventListener("click", () => {
  setCategory("all", "");
  document.getElementById("catalogo").scrollIntoView();
});

searchInput.addEventListener("input", (e) => {
  searchQuery = e.target.value;
  renderProducts();
});

onlyStockCheckbox.addEventListener("change", (e) => {
  onlyInStock = e.target.checked;
  renderProducts();
});

sortSelect.addEventListener("change", (e) => {
  sortBy = e.target.value;
  renderProducts();
});

// Atajo de teclado Ctrl+K / Cmd+K y flechas en modal abierto
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    searchInput.focus();
  }
  if (productModal.classList.contains("open") && modalGalleryImages.length > 1) {
    if (e.key === "ArrowLeft") {
      setModalGalleryImage(modalGalleryIndex - 1);
    } else if (e.key === "ArrowRight") {
      setModalGalleryImage(modalGalleryIndex + 1);
    }
  }
  if (e.key === "Escape") {
    closeModal();
    closeCartDrawer();
  }
});

// Abrir / Cerrar Modal y Carrito
closeModalBtn.addEventListener("click", closeModal);
productModal.addEventListener("click", (e) => {
  if (e.target === productModal) closeModal();
});

openCartBtn.addEventListener("click", openCartDrawer);
closeCartBtn.addEventListener("click", closeCartDrawer);
cartBackdrop.addEventListener("click", (e) => {
  if (e.target === cartBackdrop) closeCartDrawer();
});

// Sincronizar cambios realizados en el panel de inventario
window.addEventListener("storage", (e) => {
  if (e.key === STORE_CONFIG.catalogStorageKey) {
    catalogProducts = loadProductsCatalog();
    renderProducts();
    updateCartUI();
  }
});

// Inicialización
renderCategorySubmenus();
updateRateBadge();
renderProducts();
updateCartUI();
syncEuroBcvRate();
syncCatalogFromCloud();