/**
 * Bundler – Classic Bundle Widget
 * Renders a "buy these products together" card at the end of the product
 * page for any product that's part of a classic bundle, and adds every
 * bundle product to the cart in one click.
 */
(function () {
  'use strict';

  console.log('[ClassicBundle] Widget script loaded');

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

  // Item prices and fixed amounts / fixed prices in the bundle config are
  // saved in the shop's base currency; this rate converts them to the
  // buyer's currency. Base-currency storefronts have a rate of 1.
  function getCurrencyRate() {
    var rate = parseFloat(window.Shopify && window.Shopify.currency && window.Shopify.currency.rate);
    return rate > 0 ? rate : 1;
  }

  function calcTotal(items, discountType, discountValue) {
    var rate = getCurrencyRate();
    var subtotal = items.reduce(function (sum, i) {
      return sum + i.price * rate * (i.quantity || 0);
    }, 0);

    if (!discountValue) return { subtotal: subtotal, final: subtotal };

    var final = subtotal;
    if (discountType === 'PERCENTAGE') {
      final = subtotal * (1 - discountValue / 100);
    } else if (discountType === 'FIXED_AMOUNT') {
      final = subtotal - discountValue * rate;
    } else if (discountType === 'FIXED_PRICE') {
      final = discountValue * rate;
    }
    return { subtotal: subtotal, final: Math.max(0, final) };
  }

  function resolveTotalTemplate(template, original, discounted) {
    return template
      .replace(/\{\{original_price\}\}/g, original)
      .replace(/\{\{discounted_price\}\}/g, discounted)
      .replace(/\{original_price\}/g, original)
      .replace(/\{discounted_price\}/g, discounted);
  }

  function renderWidget(root, bundle, currencySymbol) {
    var cb = bundle.classicBundle;
    if (!cb || !cb.items || cb.items.length === 0) {
      console.warn('[ClassicBundle] No items found for bundle:', bundle.id);
      root.classList.add('bdlrkit-classic-bundle--hidden');
      return;
    }

    var totals = calcTotal(cb.items, cb.discountType, cb.discountValue);
    var ratio = totals.subtotal > 0 ? totals.final / totals.subtotal : 1;
    var hasSavings = totals.final < totals.subtotal - 0.005;

    var html = '<div class="bdlrkit-classic-bundle__title">' + bundle.title + '</div>';
    if (cb.description) {
      html += '<div class="bdlrkit-classic-bundle__description">' + cb.description + '</div>';
    }

    // Two or four products look best in pairs, the rest three in a row.
    var count = cb.items.length;
    var columns = count === 1 ? 1 : count === 2 || count === 4 ? 2 : 3;

    html += '<div class="bdlrkit-classic-bundle__items bdlrkit-classic-bundle__items--' + columns + '">';
    cb.items.forEach(function (item, idx) {
      var itemOriginal = item.price * getCurrencyRate() * item.quantity;
      var itemDiscounted = itemOriginal * ratio;
      var itemHasSavings = itemDiscounted < itemOriginal - 0.005;

      html += '<div class="bdlrkit-classic-bundle__item">';
      html += '  <div class="bdlrkit-classic-bundle__item-frame">';
      html += '  <div class="bdlrkit-classic-bundle__item-image">';
      if (item.image) {
        html += '<img src="' + item.image + '" alt="' + item.title + '">';
      }
      html += '  </div>';
      if (idx % columns > 0) {
        html += '<span class="bdlrkit-classic-bundle__plus" aria-hidden="true">+</span>';
      }
      html += '  </div>';
      html += '  <div class="bdlrkit-classic-bundle__item-title">' + (item.quantity > 1 ? item.quantity + ' × ' : '') + item.title + '</div>';
      html += '  <div class="bdlrkit-classic-bundle__item-price">';
      if (itemHasSavings) {
        html += '<span class="bdlrkit-classic-bundle__item-original">' + formatMoney(itemOriginal, currencySymbol) + '</span>';
      }
      html += '<span class="bdlrkit-classic-bundle__item-discounted">' + formatMoney(itemDiscounted, currencySymbol) + '</span>';
      html += '  </div>';
      html += '</div>';
    });
    html += '</div>';

    // var totalLine = hasSavings
    //   ? resolveTotalTemplate(cb.totalPriceTemplate, formatMoney(totals.subtotal, currencySymbol), formatMoney(totals.final, currencySymbol))
    //   : 'Total: ' + formatMoney(totals.final, currencySymbol);
    // html += '<div class="bdlrkit-classic-bundle__total">' + totalLine + '</div>';



    var totalLine = hasSavings
  ? 'Total: <span class="bdlrkit-classic-bundle__total-original">' + formatMoney(totals.subtotal, currencySymbol) + '</span> <span class="bdlrkit-classic-bundle__total-final">' + formatMoney(totals.final, currencySymbol) + '</span>'
  : 'Total: <span class="bdlrkit-classic-bundle__total-final">' + formatMoney(totals.final, currencySymbol) + '</span>';
html += '<div class="bdlrkit-classic-bundle__total">' + totalLine + '</div>';

    html += '<button type="button" class="bdlrkit-classic-bundle__cta">' + cb.ctaButtonText + '</button>';

    if (cb.textUnderCta) {
      html += '<div class="bdlrkit-classic-bundle__note">' + cb.textUnderCta + '</div>';
    }

    root.innerHTML = html;
    root.classList.add('bdlrkit-classic-bundle--loaded');

    var ctaBtn = root.querySelector('.bdlrkit-classic-bundle__cta');
    ctaBtn.addEventListener('click', function () {
      addBundleToCart(ctaBtn, bundle, cb);
    });
  }

  function addBundleToCart(ctaBtn, bundle, cb) {
    var itemsToAdd = cb.items.filter(function (item) {
      return !!item.variantId;
    });

    if (itemsToAdd.length === 0) {
      console.error('[ClassicBundle] No items have a variant ID; cannot add to cart.');
      return;
    }

    ctaBtn.disabled = true;
    var originalText = ctaBtn.textContent;
    ctaBtn.textContent = 'Adding…';

    var payload = {
      items: itemsToAdd.map(function (item) {
        return {
          id: item.variantId,
          quantity: item.quantity,
          properties: {
            '_bundler_classic_bundle_id': bundle.id,
            '_bundler_bundle_id': bundle.id,
          },
        };
      }),
    };

    console.log('[ClassicBundle] Adding to cart:', JSON.stringify(payload));

    fetch('/cart/add.js', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        console.log('[ClassicBundle] ✅ Bundle added to cart:', data);
        window.location.href = window.location.origin + '/cart';
      })
      .catch(function (err) {
        console.error('[ClassicBundle] ❌ Add to cart error:', err);
        ctaBtn.disabled = false;
        ctaBtn.textContent = originalText;
      });
  }

  /* ─── Fetch & Init ─────────────────────────── */

  function initWidget(root) {
    var productId = root.dataset.productId;
    var currency = root.dataset.currencySymbol || '$';
    if (root.dataset.moneyFormat) moneySample = root.dataset.moneyFormat;
    var shop = root.dataset.shop;
    var proxyPath = root.dataset.proxyPath || '/apps/bundler';
    var widgetType = root.dataset.widgetType || 'classic-bundle';

    var url = proxyPath + '/api/widget-data'
      + '?shop=' + encodeURIComponent(shop)
      + '&productId=' + encodeURIComponent(productId)
      + '&widgetType=' + encodeURIComponent(widgetType);

    fetch(url)
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var matchedBundle = data.bundles && data.bundles.find(function (b) {
          return b.bundleType === 'CLASSIC_BUNDLE';
        });
        if (matchedBundle) {
          renderWidget(root, matchedBundle, currency);
        } else {
          console.warn('[ClassicBundle] No classic bundle found for this product');
          root.classList.add('bdlrkit-classic-bundle--hidden');
        }
      })
      .catch(function (err) {
        console.error('[ClassicBundle] Widget load error:', err);
        root.classList.add('bdlrkit-classic-bundle--hidden');
      });
  }

  /* ─── Boot ─────────────────────────────────── */

  function boot() {
    var roots = document.querySelectorAll('.bdlrkit-classic-bundle');
    roots.forEach(function (root) {
      if (root.dataset.bundlerInit) return;
      root.dataset.bundlerInit = 'true';
      initWidget(root);
    });
  }

  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    boot();
  }
  document.addEventListener('shopify:section:load', boot);
  document.addEventListener('shopify:block:select', boot);
})();
