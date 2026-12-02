// KN Physio Go phase 4, from the admin app: proof of payment on Today, checking it, recording the payment, or replying
// that it wasn't received.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/go-payments.cjs
const { createRequire } = require('node:module');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const req = createRequire(execSync('npm root -g').toString().trim() + '/');
const { chromium } = req('playwright');
const { createFakeSupabase } = require('./fakeSupabase.cjs');

const BASE = process.env.APP_URL || 'http://localhost:4173/';
const OUT = 'screenshots';
const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function check(cond, msg) {
  if (!cond) throw new Error('CHECK FAILED: ' + msg);
  console.log('  ok  ' + msg);
}

async function open(browser, as, viewport) {
  const fake = createFakeSupabase({ today, as });
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, serviceWorkers: 'block' });
  await ctx.route('https://fake.supabase.co/**', async (route) => {
    const r = route.request();
    const res = fake.handle({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData(), bodyBuffer: r.postDataBuffer() });
    await route.fulfill({ status: res.status, contentType: res.contentType ?? 'application/json', body: res.body, headers: res.headers });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (dlg) => dlg.accept());
  await page.goto(BASE + '#/');
  await page.getByLabel('Email').fill(`${as}@example.com`);
  await page.getByLabel('Password').fill('secret-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }).waitFor();
  return { ctx, page, fake, errors };
}

async function newPatient(page, first, last, phone) {
  await page.goto(BASE + '#/patients/new');
  await page.getByLabel('First name').fill(first);
  await page.getByLabel('Surname').fill(last);
  await page.getByLabel('Cellphone').fill(phone);
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByRole('heading', { name: `${first} ${last}` }).waitFor();
  return page.url().split('#/patients/')[1];
}

const ymd = (n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };

function seedInvoice(fake, patientId, number, total) {
  const id = require('node:crypto').randomUUID();
  fake.db.invoices.push({ id, seq: Number(number.slice(-4)), number, status: 'issued', patient_id: patientId, encounter_id: null, bill_to: 'patient', membership_id: null,
    patient_snapshot: null, membership_snapshot: null, seller_snapshot: null, issue_date: ymd(10), due_date: ymd(3), notes: null, vat_rate_bp: 0,
    subtotal_cents: total, vat_cents: 0, total_cents: total, void_reason: null, voided_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  return id;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  console.log('reception, phone');
  const { ctx, page, fake, errors } = await open(browser, 'reception', { width: 390, height: 844 });
  const thabo = await newPatient(page, 'Thabo', 'Molefe', '082 123 4567');
  const lerato = await newPatient(page, 'Lerato', 'Dlamini', '073 000 0003');
  const inv1 = seedInvoice(fake, thabo, 'INV-0001', 65000);
  const inv2 = seedInvoice(fake, lerato, 'INV-0002', 52000);
  fake.addProof({ patient_id: thabo, invoice_id: inv1, amount_cents: 65000, paid_on: ymd(1), reference: 'INV-0001', note: 'Paid from my FNB app' });
  fake.addProof({ patient_id: lerato, invoice_id: inv2, amount_cents: 50000, paid_on: ymd(0), reference: 'Dlamini knee' });

  await page.goto(BASE + '#/');
  await page.reload();
  await page.getByText('2 proofs of payment to check').waitFor();
  check(true, 'Today shows proof of payment waiting');
  await page.getByText('2 proofs of payment to check').click();
  await page.getByRole('heading', { name: 'Proof of payment' }).waitFor();
  check((await page.locator('.request-card').count()) === 2, 'both listed');
  const lc = page.getByRole('article', { name: 'Proof of payment from Lerato Dlamini' });
  check((await lc.getByText('The amount on the proof is less than what they owe on this invoice.').count()) === 1, 'a short payment is pointed out');
  await page.screenshot({ path: `${OUT}/go-pay-01-list.png`, fullPage: true });

  const tc = page.getByRole('article', { name: 'Proof of payment from Thabo Molefe' });
  const [popup] = await Promise.all([ctx.waitForEvent('page'), tc.getByRole('button', { name: 'Open proof' }).click()]);
  await popup.waitForURL(/payment-proofs/);
  check(popup.url().includes('/storage/v1/object/sign/payment-proofs/'), 'the proof opens from the private store');
  await popup.close();

  await tc.getByRole('button', { name: 'Payment received' }).click();
  const sheet = page.locator('dialog[open]');
  check((await sheet.getByLabel('Amount received').inputValue()) === '650.00', 'the amount from the proof is filled in');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/go-pay-02-accept.png` });
  await sheet.getByRole('button', { name: 'Record payment' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.request-card').length === 1);
  const pay = fake.db.payments.find((x) => x.invoice_id === inv1);
  check(pay && pay.amount_cents === 65000 && pay.payer === 'patient' && pay.reference === 'INV-0001', 'the payment is recorded on the invoice');
  check(fake.db.payment_proofs.find((x) => x.invoice_id === inv1).status === 'accepted', 'the proof is marked as dealt with');

  await lc.getByRole('button', { name: 'Not received' }).click();
  check(await sheet.getByRole('button', { name: 'Mark as not received' }).isDisabled(), 'a message is needed');
  await sheet.getByRole('button', { name: /different from what we received/ }).click();
  await sheet.getByRole('button', { name: 'Mark as not received' }).click();
  await sheet.getByText(/sees your message on the invoice/).waitFor();
  const wa = decodeURIComponent(await sheet.getByRole('link', { name: 'Send it on WhatsApp too' }).getAttribute('href'));
  check(wa.startsWith('https://wa.me/27730000003?text=Hi Lerato, about your proof of payment for INV-0002'), 'the reply can go on WhatsApp too');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await page.getByText('Nothing to check').waitFor();
  await page.getByRole('tab', { name: 'Dealt with' }).click();
  await page.locator('.list-row', { hasText: 'Thabo Molefe' }).getByText('Payment recorded').waitFor();
  check((await page.locator('.list-row', { hasText: 'Lerato Dlamini' }).getByText('Not received').count()) === 1, 'both under Dealt with');
  await page.screenshot({ path: `${OUT}/go-pay-03-done.png`, fullPage: true });
  await page.goto(BASE + '#/more');
  check((await page.getByRole('link', { name: /Proof of payment/ }).count()) === 1, 'Proof of payment is under More, for reception too');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  const t2 = await newPatient(dsk.page, 'Thabo', 'Molefe', '082 123 4567');
  const i2 = seedInvoice(dsk.fake, t2, 'INV-0001', 65000);
  dsk.fake.addProof({ patient_id: t2, invoice_id: i2, amount_cents: 65000, paid_on: ymd(1), reference: 'INV-0001' });
  await dsk.page.goto(BASE + '#/proofs');
  await dsk.page.reload();
  await dsk.page.locator('.request-card').waitFor();
  await dsk.page.screenshot({ path: `${OUT}/go-pay-04-desktop.png` });
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
