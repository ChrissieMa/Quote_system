import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import type { AddressInfo } from 'node:net';
import { createQuoteApp } from '../index';
import { createLocalQuoteFixtureWithOptions } from './local-quote-fixture';

async function setup(t: TestContext, utc: string) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(utc) });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lks-hkt-date-'));
  const pngPath = path.join(dir, 'fictional.png');
  const metadataPath = path.join(dir, 'fictional.json');
  fs.writeFileSync(pngPath, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  fs.writeFileSync(metadataPath, JSON.stringify({
    width: 1280, height: 1280, stateRestored: true,
    request: {
      purpose: 'quotation', product_type: 'display_box',
      dimensions: { unit: 'mm', inner: { length: 280, depth: 180, height: 210 },
        outer: { length: 300, depth: 200, height: 220 }, actual: { length: 300, depth: 200, height: 220 } },
      cabinet_layers: [], accessories: [], colours: { body: 'clear_acrylic', background: 'light_blue_gray' },
      camera_preset: 'quotation_square_three_quarter_v2',
      output: { width: 1280, height: 1280, background: 'configured' },
      branding: { enabled: false, style: 'none' }, show_dimensions: true, show_price: false,
    },
  }));
  const fixture = createLocalQuoteFixtureWithOptions({ pngPath, metadataPath });
  const quotes = fixture.base('Quotes');
  const inquiries = fixture.base('Inquiries');
  const months = fixture.base('Monthly Performance');
  for (const name of ['Quotes', 'Order_2026', 'Order Items']) {
    const table = fixture.base(name);
    await table.destroy((await table.select().all()).map(row => row.id));
  }
  const [december, january] = await months.create([
    { fields: { Month: '2026-12', 'Month Start': '2026-12-01', 'Month End': '2026-12-31' } },
    { fields: { Month: '2027-01', 'Month Start': '2027-01-01', 'Month End': '2027-01-31' } },
  ]);
  const originalMonths = JSON.stringify((await months.select().all()).map(row => row.fields));
  const customerCount = (await fixture.base('Customers').select().all()).length;
  // Finance must not be written even inside this isolated readiness test.
  for (const method of ['create', 'update'] as const) {
    t.mock.method(fixture.base('Monthly Finance'), method, async () => { throw new Error('FINANCE_WRITE_FORBIDDEN'); });
  }
  const realFetch = globalThis.fetch;
  let externalRequests = 0;
  t.mock.method(globalThis, 'fetch', (async (input: any, init?: any) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== '127.0.0.1') { externalRequests++; throw new Error('EXTERNAL_NETWORK_FORBIDDEN'); }
    return realFetch(input, init);
  }) as typeof fetch);
  const runtime = createQuoteApp({ localFixture: fixture, environment: {
    NODE_ENV: 'test', PUBLIC_BASE_URL: 'http://127.0.0.1', QUOTATION_IMAGE_ENABLED: '0',
    ADMIN_USERNAME: 'fictional-owner', ADMIN_PASSWORD: 'fictional-local-password', SESSION_SECRET: 'h'.repeat(64),
  } });
  const server = runtime.app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
    assert.equal(externalRequests, 0);
    assert.equal((await fixture.base('Customers').select().all()).length, customerCount);
    assert.equal(JSON.stringify((await months.select().all()).map(row => row.fields)), originalMonths);
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = await fetch(`${origin}/login`, { method: 'POST', redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'fictional-owner', password: 'fictional-local-password' }) });
  assert.equal(login.status, 303);
  const cookie = String(login.headers.get('set-cookie')).split(';')[0];
  const ownerGet = (route: string) => fetch(`${origin}${route}`, { headers: { Cookie: cookie } });
  const createQuote = (month: string, inquiryRecordId = '') => fetch(`${origin}/quote/create`, {
    method: 'POST', headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contactName: 'FICTIONAL DATE QA', phone: '00000000',
      quoteLanguage: 'English', quoteSourceChannel: 'WhatsApp Direct', inquiryRecordId,
      performanceMonthRecordId: month, validUntil: '2027-01-08',
      items: [{ itemType: 'Display box 展示盒', interL: '27', interD: '27', interH: '36',
        qty: 1, accessories: [], freight: 0, hongKongDelivery: 0, profit: 50 }],
    }),
  });
  return { fixture, quotes, inquiries, december, january, origin, cookie, ownerGet, createQuote };
}

const boundaries = [
  { utc: '2026-12-31T15:59:00.000Z', date: '2026-12-31', month: 'december' as const },
  { utc: '2026-12-31T16:00:00.000Z', date: '2027-01-01', month: 'january' as const },
];

for (const boundary of boundaries) {
  test(`Create Quote at ${boundary.utc} uses ${boundary.date} for new Quote, auto Inquiry and customer view; Created At stays UTC`, async t => {
    const c = await setup(t, boundary.utc);
    const form = await (await c.ownerGet('/quote/create')).text();
    const monthSelect = form.match(/<select[^>]*id="performanceMonthRecordId"[^>]*>([\s\S]*?)<\/select>/)?.[1];
    assert.ok(monthSelect);
    assert.ok(monthSelect.includes(`value="${c.january.id}">2027-01</option>`));
    assert.equal((monthSelect.match(/>2027-01<\/option>/g) || []).length, 1);
    const response = await c.createQuote(c[boundary.month].id);
    const createdHtml = await response.text();
    assert.equal(response.status, 200);
    const records = await c.quotes.select().all();
    const inquiries = await c.inquiries.select().all();
    assert.equal(records.length, 1);
    assert.equal(inquiries.length, 1);
    const quote = records[0];
    assert.equal(quote.fields['Quote Date'], boundary.date);
    assert.equal(quote.fields['Created At'], boundary.utc);
    assert.equal(inquiries[0].fields['Inquiry Date'], boundary.date);
    assert.deepEqual(quote.fields.Inquiry, [inquiries[0].id]);
    assert.deepEqual(quote.fields['Performance Month'], [c[boundary.month].id]);
    assert.deepEqual(inquiries[0].fields['Monthly Performance'], [c[boundary.month].id]);
    assert.ok(createdHtml.includes(`<div class="lbl">Quote Date</div><div class="val">${boundary.date}</div>`));
    const publicHtml = await (await fetch(`${c.origin}/q/${quote.fields['Public Token']}`)).text();
    assert.match(publicHtml, new RegExp(`<div class="lbl">Date<\\/div>\\s*<div class="val-sm">${boundary.date}<\\/div>`));
  });

  test(`Quick Inquiry at ${boundary.utc} keeps its Hong Kong date and correct month link`, async t => {
    const c = await setup(t, boundary.utc);
    const response = await fetch(`${c.origin}/inquiry/create`, { method: 'POST', redirect: 'manual',
      headers: { Cookie: c.cookie, Origin: c.origin, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ phone: '00000001', customerName: 'FICTIONAL QUICK INQUIRY',
        channel: 'WhatsApp Direct', productInterest: 'Display Box' }),
    });
    assert.equal(response.status, 200);
    const inquiries = await c.inquiries.select().all();
    assert.equal(inquiries.length, 1);
    assert.equal(inquiries[0].fields['Inquiry Date'], boundary.date);
    assert.deepEqual(inquiries[0].fields['Monthly Performance'], [c[boundary.month].id]);
    assert.equal((await c.quotes.select().all()).length, 0);
  });
}

test('January Quote reuses an active December Inquiry without changing its original date, acquisition month or UTC timestamp', async t => {
  const c = await setup(t, '2026-12-31T16:00:00.000Z');
  const originalDate = '2026-12-12';
  const originalCreatedAt = '2026-12-12T10:11:12.000Z';
  const [oldInquiry] = await c.inquiries.create([{ fields: {
    'Inquiry No': 'INQ-SYNTHETIC-ORIGINAL', 'Inquiry Date': originalDate, Phone: '00000000',
    'Inquiry Status': 'New', Channel: 'Website', 'Monthly Performance': [c.december.id], 'Created At': originalCreatedAt,
  } }]);
  assert.equal((await c.createQuote(c.january.id, oldInquiry.id)).status, 200);
  const inquiries = await c.inquiries.select().all();
  const quotes = await c.quotes.select().all();
  assert.equal(inquiries.length, 1);
  assert.equal(quotes.length, 1);
  assert.equal(oldInquiry.fields['Inquiry Date'], originalDate);
  assert.equal(oldInquiry.fields['Created At'], originalCreatedAt);
  assert.deepEqual(oldInquiry.fields['Monthly Performance'], [c.december.id]);
  assert.deepEqual(quotes[0].fields.Inquiry, [oldInquiry.id]);
  assert.deepEqual(quotes[0].fields['Performance Month'], [c.january.id]);
  assert.equal(quotes[0].fields['Quote Date'], '2027-01-01');
  assert.equal(quotes[0].fields['Created At'], '2026-12-31T16:00:00.000Z');
  const form = await (await c.ownerGet('/quote/create')).text();
  assert.ok(form.includes(`${originalDate} · INQ-SYNTHETIC-ORIGINAL`));
});
