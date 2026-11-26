// Cashfree Payments (India), hosted checkout.
//
// 1. The server creates a Cashfree order and receives a payment_session_id.
// 2. The browser opens Cashfree's checkout with that session (views/payment-redirect.ejs).
// 3. Cashfree sends the customer back to return_url and posts a signed webhook to notify_url.
// 4. In both cases the server asks Cashfree for the order and trusts only that answer.
//
// Credentials come only from environment variables. Without them, local development uses a
// simulator, and production hides online payment so no order can look paid when it was not.

const crypto = require('crypto');

const API_VERSION = '2026-01-01';
const API_BASE = {
  sandbox: 'https://sandbox.cashfree.com/pg',
  production: 'https://api.cashfree.com/pg',
};

function config() {
  const appId = process.env.CASHFREE_APP_ID || '';
  const secretKey = process.env.CASHFREE_SECRET_KEY || '';
  const env = process.env.CASHFREE_ENV === 'production' ? 'production' : 'sandbox';
  const configured = Boolean(appId && secretKey);
  const simulator = !configured && process.env.NODE_ENV !== 'production';
  return { appId, secretKey, env, configured, simulator, available: configured || simulator, apiBase: API_BASE[env] };
}

async function request(method, path, body) {
  const cfg = config();
  const res = await fetch(`${cfg.apiBase}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-api-version': API_VERSION,
      'x-client-id': cfg.appId,
      'x-client-secret': cfg.secretKey,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Cashfree ${res.status}: ${data.message || 'request failed'}`);
  return data;
}

function createOrder(order, baseUrl) {
  const c = order.customer;
  return request('POST', '/orders', {
    order_id: order.id,
    order_amount: order.total,
    order_currency: 'INR',
    customer_details: { customer_id: `c${c.phone}`, customer_name: c.name, customer_email: c.email, customer_phone: c.phone },
    order_meta: {
      return_url: `${baseUrl}/payment/cashfree/return?order_id=${order.id}`,
      notify_url: `${baseUrl}/payment/cashfree/webhook`,
    },
  });
}

function getOrder(orderId) {
  return request('GET', `/orders/${encodeURIComponent(orderId)}`);
}

function verifyWebhook(rawBody, timestamp, signature) {
  if (!timestamp || !signature) return false;
  const expected = crypto.createHmac('sha256', config().secretKey).update(String(timestamp) + rawBody.toString('utf8')).digest();
  const given = Buffer.from(String(signature), 'base64');
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

module.exports = { config, createOrder, getOrder, verifyWebhook };
