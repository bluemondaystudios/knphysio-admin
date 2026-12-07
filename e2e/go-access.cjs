// KN Physio Go access, from the admin app: create a login with the go-login helper (and reset its password), or,
// before the helper is set up, create it in Supabase and link it; send the details; remove and restore access.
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

async function open(browser, as, viewport, opts = {}) {
  const fake = createFakeSupabase({ today, as, ...opts });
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

  console.log('admin, phone, helper set up');
  {
    const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
    const pid = await newPatient(page, 'Lerato', 'Dlamini', '073 000 0003');
    await page.getByRole('button', { name: 'Create login for Lerato' }).click();
    await page.getByText('Sign-in details ready.').waitFor();
    check(fake.db.patient_accounts.some((a) => a.patient_id === pid && a.must_change_password), 'one tap creates the login and links it');
    check((await page.getByText('test-2345-pass').count()) === 1 && (await page.getByText('Not signed in yet').count()) === 1, 'the temporary password is shown once, and the status updates');
    const wa1 = decodeURIComponent(await page.getByRole('link', { name: 'Send sign-in details on WhatsApp' }).getAttribute('href'));
    check(wa1.startsWith('https://wa.me/27730000003?text=Hi Lerato, welcome to KN Physio Go') && wa1.includes('temporary password test-2345-pass'), 'the details go on WhatsApp');
    await page.screenshot({ path: `${OUT}/go-admin-03-created.png`, fullPage: true });
    await page.getByRole('link', { name: 'Send sign-in details on WhatsApp' }).click();
    await page.getByText('Marked as sent.').waitFor();
    check(!!fake.db.patient_accounts.find((a) => a.patient_id === pid).details_sent_at, 'opening the WhatsApp message records that the details were sent');
    await page.reload();
    await page.getByText(/details sent/).waitFor();
    check((await page.getByRole('button', { name: 'Send sign-in details again' }).count()) === 1, 'later, on any device, the details can be sent again');
    await page.getByRole('button', { name: 'Send sign-in details again' }).click();
    await page.getByText('Sign-in details ready.').waitFor();
    check((await page.getByText('rset-6789-word').count()) === 1, 'sending again makes a new temporary password');
    await page.screenshot({ path: `${OUT}/go-admin-03b-send-again.png`, fullPage: true });
    fake.db.patient_accounts.find((a) => a.patient_id === pid).must_change_password = false;
    await page.reload();
    await page.getByText('Using the app').waitFor();
    await page.getByRole('button', { name: 'Reset password' }).click();
    await page.getByText('New temporary password set.').waitFor();
    check((await page.getByText('rset-6789-word').count()) === 1 && fake.db.patient_accounts.find((a) => a.patient_id === pid).must_change_password, 'a reset gives a new temporary password, and they must choose their own again');
    const wa2 = decodeURIComponent(await page.getByRole('link', { name: 'Send new password on WhatsApp' }).getAttribute('href'));
    check(wa2.includes("here's a new temporary password for KN Physio Go: rset-6789-word"), 'the new password goes on WhatsApp');
    await page.screenshot({ path: `${OUT}/go-admin-04-reset.png`, fullPage: true });

    const sipho = await newPatient(page, 'Sipho', 'Ndlovu', '061 222 3333');
    fake.addLogin('27612223333@phone.knphysio.online');
    await page.getByRole('button', { name: 'Create login for Sipho' }).click();
    await page.getByText(/There's already a login 27612223333@phone.knphysio.online/).waitFor();
    check(await page.locator('details.go-manual').evaluate((d) => d.open), 'a login that already exists opens the link-it-yourself steps');
    await page.getByRole('button', { name: 'Link login to Sipho' }).click();
    await page.getByText('Signs in with 061 222 3333').waitFor();
    check(fake.db.patient_accounts.some((a) => a.patient_id === sipho), 'and it can be linked from there');
    check(errors.length === 0, `no page errors (${errors.join('; ')})`);
    await ctx.close();
  }

  console.log('KN Physio Go access list');
  {
    const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
    const a = await newPatient(page, 'Anele', 'Zulu', '060 111 2222');
    const b = await newPatient(page, 'Bongani', 'Khumalo', '061 333 4444');
    const c = await newPatient(page, 'Carla', 'Mokoena', '062 555 6666');
    await newPatient(page, 'Dineo', 'Sithole', '063 777 8888');
    const t = new Date().toISOString();
    fake.db.patient_accounts.push(
      { user_id: 'ua', patient_id: a, login: '060 111 2222', login_email: '27601112222@phone.knphysio.online', must_change_password: true, active: true, created_at: t, last_seen_at: null, details_sent_at: null },
      { user_id: 'ub', patient_id: b, login: '061 333 4444', login_email: '27613334444@phone.knphysio.online', must_change_password: true, active: true, created_at: t, last_seen_at: null, details_sent_at: t },
      { user_id: 'uc', patient_id: c, login: '062 555 6666', login_email: '27625556666@phone.knphysio.online', must_change_password: false, active: true, created_at: t, last_seen_at: t, details_sent_at: t },
    );
    await page.goto(BASE + '#/');
    await page.reload();
    await page.getByText('1 patient needs their KN Physio Go sign-in details').waitFor();
    check(true, 'Today says who still needs their details');
    await page.getByText('1 patient needs their KN Physio Go sign-in details').click();
    await page.getByRole('heading', { name: 'KN Physio Go access' }).waitFor();
    check((await page.getByRole('heading', { name: 'Sign-in details to send (1)' }).count()) === 1
      && (await page.getByRole('heading', { name: 'Sent, not signed in yet (1)' }).count()) === 1
      && (await page.getByRole('heading', { name: 'Using the app (1)' }).count()) === 1
      && (await page.getByRole('heading', { name: 'No login yet (1)' }).count()) === 1, 'everyone is grouped by where they are');
    await page.screenshot({ path: `${OUT}/go-admin-05-list.png`, fullPage: true });
    await page.locator('.go-row', { hasText: 'Anele Zulu' }).getByRole('button', { name: 'Send sign-in details' }).click();
    await page.getByRole('heading', { name: 'Ready to send' }).waitFor();
    await page.locator('.go-row-fresh', { hasText: 'Anele Zulu' }).getByRole('link', { name: 'Send sign-in details on WhatsApp' }).click();
    await page.getByText('Marked as sent.').waitFor();
    check(!!fake.db.patient_accounts.find((x) => x.patient_id === a).details_sent_at, 'sent from the list');
    await page.locator('.go-row', { hasText: 'Dineo Sithole' }).getByRole('button', { name: 'Create login' }).click();
    await page.locator('.go-row-fresh', { hasText: 'Dineo Sithole' }).getByText('test-2345-pass').waitFor();
    check(fake.db.patient_accounts.length === 4, 'a login can be created straight from the list');
    await page.getByLabel('Find a patient without a login').fill('nobody');
    check((await page.getByText('No patient without a login matches.').count()) === 1, 'the no-login list can be searched');
    await page.screenshot({ path: `${OUT}/go-admin-06-list-sent.png`, fullPage: true });
    await page.goto(BASE + '#/settings');
    await page.getByRole('link', { name: /KN Physio Go access/ }).waitFor();
    check(true, 'Settings links to it');
    check(errors.length === 0, `no page errors (${errors.join('; ')})`);
    await ctx.close();
    const rec = await open(browser, 'reception', { width: 390, height: 844 });
    await rec.page.goto(BASE + '#/more');
    await rec.page.getByRole('heading', { name: 'More' }).waitFor();
    check((await rec.page.getByRole('link', { name: /KN Physio Go access/ }).count()) === 0, 'only admins get the access list');
    await rec.ctx.close();
  }

  console.log('helper not answering');
  {
    const { ctx, page, errors } = await open(browser, 'doctor', { width: 390, height: 844 }, { goHelper: 'down' });
    await newPatient(page, 'Sizwe', 'Mahlangu', '064 111 2222');
    await page.getByRole('button', { name: 'Create login for Sizwe' }).click();
    await page.getByText(/Couldn't get a reply from the login helper/).waitFor();
    check((await page.getByText(/isn't set up in Supabase yet/).count()) === 0, 'a helper that fails says so, instead of "not set up"');
    check(errors.length === 0, 'no page errors');
    await ctx.close();
  }

  console.log('admin, phone, helper not set up yet');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 }, { goHelper: false });
  const pid = await newPatient(page, 'Thabo', 'Molefe', '082 123 4567');
  await page.getByRole('heading', { name: 'KN Physio Go' }).waitFor();
  check((await page.getByLabel(/^Their login/).inputValue()) === '082 123 4567', 'the login starts as their cellphone number');
  await page.getByRole('button', { name: 'Create login for Thabo' }).click();
  await page.getByText(/The login helper isn't set up in Supabase yet/).waitFor();
  check(await page.locator('details.go-manual').evaluate((d) => d.open), 'without the helper, it says so and opens the Supabase steps');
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
  check((await rec.page.getByRole('button', { name: /Link login|Create login/ }).count()) === 0, 'reception sees the status but can’t create or link logins');
  check(rec.errors.length === 0, 'no page errors for reception');
  await rec.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
