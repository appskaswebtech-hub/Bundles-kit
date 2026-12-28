/**
 * Bundler – Bundle Contents block
 * Renders the list of products included in a standalone bundle on its
 * product page, fetched from the app's own data (works on any theme).
 */
(function () {
  'use strict';

  // Every block on the page loads this file; run it once.
  if (window.__bundleKitContentsLoaded) return;
  window.__bundleKitContentsLoaded = true;

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  function renderContents(root, data) {
    var items = data.items || [];
    if (items.length === 0) {
      root.style.display = 'none';
      return;
    }

    var showImages = root.dataset.showImages === 'true';
    var heading = root.dataset.heading || 'This bundle includes';

    var html = '<div class="bdlrkit-bc__heading">' + escapeHtml(heading) + '</div>';
    html += '<ul class="bdlrkit-bc__list">';
    items.forEach(function (item) {
      html += '<li class="bdlrkit-bc__item">';
      if (showImages && item.image) {
        html += '<img class="bdlrkit-bc__image" src="' + escapeHtml(item.image) + '" alt="' + escapeHtml(item.title) + '" loading="lazy" width="40" height="40" />';
      }
      html += '<span class="bdlrkit-bc__title">' + escapeHtml(item.title);
      if (item.quantity > 1) {
        html += ' <span class="bdlrkit-bc__qty">× ' + item.quantity + '</span>';
      }
      html += '</span></li>';
    });
    html += '</ul>';

    root.innerHTML = html;
    root.classList.add('bdlrkit-bc--loaded');
  }

  function initBlock(root) {
    var productId = root.dataset.productId;
    var shop = root.dataset.shop;
    var proxyPath = root.dataset.proxyPath || '/apps/bundler';

    if (!productId || !shop) {
      root.style.display = 'none';
      return;
    }

    var url = proxyPath + '/api/bundle-components'
            + '?shop=' + encodeURIComponent(shop)
            + '&productId=' + encodeURIComponent(productId);

    fetch(url)
      .then(function (res) { return res.json(); })
      .then(function (data) { renderContents(root, data); })
      .catch(function (err) {
        console.error('[Bundler] Bundle contents load error:', err);
        root.style.display = 'none';
      });
  }

  /* ─── One widget per product ───────────────── */

  // True when the same widget already shows this product on the page, so a block
  // added twice in the theme editor appears only once. One inside a hidden part
  // of the page (e.g. phone-only) doesn't count.
  function isDuplicate(root) {
    return Array.prototype.some.call(document.querySelectorAll('.bdlrkit-bundle-contents'), function (other) {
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
    document.querySelectorAll('.bdlrkit-bundle-contents').forEach(function (root) {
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
