// KN Physio Go access, from the admin app: link a patient's login, send the details, remove and restore access.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/go-access.cjs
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

async function startVisit(page, reason) {
  await page.getByRole('button', { name: '+ Start visit' }).click();
  await page.getByLabel('Reason for the visit').fill(reason);
  await page.getByRole('button', { name: 'Start visit', exact: true }).click();
  await page.getByText(reason).first().waitFor();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  console.log('admin, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  const pid = await newPatient(page, 'Thabo', 'Molefe', '082 123 4567');
  await page.getByRole('heading', { name: 'KN Physio Go' }).waitFor();
  check((await page.getByLabel(/^Their login/).inputValue()) === '082 123 4567', 'the login starts as their cellphone number');
  check((await page.getByText('27821234567@phone.knphysio.online').count()) === 1, 'the exact login to create in Supabase is shown');
  const pw = (await page.locator('.go-copy code').nth(1).innerText());
  check(/^[a-z]{4}-[2-9]{4}-[a-z]{4}$/.test(pw), 'a readable temporary password is suggested');
  await page.getByRole('button', { name: 'Link login to Thabo' }).click();
  await page.getByText(/There's no login 27821234567@phone.knphysio.online yet/).waitFor();
  check(true, 'linking before the login exists says what to do');
  await page.screenshot({ path: `${OUT}/go-admin-01-link.png`, fullPage: true });
  fake.addLogin('27821234567@phone.knphysio.online');
  await page.getByRole('button', { name: 'Link login to Thabo' }).click();
  await page.getByText('Signs in with 082 123 4567').waitFor();
  check(fake.db.patient_accounts[0].patient_id === pid, 'linked to the patient');
  check((await page.getByText('Not signed in yet').count()) === 1, 'waiting for the first sign-in');
  const wa = decodeURIComponent(await page.getByRole('link', { name: 'Send sign-in details on WhatsApp' }).getAttribute('href'));
  check(wa.startsWith('https://wa.me/27821234567?text=Hi Thabo, welcome to KN Physio Go') && wa.includes(`temporary password ${pw}`), 'the sign-in details go to the patient on WhatsApp');
  await page.screenshot({ path: `${OUT}/go-admin-02-linked.png` });
  await page.getByRole('button', { name: 'Remove access' }).click();
  await page.getByText('No access').waitFor();
  check(fake.db.patient_accounts[0].active === false, 'access removed');
  await page.getByRole('button', { name: 'Restore access' }).click();
  await page.getByText('Not signed in yet').waitFor();
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('reception');
  const rec = await open(browser, 'reception', { width: 390, height: 844 });
  await newPatient(rec.page, 'Lerato', 'Dlamini', '073 000 0003');
  await rec.page.getByText("Lerato doesn't use KN Physio Go yet. An admin can give them access.").waitFor();
  check((await rec.page.getByRole('button', { name: /Link login/ }).count()) === 0, 'reception sees the status but can’t link logins');
  check(rec.errors.length === 0, 'no page errors for reception');
  await rec.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
