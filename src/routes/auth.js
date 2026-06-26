// Authentikacios vegpontok: login, register, me
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db.js';
import { requireAuth, JWT_SECRET } from '../middleware/authMiddleware.js';

const router = express.Router();

function makeToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'username es password kotelezo.' });
  }
  const { rows } = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Hibas felhasznalonev vagy jelszo.' });
  }
  res.json({
    token: makeToken(user),
    user: { id: user.id, username: user.username, role: user.role },
  });
});

// POST /api/auth/register  (uj sima user)
router.post('/register', async (req, res) => {
  const { username, password, email } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'username es password kotelezo.' });
  }
  const exists = await pool.query('SELECT 1 FROM users WHERE username = $1', [username]);
  if (exists.rowCount > 0) {
    return res.status(409).json({ error: 'Ez a felhasznalonev mar foglalt.' });
  }
  const hash = await bcrypt.hash(password, 10);
  const { rows } = await pool.query(
    `INSERT INTO users (username, password_hash, role, email)
     VALUES ($1, $2, 'user', $3)
     RETURNING id, username, role`,
    [username, hash, email || null]
  );
  res.status(201).json({ token: makeToken(rows[0]), user: rows[0] });
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, username, role, email, created_at FROM users WHERE id = $1',
    [req.user.id]
  );
  if (!rows[0]) return res.status(404).json({ error: 'User nem talalhato.' });
  res.json(rows[0]);
});

export default router;
