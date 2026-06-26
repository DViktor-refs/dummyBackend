// Termek vegpontok (lista, kereses, kategoriak, admin CRUD, ujraseed)
import express from 'express';
import { pool, seedProductsFromDummyJson } from '../db.js';
import { requireAuth, requireAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

// DB sor -> dummyjson-szeru (camelCase) objektum, minden mezovel
function rowToProduct(r) {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category,
    price: r.price !== null ? Number(r.price) : null,
    discountPercentage: r.discount_percentage !== null ? Number(r.discount_percentage) : null,
    rating: r.rating !== null ? Number(r.rating) : null,
    stock: r.stock,
    tags: r.tags,
    brand: r.brand,
    sku: r.sku,
    weight: r.weight !== null ? Number(r.weight) : null,
    dimensions: r.dimensions,
    warrantyInformation: r.warranty_information,
    shippingInformation: r.shipping_information,
    availabilityStatus: r.availability_status,
    reviews: r.reviews,
    returnPolicy: r.return_policy,
    minimumOrderQuantity: r.minimum_order_quantity,
    meta: r.meta,
    images: r.images,
    thumbnail: r.thumbnail,
  };
}

// GET /api/products?limit=&skip=&q=&category=&sortBy=&order=
router.get('/', async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 30, 200);
  const skip = parseInt(req.query.skip) || 0;
  const q = (req.query.q || '').trim();
  const category = (req.query.category || '').trim();

  // engedelyezett rendezo oszlopok (SQL injection ellen)
  const sortCols = { title: 'title', price: 'price', rating: 'rating', stock: 'stock', id: 'id' };
  const sortBy = sortCols[req.query.sortBy] || 'id';
  const order = (req.query.order || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';

  const where = [];
  const params = [];
  if (q) {
    params.push(`%${q}%`);
    where.push(`(title ILIKE $${params.length} OR description ILIKE $${params.length} OR brand ILIKE $${params.length})`);
  }
  if (category) {
    params.push(category);
    where.push(`category = $${params.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const totalRes = await pool.query(`SELECT COUNT(*)::int AS c FROM products ${whereSql}`, params);
  const total = totalRes.rows[0].c;

  params.push(limit);
  params.push(skip);
  const { rows } = await pool.query(
    `SELECT * FROM products ${whereSql} ORDER BY ${sortBy} ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  res.json({ products: rows.map(rowToProduct), total, skip, limit });
});

// GET /api/products/categories  (listanak az ID elott kell lennie)
router.get('/categories', async (_req, res) => {
  const { rows } = await pool.query(
    'SELECT DISTINCT category FROM products WHERE category IS NOT NULL ORDER BY category'
  );
  res.json(rows.map((r) => r.category));
});

// GET /api/products/category/:category
router.get('/category/:category', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM products WHERE category = $1 ORDER BY id',
    [req.params.category]
  );
  res.json({ products: rows.map(rowToProduct), total: rows.length });
});

// GET /api/products/:id
router.get('/:id', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM products WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Termek nem talalhato.' });
  res.json(rowToProduct(rows[0]));
});

// --- Admin: ujraseedeles dummyjson-rol ---
// POST /api/products/reseed
router.post('/reseed', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const count = await seedProductsFromDummyJson({ force: true });
    res.json({ ok: true, count });
  } catch (err) {
    res.status(502).json({ error: 'Seedeles sikertelen', detail: err.message });
  }
});

// --- Admin: uj termek ---
// POST /api/products
router.post('/', requireAuth, requireAdmin, async (req, res) => {
  const p = req.body || {};
  if (!p.id || !p.title) return res.status(400).json({ error: 'id es title kotelezo.' });
  const s = (v) => (v === undefined || v === null ? null : JSON.stringify(v));
  try {
    await pool.query(
      `INSERT INTO products (id, title, description, category, price, discount_percentage,
        rating, stock, brand, sku, weight, thumbnail, tags, dimensions, reviews, images, meta, raw)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        p.id, p.title, p.description || null, p.category || null, p.price ?? null,
        p.discountPercentage ?? null, p.rating ?? null, p.stock ?? 0, p.brand || null,
        p.sku || null, p.weight ?? null, p.thumbnail || null,
        s(p.tags), s(p.dimensions), s(p.reviews || []), s(p.images || []), s(p.meta), s(p),
      ]
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Ez az id mar letezik.' });
    res.status(500).json({ error: err.message });
  }
});

// --- Admin: termek modositas (reszleges) ---
// PUT /api/products/:id
router.put('/:id', requireAuth, requireAdmin, async (req, res) => {
  const allowed = {
    title: 'title', description: 'description', category: 'category', price: 'price',
    stock: 'stock', brand: 'brand', thumbnail: 'thumbnail',
  };
  const sets = [];
  const params = [];
  for (const [key, col] of Object.entries(allowed)) {
    if (req.body[key] !== undefined) {
      params.push(req.body[key]);
      sets.push(`${col} = $${params.length}`);
    }
  }
  if (!sets.length) return res.status(400).json({ error: 'Nincs modositando mezo.' });
  params.push(req.params.id);
  const { rows } = await pool.query(
    `UPDATE products SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`,
    params
  );
  if (!rows[0]) return res.status(404).json({ error: 'Termek nem talalhato.' });
  res.json(rowToProduct(rows[0]));
});

// --- Admin: termek torles ---
// DELETE /api/products/:id
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
  const r = await pool.query('DELETE FROM products WHERE id = $1', [req.params.id]);
  if (r.rowCount === 0) return res.status(404).json({ error: 'Termek nem talalhato.' });
  res.json({ ok: true });
});

export default router;
