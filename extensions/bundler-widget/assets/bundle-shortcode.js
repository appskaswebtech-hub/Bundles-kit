/**
 * Bundler – Bundle shortcode
 *
 * Loaded on every page by the "Bundle shortcode" app embed. Finds
 * [bundlekit id="..."] in the page text, replaces it with a quantity-break /
 * volume-discount widget for the bundle's products. With more than one product
 * the customer first picks one; that product is added to the cart.
 *
 * Fully self-contained: it uses its own class names (bdlrkit-sc*) so the
 * product-page widgets (bundler-widget.js / volume-widget.js), which query
 * .bdlrkit-bundler-qb* / .bdlrkit-bundler-vd* globally, never touch it.
 */
(function () {
  'use strict';

  // Loaded by both the app embed and the app block — run only once per page.
  if (window.__bundleKitShortcodeLoaded) return;
  window.__bundleKitShortcodeLoaded = true;

  var config = window.BundleKitShortcode || {};
  var DESIGN_MODE = !!(window.Shopify && window.Shopify.designMode);
  var PROXY_PATH = config.proxyPath || '/apps/bundler';
  var ROOT_URL = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || '/';
  var SHORTCODE_RE = /\[bundlekit\s+id\s*=\s*["'“”‘’]?([A-Za-z0-9-]+)["'“”‘’]?\s*\]/gi;
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1, TEMPLATE: 1, INPUT: 1, SELECT: 1, OPTION: 1 };

  /* ─── Helpers (money math mirrors bundler-widget.js / the discount function) ─── */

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

  function formatMoney(amount) {
    var value = parseFloat(amount);
    var formatted = formatLikeMoneySample(value, config.moneyFormat);
    return formatted !== null ? formatted : (config.currencySymbol || '$') + value.toFixed(2);
  }

  // Fixed amounts in the bundle config are in the shop's base currency.
  function getCurrencyRate() {
    var rate = parseFloat(window.Shopify && window.Shopify.currency && window.Shopify.currency.rate);
    return rate > 0 ? rate : 1;
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function calcPrice(basePrice, qty, discountType, discountValue) {
    var total = round2(basePrice * qty);
    if (!discountValue) return { final: total, original: null };

    var rate = getCurrencyRate();
    var final = total;
    if (discountType === 'PERCENTAGE') {
      final = total - round2(total * discountValue / 100);
    } else if (discountType === 'FIXED_AMOUNT') {
      final = total - round2(discountValue * rate);
    } else if (discountType === 'FIXED_PRICE') {
      var offPerItem = basePrice - discountValue * rate;
      final = offPerItem > 0 ? total - round2(offPerItem * qty) : total;
    }
    return { final: Math.max(0, round2(final)), original: total };
  }

  function template(str, qb) {
    if (!str) return '';
    var isPercent = qb.discountType === 'PERCENTAGE';
    var rate = getCurrencyRate();
    var value = isPercent || rate === 1 ? qb.discountValue : (qb.discountValue * rate).toFixed(2);
    return str
      .replace(/\{\{discount_value\}\}/g, value)
      .replace(/\{\{discount_unit\}\}/g, isPercent ? '%' : (config.currencySymbol || '$'))
      .replace(/\{\{(quantity|min_value)\}\}/g, qb.quantity)
      .replace(/\{\{max_quantity\}\}/g, qb.maxQuantity || '');
  }

  // Savings badge text. A "fixed price per item" value is what each item costs,
  // not what the customer saves, so show the real saving (none = no badge).
  function savingsText(qb, prices) {
    if (!(qb.discountValue > 0)) return '';
    if (qb.discountType !== 'FIXED_PRICE') return template(qb.savingsText, qb);
    var saved = (prices.original || 0) - prices.final;
    if (saved < 0.005) return '';
    var value = saved.toFixed(2).replace(/\.00$/, '');
    return template((qb.savingsText || '').replace(/\{\{discount_value\}\}/g, value), qb);
  }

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

  /* ─── Find shortcodes in the page ─── */

  function shouldSkip(node) {
    for (var el = node.parentNode; el && el !== document.body; el = el.parentNode) {
      if (SKIP_TAGS[el.tagName] || el.isContentEditable) return true;
      if (el.classList && el.classList.contains('bdlrkit-sc')) return true;
    }
    return false;
  }

  function createRoot(bundleId) {
    var root = document.createElement('div');
    root.className = 'bdlrkit-sc';
    root.setAttribute('data-bundlekit-id', bundleId);
    root.innerHTML =
      '<div class="bdlrkit-sc__loading">' +
      '<div class="bdlrkit-sc__skeleton-title"></div>' +
      '<div class="bdlrkit-sc__skeleton-row"></div>' +
      '<div class="bdlrkit-sc__skeleton-row"></div>' +
      '</div>';
    return root;
  }

  // Replaces every shortcode in a text node with a widget root. If the
  // shortcode is the only thing inside a <p>, the whole <p> is replaced so
  // no block-level <div> ends up inside a paragraph.
  function replaceInTextNode(textNode) {
    var text = textNode.nodeValue;
    SHORTCODE_RE.lastIndex = 0;
    var parent = textNode.parentNode;
    var match;
    var last = 0;
    var frag = document.createDocumentFragment();
    var roots = [];

    while ((match = SHORTCODE_RE.exec(text)) !== null) {
      if (match.index > last) frag.appendChild(document.createTextNode(text.slice(last, match.index)));
      var root = createRoot(match[1]);
      frag.appendChild(root);
      roots.push(root);
      last = match.index + match[0].length;
    }
    if (!roots.length) return roots;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));

    if (
      roots.length === 1 &&
      parent.tagName === 'P' &&
      parent.textContent.trim() === text.trim() &&
      text.trim().replace(SHORTCODE_RE, '') === ''
    ) {
      parent.parentNode.replaceChild(roots[0], parent);
    } else {
      parent.replaceChild(frag, textNode);
    }
    return roots;
  }

  // Theme editor only: explain why a block/shortcode shows nothing.
  function showEditorNotice(el, message) {
    var note = document.createElement('div');
    note.className = 'bdlrkit-sc__notice';
    note.textContent = message;
    el.appendChild(note);
  }

  // "Bundle shortcode widget" app blocks: the shortcode is pasted into a
  // block setting and rendered as data-bundlekit-shortcode.
  function scanBlocks(container) {
    var blocks = container.querySelectorAll('[data-bundlekit-shortcode]:not([data-bundlekit-init])');
    Array.prototype.forEach.call(blocks, function (block) {
      block.setAttribute('data-bundlekit-init', 'true');
      var value = (block.getAttribute('data-bundlekit-shortcode') || '').trim();
      SHORTCODE_RE.lastIndex = 0;
      var match = SHORTCODE_RE.exec(value);
      // Also accept the bare bundle id.
      var bundleId = match ? match[1] : (/^[A-Za-z0-9-]{8,}$/.test(value) ? value : null);
      if (!bundleId) {
        if (DESIGN_MODE) {
          showEditorNotice(block, value
            ? 'Bundle shortcode widget: this is not a valid shortcode. Copy it from the bundle page in the app.'
            : 'Bundle shortcode widget: paste your shortcode in the block settings.');
        }
        return;
      }
      var root = createRoot(bundleId);
      block.appendChild(root);
      initWidget(root);
    });
  }

  function scan(container) {
    container = container || document.body;
    if (!container) return;
    scanBlocks(container);
    if ((container.textContent || '').toLowerCase().indexOf('[bundlekit') === -1) return;

    var walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null, false);
    var nodes = [];
    var node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue.toLowerCase().indexOf('[bundlekit') !== -1 && !shouldSkip(node)) {
        nodes.push(node);
      }
    }

    nodes.forEach(function (textNode) {
      replaceInTextNode(textNode).forEach(initWidget);
    });
  }

  /* ─── Widget ─── */

  function fetchJson(url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  function initWidget(root) {
    var bundleId = root.getAttribute('data-bundlekit-id');

    fetchJson(PROXY_PATH + '/api/widget-shortcode?bundleId=' + encodeURIComponent(bundleId))
      .then(function (data) {
        // Mix & match bundles have no single product — mix-match.js renders the pool.
        if (data && data.bundle && data.bundle.mixMatch) {
          if (!window.BundleKitMixMatch) throw new Error('mix-match.js not loaded');
          var mount = document.createElement('div');
          return window.BundleKitMixMatch.render(mount, data.bundle, {
            moneyFormat: config.moneyFormat,
            currencySymbol: config.currencySymbol,
            soldOutText: config.soldOutText,
            redirectToCart: config.redirectToCart,
          }).then(function () {
            root.innerHTML = '';
            root.classList.add('bdlrkit-sc--loaded', 'bdlrkit-sc--mm');
            root.appendChild(mount);
          });
        }
        var listed = (data && (data.products || (data.product && [data.product]))) || [];
        if (!data || !data.bundle || !listed.length) {
          throw new Error('Bundle unavailable (' + ((data && data.reason) || 'unknown') + ')');
        }
        return loadProducts(listed).then(function (products) {
          if (!products.length) throw new Error('No products available');
          if (data.colors) applyColors(root, data.colors);
          // Start with a product that can be bought.
          var first = 0;
          while (first < products.length && !isAvailable(products[first])) first++;
          renderWidget(root, data.bundle, products, first < products.length ? first : 0, 0);
        });
      })
      .catch(function (err) {
        // Never leave the raw shortcode or an empty skeleton on the page.
        console.warn('[Bundler shortcode] Not rendered for', bundleId, '-', err.message);
        var parent = root.parentNode;
        if (parent) parent.removeChild(root);
        if (DESIGN_MODE && parent && parent.hasAttribute('data-bundlekit-shortcode')) {
          showEditorNotice(parent, 'Bundle shortcode widget: this bundle can\'t be shown. Check that it is active, ' +
            'its widget is shown, it has products, and your plan is Advanced.');
        }
      });
  }

  // Live data of the bundle's products. One that fails to load (deleted,
  // unpublished) is left out instead of breaking the widget.
  function loadProducts(listed) {
    return Promise.all(listed.map(function (item) {
      return fetchJson(ROOT_URL + 'products/' + encodeURIComponent(item.handle) + '.js')
        .catch(function (err) {
          console.warn('[Bundler shortcode] Skipping product', item.handle, '-', err.message);
          return null;
        });
    })).then(function (products) {
      return products.filter(function (p) { return p && p.variants && p.variants.length; });
    });
  }

  function isAvailable(product) {
    return product.variants.some(function (v) { return v.available; });
  }

  // Shopify CDN images accept a width param; ask for a sensible size.
  function sizedImage(src, width) {
    return src + (src.indexOf('?') === -1 ? '?' : '&') + 'width=' + width;
  }

  // One card per product; nothing to choose with a single product.
  function productCards(products, productIdx) {
    if (products.length < 2) return '';
    var out =
      '<fieldset class="bdlrkit-sc__products">' +
        '<legend class="bdlrkit-sc__picker-label">' + escapeHtml(config.chooseProductText || 'Choose a product') + '</legend>' +
        '<div class="bdlrkit-sc__cards">';
    products.forEach(function (p, idx) {
      var selected = idx === productIdx;
      var available = isAvailable(p);
      var first = p.variants.filter(function (v) { return v.available; })[0] || p.variants[0];
      out +=
        '<button type="button" class="bdlrkit-sc__card' +
          (selected ? ' bdlrkit-sc__card--selected' : '') +
          (available ? '' : ' bdlrkit-sc__card--soldout') + '"' +
          ' data-product-index="' + idx + '" aria-pressed="' + selected + '">' +
          '<span class="bdlrkit-sc__card-media">' +
            (p.featured_image ? '<img src="' + escapeHtml(sizedImage(p.featured_image, 240)) + '" alt="" loading="lazy">' : '') +
          '</span>' +
          '<span class="bdlrkit-sc__card-title">' + escapeHtml(p.title) + '</span>' +
          '<span class="bdlrkit-sc__card-price">' +
            escapeHtml(available ? formatMoney(first.price / 100) : (config.soldOutText || 'Sold out')) +
          '</span>' +
        '</button>';
    });
    return out + '</div></fieldset>';
  }

  // Draws the widget for one of the products; choosing another draws it again.
  function renderWidget(root, bundle, products, productIdx, selectedIdx) {
    var product = products[productIdx];
    var breaks = bundle.quantityBreaks || [];
    var variants = product.variants || [];
    if (!breaks.length || !variants.length) throw new Error('Nothing to render');

    var isVolume = bundle.bundleType === 'VOLUME_DISCOUNT';
    var available = variants.filter(function (v) { return v.available; });
    var variant = available[0] || variants[0];

    // Product options (Size, Color, ...) with their values, shown as pill
    // buttons like the theme's own variant picker. /products/<handle>.js
    // returns options as objects; very old payloads use plain names.
    function variantOptions(v) {
      return v.options || [v.option1, v.option2, v.option3].filter(function (o) { return o != null; });
    }
    var productOptions = (product.options || []).map(function (opt, oi) {
      var values = opt && opt.values;
      if (!values) {
        values = [];
        variants.forEach(function (v) {
          var val = variantOptions(v)[oi];
          if (val != null && values.indexOf(val) === -1) values.push(val);
        });
      }
      return { name: typeof opt === 'string' ? opt : opt.name, values: values };
    });
    var hasVariantPicker = variants.length > 1 && productOptions.length > 0;

    root.classList.add(isVolume ? 'bdlrkit-sc--vd' : 'bdlrkit-sc--qb');

    var productUrl = escapeHtml(ROOT_URL + 'products/' + product.handle);

    // "Featured product" style layout: media on the left, details on the right
    // (stacks on narrow containers — see bundle-shortcode.css).
    var html =
      '<div class="bdlrkit-sc__layout">' +
        '<div class="bdlrkit-sc__media">' +
          (product.featured_image
            ? '<a href="' + productUrl + '" tabindex="-1"><img class="bdlrkit-sc__image" alt="' + escapeHtml(product.title) + '" loading="lazy"></a>'
            : '') +
        '</div>' +
        '<div class="bdlrkit-sc__info">' +
          '<a class="bdlrkit-sc__product-title" href="' + productUrl + '">' + escapeHtml(product.title) + '</a>' +
          '<div class="bdlrkit-sc__unit-price">' +
            '<span class="bdlrkit-sc__unit-price-current"></span>' +
            '<s class="bdlrkit-sc__unit-price-compare"></s>' +
            '<span class="bdlrkit-sc__soldout-badge">' + escapeHtml(config.soldOutText || 'Sold out') + '</span>' +
          '</div>' +
          productCards(products, productIdx) +
          (hasVariantPicker ? '<div class="bdlrkit-sc__variant-picker"></div>' : '') +
          '<div class="bdlrkit-sc__title">' + escapeHtml(bundle.title) + '</div>' +
          '<div class="bdlrkit-sc__options" role="radiogroup"></div>' +
          '<button type="button" class="bdlrkit-sc__button"></button>' +
          '<div class="bdlrkit-sc__error" role="alert" hidden></div>' +
          '<a class="bdlrkit-sc__details" href="' + productUrl + '">' +
            escapeHtml(config.viewDetailsText || 'View full details') + ' &rarr;</a>' +
        '</div>' +
      '</div>';

    root.innerHTML = html;
    root.classList.add('bdlrkit-sc--loaded');

    var optionsEl = root.querySelector('.bdlrkit-sc__options');
    var button = root.querySelector('.bdlrkit-sc__button');
    var errorEl = root.querySelector('.bdlrkit-sc__error');
    var pickerEl = root.querySelector('.bdlrkit-sc__variant-picker');
    var imageEl = root.querySelector('.bdlrkit-sc__image');
    var priceEl = root.querySelector('.bdlrkit-sc__unit-price-current');
    var compareEl = root.querySelector('.bdlrkit-sc__unit-price-compare');
    var soldOutEl = root.querySelector('.bdlrkit-sc__soldout-badge');
    var cardsEl = root.querySelector('.bdlrkit-sc__cards');

    if (cardsEl) {
      cardsEl.addEventListener('click', function (e) {
        var card = e.target.closest('.bdlrkit-sc__card');
        if (!card) return;
        var idx = parseInt(card.getAttribute('data-product-index'), 10);
        if (idx === productIdx) return;
        var scrolled = cardsEl.scrollLeft;
        renderWidget(root, bundle, products, idx, selectedIdx);
        root.querySelector('.bdlrkit-sc__cards').scrollLeft = scrolled;
        root.querySelector('[data-product-index="' + idx + '"]').focus({ preventScroll: true });
      });
    }

    // Price of the selected break (same as the product-page widget syncing the
    // theme price), plus the current variant's sold-out badge and image.
    function renderProductInfo() {
      var qb = breaks[selectedIdx];
      var prices = calcPrice(variant.price / 100, qb.quantity, qb.discountType, qb.discountValue);
      priceEl.textContent = formatMoney(prices.final);
      // Strike through the pre-discount total; without a bundle discount fall
      // back to the variant's own compare-at price for the same quantity.
      var compare = prices.original;
      if (compare === null && variant.compare_at_price > variant.price) {
        compare = round2(variant.compare_at_price / 100 * qb.quantity);
      }
      var hasCompare = compare !== null && compare > prices.final;
      compareEl.textContent = hasCompare ? formatMoney(compare) : '';
      compareEl.hidden = !hasCompare;
      soldOutEl.hidden = !!variant.available;
      if (imageEl) {
        var src = (variant.featured_image && variant.featured_image.src) || product.featured_image;
        imageEl.src = sizedImage(src, 1000);
      }
    }

    function renderOptions() {
      renderProductInfo();
      var basePrice = variant.price / 100;
      var out = '';
      breaks.forEach(function (qb, idx) {
        var prices = calcPrice(basePrice, qb.quantity, qb.discountType, qb.discountValue);
        var savings = savingsText(qb, prices);
        var selected = idx === selectedIdx;
        out +=
          '<div class="bdlrkit-sc__option' + (selected ? ' bdlrkit-sc__option--selected' : '') + '"' +
          ' data-index="' + idx + '" role="radio" aria-checked="' + selected + '" tabindex="0">' +
            '<span class="bdlrkit-sc__radio"><span class="bdlrkit-sc__radio-inner"></span></span>' +
            '<span class="bdlrkit-sc__label">' + escapeHtml(template(qb.description, qb)) +
              (savings ? '<span class="bdlrkit-sc__badge">' + escapeHtml(savings) + '</span>' : '') +
            '</span>' +
            '<span class="bdlrkit-sc__prices">' +
              '<span class="bdlrkit-sc__price">' + escapeHtml(formatMoney(prices.final)) + '</span>' +
              (prices.original ? '<span class="bdlrkit-sc__original">' + escapeHtml(formatMoney(prices.original)) + '</span>' : '') +
            '</span>' +
          '</div>';
      });
      optionsEl.innerHTML = out;
      updateButton();
    }

    function updateButton() {
      button.disabled = !variant.available;
      button.textContent = variant.available
        ? (config.addToCartText || 'Add to cart')
        : (config.soldOutText || 'Sold out');
    }

    function selectIndex(idx) {
      if (isNaN(idx) || idx === selectedIdx) return;
      selectedIdx = idx;
      renderOptions();
      var el = optionsEl.querySelector('[data-index="' + idx + '"]');
      if (el) el.focus();
    }

    optionsEl.addEventListener('click', function (e) {
      var opt = e.target.closest('.bdlrkit-sc__option');
      if (opt) selectIndex(parseInt(opt.getAttribute('data-index'), 10));
    });
    optionsEl.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var opt = e.target.closest('.bdlrkit-sc__option');
      if (!opt) return;
      e.preventDefault();
      selectIndex(parseInt(opt.getAttribute('data-index'), 10));
    });

    // Variant whose options equal the current variant's, with option `oi` set
    // to `value` — undefined when that combination doesn't exist.
    function findVariant(oi, value) {
      var wanted = variantOptions(variant).slice();
      wanted[oi] = value;
      return variants.filter(function (v) {
        var opts = variantOptions(v);
        return wanted.every(function (val, i) { return opts[i] === val; });
      })[0];
    }

    // One pill group per option. A value whose combination with the other
    // selected values is missing or sold out stays clickable (like the theme)
    // but is shown crossed out.
    function renderVariantPicker() {
      if (!pickerEl) return;
      var current = variantOptions(variant);
      var out = '';
      productOptions.forEach(function (opt, oi) {
        out +=
          '<fieldset class="bdlrkit-sc__picker-group">' +
            '<legend class="bdlrkit-sc__picker-label">' + escapeHtml(opt.name) + '</legend>' +
            '<div class="bdlrkit-sc__pills">';
        opt.values.forEach(function (value) {
          var selected = current[oi] === value;
          var match = findVariant(oi, value);
          out +=
            '<button type="button" class="bdlrkit-sc__pill' +
              (selected ? ' bdlrkit-sc__pill--selected' : '') +
              (match && match.available ? '' : ' bdlrkit-sc__pill--unavailable') + '"' +
              ' data-option-index="' + oi + '" data-value="' + escapeHtml(value) + '"' +
              ' aria-pressed="' + selected + '">' + escapeHtml(value) + '</button>';
        });
        out += '</div></fieldset>';
      });
      pickerEl.innerHTML = out;
    }

    if (pickerEl) {
      pickerEl.addEventListener('click', function (e) {
        var pill = e.target.closest('.bdlrkit-sc__pill');
        if (!pill) return;
        var oi = parseInt(pill.getAttribute('data-option-index'), 10);
        var value = pill.getAttribute('data-value');
        if (variantOptions(variant)[oi] === value) return;

        // Exact combination first; otherwise the first (preferably available)
        // variant that has this value, so a click always switches something.
        var withValue = variants.filter(function (v) { return variantOptions(v)[oi] === value; });
        variant = findVariant(oi, value) ||
          withValue.filter(function (v) { return v.available; })[0] ||
          withValue[0] ||
          variant;

        renderVariantPicker();
        renderOptions();
        var again = pickerEl.querySelector('[data-option-index="' + oi + '"].bdlrkit-sc__pill--selected');
        if (again) again.focus();
      });
    }

    button.addEventListener('click', function () {
      var qb = breaks[selectedIdx];
      errorEl.hidden = true;
      button.disabled = true;
      button.classList.add('bdlrkit-sc__button--loading');

      // URL-encoded string body on purpose: the product-page widgets patch
      // window.fetch and rewrite JSON / FormData /cart/add bodies with their
      // own break ids. A non-JSON string body passes through them untouched.
      var body = [
        'id=' + encodeURIComponent(variant.id),
        'quantity=' + encodeURIComponent(qb.quantity),
        'properties%5B_bundler_break_id%5D=' + encodeURIComponent(qb.id),
        'properties%5B_bundler_bundle_id%5D=' + encodeURIComponent(bundle.id),
        'properties%5B_bundler_qty%5D=' + encodeURIComponent(String(qb.quantity)),
      ].join('&');

      fetch(ROOT_URL + 'cart/add.js', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'application/json',
        },
        body: body,
      })
        .then(function (res) {
          return res.json().then(function (json) {
            if (!res.ok) throw new Error(json.description || json.message || 'Could not add to cart');
            return json;
          });
        })
        .then(function () {
          if (config.redirectToCart === false) {
            button.classList.remove('bdlrkit-sc__button--loading');
            updateButton();
            document.dispatchEvent(new CustomEvent('bundlekit:cart:added', { detail: { bundleId: bundle.id } }));
          } else {
            window.location.href = ROOT_URL + 'cart';
          }
        })
        .catch(function (err) {
          errorEl.textContent = err.message;
          errorEl.hidden = false;
          button.classList.remove('bdlrkit-sc__button--loading');
          updateButton();
        });
    });

    renderVariantPicker();
    renderOptions();
  }

  /* ─── Boot ─── */

  function boot() { scan(document.body); }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  // Theme editor: sections are re-rendered in place.
  document.addEventListener('shopify:section:load', function (e) { scan(e.target); });
})();
