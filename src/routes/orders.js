// Rendelesek + checkout (Barion fizetes inditasa)
import express from 'express';
import crypto from 'crypto';
import { pool } from '../db.js';
import { getCart } from './cart.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { startPayment, roundAmount } from '../barion.js';

const router = express.Router();
router.use(requireAuth);

// A backend publikus URL-je (Barion ide hivja vissza a callbacket).
// Railway-en allitsd be BASE_URL-nek a publikus domaint, kulonben a keresbol probaljuk.
function baseUrl(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol;
  return `${proto}://${req.get('host')}`;
}

// POST /api/orders/checkout
// A user kosarabol rendelest keszit, majd Barion fizetest indit.
// Valasz: { orderId, gatewayUrl, paymentId }
router.post('/checkout', async (req, res) => {
  const cart = await getCart(req.user.id);
  if (!cart.items.length) {
    return res.status(400).json({ error: 'A kosar ures.' });
  }

  const currency = process.env.CURRENCY || 'HUF';
  const items = cart.items.map((i) => ({
    productId: i.productId,
    title: i.title,
    price: i.price,
    quantity: i.quantity,
  }));
  const total = roundAmount(
    items.reduce((s, i) => s + roundAmount(i.price, currency) * i.quantity, 0),
    currency
  );
  const paymentRequestId = crypto.randomUUID();

  // 1) Rendeles rogzitese 'created' allapotban
  const orderRes = await pool.query(
    `INSERT INTO orders (user_id, status, total, currency, items, payment_request_id)
     VALUES ($1, 'created', $2, $3, $4, $5)
     RETURNING *`,
    [req.user.id, total, currency, JSON.stringify(items), paymentRequestId]
  );
  const order = orderRes.rows[0];
  order.items = items;

  // 2) Barion fizetes inditasa
  const base = baseUrl(req);
  const redirectUrl = process.env.FRONTEND_URL || `${base}/payment-result`;
  const callbackUrl = `${base}/api/payment/callback`;

  // a user emailje (regisztracional megadhato) a fizeteshez
  const userRow = await pool.query('SELECT email FROM users WHERE id = $1', [req.user.id]);
  const payerEmail = userRow.rows[0]?.email || process.env.BARION_PAYEE;

  try {
    const payment = await startPayment({ order, payerEmail, redirectUrl, callbackUrl });
    await pool.query(
      `UPDATE orders SET status = 'pending', barion_payment_id = $1, updated_at = now() WHERE id = $2`,
      [payment.PaymentId, order.id]
    );
    res.status(201).json({
      orderId: order.id,
      paymentId: payment.PaymentId,
      gatewayUrl: payment.GatewayUrl, // IDE kell atiranyitani a vasarlot
      total,
      currency,
    });
  } catch (err) {
    await pool.query(
      `UPDATE orders SET status = 'payment_init_failed', updated_at = now() WHERE id = $1`,
      [order.id]
    );
    res.status(502).json({ error: 'Fizetes inditasa sikertelen.', detail: err.message, orderId: order.id });
  }
});

// GET /api/orders  -> sajat rendelesek
router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC',
    [req.user.id]
  );
  res.json(rows);
});

// GET /api/orders/:id  -> egy rendeles (csak sajat)
router.get('/:id', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM orders WHERE id = $1 AND user_id = $2',
    [req.params.id, req.user.id]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Rendeles nem talalhato.' });
  res.json(rows[0]);
});

export default router;
