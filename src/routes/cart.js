// Kosar vegpontok (mind bejelentkezeshez kotott)
import express from 'express';
import { pool } from '../db.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = express.Router();
router.use(requireAuth);

// Kosar osszeallitasa termek-adatokkal + osszegekkel
async function getCart(userId) {
  const { rows } = await pool.query(
    `SELECT c.product_id, c.quantity, p.title, p.price, p.thumbnail, p.stock
       FROM carts c
       JOIN products p ON p.id = c.product_id
      WHERE c.user_id = $1
      ORDER BY c.created_at`,
    [userId]
  );
  const items = rows.map((r) => {
    const price = Number(r.price);
    return {
      productId: r.product_id,
      title: r.title,
      thumbnail: r.thumbnail,
      price,
      quantity: r.quantity,
      lineTotal: Math.round(price * r.quantity * 100) / 100,
      stock: r.stock,
    };
  });
  const total = Math.round(items.reduce((s, i) => s + i.lineTotal, 0) * 100) / 100;
  const count = items.reduce((s, i) => s + i.quantity, 0);
  return { items, total, count };
}

// GET /api/cart
router.get('/', async (req, res) => {
  res.json(await getCart(req.user.id));
});

// POST /api/cart  { productId, quantity }  -> hozzaad / mennyiseget novel
router.post('/', async (req, res) => {
  const productId = parseInt(req.body.productId);
  const quantity = parseInt(req.body.quantity) || 1;
  if (!productId || quantity < 1) {
    return res.status(400).json({ error: 'productId kotelezo, quantity >= 1.' });
  }
  const prod = await pool.query('SELECT id FROM products WHERE id = $1', [productId]);
  if (!prod.rowCount) return res.status(404).json({ error: 'Termek nem letezik.' });

  await pool.query(
    `INSERT INTO carts (user_id, product_id, quantity)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, product_id)
     DO UPDATE SET quantity = carts.quantity + EXCLUDED.quantity`,
    [req.user.id, productId, quantity]
  );
  res.status(201).json(await getCart(req.user.id));
});

// PUT /api/cart/:productId  { quantity }  -> fix mennyiseg beallitasa
router.put('/:productId', async (req, res) => {
  const quantity = parseInt(req.body.quantity);
  if (!quantity || quantity < 1) {
    return res.status(400).json({ error: 'quantity >= 1 szukseges (toroleshez hasznald a DELETE-et).' });
  }
  const r = await pool.query(
    'UPDATE carts SET quantity = $1 WHERE user_id = $2 AND product_id = $3',
    [quantity, req.user.id, req.params.productId]
  );
  if (!r.rowCount) return res.status(404).json({ error: 'Ez a termek nincs a kosaradban.' });
  res.json(await getCart(req.user.id));
});

// DELETE /api/cart/:productId
router.delete('/:productId', async (req, res) => {
  await pool.query('DELETE FROM carts WHERE user_id = $1 AND product_id = $2', [
    req.user.id, req.params.productId,
  ]);
  res.json(await getCart(req.user.id));
});

// DELETE /api/cart  -> kosar urites
router.delete('/', async (req, res) => {
  await pool.query('DELETE FROM carts WHERE user_id = $1', [req.user.id]);
  res.json(await getCart(req.user.id));
});

export { getCart };
export default router;
