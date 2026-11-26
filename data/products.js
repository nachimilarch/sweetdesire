const fs = require('fs');
const path = require('path');

// Catalogue and prices from Sweet_Desire_Catalogue_v2.pdf (30 Oct revision, price list on page 11).
// `grams` and `price` are the base pack. Larger packs are offered as multiples
// of the base pack at the same per-gram price (see PACK_MULTIPLES).

const PACK_MULTIPLES = [1, 2, 4];

const CATEGORIES = [
  { slug: 'sweets', name: 'Sweets', tagline: 'Laddus, thekua and pares' },
  { slug: 'namkeen', name: 'Namkeen', tagline: 'Crunchy, savoury, made fresh' },
  { slug: 'healthy-bites', name: 'Healthy Bites', tagline: 'Crunch with care' },
];

const PRODUCTS = [
  // Sweets
  { slug: 'besan-laddu', name: 'Besan Laddu', category: 'sweets', tag: 'Classic', grams: 250, price: 275, image: 'besan-laddu.jpg', illustration: true, featured: true,
    description: 'Roasted besan, pure ghee, almonds, gond and bura. Every laddu is foil-wrapped to stay fresh.' },
  { slug: 'gond-badam-laddu', name: 'Gond Badam Laddu', category: 'sweets', tag: 'Energy Booster', grams: 250, price: 300, image: 'gond-badam-laddu.jpg', featured: true,
    description: 'Gond, almonds, wheat flour and bura, made the traditional way.' },
  { slug: 'thekua', name: 'Thekua', category: 'sweets', tag: 'Banarasi Bites', grams: 200, price: 215, image: 'thekua.jpg', featured: true,
    description: 'Banarasi bites of wheat flour, jaggery and ghee, flavoured with fennel and dry coconut.' },
  { slug: 'flaxseed-laddu', name: 'Flaxseed Laddu', category: 'sweets', tag: 'Immunity Booster', grams: 250, price: 224, image: 'flaxseed-laddu.jpg',
    description: 'Flaxseeds, makhana, dry fruits and jaggery. Rich in omega-3.' },
  { slug: 'dry-fruit-laddu', name: 'Dry Fruit Laddu', category: 'sweets', tag: 'Premium', grams: 250, price: 395, image: 'dry-fruit-laddu.jpg', featured: true,
    description: 'Generously loaded with premium dry fruits. A favourite for gifting.' },
  { slug: 'saunth-laddu', name: 'Saunth Laddu', category: 'sweets', tag: 'Immunity Booster', grams: 250, price: 350, image: 'saunth-laddu.jpg',
    description: 'Dry ginger, ajwain, turmeric, black pepper, gond, dry fruits and ghee.' },
  { slug: 'shakarpare', name: 'Shakarpare', category: 'sweets', tag: 'Vegan', grams: 150, price: 98, image: 'shakarpare.jpg',
    description: 'All-purpose flour, oil and bura. Light, sweet and ready to eat.' },
  { slug: 'gudpare', name: 'Gudpare', category: 'sweets', tag: 'Vegan', grams: 150, price: 125, image: 'gudpare.jpg',
    description: 'All-purpose flour, oil and jaggery. Crunchy cubes of goodness.' },
  { slug: 'sattu-laddu', name: 'Sattu Laddu', category: 'sweets', tag: 'Traditional', grams: 250, price: 275, image: 'sattu-laddu.jpg', illustration: true,
    description: 'Roasted sattu laddus made in small, fresh batches with pure ingredients.' },
  { slug: 'balushahi', name: 'Balushahi', category: 'sweets', tag: 'Traditional', grams: 250, price: 200, image: 'balushahi.jpg', illustration: true,
    description: 'Flaky, melt-in-the-mouth balushahi made the way it is made at home.' },
  { slug: 'rose-dryfruit-roll', name: 'Rose Dryfruit Roll', category: 'sweets', tag: 'Premium', grams: 250, price: 300, image: 'rose-dryfruit-roll.jpg', illustration: true,
    description: 'Dry fruit roll with a delicate hint of rose. Made for gifting.' },
  { slug: 'kaju-katli', name: 'Kaju Katli', category: 'sweets', tag: 'Premium', grams: 250, price: 300, image: 'kaju-katli.jpg', illustration: true,
    description: 'Classic cashew katli, made fresh in small batches.' },
  { slug: 'nariyal-laddu', name: 'Nariyal Laddu', category: 'sweets', tag: 'Traditional', grams: 250, price: 200, image: 'nariyal-laddu.jpg',
    description: 'Soft coconut laddus, simple and festive.' },

  // Namkeen
  { slug: 'namakpare', name: 'Namakpare', category: 'namkeen', tag: 'Vegan', grams: 250, price: 175, image: 'namakpare.jpg', featured: true,
    description: 'Flour, oil, salt and a pinch of carom seeds. Light and crisp.' },
  { slug: 'chatpata-namakpare', name: 'Chatpata Namakpare', category: 'namkeen', tag: 'Vegan', grams: 250, price: 188, image: 'chatpata-namakpare.jpg',
    description: 'Our namakpare with a tangy, spicy chatpata twist.' },
  { slug: 'papdi', name: 'Papdi', category: 'namkeen', tag: 'Vegan', grams: 250, price: 188, image: 'papdi.jpg',
    description: 'Golden flour papdi with carom seeds, made for chai time.' },
  { slug: 'flaxseed-pops', name: 'Flaxseed Pops', category: 'healthy-bites', tag: 'No Oil · No Maida', grams: 150, price: 98, image: 'flaxseed-pops.jpg', featured: true,
    description: 'Masoor dal, flaxseeds and spices. A crunchy source of omega-3.' },
  { slug: 'sesame-pops', name: 'Sesame Pops', category: 'healthy-bites', tag: 'No Oil · No Maida', grams: 150, price: 125, image: 'sesame-pops.jpg',
    description: 'Masoor dal, sesame seeds, salt and spices. Rich in calcium and fibre.' },
  { slug: 'mini-samosa', name: 'Mini Samosa', category: 'namkeen', tag: 'Crunchy', grams: 250, price: 200, image: 'mini-samosa.jpg', illustration: true,
    description: 'Bite-sized, crisp samosas for chai time.' },
  { slug: 'mini-kachori', name: 'Mini Kachori', category: 'namkeen', tag: 'Crunchy', grams: 250, price: 200, image: 'mini-kachori.jpg', featured: true,
    description: 'Bite-sized, flaky and perfectly spiced.' },
  { slug: 'aata-namakpare', name: 'Aata Namakpare', category: 'namkeen', tag: 'Whole Wheat', grams: 250, price: 190, image: 'aata-namakpare.jpg',
    description: 'Crisp namakpare made with wholesome wheat aata.' },
  { slug: 'mathri', name: 'Mathri', category: 'namkeen', tag: 'Traditional', grams: 250, price: 200, image: 'mathri.jpg',
    description: 'Flaky, savoury mathri made the traditional way.' },
  { slug: 'nimki', name: 'Nimki', category: 'namkeen', tag: 'Handmade', grams: 1000, price: 850, packs: [[500, 425], [1000, 850]], image: 'nimki.jpg',
    description: 'Light, golden, crunchy nimki, handmade fresh in small batches.' },

  // Healthy bites
  { slug: 'nutri-crunch', name: 'Nutri Crunch', category: 'healthy-bites', tag: 'Vegan', grams: 75, price: 160, image: 'multi-seed-biscuit.jpg', featured: true,
    description: 'Crunchy lentil and multi-seed biscuit with mouth-watering spices.' },
  { slug: 'flaxseed-biscuit', name: 'Flaxseed Biscuit', category: 'healthy-bites', tag: 'Healthy', grams: 75, price: 120, image: 'flaxseed-biscuit.jpg', illustration: true,
    description: 'Crisp savoury biscuit made with flaxseeds.' },
  { slug: 'sesame-biscuit', name: 'Sesame Biscuit', category: 'healthy-bites', tag: 'Healthy', grams: 75, price: 140, image: 'sesame-biscuit.jpg', illustration: true,
    description: 'Crisp savoury biscuit made with sesame seeds.' },
  { slug: 'plant-protein', name: 'Plant Protein', category: 'healthy-bites', tag: 'High Protein', grams: 150, price: 170, image: 'plant-protein.jpg',
    description: 'Roasted black chickpeas, almonds and makhana. Processed-free, high energy protein powder.' },
];

function formatWeight(grams) {
  return grams >= 1000 ? `${grams / 1000} kg` : `${grams} g`;
}

function packOptions(product) {
  if (product.packs) {
    return product.packs.map(([grams, price], i) => ({ index: i, grams, label: formatWeight(grams), price }));
  }
  return PACK_MULTIPLES.map((m, i) => ({
    index: i,
    grams: product.grams * m,
    label: formatWeight(product.grams * m),
    price: product.price * m,
  }));
}

for (const p of PRODUCTS) {
  p.options = packOptions(p);
  // A second view exists when the image pipeline produced <name>-2.jpg
  const second = p.image && p.image.replace('.jpg', '-2.jpg');
  p.image2 = second && fs.existsSync(path.join(__dirname, '..', 'public', 'images', 'products', second)) ? second : null;
}

const bySlug = Object.fromEntries(PRODUCTS.map((p) => [p.slug, p]));

module.exports = { CATEGORIES, PRODUCTS, bySlug, formatWeight };
