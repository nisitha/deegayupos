// Standalone local integration test. Block all network traffic outside this fixture.
const { chromium } = require('playwright-core'),
  fs = require('fs'),
  path = require('path'),
  assert = require('node:assert/strict');
const { setup, o, a, b, id, t } = require('./fixture.cjs');
const root = path.resolve('apps/web/out'),
  site = 'http://localhost:42111';
(async () => {
  const { db, setActor, rpc } = await setup();
  const browser = await chromium.launch({
    channel: process.env.TEST_BROWSER || 'chrome',
    headless: true,
  });
  let rejectSave = true;
  let page,
    seen = [];
  async function open(role, width) {
    const owner = role === 'OWNER',
      uid = owner ? o : a;
    setActor(uid);
    const context = await browser.newContext({
      viewport: { width, height: 850 },
      serviceWorkers: 'block',
    });
    page = await context.newPage();
    page.setDefaultTimeout(9000);
    page.on('pageerror', (err) => console.log('client', err.message.slice(0, 130)));
    page.on('dialog', (dialog) => dialog.accept());
    await page.addInitScript(
      ({ uid, role, b, t }) => {
        const user = {
          id: uid,
          email: 'test@example.invalid',
          name: 'Demo',
          fullName: 'Demo',
          role,
          assignedBranchIds: [b],
          isActive: true,
          tenantId: t,
          branchId: b,
        };
        const values = {
          pixelcraft_pos_session: user,
          pixelcraft_user: user,
          pixelcraft_access_token: 'local',
          pixelcraft_tenant_id: t,
          pixelcraft_selected_branch: b,
          pixelcraft_active_branch_id: b,
          pixelcraft_tenant: { id: t, role, name: 'Deegayu' },
          pixelcraft_permissions: role === 'OWNER' ? ['*'] : ['pos:*'],
          'sb-127-auth-token': {
            access_token: 'synthetic',
            refresh_token: 'local',
            expires_at: Math.floor(Date.now() / 1000) + 3000,
            user,
          },
        };
        for (const [k, v] of Object.entries(values))
          localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      },
      { uid, role, b, t },
    );
    await context.route('**/*', async (r) => {
      const req = r.request(),
        u = new URL(req.url()),
        p = decodeURIComponent(u.pathname);
      if (u.origin === site) {
        const file = path.resolve(root, '.' + p + (p.endsWith('/') ? 'index.html' : ''));
        if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile())
          return r.fulfill({ path: file });
        return r.fulfill({ status: 404, body: '' });
      }
      if (u.origin !== 'http://127.0.0.1:54321') return r.abort();
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
      };
      const send = (v, status = 200) => r.fulfill({ json: v, status, headers });
      if (req.method() === 'OPTIONS') return send({});
      if (p === '/auth/v1/user')
        return send({ id: uid, role: 'authenticated', email: 'test@example.invalid' });
      if (p === '/rest/v1/rpc/branch_count') {
        const { op, arg } = req.postDataJSON();
        seen.push(op);
        if (op === 'save_draft' && rejectSave) {
          rejectSave = false;
          return send({ message: 'Synthetic save failure' }, 400);
        }
        try {
          return await send(await rpc(op, arg));
        } catch (e) {
          return send({ message: e.message }, 400);
        }
      }
      if (p === '/rest/v1/branches')
        return send([{ id: b, name: 'Alawwa', code: 'BR-ALW', tenant_id: t, is_active: true }]);
      if (p === '/rest/v1/users')
        return send({ id: uid, role, assigned_branches: [b], is_active: true });
      return send([]);
    });
    await page.goto(site + '/dashboard/pos/');
  }
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const count = 'a[href*="/dashboard/inventory/stocktake"]';
  try {
    await open('OWNER', 1536);
    await page
      .locator(count + ':visible')
      .first()
      .click();
    await page.getByLabel('Branch', { exact: true }).selectOption(id(20));
    await btn('Start count').click();
    await page.getByLabel('Search', { exact: true }).fill('108');
    await page.getByLabel('108 Packs × 25').fill('1');
    await page.getByLabel('108 Loose').fill('4');
    assert(!seen.includes('save_draft'));
    const search = page.getByLabel('Search', { exact: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await btn('Save').click();
    await page.getByText('Synthetic save failure').waitFor();
    assert.equal(await search.inputValue(), '108');
    assert.equal(await page.getByLabel('108 Loose').inputValue(), '4');
    await btn('Save').click();
    await page.getByText(/Draft saved and verified/).waitFor();
    assert.equal(await search.inputValue(), '');
    await page.waitForSelector('.pc-tools input:focus');
    await page.reload();
    await page.getByLabel('Branch', { exact: true }).selectOption(id(20));
    await btn('Continue draft').click();
    assert.equal(await page.getByLabel('108 Loose').inputValue(), '4');
    await page.setViewportSize({ width: 1366, height: 844 });
    await search.fill('108');
    await page.getByLabel('108 Loose').fill('5');
    await btn('Save').click();
    await page.getByText(/Draft saved and verified/).waitFor();
    assert.equal(await search.inputValue(), '');
    await page.waitForSelector('.pc-tools input:focus');
    for (const width of [360, 390, 430, 768, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      assert(
        await page.locator('.pc').evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
        'overflow ' + width,
      );
    }
    await btn('Review changes').click();
    await page.getByText(/1 stock changes/).waitFor();
    assert(!seen.includes('finalize'));
    await btn('Update stock').click();
    await page.getByText(/Stock updated · Giriulla/).waitFor();
    assert.equal(seen.filter((op) => op === 'finalize').length, 1);
    await page.context().close();
    await open('OWNER', 390);
    await page.getByRole('button', { name: 'Open mobile navigation menu' }).click();
    await page.getByRole('link', { name: 'Stock Count' }).first().click();
    await page.getByLabel('Branch', { exact: true }).selectOption(id(30));
    await btn('Continue draft').click();
    assert.equal(await page.getByLabel('108 Loose').inputValue(), '3');
    await page.context().close();
    seen = [];
    await open('STAFF', 1536);
    await page.locator('a[href*="/dashboard/transfers"]:visible').first().waitFor();
    assert.equal(await page.locator(count).count(), 0);
    await page.goto(site + '/dashboard/inventory/stocktake/');
    await page.waitForURL('**/dashboard/pos/**');
    assert.equal(seen.length, 0);
    console.log(
      'PASS production export POS menu, branch select, explicit save, reload + edit, 5 widths, review, single finalization, staff navigation/URL denied',
    );
  } catch (e) {
    console.log(page.url(), seen.slice(-10), (await page.locator('body').innerText()).slice(-550));
    throw e;
  } finally {
    await browser.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e.stack.slice(0, 700));
  process.exitCode = 1;
});
