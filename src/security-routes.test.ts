import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.join(__dirname, 'index.ts'), 'utf8');

test('all owner pages and owner data APIs require the admin session', () => {
  const protectedRoutes = [
    "app.get('/api/customers/search', requireAdmin,",
    "app.get('/api/inquiries/check-phone', requireAdmin,",
    "app.get('/inquiry/create', requireAdmin,",
    "app.post('/inquiry/create', requireAdmin, requireSameOrigin,",
    "app.get('/quotes', requireAdmin,",
    "app.get('/quote/create', requireAdmin,",
    "app.post('/quote/create', requireAdminOrPilotInternal, requireSameOrigin,",
    "app.post('/admin/quote/:token/convert', requireAdmin, requireSameOrigin,",
    "app.post('/admin/invoice/:token/mark-paid', requireAdmin, requireSameOrigin,",
    "app.post('/admin/expenses/receipts', requireAdmin, requireSameOrigin, acceptExpenseReceiptUpload,",
    "app.get('/admin/receipts/audit', requireAdmin,",
    "app.post('/admin/receipts/backfill', requireAdmin, requireSameOrigin,",
    "app.get('/admin/dashboard', requireAdmin,",
    "app.get('/admin/analytics/purchase-cycles', requireAdmin,",
    "app.post('/admin/china-shipments/:shipmentId/driver-payments', requireAdmin, requireSameOrigin,",
    "app.get('/admin/costs', requireAdmin,",
    'app.get(QUOTATION_IMAGE_READY_HANDSHAKE_PATH, requireAdmin,',
    "app.post('/admin/china-shipments', requireAdmin, requireSameOrigin,",
    "app.post('/admin/costs', requireAdmin, requireSameOrigin,",
    "app.post('/admin/finance/sync', requireAdmin, requireSameOrigin,",
  ];
  for (const route of protectedRoutes) assert.ok(source.includes(route), `missing protection: ${route}`);
  assert.ok(!/ADMIN_PASSWORD\s*\|\|\s*['"][^'"]+/.test(source), 'admin password must never have a default');
});

test('optional attribution uses owner security and hooks only when injected', () => {
  assert.ok(source.includes('let attributionRuntime: { router: express.Router; hooks: AttributionBusinessHooks } | null = null;'));
  assert.ok(source.indexOf('attributionRuntime ? attributionRuntime.router') < source.indexOf("app.use(express.json({ limit: '1mb' }))"));
  const start = source.indexOf('export const configureAttribution');
  const end = source.indexOf('const quotationImageReadyHandshakeRunKey', start);
  const configuration = source.slice(start, end);
  assert.ok(configuration.includes('if (!configuration.enabled)'));
  assert.ok(configuration.includes('requireOwner: requireAdmin'));
  assert.ok(configuration.includes('requireSameOrigin(req, res'));
  assert.ok(configuration.includes("safeEqual(String(req.get('x-csrf-token') || ''), getOwnerFormToken())"));
  assert.ok(configuration.includes('createAttributionBusinessHooks(configuration.store, configuration.now, reportError, () => projector.requestFlush())'));
  assert.ok(source.includes('attributionRuntime?.hooks.inquiry(values.attributionCode, inquiryId)'));
  assert.ok(source.includes('attributionRuntime?.hooks.quote(selectedCode'));
  assert.ok(source.includes('transferredInquiryId !== canonicalInquiryRecordId'));
  assert.ok(source.includes('attributionRuntime?.hooks.order(quote.id, orderRecordId)'));
});

test('owner-only quotation-image TEST route is isolated from Production data and worker behavior', () => {
  const start = source.indexOf('app.get(QUOTATION_IMAGE_READY_HANDSHAKE_PATH, requireAdmin,');
  const end = source.indexOf('if (BROWSER_QUOTATION_IMAGE_BRIDGE && QUOTATION_IMAGE_RENDERER_URL)', start);
  assert.ok(start >= 0 && end > start, 'owner-only TEST handshake route must exist');
  const route = source.slice(start, end);
  for (const required of [
    'requireAdmin',
    'requireSameOrigin',
    'quotationImageBridgeCsp(QUOTATION_IMAGE_READY_HANDSHAKE_RENDERER_URL)',
    'quotationImageReadyHandshakeFixture',
  ]) assert.ok(route.includes(required), `TEST handshake route missing ${required}`);
  assert.equal((route.match(/requireAdmin/g) || []).length, 6, 'all TEST page/data routes require owner auth');
  assert.equal((route.match(/requireSameOrigin/g) || []).length, 4, 'all TEST bridge calls require same origin');
  for (const forbidden of [
    'tableQuotes', 'tableOrders', 'tableOrderItems', 'tableCustomers',
    'quotationImageRuntime', 'Airtable', 'publicToken', 'quoteToken',
  ]) assert.ok(!route.includes(forbidden), `TEST handshake route must not access ${forbidden}`);

  const productionWorker = source.slice(end, source.indexOf('type AirtableMetadataField', end));
  assert.ok(productionWorker.includes("app.get('/quotation-image/browser-bridge', requireAdmin,"));
  assert.ok(productionWorker.includes('browserQuotationImageClientHtml(QUOTATION_IMAGE_RENDERER_URL, {'));
  assert.ok(productionWorker.includes('deferRendererLoadUntilListener: true'));
  assert.ok(productionWorker.includes("app.get('/quotation-image/browser-bridge/next'"));
  assert.ok(productionWorker.includes('scheduleLatestRetryableQuotationImage'));
  assert.ok(productionWorker.includes('tableQuotes.select'));
  assert.ok(productionWorker.includes('BROWSER_QUOTATION_IMAGE_BRIDGE.complete'));
  assert.ok(!productionWorker.includes('QUOTATION_IMAGE_READY_HANDSHAKE_PATH'));
});

test('service APIs remain bearer-protected and confirmed', () => {
  const serviceRoutes = [
    '/api/quote-pilot/preview', '/api/quote-pilot/create', '/api/quote-pilot/lookup',
    '/api/production-maintenance/delete-preview', '/api/production-maintenance/delete-confirm',
    '/api/production-maintenance/edit-preview', '/api/production-maintenance/edit-confirm',
    '/api/production-maintenance/cancel-preview', '/api/production-maintenance/cancel-confirm',
  ];
  for (const route of serviceRoutes) {
    assert.match(source, new RegExp(`app\\.post\\('${route.replaceAll('/', '\\/')}', requireQuotePilotApi,`));
  }
});

test('Supplier shipping routes require the dedicated signed request and disabled-by-default gate', () => {
  const start = source.indexOf("app.post('/api/integrations/supplier-shipping/v1/order-item-mappings'");
  const end = source.indexOf("app.post('/admin/china-shipments'", start);
  assert.ok(start >= 0 && end > start, 'Supplier shipping routes must exist before the owner route');
  const routes = source.slice(start, end);
  assert.equal((routes.match(/requireSupplierShippingSignature\(req, res\)/g) || []).length, 2);
  assert.ok(source.includes("options.environment.SUPPLIER_SHIPPING_ENABLED === '1'"));
  assert.ok(source.includes('verifySupplierShippingRequest(secret'));
  assert.ok(routes.includes('supplierShippingItemNoLookupKeys(itemNo)'));
  assert.ok(routes.includes("`{Item No} = '${safeFormulaLiteral(key)}'`"));
  assert.equal((routes.match(/tableOrderItems\.select/g) || []).length, 1,
    'Supplier mapping must use one bounded Airtable lookup for the whole batch');
  assert.ok(routes.includes("logSupplierShippingStatus('batch_result'"));
  assert.ok(routes.includes("logSupplierShippingStatus('batch_exception'"));
  assert.ok(!routes.includes('SUBSTITUTE(TRIM({Item No})'));
  for (const header of ["'x-lks-key-id'", "'x-lks-timestamp'", "'x-lks-signature'"]) {
    assert.ok(source.includes(header), `missing signed Supplier header ${header}`);
  }
  for (const forbidden of ['customerName', 'phone', 'email', 'address', 'Quote Token']) {
    assert.ok(!routes.includes(forbidden), `Supplier routes must not accept ${forbidden}`);
  }
});

test('owner cost page leaves China shipment entry to Supplier Portal while preserving the protected legacy receiver', () => {
  const getStart = source.indexOf("app.get('/admin/costs', requireAdmin,");
  const supplierStart = source.indexOf('const syncSupplierShippingFinance', getStart);
  assert.ok(getStart >= 0 && supplierStart > getStart, 'owner cost page must exist before Supplier receiver setup');
  const page = source.slice(getStart, supplierStart);
  for (const hidden of [
    '建立中國運費批次',
    'Shipment No.／順豐單號',
    'chinaShipmentForm',
    'shipment_item_',
  ]) assert.ok(!page.includes(hidden), `owner cost page must not expose ${hidden}`);
  assert.ok(page.includes('待補訂單成本'));
  assert.ok(page.includes('supplier_item_'));
  assert.ok(source.includes("app.post('/admin/china-shipments', requireAdmin, requireSameOrigin,"));
});

test('driver settlement route cannot write P&L or Business Expenses', () => {
  const start = source.indexOf("app.post('/admin/china-shipments/:shipmentId/driver-payments'");
  const end = source.indexOf("app.get('/admin/costs'", start);
  assert.ok(start >= 0 && end > start, 'driver settlement route must exist');
  const route = source.slice(start, end);
  assert.ok(route.includes("safeEqual(String(req.body.csrf || ''), getOwnerFormToken())"));
  assert.ok(route.includes('tableChinaShipments.update'));
  for (const forbidden of ['tableBusinessExpenses.update', 'tableBusinessExpenses.create', 'tableMonthlyFinance.update', 'syncMonthlyFinance(']) {
    assert.ok(!route.includes(forbidden), `driver settlement must not call ${forbidden}`);
  }
});

test('Receipt creation route requires no payment evidence and remains CSRF-protected, idempotent and full-total atomic', () => {
  const start = source.indexOf("app.post('/admin/invoice/:token/mark-paid'");
  const end = source.indexOf("app.get(['/receipt/:token'", start);
  assert.ok(start >= 0 && end > start, 'customer payment route must exist');
  const route = source.slice(start, end);
  for (const required of [
    "safeEqual(String(req.body.csrf || ''), getOwnerFormToken())",
    'validateOrderPaymentRequestId',
    "receiptSequenceLock.run('receipt-sequence'",
    'orderPaymentLock.run',
    'planFullReceipt',
    'paymentLogHasRequest',
    'syncMonthlyFinance(orderMonth)',
  ]) assert.ok(route.includes(required), `payment route missing ${required}`);
  for (const forbidden of ['Payment Evidence', 'payment-evidence', 'Dropbox', 'dropbox']) {
    assert.ok(!route.includes(forbidden), `Receipt creation must not depend on ${forbidden}`);
  }
  assert.ok(!route.includes('req.body.amount_received'), 'Receipt creation must not accept a second payment amount');
  for (const field of ["'Receipt Number'", "'Receipt Public Token'", "'Pay Date'", "'Payment Method'", "'Status'"]) {
    assert.ok(route.includes(field), `atomic Receipt update missing ${field}`);
  }
  assert.ok(route.includes('validateReceiptPaymentMethod'));
});

test('Receipt dashboard has one full-settlement action and signed Quote images fetch eagerly', () => {
  assert.ok(source.includes('建立收據＝確認全數收款'));
  assert.ok(source.includes('name="payment_method" required'));
  assert.ok(source.includes('RECEIPT_PAYMENT_METHODS.map'));
  assert.ok(!source.includes('placeholder="今次實收HK$"'));
  assert.ok(!source.includes('>記錄實收</button>'));
  assert.ok(source.includes('loading="eager" fetchpriority="high"'));
  assert.ok(!source.includes('loading="lazy"'));
  assert.ok(source.includes("paidInFull: isEnglish ? 'Paid in full' : '已全數付款'"));
  assert.ok(!source.includes("paidInFull: isEnglish ? '${R.paidInFull}'"));
});

test('public Quote uses a mobile card layout without removing the desktop table width safeguard', () => {
  for (const required of [
    '.quote-items-table { table-layout: fixed; min-width: 836px; }',
    'class="quote-items-wrap"',
    '.quote-items-wrap { overflow: visible; min-width: 0; max-width: 100%; }',
    '.quote-items-table colgroup,',
    '.quote-items-table thead { display: none; }',
    '.quote-items-table .item-main-row td::before',
    'content: attr(data-label);',
    'class="item-cell-type" data-label="${L.itemType}"',
    'class="item-cell-for" data-label="${L.forWhat}"',
    'class="item-sub-accessories"',
    'class="quote-item-card" aria-label="Item ${idx + 1}"',
    'border: 3px solid #a95318;',
    '.quote-items-table .item-main-row .item-cell-index {',
    '全線採用 5MM 高清亞加力厚板',
    '.quote-items-table .quotation-image img { width: 100%; max-width: 420px; }',
  ]) assert.ok(source.includes(required), `missing mobile Quote layout safeguard: ${required}`);
});

test('optional add-on revision is owner-only and reuses authoritative Quote creation', () => {
  assert.match(source, /app\.get\('\/admin\/quote\/:recordId\/revise', requireAdmin,/);
  assert.match(source, /fetch\('\/quote\/create'/);
  assert.match(source, /原本Quote、Invoice及Order完全不會改動/);
});

test('expense receipt inbox is owner-only, direct-to-Airtable, idempotent and excluded from P&L until review', () => {
  const start = source.indexOf("app.post('/admin/expenses/receipts'");
  const end = source.indexOf("app.post('/admin/china-shipments/:shipmentId/driver-payments'", start);
  assert.ok(start >= 0 && end > start, 'expense receipt upload route must exist');
  const route = source.slice(start, end);
  for (const required of [
    'requireAdmin', 'requireSameOrigin', 'acceptExpenseReceiptUpload',
    'validateExpenseReceiptUploadId', 'detectExpenseReceiptFile', 'expenseReceiptSha256',
    'uploadExpenseReceiptToAirtable', 'EXPENSE_RECEIPT_UPLOAD_ID_FIELD', 'EXPENSE_RECEIPT_SHA_FIELD',
    "'Amount HKD': 0", "'Status': 'Pending Review'", 'tableBusinessExpenses.destroy',
  ]) assert.ok(route.includes(required), `expense receipt route missing ${required}`);
  for (const forbidden of ['Dropbox', 'Google Drive', 'Payment Evidence', 'syncMonthlyFinance(']) {
    assert.ok(!route.includes(forbidden), `expense receipt route must not use ${forbidden}`);
  }
  assert.ok(source.includes('enctype="multipart/form-data"'));
  assert.ok(source.includes('name="receipt_file"'));
  assert.ok(source.includes('window.showDirectoryPicker'));
  assert.ok(source.includes("getDirectoryHandle('00 待整理（所有單據先放這裡）', { create: true })"));
  assert.ok(source.includes("getFileHandle('單據自動同步記錄.csv', { create: true })"));
  assert.ok(source.includes("crypto.subtle.digest('SHA-256'"));
  assert.ok(source.includes("'duplicate-skipped'"));
  assert.ok(source.includes("uploadForm.setAttribute('data-local-saved', '1')"));
});

test('public document routes validate native aliases and legacy tokens before Airtable lookup', () => {
  assert.equal((source.match(/if \(!acceptedPublicToken\(token\)\) return publicDocumentNotFound\(res\);/g) || []).length, 7);
  assert.ok(!source.includes('/^[a-f0-9]{32}$/'));
});

test('short customer paths are native aliases and long paths remain backward compatible', () => {
  for (const route of [
    "app.get(['/quote/:token', '/q/:token']",
    "app.get(['/invoice/:token', '/i/:token']",
    "app.get(['/receipt/:token', '/r/:token']",
    "app.get(['/quote/:token/customer-info', '/q/:token/info']",
    "app.post(['/quote/:token/customer-info', '/q/:token/info']",
  ]) assert.ok(source.includes(route), `missing short path alias: ${route}`);
  assert.ok(source.includes('`${PUBLIC_BASE_URL}${publicQuotePath(publicToken)}`'));
  assert.ok(source.includes('`${PUBLIC_BASE_URL}${publicCustomerInfoPath(publicToken)}`'));
});

test('customer information form requires one validated acquisition source with clear labels', () => {
  const getStart = source.indexOf("app.get(['/quote/:token/customer-info', '/q/:token/info']");
  const postStart = source.indexOf("app.post(['/quote/:token/customer-info', '/q/:token/info']");
  assert.ok(getStart >= 0 && postStart > getStart, 'customer information routes must exist');
  const formRoute = source.slice(getStart, postStart);
  assert.ok(formRoute.includes('name="howDidYouKnowUs" required'));
  assert.ok(formRoute.includes('CUSTOMER_SOURCE_VALUES.map'));
  assert.ok(formRoute.includes("'如何認識我們？*'"));
  assert.ok(!formRoute.includes('如何認識我們？（選填）'));

  const postEnd = source.indexOf('// ═══════════════════════════════════════════════════════════════════════════', postStart + 20);
  const submitRoute = source.slice(postStart, postEnd);
  const validation = submitRoute.indexOf('normalizeCustomerSource(howDidYouKnowUs)');
  const quoteWrite = submitRoute.indexOf('await tableQuotes.update');
  assert.ok(validation >= 0 && quoteWrite > validation, 'source validation must happen before the Quote write');
  assert.ok(submitRoute.includes("'How Did You Know Us': normalizedHowDidYouKnowUs"));
  assert.ok(submitRoute.includes("'How did you know us?': howKnowUsValue"));
});

test('Quote creation maps bilingual item labels to the locked Inquiry select options', () => {
  assert.ok(source.includes("'Product Interest': mapQuoteItemTypeToInquiryProductInterest(firstItem.itemType)"));
  assert.ok(!source.includes("'Product Interest': firstItem.itemType"));
});

test('owner dashboard exposes auditable Order cost breakdown without calling provisional profit final', () => {
  for (const label of [
    '實付小糖貨款',
    '每張 Order 成本及盈利明細',
    '報價手動Profit',
    '全單優惠',
    '報價中國運費預留',
    '報價香港送貨預留',
    '實付中國運費',
    '香港運費應付',
    '實付香港運費',
    '截至目前現金毛利',
    '預計／權責毛利（上限）',
    'blank／0顯示未付款',
    '本月營運盈利',
    '本月營運現金流出',
    '過往年度遲付只放呢度',
    '計入本月營運盈利',
  ]) assert.ok(source.includes(label), `missing cost breakdown label: ${label}`);
});

test('new Quote persistence links a purchase-cycle Inquiry on the first write', () => {
  const start = source.indexOf('// Attribution belongs to the first customer inquiry');
  const end = source.indexOf('const publicLink =', start);
  assert.ok(start >= 0 && end > start, 'Quote creation block must exist');
  const route = source.slice(start, end);
  const inquiryCreate = route.indexOf('tableInquiries.create');
  const quoteCreate = route.indexOf('tableQuotes.create');
  assert.ok(inquiryCreate >= 0 && quoteCreate > inquiryCreate, 'new Inquiry must exist before first Quote write');
  assert.ok(route.includes("...(canonicalInquiryRecordId ? { 'Inquiry': [canonicalInquiryRecordId] } : {})"));
  assert.ok(!route.includes("tableQuotes.update([{\n          id: createdQuoteRecordId,\n          fields: { 'Inquiry'"), 'linkage must not depend on a second Quote write');
});

test('Create Quote makes an Inquiry multi-Quote history visible before selection', () => {
  const start = source.indexOf('const renderQuoteForm = async');
  const end = source.indexOf("app.post('/quote/create'", start);
  assert.ok(start >= 0 && end > start, 'Create Quote route must exist');
  const route = source.slice(start, end);
  assert.ok(route.includes("f['Related Quote Numbers']"));
  assert.ok(route.includes("已有 Quote: ${relatedQuoteNumbers.join('、')}"));
  assert.ok(route.includes('label + channel + quoteHistory'));
});

test('custom Campaign source details become reusable from Quick Inquiry and Create Quote', () => {
  assert.ok(source.includes('list="quickInquiryCampaignOptions"'));
  assert.ok(source.includes('getActiveCampaignOptions().catch(() => [])'));
  const quickInquiryStart = source.indexOf("app.post('/inquiry/create', requireAdmin, requireSameOrigin,");
  const quoteCreateStart = source.indexOf("app.post('/quote/create', requireAdminOrPilotInternal, requireSameOrigin,");
  assert.ok(quickInquiryStart >= 0 && quoteCreateStart > quickInquiryStart);
  const quickInquiryRoute = source.slice(quickInquiryStart, quoteCreateStart);
  assert.ok(quickInquiryRoute.includes('await rememberManualCampaignOption('));
  assert.ok(quickInquiryRoute.includes('values.campaignSourceDetail'));

  const quoteCreateEnd = source.indexOf('const publicLink =', quoteCreateStart);
  const quoteCreateRoute = source.slice(quoteCreateStart, quoteCreateEnd);
  assert.ok(quoteCreateRoute.includes('campaignSourceDetailWasManual'));
  assert.ok(quoteCreateRoute.includes('await rememberManualCampaignOption(campaignSourceDetail, quoteSourceChannel, quoteNumber)'));
  assert.ok(!quoteCreateRoute.includes("&& !String(canonicalInquiryFields['Campaign / Source Detail'] || '').trim()"));
});

test('server-wide privacy headers, HTML noindex, crawlable robots, and dead sitemaps are present', () => {
  for (const value of [
    "X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet",
    "Cache-Control', 'private, no-store, max-age=0, must-revalidate",
    '<meta name="robots" content="noindex, nofollow, noarchive, nosnippet">',
    "app.get('/robots.txt'",
    "Allow: /",
    "app.all(['/sitemap.xml', '/sitemap_index.xml']",
  ]) assert.ok(source.includes(value), `missing security directive: ${value}`);
});

test('same-origin writes support the active Railway/custom-domain request origin and browser fetch metadata', () => {
  assert.ok(source.includes("req.headers['sec-fetch-site']"));
  assert.ok(source.includes("`${req.protocol}://${requestHost}`"));
});
