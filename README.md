# Sweet Desire online store (localhost sample)

A sample e-commerce site for Sweet Desire, "Taste of Home": homemade sweets and namkeen.
Node.js + Express + EJS, no build step. Brand colours, photos, product list and prices come
from `Sweet_Desire_Catalogue_v2.pdf` and the photos in the parent folder.

## Run it

```bash
cd /Volumes/MILARCHTECH/SweetDesire/sweetdesire-store
npm install
npm start
```

Then open http://localhost:3000. Use `npm run dev` to auto-restart on code changes.
Port can be changed with `PORT=4000 npm start`.

## What is in it

- Home, Shop (category filter: Sweets, Namkeen, Healthy Bites; sorting), product pages
- Studio-treated product imagery (`tools/studio_images.py`), animated hero, cart drawer, quick add with weight choice, shop search
- Weight options per product: 1x, 2x and 4x the catalogue pack (e.g. 250 g / 500 g / 1 kg), priced pro rata
- Cart (saved in the browser), checkout with address validation, order confirmation page
- Two ways to pay: online through Cashfree, or "Confirm on WhatsApp" (order saved, customer sends it on WhatsApp)
- WhatsApp links on every product, the cart, the order confirmation, the gifting quote form and a floating button
- Gifting & bulk orders page with a quote form that opens WhatsApp pre-filled
- Our Story page, mobile responsive layout
- Orders are stored in `data/orders.json` (sample only, use a real database in production)

## Lead tracking by source

Every ad, post and flyer links to the menu page with its own tag, for example
`https://sweetdesire.in/menu?src=meta-ad`. Any name works after `?src=`; UTM tags and Google/Meta click IDs are recognised too.

- The source is kept in a first-party cookie (`sd_src`, 30 days) and logged as a visit in `data/events.jsonl`.
- Every WhatsApp tap is logged with its source, page and product (`POST /t/wa`, sent with `sendBeacon`), and the prefilled message ends with `Ref: SOURCE`.
- Website orders are saved with `source`.
- `/admin/leads` shows visitors, WhatsApp taps, website orders and WhatsApp sales per source. Sweet Desire records WhatsApp sales there by hand, using the `Ref:` line in the chat. `/admin/leads.csv` exports every event.
- Optional: set `GA4_ID` (G-XXXX) and `META_PIXEL_ID` in `.env` to load Google Analytics and the Meta Pixel. WhatsApp taps are sent to both as a lead (`generate_lead` / `Contact`).

A WhatsApp tap is a lead, not a sale: sales from WhatsApp only count once recorded in the admin.
`data/events.jsonl` is excluded from deploys, like `data/orders.json`.

## Cashfree payments

`lib/cashfree.js` uses Cashfree's hosted checkout:

1. Checkout saves the order and creates a Cashfree order on the server, which returns a `payment_session_id`.
2. The browser opens Cashfree checkout with that session.
3. Cashfree returns the customer to `/payment/cashfree/return` and posts a signed webhook to `/payment/cashfree/webhook`.
4. Both handlers ask Cashfree for the order and mark it paid only if it is `PAID` for the right amount.

With no keys, local development uses a simulator at `/payment/simulator/<order id>`, and production hides "Pay online".

To go live:

1. Put `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY` and `CASHFREE_ENV=sandbox` in the server's `.env`, and set `PUBLIC_BASE_URL`.
2. Whitelist the domain in the Cashfree dashboard, and run a sandbox payment.
3. Replace them with the production keys, set `CASHFREE_ENV=production`, and restart.

Secrets live only in `.env`, which is git-ignored.

## Needs input from Sweet Desire

- **Cashfree App ID and Secret Key**, plus `sweetdesire.in` whitelisted in the Cashfree dashboard.
- **Missing product photos** (shown with a branded "photo coming soon" tile): Sattu Laddu, Balushahi,
  Rose Dryfruit Roll, Kaju Katli, Mini Samosa, Flaxseed Biscuit, Sesame Biscuit.
  Add originals to the parent folder, extend `tools/studio_images.py`, and set `image` in `data/products.js`.
- **Nariyal Laddu photo** uses the white coconut sweets picture (IMG_0228); please confirm it is the right product.
- **Descriptions** for those seven products are short placeholders; the catalogue has no copy for them.
- **Nimki photo** is the bowl shot from the catalogue PDF, because no matching original is in the folder. Please add one if you have it.
- **Nimki** is sold per kg in the catalogue (Rs 850/kg). The 500 g pack at Rs 425 is an assumption.
- **Weight options and delivery charges** are assumptions: packs at 1x / 2x / 4x the catalogue weight,
  Rs 60 delivery, free above Rs 999 (change in `.env` and `data/products.js`).
- Prices follow the v2 catalogue price list. Some older WhatsApp product cards show different prices
  (e.g. Namakpare Rs 80/150 g, Nutri Crunch Rs 260/jar); confirm which is current.

## Files

```
server.js            routes: storefront, checkout, Cashfree return and webhook, simulator, order page
lib/cashfree.js      Cashfree order, status and webhook helpers
lib/orders.js        JSON file order store
data/products.js     catalogue (27 products) and weight options
tools/               image pipeline that rebuilds the product photos from the originals
views/               EJS templates
public/              CSS, JS (cart), images
```

## Deploy to EC2

```bash
deploy/deploy.sh
```

The site runs on the shared EC2 server (3.111.20.166) next to VaartaBot and other live sites, so the script only adds
its own parts: `/home/ubuntu/sweetdesire`, a `sweetdesire` PM2 process on 127.0.0.1:3010 and an nginx site. Do not change
the default nginx site there. The server's `.env` and saved orders are never overwritten. `DEMO_MODE=1` in that `.env` shows a "sample site" bar.

`sweetdesire.in` is proxied by Cloudflare. nginx has its own site for it (`deploy/nginx-domain.conf`, installed as
`/etc/nginx/sites-available/sweetdesire-domain`) on ports 80 and 443. Without that site, requests fall through to Cipher.
