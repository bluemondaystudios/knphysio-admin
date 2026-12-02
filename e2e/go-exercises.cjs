// KN Physio Go phases 2 and 3, from the admin app: home exercise ticks and pain check-ins on the clinical record,
// on Check-ins, and the high-pain card on Today.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/go-exercises.cjs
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

function seedProgramme(fake, patientId, title) {
  const id = require('node:crypto').randomUUID();
  const t = new Date().toISOString();
  fake.db.home_programmes.push({ id, patient_id: patientId, plan_id: null, title, notes: 'Every morning', status: 'active', last_shared_at: null, created_by: null, created_at: t, updated_at: t });
  fake.db.home_programme_items.push({ id: require('node:crypto').randomUUID(), programme_id: id, position: 0, exercise_id: null, name: 'Bridge', instructions: 'Lift your hips', image_path: null, sets: 3, reps: 10, hold_seconds: null, frequency: 'daily', notes: null });
  return id;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  console.log('physio, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  const thabo = await newPatient(page, 'Thabo', 'Molefe', '082 123 4567');
  const lerato = await newPatient(page, 'Lerato', 'Dlamini', '073 000 0003');
  const sipho = await newPatient(page, 'Sipho', 'Ndlovu', '061 222 3333');
  const p1 = seedProgramme(fake, thabo, 'Back programme');
  const p2 = seedProgramme(fake, lerato, 'Knee programme');
  seedProgramme(fake, sipho, 'Shoulder programme');
  for (const [uid, pid, login] of [['u1', thabo, '082 123 4567'], ['u2', lerato, '073 000 0003']]) {
    fake.db.patient_accounts.push({ user_id: uid, patient_id: pid, login, login_email: login, must_change_password: false, active: true, created_at: new Date().toISOString(), last_seen_at: new Date().toISOString() });
  }
  for (const n of [0, 1, 2, 4, 5]) fake.addSession(p1, ymd(n), n === 1 ? 'hard' : 'ok', n === 1 ? 'Sore on the left after the bridges' : null);
  fake.addSession(p2, ymd(6), 'easy');
  fake.addCheckin(thabo, ymd(5), 8, 'Bad night');
  fake.addCheckin(thabo, ymd(2), 6, null);
  fake.addCheckin(thabo, ymd(0), 4, 'Much easier to get up');
  fake.addCheckin(lerato, ymd(1), 8, 'Knee swollen after the stairs');

  await page.goto(BASE + '#/');
  await page.reload();
  await page.getByText('1 patient reported high pain (7/10 or more)').waitFor();
  check(!fake.db.access_log.some((l) => l.action === 'view_checkins'), 'Today shows how many reported high pain, without opening anyone’s record');
  await page.screenshot({ path: `${OUT}/go-ex-00-today.png` });

  await page.goto(BASE + `#/patients/${thabo}/clinical`);
  await page.reload();
  await page.getByText('In KN Physio Go:').waitFor();
  check((await page.getByText('Done 5 of the last 7 days · last today · felt hard once').count()) === 1, 'the clinical record sums up what the patient ticked off');
  check((await page.locator('.session-strip li.is-done').count()) === 5, 'the last 14 days as dots');
  check((await page.getByText('“Sore on the left after the bridges”').count()) === 1, 'the patient’s comments show');
  check((await page.getByText('Pain reported in KN Physio Go').count()) === 1, 'the pain check-ins are charted on the clinical record');
  check((await page.getByText('“Much easier to get up”').count()) === 1, 'with the patient’s comments');
  await page.locator('.checkins-block').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/go-ex-01b-pain.png` });
  await page.locator('.session-block').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/go-ex-01-record.png` });

  await page.goto(BASE + '#/more');
  await page.getByRole('link', { name: /^Check-ins/ }).click();
  await page.getByRole('heading', { name: 'Home exercises (2)' }).waitFor();
  const painRows = page.locator('section', { has: page.getByRole('heading', { name: /^Pain, last 14 days/ }) }).locator('.list-row');
  check((await painRows.count()) === 2 && (await painRows.first().innerText()).includes('Lerato Dlamini'), 'pain check-ins, worst first');
  check((await painRows.nth(1).getByText(/4\/10, down from 6/).count()) === 1, 'with the change since last time');
  check(fake.db.access_log.some((l) => l.action === 'view_checkins'), 'opening the pain check-ins is logged');
  const rows = page.locator('section', { has: page.getByRole('heading', { name: 'Home exercises (2)' }) }).locator('.list-row');
  check((await rows.first().innerText()).includes('Lerato Dlamini'), 'least done first');
  check((await rows.first().getByText('1/7').count()) === 1 && (await rows.nth(1).getByText('5/7').count()) === 1, 'each shows days done this week');
  check((await page.getByRole('heading', { name: 'Exercises, not on KN Physio Go (1)' }).count()) === 1, 'patients without the app are listed apart');
  check(fake.db.access_log.some((l) => l.action === 'view_adherence'), 'opening the list is logged');
  await page.screenshot({ path: `${OUT}/go-ex-02-check-ins.png`, fullPage: true });
  await rows.nth(1).click();
  await page.getByText('In KN Physio Go:').waitFor();
  check(page.url().includes(`/patients/${thabo}/clinical`), 'a row opens the clinical record');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('desktop, reception');
  const rec = await open(browser, 'reception', { width: 1366, height: 768 });
  await rec.page.goto(BASE + '#/more');
  await rec.page.getByRole('heading', { name: 'More' }).waitFor();
  check((await rec.page.getByRole('link', { name: /^Check-ins/ }).count()) === 0, 'reception doesn’t get the check-ins list');
  await rec.page.goto(BASE + '#/check-ins');
  await rec.page.getByRole('heading', { name: 'More' }).waitFor();
  check(!rec.fake.db.access_log.some((l) => l.action === 'view_adherence'), 'and can’t open it by its address');
  await rec.ctx.close();
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  const t2 = await newPatient(dsk.page, 'Thabo', 'Molefe', '082 123 4567');
  const q1 = seedProgramme(dsk.fake, t2, 'Back programme');
  dsk.fake.db.patient_accounts.push({ user_id: 'u1', patient_id: t2, login: '082 123 4567', login_email: 'x', must_change_password: false, active: true, created_at: new Date().toISOString(), last_seen_at: null });
  for (const n of [0, 2, 3]) dsk.fake.addSession(q1, ymd(n), 'ok');
  await dsk.page.goto(BASE + '#/check-ins');
  await dsk.page.reload();
  await dsk.page.getByText('3/7').waitFor();
  await dsk.page.screenshot({ path: `${OUT}/go-ex-03-desktop.png` });
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
