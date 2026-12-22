/**
 * Bundler – Bundle Contents block
 * Renders the list of products included in a standalone bundle on its
 * product page, fetched from the app's own data (works on any theme).
 */
(function () {
  'use strict';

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

  function boot() {
    document.querySelectorAll('.bdlrkit-bundle-contents').forEach(function (root) {
      if (root.dataset.bundlerInit) return;
      root.dataset.bundlerInit = 'true';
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
