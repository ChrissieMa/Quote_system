import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import type { AddressInfo } from 'node:net';
import { createQuoteApp } from '../index';
import { createLocalQuoteFixtureWithOptions } from './local-quote-fixture';

// Read the actual production-source names; never repair historic spelling here.
const applicationSource = fs.readFileSync(path.join(__dirname, '..', 'index.ts'), 'utf8');
const monthNames = (constant: string): string[] => {
  const section = applicationSource.match(new RegExp(`const ${constant} = \\[([\\s\\S]*?)\\]`));
  assert.ok(section);
  return [...section[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
};
const orderNames = monthNames('ORDER_MONTH_SELECT_NAMES');
const itemNames = monthNames('ITEM_MONTH_SELECT_NAMES');
const optionsFor = (names: string[], year: number) => names.map(name => `${name}_${year}`);

async function setup(t: TestContext, now: string, include2027 = true) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(now) });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lks-year-readiness-'));
  const pngPath = path.join(dir, 'synthetic.png');
  const metadataPath = path.join(dir, 'synthetic.json');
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
  const orders = fixture.base('Order_2026');
  const items = fixture.base('Order Items');
  const quotes = fixture.base('Quotes');
  const quote = (await quotes.select().all())[0];
  const twoItems = JSON.parse(String(quote.fields['Quote Items JSON'])).slice(0, 2);
  twoItems.forEach((item: any, index: number) => { item.description = `FICTIONAL DECEMBER ITEM ${index + 1}`; });
  await quotes.update([{ id: quote.id, fields: {
    'Quote Number': 'QT-2026-9901', 'Quote Date': '2026-12-01',
    'Quote Items JSON': JSON.stringify(twoItems), 'Sub Total': 300, Total: 300,
    'Order Ref': '', 'Converted Order No': '', 'Converted Invoice No': '',
    Status: 'Ready to Convert',
  } }]);
  await orders.destroy((await orders.select().all()).map(record => record.id));
  await items.destroy((await items.select().all()).map(record => record.id));

  const orderChoices = new Set(optionsFor(orderNames, 2026));
  const itemChoices = new Set(optionsFor(itemNames, 2026));
  if (include2027) {
    optionsFor(orderNames, 2027).forEach(value => orderChoices.add(value));
    optionsFor(itemNames, 2027).forEach(value => itemChoices.add(value));
  }
  const originalOrderCreate = orders.create.bind(orders);
  const originalItemCreate = items.create.bind(items);
  let partialFailure = false;
  orders.create = async inputs => {
    for (const input of inputs) {
      if (!orderChoices.has(String(input.fields['Order Month & Year']))) {
        throw new Error('SYNTHETIC_ORDER_MONTH_OPTION_MISSING');
      }
    }
    return originalOrderCreate(inputs);
  };
  items.create = async inputs => {
    // Airtable checks select options before this small, single-request batch.
    for (const input of inputs) {
      if (!itemChoices.has(String(input.fields.Month))) throw new Error('SYNTHETIC_ITEM_MONTH_OPTION_MISSING');
    }
    const created = await originalItemCreate(partialFailure ? inputs.slice(0, 1) : inputs);
    // Emulate Airtable's automatic inverse linked-record field, absent in the
    // generic local fixture. This is essential for a truthful replay test.
    for (const item of created) {
      for (const orderId of item.fields.Order as string[]) {
        const parent = await orders.find(orderId);
        const existing = (parent.fields['Order Items'] || []) as string[];
        await orders.update([{ id: orderId, fields: { 'Order Items': [...new Set([...existing, item.id])] } }]);
      }
    }
    if (partialFailure) { partialFailure = false; throw new Error('SYNTHETIC_PARTIAL_ITEM_WRITE'); }
    return created;
  };
  let nonLoopbackRequests = 0;
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (async (input: any, init?: any) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== '127.0.0.1') {
      nonLoopbackRequests++;
      throw new Error('TEST_FORBIDS_NON_LOOPBACK_NETWORK');
    }
    return realFetch(input, init);
  }) as typeof fetch);
  const runtime = createQuoteApp({
    environment: { NODE_ENV: 'test', PUBLIC_BASE_URL: 'http://127.0.0.1', QUOTATION_IMAGE_ENABLED: '0',
      ADMIN_USERNAME: 'fictional-owner', ADMIN_PASSWORD: 'fictional-local-password', SESSION_SECRET: 'x'.repeat(64) },
    localFixture: fixture,
  });
  const server = runtime.app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
    assert.equal(nonLoopbackRequests, 0, 'No Production/Finance/message network call is permitted');
  });
  await new Promise<void>(resolve => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = await fetch(`${origin}/login`, { method: 'POST', redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'fictional-owner', password: 'fictional-local-password' }) });
  assert.equal(login.status, 303);
  let cookie = String(login.headers.get('set-cookie')).split(';')[0];
  const relogin = async () => {
    const response = await fetch(`${origin}/login`, { method: 'POST', redirect: 'manual',
      headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username: 'fictional-owner', password: 'fictional-local-password' }) });
    assert.equal(response.status, 303);
    cookie = String(response.headers.get('set-cookie')).split(';')[0];
  };
  const convert = () => fetch(`${origin}/admin/quote/${quote.fields['Public Token']}/convert`, {
    method: 'POST', redirect: 'manual', headers: { Cookie: cookie, Origin: origin },
  });
  const assertComplete = async (date: string, orderMonth: string, itemMonth: string) => {
    const allOrders = await orders.select().all();
    const allItems = await items.select().all();
    assert.equal(allOrders.length, 1);
    assert.equal(allItems.length, 2);
    const order = allOrders[0];
    assert.equal(order.fields['Invoice Date'], date);
    assert.equal(order.fields['Order Month & Year'], orderMonth);
    assert.equal(order.fields['Source Quote Ref'], 'QT-2026-9901');
    assert.deepEqual(order.fields['Order Items'], allItems.map(item => item.id));
    allItems.forEach((item, index) => {
      assert.equal(item.fields.Month, itemMonth);
      assert.deepEqual(item.fields.Order, [order.id]);
      assert.equal(item.fields.Description, twoItems[index].description);
      assert.equal(item.fields['Item No'], `${order.fields['Internal 1 Order No']}-${index === 0 ? 'A' : 'B'}`);
      assert.equal(item.fields.QTY, twoItems[index].qty);
      assert.equal(item.fields['Product Amount'], twoItems[index].amount);
    });
    assert.equal(quote.fields['Order Ref'], order.id);
    assert.equal(quote.fields['Converted Invoice No'], order.fields['Invoice Number']);
    return order;
  };
  return { fixture, orders, items, quote, convert, assertComplete, origin, cookie, relogin, orderChoices, itemChoices,
    injectPartialFailure: () => { partialFailure = true; } };
}

test('HKT 2026-12-31 23:59 converts a two-item December Quote once, retaining December on January replay', async t => {
  const c = await setup(t, '2026-12-31T15:59:00Z');
  assert.equal((await c.convert()).status, 302);
  const original = await c.assertComplete('2026-12-31', 'December_2026', 'December_2026');
  const identities = [original.id, original.fields['Invoice Number'], original.fields['Internal Order No']];
  t.mock.timers.setTime(new Date('2026-12-31T16:00:00Z').getTime());
  assert.equal((await c.convert()).status, 302);
  const replay = await c.assertComplete('2026-12-31', 'December_2026', 'December_2026');
  assert.deepEqual([replay.id, replay.fields['Invoice Number'], replay.fields['Internal Order No']], identities);
});

test('HKT 2027-01-01 00:00 converts the same kind of December Quote into January Order and both Items', async t => {
  const c = await setup(t, '2026-12-31T16:00:00Z');
  assert.equal((await c.convert()).status, 302);
  await c.assertComplete('2027-01-01', 'January_2027', 'January_2027');
  assert.equal((await c.convert()).status, 302);
  await c.assertComplete('2027-01-01', 'January_2027', 'January_2027');
});

test('missing 2027 choices reproduce failure; extending only Order is insufficient; both additions recover the same Order', async t => {
  const c = await setup(t, '2026-12-31T16:00:00Z', false);
  assert.equal((await c.convert()).status, 500);
  assert.equal((await c.orders.select().all()).length, 0);
  optionsFor(orderNames, 2027).forEach(value => c.orderChoices.add(value));
  assert.equal((await c.convert()).status, 500);
  const partiallyCreatedOrder = (await c.orders.select().all())[0];
  assert.ok(partiallyCreatedOrder);
  assert.equal((await c.items.select().all()).length, 0);
  assert.ok(!c.quote.fields['Converted Invoice No'], 'Order-only write must not be advertised as converted');
  optionsFor(itemNames, 2027).forEach(value => c.itemChoices.add(value));
  t.mock.timers.setTime(new Date('2027-01-01T16:00:00Z').getTime());
  // The simulated next-day retry correctly expires the Owner's old session.
  await c.relogin();
  assert.equal((await c.convert()).status, 302);
  assert.equal((await c.assertComplete('2027-01-01', 'January_2027', 'January_2027')).id, partiallyCreatedOrder.id);
  assert.equal((await c.convert()).status, 302);
  await c.assertComplete('2027-01-01', 'January_2027', 'January_2027');
});

test('a persisted partial Item write stays failed on retry without a duplicate Order or false success', async t => {
  const c = await setup(t, '2026-12-31T16:00:00Z');
  c.injectPartialFailure();
  assert.equal((await c.convert()).status, 500);
  const orderId = (await c.orders.select().all())[0].id;
  assert.equal((await c.items.select().all()).length, 1);
  assert.ok(!c.quote.fields['Converted Invoice No']);
  assert.equal((await c.convert()).status, 500);
  assert.deepEqual((await c.orders.select().all()).map(order => order.id), [orderId]);
  assert.equal((await c.items.select().all()).length, 1);
  assert.ok(!c.quote.fields['Converted Invoice No']);
});

test('all twelve 2027 months use actual source spellings, including different February and September labels', async t => {
  assert.deepEqual(orderNames, ['January', 'Febuary', 'March', 'April', 'May', 'June', 'July', 'August', 'Sepember', 'October', 'November', 'December']);
  assert.deepEqual(itemNames, ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
  for (let month = 1; month <= 12; month++) {
    await t.test(`2027 month ${month}`, async child => {
      const date = `2027-${String(month).padStart(2, '0')}-01`;
      const c = await setup(child, `${date}T00:00:00Z`);
      assert.equal((await c.convert()).status, 302);
      await c.assertComplete(date, `${orderNames[month - 1]}_2027`, `${itemNames[month - 1]}_2027`);
    });
  }
});

test('a December Invoice paid in January retains the original Order, Items and invoice month on payment replay', async t => {
  const c = await setup(t, '2026-12-31T15:59:00Z');
  assert.equal((await c.convert()).status, 302);
  const order = await c.assertComplete('2026-12-31', 'December_2026', 'December_2026');
  t.mock.timers.setTime(new Date('2026-12-31T16:00:00Z').getTime());
  const html = await (await fetch(`${c.origin}/quotes`, { headers: { Cookie: c.cookie } })).text();
  const csrf = html.match(/name="csrf" value="([a-f0-9]{64})"/)?.[1];
  assert.ok(csrf);
  const pay = () => fetch(`${c.origin}/admin/invoice/${order.fields['Invoice Public Token']}/mark-paid`, {
    method: 'POST', redirect: 'manual',
    headers: { Cookie: c.cookie, Origin: c.origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf, payment_request_id: `recv_${'a'.repeat(32)}`, payment_method: 'FPS' }),
  });
  assert.equal((await pay()).status, 302);
  const paid = await c.assertComplete('2026-12-31', 'December_2026', 'December_2026');
  assert.equal(paid.id, order.id);
  assert.equal(paid.fields.Status, 'Paid');
  assert.equal(paid.fields['Pay Date'], '2027-01-01');
  assert.equal(paid.fields['Amount Received HKD'], 300);
  assert.ok(paid.fields['Receipt Number']);
  const receipt = paid.fields['Receipt Number'];
  assert.equal((await pay()).status, 302);
  assert.equal((await c.orders.select().all()).length, 1);
  assert.equal((await c.items.select().all()).length, 2);
  assert.equal(paid.fields['Receipt Number'], receipt);
});
