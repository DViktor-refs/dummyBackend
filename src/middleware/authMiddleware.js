// JWT ellenorzo middleware-ek
import jwt from 'jsonwebtoken';

export const JWT_SECRET =
  process.env.JWT_SECRET ||
  'fejlesztoi-titkos-kulcs-VALTOZTASD-MEG-productionben';

if (!process.env.JWT_SECRET) {
  console.warn('[auth] FIGYELEM: JWT_SECRET nincs beallitva, fejlesztoi kulcsot hasznalok. Allitsd be productionben!');
}

// Bejelentkezes szukseges
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: 'Hianyzo token. Kuldj Authorization: Bearer <token> fejlecet.' });
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Ervenytelen vagy lejart token.' });
  }
}

// Csak admin
export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Ehhez admin jogosultsag kell.' });
  }
  next();
}
