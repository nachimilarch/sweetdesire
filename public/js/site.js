// Motion and page behaviour. Everything here is progressive: the site works without it,
// and prefers-reduced-motion switches the decorative parts off.
(function () {
  // Logs each WhatsApp tap (with the page and product) so leads can be counted by source.
  // sendBeacon survives the page switching to WhatsApp; it never delays the tap.
  window.sdTrackWa = function (item) {
    var body = new URLSearchParams({ page: location.pathname, item: item || '' });
    try { if (!(navigator.sendBeacon && navigator.sendBeacon('/t/wa', body))) fetch('/t/wa', { method: 'POST', body: body, keepalive: true }); } catch (e) {}
    try { if (window.fbq) fbq('track', 'Contact'); if (window.gtag) gtag('event', 'generate_lead', { method: 'whatsapp' }); } catch (e) {}
  };
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="https://wa.me/"]');
    if (!a || a.getAttribute('href').indexOf('/' + window.WA_PHONE) === -1) return;
    var pdp = document.querySelector('[data-pdp]');
    window.sdTrackWa(a.getAttribute('data-wa-item') || (pdp ? pdp.getAttribute('data-slug') : ''));
  }, true);
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia('(pointer: fine)').matches;
  var root = document.documentElement;

  // Intro curtain, first visit of the session only
  if (root.classList.contains('intro')) {
    var endIntro = function () {
      root.classList.remove('intro');
      try { sessionStorage.setItem('sd_seen', '1'); } catch (e) {}
    };
    setTimeout(endIntro, reduced ? 0 : 1250);
  }

  // Scroll reveals
  var reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reduced) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('in'); });
  }

  // Scroll-driven: progress bar, header state, hero parallax
  var bar = document.querySelector('[data-scroll-progress]');
  var header = document.querySelector('[data-header]');
  var stage = document.querySelector('[data-stage]');
  var ticking = false;
  function onScroll() {
    var y = window.scrollY;
    var max = document.documentElement.scrollHeight - window.innerHeight;
    if (bar) bar.style.transform = 'scaleX(' + (max > 0 ? y / max : 0) + ')';
    if (header) header.classList.toggle('scrolled', y > 40);
    if (stage && !reduced) stage.style.setProperty('--sy', Math.min(y, 900) + 'px');
    ticking = false;
  }
  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
  }, { passive: true });
  onScroll();

  // Hero: pointer parallax on layered cut-outs
  if (stage && fine && !reduced) {
    var layers = stage.querySelectorAll('[data-depth]');
    var tx = 0, ty = 0, cx = 0, cy = 0, moving = false;
    function frame() {
      cx += (tx - cx) * 0.07;
      cy += (ty - cy) * 0.07;
      layers.forEach(function (l) {
        var d = Number(l.getAttribute('data-depth'));
        l.style.setProperty('--px', (cx * d).toFixed(2) + 'px');
        l.style.setProperty('--py', (cy * d).toFixed(2) + 'px');
      });
      if (Math.abs(tx - cx) + Math.abs(ty - cy) > 0.001) requestAnimationFrame(frame);
      else moving = false;
    }
    document.querySelector('[data-hero]').addEventListener('pointermove', function (e) {
      tx = e.clientX / window.innerWidth - 0.5;
      ty = e.clientY / window.innerHeight - 0.5;
      if (!moving) { moving = true; requestAnimationFrame(frame); }
    });
  }

  // Hero: drifting gold dust
  var dust = document.querySelector('[data-dust]');
  if (dust && !reduced) {
    var ctx = dust.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w, h, motes = [], visible = true;
    function size() {
      w = dust.clientWidth; h = dust.clientHeight;
      dust.width = w * dpr; dust.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function mote(any) {
      return { x: Math.random() * w, y: any ? Math.random() * h : h + 10, r: Math.random() * 1.8 + 0.4, v: Math.random() * 0.35 + 0.12, s: Math.random() * 6.28, a: Math.random() * 0.5 + 0.25 };
    }
    size();
    for (var i = 0; i < Math.min(90, w / 12); i++) motes.push(mote(true));
    window.addEventListener('resize', size);
    new IntersectionObserver(function (e) {
      visible = e[0].isIntersecting;
      if (visible) requestAnimationFrame(tick);
    }).observe(dust);
    function tick(t) {
      if (!visible) return;
      ctx.clearRect(0, 0, w, h);
      motes.forEach(function (m, idx) {
        m.y -= m.v;
        m.x += Math.sin(t / 2600 + m.s) * 0.22;
        if (m.y < -10) motes[idx] = mote(false);
        ctx.globalAlpha = m.a * (0.6 + 0.4 * Math.sin(t / 900 + m.s));
        ctx.fillStyle = '#fcec00';
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, 6.28);
        ctx.fill();
      });
      requestAnimationFrame(tick);
    }
  }

  // Magnetic buttons
  if (fine && !reduced) {
    document.querySelectorAll('[data-magnetic]').forEach(function (btn) {
      btn.addEventListener('pointermove', function (e) {
        var b = btn.getBoundingClientRect();
        btn.style.transform = 'translate(' + (e.clientX - b.left - b.width / 2) * 0.16 + 'px,' + (e.clientY - b.top - b.height / 2) * 0.28 + 'px)';
      });
      btn.addEventListener('pointerleave', function () { btn.style.transform = ''; });
    });
  }

  // Bestseller rail
  var rail = document.querySelector('[data-rail]');
  if (rail) {
    var step = function (dir) {
      var c = rail.querySelector('.card');
      rail.scrollBy({ left: dir * (c ? c.offsetWidth + 24 : 320), behavior: reduced ? 'auto' : 'smooth' });
    };
    document.querySelector('[data-rail-prev]').addEventListener('click', function () { step(-1); });
    document.querySelector('[data-rail-next]').addEventListener('click', function () { step(1); });
  }

  // Count-up stats
  var stats = document.querySelector('[data-stats]');
  if (stats && 'IntersectionObserver' in window) {
    var counted = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      counted.disconnect();
      stats.querySelectorAll('[data-count]').forEach(function (el) {
        var to = Number(el.getAttribute('data-count'));
        if (reduced || !to) { el.textContent = to; return; }
        var start = performance.now();
        (function run(now) {
          var p = Math.min(1, (now - start) / 1400);
          el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
          if (p < 1) requestAnimationFrame(run);
        })(start);
      });
    }, { threshold: 0.4 });
    counted.observe(stats);
  }

  // Sticky story: the step in view picks the image
  var steps = document.querySelectorAll('[data-story-step]');
  var imgs = document.querySelectorAll('[data-story-img]');
  if (steps.length && 'IntersectionObserver' in window) {
    var storyIo = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var idx = Array.prototype.indexOf.call(steps, e.target);
        steps.forEach(function (s, i) { s.classList.toggle('on', i === idx); });
        imgs.forEach(function (m, i) { m.classList.toggle('on', i === idx); });
      });
    }, { rootMargin: '-45% 0px -45% 0px' });
    steps.forEach(function (s) { storyIo.observe(s); });
  }

  // Product image zoom follows the pointer
  var zoom = document.querySelector('[data-zoom]');
  if (zoom && fine && zoom.querySelector(':scope > img')) {
    var zi = zoom.querySelector(':scope > img');
    zoom.addEventListener('pointermove', function (e) {
      var b = zoom.getBoundingClientRect();
      zi.style.transformOrigin = ((e.clientX - b.left) / b.width) * 100 + '% ' + ((e.clientY - b.top) / b.height) * 100 + '%';
      zi.style.transform = 'scale(1.7)';
    });
    zoom.addEventListener('pointerleave', function () { zi.style.transform = ''; });
  }

  // Product page photo thumbnails
  document.querySelectorAll('[data-thumb]').forEach(function (t) {
    t.addEventListener('click', function () {
      document.querySelector('[data-zoom] > img').src = t.getAttribute('data-thumb');
      document.querySelectorAll('[data-thumb]').forEach(function (o) { o.classList.toggle('on', o === t); });
    });
  });

  // Shop search
  var search = document.querySelector('[data-search]');
  if (search) {
    search.addEventListener('input', function () {
      var q = search.value.trim().toLowerCase();
      var shown = 0;
      document.querySelectorAll('[data-card]').forEach(function (c) {
        var match = !q || c.getAttribute('data-name').indexOf(q) !== -1;
        c.hidden = !match;
        if (match) { shown++; c.classList.add('in'); }
      });
      document.querySelector('[data-result-count]').textContent = shown;
      document.querySelector('[data-no-results]').hidden = shown > 0;
    });
  }

  // Gold confetti on a confirmed order
  var conf = document.querySelector('[data-confetti="1"]');
  if (conf && !reduced) {
    var cc = conf.getContext('2d');
    conf.width = window.innerWidth; conf.height = window.innerHeight;
    var colors = ['#fcec00', '#fcec00', '#a00c0c', '#ffffff'];
    var bits = [];
    for (var b = 0; b < 140; b++) {
      bits.push({ x: conf.width / 2, y: conf.height * 0.3, vx: (Math.random() - 0.5) * 14, vy: Math.random() * -13 - 2, s: Math.random() * 6 + 3, r: Math.random() * 6.28, c: colors[b % 4] });
    }
    var t0 = performance.now();
    (function burst(now) {
      var age = now - t0;
      cc.clearRect(0, 0, conf.width, conf.height);
      bits.forEach(function (p) {
        p.vy += 0.26; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += 0.12;
        cc.save();
        cc.globalAlpha = Math.max(0, 1 - age / 2800);
        cc.translate(p.x, p.y); cc.rotate(p.r);
        cc.fillStyle = p.c;
        cc.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        cc.restore();
      });
      if (age < 2800) requestAnimationFrame(burst);
      else conf.remove();
    })(t0);
  }

  // Close the mobile menu after navigating within the page, or on Escape
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') document.body.classList.remove('nav-open');
  });
})();
