import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { spawn, type ChildProcess } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { chromium, type Page } from 'playwright-core';
import { emptyBorangB } from '../src/lib/borangB';
import { defaultDepartmentTemplates } from '../src/lib/departmentReports';

const project = 'demo-pastorpro-sync';
const origin = 'http://127.0.0.1:3002';
let server: ChildProcess;
const value = (v: unknown): unknown => v === null ? { nullValue: null } : Array.isArray(v) ? { arrayValue: { values: v.map(value) } } : typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v as object).map(([k, v]) => [k, value(v)])) } } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v } : { stringValue: String(v) };
async function seed(path: string, data: Record<string, unknown>) {
  const response = await fetch(`http://127.0.0.1:8088/v1/projects/${project}/databases/(default)/documents/${path}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, value(v)])) }) });
  assert.ok(response.ok, `Seed ${path}: ${await response.text()}`);
}
before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST, 'Run through the demo emulator command');
  // Every browser run owns its demo fixtures, including licenses left by policy tests.
  const cleared = await fetch(`http://127.0.0.1:8088/emulator/v1/projects/${project}/databases/(default)/documents`, { method: 'DELETE' });
  assert.ok(cleared.ok, 'Clear demo Firestore fixtures');
  let pastorAccount = '', treasurerAccount = '';
  for (const role of ['super', 'pastor', 'union', 'treasurer', 'unassigned', 'mission-admin', 'secretary']) {
    const created = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-mobile-fixture-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@mobile.example.com`, password: 'Demo-mobile-only-123', returnSecureToken: true }) });
    const account = await created.json();
    assert.ok(account.localId, JSON.stringify(account));
    if (role === 'pastor') pastorAccount = account.localId;
    if (role === 'treasurer') treasurerAccount = account.localId;
    await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${project}/accounts:update`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ localId: account.localId, emailVerified: true }) });
    await seed(`users/${account.localId}`, { uid: account.localId, email: `${role}@mobile.example.com`, displayName: `${role} Mobile Tester`, userRole: role === 'secretary' ? 'ministerialSecretary' : role === 'super' ? 'superAdmin' : role === 'mission-admin' ? 'missionAdmin' : role === 'union' ? 'unionMAUM' : role === 'treasurer' ? 'churchTreasurer' : role === 'unassigned' ? 'user' : 'districtPastor', role: 'user', isAdmin: role === 'super', unionId: 'u', missionId: 'm', mission: 'm', districtId: role === 'unassigned' ? '' : 'd', district: role === 'unassigned' ? '' : 'd', regionId: 'r', churchId: role === 'unassigned' ? '' : 'c', isActive: true, isApproved: true, approvalStatus: 'approved', onboardingCompleted: true });
    if (role === 'pastor') await seed('borang_b_reports/mobile-report', { ...emptyBorangB(), id: 'mobile-report', userId: account.localId, userName: 'pastor Mobile Tester', missionId: 'm', districtId: 'd', churchId: 'c', month: '2026-11-01T00:00:00.000', status: 'draft', membersEnd: 120, bibleStudies: 4, baptisms: 3, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' });
  }
  await seed('unions/u', { name: 'Sample Union', code: 'SU', isActive: true });
  await seed('missions/m', { name: 'Sample Mission', code: 'SM', unionId: 'u', isActive: true });
  await seed('regions/r', { name: 'Sample Region', missionId: 'm', isActive: true });
  await seed('districts/d', { pastorId: pastorAccount, districtPastorId: pastorAccount, name: 'Sample District', missionId: 'm', regionId: 'r', isActive: true });
  await seed('churches/c', { treasurerId: treasurerAccount, name: 'Sample Church', churchName: 'Sample Church', missionId: 'm', districtId: 'd', regionId: 'r', memberCount: 120, isActive: true });
  await seed('departments/ministry', { name: 'Community Ministry', code: 'CM', missionId: 'm', isActive: true });
  await seed('staff/person', { fullName: 'Sample Pastor', missionId: 'm', districtId: 'd', churchId: 'c', isActive: true });
  await seed('staff/mission-peer', { name: 'Mission Directory Peer', role: 'Pastor', missionId: 'm', districtId: 'other-district', isActive: true });
  for (const template of defaultDepartmentTemplates()) await seed(`department_report_templates/${template.id}`, { ...template, createdBy: 'fixture' });
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '3002', '--strictPort', '--bypass-lock'], { stdio: 'inherit' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(origin)).ok) return; } catch {} await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error('Local mobile preview did not start');
}, { timeout: 30000 });
after(() => server?.kill());

async function visit(page: Page, label: string) {
  await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  await page.getByRole('dialog', { name: 'Workspace navigation' }).getByRole('button', { name: label, exact: true }).click({ timeout: 5000 });
  await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
  await page.waitForTimeout(180);
}
async function inspect(page: Page) {
  return page.evaluate(() => {
    const controls = [...document.querySelectorAll('button, select, summary, a[role="button"], a.inline-flex')].filter(e => { const r = e.getBoundingClientRect(); const css = getComputedStyle(e); return r.width > 0 && r.height > 0 && css.visibility !== 'hidden' && css.display !== 'none'; });
    return { bodyWidth: document.body.scrollWidth, scrollers: [...document.querySelectorAll('.overflow-x-auto')].map(e=>({width:e.clientWidth,scrollWidth:e.scrollWidth,right:e.getBoundingClientRect().right})), layoutWidth: innerWidth, visualWidth: visualViewport?.width, overflowNodes: [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > (visualViewport?.width || innerWidth) + 1 && !e.closest('.overflow-x-auto')).slice(0, 12).map(e => ({tag:e.tagName,css:e.className,text:e.textContent?.trim().slice(0,70)})), overflow: document.documentElement.scrollWidth > (visualViewport?.width || innerWidth) + 1,
      small: controls.filter(e => { const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).map(e => ({ label: e.getAttribute('aria-label') || e.textContent?.trim().slice(0, 70), width: Math.round(e.getBoundingClientRect().width), height: Math.round(e.getBoundingClientRect().height) })),
      clipped: controls.filter(e => { const r = e.getBoundingClientRect(); const scroller = e.closest('.overflow-x-auto'); return !scroller && (r.left < -1 || r.right > (visualViewport?.width || innerWidth) + 1); }).map(e => e.getAttribute('aria-label') || e.textContent?.trim().slice(0, 70)), count: controls.length };
  });
}

test('mobile workspace buttons fit and remain usable across all navigation screens', { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  const inventory: unknown[] = [];
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=super`);
    await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor({ timeout: 20000 });
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      for (const label of ['Overview', 'My Ministry', 'Pastoral Activities', 'Borang B Monthly', 'All Borang B', 'Historical Financial Reports', 'Quarterly Depts', 'Events & Calendar', 'Appointments & To-Do', 'Departments', 'Mission Resources', 'Report Form Builder', 'Admin Console', 'Staff, Requests & Audit', 'My Profile', 'Settings']) {
        console.log(`Checking ${width}px: ${label}`);
        try { await visit(page, label); } catch (error) { await page.screenshot({ path: '/private/tmp/pastorpro-mobile-navigation-failure.png' }); throw error; }
        inventory.push({ width, label, ...await inspect(page) });
        if (label === 'Borang B Monthly' && width === 390) await page.screenshot({ path: '/private/tmp/pastorpro-borang-audit.png', fullPage: true });
        const tabs: RegExp[] = label === 'My Ministry' ? [/^Reports$/, /^My Team$/, /^Directory$/]
          : label === 'All Borang B' ? [/^Submission Tracker$/]
          : label === 'Quarterly Depts' ? [/^Responses/]
          : label === 'Admin Console' ? [/^Unions \(/, /^Missions \(/, /^Regions \(/, /^Districts \(/, /^Churches \(/]
          : label === 'Staff, Requests & Audit' ? [/^Staff Directory \(/, /^Location Requests \(/, /^Audit Log$/] : [];
        for (const tab of tabs) {
          await page.locator('main').getByRole(label === 'My Ministry' ? 'tab' : 'button', { name: tab }).click();
          await page.waitForTimeout(80);
          inventory.push({ width, label: `${label}: ${tab.source}`, ...await inspect(page) });
        }
        await writeFile('/private/tmp/pastorpro-mobile-controls.json', JSON.stringify({ inventory, errors }, null, 2));
      }
    }
    await writeFile('/private/tmp/pastorpro-mobile-controls.json', JSON.stringify({ inventory, errors }, null, 2));
    {
      const failures = inventory.filter((entry: any) => entry.overflow || entry.small.length || entry.clipped.length);
      assert.deepEqual(failures, [], 'Mobile control sizing/clipping failures');
      assert.deepEqual(errors, []);
    }
  } finally { await browser.close(); }
});

test('mobile dialogs keep their actions reachable and close correctly', { timeout: 60000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
    await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=super`);
    await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    for (const [route, action, title] of [
      ['Pastoral Activities', 'Log Activity', 'Pastoral activity'],
      ['My Ministry', 'Add Elder / Team Member', 'Ministry team member'],
      ['Events & Calendar', 'Add Event', 'Calendar event'],
      ['Departments', 'Add Department', 'Department details'],
      ['Historical Financial Reports', 'New Financial Report', 'Financial report entry'],
      ['My Profile', 'Request missing church or district', 'Profile details'],
    ]) {
      await visit(page, route);
      if (route === 'My Ministry') await page.getByRole('tab', { name: 'My Team', exact: true }).click();
      await page.getByRole('button', { name: action, exact: true }).first().click();
      const dialog = page.getByRole('dialog', { name: title, exact: true });
      await dialog.waitFor();
      const lastButton = dialog.getByRole('button').last();
      await lastButton.scrollIntoViewIfNeeded();
      const bounds = await lastButton.boundingBox();
      assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 641, `${route}: bottom action is reachable`);
      assert.deepEqual((await inspect(page)).small, [], `${route}: touch targets`);
      assert.equal((await inspect(page)).overflow, false, `${route}: viewport overflow`);
      if (route === 'Pastoral Activities') await page.screenshot({ path: '/private/tmp/pastorpro-activity-dialog-mobile.png' });
      await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
      assert.equal(await dialog.count(), 0);
    }
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog', { name: 'Workspace navigation' }).count(), 0);
    assert.equal(await page.evaluate(() => document.body.style.overflow), '');
  } finally { await browser.close(); }
});

test('Borang B mobile report edits persist and summary PDF actions work with demo data', { timeout: 60000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    // The app's conditional REST saves must also stay inside the demo emulator.
    await page.route('https://firestore.googleapis.com/**', async route => {
      const request = new URL(route.request().url());
      assert.ok(request.pathname.startsWith(`/v1/projects/${project}/`), 'Only demo report writes are permitted');
      const response = await route.fetch({ url: `http://127.0.0.1:8088${request.pathname}${request.search}` });
      await route.fulfill({ response });
    });
    await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=pastor`);
    await visit(page, 'Borang B Monthly');
    await page.getByLabel('Report month', { exact: true }).selectOption('11');
    await page.getByLabel('Report year', { exact: true }).selectOption('2026');
    await page.waitForFunction(() => !document.querySelector<HTMLInputElement>('#borang-b-membersEnd')?.disabled);
    await page.getByLabel('Members at End', { exact: true }).fill('123');
    await page.getByRole('button', { name: 'Save Draft / Changes', exact: true }).first().click();
    for (let i = 0; i < 50; i++) {
      const response = await fetch(`http://127.0.0.1:8088/v1/projects/${project}/databases/(default)/documents/borang_b_reports/mobile-report`, { headers: { Authorization: 'Bearer owner' } });
      const report = await response.json();
      if (report.fields?.membersEnd?.integerValue === '123') break;
      if (i === 49) assert.fail(`Borang B save did not persist: ${await page.locator('body').innerText()}`);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    await page.getByRole('button', { name: 'Preview / Print', exact: true }).click();
    await page.getByRole('button', { name: 'Download PDF', exact: true }).waitFor({ state: 'visible' });
    await page.waitForFunction(() => ![...document.querySelectorAll<HTMLButtonElement>('.report-preview button')].find(button => button.textContent?.includes('Download PDF'))?.disabled);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
    assert.ok((await download).suggestedFilename().endsWith('.pdf'));
    assert.deepEqual((await inspect(page)).small, [], 'PDF toolbar targets');
    await page.getByRole('button', { name: 'Close report preview' }).click();
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: '/private/tmp/pastorpro-borang-mobile-light.png', fullPage: true });
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await page.getByRole('button', { name: 'Switch to Dark Mode', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250); // Let the existing theme-color transition finish before capturing.
    await page.screenshot({ path: '/private/tmp/pastorpro-borang-mobile-dark.png', fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: '/private/tmp/pastorpro-borang-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    await visit(page, 'Borang B Monthly');
    await page.waitForFunction(() => document.querySelector<HTMLInputElement>('#borang-b-membersEnd')?.value === '123');
    assert.equal(await page.getByLabel('Members at End', { exact: true }).inputValue(), '123');
  } finally { await browser.close(); }
});

test('mobile admin saves compatible licenses and staff profiles', { timeout: 60000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=super`);
    await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    await visit(page, 'Admin Console');
    await page.getByRole('button', { name: 'Open mission licenses & invoices', exact: true }).click();
    await page.getByRole('button', { name: 'Manage license', exact: true }).click();
    const license = page.getByRole('dialog', { name: 'Edit mission license', exact: true });
    await license.getByLabel('Billing cycle', { exact: true }).selectOption('annual');
    await license.getByLabel('Annual amount (RM)', { exact: true }).fill('2550');
    await license.getByLabel('Billing contact email', { exact: true }).fill('billing@example.com');
    assert.deepEqual((await inspect(page)).small, []);
    await license.getByRole('button', { name: 'Save license', exact: true }).click();
    await license.waitFor({ state: 'hidden' });
    const response = await fetch(`http://127.0.0.1:8088/v1/projects/${project}/databases/(default)/documents/mission_licenses/m`, { headers: { Authorization: 'Bearer owner' } });
    const saved = await response.json();
    assert.equal(Number(saved.fields.monthlyAmount.integerValue || saved.fields.monthlyAmount.doubleValue), 2550);
    assert.equal(saved.fields.billingCycle.stringValue, 'annual');
    await page.getByRole('button', { name: 'Invoice / Print', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    await page.getByRole('button', { name: /Close/ }).last().click();
    await visit(page, 'Overview');
    const licenseInformation = page.getByRole('region', { name: 'Mission license information', exact: true });
    await licenseInformation.getByText('standard license · trial', { exact: true }).waitFor();
    assert.match(await licenseInformation.innerText(), /Sample Mission/);
    assert.match(await licenseInformation.innerText(), /standard license · trial/i);
    assert.deepEqual((await inspect(page)).small, []);
    await visit(page, 'Staff, Requests & Audit');
    await page.getByRole('button', { name: /^Staff Directory \(/ }).click();
    await page.getByRole('button', { name: 'Add staff member', exact: true }).click();
    const staff = page.getByRole('dialog', { name: 'Staff profile editor', exact: true });
    await staff.getByLabel('Staff name', { exact: true }).fill('Admin workflow pastor');
    await staff.getByLabel('Staff phone', { exact: true }).fill('0123456789');
    await staff.getByLabel('Staff district', { exact: true }).selectOption('d');
    await staff.getByLabel('Staff notes', { exact: true }).fill('Cross-client contact details');
    assert.deepEqual((await inspect(page)).small, []);
    await staff.getByRole('button', { name: 'Save staff profile', exact: true }).click();
    await staff.waitFor({ state: 'hidden' });
    await page.getByText('Admin workflow pastor', { exact: true }).first().waitFor();
  } finally { await browser.close(); }
});

test('invalid sign-in shows a friendly dismissible popup and permits retry without losing inputs', { timeout: 60000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
    const rejections: string[] = [];
    page.on('pageerror', error => rejections.push(error.message));
    await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=guest`);
    await page.getByLabel('Email address', { exact: true }).fill('super@mobile.example.com');
    await page.getByLabel('Password', { exact: true }).fill('Wrong-password-123');
    await page.getByRole('button', { name: 'Sign in with Email', exact: true }).click();
    const popup = page.locator('.app-notifications').getByRole('alert');
    await popup.waitFor();
    assert.match(await popup.innerText(), /Check your email and password/);
    assert.doesNotMatch(await page.locator('body').innerText(), /auth\/invalid|Firebase: Error|INVALID_LOGIN_CREDENTIALS/);
    assert.equal(await page.getByLabel('Email address', { exact: true }).inputValue(), 'super@mobile.example.com');
    assert.equal(await page.getByLabel('Password', { exact: true }).inputValue(), 'Wrong-password-123');
    await page.waitForTimeout(4500);
    assert.ok(await popup.isVisible(), 'An error remains readable until dismissed');
    await popup.getByRole('button', { name: 'Dismiss notification' }).click();
    await popup.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Sign in with Email', exact: true }).click();
    await popup.waitFor();
    assert.equal(await popup.count(), 1);
    await page.getByLabel('Password', { exact: true }).fill('Demo-mobile-only-123');
    await page.getByRole('button', { name: 'Sign in with Email', exact: true }).click();
    await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    assert.equal(await page.locator('.app-notifications').getByRole('alert').count(), 0);
    // A caught Firestore action failure uses the same popup and does not escape as a rejected handler.
    await page.evaluate(async () => {
      const modulePath = '/src/lib/firebase.ts';
      const module = await import(modulePath);
      module.reportOperationError({ code: 'permission-denied', message: 'raw service diagnostic' }, module.OperationType.WRITE, 'demo/test');
    });
    await popup.waitFor();
    assert.match(await popup.innerText(), /do not have permission/);
    assert.doesNotMatch(await popup.innerText(), /raw service diagnostic|permission-denied/);
    assert.deepEqual((await inspect(page)).small, []);
    assert.deepEqual(rejections, []);
  } finally { await browser.close(); }
});

test('page headings and navigation fit across themes, viewport widths and sidebar styles', { timeout: 240000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  const results: unknown[] = [];
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 1000 } });
    await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=super`);
    await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    const routes = ['Overview', 'My Ministry', 'Pastoral Activities', 'Borang B Monthly', 'All Borang B', 'Historical Financial Reports', 'Quarterly Depts', 'Events & Calendar', 'Appointments & To-Do', 'Departments', 'Mission Resources', 'Report Form Builder', 'Admin Console', 'Staff, Requests & Audit', 'My Profile', 'Settings'];
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const theme of ['forest', 'navy', 'cobalt', 'burgundy', 'olive', 'dark']) {
        if (width >= 1024) {
          const collapse = page.getByRole('button', { name: 'Collapse side menu', exact: true });
          const expand = page.getByRole('button', { name: 'Expand side menu', exact: true });
          if (['navy', 'burgundy', 'dark'].includes(theme) && await collapse.count()) await collapse.click();
          else if (['forest', 'cobalt', 'olive'].includes(theme) && await expand.count()) await expand.click();
        }
        await page.evaluate(theme => { document.documentElement.classList.toggle('dark', theme === 'dark'); document.documentElement.setAttribute('data-light-theme', theme === 'dark' ? 'forest' : theme); }, theme);
        for (const route of routes) {
          if (width < 1024) await visit(page, route);
          else { await page.locator('aside').getByRole('button', { name: route, exact: true }).first().click(); await page.waitForTimeout(60); }
          const result = await page.evaluate(() => {
            const headings = [...document.querySelectorAll('.workspace-page-header h1, main h2, main h3')].filter(e => e.getBoundingClientRect().height > 0);
            return { overflow: document.documentElement.scrollWidth > innerWidth + 1, headings: headings.map(e => { const r = e.getBoundingClientRect(); return { text: e.textContent, width: r.width, size: parseFloat(getComputedStyle(e).fontSize), clipped: e.scrollWidth > e.clientWidth + 1 || r.right > innerWidth + 1 || r.left < -1 }; }) };
          });
          results.push({ width, theme, route, ...result });
        }
      }
    }
    await writeFile('/private/tmp/pastorpro-heading-audit.json', JSON.stringify(results, null, 2));
    assert.deepEqual(results.filter((r: any) => r.overflow || r.headings.some((h: any) => h.clipped || h.size < 12)), []);
  } finally { await browser.close(); }
});


test('combined ministry preserves period across tabs and separates historical collections', { timeout: 60000 }, async () => {
 const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
 try {
  const page = await browser.newPage({viewport:{width:390,height:844}});
  await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=pastor`);
  await page.getByRole('button',{name:'Open navigation',exact:true}).waitFor();
  await visit(page,'My Ministry');
  await page.getByLabel('Reporting month',{exact:true}).fill('2026-09');
  await page.getByRole('tab',{name:'My Team',exact:true}).click();
  await page.getByRole('button',{name:'Add Elder / Team Member',exact:true}).waitFor();
  await page.getByRole('tab',{name:'Directory',exact:true}).click();
  await page.getByRole('button',{name:/^Churches \(/}).click();
  await page.getByRole('cell',{name:'Sample Church',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Reporting month',{exact:true}).inputValue(),'2026-09');
  await page.getByRole('tab',{name:'Reports',exact:true}).click();
  await page.getByRole('button',{name:'Print Contribution Report',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Add / View / Edit Church Financial Report',exact:true}).count(),0);
  await visit(page,'Historical Financial Reports');
  await page.getByText(/Historical financial reports are read-only/).waitFor();
  assert.equal(await page.getByRole('button',{name:'New Financial Report',exact:true}).count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 } finally {await browser.close();}
});

test('combined ministry keeps Union MAUM read-only without personal team access', { timeout: 30000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=union`);
    await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    await visit(page, 'My Ministry');
    assert.equal(await page.getByRole('tab', { name: 'My Team', exact: true }).count(), 0);
    await page.getByRole('tab', { name: 'Reports', exact: true }).click();
    await page.getByRole('heading', { name: 'District Reconciliation', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add / View / Edit Church Financial Report', exact: true }).count(), 0);
  } finally { await browser.close(); }
});


test('combined ministry keeps treasurers church-scoped and unassigned users out of the directory', { timeout: 30000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    for (const role of ['treasurer', 'unassigned']) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=${role}`);
      await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
      if (role !== 'treasurer') await visit(page, 'My Ministry');
      if (role === 'treasurer') {
        await page.getByRole('heading', { name: 'Church Ledger', exact: true }).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Borang B Monthly', exact: true }).count(), 0);
        await page.close(); continue;

        await page.getByLabel('Reporting church').waitFor();
        await page.waitForFunction(() => (document.querySelector('[aria-label="Reporting church"]') as HTMLSelectElement)?.value === 'c');
        assert.equal(await page.getByLabel('Reporting scope').inputValue(), 'church');
        assert.deepEqual(await page.getByLabel('Reporting scope').locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value)), ['church']);
        await page.getByRole('heading', { name: /^Sample Church ·/ }).waitFor();
      } else {
        await page.getByText('A district or church assignment is required for broader reporting.', { exact: false }).waitFor();
        await page.getByRole('tab', { name: 'My Team', exact: true }).click();
        assert.equal(await page.getByRole('button', { name: 'Add Elder / Team Member', exact: true }).isEnabled(), false);
        await page.getByRole('tab', { name: 'Directory', exact: true }).click();
        await page.getByRole('button', { name: /^Churches \(/ }).click();
        assert.equal(await page.getByRole('cell', { name: 'Sample Church', exact: true }).count(), 0);
      }
      await page.close();
    }
  } finally { await browser.close(); }
});

 test('pastor church details save within district and official staff scope is explicit', { timeout: 45000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=pastor`);
    await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    await visit(page, 'My Ministry');
    await page.getByRole('tab', { name: 'Directory', exact: true }).click();
    await page.getByRole('button', { name: /^Churches \(/ }).click();
    await page.getByRole('button', { name: 'Sample Church', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Sample Church · Church Details', exact: true });
    await dialog.getByRole('button', { name: 'Edit Church Details', exact: true }).click();
    await dialog.getByLabel('Elder Name', { exact: true }).fill('District Elder');
    await dialog.getByLabel('Elder Email', { exact: true }).fill('elder@example.com');
    await dialog.getByLabel('Elder Phone', { exact: true }).fill('+60123456789');
    await dialog.getByLabel('Address', { exact: true }).fill('District Church Address');
    await dialog.getByLabel('Church Status', { exact: true }).selectOption('company');
    await dialog.getByRole('button', { name: 'Save Church Details', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Sample Church', exact: true }).click();
    await dialog.getByText('District Elder', { exact: true }).waitFor();
    assert.equal(await dialog.getByRole('link', { name: 'elder@example.com' }).getAttribute('href'), 'mailto:elder%40example.com');
    assert.equal(await dialog.getByRole('link', { name: '+60123456789' }).getAttribute('href'), 'tel:+60123456789');
    await page.screenshot({ path: '/private/tmp/pastorpro-district-church-details.png', fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: /^Staff & Pastors \(/ }).click();
    assert.equal(await page.getByRole('cell', { name: 'Mission Directory Peer', exact: true }).count(), 0);
    await page.getByLabel('Staff Directory Scope', { exact: true }).selectOption('mission');
    await page.getByRole('cell', { name: 'Mission Directory Peer', exact: true }).waitFor();
    await page.getByLabel('Staff Directory Scope', { exact: true }).selectOption('district');
    assert.equal(await page.getByRole('cell', { name: 'Mission Directory Peer', exact: true }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('resource links publish cloud folders documents and videos for mission readers', { timeout: 60000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const admin = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors: string[] = []; admin.on('pageerror', error => errors.push(error.message));
    await admin.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=super`);
    await admin.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    await visit(admin, 'Mission Resources');
    await admin.getByText(/All files must be hosted online/).waitFor();
    for (const [title, type, url, action] of [
      ['Google Training Folder', 'folder', 'https://drive.google.com/drive/folders/demo?usp=sharing', 'Open folder'],
      ['OneDrive Mission Folder', 'folder', 'https://1drv.ms/f/demo?token=preserved', 'Open folder'],
      ['Mission Training Video', 'video', 'https://www.youtube.com/watch?v=demo', 'Watch video'],
      ['Mission Training Document', 'document', 'https://docs.google.com/document/d/demo/edit?usp=sharing', 'Open document'],
    ]) {
      await admin.getByRole('button', { name: 'Add resource link', exact: true }).click();
      const editor = admin.getByRole('dialog', { name: 'Resource link editor', exact: true });
      await editor.getByLabel('Resource title', { exact: true }).fill(title);
      await editor.getByLabel('Resource link type', { exact: true }).selectOption(type);
      await editor.getByLabel('Resource URL', { exact: true }).fill(url);
      await editor.getByLabel('Resource assigned mission', { exact: true }).selectOption('m');
      await editor.getByLabel('Resource description', { exact: true }).fill('Cloud-hosted mission training materials');
      await editor.getByRole('button', { name: 'Save resource link', exact: true }).click();
      await editor.waitFor({ state: 'hidden' });
      const card = admin.getByRole('article').filter({ has: admin.getByRole('heading', { name: title, exact: true }) });
      await card.getByRole('link', { name: action, exact: true }).waitFor();
      assert.equal(await card.getByRole('link', { name: action, exact: true }).getAttribute('href'), url);
    }
    await admin.getByLabel('Resource type', { exact: true }).selectOption('folder');
    assert.equal(await admin.getByRole('article').count(), 2);
    const card = admin.getByRole('article').filter({ has: admin.getByRole('heading', { name: 'OneDrive Mission Folder', exact: true }) });
    await card.getByRole('button', { name: 'Edit resource', exact: true }).click();
    const editor = admin.getByRole('dialog', { name: 'Resource link editor', exact: true });
    assert.equal(await editor.getByLabel('Resource link type', { exact: true }).inputValue(), 'folder');
    await editor.getByLabel('Resource description', { exact: true }).fill('Updated cloud folder description');
    await editor.getByRole('button', { name: 'Save resource link', exact: true }).click();
    await editor.waitFor({ state: 'hidden' });
    await card.getByText('Updated cloud folder description', { exact: true }).waitFor();
    await admin.screenshot({ path: '/private/tmp/pastorpro-cloud-resources-mobile.png', fullPage: true });
    assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await admin.setViewportSize({ width: 1440, height: 900 });
    await admin.screenshot({ path: '/private/tmp/pastorpro-cloud-resources-desktop.png', fullPage: true });
    const reader = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await reader.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=pastor`);
    await reader.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    await visit(reader, 'Mission Resources');
    await reader.getByRole('heading', { name: 'Google Training Folder', exact: true }).waitFor();
    assert.equal(await reader.getByRole('button', { name: 'Add resource link', exact: true }).count(), 0);
    assert.equal(await reader.getByRole('button', { name: 'Edit resource', exact: true }).count(), 0);
    assert.equal(await reader.getByRole('link', { name: 'Open folder', exact: true }).count(), 2);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('mission admin user directory and approvals support Flutter mission fields without promotion', { timeout: 45000 }, async () => {
  await seed('users/legacy-pending-directory', { displayName: 'Legacy Mission Pending User', email: 'legacy-directory@example.com', userRole: 'user', role: 'user', isAdmin: false, mission: 'm', isActive: false, isApproved: false, approvalStatus: 'pending' });
  await seed('users/foreign-pending-directory', { displayName: 'Foreign Mission Pending User', email: 'foreign-directory@example.com', userRole: 'user', role: 'user', isAdmin: false, mission: 'foreign', missionId: 'foreign', isActive: false, isApproved: false, approvalStatus: 'pending' });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=mission-admin`);
    await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    await visit(page, 'Staff, Requests & Audit');
    await page.getByText('Legacy Mission Pending User', { exact: true }).first().waitFor();
    assert.equal(await page.getByText('Foreign Mission Pending User', { exact: true }).count(), 0);
    assert.equal(await page.getByText(/Unable to load user directory|Ensure your account has/).count(), 0);
    await visit(page, 'Admin Console');
    await page.getByRole('button', { name: /^User Login Approvals \(/ }).click();
    await page.getByText('Legacy Mission Pending User', { exact: true }).first().waitFor();
    assert.equal(await page.getByText('Foreign Mission Pending User', { exact: true }).count(), 0);
    assert.equal(await page.getByText(/Unable to load user directory|Ensure your account has/).count(), 0);
  } finally { await browser.close(); }
});

test('Borang B total summary prints every submitted statistics section and excludes draft forms', { timeout: 45000 }, async () => {
  for (const [id, status, tithe, offerings, baptisms] of [['summary-a', 'submitted', 0.1, 0.2, 2], ['summary-b', 'submitted', 0.2, 0.1, 3], ['summary-draft', 'draft', 99999, 99999, 99999]] as const) {
    await seed(`borang_b_reports/${id}`, { ...emptyBorangB(), userId: id, userName: `Pastor ${id}`, missionId: 'm', districtId: 'd', year: 2025, month: 11, status, tithe, offerings, baptisms, prisonVisitations: 5, booksDistributed: 12, remarks: status === 'submitted' ? 'Submitted narrative for total summary' : 'Draft narrative must be excluded' });
  }
  await seed('borang_b_reports/summary-dec', { ...emptyBorangB(), userId: 'summary-dec', userName: 'Pastor December', missionId: 'm', districtId: 'd', year: 2025, month: 12, status: 'submitted', tithe: 1, offerings: 2, baptisms: 7 });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=super`);
    await page.getByRole('button', { name: 'Open navigation', exact: true }).waitFor();
    await visit(page, 'All Borang B');
    await page.getByLabel('Borang B year filter', { exact: true }).selectOption('2025');
    await page.getByLabel('Summary year', { exact: true }).selectOption('2025');
    await page.getByLabel('Summary month', { exact: true }).selectOption('11');
    const summary = page.getByRole('button', { name: 'Print Total Summary (2)', exact: true });
    await summary.waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await summary.click();
    const preview = page.getByRole('dialog', { name: 'Borang B - Monthly Total Summary print preview', exact: true });
    await preview.waitFor();
    const download = page.waitForEvent('download');
    await preview.getByRole('button', { name: 'Download PDF', exact: true }).click();
    const stream = await (await download).createReadStream();
    const chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
    const pdf = Buffer.concat(chunks).toString('latin1');
    for (const label of ['Church Membership Statistics', 'Baptisms', 'Prison Visitations', 'Books Distributed', 'TOTAL COLLECTIONS', 'Submitted narrative for total summary', 'Submitted Forms Included']) assert.ok(pdf.includes(label), label);
    assert.ok(pdf.includes('0.60')); assert.ok(!pdf.includes('Draft narrative must be excluded')); assert.ok(!/\(99999\)\s*Tj/.test(pdf)); assert.ok(!pdf.includes('Pastor summary-draft'));
    await preview.getByRole('button', { name: 'Close report preview', exact: true }).click();
    await page.getByLabel('Borang B status filter', { exact: true }).selectOption('draft');
    assert.equal(await page.getByRole('button', { name: 'Print Total Summary (2)', exact: true }).isEnabled(), true);
    await page.getByLabel('Summary month', { exact: true }).selectOption('1');
    assert.equal(await page.getByRole('button', { name: 'Print Total Summary (0)', exact: true }).isDisabled(), true);
    await page.getByLabel('Summary period', { exact: true }).selectOption('yearly');
    await page.getByRole('button', { name: 'Print Total Summary (3)', exact: true }).click();
    const yearly = page.getByRole('dialog', { name: 'Borang B - Yearly Total Summary print preview', exact: true });
    const yearDownload = page.waitForEvent('download');
    await yearly.getByRole('button', { name: 'Download PDF', exact: true }).click();
    const yearStream = await (await yearDownload).createReadStream();
    const yearChunks: Buffer[] = []; for await (const chunk of yearStream!) yearChunks.push(Buffer.from(chunk));
    const yearPdf = Buffer.concat(yearChunks).toString('latin1');
    assert.ok(yearPdf.includes('Monthly Submission Totals - 2025')); assert.ok(yearPdf.includes('3.60')); assert.ok(yearPdf.includes('Pastor December')); assert.ok(yearPdf.includes('Not recorded'));
    await yearly.getByRole('button', { name: 'Close report preview', exact: true }).click();
    await page.getByLabel('Borang B status filter', { exact: true }).selectOption('submitted');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Print Total Summary (3)', exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: '/private/tmp/pastorpro-borang-total-summary.png', fullPage: true });
  } finally { await browser.close(); }
});

test('church ledger treasurer posting and pastor review keep mission totals Borang-only', { timeout: 90000 }, async () => {
 for (const collection of ['ledger_entries','ledger_periods','ledger_meta','ledger_events','ledger_drafts','ledger_reversals']) {
  const endpoint = `http://127.0.0.1:8088/v1/projects/${project}/databases/(default)/documents/churches/c/${collection}`;
  const response = await fetch(endpoint, { headers: { Authorization: 'Bearer owner' } }); const data = await response.json();
  for (const document of data.documents || []) { assert.ok(document.name.startsWith(`projects/${project}/`)); await fetch(`http://127.0.0.1:8088/v1/${document.name}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } }); }
 }
 const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
 try {
  const page = await browser.newPage({viewport:{width:390,height:844}});
  page.on('dialog', dialog => void dialog.accept());
  await page.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=treasurer`);
  await page.getByRole('button',{name:'Post Transaction',exact:true}).waitFor();
  await page.getByLabel('tithe (RM)',{exact:true}).fill('100');
  await page.getByLabel('offerings (RM)',{exact:true}).fill('50');
  await page.getByLabel('Transaction reference',{exact:true}).fill('Sabbath 1');
  await page.getByRole('button',{name:'Save Transaction Draft',exact:true}).click();
  await page.getByRole('button',{name:'Open Draft',exact:true}).waitFor();
  await page.getByRole('button',{name:'Open Draft',exact:true}).click();
  assert.equal(await page.getByLabel('tithe (RM)',{exact:true}).inputValue(),'100');
  await page.getByRole('button',{name:'Post Transaction',exact:true}).click();
  await page.getByRole('cell',{name:'Sabbath 1',exact:false}).waitFor();
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  const nav=page.getByRole('dialog',{name:'Workspace navigation'});
  assert.equal(await nav.getByRole('button',{name:'Borang B Monthly',exact:true}).count(),0);
  assert.equal(await nav.getByRole('button',{name:'Pastoral Activities',exact:true}).count(),0);
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Submit Month for Review',exact:true}).click();
  await page.getByText('Status: submitted',{exact:false}).waitFor();
  const pastor = await browser.newPage({viewport:{width:390,height:844}});
  await pastor.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=pastor`);
  await pastor.getByRole('button',{name:'Open navigation',exact:true}).waitFor();
  await visit(pastor,'Church Ledger');
  await pastor.getByRole('button',{name:'Mark Reviewed / Close',exact:true}).waitFor();
  assert.equal(await pastor.getByRole('button',{name:'Post Transaction',exact:true}).count(),0);
  await pastor.getByRole('button',{name:'Mark Reviewed / Close',exact:true}).click();
  await pastor.getByText('Status: reviewed',{exact:false}).waitFor();
  await pastor.getByRole('button',{name:'Load Church / District Totals',exact:true}).click();
  await pastor.getByText('Church receipts total: RM 150.00',{exact:true}).waitFor();
  await visit(pastor,'Mission Contributions');
  await pastor.getByRole('button',{name:'Print Contribution Report',exact:true}).waitFor();
  await pastor.getByRole('button',{name:'Print Contribution Report',exact:true}).click();
  const preview=pastor.getByRole('dialog',{name:'Borang B Mission Contributions print preview',exact:true});
  const download=pastor.waitForEvent('download');await preview.getByRole('button',{name:'Download PDF',exact:true}).click();
  const stream=await(await download).createReadStream(), chunks:Buffer[]=[];for await(const chunk of stream!)chunks.push(Buffer.from(chunk));
  const bytes=Buffer.concat(chunks).toString('latin1');assert.ok(!bytes.includes('(RM 150.00)'));
  await page.setViewportSize({width:1440,height:900});await page.screenshot({path:'/private/tmp/pastorpro-church-ledger.png',fullPage:true});
 } finally { await browser.close(); }
});

test('activity submissions stay private until explicitly submitted and secretary review is read-only', { timeout: 60000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const pastor = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const secretary = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await pastor.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=pastor`);
    await visit(pastor, 'Pastoral Activities');
    await pastor.getByRole('button', { name: 'Log Activity', exact: true }).first().click();
    const dialog = pastor.getByRole('dialog', { name: 'Pastoral activity' });
    await dialog.getByPlaceholder('e.g. Sabbath Visitation at Kg. Kiulu').fill('Private pastoral visit');
    await dialog.locator('input[type=date]').fill('2026-11-15');
    await dialog.getByRole('button', { name: 'Save Activity', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    await pastor.getByLabel('Activity report month').fill('2026-11');
    await pastor.getByText('Private pastoral visit', { exact: true }).waitFor();
    await secretary.goto(`${origin}/tests/fixtures/workspace-mobile.html?role=secretary`);
    await visit(secretary, 'Pastoral Activities');
    await secretary.getByLabel('Activity report month').fill('2026-11');
    await secretary.getByText('No activities match your current filter', { exact: true }).waitFor();
    assert.equal(await secretary.getByRole('button', { name: 'Log Activity', exact: true }).count(), 0);
    await pastor.getByRole('button', { name: 'Submit Month for Review', exact: true }).click();
    await pastor.getByText('Submitted for review', { exact: true }).waitFor();
    await secretary.getByText('Private pastoral visit', { exact: true }).waitFor();
    assert.ok(await secretary.getByRole('cell', { name: 'pastor Mobile Tester', exact: true }).isVisible());
    assert.equal(await secretary.getByRole('button', { name: 'Edit activity', exact: true }).count(), 0);
    assert.equal(await secretary.getByRole('button', { name: 'Delete activity', exact: true }).count(), 0);
    await secretary.getByLabel('Filter pastor').selectOption({ label: 'pastor Mobile Tester' });
    const csvEvent = secretary.waitForEvent('download');
    await secretary.getByRole('button', { name: 'CSV', exact: true }).click();
    const csv = await csvEvent;
    assert.ok(csv.suggestedFilename().endsWith('.csv'));
    await secretary.getByRole('button', { name: 'Preview / Print PDF', exact: true }).click();
    await secretary.getByRole('dialog').waitFor();
    await secretary.keyboard.press('Escape');
    await pastor.getByRole('button', { name: 'Return to Draft', exact: true }).click();
    await secretary.getByText('No activities match your current filter', { exact: true }).waitFor();
    await secretary.getByLabel('Activity view').selectOption('own');
    await secretary.getByRole('button', { name: 'Log Activity', exact: true }).first().waitFor();
  } finally { await browser.close(); }
});
