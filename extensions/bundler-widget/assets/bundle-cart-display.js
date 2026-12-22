/**
 * Bundler – Bundle cart display
 *
 * Loaded by the "Bundle cart display" app embed. Mix & match bundles shown as
 * one bundle line are merged by the cart transform; themes like Dawn show only
 * that line in the cart because they don't render `item.item_components`.
 * This lists the bundle's items under the line in the cart page and drawer.
 *
 * Bundle data comes from the embed's JSON (#bdlrkit-cart-bundles). Themes
 * re-render cart rows over AJAX when the cart changes, so the JSON is then
 * re-read from a fresh /cart page and the lists are put back.
 */
(function () {
  'use strict';

  if (window.__bundleKitCartDisplayLoaded) return;
  window.__bundleKitCartDisplayLoaded = true;

  var settings = window.BundleKitCartDisplay || {};
  var ROOT_URL = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || '/';
  var DATA_ID = 'bdlrkit-cart-bundles';
  var MARK = 'data-bdlrkit-components';

  var items = readData(document);
  // Remember open/closed per bundle line while the theme re-renders rows.
  var openState = {};

  function readData(doc) {
    var el = doc.getElementById(DATA_ID);
    if (!el) return [];
    try {
      return JSON.parse(el.textContent).items || [];
    } catch (e) {
      return [];
    }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function label(text, count) {
    return String(text).replace(/\[count\]/g, count);
  }

  function sameUrl(href, url) {
    if (!href || !url) return false;
    try {
      var a = new URL(href, location.origin);
      var b = new URL(url, location.origin);
      return a.pathname === b.pathname && a.search === b.search;
    } catch (e) {
      return false;
    }
  }

  function rowHasLink(row, url) {
    var links = row.querySelectorAll('a[href]');
    for (var i = 0; i < links.length; i++) {
      if (sameUrl(links[i].getAttribute('href'), url)) return true;
    }
    return false;
  }

  // Cart rows (cart page + drawer) for a bundle line. Dawn-family themes id
  // rows by position; other themes are found through the line's product link.
  function findRows(item, nthOfUrl) {
    var rows = [];
    ['CartItem-' + item.index, 'CartDrawer-Item-' + item.index].forEach(function (id) {
      var row = document.getElementById(id);
      if (row && rowHasLink(row, item.url)) rows.push(row);
    });
    if (rows.length) return rows;

    // Fallback: rows linking to the bundle line's URL, in cart order.
    var seen = [];
    document.querySelectorAll('a[href]').forEach(function (a) {
      if (!sameUrl(a.getAttribute('href'), item.url)) return;
      var row = a.closest('tr, li, .cart-item, [class*="cart-item"], [class*="CartItem"], [class*="line-item"]');
      if (row && seen.indexOf(row) === -1) seen.push(row);
    });
    // Two identical bundles share a URL — pick by occurrence.
    var row = seen[nthOfUrl] || null;
    return row ? [row] : [];
  }

  // Where in a row the list goes: under the product details.
  function detailsOf(row) {
    return row.querySelector('.cart-item__details, .cart-drawer__item-details, [class*="item__details"], [class*="item-details"]') ||
      row.querySelector('td:nth-child(2)') ||
      row;
  }

  function render(item) {
    var count = item.components.length;
    var key = item.key;
    var open = key in openState ? openState[key] : settings.startOpen !== false;

    var list = item.components.map(function (c) {
      var img = settings.showImages !== false && c.image
        ? '<img class="bdlrkit-cart-components__image" src="' + escapeHtml(c.image) + '" alt="" loading="lazy" width="40" height="40">'
        : '';
      return '<li class="bdlrkit-cart-components__item">' + img +
        '<span><a class="bdlrkit-cart-components__title" href="' + escapeHtml(c.url) + '">' +
        escapeHtml(c.quantity) + ' &times; ' + escapeHtml(c.title) + '</a>' +
        (c.variant ? '<span class="bdlrkit-cart-components__variant">' + escapeHtml(c.variant) + '</span>' : '') +
        '</span></li>';
    }).join('');

    var wrap = document.createElement('div');
    wrap.className = 'bdlrkit-cart-components' + (open ? ' bdlrkit-cart-components--open' : '');
    wrap.setAttribute(MARK, key);
    wrap.innerHTML =
      '<button type="button" class="bdlrkit-cart-components__toggle" aria-expanded="' + open + '">' +
      escapeHtml(label(open ? settings.hideText || 'Hide [count] items' : settings.showText || 'Show [count] items', count)) +
      '</button>' +
      '<ul class="bdlrkit-cart-components__list">' + list + '</ul>';

    wrap.querySelector('button').addEventListener('click', function (e) {
      e.preventDefault();
      var nowOpen = !wrap.classList.contains('bdlrkit-cart-components--open');
      openState[key] = nowOpen;
      wrap.classList.toggle('bdlrkit-cart-components--open', nowOpen);
      this.setAttribute('aria-expanded', String(nowOpen));
      this.textContent = label(nowOpen ? settings.hideText || 'Hide [count] items' : settings.showText || 'Show [count] items', count);
    });
    return wrap;
  }

  var applying = false;
  function apply() {
    applying = true;
    try {
      // Drop lists whose bundle line is gone or changed.
      document.querySelectorAll('[' + MARK + ']').forEach(function (el) {
        var key = el.getAttribute(MARK);
        if (!items.some(function (i) { return i.key === key; })) el.remove();
      });

      var urlCounts = {};
      items.forEach(function (item) {
        if (!item.components || !item.components.length) return;
        var nth = urlCounts[item.url] || 0;
        urlCounts[item.url] = nth + 1;

        findRows(item, nth).forEach(function (row) {
          var existing = row.querySelector('[' + MARK + ']');
          if (existing && existing.getAttribute(MARK) === item.key) return;
          if (existing) existing.remove();
          detailsOf(row).appendChild(render(item));
        });
      });
    } finally {
      applying = false;
    }
  }

  // After the theme re-renders the cart, the embed JSON on this page is stale
  // — read the current cart's bundle data from a fresh /cart page.
  var refreshTimer = null;
  var refreshing = false;
  function refresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      if (refreshing) return;
      refreshing = true;
      fetch(ROOT_URL + 'cart', { credentials: 'same-origin', headers: { Accept: 'text/html' } })
        .then(function (res) { return res.ok ? res.text() : Promise.reject(new Error('HTTP ' + res.status)); })
        .then(function (html) {
          items = readData(new DOMParser().parseFromString(html, 'text/html'));
          apply();
        })
        .catch(function (err) { console.warn('[BundleKit] Cart bundle refresh failed:', err.message); })
        .then(function () { refreshing = false; });
    }, 300);
  }

  // Cart changes made over AJAX (theme quantity buttons, remove, drawer).
  var originalFetch = window.fetch;
  window.fetch = function (input) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var result = originalFetch.apply(this, arguments);
    if (/\/cart\/(add|change|update|clear)/.test(url)) {
      result.then(refresh, function () {});
    }
    return result;
  };

  function boot() {
    apply();
    // Rows re-rendered by the theme lose our list — put it back (at most
    // once per frame, however many mutations the theme makes).
    var scheduled = false;
    var observer = new MutationObserver(function () {
      if (applying || scheduled) return;
      scheduled = true;
      requestAnimationFrame(function () {
        scheduled = false;
        apply();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
