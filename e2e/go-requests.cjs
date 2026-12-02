// KN Physio Go phase 1, from the admin app: home visit requests on Today, booking one into the diary, declining one.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/go-requests.cjs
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

/** The next Wednesday at least three days away (local date) */
function nextWednesday() {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3);
  while (x.getDay() !== 3) x.setDate(x.getDate() + 1);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const wed = nextWednesday();

  console.log('requests, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  check((await page.getByText(/home visit requests? to answer/).count()) === 0, 'no requests card on Today when nothing is waiting');
  const thabo = await newPatient(page, 'Thabo', 'Molefe', '082 123 4567');
  const lerato = await newPatient(page, 'Lerato', 'Dlamini', '073 000 0003');
  fake.db.patients.find((p) => p.id === thabo).address = '12 Jacaranda St, Parkrand, Boksburg';
  fake.addVisitRequest({ patient_id: thabo, preferred_date: wed, preferred_time: 'afternoon', address: '12 Jacaranda St, Parkrand, Boksburg', reason: 'Lower back pain after lifting a heavy box' });
  fake.addVisitRequest({ patient_id: lerato, preferred_date: wed, preferred_time: 'morning', address: 'Sunrise Care Home, room 14, Witfield', reason: 'Knee stiffness after replacement', phone: '073 555 0101' });

  await page.goto(BASE + '#/');
  await page.reload();
  await page.getByText('2 home visit requests to answer').waitFor();
  check(true, 'Today shows the requests waiting');
  await page.screenshot({ path: `${OUT}/go-req-01-today.png` });
  await page.getByText('2 home visit requests to answer').click();
  await page.getByRole('heading', { name: 'Visit requests' }).waitFor();
  const cards = page.locator('.request-card');
  check((await cards.count()) === 2, 'both requests listed');
  check((await page.getByText('Not the address on file').count()) === 1, 'an address other than the one on file is pointed out');
  await page.screenshot({ path: `${OUT}/go-req-02-list.png`, fullPage: true });

  // Book Thabo's
  await page.getByRole('article', { name: 'Request from Thabo Molefe' }).getByRole('button', { name: 'Book' }).click();
  const sheet = page.locator('dialog[open]');
  await sheet.getByRole('button', { name: 'Book this visit' }).waitFor();
  check((await sheet.getByLabel('Date').inputValue()) === wed, 'the date asked for is filled in');
  check((await sheet.getByLabel('Time').inputValue()) === '12:00', 'the time starts at the afternoon they asked for');
  check((await sheet.getByRole('radio', { name: 'Home visit' }).getAttribute('aria-checked')) === 'true', 'booked as a home visit');
  check((await sheet.getByLabel('Reason').inputValue()) === 'Lower back pain after lifting a heavy box', 'their reason is carried over');
  check((await sheet.getByLabel('Booked by').count()) === 0, 'no "booked by" choice: it comes from the app');
  await sheet.getByLabel('Time').fill('13:00');
  await sheet.getByLabel('Message to the patient').fill('Please wear loose clothing.');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/go-req-03-book.png` });
  await sheet.getByRole('button', { name: 'Book this visit' }).click();
  await sheet.getByText(/^Booked for .* at 13:00/).waitFor();
  const appt = fake.db.appointments.find((a) => a.patient_id === thabo);
  check(appt && appt.source === 'app' && appt.kind === 'home_visit' && appt.visit_address === null, 'the visit is in the diary, from the app, at the home address');
  const req1 = fake.db.visit_requests.find((r) => r.patient_id === thabo);
  check(req1.status === 'booked' && req1.appointment_id === appt.id && req1.reply === 'Please wear loose clothing.', 'the request is marked booked, with the message');
  const wa1 = decodeURIComponent(await sheet.getByRole('link', { name: 'Confirm on WhatsApp too' }).getAttribute('href'));
  check(wa1.startsWith('https://wa.me/27821234567?text=Hi Thabo, your home visit with Kabelo Nyalungu Physiotherapy is booked for') && wa1.includes('at 13:00'), 'a WhatsApp confirmation is ready');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/go-req-04-booked.png` });
  await sheet.getByRole('button', { name: 'Done' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.request-card').length === 1);
  check(true, 'the booked request leaves the waiting list');

  // Decline Lerato's
  await page.getByRole('article', { name: 'Request from Lerato Dlamini' }).getByRole('button', { name: 'Decline' }).click();
  const dsheet = page.locator('dialog[open]');
  check(await dsheet.getByRole('button', { name: 'Decline request' }).isDisabled(), 'declining needs a message');
  await dsheet.getByRole('button', { name: /fully booked/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/go-req-05-decline.png` });
  await dsheet.getByRole('button', { name: 'Decline request' }).click();
  await dsheet.getByText(/^Declined\./).waitFor();
  const wa2 = decodeURIComponent(await dsheet.getByRole('link', { name: 'Send it on WhatsApp too' }).getAttribute('href'));
  check(wa2.startsWith('https://wa.me/27735550101?text=Hi Lerato, thank you for your home visit request') && wa2.includes('fully booked'), 'the decline goes to the number they gave');
  check(fake.db.visit_requests.find((r) => r.patient_id === lerato).status === 'declined', 'the request is declined');
  await dsheet.getByRole('button', { name: 'Done' }).click();
  await page.getByText('No requests waiting').waitFor();
  check(true, 'nothing left waiting: the empty state explains what comes here');

  await page.getByRole('tab', { name: 'Answered' }).click();
  await page.locator('.list-row', { hasText: 'Thabo Molefe' }).waitFor();
  check((await page.locator('.list-row', { hasText: 'Thabo Molefe' }).getByText('Booked', { exact: true }).count()) === 1, 'answered: booked');
  check((await page.locator('.list-row', { hasText: 'Lerato Dlamini' }).getByText('Declined', { exact: true }).count()) === 1, 'answered: declined');
  await page.screenshot({ path: `${OUT}/go-req-06-answered.png`, fullPage: true });

  // The diary shows where it came from
  await page.locator('a.list-row', { hasText: 'Thabo Molefe' }).click();
  const asheet = page.locator('dialog[open]');
  await asheet.getByText('KN Physio Go').waitFor();
  check(true, 'the diary booking says it came from KN Physio Go');
  await page.goto(BASE + '#/');
  await page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }).waitFor();
  check((await page.getByText(/home visit requests? to answer/).count()) === 0, 'the Today card goes away once all are answered');
  await page.goto(BASE + '#/more');
  check((await page.getByRole('link', { name: /Visit requests/ }).count()) === 1, 'Visit requests is under More');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('requests, desktop, reception');
  const rec = await open(browser, 'reception', { width: 1366, height: 768 });
  const sipho = await newPatient(rec.page, 'Sipho', 'Ndlovu', '061 222 3333');
  rec.fake.addVisitRequest({ patient_id: sipho, preferred_date: wed, preferred_time: 'late', address: '7 Rondebult Rd, Boksburg', reason: 'Shoulder pain, can’t drive to the clinic' });
  await rec.page.goto(BASE + '#/requests');
  await rec.page.reload();
  await rec.page.locator('.request-card').waitFor();
  check((await rec.page.getByText('Late afternoon (3–6)').count()) === 1, 'the time of day is in words');
  await rec.page.screenshot({ path: `${OUT}/go-req-07-desktop.png` });
  await rec.page.getByRole('button', { name: 'Book' }).click();
  await rec.page.locator('dialog[open]').getByRole('button', { name: 'Book this visit' }).click();
  await rec.page.locator('dialog[open]').getByText(/^Booked for/).waitFor();
  check(rec.fake.db.visit_requests[0].status === 'booked', 'reception can book requests too');
  check(rec.errors.length === 0, 'no page errors for reception');
  await rec.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
