/**
 * Bundler – Quantity Breaks Widget (Modified for Badge Click → Add to Cart)
 */
(function () {
  'use strict';

  // Every block on the page loads this file; run it once.
  if (window.__bundleKitVolumeLoaded) return;
  window.__bundleKitVolumeLoaded = true;

  console.log('[Volume] Widget script loaded');

  /* ─── Helpers ──────────────────────────────── */

  // The store's money format, as a sample amount rendered by Liquid's
  // `money` filter (data-money-format), e.g. "€1.234.567,89",
  // "1 234 567,89 €" or "¥1,234,568". Set from the widget root in
  // initWidget(); while it's missing, formatMoney() keeps the old
  // symbol + 2 decimals format.
  var moneySample = null;

  function formatMoney(amount, symbol) {
    var value = parseFloat(amount);
    var formatted = moneySample ? formatLikeMoneySample(value, moneySample) : null;
    return formatted !== null ? formatted : symbol + value.toFixed(2);
  }

  // Rewrites the sample's number with `value`, keeping its currency symbol,
  // position, thousands separator, decimal separator and decimals (or none).
  function formatLikeMoneySample(value, sample) {
    if (isNaN(value)) return null;
    var match = sample.match(/\d(?:[\d.,'\s\u00a0\u202f]*\d)?/);
    if (!match) return null;
    var token = match[0];
    var dec = token.match(/([.,])\d{2}$/);
    var decimalSep = dec ? dec[1] : '';
    var intToken = dec ? token.slice(0, -3) : token;
    var groupMatch = intToken.match(/\D/);
    var groupSep = groupMatch ? groupMatch[0] : '';
    var parts = (decimalSep ? value.toFixed(2) : String(Math.round(value))).split('.');
    var intStr = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, groupSep);
    return sample.replace(token, intStr + (decimalSep ? decimalSep + parts[1] : ''));
  }

  // Fixed amounts / fixed prices in the bundle config are saved in the
  // shop's base currency; this rate converts them to the buyer's currency.
  // Base-currency storefronts have a rate of 1, so nothing changes there.
  function getCurrencyRate() {
    var rate = parseFloat(window.Shopify && window.Shopify.currency && window.Shopify.currency.rate);
    return rate > 0 ? rate : 1;
  }

  // Must mirror the discount function (bundle-kit-discount) exactly, so the
  // price shown here is the price the cart charges.
  function calcPrice(basePrice, qty, discountType, discountValue) {
    function round2(n) {
      return Math.round((n + Number.EPSILON) * 100) / 100;
    }
    var total = round2(basePrice * qty);
    if (!discountValue || discountValue === 0) {
      return { final: total, original: null };
    }
    var rate = getCurrencyRate();
    var final = total;
    if (discountType === 'PERCENTAGE') {
      // Percentage of the whole tier total, rounded once.
      final = total - round2(total * discountValue / 100);
    } else if (discountType === 'FIXED_AMOUNT') {
      final = total - round2(discountValue * rate);
    } else if (discountType === 'FIXED_PRICE') {
      var offPerItem = basePrice - discountValue * rate;
      final = offPerItem > 0 ? total - round2(offPerItem * qty) : total;
    }
    return { final: Math.max(0, round2(final)), original: total };
  }

  // Best-effort lookup of the theme's own price display, so it can be
  // kept in sync with the selected quantity break (excludes our own widget).
  function isUsablePriceElement(el) {
    if (el.closest('.bdlrkit-bundler-vd')) return false;
    // Never overwrite a struck-through "compare at" price, and never grab
    // something sitting inside a hidden sale/compare block (e.g. Horizon
    // keeps a hidden .price__sale wrapper with its own .price-item--regular
    // span even when no sale is active) — only the live displayed price
    // should be updated.
    if (el.classList.contains('compare-at-price')) return false;
    if (el.closest('.price__hidden, [hidden], .visually-hidden')) return false;
    var style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    return true;
  }

  function findNativePriceElements() {
    var selectors = [
      '.price__regular .price-item--regular',
      '.price__regular .price',
      '.product__price .price-item',
      '.product-price',
      '[data-product-price]',
      '.price-item--regular',
      '.price',
    ];
    for (var i = 0; i < selectors.length; i++) {
      var els = Array.prototype.filter.call(
        document.querySelectorAll(selectors[i]),
        isUsablePriceElement
      );
      if (els.length) return els;
    }
    return [];
  }

  function template(str, qb, currencySymbol) {
    if (!str) return '';
    var isPercent = qb.discountType === 'PERCENTAGE';
    // Fixed values are stored in base currency; show them in the buyer's.
    var rate = getCurrencyRate();
    var value = isPercent || rate === 1 ? qb.discountValue : (qb.discountValue * rate).toFixed(2);
    return str
      .replace(/\{\{discount_value\}\}/g, value)
      .replace(/\{\{discount_unit\}\}/g, isPercent ? '%' : (currencySymbol || '$'))
      .replace(/\{\{(quantity|min_value)\}\}/g, qb.quantity)
      .replace(/\{\{max_quantity\}\}/g, qb.maxQuantity || '');
  }

  // Savings badge text. A "fixed price per item" value is what each item costs,
  // not what the customer saves, so show the real saving (none = no badge).
  function savingsText(qb, prices, currencySymbol) {
    if (!(qb.discountValue > 0)) return '';
    if (qb.discountType !== 'FIXED_PRICE') return template(qb.savingsText, qb, currencySymbol);
    var saved = (prices.original || 0) - prices.final;
    if (saved < 0.005) return '';
    var value = saved.toFixed(2).replace(/\.00$/, '');
    return template((qb.savingsText || '').replace(/\{\{discount_value\}\}/g, value), qb, currencySymbol);
  }

  /* ─── Render one widget instance ───────────── */

  function renderWidget(root, bundle, basePrice, currencySymbol) {
    console.log('[Volume] Rendering widget for bundle:', bundle.title, 'basePrice:', basePrice);

    var breaks = bundle.quantityBreaks;
    if (!breaks || breaks.length === 0) {
      console.warn('[Volume] No quantity breaks found');
      root.classList.add('bdlrkit-bundler-vd--hidden');
      return;
    }

    console.log('[Volume] Quantity breaks:', breaks.length);

    // Build HTML
    var html = '<div class="bdlrkit-bundler-vd__title">' + bundle.title + '</div>';
    html += '<div class="bdlrkit-bundler-vd__options">';

    breaks.forEach(function (qb, idx) {
      var prices  = calcPrice(basePrice, qb.quantity, qb.discountType, qb.discountValue);
      var savings = savingsText(qb, prices, currencySymbol);
      // Kept (hidden) for fixed prices: another variant may have a saving.
      var showBadge = savings || qb.discountType === 'FIXED_PRICE';
      var desc    = template(qb.description, qb, currencySymbol);

      html += '<div class="bdlrkit-bundler-vd__option" data-index="' + idx + '" data-qty="' + qb.quantity + '" data-break-id="' + qb.id + '" data-bundle-id="' + bundle.id + '">';

      // radio
      // html += '<span class="bdlrkit-bundler-vd__radio"><span class="bdlrkit-bundler-vd__radio-inner"></span></span>';

      // content wrapper
      html += '<div class="bdlrkit-bundler-vd__content">';

      // 🔹 TOP ROW (title + prices)
      html += '<div class="bdlrkit-bundler-vd__top">';
      html +=   '<span class="bdlrkit-bundler-vd__label">' + desc + '</span>';

      html +=   '<span class="bdlrkit-bundler-vd__prices">';

      if (prices.original) {
        html += '<span class="bdlrkit-bundler-vd__original">' 
             + formatMoney(prices.original, currencySymbol) 
             + '</span>';
      }

      html += '<span class="bdlrkit-bundler-vd__price">' 
           + formatMoney(prices.final, currencySymbol) 
           + '</span>';

      html +=   '</span>';
      html += '</div>';

      // 🔹 BADGE BELOW
      if (showBadge) {
        html += '<span class="bdlrkit-bundler-vd__badge"' + (savings ? '' : ' style="display:none"')
                  + ' data-index="' + idx + '"'
                  + ' data-qty="' + qb.quantity + '"'
                  + ' data-break-id="' + qb.id + '"'
                  + ' data-bundle-id="' + bundle.id + '"'
                  + ' data-save="' + qb.discountValue + '"'
                  + ' tabindex="0"'
                  + ' role="button"'
                  + '>'
                   + savings +
                  '</span>';
      }

      html += '</div></div>';
    });

    html += '</div>';
    root.innerHTML = html;
    root.classList.add('bdlrkit-bundler-vd--loaded');

    // ── Interaction ──
    var options = root.querySelectorAll('.bdlrkit-bundler-vd__option');
    var saveBadges = root.querySelectorAll('.bdlrkit-bundler-vd__badge');
    var selectedQty = breaks[0]?.quantity || 1;
    var selectedBreakId = breaks[0]?.id || '';
    var selectedBundleId = bundle.id || '';
    console.log('[Volume] Initial selectedQty:', selectedQty);
    
    function selectOption(optionEl) {
      // Get badge data if available
      var badge = optionEl.querySelector('.bdlrkit-bundler-vd__badge');
      if (badge) {
        selectedQty = parseInt(badge.dataset.qty, 10);
        selectedBreakId = badge.dataset.breakId || '';
        selectedBundleId = badge.dataset.bundleId || '';
      } else {
        // Fallback to option element data
        selectedQty = parseInt(optionEl.dataset.qty, 10) || selectedQty;
        selectedBreakId = optionEl.dataset.breakId || selectedBreakId;
        selectedBundleId = optionEl.dataset.bundleId || selectedBundleId;
      }

      console.log('[Volume] Option selected → qty:', selectedQty, 'breakId:', selectedBreakId, 'bundleId:', selectedBundleId);

      // Update ALL quantity inputs on the page
      var qtyInputs = document.querySelectorAll('input[name="quantity"]');
      console.log('[Volume] Found quantity inputs:', qtyInputs.length);

      qtyInputs.forEach(function (qtyInput, i) {
        console.log('[Volume] Updating input #' + i, 'from', qtyInput.value, 'to', selectedQty);
        qtyInput.value = selectedQty;
  
        qtyInput.setAttribute('value', selectedQty);
        qtyInput.dispatchEvent(new Event('input', { bubbles: true }));
        qtyInput.dispatchEvent(new Event('change', { bubbles: true }));
      });

      if (qtyInputs.length === 0) {
        console.warn('[Bundler] ⚠️ No quantity inputs found on page!');
      }

      // Sync the theme's own price display with the selected break
      var qb = breaks[parseInt(optionEl.dataset.index, 10)];
      if (qb) {
        var prices = calcPrice(basePrice, qb.quantity, qb.discountType, qb.discountValue);
        var priceEls = findNativePriceElements();
        console.log('[Volume] Updating native price elements:', priceEls.length);
        priceEls.forEach(function (priceEl) {
          priceEl.textContent = formatMoney(prices.final, currencySymbol);
        });
      }
    }

    // Helper: add bundler properties to a cart body object
    function injectBundlerProperties(body) {
      var props = {
        '_bundler_break_id': selectedBreakId,
        '_bundler_bundle_id': selectedBundleId,
        '_bundler_qty': String(selectedQty)
      };

      // Single item format: { id, quantity, properties }
      if (body.id || body.quantity !== undefined) {
        body.quantity = selectedQty;
        if (!body.properties) body.properties = {};
        Object.assign(body.properties, props);
        console.log('[Volume] Injected properties into single item:', JSON.stringify(props));
      }

      // Multi-item format: { items: [{ id, quantity, properties }] }
      if (Array.isArray(body.items)) {
        body.items.forEach(function (item) {
          item.quantity = selectedQty;
          if (!item.properties) item.properties = {};
          Object.assign(item.properties, props);
        });
        console.log('[Volume] Injected properties into items array');
      }

      return body;
    }

    function ensureHidden(form, name, value) {
      var input = form.querySelector('input[name="' + name + '"]');
      if (!input) {
        input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        form.appendChild(input);
      }
      input.value = value;
    }

    // ════════════════════════════════════════════════════════════
    // NEW: Add to Cart trigger function
    // ════════════════════════════════════════════════════════════
    function triggerAddToCart() {
      console.log('[Bundler] 🛒 Triggering Add to Cart with qty:', selectedQty, 'breakId:', selectedBreakId);

      // Always add via a direct fetch to /cart/add.js instead of submitting
      // the theme's native form. Themes commonly wrap the quantity <input>
      // in their own JS component that tracks quantity as internal state;
      // that component can silently reset the input's value back to 1 right
      // before the browser serializes the form, even though we just set it.
      // Posting our own JSON payload bypasses that entirely — Shopify's
      // cart/add.js endpoint uses exactly the quantity we send, with no
      // theme JS in between to override it.
      fallbackFetchAddToCart();
    }

    function fallbackFetchAddToCart() {
      console.log('[Bundler] Using fallback Fetch API method...');

      // Get variant ID. Uses the same multi-selector lookup already relied
      // on elsewhere in this file (getVariantIdElement, defined below
      // in this IIFE) instead of checking only 2 selectors, so themes that
      // expose the variant id via <select name="id"> or other patterns
      // (not just input[name="id"] / input.product-variant-id) are found
      // too.
      var variantIdEl = getVariantIdElement();

      if (!variantIdEl) {
        console.error('[Bundler] ❌ Variant ID not found');
        return;
      }
      
      var variantId = variantIdEl.value || variantIdEl.getAttribute('value');
      
      var payload = {
        id: variantId,
        quantity: selectedQty,
        properties: {
          '_bundler_break_id': selectedBreakId,
          '_bundler_bundle_id': selectedBundleId,
          '_bundler_qty': String(selectedQty)
        }
      };
      
      console.log('[Volume] Fallback payload:', JSON.stringify(payload));
      
      fetch('/cart/add.js', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload)
      })
      .then(function(res) { return res.json(); })
      .then(function(data) {
        console.log('[Volume] ✅ Item added to cart:', data);
        window.location.href = window.location.origin + '/cart';
      })
      .catch(function(err) {
        console.error('[Volume] ❌ Add to cart error:', err);
      });
    }

    // ════════════════════════════════════════════════════════════
    // NEW: Badge Click Handler - Triggers Add to Cart
    // ════════════════════════════════════════════════════════════
    saveBadges.forEach(function (badge) {
      badge.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        
        // Extract badge data
        var qty = parseInt(badge.getAttribute('data-qty'), 10);
        var breakId = badge.getAttribute('data-break-id');
        var bundleId = badge.getAttribute('data-bundle-id');
        var saveValue = badge.getAttribute('data-save');
        
        console.log('[Bundler] Badge clicked → qty:', qty, 'breakId:', breakId, 'bundleId:', bundleId, 'save:', saveValue + '%');
        
        // Update global variables
        selectedQty = qty;
        selectedBreakId = breakId;
        selectedBundleId = bundleId;
        
        // Select the option (visual update)
        selectOption(badge.closest('.bdlrkit-bundler-vd__option'));
        
        // Trigger Add to Cart
        triggerAddToCart();
      });
      
      // Keyboard support
      badge.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.click();
        }
      });
    });

 

    // Also intercept XMLHttpRequest for older themes
    var originalXHRSend = XMLHttpRequest.prototype.send;
    var originalXHROpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      this._bundlerUrl = url;
      return originalXHROpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
      if (this._bundlerUrl && this._bundlerUrl.includes('/cart/add') && body) {
        console.log('[Bundler] 🔥 XHR intercepted:', this._bundlerUrl);
        try {
          if (typeof body === 'string') {
            var parsed = JSON.parse(body);
            console.log('[Volume] Original XHR body:', JSON.stringify(parsed));
            parsed = injectBundlerProperties(parsed);
            body = JSON.stringify(parsed);
            console.log('[Volume] Modified XHR body:', body);
          }
        } catch (e) {
          console.error('[Volume] XHR intercept error:', e);
        }
      }
      return originalXHRSend.call(this, body);
    };

    console.log('[Volume] ✅ Widget rendered successfully');
  }

  /* ─── Fetch & Init ─────────────────────────── */

  // The server decides: only the Advanced plan can hide it.
  function addBranding(root) {
    var el = document.createElement('div');
    el.className = 'bdlrkit-bundler-vd__branding';
    el.textContent = 'Powered by Bundle kit & Quantity Breaks';
    root.appendChild(el);
  }

  function initWidget(root) {
    var productId    = root.dataset.productId;
    var rawPrice     = root.dataset.productPrice;
    var currency     = root.dataset.currencySymbol || '$';
    if (root.dataset.moneyFormat) moneySample = root.dataset.moneyFormat;
    var shop         = root.dataset.shop;
    var proxyPath    = root.dataset.proxyPath || '/apps/bundler';
    var widgetType = root.dataset.widgetType || 'volume-widget';
    console.log('[Volume] Init widget:', { productId: productId, rawPrice: rawPrice, shop: shop, proxyPath: proxyPath });

    var basePrice = parseFloat(rawPrice);
    if (isNaN(basePrice) || basePrice <= 0) {
      basePrice = parseFloat(rawPrice) / 100;
    }
    if (isNaN(basePrice) || basePrice <= 0) {
      console.error('[Volume] Invalid base price:', rawPrice);
      root.classList.add('bdlrkit-bundler-vd--hidden');
      return;
    }

    console.log('[Volume] Base price:', basePrice);

    var url = proxyPath + '/api/widget-data'
            + '?shop=' + encodeURIComponent(shop)
            + '&productId=' + encodeURIComponent(productId)
             + '&widgetType=' + encodeURIComponent(widgetType);

    console.log('[Volume] Fetching:', url);

    fetch(url)
      .then(function (res) {
        console.log('[Volume] API response status:', res.status);
        return res.json();
      })
      .then(function (data) {
        console.log('[Volume] API data:', JSON.stringify(data).substring(0, 200));
        if (data.colors) {
      applyColors(root, data.colors);
    }
        // if (data.bundles && data.bundles.length > 0) {
        //   renderWidget(root, data.bundles[0], basePrice, currency);
        // } 
          var matchedBundle = data.bundles && data.bundles.find(function(b) {
            return b.bundleType === "VOLUME_DISCOUNT";
          });
          if (matchedBundle) {
            renderWidget(root, matchedBundle, basePrice, currency);
            if (data.showBranding) addBranding(root);
          } else {
            console.warn('[Volume] No volume-discount bundle found for this product');
            root.classList.add('bdlrkit-bundler-vd--hidden');
          }
      })
      .catch(function (err) {
        console.error('[Volume] Widget load error:', err);
        root.classList.add('bdlrkit-bundler-vd--hidden');
      });
  }
 
  /* ─── Boot ─────────────────────────────────── */

  /* ─── One widget per product ───────────────── */

  // True when the same widget already shows this product on the page, so a block
  // added twice in the theme editor appears only once. One inside a hidden part
  // of the page (e.g. phone-only) doesn't count.
  function isDuplicate(root) {
    return Array.prototype.some.call(document.querySelectorAll('.bdlrkit-bundler-vd'), function (other) {
      if (other === root || !other.dataset.bundlerInit) return false;
      if (other.dataset.productId !== root.dataset.productId) return false;
      for (var el = other.parentElement; el; el = el.parentElement) {
        if (getComputedStyle(el).display === 'none') return false;
      }
      return true;
    });
  }

  // Hidden for customers; in the theme editor the merchant sees why.
  function hideDuplicate(root) {
    if (window.Shopify && window.Shopify.designMode) {
      root.textContent = 'This widget is already on this page, so it is shown only once. You can remove this block.';
      root.style.cssText += ';padding:12px;border:1px dashed #8c9196;border-radius:8px;font-size:13px;';
    } else {
      root.style.display = 'none';
    }
    root.dataset.bundlerDuplicate = 'true';
  }

  // True when this block should be started now.
  function claim(root) {
    if (root.dataset.bundlerInit) return false;
    if (isDuplicate(root)) {
      if (!root.dataset.bundlerDuplicate) hideDuplicate(root);
      return false;
    }
    if (root.dataset.bundlerDuplicate) {
      // The other one was removed in the theme editor.
      delete root.dataset.bundlerDuplicate;
      ['display', 'padding', 'border', 'border-radius', 'font-size'].forEach(function (name) {
        root.style.removeProperty(name);
      });
    }
    root.dataset.bundlerInit = 'true';
    return true;
  }

  function boot() {
    var roots = document.querySelectorAll('.bdlrkit-bundler-vd');
    console.log('[Volume] Boot — found widget roots:', roots.length);
    roots.forEach(function (root) {
      if (!claim(root)) return;
      initWidget(root);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  document.addEventListener('shopify:section:load', boot);
  document.addEventListener('shopify:block:select', boot);


  // ── Variant-change price updates ──
  // Everything below used to sit outside this IIFE as globals. Both
  // bundler-widget.js and volume-widget.js defined the same names
  // (updateBundlerPrices, fetchBundlerData, applyColors, ...), so when both
  // widgets were on one page, the file loaded last overwrote the other's
  // functions. Keeping them inside the IIFE makes each file self-contained.


// ════════════════════════════════════════════════════════════════════
// Price update function for widgets Start
// ════════════════════════════════════════════════════════════════════

var bundlerDataCache = null;

// ── Step 1 — Fetching bundle data from API─────
function fetchBundlerData() {
  var root = document.querySelector('.bdlrkit-bundler-vd');
  if (!root) return Promise.resolve(null);

  var shop      = root.dataset.shop;
  var productId = root.dataset.productId;
  var proxyPath = root.dataset.proxyPath || '/apps/bundler';

  if (bundlerDataCache) return Promise.resolve(bundlerDataCache);

  return fetch(
    proxyPath + '/api/widget-data' +
    '?shop='      + encodeURIComponent(shop) +
    '&productId=' + encodeURIComponent(productId)
  )
    .then(function (res) { return res.json(); })
    .then(function (data) {
      if (data.bundles && data.bundles.length > 0) {
     
        // Same bundle the widget rendered (see initWidget) — the API returns
        // every bundle matching this product, so [0] could be another type.
        bundlerDataCache = data.bundles.find(function (b) {
          return b.bundleType === "VOLUME_DISCOUNT";
        }) || null;
        return bundlerDataCache;
      }
      return null;
    })
    .catch(function (err) {
      console.error('[Bundler] fetchBundlerData error:', err);
      return null;
    });
}

// ── Step 2 — Getting latest price from Variant JSON ─


function getSelectedVariantPrice() {

  // ── Step 1: Get current variant ID (multi-selector fallback) ──
  var variantIdEl = document.querySelector([
    'input.product-variant-id',
    'input[name="id"]',
    'select[name="id"]',
    'input[name="variant"]'
  ].join(','));

  if (!variantIdEl) {
    console.warn('[Bundler] Variant ID input not found');
    return null;
  }

  var currentVariantId = parseInt(variantIdEl.value || variantIdEl.getAttribute('value'));
  console.log('[Bundler] Current Variant ID:', currentVariantId);

  // ── Step 2: Try all known ways themes expose variant data ──

  var variants = [];

  // Strategy A: Individual <script type="application/json"> tags (your current fix)
  document.querySelectorAll('script[type="application/json"]').forEach(function (script) {
    try {
      var parsed = JSON.parse(script.textContent);
      if (parsed && parsed.id !== undefined && parsed.price !== undefined) {
        variants.push(parsed); // individual variant objects
      } else if (Array.isArray(parsed) && parsed[0]?.price !== undefined) {
        variants = variants.concat(parsed); // array of variants
      }
    } catch (e) {}
  });

  // Strategy B: window.ShopifyAnalytics (available on most themes)
  if (variants.length === 0) {
    try {
      var sa = window.ShopifyAnalytics?.meta?.selectedVariantId;
      var product = window.ShopifyAnalytics?.meta?.product;
      if (product?.variants) {
        variants = product.variants;
      }
    } catch (e) {}
  }

  // Strategy C: Common global variables set by themes
  if (variants.length === 0) {
    var globals = ['productVariants', 'variants', 'theme.variants'];
    globals.forEach(function (key) {
      try {
        var val = window[key];
        if (Array.isArray(val) && val[0]?.price !== undefined) {
          variants = val;
        }
      } catch (e) {}
    });
  }

  // Strategy D: Fetch from Shopify's AJAX API as last resort
  if (variants.length === 0) {
    console.warn('[Bundler] Falling back to AJAX API — async!');
    return fetch(window.location.pathname + '.js')
      .then(function(res) { return res.json(); })
      .then(function(product) {
        var matched = product.variants.find(function(v) { return v.id === currentVariantId; });
        return matched ? matched.price / 100 : null;
      });
  }

  // ── Step 3: Match variant ──
  var matched = variants.find(function (v) { return v.id === currentVariantId; });

  if (!matched) {
    console.warn('[Bundler] No variant matched for ID:', currentVariantId);
    return null;
  }

  console.log('[Bundler] Matched variant:', matched.title, '→ $' + (matched.price / 100).toFixed(2));
  return matched.price / 100;
}


// ── Step 3 — Discount calculation ──────────────
// Same math as calcPrice() inside the widget (and the discount function).
// Kept identical to the copy in bundler-widget.js: both files define this
// global, so whichever loads last must give the same result.
function calcDiscountedPrice(basePrice, qty, discountType, discountValue) {
  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }
  var total = round2(basePrice * qty);

  if (!discountValue || discountValue === 0) {
    return { final: total, original: null };
  }

  // Config fixed values are in the shop's base currency.
  var rate = parseFloat(window.Shopify && window.Shopify.currency && window.Shopify.currency.rate);
  if (!(rate > 0)) rate = 1;

  var final;
  if (discountType === 'PERCENTAGE') {
    final = total - round2(total * discountValue / 100);   // 10% off the tier total
  } else if (discountType === 'FIXED_AMOUNT') {
    final = total - round2(discountValue * rate);          // $5 off total
  } else if (discountType === 'FIXED_PRICE') {
    var offPerItem = basePrice - discountValue * rate;     // $100 per item
    final = offPerItem > 0 ? total - round2(offPerItem * qty) : total;
  } else {
    final = total;
  }

  return { final: Math.max(0, round2(final)), original: total };
}

function bundlerCurrencySymbol(selector) {
  var root = document.querySelector(selector);
  return (root && root.dataset.currencySymbol) || '$';
}

// ── Step 4 — updating Widget prices ─────────
function updateBundlerPrices() {
 
  var bundlerOptions = document.querySelectorAll('.bdlrkit-bundler-vd__option');
  if (bundlerOptions.length === 0) {
    console.log('[Bundler] No widget options found');
    return;
  }

  // get Latest variant 
  var basePrice = getSelectedVariantPrice();
  
  if (!basePrice || isNaN(basePrice)) {
    console.error('[Bundler] Invalid base price — aborting update',basePrice);
    return;
  }

  // fetch Bundle data
  fetchBundlerData().then(function (bundle) {
    if (!bundle) {
      console.warn('[Bundler] No bundle data available');
      return;
    }

    bundlerOptions.forEach(function (option) {
      var idx = parseInt(option.getAttribute('data-index'), 10);
      var qb  = bundle.quantityBreaks[idx];

      if (!qb) {
        console.warn('[Bundler] No quantity break for index:', idx);
        return;
      }

      console.log('[Bundler] Updating option', idx,
        '| qty:', qb.quantity,
        '| type:', qb.discountType,
        '| value:', qb.discountValue
      );

      var prices = calcDiscountedPrice(basePrice, qb.quantity, qb.discountType, qb.discountValue);
      var symbol = bundlerCurrencySymbol('.bdlrkit-bundler-vd');

      // Original (strikethrough) price
      option.querySelectorAll('.bdlrkit-bundler-vd__original').forEach(function (el) {
        if (prices.original) {
          el.innerText      = formatMoney(prices.original, symbol);
          el.style.display  = '';
        } else {
          el.style.display  = 'none';
        }
      });

      // Final discounted price
      var finalEl = option.querySelector('.bdlrkit-bundler-vd__price');
      if (finalEl) {
        finalEl.innerText = formatMoney(prices.final, symbol);
      }

      // The saving of a fixed price depends on the variant's own price
      var badgeEl = option.querySelector('.bdlrkit-bundler-vd__badge');
      if (badgeEl && qb.discountType === 'FIXED_PRICE') {
        var savings = savingsText(qb, prices, symbol);
        badgeEl.innerHTML = savings;
        badgeEl.style.display = savings ? '' : 'none';
      }
    });
  });
}

 // List of ALL known selectors across popular Shopify themes
function getVariantIdElement() {
 
  var selectors = [
    'input.product-variant-id',              // Debut, Simple
    'input[name="id"]',                      // Dawn, Horizon, Refresh
    'select[name="id"]',                     // Some older themes (dropdown)
    'input[name="variant"]',                 // Some custom themes
    'input[name="variant_id"]',              // Some third-party themes
    'form[action*="/cart/add"] input[name="id"]',   // More specific Dawn
    'form.product-form input[name="id"]',    // Craft, Sense
    'form[data-product-form] input[name="id"]', // Impulse, Turbo
    '[data-product-select]',                 // Some themes use data attributes
    '#product-select',                       // Very old themes
  ];

  for (var i = 0; i < selectors.length; i++) {
    var el = document.querySelector(selectors[i]);
    if (el) {
      console.log('[Bundler] Variant ID element found with selector:', selectors[i]);
      return el;
    }
  }

  return null; // nothing found
}

// ── Step 5 —watching  Variant ID change──────
function watchVariantChange() {
  var variantIdEl = getVariantIdElement();
  if (!variantIdEl) {
    console.warn('[Bundler] Cannot watch — variant input not found');
    return;
  }

  var observer = new MutationObserver(function (mutations) {
    mutations.forEach(function (mutation) {
      if (mutation.attributeName === 'value') {
        var newId = variantIdEl.getAttribute('value');
        console.log('[Bundler] ✅ Variant ID changed to:', newId);
        bundlerDataCache = null;      // cache clear karo
        updateBundlerPrices();        // turant update karo — no delay needed
      }
    });
  });

  observer.observe(variantIdEl, { attributes: true });
  console.log('[Bundler] 👀 Watching variant ID changes');
}

// ── Step 6 — Radio change listener (backup) ────
document.querySelectorAll('.product-form__input input[type="radio"] ').forEach(function (input) {
  input.addEventListener('change', function () {
    console.log('[Bundler] Radio changed:', this.name, '=', this.value);
    // MutationObserver handle karega — no extra action needed
  });
});

// ── Boot ────────────────────────────────────────
watchVariantChange();

// ════════════════════════════════════════════════════════════════════
// Price update function for widgets End
// ════════════════════════════════════════════════════════════════════

function applyColors(root, colors) {
  root.style.setProperty('--bundler-primary',     colors.primary_color        || '#1a1a2e');
  root.style.setProperty('--bundler-selected-bg', colors.selected_bg          || '#f0f4ff');
  root.style.setProperty('--bundler-badge-bg',    colors.badge_bg             || '#5b2ed8e0');
  root.style.setProperty('--bundler-badge-text',  colors.badge_text           || '#ffffff');
  root.style.setProperty('--bundler-text',        colors.text_color           || '#080808');
  root.style.setProperty('--bundler-border',      colors.border_color         || '#e0e0e0');
  root.style.setProperty('--bundler-original',    colors.original_price_color || '#999999');
  root.style.marginTop    = (colors.margin_top    || 16) + 'px';
  root.style.marginBottom = (colors.margin_bottom || 16) + 'px';
}

})();
