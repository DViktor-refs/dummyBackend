// Belepesi pont
import 'dotenv/config';
import express from 'express';
import cors from 'cors';

import { initDb } from './db.js';
import { getPaymentState } from './barion.js';
import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import cartRoutes from './routes/cart.js';
import orderRoutes from './routes/orders.js';
import paymentRoutes from './routes/payment.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// API dokumentacio / health
app.get('/', (_req, res) => {
  res.json({
    name: 'Webshop backend',
    status: 'ok',
    endpoints: {
      auth: ['POST /api/auth/login', 'POST /api/auth/register', 'GET /api/auth/me'],
      products: [
        'GET /api/products',
        'GET /api/products/categories',
        'GET /api/products/category/:category',
        'GET /api/products/:id',
        'POST /api/products (admin)',
        'PUT /api/products/:id (admin)',
        'DELETE /api/products/:id (admin)',
        'POST /api/products/reseed (admin)',
      ],
      cart: ['GET /api/cart', 'POST /api/cart', 'PUT /api/cart/:productId', 'DELETE /api/cart/:productId', 'DELETE /api/cart'],
      orders: ['POST /api/orders/checkout', 'GET /api/orders', 'GET /api/orders/:id'],
      payment: ['GET|POST /api/payment/callback', 'GET /api/payment/status/:orderId'],
    },
  });
});

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payment', paymentRoutes);

// Egyszeru visszatero oldal a Barion fizetes utan (ha nincs kulon frontend).
// Barion ide iranyitja vissza a bongeszet: ?paymentId=...
app.get('/payment-result', async (req, res) => {
  const paymentId = req.query.paymentId;
  let status = 'ismeretlen';
  if (paymentId) {
    try {
      const state = await getPaymentState(paymentId);
      status = state.Status || 'ismeretlen';
    } catch {
      status = 'nem sikerult lekerdezni';
    }
  }
  res
    .type('html')
    .send(`<!doctype html><html lang="hu"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Fizetes eredmenye</title>
      <style>body{font-family:system-ui,sans-serif;max-width:480px;margin:80px auto;text-align:center;color:#222}
      .s{font-size:1.4rem;font-weight:600;margin:1rem 0}</style></head>
      <body><h1>Fizetes eredmenye</h1>
      <div class="s">Allapot: ${status}</div>
      <p>Payment ID: ${paymentId || '-'}</p>
      <p>Ezt az oldalt lecserelheted a sajat frontendedre a FRONTEND_URL valtozoval.</p>
      </body></html>`);
});

// 404
app.use((_req, res) => res.status(404).json({ error: 'Nincs ilyen vegpont.' }));

// Hibakezelo
app.use((err, _req, res, _next) => {
  console.error('[error]', err);
  res.status(500).json({ error: 'Szerverhiba', detail: err.message });
});

const PORT = process.env.PORT || 3000;

initDb()
  .then(() => {
    app.listen(PORT, () => console.log(`[server] Fut: http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('[server] Inditas sikertelen (DB):', err.message);
    process.exit(1);
  });
