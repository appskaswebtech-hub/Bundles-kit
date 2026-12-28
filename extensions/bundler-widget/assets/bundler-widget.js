/**
 * Bundler – Quantity Breaks Widget (Debug version)
 */
(function () {
  'use strict';

  // Every block on the page loads this file; run it once.
  if (window.__bundleKitQuantityBreaksLoaded) return;
  window.__bundleKitQuantityBreaksLoaded = true;

  console.log('[Bundler] Widget script loaded');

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

  // Pulls the numeric price token out of theme-rendered price text, e.g.
  // "$629.95 USD" → "629.95", so it can later be swapped out in place.
  function extractAmountToken(text) {
    var match = text.match(/\d[\d.,]*\d|\d/);
    return match ? match[0] : null;
  }

  // Rebuilds `templateText` (a piece of price text the theme itself
  // rendered, e.g. "$629.95 USD") with its numeric portion replaced by
  // `amount` — preserving whatever currency symbol, currency code, and
  // spacing the theme uses, instead of assuming "$" + fixed(2) like
  // formatMoney() does for our own widget UI. Matches the template's own
  // decimal separator (. or ,) and whether it shows decimals at all.
  function formatAmountLikeTemplate(amount, templateText) {
    var token = extractAmountToken(templateText);
    if (!token) return null;

    // The decimal separator is whichever of . or , is immediately followed
    // by exactly two digits at the end of the token (e.g. "1.234,56" → ',').
    var decMatch = token.match(/[.,](\d{2})$/);

    var formatted;
    if (decMatch) {
      formatted = amount.toFixed(2);
      if (decMatch[0].charAt(0) === ',') formatted = formatted.replace('.', ',');
    } else {
      formatted = String(Math.round(amount));
    }

    return templateText.replace(token, formatted);
  }

  // Some themes nest an accessibility label inside the same element as the
  // price, e.g. <span class="h4 text-subdued">
  //   <span class="visually-hidden">Sale price</span>$749.95
  // </span>
  // That label is a separate child node — it's only "invisible" because of
  // its own CSS class, which el.textContent knows nothing about. Writing
  // el.textContent = "..." would delete that child entirely, along with the
  // class hiding it, leaving the label as plain visible text. Finding and
  // rewriting only the direct child text node that actually holds the price
  // digits avoids that: any sibling element nodes (like the hidden label)
  // are left completely untouched. For the common case of an element whose
  // only content already is one plain text node, this returns that same
  // node — identical behavior to before, so nothing regresses.
  function findPriceTextNode(el) {
    for (var i = 0; i < el.childNodes.length; i++) {
      var node = el.childNodes[i];
      if (node.nodeType === 3 && extractAmountToken(node.textContent)) {
        return node;
      }
    }
    return null;
  }

  // function calcPrice(basePrice, qty, discountType, discountValue) {
  //   var total = basePrice * qty;
  //   if (!discountValue || discountValue === 0) {
  //     return { final: total, original: null };
  //   }
  //   var final = total;
  //   if (discountType === 'PERCENTAGE') {
  //     final = total * (1 - discountValue / 100);
  //   } else if (discountType === 'FIXED_AMOUNT') {
  //     final = total - discountValue;
  //   } else if (discountType === 'FIXED_PRICE') {
  //     final = discountValue * qty;
  //   }
  //   return { final: Math.max(0, final), original: total };
  // }

  // Fixed amounts / fixed prices in the bundle config are saved in the
  // shop's base currency; this rate converts them to the buyer's currency.
  // Base-currency storefronts have a rate of 1, so nothing changes there.
  function getCurrencyRate() {
    var rate = parseFloat(window.Shopify && window.Shopify.currency && window.Shopify.currency.rate);
    return rate > 0 ? rate : 1;
  }

    function calcPrice(basePrice, qty, discountType, discountValue) {
    // Round to 2 decimals (same way Shopify rounds money)
    function round2(n) {
      return Math.round((n + Number.EPSILON) * 100) / 100;
    }

    var total = round2(basePrice * qty);
    if (!discountValue || discountValue === 0) {
      return { final: total, original: null };
    }

    // Must mirror the discount function (bundle-kit-discount) exactly, so
    // the price shown here is the price the cart charges.
    var rate = getCurrencyRate();
    var final = total;
    if (discountType === 'PERCENTAGE') {
      // Percentage of the whole tier total, rounded once
      // (e.g. 94.75 × 22% = 20.845 → 20.85 off → 73.90).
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
    if (el.closest('.bdlrkit-bundler-qb')) return false;
    // Never grab something sitting inside a hidden sale/compare block (e.g.
    // Horizon keeps a hidden .price__sale wrapper with its own
    // .price-item--regular span even when no sale is active) — only
    // currently-visible price elements should be updated.
    if (el.closest('.price__hidden, [hidden], .visually-hidden')) return false;
    var style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    // getComputedStyle(el).display only reflects the element's OWN display
    // value — it does not account for an ANCESTOR being display:none (CSS's
    // `display` isn't inherited), so a theme that hides its inactive
    // .price__regular/.price__sale block via a rule like
    // ".price--on-sale .price__regular { display: none }" would slip past
    // the check above. getClientRects() comes back empty whenever the
    // element isn't actually being rendered, for any reason, so it catches
    // that case too.
    if (el.getClientRects().length === 0) return false;
    return true;
  }



  // A "compare at" (original/struck-through) price is a near-universal
  // convention across Shopify themes — shown via an <s>/<del> tag or CSS
  // line-through — regardless of what class names the theme uses. Detecting
  // it this way (instead of a hardcoded class list) is what lets this work
  // on themes we've never specifically tested against.
  function isCompareAtElement(el) {
    if (el.tagName === 'S' || el.tagName === 'DEL' || el.tagName === 'COMPARE-AT-PRICE') return true;
    var style = window.getComputedStyle(el);
    return style.textDecorationLine === 'line-through' ||
      style.textDecoration.indexOf('line-through') !== -1;
  }

  // Scope price lookups to the product section the widget lives in, so we
  // never grab price markup from unrelated UI on the same page — related
  // product cards, upsell carousels, or a cart drawer can all render their
  // own ".price"-shaped elements.
  function getPriceSearchScope(root) {
    return root.closest('.shopify-section')
        || root.closest('.product, .product-form, .product__info-wrapper, [data-product], main')
        || document;
  }

  // Finds the theme's own price element(s) within `scope` and splits them
  // into two buckets: saleEls (the live, currently-displayed price) and
  // regularEls (the struck-through compare-at price, if the theme is
  // showing one).
  function findThemePriceElements(scope) {
    scope = scope || document;
    var selectors = [
       '.product-info__block-item .price-list--product .h4.text-subdued',
       '.product-info__block-item[data-block-id="price"] .price-list--product sale-price, .product-info__block-item[data-block-id="price"] .price-list--product compare-at-price',
      '.price__regular .price-item--regular',
      '.price__sale .price-item--regular, .price__sale .price-item--sale',
      '.price__regular .price',
      '.product__price .price-item',
      '.product-price',
      '[data-product-price],[data-compare-price]',
      '.price-item--regular, .price-item--sale',
      '.price',
    ];

    for (var i = 0; i < selectors.length; i++) {
      var els = Array.prototype.filter.call(
        scope.querySelectorAll(selectors[i]),
        isUsablePriceElement
      );
      if (els.length) {
        var saleEls = [];
        var regularEls = [];
        els.forEach(function (el) {
          var compareAt = isCompareAtElement(el);
          (compareAt ? regularEls : saleEls).push(el);
        });
        return { saleEls: saleEls, regularEls: regularEls };
      }
    }
    return { saleEls: [], regularEls: [] };
  }

  // Finds "you save $X" style elements (e.g. Impulse's data-save-price
  // span showing "Save $100.00"). Kept entirely separate from
  // findThemePriceElements()/isCompareAtElement(): a savings element isn't
  // a sale or compare-at price, it shows a computed difference, so it has
  // its own lookup here and its own update logic in selectOption() — this
  // does not change what findThemePriceElements() matches or how it
  // classifies sale vs. compare-at elements for any theme.
  function findSavingsElements(scope) {
    scope = scope || document;
    var selectors = [
      '[data-save-price]',
    ];
    for (var i = 0; i < selectors.length; i++) {
      var els = Array.prototype.filter.call(
        scope.querySelectorAll(selectors[i]),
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
    console.log('[Bundler] Rendering widget for bundle:', bundle.title, 'basePrice:', basePrice);

    var breaks = bundle.quantityBreaks;
    if (!breaks || breaks.length === 0) {
      console.warn('[Bundler] No quantity breaks found');
      root.classList.add('bdlrkit-bundler-qb--hidden');
      return;
    }

    console.log('[Bundler] Quantity breaks:', breaks.length);

    // Build HTML
    var html = '<div class="bdlrkit-bundler-qb__title">' + bundle.title + '</div>';
    html += '<div class="bdlrkit-bundler-qb__options">';

    breaks.forEach(function (qb, idx) {
      var prices  = calcPrice(basePrice, qb.quantity, qb.discountType, qb.discountValue);
      var savings = savingsText(qb, prices, currencySymbol);
      // Kept (hidden) for fixed prices: another variant may have a saving.
      var showBadge = savings || qb.discountType === 'FIXED_PRICE';
      var desc    = template(qb.description, qb, currencySymbol);
      var sel     = idx === 0 ? ' bdlrkit-bundler-qb__option--selected' : '';

      html += '<div class="bdlrkit-bundler-qb__option' + sel + '"'
            + ' data-index="' + idx + '"'
            + ' data-qty="' + qb.quantity + '"'
            + ' data-break-id="' + qb.id + '"'
            + ' data-bundle-id="' + bundle.id + '"'
            + ' role="radio"'
            + ' aria-checked="' + (idx === 0 ? 'true' : 'false') + '"'
            + ' tabindex="0">'
            + '  <span class="bdlrkit-bundler-qb__radio"><span class="bdlrkit-bundler-qb__radio-inner"></span></span>'
            + '  <span class="bdlrkit-bundler-qb__label">' + desc + '</span>'
            + '  <span class="bdlrkit-bundler-qb__prices">';

      if (showBadge) {
        html += '<span class="bdlrkit-bundler-qb__badge"' + (savings ? '' : ' style="display:none"') + '>' + savings + '</span>';
      }
      html += '<span class="bdlrkit-bundler-qb__price">' + formatMoney(prices.final, currencySymbol) + '</span>';
      if (prices.original) {
        html += '<span class="bdlrkit-bundler-qb__original">' + formatMoney(prices.original, currencySymbol) + '</span>';
      }
      html += '  </span></div>';
    });

    html += '</div>';
    root.innerHTML = html;
    root.classList.add('bdlrkit-bundler-qb--loaded');

    // ── Interaction ──
    var options = root.querySelectorAll('.bdlrkit-bundler-qb__option');
    var selectedQty = breaks[0]?.quantity || 1;
    var selectedBreakId = breaks[0]?.id || '';
    var selectedBundleId = bundle.id || '';
    console.log('[Bundler] Initial selectedQty:', selectedQty);

    // Themes like Dawn re-render the price block when the variant changes,
    // so the price elements found at render time can be replaced (or have
    // their text rewritten) later. Elements are therefore looked up fresh on
    // every click (see selectOption), and each element's original ("native")
    // text is remembered in data attributes on the element itself:
    //   data-bdlrkit-native-text  → the theme's own text for that element
    //   data-bdlrkit-last-written → the last text WE wrote into it
    // If the text found on an element isn't what we last wrote (or, before
    // any write, isn't the remembered native text), the theme changed it —
    // e.g. a variant switch — so the native text is re-captured. That native
    // text is used as the currency-format template and as the value to
    // restore when a no-discount break is picked.
    function readNativeText(el, node) {
      var current = node.textContent;
      var expected = el.dataset.bdlrkitLastWritten !== undefined
        ? el.dataset.bdlrkitLastWritten
        : el.dataset.bdlrkitNativeText;
      if (el.dataset.bdlrkitNativeText === undefined || current !== expected) {
        el.dataset.bdlrkitNativeText = current;
        delete el.dataset.bdlrkitLastWritten;
      }
      return el.dataset.bdlrkitNativeText;
    }

    // Writes into only the text node holding the price digits (see
    // findPriceTextNode), so a nested accessibility label next to it is
    // never disturbed.
    function writePriceText(el, node, text) {
      node.textContent = text;
      el.dataset.bdlrkitLastWritten = text;
    }

    // Applies `amount` to a price-like element using its own native text as
    // the format template; when `amount` is null, restores the native text.
    function syncThemeElement(el, amount) {
      var node = findPriceTextNode(el) || el;
      var nativeText = readNativeText(el, node);
      if (amount === null) {
        writePriceText(el, node, nativeText);
        return;
      }
      var text = formatAmountLikeTemplate(amount, nativeText);
      if (text !== null) writePriceText(el, node, text);
    }

    // The base price captured at render time belongs to the variant that was
    // selected then. After a variant change it is stale, so read the current
    // variant's price instead. If the variant hasn't changed, or its price
    // can't be read synchronously, keep using the render-time price.
    function getCurrentVariantId() {
      var idEl = document.querySelector(
        'input.product-variant-id, input[name="id"], select[name="id"], input[name="variant"]'
      );
      return idEl ? (idEl.value || idEl.getAttribute('value')) : null;
    }
    var renderVariantId = getCurrentVariantId();

    function getCurrentBasePrice() {
      if (getCurrentVariantId() === renderVariantId) return basePrice;
      var live = getSelectedVariantPrice();
      return (typeof live === 'number' && live > 0) ? live : basePrice;
    }

    // ── Quantity ──
    // Themes put the quantity field back to 1 by themselves: Dawn after every
    // cart update, Horizon-based themes when they redraw the section. The
    // field alone therefore can't be trusted. The quantity to add is the
    // selected option's, unless the customer changed the field themselves.
    var customerQty = null;
    // Stops endless back and forth with a theme that keeps changing the field,
    // e.g. because less stock is left than the option needs.
    var MAX_QTY_RESTORES = 10;
    var restoresLeft = MAX_QTY_RESTORES;

    function getQtyInputs() {
      var scope = root.closest('.shopify-section, product-info, section');
      var found = scope ? scope.querySelectorAll('input[name="quantity"]') : [];
      return Array.from(found.length ? found : document.querySelectorAll('input[name="quantity"]'));
    }

    function wantedQty() {
      return customerQty || selectedQty;
    }

    // The product form this widget belongs to (not a quick-add of another product).
    function getMainForm() {
      var withForm = getQtyInputs().filter(function (input) {
        return input.form && input.form.querySelector('[name="id"]');
      })[0];
      return withForm ? withForm.form : null;
    }

    function isMainVariant(variantId) {
      var form = getMainForm();
      var current = form ? form.querySelector('[name="id"]').value : getCurrentVariantId();
      return !!variantId && String(variantId) === String(current);
    }

    // Quantity to send for an add-to-cart request of the given variant.
    function resolveQty(variantId, requestedQty) {
      if (isMainVariant(variantId)) return wantedQty();
      return requestedQty || selectedQty;
    }

    function restoreQtyInputs() {
      if (restoresLeft <= 0) return;
      getQtyInputs().forEach(function (input) {
        // Never write into a field the customer is typing in.
        if (input === document.activeElement) return;
        if (parseInt(input.value, 10) === wantedQty()) return;
        restoresLeft--;
        input.value = wantedQty();
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }

    // The theme resets the field a moment after its own request finishes.
    function restoreQtySoon() {
      [0, 100, 400, 1000, 2000].forEach(function (delay) {
        setTimeout(restoreQtyInputs, delay);
      });
    }

    // Typing in the field. isTrusted is false for events sent by scripts.
    function onQtyTyped(e) {
      if (!e.isTrusted || !e.target || e.target.name !== 'quantity') return;
      if (getQtyInputs().indexOf(e.target) === -1) return;
      customerQty = parseInt(e.target.value, 10) || null;
    }
    document.addEventListener('input', onQtyTyped, true);
    document.addEventListener('change', onQtyTyped, true);

    // The theme's own + / − buttons: the value changes right after a click.
    window.addEventListener('click', function (e) {
      if (!e.isTrusted || !e.target.closest || root.contains(e.target)) return;
      var button = e.target.closest('button, a, [role="button"]');
      if (!button || button.type === 'submit') return;
      getQtyInputs().forEach(function (input) {
        var before = parseInt(input.value, 10);
        setTimeout(function () {
          var after = parseInt(input.value, 10);
          var step = parseInt(input.step, 10) || 1;
          if (after > 0 && Math.abs(after - before) === step) customerQty = after;
        }, 0);
      });
    }, true);

    // Put the right quantity back before the theme reads its form.
    window.addEventListener('submit', function (e) {
      if (e.target && e.target === getMainForm()) restoreQtyInputs();
    }, true);

    function selectOption(el) {
      customerQty = null;
      restoresLeft = MAX_QTY_RESTORES;

      // Deselect all
    
      options.forEach(function (o) {
        o.classList.remove('bdlrkit-bundler-qb__option--selected');
        o.setAttribute('aria-checked', 'false');
      });
      el.classList.add('bdlrkit-bundler-qb__option--selected');
      el.setAttribute('aria-checked', 'true');

      selectedQty = parseInt(el.dataset.qty, 10);
      selectedBreakId = el.dataset.breakId || '';
      selectedBundleId = el.dataset.bundleId || '';
      console.log('[Bundler] Option selected → qty:', selectedQty, 'breakId:', selectedBreakId, 'bundleId:', selectedBundleId);

      // Update ALL quantity inputs on the page
      var qtyInputs = document.querySelectorAll('input[name="quantity"]');
      console.log('[Bundler] Found quantity inputs:', qtyInputs.length);

      qtyInputs.forEach(function (qtyInput, i) {
        console.log('[Bundler] Updating input #' + i, 'from', qtyInput.value, 'to', selectedQty);
        qtyInput.value = selectedQty;
        qtyInput.setAttribute('value', selectedQty);
        qtyInput.dispatchEvent(new Event('input', { bubbles: true }));
        qtyInput.dispatchEvent(new Event('change', { bubbles: true }));
      });

      if (qtyInputs.length === 0) {
        console.warn('[Bundler] ⚠️ No quantity inputs found on page!');
      }

      // Sync the theme's own price display with the selected break
      var qb = breaks[parseInt(el.dataset.index, 10)];
      if (qb) {
        var prices = calcPrice(getCurrentBasePrice(), qb.quantity, qb.discountType, qb.discountValue);

        // Look the theme's price elements up fresh on every click — they may
        // have been replaced since render (e.g. by a variant change).
        var priceScope = getPriceSearchScope(root);
        var themePrices = findThemePriceElements(priceScope);
        var savingsEls = findSavingsElements(priceScope);

        themePrices.saleEls.forEach(function (priceEl) {
          syncThemeElement(priceEl, prices.final);
        });
        // The compare-at price shows the pre-discount total, but only when
        // this break actually applies a bundle discount. When it doesn't
        // (prices.original is null), restore the theme's real compare-at
        // price instead — otherwise it would stay stuck on whatever total a
        // previously-selected discounted break had left it showing.
        themePrices.regularEls.forEach(function (priceEl) {
          syncThemeElement(priceEl, prices.original || null);
        });

        // "You save $X" style elements (e.g. Impulse's data-save-price)
        // show the bundle discount's savings amount — only meaningful when
        // this break actually applies a bundle discount. When it doesn't,
        // restore the theme's own native savings text, same reasoning as
        // the compare-at price above.
        savingsEls.forEach(function (savingsEl) {
          syncThemeElement(savingsEl, prices.original ? prices.original - prices.final : null);
        });
      }
    }

    // Helper: add bundler properties to a cart body object
    // Different properties = Shopify creates SEPARATE cart lines
    //
    // The quantity comes from resolveQty(): a quantity the customer set
    // themselves is kept, a reset made by the theme is not. The discount
    // function matches the best break against the real line quantity
    // server-side, so any quantity here is handled correctly on its own.
    function injectBundlerProperties(body) {
      // Single item format: { id, quantity, properties }
      if (body.id || body.quantity !== undefined) {
        var actualQty = resolveQty(body.id, body.quantity);
        body.quantity = actualQty;
        if (!body.properties) body.properties = {};
        Object.assign(body.properties, {
          '_bundler_break_id': selectedBreakId,
          '_bundler_bundle_id': selectedBundleId,
          '_bundler_qty': String(actualQty)
        });
        console.log('[Bundler] Injected properties into single item, qty:', actualQty);
      }

      // Multi-item format: { items: [{ id, quantity, properties }] }
      if (Array.isArray(body.items)) {
        body.items.forEach(function (item) {
          var itemQty = resolveQty(item.id, item.quantity);
          item.quantity = itemQty;
          if (!item.properties) item.properties = {};
          Object.assign(item.properties, {
            '_bundler_break_id': selectedBreakId,
            '_bundler_bundle_id': selectedBundleId,
            '_bundler_qty': String(itemQty)
          });
        });
        console.log('[Bundler] Injected properties into items array');
      }

      return body;
    }

    // Intercept form submit to force correct quantity + add hidden fields
    var forms = document.querySelectorAll(
      'form[action*="/cart/add"], form.product-form, .product-form form, product-form form'
    );
    console.log('[Bundler] Found forms to intercept:', forms.length);

    forms.forEach(function (form, i) {
      console.log('[Bundler] Intercepting form #' + i, form.action || form.className);
      form.addEventListener('submit', function (e) {
        var idInput = form.querySelector('[name="id"]');
        var qtyInput = form.querySelector('input[name="quantity"]');
        var actualQty = resolveQty(idInput && idInput.value, qtyInput && parseInt(qtyInput.value, 10));
        console.log('[Bundler] Form submit intercepted! qty:', actualQty, 'breakId:', selectedBreakId);
        // Add hidden property fields for separate cart lines
        ensureHidden(form, 'properties[_bundler_break_id]', selectedBreakId);
        ensureHidden(form, 'properties[_bundler_bundle_id]', selectedBundleId);
        ensureHidden(form, 'properties[_bundler_qty]', String(actualQty));
      }, true);
    });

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

    // Intercept fetch calls to /cart/add.js — override qty + inject properties
    var originalFetch = window.fetch;
    window.fetch = function (url, opts) {
      var isMainAdd = false;
      if (typeof url === 'string' && url.includes('/cart/add')) {
        console.log('[Bundler] 🔥 Fetch intercepted:', url);
        console.log('[Bundler] Current selectedQty:', selectedQty, 'breakId:', selectedBreakId);
        try {
          if (opts && opts.body) {
            if (typeof opts.body === 'string') {
              var body = JSON.parse(opts.body);
              console.log('[Bundler] Original fetch body:', JSON.stringify(body));
              isMainAdd = [body].concat(body.items || []).some(function (item) { return isMainVariant(item.id); });
              body = injectBundlerProperties(body);
              opts.body = JSON.stringify(body);
              console.log('[Bundler] Modified fetch body:', opts.body);
            } else if (opts.body instanceof FormData) {
              isMainAdd = isMainVariant(opts.body.get('id'));
              var actualQty = resolveQty(opts.body.get('id'), parseInt(opts.body.get('quantity'), 10));
              console.log('[Bundler] FormData body, setting properties for qty:', actualQty);
              opts.body.set('quantity', actualQty);
              opts.body.set('properties[_bundler_break_id]', selectedBreakId);
              opts.body.set('properties[_bundler_bundle_id]', selectedBundleId);
              opts.body.set('properties[_bundler_qty]', String(actualQty));
            }
          }
        } catch (e) {
          console.error('[Bundler] Fetch intercept error:', e);
        }
      }
      var request = originalFetch.call(this, url, opts);
      request.then(function (res) {
        // Added: the next click adds the selected option again.
        if (isMainAdd && res.ok) {
          customerQty = null;
          restoresLeft = MAX_QTY_RESTORES;
        }
        restoreQtySoon();
      }, function () {});
      return request;
    };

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
        this.addEventListener('load', restoreQtySoon);
        try {
          if (typeof body === 'string') {
            var parsed = JSON.parse(body);
            console.log('[Bundler] Original XHR body:', JSON.stringify(parsed));
            parsed = injectBundlerProperties(parsed);
            body = JSON.stringify(parsed);
            console.log('[Bundler] Modified XHR body:', body);
          }
        } catch (e) {
          console.error('[Bundler] XHR intercept error:', e);
        }
      }
      return originalXHRSend.call(this, body);
    };

    // Click handler
    options.forEach(function (opt) {
      opt.addEventListener('click', function () {
        selectOption(this);
      });
      opt.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectOption(this);
        }
      });
    });

    // Auto-select first option
    if (options.length > 0) {
      selectOption(options[0]);
    }

    console.log('[Bundler] ✅ Widget rendered successfully');
  }

  /* ─── Fetch & Init ─────────────────────────── */

  // The server decides: only the Advanced plan can hide it.
  function addBranding(root) {
    var el = document.createElement('div');
    el.className = 'bdlrkit-bundler-qb__branding';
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
    var widgetType = root.dataset.widgetType || 'bundler-widget';

    console.log('[Bundler] Init widget:', { productId: productId, rawPrice: rawPrice, shop: shop, proxyPath: proxyPath });

    var basePrice = parseFloat(rawPrice);
    if (isNaN(basePrice) || basePrice <= 0) {
      basePrice = parseFloat(rawPrice) / 100;
    }
    if (isNaN(basePrice) || basePrice <= 0) {
      console.error('[Bundler] Invalid base price:', rawPrice);
      root.classList.add('bdlrkit-bundler-qb--hidden');
      return;
    }

    console.log('[Bundler] Base price:', basePrice);

    var url = proxyPath + '/api/widget-data'
            + '?shop=' + encodeURIComponent(shop)
            + '&productId=' + encodeURIComponent(productId)
            + '&widgetType=' + encodeURIComponent(widgetType);

    console.log('[Bundler] Fetching:', url);

    fetch(url)
      .then(function (res) {
        console.log('[Bundler] API response status:', res.status);
        return res.json();
      })
      .then(function (data) {
        console.log('[Bundler] API data:', JSON.stringify(data).substring(0, 200));
        // ✅ Yeh add karo
    if (data.colors) {
      applyColors(root, data.colors);
    }
        // if (data.bundles && data.bundles.length > 0) {
        //   renderWidget(root, data.bundles[0], basePrice, currency);
        // } 
  var matchedBundle = data.bundles && data.bundles.find(function(b) {
    return b.bundleType === "QUANTITY_BREAKS";
  });
  if (matchedBundle) {
    renderWidget(root, matchedBundle, basePrice, currency);
    if (data.showBranding) addBranding(root);
  } else {
    console.warn('[Bundler] No quantity-break bundle found for this product');
    root.classList.add('bdlrkit-bundler-qb--hidden');
  }
      })
      .catch(function (err) {
        console.error('[Bundler] Widget load error:', err);
        root.classList.add('bdlrkit-bundler-qb--hidden');
      });
  }

  /* ─── Boot ─────────────────────────────────── */

  /* ─── One widget per product ───────────────── */

  // True when the same widget already shows this product on the page, so a block
  // added twice in the theme editor appears only once. One inside a hidden part
  // of the page (e.g. phone-only) doesn't count.
  function isDuplicate(root) {
    return Array.prototype.some.call(document.querySelectorAll('.bdlrkit-bundler-qb'), function (other) {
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
    var roots = document.querySelectorAll('.bdlrkit-bundler-qb');
    console.log('[Bundler] Boot — found widget roots:', roots.length);
    // console.log('[Bundler] Boot — found widget roots:', roots);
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


// Price update function for widgets Start

var bundlerDataCache = null;

// ── Step 1 — Fetching bundle data from API─────
function fetchBundlerData() {
  var root = document.querySelector('.bdlrkit-bundler-qb');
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
          return b.bundleType === "QUANTITY_BREAKS";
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
      .then(res => res.json())
      .then(product => {
        var matched = product.variants.find(v => v.id === currentVariantId);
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
 
  var bundlerOptions = document.querySelectorAll('.bdlrkit-bundler-qb__option');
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
      var symbol = bundlerCurrencySymbol('.bdlrkit-bundler-qb');

      // Original (strikethrough) price
      option.querySelectorAll('.bdlrkit-bundler-qb__original').forEach(function (el) {
        if (prices.original) {
          el.innerText      = formatMoney(prices.original, symbol);
          el.style.display  = '';
        } else {
          el.style.display  = 'none';
        }
      });

      // Final discounted price
      var finalEl = option.querySelector('.bdlrkit-bundler-qb__price');
      if (finalEl) {
        finalEl.innerText = formatMoney(prices.final, symbol);
      }

      // The saving of a fixed price depends on the variant's own price
      var badgeEl = option.querySelector('.bdlrkit-bundler-qb__badge');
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

// Variant id we last refreshed the widget for, and the element it was read
// from. Shared by the MutationObserver below and the change-event listener
// further down, so a variant change picked up by both only refreshes once.
var lastSeenVariantId = null;
var watchedVariantEl  = null;

function readVariantId(el) {
  return el ? (el.value || el.getAttribute('value')) : null;
}

// Some themes (e.g. Impulse) change the variant by setting the select/input
// .value PROPERTY, which never changes the `value` ATTRIBUTE — so the
// MutationObserver below doesn't fire for them. This is the second trigger:
// it refreshes the widget prices only if the variant id really changed.
function refreshIfVariantChanged() {
  var el = (watchedVariantEl && document.contains(watchedVariantEl))
    ? watchedVariantEl
    : getVariantIdElement();
  var id = readVariantId(el);
  if (!id || id === lastSeenVariantId) return false;

  lastSeenVariantId = id;
  console.log('[Bundler] ✅ Variant ID changed to:', id, '(detected via change event)');
  bundlerDataCache = null;
  updateBundlerPrices();
  return true;
}

// ── Step 5 —watching  Variant ID change──────
function watchVariantChange() {
  var variantIdEl = getVariantIdElement();
  if (!variantIdEl) {
    console.warn('[Bundler] Cannot watch — variant input not found');
    return;
  }

  watchedVariantEl  = variantIdEl;
  lastSeenVariantId = readVariantId(variantIdEl);

  var observer = new MutationObserver(function (mutations) {
    mutations.forEach(function (mutation) {
      if (mutation.attributeName === 'value') {
        var newId = variantIdEl.getAttribute('value');
        console.log('[Bundler] ✅ Variant ID changed to:', newId);
        lastSeenVariantId = readVariantId(variantIdEl);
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

// Second variant-change trigger (see refreshIfVariantChanged). Variant
// pickers fire `change` on their radios/selects, and that event bubbles up
// here. The theme may update its variant id a moment AFTER the event, so
// check straight away and then retry every 100ms (up to ~1s) until the id
// changes. If the id never changed (e.g. an unrelated radio/select), this
// does nothing.
document.addEventListener('change', function (e) {
  var target = e.target;
  if (!target || !target.matches || !target.matches('input[type="radio"], select')) return;

  var attempts = 0;
  (function check() {
    if (refreshIfVariantChanged()) return;
    if (++attempts < 10) setTimeout(check, 100);
  })();
});

// ═══════════════════════════════════════════════
// Price update function for widgets End

function applyColors(root, colors) {
  root.style.setProperty('--bundler-primary',     colors.primary_color        || '#5c6ac4');
  root.style.setProperty('--bundler-selected-bg', colors.selected_bg          || '#f0f4ff');
  root.style.setProperty('--bundler-badge-bg',    colors.badge_bg             || '#5b2ed8e0');
  root.style.setProperty('--bundler-badge-text',  colors.badge_text           || '#ffffff');
  root.style.setProperty('--bundler-text',        colors.text_color           || '#333333');
  root.style.setProperty('--bundler-border',      colors.border_color         || '#e0e0e0');
  root.style.setProperty('--bundler-original',    colors.original_price_color || '#999999');
  root.style.marginTop    = (colors.margin_top    || 16) + 'px';
  root.style.marginBottom = (colors.margin_bottom || 16) + 'px';
}

})();
