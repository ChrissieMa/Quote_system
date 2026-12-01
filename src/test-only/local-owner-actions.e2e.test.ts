import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AddressInfo } from 'node:net';
import { createQuoteApp } from '../index';
import { createLocalQuoteFixtureWithOptions } from './local-quote-fixture';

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

  const unauthenticated = await fetch(`${origin}/quotes`, { redirect: 'manual' });
  assert.equal(unauthenticated.status, 303);
  const login = await fetch(`${origin}/login`, {
    method: 'POST', redirect: 'manual', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'lks', password: 'test-password', next: '/quotes' }),
  });
  assert.equal(login.status, 303);
  const cookie = String(login.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie.includes('='));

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
