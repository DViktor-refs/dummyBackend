// Barion Smart Gateway integracio
// Doksi: https://docs.barion.com/Payment-Start-v2 , https://docs.barion.com/Payment-GetPaymentState-v2

const BASE =
  process.env.BARION_ENV === 'prod'
    ? 'https://api.barion.com'
    : 'https://api.test.barion.com'; // alapbol a TESZT kornyezet

export function getBarionEnv() {
  return process.env.BARION_ENV === 'prod' ? 'prod' : 'test';
}

// HUF-nal egesz szam kell, mas devizanal 2 tizedes
export function roundAmount(value, currency) {
  if (currency === 'HUF') return Math.round(value);
  return Math.round(value * 100) / 100;
}

// Fizetes inditasa. Visszaadja: { PaymentId, GatewayUrl, ... }
export async function startPayment({ order, payerEmail, redirectUrl, callbackUrl }) {
  const posKey = process.env.BARION_POSKEY;
  const payee = process.env.BARION_PAYEE;
  if (!posKey) throw new Error('BARION_POSKEY nincs beallitva.');
  if (!payee) throw new Error('BARION_PAYEE (bolt email) nincs beallitva.');

  const items = order.items.map((it) => {
    const unitPrice = roundAmount(it.price, order.currency);
    return {
      Name: String(it.title).slice(0, 250),
      Description: String(it.title).slice(0, 500),
      Quantity: it.quantity,
      Unit: 'db',
      UnitPrice: unitPrice,
      ItemTotal: roundAmount(unitPrice * it.quantity, order.currency),
    };
  });

  // A tranzakcio osszege = a tetelek osszege (kulonben Barion elutasitja)
  const transactionTotal = roundAmount(
    items.reduce((s, i) => s + i.ItemTotal, 0),
    order.currency
  );

  const body = {
    POSKey: posKey,
    PaymentType: 'Immediate',
    GuestCheckOut: true,
    FundingSources: ['All'],
    PaymentRequestId: order.payment_request_id,
    PayerHint: payerEmail || undefined,
    Locale: process.env.BARION_LOCALE || 'hu-HU',
    Currency: order.currency,
    RedirectUrl: redirectUrl,
    CallbackUrl: callbackUrl,
    Transactions: [
      {
        POSTransactionId: `order-${order.id}`,
        Payee: payee,
        Total: transactionTotal,
        Items: items,
      },
    ],
  };

  const res = await fetch(`${BASE}/v2/Payment/Start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok || (Array.isArray(data.Errors) && data.Errors.length > 0)) {
    const detail = data.Errors ? JSON.stringify(data.Errors) : `HTTP ${res.status}`;
    throw new Error(`Barion Start hiba: ${detail}`);
  }
  return data; // { PaymentId, Status, GatewayUrl, QRUrl, ... }
}

// Fizetes allapotanak lekerdezese
export async function getPaymentState(paymentId) {
  const posKey = process.env.BARION_POSKEY;
  const url = `${BASE}/v2/Payment/GetPaymentState?POSKey=${encodeURIComponent(posKey)}&PaymentId=${encodeURIComponent(paymentId)}`;
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Barion GetPaymentState hiba: HTTP ${res.status}`);
  return data; // { Status: 'Succeeded' | 'Canceled' | ... }
}

// Barion statusz -> sajat order statusz
export function mapBarionStatus(barionStatus) {
  switch (barionStatus) {
    case 'Succeeded':
      return 'paid';
    case 'Canceled':
      return 'canceled';
    case 'Expired':
      return 'expired';
    case 'Failed':
      return 'failed';
    case 'PartiallySucceeded':
      return 'partially_paid';
    default:
      return 'pending'; // Prepared / Started / InProgress / Reserved / Authorized
  }
}
