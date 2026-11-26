// Customer and owner notifications for order events, by email (SMTP) and WhatsApp (VaartaBot API).
// Each channel is optional: without its settings it is skipped and logged, never fatal.
// WhatsApp business-initiated messages must use templates approved by Meta, so every event maps
// to a template name and a fixed list of variables (see README for the template texts).

const nodemailer = require('nodemailer');

const BRAND = { red: '#A00C0C', yellow: '#FCEC00', cream: '#FBF4E6', ink: '#3a0a0d' };

let transport;
function mailer() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  transport ||= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 465,
    secure: (Number(process.env.SMTP_PORT) || 465) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transport;
}

function status() {
  return {
    email: Boolean(mailer()),
    whatsapp: Boolean(process.env.VAARTABOT_API_KEY),
  };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });

function itemsTable(order) {
  const rows = order.items.map((i) => `<tr><td style="padding:6px 0">${esc(i.name)} <span style="color:#7a6458">(${esc(i.weight)}) &times; ${i.qty}</span></td><td style="padding:6px 0;text-align:right">${rupees(i.lineTotal)}</td></tr>`).join('');
  return `<table width="100%" style="border-collapse:collapse;font-size:14px">${rows}
    <tr><td style="padding:6px 0;border-top:1px solid #e6d4b4">Delivery</td><td style="padding:6px 0;border-top:1px solid #e6d4b4;text-align:right">${order.delivery ? rupees(order.delivery) : 'Free'}</td></tr>
    <tr><td style="padding:8px 0;font-weight:bold;color:${BRAND.red}">Total</td><td style="padding:8px 0;text-align:right;font-weight:bold;color:${BRAND.red}">${rupees(order.total)}</td></tr></table>`;
}

function layout(heading, bodyHtml, cta) {
  const button = cta ? `<p style="margin:24px 0"><a href="${esc(cta.url)}" style="background:${BRAND.red};color:#fff;text-decoration:none;padding:12px 22px;border-radius:2px;font-size:14px;letter-spacing:1px">${esc(cta.label)}</a></p>` : '';
  return `<!doctype html><html><body style="margin:0;background:${BRAND.cream};font-family:Helvetica,Arial,sans-serif;color:${BRAND.ink}">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
  <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff">
    <tr><td style="background:${BRAND.red};padding:20px 28px;color:${BRAND.yellow};font-size:22px;font-family:Georgia,serif">Sweet Desire <span style="font-size:12px;color:#fff3d6;letter-spacing:2px">TASTE OF HOME</span></td></tr>
    <tr><td style="padding:28px">
      <h1 style="font-family:Georgia,serif;font-weight:normal;font-size:24px;margin:0 0 12px">${esc(heading)}</h1>
      ${bodyHtml}${button}
      <p style="font-size:12px;color:#7a6458;margin-top:28px">Questions? WhatsApp or call +91 70134 90325.</p>
    </td></tr>
  </table></td></tr></table></body></html>`;
}

// One entry per event: email subject and copy, plus the WhatsApp template and its variables.
function eventContent(event, order, links) {
  const first = order.customer.name.split(' ')[0];
  const id = order.id;
  const t = order.tracking || {};
  const trackingLine = [t.courier, t.number && `tracking number ${t.number}`].filter(Boolean).join(', ') || 'Your parcel is on its way';
  switch (event) {
    case 'received':
      return {
        subject: `We have your order ${id}`,
        heading: `Thank you, ${first}`,
        text: `We have received your order ${id}. We will confirm the batch date, delivery and payment with you on WhatsApp shortly.`,
        cta: { label: 'View your order', url: links.order },
        items: true,
      };
    case 'confirmed':
      return {
        subject: `Order ${id} confirmed`,
        heading: `Your order is confirmed, ${first}`,
        text: `Thank you for ordering from Sweet Desire. Order ${id} for ${rupees(order.total)} is confirmed, and we are making it fresh for you.`,
        cta: { label: 'Track your order', url: links.order },
        items: true,
        wa: { template: process.env.WA_TEMPLATE_CONFIRMED || 'sd_order_confirmed', variables: [first, id, String(order.total), links.order] },
      };
    case 'preparing':
      return {
        subject: `Order ${id} is being prepared`,
        heading: 'Fresh from our kitchen',
        text: `Good news, ${first}. We have started preparing order ${id}. We will let you know as soon as it is dispatched.`,
        cta: { label: 'Track your order', url: links.order },
      };
    case 'dispatched':
      return {
        subject: `Order ${id} has been dispatched`,
        heading: 'Your order is on its way',
        text: `Order ${id} has left our kitchen. ${trackingLine}.`,
        cta: t.url ? { label: 'Track your parcel', url: t.url } : { label: 'View your order', url: links.order },
        wa: { template: process.env.WA_TEMPLATE_DISPATCHED || 'sd_order_dispatched', variables: [first, id, trackingLine, t.url || links.order] },
      };
    case 'delivered':
      return {
        subject: `Order ${id} delivered. How was it?`,
        heading: `Enjoy, ${first}`,
        text: `Order ${id} has been delivered. We hope it tastes just like home. It would mean a lot to us if you shared a quick rating.`,
        cta: { label: 'Rate your order', url: links.feedback },
        wa: { template: process.env.WA_TEMPLATE_DELIVERED || 'sd_order_delivered', variables: [first, id, links.feedback] },
      };
    case 'cancelled':
      return {
        subject: `Order ${id} cancelled`,
        heading: 'Your order has been cancelled',
        text: `Order ${id} has been cancelled. If you paid online, your refund will reach your original payment method within 5 to 7 working days.`,
        cta: { label: 'View your order', url: links.order },
        wa: { template: process.env.WA_TEMPLATE_CANCELLED || 'sd_order_cancelled', variables: [first, id] },
      };
    default:
      return null;
  }
}

async function sendEmail(to, subject, html, text) {
  const t = mailer();
  if (!t || !to) return { skipped: true };
  await t.sendMail({ from: process.env.MAIL_FROM || `Sweet Desire <${process.env.SMTP_USER}>`, to, subject, html, text, replyTo: process.env.MAIL_REPLY_TO || undefined });
  return { sent: true };
}

async function sendWhatsApp(phone, template, variables) {
  if (!process.env.VAARTABOT_API_KEY) return { skipped: true };
  const base = (process.env.VAARTABOT_API_URL || 'https://vaartabot.com/api/v1').replace(/\/$/, '');
  const res = await fetch(`${base}/messages/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': process.env.VAARTABOT_API_KEY },
    body: JSON.stringify({ to: `91${phone}`, templateName: template, language: process.env.WA_TEMPLATE_LANGUAGE || 'en', variables }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(`VaartaBot ${res.status}: ${data.error || 'send failed'}`);
  return { sent: true, messageId: data.data && data.data.messageId };
}

// Sends one order event on every configured channel and reports what happened per channel.
async function notifyOrder(event, order, links) {
  const c = eventContent(event, order, links);
  if (!c) return {};
  const html = layout(c.heading, `<p style="font-size:15px;line-height:1.6">${esc(c.text)}</p>${c.items ? itemsTable(order) : ''}`, c.cta);
  const text = `${c.text}\n\n${c.cta ? `${c.cta.label}: ${c.cta.url}` : ''}`;
  const result = {};
  await Promise.all([
    sendEmail(order.customer.email, c.subject, html, text).then((r) => (result.email = r), (e) => (result.email = { error: e.message })),
    c.wa
      ? sendWhatsApp(order.customer.phone, c.wa.template, c.wa.variables).then((r) => (result.whatsapp = r), (e) => (result.whatsapp = { error: e.message }))
      : Promise.resolve(),
  ]);
  for (const [channel, r] of Object.entries(result)) if (r && r.error) console.error(`Notify ${event} ${channel} for ${order.id} failed: ${r.error}`);
  return result;
}

// Lets the shop know a new order came in.
async function notifyOwner(order, adminUrl) {
  const to = process.env.ORDER_NOTIFY_EMAIL;
  if (!to) return { skipped: true };
  const paid = order.status === 'paid' ? 'Paid online' : 'To confirm on WhatsApp';
  const body = `<p style="font-size:15px">${esc(order.customer.name)} &middot; ${esc(order.customer.phone)} &middot; ${paid}</p>
    <p style="font-size:14px;color:#7a6458">${esc(order.customer.address)}, ${esc(order.customer.city)}, ${esc(order.customer.state)} ${esc(order.customer.pincode)}</p>
    ${order.customer.notes ? `<p style="font-size:14px"><strong>Notes:</strong> ${esc(order.customer.notes)}</p>` : ''}${itemsTable(order)}`;
  return sendEmail(to, `New order ${order.id} · ${rupees(order.total)} · ${paid}`, layout('New order', body, { label: 'Open in admin', url: adminUrl }), `New order ${order.id}: ${adminUrl}`)
    .catch((e) => (console.error(`Owner alert for ${order.id} failed: ${e.message}`), { error: e.message }));
}

module.exports = { notifyOrder, notifyOwner, status };
