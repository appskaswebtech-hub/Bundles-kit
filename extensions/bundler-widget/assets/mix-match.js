/**
 * Bundler – Mix & Match Widget
 *
 * Customers pick any products from the bundle's pool; once they reach the
 * minimum (or a tier, for tiered bundles) they add the whole selection to the
 * cart in one click. The discount function applies the discount at checkout.
 *
 * Used in two places:
 *  - the "Mix & match bundle" product-page block (.bdlrkit-mm[data-product-id])
 *  - bundle-shortcode.js, via window.BundleKitMixMatch.render(), for
 *    [bundlekit id="..."] shortcodes.
 *
 * Every line of one bundle gets the same `_bundler_mm_group` property so the
 * discount function can treat them as one bundle (and so two bundles of the
 * same products stay separate cart lines).
 */
(function () {
  'use strict';

  // Loaded by both the product block and the shortcode embed — run once.
  if (window.BundleKitMixMatch) return;

  var ROOT_URL = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || '/';
  var MAX_SLOTS = 12;

  /* ─── Helpers ─── */

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Rewrites the store's money-format sample (e.g. "€1.234.567,89") with `value`.
  function formatLikeMoneySample(value, sample) {
    if (isNaN(value) || !sample) return null;
    var match = sample.match(/\d(?:[\d.,'\s  ]*\d)?/);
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

  function makeFormatter(moneyFormat, currencySymbol) {
    return function (amount) {
      var value = parseFloat(amount);
      var formatted = formatLikeMoneySample(value, moneyFormat);
      return formatted !== null ? formatted : (currencySymbol || '$') + value.toFixed(2);
    };
  }

  // Fixed amounts / prices in the bundle config are in the shop's base
  // currency; variant prices from /products/<handle>.js are already in the
  // buyer's currency.
  function getCurrencyRate() {
    var rate = parseFloat(window.Shopify && window.Shopify.currency && window.Shopify.currency.rate);
    return rate > 0 ? rate : 1;
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function fetchJson(url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  /* ─── Pricing (mirrors app/utils/bundlePricing.ts and the discount function) ─── */

  function isTiered(bundle) {
    return bundle.bundleType === 'TIERED_MIX_MATCH';
  }

  function sortedTiers(mm) {
    return (mm.tiers || [])
      .filter(function (t) { return t.quantity > 0; })
      .sort(function (a, b) { return a.quantity - b.quantity; });
  }

  // Number of items needed before the bundle can be added to the cart.
  function threshold(bundle) {
    var mm = bundle.mixMatch;
    if (isTiered(bundle)) {
      var first = sortedTiers(mm)[0];
      return Math.max(mm.minItems || 1, first ? first.quantity : 1);
    }
    return Math.max(1, mm.minItems || 1);
  }

  function resolveDiscount(count, bundle) {
    var mm = bundle.mixMatch;
    if (mm.maxItems && count > mm.maxItems) return null;
    if (count < (mm.minItems || 1)) return null;
    if (isTiered(bundle)) {
      var reached = sortedTiers(mm).filter(function (t) { return count >= t.quantity; });
      var tier = reached[reached.length - 1];
      return tier ? { discountType: tier.discountType, discountValue: tier.discountValue, tier: tier } : null;
    }
    return { discountType: mm.discountType, discountValue: mm.discountValue };
  }

  function calcTotal(prices, bundle) {
    var subtotal = round2(prices.reduce(function (sum, p) { return sum + p; }, 0));
    var discount = resolveDiscount(prices.length, bundle);
    if (!discount || !discount.discountValue) return { subtotal: subtotal, final: subtotal, discount: discount };

    var rate = getCurrencyRate();
    var final = subtotal;
    if (discount.discountType === 'PERCENTAGE') {
      final = subtotal - round2(subtotal * discount.discountValue / 100);
    } else if (discount.discountType === 'FIXED_AMOUNT') {
      final = subtotal - round2(discount.discountValue * rate);
    } else if (discount.discountType === 'FIXED_PRICE') {
      final = Math.min(subtotal, round2(discount.discountValue * rate));
    }
    return { subtotal: subtotal, final: Math.max(0, round2(final)), discount: discount };
  }

  /* ─── Products ─── */

  // Loads live product data for every pool item and keeps only the variants
  // the merchant allowed. Products that fail to load (deleted, unpublished)
  // are dropped instead of breaking the widget.
  function loadProducts(items) {
    return Promise.all(items.map(function (item) {
      return fetchJson(ROOT_URL + 'products/' + encodeURIComponent(item.handle) + '.js')
        .then(function (product) {
          var allowed = item.variantIds;
          var variants = (product.variants || []).filter(function (v) {
            return !allowed || allowed.indexOf(String(v.id)) !== -1;
          });
          if (!variants.length) return null;
          var firstAvailable = variants.filter(function (v) { return v.available; })[0];
          return {
            id: String(product.id),
            handle: product.handle,
            title: product.title,
            image: product.featured_image,
            variants: variants,
            selectedVariantId: (firstAvailable || variants[0]).id,
          };
        })
        .catch(function (err) {
          console.warn('[MixMatch] Skipping product', item.handle, '-', err.message);
          return null;
        });
    })).then(function (products) {
      return products.filter(Boolean);
    });
  }

  function variantImage(product, variant) {
    var src = (variant && variant.featured_image && variant.featured_image.src) || product.image;
    if (!src) return '';
    if (src.indexOf('//') === 0) src = 'https:' + src;
    return src + (src.indexOf('?') === -1 ? '?' : '&') + 'width=400';
  }

  /* ─── Widget ─── */

  function render(root, bundle, opts) {
    opts = opts || {};
    var mm = bundle.mixMatch;
    if (!mm || !mm.items || !mm.items.length) return Promise.reject(new Error('No products in bundle'));

    var formatMoney = makeFormatter(opts.moneyFormat, opts.currencySymbol);

    return loadProducts(mm.items).then(function (products) {
      if (!products.length) throw new Error('No products available');
      mount(root, bundle, products, formatMoney, opts);
    });
  }

  // Colors chosen in the app (Settings). Without them the stylesheet's own colors are used.
  function applyColors(root, colors) {
    if (!colors) return;
    var set = function (name, value) { if (value) root.style.setProperty('--bkmm-' + name, value); };
    set('primary', colors.primary_color);
    set('on-primary', colors.badge_text);
    set('bg', colors.selected_bg);
    set('text', colors.text_color);
    set('border', colors.border_color);
    set('original', colors.original_price_color);
    // In-between shades that stay readable on the chosen background.
    var mix = function (share) {
      return 'color-mix(in srgb, ' + colors.text_color + ' ' + share + '%, ' + colors.selected_bg + ')';
    };
    set('muted', mix(65));
    set('note', mix(65));
    set('soft', mix(5));
    set('track', mix(12));
  }

  function mount(root, bundle, products, formatMoney, opts) {
    var mm = bundle.mixMatch;
    var tiers = sortedTiers(mm);
    var need = threshold(bundle);
    // Ordered list of picked items: { productIdx, variantId }.
    var selection = [];
    var adding = false;

    root.classList.add('bdlrkit-mm', 'bdlrkit-mm--loaded');
    applyColors(root, bundle.customColors);
    root.innerHTML =
      '<div class="bdlrkit-mm__title">' + escapeHtml(bundle.title) + '</div>' +
      (mm.description ? '<div class="bdlrkit-mm__description">' + escapeHtml(mm.description) + '</div>' : '') +
      (isTiered(bundle) && tiers.length ? '<div class="bdlrkit-mm__tiers"></div>' : '') +
      '<div class="bdlrkit-mm__progress"><div class="bdlrkit-mm__progress-bar"></div></div>' +
      '<div class="bdlrkit-mm__message" aria-live="polite"></div>' +
      '<div class="bdlrkit-mm__slots"></div>' +
      '<div class="bdlrkit-mm__grid"></div>' +
      '<div class="bdlrkit-mm__total"></div>' +
      '<button type="button" class="bdlrkit-mm__cta"></button>' +
      '<div class="bdlrkit-mm__error" role="alert" hidden></div>' +
      (mm.textUnderCta ? '<div class="bdlrkit-mm__note">' + escapeHtml(mm.textUnderCta) + '</div>' : '') +
      // The server decides: only the Advanced plan can hide it.
      (bundle.showBranding ? '<div class="bdlrkit-mm__branding">Powered by Bundle kit &amp; Quantity Breaks</div>' : '');

    var tiersEl = root.querySelector('.bdlrkit-mm__tiers');
    var barEl = root.querySelector('.bdlrkit-mm__progress-bar');
    var messageEl = root.querySelector('.bdlrkit-mm__message');
    var slotsEl = root.querySelector('.bdlrkit-mm__slots');
    var gridEl = root.querySelector('.bdlrkit-mm__grid');
    var totalEl = root.querySelector('.bdlrkit-mm__total');
    var ctaEl = root.querySelector('.bdlrkit-mm__cta');
    var errorEl = root.querySelector('.bdlrkit-mm__error');

    function findVariant(product, id) {
      return product.variants.filter(function (v) { return String(v.id) === String(id); })[0];
    }

    function countFor(productIdx) {
      return selection.filter(function (s) { return s.productIdx === productIdx; }).length;
    }

    function isFull() {
      return !!mm.maxItems && selection.length >= mm.maxItems;
    }

    function selectedPrices() {
      return selection.map(function (s) {
        return findVariant(products[s.productIdx], s.variantId).price / 100;
      });
    }

    function addItem(productIdx) {
      var product = products[productIdx];
      var variant = findVariant(product, product.selectedVariantId);
      if (!variant || !variant.available || isFull()) return;
      if (!mm.allowDuplicates && countFor(productIdx) > 0) return;
      selection.push({ productIdx: productIdx, variantId: variant.id });
      update();
    }

    // Removes the most recently added item of a product.
    function removeLastOf(productIdx) {
      for (var i = selection.length - 1; i >= 0; i--) {
        if (selection[i].productIdx === productIdx) {
          selection.splice(i, 1);
          break;
        }
      }
      update();
    }

    function renderTiers(discount) {
      if (!tiersEl) return;
      tiersEl.innerHTML = tiers.map(function (t) {
        var active = discount && discount.tier === t;
        var off = t.discountType === 'PERCENTAGE'
          ? t.discountValue + '%'
          : formatMoney(t.discountValue * getCurrencyRate());
        var label = t.label || ('Buy ' + t.quantity + ', save ' + off);
        return '<span class="bdlrkit-mm__tier' + (active ? ' bdlrkit-mm__tier--active' : '') + '">' +
          escapeHtml(label) + '</span>';
      }).join('');
    }

    function renderProgress(unlocked) {
      var count = selection.length;
      // Tiered bundles fill the bar towards the highest tier.
      var goal = isTiered(bundle) && tiers.length ? tiers[tiers.length - 1].quantity : need;
      barEl.style.width = Math.min(100, (count / Math.max(goal, 1)) * 100) + '%';

      if (unlocked) {
        var next = isTiered(bundle)
          ? tiers.filter(function (t) { return t.quantity > count; })[0]
          : null;
        // Tiered: keep nudging towards the next tier while there is one.
        messageEl.textContent = next && (!mm.maxItems || next.quantity <= mm.maxItems)
          ? (mm.progressText || '').replace(/\{\{remaining\}\}/g, String(next.quantity - count))
          : mm.completeText;
      } else {
        messageEl.textContent = (mm.progressText || '').replace(/\{\{remaining\}\}/g, String(need - count));
      }
    }

    function renderSlots() {
      var count = selection.length;
      var nextTier = isTiered(bundle) ? tiers.filter(function (t) { return t.quantity > count; })[0] : null;
      var slots = Math.max(count, nextTier ? nextTier.quantity : need);
      if (mm.maxItems) slots = Math.min(slots, mm.maxItems);
      slots = Math.min(Math.max(slots, count), MAX_SLOTS);

      var html = '';
      for (var i = 0; i < slots; i++) {
        var s = selection[i];
        if (s) {
          var product = products[s.productIdx];
          var variant = findVariant(product, s.variantId);
          var img = variantImage(product, variant);
          html += '<div class="bdlrkit-mm__slot bdlrkit-mm__slot--filled" title="' + escapeHtml(product.title) + '">' +
            (img ? '<img src="' + escapeHtml(img) + '" alt="' + escapeHtml(product.title) + '" loading="lazy">' : '') +
            '<button type="button" class="bdlrkit-mm__slot-remove" data-slot="' + i + '" aria-label="Remove ' +
            escapeHtml(product.title) + '">&times;</button></div>';
        } else {
          html += '<div class="bdlrkit-mm__slot" aria-hidden="true">+</div>';
        }
      }
      if (count > MAX_SLOTS) {
        html += '<div class="bdlrkit-mm__slot bdlrkit-mm__slot--filled">+' + (count - MAX_SLOTS) + '</div>';
      }
      slotsEl.innerHTML = html;
    }

    function renderGrid() {
      gridEl.innerHTML = products.map(function (product, idx) {
        var variant = findVariant(product, product.selectedVariantId);
        var count = countFor(idx);
        var img = variantImage(product, variant);
        var url = escapeHtml(ROOT_URL + 'products/' + product.handle);
        var compare = variant.compare_at_price > variant.price
          ? ' <s>' + escapeHtml(formatMoney(variant.compare_at_price / 100)) + '</s>'
          : '';

        var variantSelect = '';
        if (product.variants.length > 1) {
          variantSelect = '<select class="bdlrkit-mm__variant" data-product="' + idx + '" aria-label="' +
            escapeHtml(product.title) + ' variant">' +
            product.variants.map(function (v) {
              return '<option value="' + v.id + '"' + (String(v.id) === String(variant.id) ? ' selected' : '') +
                (v.available ? '' : ' disabled') + '>' + escapeHtml(v.title) +
                (v.available ? '' : ' – ' + escapeHtml(opts.soldOutText || 'Sold out')) + '</option>';
            }).join('') +
            '</select>';
        }

        var canAdd = variant.available && !isFull() && (mm.allowDuplicates || count === 0);
        var action;
        if (mm.allowDuplicates && count > 0) {
          action = '<div class="bdlrkit-mm__stepper">' +
            '<button type="button" data-action="remove" data-product="' + idx + '" aria-label="Remove one">&minus;</button>' +
            '<span>' + count + '</span>' +
            '<button type="button" data-action="add" data-product="' + idx + '" aria-label="Add one"' +
            (canAdd ? '' : ' disabled') + '>+</button></div>';
        } else if (count > 0) {
          action = '<button type="button" class="bdlrkit-mm__add bdlrkit-mm__add--added" data-action="remove" data-product="' +
            idx + '">Added &#10003;</button>';
        } else {
          action = '<button type="button" class="bdlrkit-mm__add" data-action="add" data-product="' + idx + '"' +
            (canAdd ? '' : ' disabled') + '>' +
            escapeHtml(variant.available ? (opts.addItemText || 'Add') : (opts.soldOutText || 'Sold out')) +
            '</button>';
        }

        return '<div class="bdlrkit-mm__card' + (count > 0 ? ' bdlrkit-mm__card--selected' : '') + '">' +
          '<a class="bdlrkit-mm__card-image" href="' + url + '" tabindex="-1">' +
          (img ? '<img src="' + escapeHtml(img) + '" alt="' + escapeHtml(product.title) + '" loading="lazy">' : '') +
          '</a>' +
          '<a class="bdlrkit-mm__card-title" href="' + url + '">' + escapeHtml(product.title) + '</a>' +
          '<div class="bdlrkit-mm__card-price">' + escapeHtml(formatMoney(variant.price / 100)) + compare + '</div>' +
          variantSelect +
          '<div class="bdlrkit-mm__card-actions">' + action + '</div>' +
          '</div>';
      }).join('');
    }

    function renderTotal(totals) {
      var hasSavings = totals.final < totals.subtotal - 0.005;
      var template = mm.totalPriceTemplate || 'Total: {{original_price}} {{discounted_price}}';
      var original = hasSavings ? '<s>' + escapeHtml(formatMoney(totals.subtotal)) + '</s>' : '';
      var html = escapeHtml(template)
        .replace(/\{\{original_price\}\}/g, original)
        .replace(/\{\{discounted_price\}\}/g, escapeHtml(formatMoney(totals.final)));
      totalEl.innerHTML = html;
    }

    function renderCta(unlocked) {
      ctaEl.disabled = adding || !unlocked;
      ctaEl.textContent = adding ? 'Adding…' : (mm.ctaButtonText || 'Add bundle to cart');
    }

    function update() {
      var totals = calcTotal(selectedPrices(), bundle);
      var unlocked = selection.length >= need && (!mm.maxItems || selection.length <= mm.maxItems);
      renderTiers(totals.discount);
      renderProgress(unlocked);
      renderSlots();
      renderGrid();
      renderTotal(totals);
      renderCta(unlocked);
    }

    /* ─── Events ─── */

    gridEl.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-action]');
      if (!btn || btn.disabled) return;
      var idx = parseInt(btn.getAttribute('data-product'), 10);
      if (btn.getAttribute('data-action') === 'add') addItem(idx);
      else removeLastOf(idx);
    });

    gridEl.addEventListener('change', function (e) {
      var select = e.target.closest('.bdlrkit-mm__variant');
      if (!select) return;
      var product = products[parseInt(select.getAttribute('data-product'), 10)];
      product.selectedVariantId = select.value;
      update();
    });

    slotsEl.addEventListener('click', function (e) {
      var btn = e.target.closest('.bdlrkit-mm__slot-remove');
      if (!btn) return;
      selection.splice(parseInt(btn.getAttribute('data-slot'), 10), 1);
      update();
    });

    ctaEl.addEventListener('click', function () {
      if (ctaEl.disabled) return;
      addToCart();
    });

    function addToCart() {
      // Same variant picked twice → one line with quantity 2.
      var byVariant = {};
      var order = [];
      selection.forEach(function (s) {
        var key = String(s.variantId);
        if (!byVariant[key]) {
          byVariant[key] = 0;
          order.push(key);
        }
        byVariant[key]++;
      });

      var group = bundle.id.slice(0, 8) + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      var props = {
        _bundler_bundle_id: bundle.id,
        _bundler_mm_group: group,
      };
      if (bundle.name) props.Bundle = bundle.name;

      // URL-encoded string body on purpose: the quantity-break / volume
      // widgets patch window.fetch and rewrite JSON / FormData /cart/add
      // bodies with their own bundle ids. A non-JSON string passes untouched.
      var parts = [];
      order.forEach(function (variantId, i) {
        var prefix = 'items[' + i + ']';
        parts.push(encodeURIComponent(prefix + '[id]') + '=' + encodeURIComponent(variantId));
        parts.push(encodeURIComponent(prefix + '[quantity]') + '=' + byVariant[variantId]);
        Object.keys(props).forEach(function (key) {
          parts.push(encodeURIComponent(prefix + '[properties][' + key + ']') + '=' + encodeURIComponent(props[key]));
        });
      });

      adding = true;
      errorEl.hidden = true;
      update();

      fetch(ROOT_URL + 'cart/add.js', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'application/json',
        },
        body: parts.join('&'),
      })
        .then(function (res) {
          return res.json().then(function (json) {
            if (!res.ok) throw new Error(json.description || json.message || 'Could not add to cart');
            return json;
          });
        })
        .then(function () {
          document.dispatchEvent(new CustomEvent('bundlekit:cart:added', { detail: { bundleId: bundle.id } }));
          if (opts.redirectToCart === false) {
            adding = false;
            selection = [];
            update();
          } else {
            window.location.href = ROOT_URL + 'cart';
          }
        })
        .catch(function (err) {
          adding = false;
          errorEl.textContent = err.message;
          errorEl.hidden = false;
          update();
        });
    }

    update();
  }

  window.BundleKitMixMatch = { render: render };

  /* ─── Product-page block ─── */

  function initBlock(root) {
    var productId = root.dataset.productId;
    var shop = root.dataset.shop;
    var proxyPath = root.dataset.proxyPath || '/apps/bundler';

    var url = proxyPath + '/api/widget-data' +
      '?shop=' + encodeURIComponent(shop) +
      '&productId=' + encodeURIComponent(productId) +
      '&widgetType=mix-match';

    fetchJson(url)
      .then(function (data) {
        var bundle = data.bundles && data.bundles.filter(function (b) { return !!b.mixMatch; })[0];
        if (!bundle) throw new Error('No mix & match bundle for this product');
        return render(root, bundle, {
          moneyFormat: root.dataset.moneyFormat,
          currencySymbol: root.dataset.currencySymbol,
          soldOutText: root.dataset.soldOutText,
          addItemText: root.dataset.addItemText,
          redirectToCart: root.dataset.redirectToCart !== 'false',
        });
      })
      .catch(function (err) {
        console.warn('[MixMatch]', err.message);
        root.classList.add('bdlrkit-mm--hidden');
      });
  }

  /* ─── One widget per product ───────────────── */

  // True when the same widget already shows this product on the page, so a block
  // added twice in the theme editor appears only once. One inside a hidden part
  // of the page (e.g. phone-only) doesn't count.
  function isDuplicate(root) {
    return Array.prototype.some.call(document.querySelectorAll('.bdlrkit-mm[data-product-id]'), function (other) {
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
    var roots = document.querySelectorAll('.bdlrkit-mm[data-product-id]');
    Array.prototype.forEach.call(roots, function (root) {
      if (!claim(root)) return;
      initBlock(root);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
  document.addEventListener('shopify:section:load', boot);
  document.addEventListener('shopify:block:select', boot);
})();
