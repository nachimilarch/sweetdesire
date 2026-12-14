// Client-side cart kept in localStorage. Display prices come from window.CATALOG;
// the server recomputes every total at checkout.
(function () {
  var KEY = 'sd_cart';
  var catalog = window.CATALOG || {};
  // Adds the "Ref:" tag naming the ad or post that brought the visitor (empty for direct visits).
  function withRef(text) { return window.SD_REF ? text + '\n\n' + window.SD_REF : text; }

  function load() {
    try {
      var items = JSON.parse(localStorage.getItem(KEY) || '[]');
      return items.filter(function (i) { return catalog[i.slug] && catalog[i.slug].options[i.option]; });
    } catch (e) { return []; }
  }
  function save(items) {
    try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {}
    renderCount();
  }
  function inr(n) { return '₹' + Number(n).toLocaleString('en-IN'); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function add(slug, option, qty) {
    var items = load();
    var found = items.find(function (i) { return i.slug === slug && i.option === option; });
    if (found) found.qty = Math.min(50, found.qty + qty);
    else items.push({ slug: slug, option: option, qty: qty });
    save(items);
    renderDrawer();
    renderCartPage();
    bumpCount();
  }

  function bumpCount() {
    var el = document.querySelector('[data-cart-count]');
    if (!el || !el.animate) return;
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.6)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' });
  }

  // A copy of the product image arcs into the cart icon, then the drawer opens
  function flyToCart(from) {
    var img = from && from.querySelector('img');
    var target = document.querySelector('[data-cart-open]');
    var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!img || !target || calm || !img.animate) return 0;
    var a = img.getBoundingClientRect();
    var b = target.getBoundingClientRect();
    var ghost = img.cloneNode();
    ghost.className = 'fly';
    ghost.style.cssText = 'left:' + a.left + 'px;top:' + a.top + 'px;width:' + a.width + 'px;height:' + a.height + 'px';
    document.body.appendChild(ghost);
    var dx = b.left + b.width / 2 - a.left - a.width / 2;
    var dy = b.top + b.height / 2 - a.top - a.height / 2;
    ghost.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1, borderRadius: '12px' },
      { transform: 'translate(' + dx * 0.55 + 'px,' + (dy * 0.55 - 50) + 'px) scale(.45)', opacity: 1, borderRadius: '50%', offset: 0.6 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.06)', opacity: .4, borderRadius: '50%' },
    ], { duration: 720, easing: 'cubic-bezier(.5,0,.2,1)' });
    setTimeout(function () { ghost.remove(); }, 760);
    return 620;
  }

  // The item is in the cart straight away; the animation only decorates it
  function addAndShow(from, slug, option, qty) {
    add(slug, option, qty);
    setTimeout(openDrawer, flyToCart(from));
  }

  function openDrawer() {
    renderDrawer();
    document.body.classList.add('drawer-open');
    document.querySelector('[data-drawer]').setAttribute('aria-hidden', 'false');
  }
  function closeDrawer() {
    document.body.classList.remove('drawer-open');
    document.querySelector('[data-drawer]').setAttribute('aria-hidden', 'true');
  }

  function thumb(p) {
    return p.image ? '<img src="/images/products/' + p.image + '?v=2" alt="">' : '<div class="placeholder mini"><span class="script">SD</span></div>';
  }

  function renderDrawer() {
    var box = document.querySelector('[data-drawer-lines]');
    if (!box) return;
    var items = load();
    var t = totals(items);
    var left = t.ship.FREE_DELIVERY_ABOVE - t.subtotal;
    document.querySelector('[data-ship-text]').textContent = left > 0 ? 'Add ' + inr(left) + ' more for free delivery' : 'You have free delivery';
    document.querySelector('[data-ship-bar]').style.width = Math.min(100, t.subtotal / t.ship.FREE_DELIVERY_ABOVE * 100) + '%';
    document.querySelector('[data-drawer-subtotal]').textContent = inr(t.subtotal);
    document.querySelector('.drawer-foot').hidden = !items.length;
    if (!items.length) {
      box.innerHTML = '<div class="empty"><p class="script">Your cart is empty</p><a class="btn" href="/shop">Browse the collection</a></div>';
      return;
    }
    box.innerHTML = items.map(function (i, idx) {
      var p = catalog[i.slug], o = p.options[i.option];
      return '<div class="d-line"><a href="/product/' + i.slug + '" class="d-img">' + thumb(p) + '</a><div><a href="/product/' + i.slug + '"><strong>' + esc(p.name) + '</strong></a><span class="muted">' + o.label + '</span>' +
        '<div class="qty qty-sm"><button type="button" data-line-dec="' + idx + '" aria-label="Decrease">&minus;</button><input value="' + i.qty + '" readonly aria-label="Quantity"><button type="button" data-line-inc="' + idx + '" aria-label="Increase">+</button></div></div>' +
        '<div class="d-end"><strong>' + inr(o.price * i.qty) + '</strong><button type="button" class="link" data-line-remove="' + idx + '">Remove</button></div></div>';
    }).join('');
  }

  function totals(items) {
    var ship = window.SHIPPING || { FREE_DELIVERY_ABOVE: 999, DELIVERY_FEE: 60 };
    var subtotal = items.reduce(function (s, i) { return s + catalog[i.slug].options[i.option].price * i.qty; }, 0);
    var delivery = subtotal === 0 || subtotal >= ship.FREE_DELIVERY_ABOVE ? 0 : ship.DELIVERY_FEE;
    return { subtotal: subtotal, delivery: delivery, total: subtotal + delivery, ship: ship };
  }

  function renderCount() {
    var n = load().reduce(function (s, i) { return s + i.qty; }, 0);
    document.querySelectorAll('[data-cart-count]').forEach(function (el) {
      el.textContent = n;
      el.classList.toggle('has-items', n > 0);
    });
  }

  var toastTimer;
  function toast(msg) {
    var el = document.querySelector('[data-toast]');
    if (!el) return;
    el.innerHTML = esc(msg) + ' <a href="/cart">View cart</a>';
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 3200);
  }

  function fillSummary(t) {
    var set = function (sel, v) { document.querySelectorAll(sel).forEach(function (el) { el.textContent = v; }); };
    set('[data-sum-subtotal]', inr(t.subtotal));
    set('[data-sum-delivery]', t.delivery ? inr(t.delivery) : 'Free');
    set('[data-sum-total]', inr(t.total));
    set('[data-sum-note]', t.delivery ? 'Add ' + inr(t.ship.FREE_DELIVERY_ABOVE - t.subtotal) + ' more for free delivery.' : 'You have free delivery.');
  }

  function waCartText(items, t) {
    var lines = items.map(function (i) {
      var p = catalog[i.slug], o = p.options[i.option];
      return '- ' + p.name + ' (' + o.label + ') x ' + i.qty + ' = ' + inr(o.price * i.qty);
    });
    return 'Hello Sweet Desire, I would like to order:\n' + lines.join('\n') + '\nTotal: ' + inr(t.total);
  }

  function renderCartPage() {
    var root = document.querySelector('[data-cart-lines]');
    if (!root) return;
    var items = load();
    var summary = document.querySelector('[data-cart-summary]');
    if (!items.length) {
      root.innerHTML = '<div class="empty"><p class="script">Your cart is empty</p><p>Fresh batches are waiting for you.</p><a class="btn" href="/shop">Browse the collection</a></div>';
      summary.hidden = true;
      return;
    }
    summary.hidden = false;
    root.innerHTML = items.map(function (i, idx) {
      var p = catalog[i.slug], o = p.options[i.option];
      var img = thumb(p);
      return '<div class="line">' +
        '<a href="/product/' + i.slug + '" class="line-img">' + img + '</a>' +
        '<div class="line-info"><a href="/product/' + i.slug + '"><strong>' + esc(p.name) + '</strong></a><span class="muted">' + o.label + ' &middot; ' + inr(o.price) + '</span>' +
        '<div class="qty qty-sm"><button type="button" data-line-dec="' + idx + '" aria-label="Decrease">&minus;</button><input value="' + i.qty + '" readonly aria-label="Quantity"><button type="button" data-line-inc="' + idx + '" aria-label="Increase">+</button></div></div>' +
        '<div class="line-end"><strong>' + inr(o.price * i.qty) + '</strong><button type="button" class="link" data-line-remove="' + idx + '">Remove</button></div>' +
        '</div>';
    }).join('');
    var t = totals(items);
    fillSummary(t);
    var wa = document.querySelector('[data-cart-wa]');
    if (wa) wa.href = 'https://wa.me/' + (window.WA_PHONE || '917013490325') + '?text=' + encodeURIComponent(withRef(waCartText(items, t)));
  }

  function renderCheckout() {
    var form = document.querySelector('[data-checkout-form]');
    if (!form) return;
    var items = load();
    if (!items.length) {
      document.querySelector('[data-mini-lines]').innerHTML = '<p>Your cart is empty. <a href="/shop">Shop now</a></p>';
    } else {
      document.querySelector('[data-mini-lines]').innerHTML = items.map(function (i) {
        var p = catalog[i.slug], o = p.options[i.option];
        return '<div class="sum-row"><span>' + esc(p.name) + ' <span class="muted">(' + o.label + ') &times; ' + i.qty + '</span></span><span>' + inr(o.price * i.qty) + '</span></div>';
      }).join('') + '<hr>';
    }
    fillSummary(totals(items));
    form.querySelector('[data-cart-field]').value = JSON.stringify(items);
    form.addEventListener('submit', function (e) {
      if (!load().length) { e.preventDefault(); toast('Your cart is empty'); }
    });
  }

  function initProductPage() {
    var root = document.querySelector('[data-pdp]');
    if (!root) return;
    var slug = root.getAttribute('data-slug');
    var input = root.querySelector('[data-qty-input]');
    var wa = root.querySelector('[data-pdp-wa]');
    function selected() { return root.querySelector('input[name="weight"]:checked'); }
    function qty() { var q = parseInt(input.value, 10); return q >= 1 ? Math.min(q, 50) : 1; }
    function update() {
      var s = selected();
      root.querySelector('[data-pdp-price]').textContent = s.getAttribute('data-price');
      root.querySelector('[data-pdp-weight]').textContent = 'for ' + s.getAttribute('data-label');
      var barPrice = document.querySelector('[data-bar-price]');
      if (barPrice) barPrice.textContent = s.getAttribute('data-price') + ' \u00B7 ' + s.getAttribute('data-label');
      var url = new URL(wa.href);
      url.searchParams.set('text', withRef('Hello Sweet Desire, I would like to order ' + catalog[slug].name + ' (' + s.getAttribute('data-label') + ') x ' + qty() + '.'));
      wa.href = url.toString();
    }
    root.querySelectorAll('input[name="weight"]').forEach(function (r) { r.addEventListener('change', update); });
    root.querySelector('[data-qty-dec]').addEventListener('click', function () { input.value = Math.max(1, qty() - 1); update(); });
    root.querySelector('[data-qty-inc]').addEventListener('click', function () { input.value = Math.min(50, qty() + 1); update(); });
    input.addEventListener('change', function () { input.value = qty(); update(); });
    function buy() {
      addAndShow(document.querySelector('[data-zoom]'), slug, Number(selected().value), qty());
    }
    root.querySelector('[data-pdp-add]').addEventListener('click', buy);
    var barAdd = document.querySelector('[data-bar-add]');
    if (barAdd) barAdd.addEventListener('click', buy);
  }

  function initQuoteForm() {
    var form = document.querySelector('[data-quote-form]');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = new FormData(form);
      var lines = ['Hello Sweet Desire, I would like a quote.'];
      [['Name', 'name'], ['Company', 'company'], ['Occasion', 'occasion'], ['Quantity', 'qty'], ['Needed by', 'date'], ['Budget per box', 'budget'], ['Items', 'items']].forEach(function (pair) {
        var v = String(f.get(pair[1]) || '').trim();
        if (v) lines.push(pair[0] + ': ' + v);
      });
      if (window.sdTrackWa) window.sdTrackWa('gifting-quote');
      window.open('https://wa.me/' + form.getAttribute('data-phone') + '?text=' + encodeURIComponent(withRef(lines.join('\n'))), '_blank', 'noopener');
    });
  }

  document.addEventListener('click', function (e) {
    var addBtn = e.target.closest('[data-add-to-cart]');
    if (addBtn) {
      addAndShow(addBtn.closest('[data-card]'), addBtn.getAttribute('data-slug'), Number(addBtn.getAttribute('data-option')), 1);
      return;
    }
    var pill = e.target.closest('[data-pill]');
    if (pill) {
      var card = pill.closest('[data-card]');
      card.querySelectorAll('[data-pill]').forEach(function (b) { b.classList.toggle('on', b === pill); });
      card.querySelector('[data-card-price]').textContent = pill.getAttribute('data-price');
      card.querySelector('[data-add-to-cart]').setAttribute('data-option', pill.getAttribute('data-pill'));
      return;
    }
    if (e.target.closest('[data-drawer-close]')) { closeDrawer(); return; }
    var opener = e.target.closest('[data-cart-open]');
    if (opener && !document.querySelector('[data-cart-page]') && !document.querySelector('[data-checkout-form]')) {
      e.preventDefault();
      openDrawer();
      return;
    }
    var items, idx;
    if (e.target.closest('[data-line-inc]')) { idx = +e.target.closest('[data-line-inc]').getAttribute('data-line-inc'); items = load(); items[idx].qty = Math.min(50, items[idx].qty + 1); }
    else if (e.target.closest('[data-line-dec]')) { idx = +e.target.closest('[data-line-dec]').getAttribute('data-line-dec'); items = load(); items[idx].qty -= 1; if (items[idx].qty < 1) items.splice(idx, 1); }
    else if (e.target.closest('[data-line-remove]')) { idx = +e.target.closest('[data-line-remove]').getAttribute('data-line-remove'); items = load(); items.splice(idx, 1); }
    if (items) { save(items); renderCartPage(); renderDrawer(); }
    var toggle = e.target.closest('[data-nav-toggle]');
    if (toggle) {
      var open = document.body.classList.toggle('nav-open');
      toggle.setAttribute('aria-expanded', String(open));
    }
  });

  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });

  renderCount();
  renderDrawer();
  renderCartPage();
  renderCheckout();
  initProductPage();
  initQuoteForm();
})();
