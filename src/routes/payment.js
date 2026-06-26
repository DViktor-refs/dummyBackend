// Barion callback (IPN) + fizetes statusz lekerdezes + visszateres oldal
import express from 'express';
import { pool } from '../db.js';
import { getPaymentState, mapBarionStatus } from '../barion.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = express.Router();

// Barion IPN callback. Barion ?paymentId=... -el hivja (GET es POST is lehet).
// Itt lekerdezzuk az igazi allapotot es frissitjuk a rendelest.
async function handleCallback(req, res) {
  const paymentId = req.query.paymentId || req.body?.paymentId;
  if (!paymentId) return res.status(400).send('Hianyzo paymentId');

  try {
    const state = await getPaymentState(paymentId);
    const newStatus = mapBarionStatus(state.Status);

    const upd = await pool.query(
      `UPDATE orders SET status = $1, updated_at = now()
       WHERE barion_payment_id = $2 RETURNING id, user_id`,
      [newStatus, paymentId]
    );

    // Sikeres fizetes -> a user kosarat uritjuk
    if (newStatus === 'paid' && upd.rows[0]) {
      await pool.query('DELETE FROM carts WHERE user_id = $1', [upd.rows[0].user_id]);
    }

    // Barionnak eleg a 200-as valasz
    res.status(200).send('OK');
  } catch (err) {
    console.error('[payment] callback hiba:', err.message);
    // 200-at kuldunk, hogy a Barion ne probalkozzon vegtelenul; a hibat logoljuk
    res.status(200).send('OK');
  }
}

router.get('/callback', handleCallback);
router.post('/callback', handleCallback);

// GET /api/payment/status/:orderId  (bejelentkezve) -> elo allapot lekerdezes
router.get('/status/:orderId', requireAuth, async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM orders WHERE id = $1 AND user_id = $2',
    [req.params.orderId, req.user.id]
  );
  const order = rows[0];
  if (!order) return res.status(404).json({ error: 'Rendeles nem talalhato.' });

  let barionStatus = null;
  if (order.barion_payment_id) {
    try {
      const state = await getPaymentState(order.barion_payment_id);
      barionStatus = state.Status;
      const mapped = mapBarionStatus(state.Status);
      if (mapped !== order.status) {
        await pool.query('UPDATE orders SET status = $1, updated_at = now() WHERE id = $2', [
          mapped, order.id,
        ]);
        order.status = mapped;
      }
    } catch {
      /* ha nem elerheto a Barion, a tarolt allapotot adjuk vissza */
    }
  }
  res.json({ orderId: order.id, status: order.status, barionStatus, total: order.total, currency: order.currency });
});

export default router;
