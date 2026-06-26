// PostgreSQL kapcsolat + adatbazis inicializalas (sema + seed)
import pkg from 'pg';
import bcrypt from 'bcryptjs';

const { Pool } = pkg;

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn(
    '[db] FIGYELEM: DATABASE_URL nincs beallitva. ' +
    'Railway-en add hozza a PostgreSQL plugint, az automatikusan beallitja.'
  );
}

// Railway belso halozatan (postgres.railway.internal) NEM kell SSL.
// Ha kulso/publikus connection stringet hasznalsz, allitsd: PGSSL=true
export const pool = new Pool({
  connectionString,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
});

// ---- Sema letrehozasa ----
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user',
  email         TEXT,
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id                     INTEGER PRIMARY KEY,
  title                  TEXT,
  description            TEXT,
  category               TEXT,
  price                  NUMERIC,
  discount_percentage    NUMERIC,
  rating                 NUMERIC,
  stock                  INTEGER,
  brand                  TEXT,
  sku                    TEXT,
  weight                 NUMERIC,
  warranty_information   TEXT,
  shipping_information   TEXT,
  availability_status    TEXT,
  return_policy          TEXT,
  minimum_order_quantity INTEGER,
  thumbnail              TEXT,
  tags                   JSONB,
  dimensions             JSONB,
  reviews                JSONB,
  images                 JSONB,
  meta                   JSONB,
  raw                    JSONB,
  updated_at             TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS carts (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity   INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id                 SERIAL PRIMARY KEY,
  user_id            INTEGER REFERENCES users(id),
  status             TEXT NOT NULL DEFAULT 'created',
  total              NUMERIC NOT NULL,
  currency           TEXT NOT NULL,
  items              JSONB NOT NULL,
  barion_payment_id  TEXT,
  payment_request_id TEXT UNIQUE,
  created_at         TIMESTAMPTZ DEFAULT now(),
  updated_at         TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_barion ON orders(barion_payment_id);
`;

// ---- Default userek ----
// Felulirhato kornyezeti valtozoval is, de alapbol a kert ket user jon letre.
const DEFAULT_USERS = [
  {
    username: process.env.ADMIN_USER || 'admin',
    password: process.env.ADMIN_PASS || 'admin',
    role: 'admin',
  },
  {
    username: process.env.USER_USER || 'v',
    password: process.env.USER_PASS || 'v123',
    role: 'user',
  },
];

async function seedUsers() {
  for (const u of DEFAULT_USERS) {
    const hash = await bcrypt.hash(u.password, 10);
    await pool.query(
      `INSERT INTO users (username, password_hash, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (username) DO NOTHING`,
      [u.username, hash, u.role]
    );
  }
  console.log('[db] Default userek rendben (admin, v).');
}

const s = (v) => (v === undefined || v === null ? null : JSON.stringify(v));

// dummyjson termek -> DB sor beszuras (upsert)
async function insertProduct(p) {
  await pool.query(
    `INSERT INTO products
      (id, title, description, category, price, discount_percentage, rating, stock,
       brand, sku, weight, warranty_information, shipping_information, availability_status,
       return_policy, minimum_order_quantity, thumbnail, tags, dimensions, reviews, images, meta, raw)
     VALUES
      ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
     ON CONFLICT (id) DO UPDATE SET
       title=EXCLUDED.title, description=EXCLUDED.description, category=EXCLUDED.category,
       price=EXCLUDED.price, discount_percentage=EXCLUDED.discount_percentage, rating=EXCLUDED.rating,
       stock=EXCLUDED.stock, brand=EXCLUDED.brand, sku=EXCLUDED.sku, weight=EXCLUDED.weight,
       warranty_information=EXCLUDED.warranty_information, shipping_information=EXCLUDED.shipping_information,
       availability_status=EXCLUDED.availability_status, return_policy=EXCLUDED.return_policy,
       minimum_order_quantity=EXCLUDED.minimum_order_quantity, thumbnail=EXCLUDED.thumbnail,
       tags=EXCLUDED.tags, dimensions=EXCLUDED.dimensions, reviews=EXCLUDED.reviews,
       images=EXCLUDED.images, meta=EXCLUDED.meta, raw=EXCLUDED.raw, updated_at=now()`,
    [
      p.id, p.title, p.description, p.category, p.price, p.discountPercentage, p.rating, p.stock,
      p.brand, p.sku, p.weight, p.warrantyInformation, p.shippingInformation, p.availabilityStatus,
      p.returnPolicy, p.minimumOrderQuantity, p.thumbnail,
      s(p.tags), s(p.dimensions), s(p.reviews), s(p.images), s(p.meta), s(p),
    ]
  );
}

// dummyjson-rol az OSSZES termek behuzasa (limit=0 -> minden)
export async function seedProductsFromDummyJson({ force = false } = {}) {
  const url = process.env.PRODUCTS_SOURCE_URL || 'https://dummyjson.com/products?limit=0';

  if (!force) {
    const { rows } = await pool.query('SELECT COUNT(*)::int AS c FROM products');
    if (rows[0].c > 0) {
      console.log(`[db] Mar van ${rows[0].c} termek, kihagyom a seedelest (force-szal ujrahuzhato).`);
      return rows[0].c;
    }
  }

  console.log(`[db] Termekek letoltese: ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`dummyjson letoltes hiba: HTTP ${res.status}`);
  const data = await res.json();
  const products = data.products || [];

  for (const p of products) {
    await insertProduct(p);
  }
  console.log(`[db] ${products.length} termek beszurva/frissitve.`);
  return products.length;
}

// Indulaskor lefuto inicializalas
export async function initDb() {
  await pool.query(SCHEMA_SQL);
  console.log('[db] Sema rendben.');
  await seedUsers();
  try {
    await seedProductsFromDummyJson();
  } catch (err) {
    console.error('[db] Termek seedeles sikertelen (a szerver tovabb indul):', err.message);
  }
}
