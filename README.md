# Webshop backend

Node.js + Express + PostgreSQL backend egy webshophoz. Tartalmaz:

- **User authentikaciot** (JWT). Ket default user: `admin/admin` (admin) es `v/v123` (sima user).
- **Barion fizetest** (Smart Gateway, `Payment/Start` + callback + allapot lekerdezes).
- **Termekeket a dummyjson-rol** – induláskor letolti az **osszes** terméket (`https://dummyjson.com/products?limit=0`) minden mezojevel (nev, ar, kategoria, keszlet, reviews, tags, dimensions, meta, kepek, stb.).
- **Kosar** es **rendeles** kezelest.
- Kesz **Railway** deployra (GitHub-rol importalhato).

---

## Gyors osszefoglalo a vegpontokrol

| Metodus | Utvonal | Leiras | Auth |
|--------|---------|--------|------|
| POST | `/api/auth/login` | Bejelentkezes, JWT tokent ad vissza | – |
| POST | `/api/auth/register` | Uj (sima) user | – |
| GET | `/api/auth/me` | Aktualis user | token |
| GET | `/api/products` | Lista (`?limit=&skip=&q=&category=&sortBy=&order=`) | – |
| GET | `/api/products/categories` | Kategoriak | – |
| GET | `/api/products/category/:cat` | Kategoria szerinti lista | – |
| GET | `/api/products/:id` | Egy termek minden mezovel | – |
| POST | `/api/products` | Uj termek | admin |
| PUT | `/api/products/:id` | Termek modositas | admin |
| DELETE | `/api/products/:id` | Termek torles | admin |
| POST | `/api/products/reseed` | Ujratoltes dummyjson-rol | admin |
| GET | `/api/cart` | Kosar tartalma | token |
| POST | `/api/cart` | `{productId, quantity}` hozzaadas | token |
| PUT | `/api/cart/:productId` | `{quantity}` beallitas | token |
| DELETE | `/api/cart/:productId` | Termek torlese a kosarbol | token |
| DELETE | `/api/cart` | Kosar urites | token |
| POST | `/api/orders/checkout` | Rendeles + Barion fizetes inditasa | token |
| GET | `/api/orders` | Sajat rendelesek | token |
| GET | `/api/orders/:id` | Egy rendeles | token |
| GET\|POST | `/api/payment/callback` | Barion IPN callback (a Barion hivja) | – |
| GET | `/api/payment/status/:orderId` | Fizetes elo allapota | token |

A tokent igy kuldd: `Authorization: Bearer <token>`.

---

## 1. Helyi futtatas

```bash
npm install
cp .env.example .env      # toltsd ki az ertekeket (lasd lent)
npm start
```

Szukseged lesz egy futo PostgreSQL-re, es a `DATABASE_URL`-t be kell allitani
(`postgres://user:pass@localhost:5432/webshop`). Inditaskor a backend
automatikusan letrehozza a tablakat, beteszi a ket usert, es letolti a termekeket.

Teszt login:
```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin"}'
```

---

## 2. Deploy Railway-re (GitHub-rol)

1. **Tedd fel GitHubra** ezt a mappat (uj repo, push).
2. Railway: **New Project -> Deploy from GitHub repo**, valaszd ki a repot.
3. A projektben kattints **+ New -> Database -> PostgreSQL**.
   Ez automatikusan letrehoz egy `DATABASE_URL` valtozot – kosd ossze a backend
   service-szel (Railway altalaban felajanlja, vagy a Variables fulon
   hivatkozd: `${{Postgres.DATABASE_URL}}`).
4. A backend service **Variables** fulen allitsd be a tobbi valtozot (lasd lent).
5. Az elso deploy utan a service kap egy domaint (Settings -> Networking ->
   Generate Domain). Ezt a domaint masold be a **`BASE_URL`** valtozoba
   (pl. `https://webshop-backend-production.up.railway.app`), majd **redeploy**.
   Erre azert van szukseg, hogy a Barion vissza tudjon hivni.

A build-rol nem kell gondoskodnod: a `railway.json` Nixpacks-szel build-el es
`npm start`-tal indit. A `PORT`-ot a Railway adja.

---

## 3. Kornyezeti valtozok

Lasd `.env.example`. A legfontosabbak:

| Valtozo | Mire jo |
|---------|---------|
| `DATABASE_URL` | PostgreSQL kapcsolat (Railway Postgres adja) |
| `PGSSL` | `true` ha kulso/publikus DB URL-t hasznalsz; Railway belso halozatan `false` |
| `JWT_SECRET` | Hosszu veletlen string. Generalas: `openssl rand -hex 32` |
| `BARION_POSKEY` | A boltod POSKey-e a Barion fiokbol |
| `BARION_PAYEE` | A boltod email cime (ide erkezik a penz) |
| `BARION_ENV` | `test` (sandbox) vagy `prod` (eles) |
| `CURRENCY` | `HUF`, `EUR`, `USD`, `CZK` (HUF-nal egesz osszegek) |
| `BASE_URL` | A backend publikus URL-je (a callbackhez) |
| `FRONTEND_URL` | Ide ter vissza a vasarlo fizetes utan (opcionalis) |

A default usereket felulirhatod: `ADMIN_USER/ADMIN_PASS`, `USER_USER/USER_PASS`.

---

## 4. Barion beallitas

Te mar beallitottad a POSKey-t es az emailt a Barionban. Itt csak ezt kell tenned:

- `BARION_POSKEY` = a boltod POSKey-e.
- `BARION_PAYEE` = a boltod email cime.
- `BARION_ENV` = eloszor `test` (sandbox-szal teszteld), elesben `prod`.

A fizetesi folyamat:

1. A vasarlo bejelentkezik, kosarba tesz, majd hivod a
   `POST /api/orders/checkout`-ot. Valasz: `{ orderId, gatewayUrl, paymentId }`.
2. A frontend **atiranyitja a vasarlot a `gatewayUrl`-re** (ez a Barion fizeto oldal).
3. Fizetes utan a Barion **visszahivja** a `BASE_URL` + `/api/payment/callback`
   cimet, a backend lekerdezi az allapotot, es frissiti a rendelest
   (`paid`, `canceled`, `expired`...). Sikeres fizetesnel uriti a kosarat.
4. A vasarlo bongeszoje a `FRONTEND_URL`-re (vagy a beepitett `/payment-result`
   oldalra) ter vissza.

> **Megjegyzes az arakrol:** a dummyjson arak kicsik (pl. 9.99). Ha `CURRENCY=HUF`,
> a rendszer egesz szamra kerekiti az osszegeket (a Barion HUF-nal egesz osszeget
> var). Eleshez erdemes a sajat araidat felvinni (admin termek vegpontokkal),
> vagy USD/EUR penznemet hasznalni.

---

## 5. Adatmodell (rovid)

- `users` – id, username, password_hash (bcrypt), role, email
- `products` – minden dummyjson mezo kulon oszlopban + a teljes eredeti objektum a `raw` (jsonb) oszlopban
- `carts` – user_id, product_id, quantity
- `orders` – user_id, status, total, currency, items (jsonb), barion_payment_id

---

## 6. Frontend (minimal)

A `frontend/index.html` egy onallo, build nelkuli oldal (vanilla JS). Funkciok:
belepes, termek-racs kepekkel, kosar, es Barion fizetes inditasa.

**Belepes:** csak **admin** szerep enged tovabb. A `v/v123` user a backendben
ervenyes, de a frontend nem engedi be (a `Csak admin felhasznalo lephet be ide.`
uzenetet kapja). Belepes: `admin / admin`.

Hasznalat:

1. Inditsd el a backendet (lokalisan vagy Railway-en).
2. Nyisd meg a `frontend/index.html`-t bongeszoben (dupla katt, vagy hosztold barhol).
3. A belepo kepernyon a *Backend URL beallitasa* alatt add meg a backend cimet
   (pl. a Railway domain). Lokalis backendnel ez alapbol `http://localhost:3000`.
4. Lepj be `admin / admin`-nal, rakj a kosarba, majd *Fizetes (Barion)* ->
   a rendszer atiranyit a Barion fizeto oldalra.

> A frontend a backend CORS-ara epul (mar engedelyezve van). Ha a `file://`
> megnyitas a bongeszodben gondot okoz, hosztold egy egyszeru szerverrol
> (pl. `npx serve frontend`), vagy tedd ki ugyanarra a domainre, mint a backend.
> A penznem feliratot a fajl tetejen a `CURRENCY` allandoval allithatod (HUF -> "Ft").

---

## Megjegyzes

Ez egy backend (REST API). Frontend nincs hozza – a `gatewayUrl`-re iranyitast
es a megjelenitest a sajat frontended (vagy egy mobil app) vegzi. A
`/payment-result` egy minimal beepitett oldal, csak hogy fizetes utan legyen mit
mutatni, ha meg nincs frontended.
