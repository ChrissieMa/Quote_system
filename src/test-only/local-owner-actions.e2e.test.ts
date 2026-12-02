import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { calculatePilotItem } from '../quote-pilot';
import { buildQuotationRenderRequestFromQuoteItem, quotationImageIdempotencyKey } from '../quotation-image';
import { AddressInfo } from 'node:net';
import { createQuoteApp } from '../index';
import { createLocalQuoteFixtureWithOptions } from './local-quote-fixture';
import { isFulfilmentOnlyReissue } from '../reissue-items';
import { formatDeterministicPublicToken } from '../security';

const capture = (html: string, pattern: RegExp, label: string): string => {
  const value = html.match(pattern)?.[1];
  assert.ok(value, `missing ${label}`);
  return value;
};

test('owner can choose a payment method and upload one idempotent expense receipt', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lks-owner-actions-'));
  const pngPath = path.join(dir, 'fixture.png');
  const jsonPath = path.join(dir, 'fixture.json');
  fs.writeFileSync(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  fs.writeFileSync(jsonPath, JSON.stringify({
    width: 1280, height: 1280, stateRestored: true,
    request: {
      purpose: 'quotation', product_type: 'display_box',
      dimensions: {
        unit: 'mm',
        inner: { length: 280, depth: 180, height: 210 },
        outer: { length: 300, depth: 200, height: 220 },
        actual: { length: 300, depth: 200, height: 220 },
      },
      cabinet_layers: [], accessories: [],
      colours: { body: 'clear_acrylic', background: 'light_blue_gray' },
      camera_preset: 'quotation_square_three_quarter_v2',
      output: { width: 1280, height: 1280, background: 'configured' },
      branding: { enabled: false, style: 'none' }, show_dimensions: true, show_price: false,
    },
  }));
  const fixture = createLocalQuoteFixtureWithOptions({ pngPath, metadataPath: jsonPath });
  const runtime = createQuoteApp({
    environment: {
      NODE_ENV: 'test', PUBLIC_BASE_URL: 'http://127.0.0.1',
      QUOTATION_IMAGE_ENABLED: '0', ADMIN_USERNAME: 'lks',
      ADMIN_PASSWORD: 'test-password', SESSION_SECRET: 's'.repeat(64),
    },
    localFixture: fixture,
  });
  const server = runtime.app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  await t.test('fulfilment-only reissues never enter legacy Quote or Invoice items', async () => {
    const order = (await fixture.base('Order_2026').select().firstPage())[0];
    const quoteTable = fixture.base('Quotes');
    const quote = (await quoteTable.select().firstPage())[0];
    const savedItems = quote.fields['Quote Items JSON'];
    await quoteTable.update([{ id: quote.id, fields: { 'Quote Items JSON': JSON.stringify([{ itemType: 'Display box 展示盒', amount: 1280, qty: 1 }]) } }]);
    const beforeQuote = await (await fetch(`${origin}${fixture.urls.share}`)).text();
    const beforeInvoice = await (await fetch(`${origin}${fixture.urls.invoice}`)).text();
    const fields = { 'Item No': 'SYN9901-R1', 'Item Type': '補發配件', 'Product Amount': 0, Order: [order.id], Description: 'SYNTHETIC_REISSUE_NOT_FOR_INVOICE', QTY: 1 };
    assert.equal(isFulfilmentOnlyReissue(fields), true);
    assert.equal(isFulfilmentOnlyReissue({ ...fields, 'Product Amount': 25 }), false);
    assert.equal(isFulfilmentOnlyReissue({ ...fields, 'Item No': 'SYN9901-B' }), false);
    const [added] = await fixture.base('Order Items').create([{ fields }]);
    try {
      assert.equal(await (await fetch(`${origin}${fixture.urls.share}`)).text(), beforeQuote);
      assert.equal(await (await fetch(`${origin}${fixture.urls.invoice}`)).text(), beforeInvoice);
    } finally {
      await quoteTable.update([{ id: quote.id, fields: { 'Quote Items JSON': savedItems } }]);
      // Retain this synthetic fulfilment line for subsequent regression tests.
      assert.equal((await fixture.base('Order Items').find(added.id)).fields.Description, fields.Description);
    }
  });

  await t.test('public English Quote renders saved custom Notes with escaping and line breaks', async () => {
    const quoteTable = fixture.base('Quotes');
    const quote = (await quoteTable.select().firstPage())[0];
    const original = { ...quote.fields };
    const customNotes = 'International shipping costs are not included in this quotation.\n\nPremium 5mm Crystal-Clear Acrylic\n<script>unsafe()</script>';
    try {
      await quoteTable.update([{ id: quote.id, fields: { 'Quote Language': 'English', Notes: customNotes } }]);
      const response = await fetch(`${origin}${fixture.urls.share}`);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.ok(html.includes('International shipping costs are not included in this quotation.'));
      assert.ok(html.includes('Premium 5mm Crystal-Clear Acrylic'));
      assert.ok(html.includes('&lt;script&gt;unsafe()&lt;/script&gt;'));
      assert.ok(!html.includes('<script>unsafe()</script>'));
      assert.ok(!html.includes('All offers are only valid after liking our Facebook Page'));
      assert.match(html, /quotation\.<br\s*\/?><br\s*\/?>Premium/);

      await quoteTable.update([{ id: quote.id, fields: { 'Quote Language': '中文', Notes: '自訂備註：海外運費另計' } }]);
      assert.ok((await (await fetch(`${origin}${fixture.urls.share}`)).text()).includes('自訂備註：海外運費另計'));

      await quoteTable.update([{ id: quote.id, fields: { 'Quote Language': 'English', Notes: '' } }]);
      assert.ok(!(await (await fetch(`${origin}${fixture.urls.share}`)).text()).includes('<div class="section-title">Notes</div>'));

      const defaultNotes = `💡 所有優惠必須 Like Facebook Page 並分享指定 Post 才能享有優惠💡

🤏🏻 全港少數採用 5MM 高清厚板製作展示盒及展示櫃 🤏🏻
💫 購買任何展示盒或展示櫃，附送趟門或一體磁吸結構。💫
➕ 加購優惠 ➕ 如加購背景或刻字，即免費設計及修圖。
💡 獨立燈板 💡 獨立燈板與展示盒分體設計，方便日後升級成疊高展示櫃，燈板亦可靈活轉為上燈或下燈 🚪`;
      await quoteTable.update([{ id: quote.id, fields: { Notes: defaultNotes } }]);
      assert.ok((await (await fetch(`${origin}${fixture.urls.share}`)).text()).includes('All offers are only valid after liking our Facebook Page'));
    } finally {
      await quoteTable.update([{ id: quote.id, fields: original }]);
    }
  });

  await t.test('each public Quote item keeps its number, dimensions, accessories and amount in one card', async () => {
    const html = await (await fetch(`${origin}${fixture.urls.share}`)).text();
    const cards = [...html.matchAll(/<tbody class="quote-item-card" aria-label="Item (\d+)">([\s\S]*?)<\/tbody>/g)];
    assert.deepEqual(cards.map(card => card[1]), ['1', '2', '3', '4']);
    for (const [, number, content] of cards) {
      assert.match(content, new RegExp(`class="item-cell-index" data-label="#">${number}</td>`));
      assert.match(content, /class="item-cell-dimension"/);
      assert.match(content, /class="item-sub-accessories"/);
      assert.match(content, /class="item-sub-amount"/);
    }
    assert.match(html, /class="material-mobile">全線採用 5MM 高清亞加力厚板/);
    const invoice = await (await fetch(`${origin}${fixture.urls.invoice}`)).text();
    assert.doesNotMatch(invoice, /<tbody class="quote-item-card"/);
  });

  const unauthenticated = await fetch(`${origin}/quotes`, { redirect: 'manual' });
  assert.equal(unauthenticated.status, 303);
  const login = await fetch(`${origin}/login`, {
    method: 'POST', redirect: 'manual', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'lks', password: 'test-password', next: '/quotes' }),
  });
  assert.equal(login.status, 303);
  const cookie = String(login.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie.includes('='));

  await t.test('Inquiry selection shows newest dates first and preserves existing Quote links', async () => {
    await fixture.base('Inquiries').create([
      { fields: { 'Inquiry No': 'INQ-SYNTHETIC-OLD', 'Inquiry Date': '2026-10-01' } },
      { fields: { 'Inquiry No': 'INQ-SYNTHETIC-NEW', 'Inquiry Date': '2026-12-01', 'Related Quote Numbers': ['QT-2026-9001'] } },
      { fields: { 'Inquiry No': 'INQ-SYNTHETIC-MIDDLE', 'Inquiry Date': '2026-11-10' } },
    ]);
    const html = await (await fetch(`${origin}/quote/create`, { headers: { Cookie: cookie } })).text();
    assert.ok(html.includes('2026-12-01 · INQ-SYNTHETIC-NEW · 已有 Quote: QT-2026-9001'));
    assert.ok(html.indexOf('INQ-SYNTHETIC-NEW') < html.indexOf('INQ-SYNTHETIC-MIDDLE'));
    assert.ok(html.indexOf('INQ-SYNTHETIC-MIDDLE') < html.indexOf('INQ-SYNTHETIC-OLD'));
  });

  await t.test('owner edits a Draft with preview, retained freight/profit, stale protection and idempotent save', async () => {
    const table = fixture.base('Quotes');
    const initialItem = {
      ...calculatePilotItem({ itemType: '階梯', innerDimensions: {}, outerDimensions: { length: 50, depth: 18, height: 6 },
        levels: 2, quantity: 1, chinaFreight: 40, hongKongDelivery: 10, profit: 20 }),
      item_id: 'b90f7013-dd79-44d0-8c1b-652ffb0bfe47',
    };
    const created = (await table.create([{ fields: {
      'Quote Number': 'QT-2026-9012', Status: 'Draft', 'Quote Items JSON': JSON.stringify([initialItem]),
      'Sub Total': initialItem.amount, Total: Math.ceil(initialItem.amount), 'Discount Type': '無折扣',
      'Public Token': 'synthetic-edit-link-unchanged', Notes: 'Original notes', 'Terms and Conditions': 'Original terms',
      'Contact Name': 'SYNTHETIC OWNER EDIT', 'Quote Language': '中文', 'Valid Until': '2026-12-31',
    } }]))[0];
    const route = `/admin/quote/${created.id}/edit`;
    const requestHeaders = { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json', Accept: 'application/json' };
    assert.equal((await fetch(`${origin}${route}`, { redirect: 'manual' })).status, 303);
    assert.equal((await fetch(`${origin}${route}/preview`, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    const html = await (await fetch(`${origin}${route}`, { headers: { Cookie: cookie } })).text();
    const config = JSON.parse(capture(html, /var quoteEditConfig = (\{[^\n]*\});/, 'edit config'));
    assert.match(html, /id="quoteForm"/);
    assert.match(html, /id="itemsBody"/);
    assert.match(html, /f-accessory-group/);
    assert.doesNotMatch(html, /id="quoteEditForm"|edit-grid/);
    for (const match of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) new vm.Script(match[1]);
    assert.ok(html.includes('中國運費、香港運費及利潤保留原數'));
    const body = {
      snapshot: config.snapshot,
      items: [{ outerL: '50', outerD: '14', outerH: '6', noOfLevels: '2', qty: '1', description: 'Changed size',
        freight: '9999', hongKongDelivery: '9999', profit: '9999' }],
      notes: 'International shipping excluded <script>unsafe()</script>', terms: 'Edited terms', validUntil: '2026-12-30', quoteLanguage: 'English',
    };
    const preview = async (payload = body, csrf = config.csrf) => fetch(`${origin}${route}/preview`, {
      method: 'POST', headers: { ...requestHeaders, 'x-csrf-token': csrf }, body: JSON.stringify(payload),
    });
    assert.equal((await preview(body, 'invalid')).status, 403);
    const wrongOrigin = await fetch(`${origin}${route}/preview`, { method: 'POST', headers: { ...requestHeaders, Origin: 'https://invalid.example', 'x-csrf-token': config.csrf }, body: JSON.stringify(body) });
    assert.equal(wrongOrigin.status, 403);
    const response = await preview();
    assert.equal(response.status, 200, await response.clone().text());
    const plan = await response.json() as { confirmationId: string; newTotal: number };
    assert.equal(plan.newTotal, 130);
    const otherLogin = await fetch(`${origin}/login`, { method: 'POST', redirect: 'manual', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: 'lks', password: 'test-password', next: '/quotes' }) });
    const otherCookie = String(otherLogin.headers.get('set-cookie') || '').split(';')[0];
    const wrongSession = await fetch(`${origin}${route}/confirm`, { method: 'POST', headers: { ...requestHeaders, Cookie: otherCookie, 'x-csrf-token': config.csrf }, body: JSON.stringify({ confirmationId: plan.confirmationId }) });
    assert.equal(wrongSession.status, 409, 'confirmation belongs only to the previewing session');
    assert.equal(created.fields['Quote Items JSON'], JSON.stringify([initialItem]), 'preview must not write');
    const confirm = (id: string) => fetch(`${origin}${route}/confirm`, {
      method: 'POST', headers: { ...requestHeaders, 'x-csrf-token': config.csrf }, body: JSON.stringify({ confirmationId: id }),
    });
    let writes = 0;
    const originalUpdate = table.update.bind(table);
    table.update = async inputs => { writes++; return originalUpdate(inputs); };
    try {
      const responses = await Promise.all([confirm(plan.confirmationId), confirm(plan.confirmationId)]);
      assert.deepEqual(responses.map(entry => entry.status), [200, 200]);
      assert.equal(writes, 1, 'concurrent confirmation must write once');
    } finally { table.update = originalUpdate; }
    const item = JSON.parse(String(created.fields['Quote Items JSON']))[0];
    assert.deepEqual([item.outerL, item.outerD, item.outerH], ['50', '14', '6']);
    assert.deepEqual([item.freight, item.hongKongDelivery, item.profit], [40, 10, 20]);
    assert.equal(created.fields['Public Token'], 'synthetic-edit-link-unchanged');
    assert.equal(created.fields['Contact Name'], 'SYNTHETIC OWNER EDIT');
    assert.equal(created.fields.Total, 130);
    assert.equal(created.fields['Terms and Conditions'], 'Edited terms');
    assert.equal((await confirm(plan.confirmationId)).status, 200);
    const newHtml = await (await fetch(`${origin}${route}`, { headers: { Cookie: cookie } })).text();
    assert.ok(!newHtml.includes('<script>unsafe()</script>'));
    assert.ok(!newHtml.includes('<script>unsafe()</script>'));
    assert.ok(newHtml.includes('\\u003cscript>unsafe()\\u003c/script>'));
    const fresh = JSON.parse(capture(newHtml, /var quoteEditConfig = (\{[^\n]*\});/, 'fresh config'));
    const freshResponse = await preview({ ...body, snapshot: fresh.snapshot });
    assert.equal(freshResponse.status, 200);
    const freshPlan = await freshResponse.json() as { confirmationId: string };
    await table.update([{ id: created.id, fields: { Notes: 'Concurrent update' } }]);
    assert.equal((await confirm(freshPlan.confirmationId)).status, 409);
    assert.equal(created.fields.Notes, 'Concurrent update');
    await table.update([{ id: created.id, fields: { 'Order Ref': 'rec_synthetic_converted' } }]);
    assert.equal((await fetch(`${origin}${route}`, { headers: { Cookie: cookie } })).status, 409);
    assert.equal((await preview()).status, 409);
    await table.update([{ id: created.id, fields: { 'Order Ref': '' } }]);
    await fixture.base('Order_2026').create([{ fields: { 'Source Quote Ref': 'QT-2026-9012' } }]);
    assert.equal((await fetch(`${origin}${route}`, { headers: { Cookie: cookie } })).status, 409, 'partial conversions must also block editing');
  });

  await t.test('outer-based box edits derive inner size, keep row costs and retire stale quotation images', async () => {
    const table = fixture.base('Quotes');
    const item = {
      ...calculatePilotItem({ itemType: 'Display box 展示盒', innerDimensions: { length: 27, depth: 27, height: 36 },
        accessories: { '一體磁吸結構': 1, '上下燈': 1 }, quantity: 1, chinaFreight: 99, hongKongDelivery: 88, profit: 77 }),
      dimensionBasis: '外尺寸為準', item_id: '55a887aa-a99c-4d57-8b8b-b1ee191c3611', quotation_image: {} as any,
    };
    const render = buildQuotationRenderRequestFromQuoteItem(item);
    assert.ok(render);
    item.quotation_image = { contract: 'quotation-image-v1', state: 'ready', idempotency_key: quotationImageIdempotencyKey(item.item_id, render), asset_key: 'synthetic-only.png' };
    const quote = (await table.create([{ fields: {
      'Quote Number': 'QT-2026-9013', Status: 'Draft', 'Quote Items JSON': JSON.stringify([item]),
      'Sub Total': item.amount, Total: Math.ceil(item.amount), 'Discount Type': '無折扣', Notes: '', 'Terms and Conditions': '', 'Quote Language': '中文',
    } }]))[0];
    const route = `/admin/quote/${quote.id}/edit`;
    const html = await (await fetch(`${origin}${route}`, { headers: { Cookie: cookie } })).text();
    const config = JSON.parse(capture(html, /var quoteEditConfig = (\{[^\n]*\});/, 'outer edit config'));
    const headers = { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json', Accept: 'application/json', 'x-csrf-token': config.csrf };
    const preview = await fetch(`${origin}${route}/preview`, { method: 'POST', headers, body: JSON.stringify({
      snapshot: config.snapshot, items: [{ outerL: '30', outerD: '31', outerH: '44.6', qty: '1' }], notes: 'Outer size edited', quoteLanguage: '中文', validUntil: '',
    }) });
    assert.equal(preview.status, 200, await preview.clone().text());
    const plan = await preview.json() as { confirmationId: string };
    assert.equal((await fetch(`${origin}${route}/confirm`, { method: 'POST', headers, body: JSON.stringify(plan) })).status, 200);
    const changed = JSON.parse(String(quote.fields['Quote Items JSON']))[0];
    assert.deepEqual([changed.outerL, changed.outerD, changed.outerH], ['30', '31', '44.6']);
    assert.deepEqual([changed.interL, changed.interD, changed.interH], ['29', '30', '40']);
    assert.deepEqual([changed.freight, changed.hongKongDelivery, changed.profit], [99, 88, 77]);
    assert.equal(changed.quotation_image, undefined, 'old-size image must not remain attached');
  });

  await t.test('Draft owner saves changed accessories, custom extras, add-ons, discounts and product type', async () => {
    const table = fixture.base('Quotes');
    const publicToken = formatDeterministicPublicToken(Date.UTC(2026, 11, 2), Buffer.alloc(32, 21));
    const initial = { ...calculatePilotItem({ itemType: 'Display box 展示盒', innerDimensions: { length: 27, depth: 27, height: 36 },
      accessories: { '趟門': 1 }, quantity: 1, chinaFreight: 99, hongKongDelivery: 88, profit: 77 }),
      dimensionBasis: '內尺寸為準', item_id: 'f52bc5b0-dad1-4d9c-9fbc-75983ed3cd10' };
    const quote = (await table.create([{ fields: { 'Quote Number': 'QT-2026-9021', Status: 'Draft', 'Public Token': publicToken,
      'Quote Items JSON': JSON.stringify([initial]), 'Sub Total': initial.amount, Total: Math.ceil(initial.amount),
      'Discount Type': '無折扣', Notes: '', 'Terms and Conditions': '', 'Quote Language': 'English' } }]))[0];
    const route = `/admin/quote/${quote.id}/edit`;
    const seed = async () => JSON.parse(capture(await (await fetch(`${origin}${route}`, { headers: { Cookie: cookie } })).text(), /var quoteEditConfig = (\{[^\n]*\});/, 'editable Quote seed'));
    const save = async (body: any) => {
      const config = await seed();
      const headers = { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json', 'x-csrf-token': config.csrf };
      const response = await fetch(`${origin}${route}/preview`, { method: 'POST', headers, body: JSON.stringify({ notes: '', quoteLanguage: 'English', validUntil: '', ...body, snapshot: config.snapshot }) });
      assert.equal(response.status, 200, await response.clone().text());
      const plan = await response.json();
      const confirmed = await fetch(`${origin}${route}/confirm`, { method: 'POST', headers, body: JSON.stringify(plan) });
      assert.equal(confirmed.status, 200, await confirmed.clone().text());
      return JSON.parse(String(quote.fields['Quote Items JSON']))[0];
    };
    const extras = { '一體磁吸結構': 1, '彩燈｜獨立上燈板': 1, '背板圖片': 1 };
    const expected = calculatePilotItem({ itemType: 'Display box 展示盒', innerDimensions: { length: 27, depth: 27, height: 36 }, accessories: extras,
      customAccessories: [{ name: 'Synthetic free extra', amountHkd: 0 }], quantity: 1, chinaFreight: 99, hongKongDelivery: 88, profit: 77 });
    let item = await save({ items: [{ itemType: initial.itemType, dimensionBasis: '內尺寸為準', interL: '27', interD: '27', interH: '36', qty: '1', accessories: ['一體磁吸結構'], accessoryQty: extras, customAccessories: [{ name: 'Synthetic free extra', amountHkd: 0 }], optionalAddonSelections: ['右板鏡面'] }],
      promotionType: '舊客戶優惠', discountType: '指定金額扣減', discountMultiplier: '', discountAmountHkd: '25', deliveryOfferReason: '', terms: 'Synthetic editable English terms <script>unsafe()</script>' });
    assert.equal(item.item_id, initial.item_id);
    assert.equal(item.amount, expected.amount);
    assert.deepEqual([item.outerL, item.outerD, item.outerH], ['28', '28', '38.3']);
    assert.deepEqual([item.freight, item.hongKongDelivery, item.profit], [99, 88, 77]);
    assert.equal(item.optionalAddons[0].name, '右板鏡面');
    assert.equal(quote.fields.Total, Math.ceil(expected.amount - 25));
    assert.equal(quote.fields['Discount Amount HKD'], 25);
    const publicHtml = await (await fetch(`${origin}/q/${publicToken}`)).text();
    assert.match(publicHtml, /Synthetic editable English terms &lt;script&gt;unsafe\(\)&lt;\/script&gt;/);
    const panel = calculatePilotItem({ itemType: '單塊板件', forWhat: '左板', innerDimensions: {}, outerDimensions: { length: 30, depth: 20, height: 25 }, quantity: 1,
      chinaFreight: 99, hongKongDelivery: 88, profit: 77 });
    item = await save({ items: [{ itemType: '單塊板件', forWhat: '左板', dimensionBasis: '外尺寸為準', outerL: '30', outerD: '20', outerH: '25', qty: '1',
      accessories: [], accessoryQty: {}, customAccessories: [], optionalAddonSelections: [] }] });
    assert.equal(item.itemType, '單塊板件');
    assert.equal(item.forWhat, '左板');
    assert.equal(item.amount, panel.amount);
    assert.equal(item.item_id, initial.item_id);
    const config = await seed();
    const invalid = await fetch(`${origin}${route}/preview`, { method: 'POST', headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json', 'x-csrf-token': config.csrf },
      body: JSON.stringify({ snapshot: config.snapshot, items: [{ accessoryQty: { '背燈': -1 } }], notes: '', quoteLanguage: 'English', validUntil: '' }) });
    assert.equal(invalid.status, 409);
    // An offer-only edit keeps a manually agreed product amount instead of repricing it.
    await table.update([{ id: quote.id, fields: { 'Quote Items JSON': JSON.stringify([{ ...item, amount: 777 }]), 'Sub Total': 777, Total: 752 } }]);
    item = await save({ items: [{}], promotionType: '舊客戶優惠', discountType: '指定金額扣減', discountMultiplier: '', discountAmountHkd: '30' });
    assert.equal(item.amount, 777);
    assert.equal(quote.fields.Total, 747);
  });

  const quotesHtml = await (await fetch(`${origin}/quotes`, { headers: { Cookie: cookie } })).text();
  for (const method of ['銀行轉帳', 'FPS', 'PayMe', '支票']) assert.ok(quotesHtml.includes(`value="${method}"`));
  const receiptAction = capture(quotesHtml, /action="([^"]+\/mark-paid)"/, 'Receipt action');
  const csrf = capture(quotesHtml, /name="csrf" value="([a-f0-9]{64})"/, 'csrf');
  const paymentRequestId = capture(quotesHtml, /name="payment_request_id" value="(recv_[a-f0-9]{32})"/, 'payment request id');
  const paymentBody = (token: string) => new URLSearchParams({
    csrf: token, payment_request_id: paymentRequestId, payment_method: 'FPS',
  });
  const wrongOrigin = await fetch(`${origin}${receiptAction}`, {
    method: 'POST', redirect: 'manual',
    headers: { Origin: 'https://evil.example.test', Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: paymentBody(csrf),
  });
  assert.equal(wrongOrigin.status, 403);
  const wrongCsrf = await fetch(`${origin}${receiptAction}`, {
    method: 'POST', redirect: 'manual',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: paymentBody('invalid'),
  });
  assert.equal(wrongCsrf.status, 403);
  const paid = await fetch(`${origin}${receiptAction}`, {
    method: 'POST', redirect: 'manual',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: paymentBody(csrf),
  });
  assert.equal(paid.status, 302);
  const replay = await fetch(`${origin}${receiptAction}`, {
    method: 'POST', redirect: 'manual',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: paymentBody(csrf),
  });
  assert.equal(replay.status, 302);
  const paidHtml = await (await fetch(`${origin}/quotes`, { headers: { Cookie: cookie } })).text();
  assert.ok(!paidHtml.includes('建立收據＝確認全數收款'));
  const receiptPath = capture(paidHtml, /href="([^"]+)"[^>]*>View Receipt/, 'Receipt link');
  const receiptHtml = await (await fetch(`${origin}${receiptPath}`)).text();
  assert.ok(receiptHtml.includes('FPS'));

  const dashboardHtml = await (await fetch(`${origin}/admin/dashboard?month=2026-09`, { headers: { Cookie: cookie } })).text();
  for (const label of [
    '本月營運盈利',
    '本月營運現金流出',
    '每月營運開支／實付現金',
    '計入本月營運盈利',
  ]) assert.ok(dashboardHtml.includes(label), `dashboard is missing ${label}`);
  const uploadId = capture(dashboardHtml, /name="upload_request_id" value="(exp_[a-f0-9]{32})"/, 'upload id');
  const uploadCsrf = capture(dashboardHtml, /name="csrf" value="([a-f0-9]{64})"/, 'upload csrf');
  const form = new FormData();
  form.set('csrf', uploadCsrf);
  form.set('month', '2026-09');
  form.set('upload_request_id', uploadId);
  form.set('receipt_note', 'TEST-ONLY office receipt');
  form.set('receipt_file', new Blob([Buffer.from('%PDF-1.7\nTEST-ONLY')], { type: 'application/pdf' }), 'fixture-receipt.pdf');
  const uploaded = await fetch(`${origin}/admin/expenses/receipts`, {
    method: 'POST', redirect: 'manual', headers: { Origin: origin, Cookie: cookie }, body: form,
  });
  assert.equal(uploaded.status, 303);
  assert.match(String(uploaded.headers.get('location')), /expenseReceipt=saved/);

  const duplicateForm = new FormData();
  duplicateForm.set('csrf', uploadCsrf);
  duplicateForm.set('month', '2026-09');
  duplicateForm.set('upload_request_id', `exp_${'b'.repeat(32)}`);
  duplicateForm.set('receipt_file', new Blob([Buffer.from('%PDF-1.7\nTEST-ONLY')], { type: 'application/pdf' }), 'same-file.pdf');
  const duplicate = await fetch(`${origin}/admin/expenses/receipts`, {
    method: 'POST', redirect: 'manual', headers: { Origin: origin, Cookie: cookie }, body: duplicateForm,
  });
  assert.equal(duplicate.status, 303);
  assert.match(String(duplicate.headers.get('location')), /expenseReceipt=duplicate/);
});
