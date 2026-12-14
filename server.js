require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const compression = require('compression');
const { CATEGORIES, PRODUCTS, bySlug } = require('./data/products');
const BUSINESS = require('./data/business');
const FAQS = require('./data/faqs');
const orders = require('./lib/orders');
const cashfree = require('./lib/cashfree');
const notify = require('./lib/notify');
const leads = require('./lib/leads');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const FREE_DELIVERY_ABOVE = Number(process.env.FREE_DELIVERY_ABOVE) || 999;
const DELIVERY_FEE = Number(process.env.DELIVERY_FEE ?? 60);
const SITE_URL = (process.env.PUBLIC_BASE_URL || 'https://sweetdesire.in').replace(/\/$/, '');

// Signs order and feedback links so an order page cannot be opened by guessing its number.
const APP_SECRET = process.env.APP_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.APP_SECRET) console.warn('APP_SECRET is not set: order links will stop working after a restart.');

const SITE = {
  name: 'Sweet Desire',
  tagline: 'Taste of Home',
  phoneDisplay: '+91 70134 90325',
  phoneIntl: '917013490325',
  website: 'www.sweetdesire.in',
  instagram: 'sweeeet_desire',
};

// Fulfilment stages after an order is confirmed, in order. Cancelled can happen at any point.
const STAGES = ['confirmed', 'preparing', 'dispatched', 'delivered'];
const STAGE_LABELS = { confirmed: 'Confirmed', preparing: 'Being prepared', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };

const inr = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const waLink = (text) => `https://wa.me/${SITE.phoneIntl}?text=${encodeURIComponent(text)}`;
const orderKey = (id) => crypto.createHmac('sha256', APP_SECRET).update(id).digest('hex').slice(0, 20);
const keyOk = (id, k) => typeof k === 'string' && k.length === 20 && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(orderKey(id)));
const orderPath = (order) => `/order/${order.id}?k=${orderKey(order.id)}`;
const feedbackPath = (order) => `/feedback/${order.id}?k=${orderKey(order.id)}`;
const linksFor = (order) => ({ order: SITE_URL + orderPath(order), feedback: SITE_URL + feedbackPath(order) });

app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by');

// Needs the exact raw bytes for signature checking, so it sits before the body parser.
app.post('/payment/cashfree/webhook', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!cashfree.config().configured || !cashfree.verifyWebhook(body, req.get('x-webhook-timestamp'), req.get('x-webhook-signature'))) {
    return res.status(400).json({ error: 'Invalid signature' });
  }
  try {
    const orderId = JSON.parse(body.toString('utf8'))?.data?.order?.order_id;
    if (orderId && orders.get(orderId)) await reconcile(orderId);
    res.json({ ok: true });
  } catch (err) {
    console.error('Cashfree webhook failed:', err.message);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

app.use(compression());
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d' }));
app.use(leads.middleware);

app.use((req, res, next) => {
  res.locals.SITE = SITE;
  res.locals.SITE_URL = SITE_URL;
  res.locals.BUSINESS = BUSINESS;
  res.locals.demoMode = process.env.DEMO_MODE === '1';
  res.locals.inr = inr;
  // WhatsApp links carry a "Ref:" tag naming the ad or post that brought the visitor.
  const ref = leads.refTag(res.locals.source);
  res.locals.refTag = ref;
  res.locals.waLink = (text) => waLink(ref ? `${text}\n\n${ref}` : text);
  res.locals.tracking = { ga4: /^G-[A-Z0-9]+$/.test(process.env.GA4_ID || '') ? process.env.GA4_ID : '', pixel: /^\d{6,20}$/.test(process.env.META_PIXEL_ID || '') ? process.env.META_PIXEL_ID : '' };
  res.locals.path = req.path;
  res.locals.CATEGORIES = CATEGORIES;
  res.locals.STAGES = STAGES;
  res.locals.STAGE_LABELS = STAGE_LABELS;
  res.locals.payment = cashfree.config();
  res.locals.shipping = { FREE_DELIVERY_ABOVE, DELIVERY_FEE };
  // Search engines index each page at one address, without tracking or sort parameters.
  res.locals.meta = { canonical: SITE_URL + req.path, description: null, image: `${SITE_URL}/images/og-image.jpg`, noindex: false, jsonld: [] };
  // Slim catalogue for the client-side cart. Prices here are for display only:
  // the server recomputes every total at checkout.
  res.locals.clientCatalog = Object.fromEntries(
    PRODUCTS.map((p) => [p.slug, { name: p.name, image: p.image, options: p.options.map(({ label, price }) => ({ label, price })) }])
  );
  next();
});

// ---------- Structured data for search engines and AI assistants ----------

const ORGANIZATION = {
  '@type': 'Organization',
  '@id': `${SITE_URL}/#organization`,
  name: 'Sweet Desire',
  alternateName: 'Sweet Desire, Taste of Home',
  url: SITE_URL,
  logo: `${SITE_URL}/images/logo-red.jpg`,
  description: 'Homemade Indian sweets and namkeen, made in small fresh batches with pure ingredients. No added colour, no preservatives.',
  telephone: SITE.phoneDisplay,
  sameAs: [`https://instagram.com/${SITE.instagram}`],
  contactPoint: { '@type': 'ContactPoint', telephone: SITE.phoneDisplay, contactType: 'customer service', areaServed: 'IN', availableLanguage: ['English', 'Hindi'] },
};

function productLd(p) {
  return {
    '@type': 'Product',
    '@id': `${SITE_URL}/product/${p.slug}#product`,
    name: p.name,
    description: p.description,
    image: p.image && !p.illustration ? [`${SITE_URL}/images/products/${p.image}`] : undefined,
    category: CATEGORIES.find((c) => c.slug === p.category).name,
    brand: { '@type': 'Brand', name: 'Sweet Desire' },
    offers: p.options.map((o) => ({
      '@type': 'Offer',
      name: `${p.name} ${o.label}`,
      price: o.price.toFixed(2),
      priceCurrency: 'INR',
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      url: `${SITE_URL}/product/${p.slug}`,
      seller: { '@id': `${SITE_URL}/#organization` },
    })),
  };
}

const breadcrumbs = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE_URL + url })),
});

// ---------- Storefront ----------

app.get('/', (req, res) => {
  Object.assign(res.locals.meta, {
    description: 'Homemade sweets and namkeen from Sweet Desire: laddus, thekua, namakpare and healthy bites made fresh in small batches with pure ghee and jaggery. No preservatives. Order online across India.',
    jsonld: [
      ORGANIZATION,
      { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, url: SITE_URL, name: 'Sweet Desire', publisher: { '@id': `${SITE_URL}/#organization` } },
      { '@type': 'FAQPage', mainEntity: FAQS.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
    ],
  });
  res.render('home', { title: 'Homemade Sweets & Namkeen', featured: PRODUCTS.filter((p) => p.featured), faqs: FAQS });
});

app.get('/shop', (req, res) => {
  const category = CATEGORIES.find((c) => c.slug === req.query.category) || null;
  const list = category ? PRODUCTS.filter((p) => p.category === category.slug) : PRODUCTS;
  const sort = req.query.sort;
  const sorted = [...list];
  if (sort === 'price-asc') sorted.sort((a, b) => a.price - b.price);
  if (sort === 'price-desc') sorted.sort((a, b) => b.price - a.price);
  if (sort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
  const where = category ? `/shop?category=${category.slug}` : '/shop';
  Object.assign(res.locals.meta, {
    canonical: SITE_URL + where,
    description: category
      ? `Buy homemade ${category.name.toLowerCase()} online from Sweet Desire: ${list.slice(0, 5).map((p) => p.name).join(', ')} and more. Made fresh, no preservatives.`
      : `Shop all ${PRODUCTS.length} homemade sweets, namkeen and healthy bites from Sweet Desire. Made fresh in small batches, delivered across India.`,
    jsonld: [
      breadcrumbs([['Home', '/'], ['Shop', '/shop'], ...(category ? [[category.name, where]] : [])]),
      { '@type': 'ItemList', itemListElement: list.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE_URL}/product/${p.slug}`, name: p.name })) },
    ],
  });
  res.render('shop', { title: category ? `${category.name}: Homemade ${category.tagline}` : 'Shop Homemade Sweets & Namkeen', category, products: sorted, sort: sort || '' });
});

app.get('/product/:slug', (req, res, next) => {
  const product = bySlug[req.params.slug];
  if (!product) return next();
  const category = CATEGORIES.find((c) => c.slug === product.category);
  const related = PRODUCTS.filter((p) => p.category === product.category && p.slug !== product.slug).slice(0, 4);
  Object.assign(res.locals.meta, {
    description: `${product.name} by Sweet Desire, ${inr(product.price)} for ${product.options[0].label}. ${product.description} Homemade, no preservatives.`,
    image: product.image ? `${SITE_URL}/images/products/${product.image}` : res.locals.meta.image,
    jsonld: [productLd(product), breadcrumbs([['Home', '/'], [category.name, `/shop?category=${category.slug}`], [product.name, `/product/${product.slug}`]])],
  });
  res.render('product', { title: `${product.name}: Homemade ${category.name}`, product, category, related });
});

// The page every ad and post links to: the whole menu on one screen, with WhatsApp one tap away.
// Ads and posts link here with their own ?src= tag, for example /menu?src=meta-ad.
app.get('/menu', (req, res) => {
  Object.assign(res.locals.meta, {
    canonical: SITE_URL + '/menu',
    description: `The full Sweet Desire menu: ${PRODUCTS.length} homemade sweets, namkeen and healthy bites. Order online or chat with us on WhatsApp.`,
  });
  const groups = CATEGORIES.map((c) => ({ ...c, products: PRODUCTS.filter((p) => p.category === c.slug) }));
  res.render('menu', { title: 'Menu', groups });
});

// WhatsApp taps, sent by the browser with navigator.sendBeacon just before WhatsApp opens.
app.post('/t/wa', (req, res) => {
  leads.logTap(req, res);
  res.status(204).end();
});

const pages = [
  ['/gifting', 'gifting', 'Gifting & Bulk Orders', 'Corporate gifting, custom gift boxes and bulk orders of homemade sweets and namkeen for weddings, festivals and teams. Request a quote on WhatsApp.'],
  ['/about', 'about', 'Our Story', 'Sweet Desire began in a home kitchen to bring back authentic, unadulterated sweets and namkeen. Small batches, pure ingredients, traditional recipes.'],
  ['/contact', 'contact', 'Contact Us', 'Contact Sweet Desire for orders, gifting and help with your purchase. WhatsApp or call +91 70134 90325.'],
  ['/terms', 'terms', 'Terms & Conditions', 'Terms and conditions for buying homemade sweets and namkeen from Sweet Desire.'],
  ['/privacy-policy', 'privacy', 'Privacy Policy', 'How Sweet Desire collects, uses and protects your personal information.'],
  ['/refund-policy', 'refund', 'Refund & Returns Policy', 'Cancellations, refunds and returns for Sweet Desire orders, including damaged or missing items.'],
  ['/shipping-policy', 'shipping', 'Shipping & Delivery Policy', 'Delivery areas, charges and timelines for Sweet Desire orders across India.'],
];
for (const [route, view, title, description] of pages) {
  app.get(route, (req, res) => {
    res.locals.meta.description = description;
    res.render(view, { title });
  });
}

app.get('/cart', (req, res) => {
  res.locals.meta.noindex = true;
  res.render('cart', { title: 'Your Cart' });
});
app.get('/checkout', (req, res) => {
  res.locals.meta.noindex = true;
  res.render('checkout', { title: 'Checkout', errors: [], values: {} });
});

// ---------- Search engine and AI crawler files ----------

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(
    ['User-agent: *', 'Allow: /', 'Disallow: /admin', 'Disallow: /checkout', 'Disallow: /cart', 'Disallow: /order/', 'Disallow: /feedback/', 'Disallow: /payment/', 'Disallow: /t/', '', `Sitemap: ${SITE_URL}/sitemap.xml`].join('\n')
  );
});

app.get('/sitemap.xml', (req, res) => {
  const urls = ['/', '/shop', '/menu', ...CATEGORIES.map((c) => `/shop?category=${c.slug}`), ...PRODUCTS.map((p) => `/product/${p.slug}`), ...pages.map(([r]) => r)];
  const body = urls.map((u) => `  <url><loc>${(SITE_URL + u).replace(/&/g, '&amp;')}</loc></url>`).join('\n');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`);
});

// A plain summary for AI assistants and answer engines (llmstxt.org format).
app.get('/llms.txt', (req, res) => {
  const section = (c) => `## ${c.name}\n\n` + PRODUCTS.filter((p) => p.category === c.slug).map((p) => `- [${p.name}](${SITE_URL}/product/${p.slug}): ${p.description} ${inr(p.price)} for ${p.options[0].label}.`).join('\n');
  res.type('text/plain').send(
    `# Sweet Desire\n\n> Homemade Indian sweets and namkeen ("Taste of Home"), made in small fresh batches with pure ghee, jaggery, nuts and seeds. No added colour, no preservatives. Orders online at ${SITE_URL} with delivery across India, plus corporate gifting, custom gift boxes and bulk orders.\n\n` +
      `Contact: WhatsApp or call ${SITE.phoneDisplay}. Instagram @${SITE.instagram}.\n\n` +
      CATEGORIES.map(section).join('\n\n') +
      `\n\n## Ordering\n\n- [Shop](${SITE_URL}/shop)\n- [Gifting and bulk orders](${SITE_URL}/gifting)\n- [Shipping and delivery](${SITE_URL}/shipping-policy)\n- [Refunds and returns](${SITE_URL}/refund-policy)\n\n## FAQ\n\n` +
      FAQS.map((f) => `- ${f.q} ${f.a}`).join('\n') + '\n'
  );
});

// ---------- Checkout ----------

function priceCart(rawItems) {
  const items = [];
  for (const raw of Array.isArray(rawItems) ? rawItems : []) {
    const product = bySlug[raw && raw.slug];
    const option = product && product.options[Number(raw.option)];
    const qty = Math.floor(Number(raw && raw.qty));
    if (!product || !option || !(qty >= 1 && qty <= 50)) continue;
    items.push({ slug: product.slug, name: product.name, weight: option.label, unitPrice: option.price, qty, lineTotal: option.price * qty });
  }
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const delivery = subtotal === 0 || subtotal >= FREE_DELIVERY_ABOVE ? 0 : DELIVERY_FEE;
  return { items, subtotal, delivery, total: subtotal + delivery };
}

function validateCustomer(body) {
  const v = {
    name: String(body.name || '').trim().slice(0, 80),
    phone: String(body.phone || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, ''),
    email: String(body.email || '').trim().slice(0, 120),
    address: String(body.address || '').trim().slice(0, 300),
    city: String(body.city || '').trim().slice(0, 60),
    state: String(body.state || '').trim().slice(0, 60),
    pincode: String(body.pincode || '').trim(),
    notes: String(body.notes || '').trim().slice(0, 500),
  };
  const errors = [];
  if (v.name.length < 2) errors.push('Please enter your full name.');
  if (!/^[6-9]\d{9}$/.test(v.phone)) errors.push('Please enter a valid 10-digit mobile number.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) errors.push('Please enter a valid email address.');
  if (v.address.length < 5) errors.push('Please enter your delivery address.');
  if (!v.city) errors.push('Please enter your city.');
  if (!v.state) errors.push('Please enter your state.');
  if (!/^\d{6}$/.test(v.pincode)) errors.push('Please enter a valid 6-digit PIN code.');
  return { values: v, errors };
}

function baseUrl(req) {
  return (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

// Records an order event, then tells the customer. The check and the write run before any await,
// so the payment return and the webhook arriving together cannot send the same message twice.
async function recordEvent(orderId, event, changes = {}) {
  const order = orders.get(orderId);
  if (!order || (order.history || []).some((h) => h.event === event)) return order;
  const updated = orders.update(orderId, { ...changes, history: [...(order.history || []), { event, at: new Date().toISOString() }] });
  const sent = await notify.notifyOrder(event, updated, linksFor(updated));
  const history = updated.history.map((h) => (h.event === event && !h.sent ? { ...h, sent: summarize(sent) } : h));
  return orders.update(orderId, { history });
}

const summarize = (sent) => Object.fromEntries(Object.entries(sent).map(([ch, r]) => [ch, r.error ? 'failed' : r.skipped ? 'off' : 'sent']));

async function confirmOrder(orderId) {
  const order = await recordEvent(orderId, 'confirmed', { stage: 'confirmed' });
  if (order && !order.ownerAlerted) {
    orders.update(orderId, { ownerAlerted: true });
    notify.notifyOwner(order, `${SITE_URL}/admin/order/${order.id}`);
  }
  return order;
}

app.post('/checkout', async (req, res) => {
  let rawItems = [];
  try {
    rawItems = JSON.parse(req.body.cart || '[]');
  } catch {}
  const cart = priceCart(rawItems);
  const { values, errors } = validateCustomer(req.body);
  const method = req.body.payment_method === 'online' && cashfree.config().available ? 'online' : 'whatsapp';
  if (!cart.items.length) errors.unshift('Your cart is empty.');
  res.locals.meta.noindex = true;
  if (errors.length) return res.status(400).render('checkout', { title: 'Checkout', errors, values: { ...values, payment_method: method } });

  const order = orders.create({
    customer: values,
    ...cart,
    paymentMethod: method,
    source: res.locals.source,
    status: method === 'online' ? 'awaiting_payment' : 'pending_confirmation',
  });

  if (method === 'whatsapp') {
    recordEvent(order.id, 'received').then(() => {
      orders.update(order.id, { ownerAlerted: true });
      notify.notifyOwner(orders.get(order.id), `${SITE_URL}/admin/order/${order.id}`);
    });
    return res.redirect(`${orderPath(order)}&placed=1`);
  }

  if (cashfree.config().simulator) return res.redirect(`/payment/simulator/${order.id}?k=${orderKey(order.id)}`);

  try {
    const created = await cashfree.createOrder(order, baseUrl(req));
    res.render('payment-redirect', { title: 'Redirecting to payment', order, sessionId: created.payment_session_id });
  } catch (err) {
    console.error(`Cashfree order ${order.id} failed:`, err.message);
    orders.update(order.id, { status: 'payment_failed' });
    res.redirect(orderPath(order));
  }
});

// ---------- Cashfree return and order status ----------

// Cashfree's own order record decides the outcome, never the browser's redirect.
async function reconcile(orderId) {
  const order = orders.get(orderId);
  if (!order || order.status === 'paid') return order;
  const remote = await cashfree.getOrder(orderId);
  const amountOk = Math.abs(Number(remote.order_amount) - order.total) < 0.01 && remote.order_currency === 'INR';
  let status = order.status;
  if (remote.order_status === 'PAID' && amountOk) status = 'paid';
  else if (remote.order_status === 'PAID') console.warn(`Amount mismatch on ${order.id}: got ${remote.order_amount}, expected ${order.total}`);
  else if (['EXPIRED', 'TERMINATED'].includes(remote.order_status)) status = 'payment_failed';
  orders.update(order.id, { status, payment: { gatewayStatus: remote.order_status, cfOrderId: remote.cf_order_id, amountVerified: amountOk } });
  if (status === 'paid') await confirmOrder(order.id);
  return orders.get(order.id);
}

app.get('/payment/cashfree/return', async (req, res, next) => {
  const order = orders.get(String(req.query.order_id || ''));
  if (!order) return next();
  try {
    await reconcile(order.id);
  } catch (err) {
    console.error(`Cashfree status check for ${order.id} failed:`, err.message);
  }
  res.redirect(orderPath(order));
});

// Stand-in for Cashfree checkout in local development only. Never active in production.
app.get('/payment/simulator/:id', (req, res, next) => {
  const order = orders.get(req.params.id);
  if (!cashfree.config().simulator || !order || !keyOk(order.id, req.query.k)) return next();
  res.render('simulator', { title: 'Payment simulator', order, k: req.query.k });
});

app.post('/payment/simulator/:id', async (req, res, next) => {
  const order = orders.get(req.params.id);
  if (!cashfree.config().simulator || !order || !keyOk(order.id, req.query.k)) return next();
  const status = { success: 'paid', failure: 'payment_failed', cancel: 'payment_cancelled' }[req.body.outcome] || 'payment_failed';
  orders.update(order.id, { status, payment: { gatewayStatus: 'SIMULATED' } });
  if (status === 'paid') await confirmOrder(order.id);
  res.redirect(orderPath(order));
});

// ---------- Order tracking and feedback ----------

app.get('/order/:id', (req, res, next) => {
  const order = orders.get(req.params.id);
  if (!order || !keyOk(order.id, req.query.k)) return next();
  const lines = order.items.map((i) => `- ${i.name} (${i.weight}) x ${i.qty} = ${inr(i.lineTotal)}`).join('\n');
  const waText = `Hello Sweet Desire, I have placed order ${order.id} on the website.\n${lines}\nTotal: ${inr(order.total)}\nName: ${order.customer.name}\nPayment: ${order.status === 'paid' ? 'Paid online' : 'To be confirmed'}`;
  res.locals.meta.noindex = true;
  res.render('order', { title: `Order ${order.id}`, order, waText, placed: req.query.placed === '1', feedbackUrl: feedbackPath(order) });
});

app.get('/feedback/:id', (req, res, next) => {
  const order = orders.get(req.params.id);
  if (!order || !keyOk(order.id, req.query.k)) return next();
  res.locals.meta.noindex = true;
  res.render('feedback', { title: 'Rate your order', order, k: req.query.k, saved: false });
});

app.post('/feedback/:id', (req, res, next) => {
  const order = orders.get(req.params.id);
  if (!order || !keyOk(order.id, req.query.k)) return next();
  const rating = Math.round(Number(req.body.rating));
  const comment = String(req.body.comment || '').trim().slice(0, 1000);
  res.locals.meta.noindex = true;
  if (!(rating >= 1 && rating <= 5)) return res.status(400).render('feedback', { title: 'Rate your order', order, k: req.query.k, saved: false, error: 'Please choose a rating from 1 to 5 stars.' });
  const updated = orders.update(order.id, { feedback: { rating, comment, at: new Date().toISOString() } });
  res.render('feedback', { title: 'Thank you', order: updated, k: req.query.k, saved: true });
});

// ---------- Admin: move orders through the stages ----------

function adminAuth(req, res, next) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return res.status(404).render('message', { title: 'Not found', heading: 'Page not found', body: '' });
  const [scheme, encoded] = String(req.get('authorization') || '').split(' ');
  const [user, pass] = scheme === 'Basic' && encoded ? Buffer.from(encoded, 'base64').toString().split(/:(.*)/s) : [];
  const want = crypto.createHash('sha256').update(`${process.env.ADMIN_USER || 'admin'}:${password}`).digest();
  const got = crypto.createHash('sha256').update(`${user}:${pass}`).digest();
  if (crypto.timingSafeEqual(want, got)) {
    res.locals.meta.noindex = true;
    res.set('Cache-Control', 'no-store');
    return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Sweet Desire admin", charset="UTF-8"').status(401).send('Login required');
}

app.get('/admin', adminAuth, (req, res) => {
  const all = orders.list();
  const filter = req.query.show || 'open';
  const isOpen = (o) => o.stage !== 'delivered' && o.stage !== 'cancelled' && (o.stage || o.status === 'pending_confirmation');
  const shown = filter === 'all' ? all : filter === 'feedback' ? all.filter((o) => o.feedback) : all.filter(isOpen);
  res.render('admin', { title: 'Orders', orders: shown, filter, counts: { open: all.filter(isOpen).length, all: all.length, feedback: all.filter((o) => o.feedback).length }, channels: notify.status() });
});

app.get('/admin/order/:id', adminAuth, (req, res, next) => {
  const order = orders.get(req.params.id);
  if (!order) return next();
  res.render('admin-order', { title: `Order ${order.id}`, order, customerUrl: orderPath(order), channels: notify.status(), saved: req.query.saved });
});

app.post('/admin/order/:id', adminAuth, async (req, res, next) => {
  const order = orders.get(req.params.id);
  if (!order) return next();
  const action = String(req.body.action || '');
  if (action === 'mark-paid') orders.update(order.id, { manualPayment: { method: String(req.body.method || 'Other').slice(0, 40), at: new Date().toISOString() } });
  if (action === 'confirmed') await confirmOrder(order.id);
  if (action === 'preparing' || action === 'delivered' || action === 'cancelled') await recordEvent(order.id, action, { stage: action });
  if (action === 'dispatched') {
    const tracking = { courier: String(req.body.courier || '').trim().slice(0, 60), number: String(req.body.number || '').trim().slice(0, 60), url: /^https:\/\//.test(req.body.url || '') ? String(req.body.url).slice(0, 300) : '' };
    await recordEvent(order.id, 'dispatched', { stage: 'dispatched', tracking });
  }
  res.redirect(`/admin/order/${order.id}?saved=1`);
});

// ---------- Admin: leads by source ----------

app.get('/admin/leads', adminAuth, (req, res) => {
  const days = { 7: 7, 30: 30, 90: 90, all: 0 }[req.query.days] ?? 30;
  res.render('admin-leads', { title: 'Leads by source', days, report: leads.report({ days, orders: orders.list() }), presets: leads.PRESETS, saved: req.query.saved });
});

app.post('/admin/leads/sale', adminAuth, (req, res) => {
  if (Number(req.body.amount) > 0) leads.logManualSale(req.body);
  res.redirect(`/admin/leads?days=${encodeURIComponent(req.body.days || '30')}&saved=1`);
});

app.get('/admin/leads.csv', adminAuth, (req, res) => {
  res.type('text/csv').attachment(`sweetdesire-lead-events-${new Date().toISOString().slice(0, 10)}.csv`).send(leads.csv());
});

app.use((req, res) => {
  res.locals.meta.noindex = true;
  res.status(404).render('message', { title: 'Not found', heading: 'Page not found', body: 'The page you were looking for is not here. Our sweets are, though.' });
});

app.listen(PORT, process.env.HOST || '0.0.0.0', () => {
  const cfg = cashfree.config();
  const ch = notify.status();
  console.log(cfg.configured ? `Cashfree: ${cfg.env} mode` : cfg.simulator ? 'Cashfree: no keys set, using the local payment simulator' : 'Cashfree: no keys set, online payment is hidden');
  console.log(`Notifications: email ${ch.email ? 'on' : 'off'}, WhatsApp ${ch.whatsapp ? 'on' : 'off'}`);
});
