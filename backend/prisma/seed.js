// Template (mock) data for LIQA KABU. Safe to run more than once: it upserts and never deletes.
// Prices are placeholders; Lakson sets the real ones in the admin dashboard.
//   Mzinga 750 ml = menu price. Quarter = 36%, Half = 66% of it, rounded to KES 10.
//   Buy price = 80% of sell price (mock margin). Stock = 12 per size.
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomInt, randomUUID } from 'node:crypto';

const prisma = new PrismaClient();
const r10 = (v) => Math.round(v / 10) * 10;

const CATEGORIES = [
  ['whiskey', 'Whiskey'], ['cane', 'Cane'], ['rum', 'Rum'], ['gin', 'Gin'], ['brandy', 'Brandy'], ['liqueur', 'Liqueur']
];

// [key, category, name, Mzinga price, abv, kind]
const PRODUCTS = [
  ['jameson-original', 'whiskey', 'Jameson Irish Whiskey', 2900, 40, 'IRISH WHISKEY'],
  ['hunters-choice', 'whiskey', "Hunter's Choice", 1150, 40, 'KENYAN BLENDED WHISKY'],
  ['jack-daniels-no7', 'whiskey', "Jack Daniel's Old No.7", 3900, 40, 'TENNESSEE WHISKEY'],
  ['jameson-black-barrel', 'whiskey', 'Jameson Black Barrel', 5200, 40, 'IRISH WHISKEY'],
  ['kc-smooth', 'cane', 'Kenya Cane Smooth', 850, 40, 'CANE SPIRIT'],
  ['kc-pineapple', 'cane', 'Kenya Cane Pineapple', 850, 40, 'FLAVOURED CANE SPIRIT'],
  ['kc-coconut', 'cane', 'Kenya Cane Coconut', 850, 40, 'FLAVOURED CANE SPIRIT'],
  ['captain-morgan-spiced', 'rum', 'Captain Morgan Original Spiced', 1650, 35, 'SPICED RUM'],
  ['captain-morgan-muck-pit', 'rum', 'Captain Morgan Muck Pit Melon Splash', 1350, 37.5, 'SPICED SPIRIT DRINK'],
  ['dallas-gin', 'gin', 'Dallas Gin', 700, 40, 'GIN'],
  ['dallas-brandy', 'brandy', 'Dallas Brandy', 700, 40, 'BRANDY'],
  ['torrero-liqueur', 'liqueur', 'Torrero Premium Liqueur', 850, 42.8, 'LIQUEUR']
];

const SIZES = [['QUARTER', 250, 0.36], ['HALF', 500, 0.66], ['MZINGA', 750, 1]];

// [slug, name, price, [[productKey, size, qty]]] — about 10% under the separate price.
const BUNDLES = [
  ['kabu-starter', 'Kabu Starter', 1250, [['kc-smooth', 'MZINGA', 1], ['kc-pineapple', 'HALF', 1]]],
  ['cane-trio', 'Cane Trio Tasting', 820, [['kc-smooth', 'QUARTER', 1], ['kc-pineapple', 'QUARTER', 1], ['kc-coconut', 'QUARTER', 1]]],
  ['weekend-rum-duo', 'Weekend Rum Duo', 2650, [['captain-morgan-spiced', 'MZINGA', 1], ['captain-morgan-muck-pit', 'MZINGA', 1]]],
  ['whiskey-night', 'Whiskey Night', 3600, [['jameson-original', 'MZINGA', 1], ['hunters-choice', 'MZINGA', 1]]],
  ['premium-pair', 'Premium Pair', 8200, [['jack-daniels-no7', 'MZINGA', 1], ['jameson-black-barrel', 'MZINGA', 1]]]
];

// Kabu Eats places with road metres from the store. Placeholder distances from the Kabarak point.
// None are hostels or schools.
const PLACES = [['Kapken', 400], ['Kapken 2', 450], ['Pink House', 350], ['Purple House', 380], ['Zion Building', 420], ['Bishop House', 300],
  ['Uberul', 480], ['OBT', 500], ['Kaylet', 460], ['Cheche', 1200], ['Elevate', 1300], ['White House', 1100], ['Green House', 1250],
  ['Sacha Estate', 1700], ['Solaris', 1500], ['Carrots', 1400], ['124', 1600], ['G&D', 1800], ['Joycenter', 1900],
  ['Suite Jellings', 1750], ['Summit', 1650], ['Lexi', 1550], ['Belagio Apartments', 2000], ['Red House', 1350], ['Grey House', 1450], ['Monarch', 3600]];

async function main() {
  // Store settings: placeholders that Lakson must replace in admin before launch.
  const existing = await prisma.storeSettings.findUnique({ where: { id: 1 } });
  let accessCode = null;
  if (!existing) {
    accessCode = process.env.SEED_ACCESS_CODE || String(randomInt(0, 1_000_000)).padStart(6, '0');
    await prisma.storeSettings.create({
      data: {
        id: 1, tillNumber: '123456', whatsappNumber: '254700000000',
        licenceNo: 'TEMPLATE-LICENCE', licenceExpiry: new Date('2027-06-30T00:00:00Z'),
        accessCodeHash: await bcrypt.hash(accessCode, 10)
      }
    });
  }
  // 10:00 to midnight every day: blueprint default, still to be confirmed with Nakuru County.
  for (let d = 0; d < 7; d++) {
    await prisma.storeHours.upsert({ where: { weekday: d }, update: {}, create: { weekday: d, opensAt: '10:00', closesAt: '24:00' } });
  }

  const cat = {};
  for (const [i, [slug, name]] of CATEGORIES.entries()) {
    cat[slug] = await prisma.category.upsert({ where: { slug }, update: {}, create: { slug, name, sortOrder: i } });
  }

  const sizeId = {};
  for (const [i, [slug, c, name, P, abv, kind]] of PRODUCTS.entries()) {
    const p = await prisma.product.upsert({ where: { slug }, update: {}, create: { slug, categoryId: cat[c].id, name, abv, kind, sortOrder: i } });
    for (const [size, ml, f] of SIZES) {
      const sell = size === 'MZINGA' ? P : r10(P * f);
      const s = await prisma.productSize.upsert({
        where: { productId_size: { productId: p.id, size } }, update: {},
        create: { productId: p.id, size, volumeMl: ml, sellPriceKes: sell, buyPriceKes: r10(sell * 0.8), stockQty: 12 }
      });
      sizeId[`${slug}:${size}`] = s.id;
    }
  }

  for (const [i, [slug, name, priceKes, items]] of BUNDLES.entries()) {
    const found = await prisma.bundle.findUnique({ where: { slug } });
    if (found) continue;
    await prisma.bundle.create({
      data: { slug, name, priceKes, sortOrder: i, items: { create: items.map(([k, s, qty]) => ({ productSizeId: sizeId[`${k}:${s}`], qty })) } }
    });
  }

  for (const [i, [name, distanceM]] of PLACES.entries()) {
    await prisma.place.upsert({ where: { name }, update: {}, create: { name, distanceM, sortOrder: i } });
  }

  // First admin, local auth only. In Supabase mode, put the phone in ADMIN_PHONES and sign up in the app.
  const adminPhone = process.env.SEED_ADMIN_PHONE, adminPw = process.env.SEED_ADMIN_PASSWORD;
  if (adminPhone && adminPw && (process.env.AUTH_MODE || 'local') === 'local') {
    const phone = adminPhone.replace(/\D/g, '').replace(/^0/, '254');
    await prisma.user.upsert({
      where: { phone }, update: { role: 'ADMIN' },
      create: { id: randomUUID(), phone, name: 'Admin', dateOfBirth: new Date('1990-01-01T00:00:00Z'), role: 'ADMIN', accessVerified: true, passwordHash: await bcrypt.hash(adminPw, 12) }
    });
  }

  console.log(`Seeded ${PRODUCTS.length} products x 3 sizes, ${BUNDLES.length} bundles, ${PLACES.length} places.`);
  if (accessCode && !process.env.SEED_ACCESS_CODE) console.log(`Access code (shown once, change it in admin): ${accessCode}`);
}

main().finally(() => prisma.$disconnect());
