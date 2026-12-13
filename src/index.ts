import express, { NextFunction, Request, Response } from 'express';
import Airtable, { FieldSet } from 'airtable';
import crypto from 'crypto';
import path from 'node:path';
import multer from 'multer';
import { createAttributionRouter, AttributionRouterOptions } from './attribution-router';
import { nextBusinessNumber } from './attribution-numbering-isolation';
import { SyntheticAttributionAcceptance, loadAcceptancePlan } from './attribution-synthetic-acceptance';
import { createSyntheticAcceptanceRouter } from './attribution-synthetic-router';
import { AttributionBusinessHooks, createAttributionBusinessHooks, selectedAttributionCode } from './attribution-business';
import { AttributionProjectionMapping, AttributionProjector } from './attribution-projection';
import { SerializedAirtableProjectionTransport } from './attribution-airtable';
import { attributionOwnerTransferScript } from './attribution-owner-transfer';
import {
  AttributionCompositionInput,
  attributionConfigurationFailure,
  attributionDeploymentConfigPath,
  attributionProofKeyPath,
  composeAttribution,
  loadApprovedAttributionDeploymentFile,
  readAttributionProofKeyFile,
} from './attribution-composition';
import {
  accessoryOrderItemName,
  accessoryStorageName,
  buildPilotPreview,
  calculateOptionalAddonQuotes,
  calculatePilotItem,
  formatDimensionValue,
  formatDimensionWithUnit,
  idempotencyPublicToken,
  issueConfirmationId,
  legacyDiscountMultiplier,
  PILOT_CONFIRMATION_TEXT,
  PILOT_CONFIRMATION_TEXTS,
  resolveAuthoritativeOffer,
  resolveDisplayCaseLevelHeights,
  SHORT_QUOTE_CONFIRMATION_TEXT,
  toCreateQuoteBody,
  verifyConfirmationId,
  type PilotQuoteInput,
} from './quote-pilot';
import { FREIGHT_ESTIMATOR_MODEL } from './freight-estimator';
import { installQuoteEditor, isEditableDraft, quoteEditSnapshot } from './quote-editor';
import { quoteEditorFormScript } from './quote-editor-form';
import { isFulfilmentOnlyReissue } from './reissue-items';
import {
  lookupQuoteRecords,
  validateQuoteLookupQuery,
  type StoredQuoteRecord,
} from './quote-lookup';
import {
  parseShortQuoteText,
  resolveOfferPreset,
  resolveSourceAlias,
  type ShortQuoteClarification,
} from './quote-short';
import {
  analyzeQuoteDeletion,
  issueDeleteConfirmation,
  maintenanceSnapshotFingerprint,
  requiredDeleteConfirmation,
  verifyDeleteConfirmation,
  type MaintenanceRecord,
  type QuoteDeletionSnapshot,
} from './production-maintenance';
import {
  issueMutationConfirmation,
  makeMutationPlan,
  mutationFieldsMatch,
  mutationPlanFingerprint,
  verifyMutationConfirmation,
  type ProductionMutationPlan,
  type ProductionMutationRecord,
} from './production-mutation';
import { installAirtableReadRetry, withAirtableReadRetry } from './airtable-retry';
import { buildChinaShipmentWritePlan, type ChinaShipmentInputItem } from './china-shipment-input';
import { verifySupplierShippingRequest } from './supplier-shipping-auth';
import { AirtableSupplierShippingAdapter } from './supplier-shipping-airtable';
import {
  SupplierShippingContractError,
  SupplierShippingReceiver,
  supplierShippingItemNoLookupKeys,
} from './supplier-shipping-receiver';
import {
  CUSTOMER_SOURCE_VALUES,
  customerSourceLabel,
  normalizeCustomerSource,
} from './customer-source';
import {
  ADMIN_SESSION_COOKIE,
  LoginRateLimiter,
  adminSessionCookie,
  clearAdminSessionCookie,
  generatePublicToken,
  isSameOriginWrite,
  isValidPublicToken,
  issueAdminSession,
  parseCookies,
  publicTokenTtlMs,
  safeEqual,
  sanitizeAdminNextPath,
  verifyAdminSession,
} from './security';
import {
  createImmutableItemId,
  buildQuotationRenderRequestFromQuoteItem,
  ensureImmutableItemIds,
  InMemoryQuotationImageRecoveryClaims,
  isImmutableItemId,
  linkQuoteItemsToOrderItemRecords,
  overlayConfirmedOrderItemsByIdentity,
  prepareNewQuoteItemsForQuotationImageJobs,
  prepareRetryableQuotationImageJobs,
  QuotationImageCoordinator,
  quotationImageEnabled,
  quotationImageIdempotencyKey,
  quotationImageRuntime,
  resolveQuotationImagePresentations,
  quotationImageDisclaimer,
  scheduleQuotationImageJobsAfterWrite,
  type QuotationImagePresentation,
} from './quotation-image';
import {
  createLocalQuoteFixtureWithOptions,
  localQuoteFixtureEnabledWithOptions,
} from './test-only/local-quote-fixture';
import {
  createGoogleDriveQuotationImageProviderFromEnvironment,
  installGoogleDriveQuotationImageProvider,
} from './google-drive-quotation-image';
import {
  BrowserQuotationImageBridge,
  browserQuotationImageClientHtml,
  normalizeQuotationImageRendererUrl,
  quotationImageBridgeCsp,
} from './browser-quotation-image';
import {
  QUOTATION_IMAGE_READY_HANDSHAKE_BRIDGE_PATH,
  QUOTATION_IMAGE_READY_HANDSHAKE_PATH,
  QUOTATION_IMAGE_READY_HANDSHAKE_RENDERER_URL,
  QUOTATION_IMAGE_READY_HANDSHAKE_RUN_HEADER,
  QuotationImageReadyHandshakeFixture,
  quotationImageReadyHandshakeScopedRunKey,
} from './test-only/quotation-image-ready-handshake';
import {
  AirtableQuotationImageMetadataWriter,
  InProcessQuoteItemsLock,
} from './airtable-quotation-image-metadata';
import {
  appendLinkedRecordId,
  firstTouchValue,
  mapQuoteItemTypeToInquiryProductInterest,
  resolveInquiryCycleInactivityDays,
  selectCanonicalInquiry,
} from './inquiry-attribution';
import {
  buildPurchaseCycleAggregate,
  validateAggregateDateRange,
} from './purchase-cycle-aggregate';
import {
  normalizeDimensionBasis,
  OUTER_DIMENSION_BASIS,
  storedDimensionBasis,
} from './dimension-basis';
import {
  buildLegacyCustomerMergeFields,
  customerSearchValuesMatch,
  extractCustomerId,
  loadCustomerSearchSources,
  nonBlankCustomerUpdates,
  normalizePhone,
  reconcileCustomerSearchResults,
  selectCustomerResolutionCandidate,
  selectCanonicalCustomerId,
} from './customer-identity';
import {
  detectExpenseReceiptFile,
  expenseReceiptSha256,
  EXPENSE_RECEIPT_FIELD,
  EXPENSE_RECEIPT_MAX_BYTES,
  EXPENSE_RECEIPT_SHA_FIELD,
  EXPENSE_RECEIPT_UPLOAD_ID_FIELD,
  RECEIPT_PAYMENT_METHODS,
  safeExpenseReceiptFilename,
  safeExpenseReceiptNote,
  uploadExpenseReceiptToAirtable,
  validateExpenseReceiptUploadId,
  validateReceiptPaymentMethod,
} from './expense-receipt-upload';
import {
  calculateOwnerOrderCostBreakdown,
  calculateOwnerFinanceSummary,
  getBusinessExpenseCashAmount,
  getBusinessExpenseDashboardLabel,
  getBusinessExpenseOperatingAmount,
  getOrderAmountReceived,
  hasIssuedReceipt,
  getOrderOutstandingAmount,
  getMacbookInstallmentNumber,
  getDriverSettlement,
  isCancelledOrder,
  MACBOOK_INSTALLMENT_COUNT,
  MACBOOK_INSTALLMENT_EXPENSE_NAME,
  parseDriverPaymentAmountCents,
  parseOutstandingFinanceStatusParts,
  planDriverPayment,
  planFullReceipt,
  auditReceiptBackfill,
  buildFirstDriverShipmentByOrder,
  makeReceiptBackfillUpdate,
  paymentLogHasRequest,
  summarizeOwnerOrderCostCoverage,
  toHkdCents,
  validateDriverPaymentRequestId,
  validateOrderPaymentRequestId,
} from './owner-finance';

type AttributionConfiguration = {
  enabled: boolean;
  store: AttributionRouterOptions['store'];
  validation: AttributionRouterOptions['validation'];
  now: AttributionRouterOptions['now'];
  allowRequest: AttributionRouterOptions['allowRequest'];
  transport: SerializedAirtableProjectionTransport;
  mapping: AttributionProjectionMapping;
};

let activeAttributionConfiguration: ((configuration: AttributionConfiguration) => AttributionProjector | null) | null = null;
export const configureAttribution = (configuration: AttributionConfiguration): AttributionProjector | null => {
  if (!activeAttributionConfiguration) throw new Error('Attribution host is not initialized.');
  return activeAttributionConfiguration(configuration);
};

export const createQuoteApp = (options: {
  environment: NodeJS.ProcessEnv;
  localFixture?: ReturnType<typeof createLocalQuoteFixtureWithOptions>;
  useLegacyFixture?: boolean;
  onMissingRequiredEnvironment?: (name: string) => never;
}) => {

const app = express();
let attributionRuntime: { router: express.Router; hooks: AttributionBusinessHooks } | null = null;
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_req: Request, res: Response, next: () => void) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.use((req, res, next) => attributionRuntime ? attributionRuntime.router(req, res, next) : next());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

const expenseReceiptUploadParser = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: EXPENSE_RECEIPT_MAX_BYTES },
});

const acceptExpenseReceiptUpload = (req: Request, res: Response, next: NextFunction): void => {
  expenseReceiptUploadParser.single('receipt_file')(req, res, error => {
    if (error) {
      logSafeError('Expense receipt upload was rejected before processing.', error);
      res.status(400).send(renderPage('Upload rejected', '<div class="alert alert-danger">單據未有上傳；只接受5MB或以下嘅圖片／PDF。</div><a href="/admin/dashboard" class="btn btn-secondary">返回</a>'));
      return;
    }
    next();
  });
};

const PORT = options.environment.PORT || 3000;
const PUBLIC_BASE_URL = options.environment.PUBLIC_BASE_URL || `http://localhost:${PORT}`;
const PUBLIC_TOKEN_TTL_MS = publicTokenTtlMs(options.environment.PUBLIC_TOKEN_TTL_DAYS);
const QUOTATION_IMAGE_ENABLED = quotationImageEnabled(options.environment.QUOTATION_IMAGE_ENABLED);
const LOCAL_QUOTE_FIXTURE = options.localFixture || (
  options.useLegacyFixture && localQuoteFixtureEnabledWithOptions({
    nodeEnv: options.environment.NODE_ENV,
    enabled: options.environment.LKS_LOCAL_QUOTE_FIXTURE,
    publicBaseUrl: options.environment.PUBLIC_BASE_URL,
  }) ? createLocalQuoteFixtureWithOptions({
      pngPath: String(options.environment.LKS_QUOTATION_IMAGE_FIXTURE_PNG || ''),
      metadataPath: String(options.environment.LKS_QUOTATION_IMAGE_FIXTURE_JSON || ''),
      automaticQuotationImage: options.environment.LKS_LOCAL_QUOTE_FIXTURE_AUTO_IMAGE === '1',
      browserTransportEnabled: options.environment.LKS_LOCAL_3D_BROWSER_TRANSPORT === '1',
      publicPreviewEnabled: options.environment.LKS_LOCAL_PUBLIC_PREVIEW === '1',
      rendererOrigin: String(options.environment.LKS_LOCAL_3D_RENDERER_ORIGIN || ''),
    }) : null
);
const LOCAL_QUOTE_FIXTURE_GOOGLE_DRIVE = Boolean(
  LOCAL_QUOTE_FIXTURE && options.environment.LKS_LOCAL_QUOTE_FIXTURE_GOOGLE_DRIVE === '1',
);
const GOOGLE_DRIVE_QUOTATION_IMAGE_PROVIDER = !QUOTATION_IMAGE_ENABLED
  || (LOCAL_QUOTE_FIXTURE && !LOCAL_QUOTE_FIXTURE_GOOGLE_DRIVE)
  ? null
  : createGoogleDriveQuotationImageProviderFromEnvironment(options.environment);
const QUOTATION_IMAGE_RENDERER_URL = GOOGLE_DRIVE_QUOTATION_IMAGE_PROVIDER
  && !LOCAL_QUOTE_FIXTURE
  ? normalizeQuotationImageRendererUrl(options.environment.QUOTATION_IMAGE_RENDERER_URL)
  : null;
const BROWSER_QUOTATION_IMAGE_BRIDGE = QUOTATION_IMAGE_RENDERER_URL
  ? new BrowserQuotationImageBridge()
  : null;
const PILOT_INTERNAL_TOKEN = crypto.randomBytes(32).toString('hex');
const pilotCreateInFlight = new Map<string, Promise<Record<string, unknown>>>();
const maintenanceDeleteInFlight = new Map<string, Promise<Record<string, unknown>>>();
const maintenanceMutationPlans = new Map<string, ProductionMutationPlan>();
const maintenanceMutationCompleted = new Map<string, Record<string, unknown>>();
const maintenanceMutationInFlight = new Map<string, Promise<Record<string, unknown>>>();
const quotationImageReadyHandshakeFixture = new QuotationImageReadyHandshakeFixture();

if (GOOGLE_DRIVE_QUOTATION_IMAGE_PROVIDER) {
  installGoogleDriveQuotationImageProvider(
    app,
    quotationImageRuntime,
    GOOGLE_DRIVE_QUOTATION_IMAGE_PROVIDER,
  );
}

const LOGO_URL = '/assets/lks-document-logo-20261209.png';
app.get(LOGO_URL, (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.resolve(__dirname, '../assets/lks-document-logo-20261209.png'));
});

// ─── Helpers ───────────────────────────────────────────────────────────────
const generateToken = () => generatePublicToken();

const cleanEnv = (value: string | undefined, fallback: string): string => {
  const v = (value || '').trim();
  if (!v) return fallback;
  const placeholders = [
    '+852 1234 5678', '12345678', 'info@lksdisplaybox.com', 'your company address here',
    'your_airtable_api_key_here', 'your_airtable_base_id_here'
  ].map(s => s.toLowerCase());
  return placeholders.includes(v.toLowerCase()) ? fallback : v;
};

const parseQuoteItems = (raw: unknown): any[] => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw as any[];
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as any[];
    return [];
  }
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return [];
    try {
      const parsed = JSON.parse(s);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

const COMPANY = {
  name: options.environment.COMPANY_NAME || 'LKS Display Box',
  address1: '香港九龍觀塘成業街7號',
  address2: '寧晉中心35樓G1室',
  phone: options.environment.COMPANY_PHONE || '68983722',
  email: options.environment.COMPANY_EMAIL || 'lksdisplaybox@gmail.com',
  website: options.environment.COMPANY_WEBSITE || 'https://lksdisplaybox.online',
};


const DEFAULT_TERMS = `1. 本報價僅供參考，所有尺寸、設計及細節需經客戶確認後方為最終訂單依據。
2. 客戶需自行量度展示物品尺寸，本公司提供之尺寸建議（包括預留約5–10cm空間）僅供參考用途，最終尺寸需由客戶確認，本公司不會就尺寸不合適承擔責任。
3. 所有產品均為訂製產品，訂單確認後恕不接受取消或退款；如需更改尺寸或設計，可能需重新報價及安排製作時間。
4. 本報價之優惠或折扣只於指定期間內有效，逾期將不再適用，本公司保留最終決定權。
5. 訂單確認後將安排生產，一般發貨時間約為30個工作天，長假期可能延長，實際時間視乎訂單情況而定。
6. 本公司不接受因生產或發貨延遲而提出退款之要求。
7. 如因送貨地點之環境限制（包括門口尺寸、樓梯、電梯或通道空間等）導致無法順利送貨或需額外安排，本公司恕不承擔相關責任或費用。
8. 客戶需於收貨時即時檢查產品，如有問題請即時提出，否則視為驗收完成。
9. 如產品因不當使用、人為損壞或自行安裝不當而造成損壞，本公司概不負責。
10. 展示盒為亞加力製品，可能出現輕微加工痕跡，屬正常情況。
11. 一體磁吸結構只適用於單層展示盒，不可疊高使用；如因疊高、超出設計用途或其他不當使用而造成損壞，本公司恕不負責賠償或更換。
12. LKS Display Box 保留最終報價及訂單之決定權。`;

const DEFAULT_PAYMENT_TERMS = `1. 所有訂單均需於確認後支付全數貨款，本公司將於收到全數付款後開始生產。
2. 完成製作後，本公司將根據貨物及包裝後之實際重量計算運費，並另行發出運費發票（Invoice）。
3. 客戶需於送貨前支付相關運費，否則本公司有權暫停或延遲送貨安排。
4. 運費會因貨物重量、尺寸及送貨地點而有所不同，實際金額以最終發出之運費發票為準。
5. 本公司保留最終收費及送貨安排之決定權。`;

const DEFAULT_PAYMENT_TERMS_EN = `1. Full payment is required after order confirmation. Production will begin after full payment is received.
2. After production is completed, LKS Display Box will confirm delivery arrangements according to the order and delivery location.
3. If the order is marked as local delivery included, no separate local delivery fee is required unless there are special delivery arrangements.
4. If the order is marked as LKS fleet delivery fee payable separately, the customer is responsible for the related delivery fee before delivery.
5. LKS Display Box reserves the final decision on payment, delivery and order arrangements.`;

const DEFAULT_QUOTE_NOTES = `💡 所有優惠必須 Like Facebook Page 並分享指定 Post 才能享有優惠💡

🤏🏻 全港少數採用 5MM 高清厚板製作展示盒及展示櫃 🤏🏻
💫 購買任何展示盒或展示櫃，附送趟門或一體磁吸結構。💫
➕ 加購優惠 ➕ 如加購背景或刻字，即免費設計及修圖。
💡 獨立燈板 💡 獨立燈板與展示盒分體設計，方便日後升級成疊高展示櫃，燈板亦可靈活轉為上燈或下燈 🚪`;

const DEFAULT_QUOTE_NOTES_EN = `💡 All offers are only valid after liking our Facebook Page and sharing the designated post. 💡

🤏🏻 LKS Display Box is one of the few Hong Kong brands using 5MM high-clarity thick acrylic panels for display boxes and display cases. 🤏🏻
💫 Any display box or display case order includes a sliding door or magnetic door. 💫
➕ Add-on offer ➕ Add a background or engraving and enjoy free design and image retouching.
💡 Independent light board 💡 The independent light board is separate from the display box, making it easier to upgrade into a stackable display case later. The light board can also be used flexibly as a top light or bottom light. 🚪`;

const DEFAULT_TERMS_EN = `1. This quotation is for reference only. All sizes, design details and specifications must be confirmed by the customer before the order is finalized.
2. Customers are responsible for measuring their display items. Size suggestions provided by LKS Display Box, including the recommended 5–10cm clearance, are for reference only. The final size must be confirmed by the customer.
3. All products are custom-made. Once an order is confirmed, cancellation or refund is not accepted. Any change in size or design may require a new quotation and production schedule.
4. Offers or discounts shown in this quotation are valid only within the specified period. LKS Display Box reserves the final decision.
5. Production will be arranged after order confirmation. Standard production time is around 30 working days. Public holidays or peak seasons may require additional time.
6. Refund requests due to production or delivery delay will not be accepted.
7. If delivery is affected by site restrictions, including doorway size, stairs, lift access or corridor space, LKS Display Box shall not be responsible for related costs or issues.
8. Customers should inspect the product upon delivery. Any issue should be reported immediately; otherwise the product will be treated as accepted.
9. LKS Display Box is not responsible for damage caused by misuse, human damage or incorrect self-installation.
10. Acrylic products may have minor production marks, which are considered normal.
11. Integrated magnetic structures are designed for single-level display boxes only and must not be stacked. LKS Display Box is not responsible for compensation or replacement for damage caused by stacking, use beyond the intended design, or other misuse.
12. LKS Display Box reserves the final decision on all quotations and orders.`;

const MATERIAL_NOTE_EN = 'All LKS display boxes and display cases are made with 5MM high-clarity acrylic panels';

const MATERIAL_NOTE = '本公司全線展示盒及展示櫃均採用 5MM 高清亞加力厚板製作';
const renderQuoteResourceLinks = (isEnglish = false): string => {
  const links = isEnglish
    ? [
      ['📐 Unsure about the size? View the measuring guide', 'https://lksdisplaybox.online/measurement-guide/'],
      ['🎮 Try the 3D display preview', 'https://lksdisplaybox.online/展示盒訂製-3d-效果預覽/'],
      ['🧩 Learn about display box structures and styles', 'https://lksdisplaybox.online/display-box-structure/'],
    ]
    : [
      ['📐 擔心自己尺寸唔啱？即睇量度尺寸教學', 'https://lksdisplaybox.online/measurement-guide/'],
      ['🎮 想自己試吓 3D 展示效果', 'https://lksdisplaybox.online/展示盒訂製-3d-效果預覽/'],
      ['🧩 了解展示盒結構同款式', 'https://lksdisplaybox.online/display-box-structure/'],
    ];
  return `<div class="section quote-resource-links" style="margin-top:16px;">
    <div class="section-title">${isEnglish ? 'Useful Tools' : '有唔明🤨即睇以下實用工具！'}</div>
    <div style="display:grid;gap:9px;font-size:14px;">
      ${links.map(([label, url]) => `<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:none;font-weight:600;">${escapeHtml(label)}<br><span style="font-weight:400;word-break:break-all;">👉 ${escapeHtml(url)}</span></a>`).join('')}
    </div>
  </div>`;
};
const renderPaymentMethodHtml = (isEnglish = false): string => `
  <div class="section">
    <div class="section-title">${isEnglish ? 'Payment Method' : '付款方式'}</div>
    <div class="payment-grid">
      <div class="payment-card">
        <div class="payment-title">${isEnglish ? 'Bank Transfer' : '銀行轉帳'}</div>
        <div>${isEnglish ? 'Bank: HSBC' : '銀行：HSBC'}</div>
        <div>${isEnglish ? 'Account: 582 664 967 838' : '帳號：582 664 967 838'}</div>
      </div>
      <div class="payment-card">
        <div class="payment-title">${isEnglish ? 'FPS' : '轉數快 (FPS)'}</div>
        <div>${isEnglish ? 'Phone number: 68983722' : '電話號碼：68983722'}</div>
      </div>
      <div class="payment-card">
        <div class="payment-title">PayMe</div>
        <div><a href="https://qr.payme.hsbc.com.hk/2/EjV1LxhqMwvqL6h5MN9n3r" target="_blank" rel="noopener noreferrer">${isEnglish ? 'Pay now' : '按此即時付款'}</a></div>
      </div>
    </div>
  </div>`;

// Check required env vars
const requiredEnvVars = [
  'AIRTABLE_API_KEY',
  'AIRTABLE_BASE_ID',
  'AIRTABLE_TABLE_CUSTOMERS',
  'AIRTABLE_TABLE_ORDERS',
  'AIRTABLE_TABLE_ORDER_ITEMS',
  'AIRTABLE_TABLE_QUOTES'
];
for (const envVar of requiredEnvVars) {
  if (!LOCAL_QUOTE_FIXTURE && !options.environment[envVar]) {
    if (options.onMissingRequiredEnvironment) options.onMissingRequiredEnvironment(envVar);
    throw new Error(`Missing required environment variable: ${envVar}`);
  }
}

// Airtable Setup
const base = (LOCAL_QUOTE_FIXTURE?.base || new Airtable({
  apiKey: options.environment.AIRTABLE_API_KEY,
  requestTimeout: 15_000,
}).base(options.environment.AIRTABLE_BASE_ID!)) as Airtable.Base;
if (!LOCAL_QUOTE_FIXTURE) {
  installAirtableReadRetry(base, {
    maxAttempts: 3,
    delaysMs: [300, 900],
    onRetry: ({ attempt, delayMs, error }) => {
      const detail = String((error as any)?.code || (error as any)?.message || error);
      console.warn(`Transient Airtable read failure; retry ${attempt + 1}/3 in ${delayMs}ms: ${detail}`);
    },
  });
}
const tableCustomers = base(options.environment.AIRTABLE_TABLE_CUSTOMERS || 'Customers');
const tableCustomersActive = base(options.environment.AIRTABLE_TABLE_CUSTOMERS_ACTIVE || 'Customers (Active)');
const tableOrders = base(options.environment.AIRTABLE_TABLE_ORDERS || 'Order_2026');
const tableOrderItems = base(options.environment.AIRTABLE_TABLE_ORDER_ITEMS || 'Order Items');
const tableChinaShipments = base(options.environment.AIRTABLE_TABLE_CHINA_SHIPMENTS || 'China Shipments');
const tableSupplierSyncReceipts = base(options.environment.AIRTABLE_TABLE_SUPPLIER_SYNC_RECEIPTS || 'Supplier Sync Receipts');
const tableQuotes = base(options.environment.AIRTABLE_TABLE_QUOTES || 'Quotes');
const tableInquiries = base(options.environment.AIRTABLE_TABLE_INQUIRIES || 'Inquiries');
const tableMonthlyPerformance = base(options.environment.AIRTABLE_TABLE_MONTHLY_PERFORMANCE || 'Monthly Performance');
const tableCampaigns = base(options.environment.AIRTABLE_TABLE_CAMPAIGNS || 'Campaigns');
const tableBusinessExpenses = base(options.environment.AIRTABLE_TABLE_BUSINESS_EXPENSES || 'Business Expenses');
const tableExpenseChecklist = base(options.environment.AIRTABLE_TABLE_EXPENSE_CHECKLIST || 'Expense Checklist');
const tableMonthlyFinance = base(options.environment.AIRTABLE_TABLE_MONTHLY_FINANCE || 'Monthly Finance');
const tableMarketingSpend = base(options.environment.AIRTABLE_TABLE_MARKETING_SPEND || 'Marketing Spend');
const quoteItemsMutationLock = new InProcessQuoteItemsLock();
const quoteLifecycleLock = new InProcessQuoteItemsLock();
if (GOOGLE_DRIVE_QUOTATION_IMAGE_PROVIDER && BROWSER_QUOTATION_IMAGE_BRIDGE) {
  quotationImageRuntime.coordinator = new QuotationImageCoordinator(
    BROWSER_QUOTATION_IMAGE_BRIDGE,
    GOOGLE_DRIVE_QUOTATION_IMAGE_PROVIDER.storage,
    {
      timeoutMs: 60_000,
      maxAttempts: 2,
      retryDelay: async () => undefined,
      onFailure: failure => {
        console.warn('Quotation-image stage failure:', JSON.stringify(failure));
      },
    },
  );
  quotationImageRuntime.jobScheduler = {
    enqueue(task) {
      void task().catch(error => console.warn('Quotation-image background job failed:', error));
    },
  };
  const airtableMetadataWriter = new AirtableQuotationImageMetadataWriter(tableQuotes as any, quoteItemsMutationLock);
  quotationImageRuntime.metadataWriter = {
    async update(input) {
      let lastError: unknown;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          await airtableMetadataWriter.update(input);
          BROWSER_QUOTATION_IMAGE_BRIDGE.markMetadataPersisted(input.metadata);
          return;
        } catch (error) {
          lastError = error;
          if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 500));
        }
      }
      throw lastError;
    },
  };
}
if (LOCAL_QUOTE_FIXTURE) {
  if (LOCAL_QUOTE_FIXTURE_GOOGLE_DRIVE) {
    if (!LOCAL_QUOTE_FIXTURE.browserBridge
      || !quotationImageRuntime.storage
      || !quotationImageRuntime.presentationResolver) {
      throw new Error('Local Google Drive E2E requires the loopback 3D browser transport and Drive provider.');
    }
    LOCAL_QUOTE_FIXTURE.installQuotationImageRuntime(quotationImageRuntime, {
      storage: quotationImageRuntime.storage,
      presentationResolver: quotationImageRuntime.presentationResolver,
    });
  } else {
    LOCAL_QUOTE_FIXTURE.installQuotationImageRuntime(quotationImageRuntime);
  }
}
if (LOCAL_QUOTE_FIXTURE) {
  app.get(`${LOCAL_QUOTE_FIXTURE.assetStore.pathPrefix}:digest.png`, (req: Request, res: Response) => {
    const bytes = LOCAL_QUOTE_FIXTURE.assetStore.resolve(String(req.params.digest || ''));
    if (!bytes) return res.status(404).type('text/plain').send('Local test image not found.');
    return res.type('image/png').send(Buffer.from(bytes));
  });
  const browserBridge = LOCAL_QUOTE_FIXTURE.browserBridge;
  if (browserBridge) {
    const localFixtureOrigins = new Set([new URL(PUBLIC_BASE_URL).origin]);
    if (options.environment.LKS_LOCAL_PUBLIC_PREVIEW === '1') {
      const previewOrigin = new URL(String(options.environment.LKS_LOCAL_PUBLIC_PREVIEW_ORIGIN || '').trim());
      if (previewOrigin.protocol !== 'https:'
        || previewOrigin.pathname !== '/'
        || previewOrigin.search
        || previewOrigin.hash
        || previewOrigin.username
        || previewOrigin.password) {
        throw new Error('Local public preview must use one exact HTTPS origin.');
      }
      localFixtureOrigins.add(previewOrigin.origin);
    }
    const requireLocalFixtureOrigin = (req: Request, res: Response, next: () => void) => {
      if (!localFixtureOrigins.has(String(req.get('Origin') || ''))) {
        return res.status(403).type('text/plain').send('Local test origin rejected.');
      }
      return next();
    };
    app.get('/__test-only/quotation-image-bridge.html', (_req: Request, res: Response) => {
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src ${browserBridge.rendererOrigin}; connect-src 'self'`,
      );
      res.type('html').send(browserBridge.clientHtml);
    });
    app.get('/__test-only/quotation-image-bridge/next', (_req: Request, res: Response) => {
      const job = browserBridge.renderer.takeNext();
      return job ? res.json(job) : res.status(204).end();
    });
    app.get('/__test-only/quotation-image-bridge/status', (_req: Request, res: Response) => {
      return res.json(browserBridge.renderer.status());
    });
    app.post(
      '/__test-only/quotation-image-bridge/complete/:requestId',
      requireLocalFixtureOrigin,
      express.raw({ type: 'application/octet-stream', limit: '8mb' }),
      (req: Request, res: Response) => {
        try {
          const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
          browserBridge.renderer.complete({
            requestId: String(req.params.requestId || ''),
            contract: String(req.get('X-LKS-Contract') || ''),
            mimeType: String(req.get('X-LKS-Mime-Type') || ''),
            width: Number(req.get('X-LKS-Width')),
            height: Number(req.get('X-LKS-Height')),
            requestIdentity: String(req.get('X-LKS-Request-Identity') || ''),
            bytes,
          });
          return res.status(204).end();
        } catch (error) {
          console.warn('Local browser quotation-image completion rejected:', error);
          return res.status(400).type('text/plain').send('Local test artifact rejected.');
        }
      },
    );
    app.post('/__test-only/quotation-image-bridge/fail', requireLocalFixtureOrigin, (req: Request, res: Response) => {
      const requestId = String(req.body?.request_id || '');
      const errorCode = String(req.body?.error_code || 'quotation-image-local-transport-render-failed');
      browserBridge.renderer.fail(requestId, errorCode);
      return res.status(204).end();
    });
  }
}
const QUOTATION_IMAGE_BROWSER_WORKER_PATH = BROWSER_QUOTATION_IMAGE_BRIDGE
  ? '/quotation-image/browser-bridge'
  : LOCAL_QUOTE_FIXTURE?.browserBridge
    ? '/__test-only/quotation-image-bridge.html'
    : null;

const getAdminCredentials = () => {
  const configuredSessionSecret = String(options.environment.SESSION_SECRET || '').trim();
  const existingSecretStoreValue = String(options.environment.QUOTE_PILOT_CONFIRMATION_SECRET || '').trim();
  const derivedSessionSecret = existingSecretStoreValue
    ? crypto.createHmac('sha256', existingSecretStoreValue).update('lks-admin-session-v1').digest('base64url')
    : '';
  return {
    username: String(options.environment.ADMIN_USERNAME || 'lks').trim(),
    password: String(options.environment.ADMIN_PASSWORD || '').trim(),
    sessionSecret: configuredSessionSecret || derivedSessionSecret,
  };
};
const loginRateLimiter = new LoginRateLimiter(5, 15 * 60 * 1000);

const adminConfigured = (): boolean => {
  const credentials = getAdminCredentials();
  return Boolean(credentials.username && credentials.password && credentials.sessionSecret.length >= 32);
};

const getQuotePilotSecrets = () => ({
  apiKey: String(options.environment.QUOTE_PILOT_API_KEY || '').trim(),
  confirmationSecret: String(options.environment.QUOTE_PILOT_CONFIRMATION_SECRET || '').trim(),
});

const requireQuotePilotApi = (req: Request, res: Response, next: () => void) => {
  const { apiKey, confirmationSecret } = getQuotePilotSecrets();
  if (!apiKey || !confirmationSecret) {
    return res.status(503).json({ error: 'Quote Pilot is not configured.' });
  }
  const auth = String(req.headers.authorization || '');
  const supplied = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!supplied || !safeEqual(supplied, apiKey)) return res.status(401).json({ error: 'Unauthorized.' });
  return next();
};

const supplierShippingEnabled = (): boolean => options.environment.SUPPLIER_SHIPPING_ENABLED === '1';

const verifySupplierShippingApiRequest = (req: Request): { ok: boolean; code: string } => {
  const keyId = String(req.headers['x-lks-key-id'] || '').trim();
  const timestamp = String(req.headers['x-lks-timestamp'] || '').trim();
  const signature = String(req.headers['x-lks-signature'] || '').trim();
  const currentKeyId = String(options.environment.SUPPLIER_SHIPPING_KEY_ID || '').trim();
  const nextKeyId = String(options.environment.SUPPLIER_SHIPPING_NEXT_KEY_ID || '').trim();
  const secret = keyId && keyId === currentKeyId
    ? String(options.environment.SUPPLIER_SHIPPING_SIGNING_SECRET || '').trim()
    : keyId && keyId === nextKeyId
      ? String(options.environment.SUPPLIER_SHIPPING_NEXT_SIGNING_SECRET || '').trim()
      : '';
  if (!keyId || !secret) return { ok: false, code: 'not_configured_or_unknown_key' };
  return verifySupplierShippingRequest(secret, {
    method: req.method,
    path: req.path,
    timestamp,
    body: req.body,
    signature,
  });
};

const buildAuthoritativeQuoteBody = (rawBody: any, preserveTrustedItemIds = false): any => {
  const rawItems = Array.isArray(rawBody?.items) ? rawBody.items : [];
  const itemDimensionBases = rawItems.map((item: any) => {
    const itemType = String(item?.itemType || '');
    return itemType === '單塊燈板' || itemType === '單塊板件'
      ? OUTER_DIMENSION_BASIS
      : normalizeDimensionBasis(item?.dimensionBasis);
  });
  const promotionType = String(rawBody?.promotionType || '').trim();
  const allowedPromotions = new Set(['', '首次落單優惠', '舊客戶優惠']);
  if (!allowedPromotions.has(promotionType)) {
    throw new Error('無效的使用優惠選項。');
  }
  const deliveryOfferReason = String(rawBody?.deliveryOfferReason || '').trim();
  const allowedDeliveryOfferReasons = new Set(['', '首次落單優惠', '加碼優惠']);
  if (!allowedDeliveryOfferReasons.has(deliveryOfferReason)) {
    throw new Error('無效的免運費原因。');
  }
  const discountType = String(rawBody?.discountType || '無折扣').trim();
  const discountAmountHkd = Number(rawBody?.discountAmountHkd || 0);
  if (discountType !== '無折扣' && !promotionType) {
    throw new Error('使用折扣前，請先選擇首次落單優惠或舊客戶優惠。');
  }
  if (promotionType === '舊客戶優惠' && discountType === '指定金額扣減' && discountAmountHkd <= 0) {
    throw new Error('請輸入舊客戶優惠的扣減金額。');
  }
  const normalizedBody = {
    ...rawBody,
    discountReason: promotionType || '',
    deliveryOfferReason,
  };
  const offer = resolveAuthoritativeOffer(normalizedBody);
  const input: PilotQuoteInput = {
    customer: String(rawBody?.contactName || 'Create Quote'),
    phone: String(rawBody?.phone || 'not-provided'),
    contactMethod: rawBody?.contactMethod,
    deliveryOfferReason,
    offer,
    items: rawItems.map((item: any) => {
      const accessoryQty: Record<string, number> = {};
      if (item?.accessoryQty && typeof item.accessoryQty === 'object') {
        for (const [name, qty] of Object.entries(item.accessoryQty)) accessoryQty[name] = Number(qty);
      }
      for (const entry of Array.isArray(item?.accessories) ? item.accessories : []) {
        const text = String(entry || '').trim();
        const match = text.match(/^(.*?)\s+x(\d+)$/);
        if (match) accessoryQty[accessoryStorageName(match[1])] = Number(match[2]);
        else if (text) accessoryQty[accessoryStorageName(text)] = 1;
      }
      const itemType = String(item?.itemType || '') as PilotQuoteInput['items'][number]['itemType'];
      const outerDimensions = itemType.includes('Display Case') || itemType === '階梯'
        || itemType === '單塊燈板' || itemType === '單塊板件' ? {
        length: Number(item?.outerL),
        depth: Number(item?.outerD),
        height: Number(item?.outerH),
      } : undefined;
      return {
        ...(preserveTrustedItemIds && isImmutableItemId(item?.item_id)
          ? { item_id: String(item.item_id).toLowerCase() }
          : {}),
        itemType,
        forWhat: String(item?.forWhat || ''),
        innerDimensions: {
          length: Number(item?.interL),
          depth: Number(item?.interD),
          height: Number(item?.interH),
        },
        outerDimensions,
        quantity: Number(item?.qty || 1),
        levels: item?.noOfLevels ? Number(item.noOfLevels) : undefined,
        levelHeights: String(item?.levelHeights || ''),
        accessories: accessoryQty,
        customAccessories: Array.isArray(item?.customAccessories)
          ? item.customAccessories
            .map((entry: any) => ({
              name: String(entry?.name || '').trim(),
              amountHkd: Number(entry?.amountHkd || 0),
            }))
            .filter((entry: any) => entry.name)
          : [],
        description: String(item?.description || ''),
        chinaFreight: Number(item?.freight || 0),
        hongKongDelivery: Number(item?.hongKongDelivery ?? item?.deliveryCostReserve ?? item?.localDelivery ?? 0),
        profit: Number(item?.profit || 0),
      };
    }),
  };
  const preview = buildPilotPreview(input);
  return {
    ...normalizedBody,
    items: preview.items.map((item, index) => ({
      ...item,
      dimensionBasis: itemDimensionBases[index],
      optionalAddons: calculateOptionalAddonQuotes(
        input.items[index],
        rawItems[index]?.optionalAddonSelections,
      ),
    })),
    subtotal: preview.subtotal,
    total: preview.finalTotal,
    promotionType: promotionType || preview.promotionType,
    discountType: preview.discountType,
    discountMultiplier: preview.discountMultiplier ?? '',
    discountAmountHkd: preview.discountAmountHkd,
    discountReason: preview.discountReason,
    discountValueHkd: preview.discountValueHkd,
    discountDisplayText: preview.discountDisplayText,
    deliveryChargeMode: preview.deliveryChargeMode,
    deliveryOfferReason: preview.deliveryOfferReason,
    deliveryDisplayText: preview.deliveryDisplayText,
  };
};

const requireAdmin = (req: Request, res: Response, next: () => void) => {
  const expected = getAdminCredentials();
  if (!adminConfigured()) {
    return res.status(503).type('text/plain').send('Owner login is unavailable.');
  }
  const cookie = parseCookies(req.headers.cookie)[ADMIN_SESSION_COOKIE] || '';
  if (verifyAdminSession(cookie, expected.username, expected.sessionSecret)) return next();
  const acceptsJson = req.path.startsWith('/api/') || String(req.headers.accept || '').includes('application/json');
  if (acceptsJson) return res.status(401).json({ error: 'Owner login required.' });
  return res.redirect(303, `/login?next=${encodeURIComponent(sanitizeAdminNextPath(req.path))}`);
};

const requireAdminOrPilotInternal = (req: Request, res: Response, next: () => void) => {
  const remoteAddress = String(req.socket.remoteAddress || '');
  const supplied = String(req.headers['x-lks-quote-pilot-internal'] || '');
  const isLoopback = remoteAddress === '127.0.0.1' || remoteAddress === '::1' || remoteAddress === '::ffff:127.0.0.1';
  if (isLoopback && supplied && safeEqual(supplied, PILOT_INTERNAL_TOKEN)) {
    res.locals.pilotInternal = true;
    return next();
  }
  return requireAdmin(req, res, next);
};

const requireSameOrigin = (req: Request, res: Response, next: () => void) => {
  if (res.locals.pilotInternal === true) return next();
  const requestHost = req.get('host') || '';
  const requestOrigin = requestHost ? `${req.protocol}://${requestHost}` : '';
  if (!isSameOriginWrite(
    req.headers.origin,
    req.headers.referer,
    PUBLIC_BASE_URL,
    requestOrigin,
    req.headers['sec-fetch-site'],
  )) {
    if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'Invalid request origin.' });
    return res.status(403).type('text/plain').send('Invalid request origin.');
  }
  return next();
};

const configureAttributionForApp = (configuration: AttributionConfiguration, acceptanceEnabled = false): AttributionProjector | null => {
  if (!configuration.enabled) {
    attributionRuntime = null;
    return null;
  }
  const reportError = (message: string): void => { console.error(message); };
  const requireOwnerOriginAndCsrf: express.RequestHandler = (req, res, next) => {
    requireSameOrigin(req, res, () => {
      if (!safeEqual(String(req.get('x-csrf-token') || ''), getOwnerFormToken())) {
        res.sendStatus(403);
        return;
      }
      next();
    });
  };
  const projector = new AttributionProjector(configuration.store, configuration.transport, configuration.mapping, reportError);
  attributionRuntime = {
    router: createAttributionRouter({
      enabled: true, store: configuration.store, validation: configuration.validation,
      now: configuration.now, allowRequest: configuration.allowRequest,
      requireOwner: requireAdmin, requireOwnerOriginAndCsrf, reportError,
    }),
    hooks: createAttributionBusinessHooks(configuration.store, configuration.now, reportError, () => projector.requestFlush()),
  };
  if (acceptanceEnabled === true) {
    const acceptance = new SyntheticAttributionAcceptance({
      store: configuration.store, mapping: configuration.mapping, transport: configuration.transport,
      projector, hooks: attributionRuntime.hooks,
      tables: name => base(name) as unknown as import('./attribution-synthetic-acceptance').AcceptanceTable,
      now: configuration.now,
    });
    attributionRuntime.router.use(createSyntheticAcceptanceRouter({
      enabled: true, engine: acceptance, requireOwner: requireAdmin, requireOwnerOriginAndCsrf,
      plan: cleanup => loadAcceptancePlan(configuration.now(), cleanup), formToken: getOwnerFormToken,
    }));
  }
  return projector;
};

const activateAttributionForApp = (input: Omit<AttributionCompositionInput, 'tables'>, acceptanceEnabled = false): AttributionProjector | null => {
  const composed = composeAttribution({
    ...input,
    tables: name => base(name) as unknown as ReturnType<AttributionCompositionInput['tables']>,
  });
  if (!composed) return null;
  try {
    return configureAttributionForApp(composed, acceptanceEnabled);
  } catch {
    attributionRuntime = null;
    try { composed.store.close(); } catch { /* attribution remains closed */ }
    input.report(attributionConfigurationFailure);
    return null;
  }
};

const quotationImageReadyHandshakeRunKey = (req: Request): string | null => {
  const runKey = String(req.get(QUOTATION_IMAGE_READY_HANDSHAKE_RUN_HEADER) || '');
  return quotationImageReadyHandshakeScopedRunKey(req.headers.cookie, runKey);
};

app.get(QUOTATION_IMAGE_READY_HANDSHAKE_PATH, requireAdmin, (_req: Request, res: Response) => {
  res.setHeader(
    'Content-Security-Policy',
    quotationImageBridgeCsp(QUOTATION_IMAGE_READY_HANDSHAKE_RENDERER_URL),
  );
  return res.type('html').send(quotationImageReadyHandshakeFixture.html());
});

app.get(
  `${QUOTATION_IMAGE_READY_HANDSHAKE_BRIDGE_PATH}/next`,
  requireAdmin,
  requireSameOrigin,
  (req: Request, res: Response) => {
    const runKey = quotationImageReadyHandshakeRunKey(req);
    if (!runKey) return res.status(400).type('text/plain').send('Invalid TEST run.');
    const job = quotationImageReadyHandshakeFixture.takeNext(runKey);
    return job ? res.json(job) : res.status(204).end();
  },
);

app.get(
  `${QUOTATION_IMAGE_READY_HANDSHAKE_BRIDGE_PATH}/status/:requestId`,
  requireAdmin,
  requireSameOrigin,
  (req: Request, res: Response) => {
    const runKey = quotationImageReadyHandshakeRunKey(req);
    if (!runKey) return res.status(400).type('text/plain').send('Invalid TEST run.');
    const status = quotationImageReadyHandshakeFixture.status(String(req.params.requestId || ''), runKey);
    return status ? res.json(status) : res.status(404).json({ state: 'unknown' });
  },
);

app.post(
  `${QUOTATION_IMAGE_READY_HANDSHAKE_BRIDGE_PATH}/complete/:requestId`,
  requireAdmin,
  requireSameOrigin,
  express.raw({ type: 'application/octet-stream', limit: '8mb' }),
  (req: Request, res: Response) => {
    try {
      const runKey = quotationImageReadyHandshakeRunKey(req);
      if (!runKey) return res.status(400).type('text/plain').send('Invalid TEST run.');
      const accepted = quotationImageReadyHandshakeFixture.complete({
        requestId: String(req.params.requestId || ''),
        contract: String(req.get('X-LKS-Contract') || ''),
        mimeType: String(req.get('X-LKS-Mime-Type') || ''),
        width: Number(req.get('X-LKS-Width')),
        height: Number(req.get('X-LKS-Height')),
        requestIdentity: String(req.get('X-LKS-Request-Identity') || ''),
        bytes: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
      }, runKey);
      return res.status(accepted ? 202 : 200).json({ state: accepted ? 'processing' : 'duplicate' });
    } catch {
      console.warn('Quotation-image TEST handshake completion rejected.');
      return res.status(400).type('text/plain').send('TEST artifact rejected.');
    }
  },
);

app.post(
  `${QUOTATION_IMAGE_READY_HANDSHAKE_BRIDGE_PATH}/fail`,
  requireAdmin,
  requireSameOrigin,
  (req: Request, res: Response) => {
    const runKey = quotationImageReadyHandshakeRunKey(req);
    if (!runKey) return res.status(400).type('text/plain').send('Invalid TEST run.');
    quotationImageReadyHandshakeFixture.fail(
      String(req.body?.request_id || ''),
      String(req.body?.error_code || 'quotation-image-test-transport-render-failed'),
      runKey,
    );
    return res.status(204).end();
  },
);

app.get(
  `${QUOTATION_IMAGE_READY_HANDSHAKE_PATH}/evidence`,
  requireAdmin,
  (req: Request, res: Response) => {
    const runKey = quotationImageReadyHandshakeRunKey(req);
    if (!runKey) return res.status(400).type('text/plain').send('Invalid TEST run.');
    return res.json(quotationImageReadyHandshakeFixture.evidence(runKey));
  },
);

if (BROWSER_QUOTATION_IMAGE_BRIDGE && QUOTATION_IMAGE_RENDERER_URL) {
  app.get('/quotation-image/browser-bridge', requireAdmin, (_req: Request, res: Response) => {
    res.setHeader('Content-Security-Policy', quotationImageBridgeCsp(QUOTATION_IMAGE_RENDERER_URL));
    res.type('html').send(browserQuotationImageClientHtml(QUOTATION_IMAGE_RENDERER_URL, {
      deferRendererLoadUntilListener: true,
    }));
  });
  const recoveryClaims = new InMemoryQuotationImageRecoveryClaims();
  let recoveryScanInFlight: Promise<number> | null = null;
  const scheduleLatestRetryableQuotationImage = async (): Promise<number> => {
    if (recoveryScanInFlight) return recoveryScanInFlight;
    recoveryScanInFlight = (async () => {
      const latest = await tableQuotes.select({
        fields: ['Quote Items JSON', 'Created At'],
        sort: [{ field: 'Created At', direction: 'desc' }],
        maxRecords: 1,
      }).firstPage();
      if (!latest.length) return 0;
      const jobs = prepareRetryableQuotationImageJobs(
        parseQuoteItems(latest[0].fields['Quote Items JSON']),
        { enabled: QUOTATION_IMAGE_ENABLED, runtime: quotationImageRuntime },
      );
      let accepted = 0;
      for (const job of jobs) {
        const key = `${latest[0].id}:${job.itemId}:${quotationImageIdempotencyKey(job.itemId, job.request)}`;
        const claim = recoveryClaims.tryAcquire(key);
        if (!claim) continue;
        accepted += 1;
        scheduleQuotationImageJobsAfterWrite(
          [job],
          latest[0].id,
          quotationImageRuntime,
          { onSettled: () => { recoveryClaims.release(claim); } },
        );
      }
      return accepted;
    })().catch(error => {
      logSafeError('Quotation-image recovery scan failed.', error);
      return 0;
    }).finally(() => {
      recoveryScanInFlight = null;
    });
    return recoveryScanInFlight;
  };

  app.get('/quotation-image/browser-bridge/next', requireAdmin, requireSameOrigin, async (req: Request, res: Response) => {
    let job = BROWSER_QUOTATION_IMAGE_BRIDGE.takeNext();
    if (!job && req.query.recover_latest === '1') {
      await scheduleLatestRetryableQuotationImage();
      job = BROWSER_QUOTATION_IMAGE_BRIDGE.takeNext();
    }
    return job ? res.json(job) : res.status(204).end();
  });
  app.get('/quotation-image/browser-bridge/status/:requestId', requireAdmin, requireSameOrigin, (req: Request, res: Response) => {
    const status = BROWSER_QUOTATION_IMAGE_BRIDGE.status(String(req.params.requestId || ''));
    return status ? res.json(status) : res.status(404).json({ state: 'unknown' });
  });
  app.post(
    '/quotation-image/browser-bridge/complete/:requestId',
    requireAdmin,
    requireSameOrigin,
    express.raw({ type: 'application/octet-stream', limit: '8mb' }),
    (req: Request, res: Response) => {
      try {
        const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        BROWSER_QUOTATION_IMAGE_BRIDGE.complete({
          requestId: String(req.params.requestId || ''),
          contract: String(req.get('X-LKS-Contract') || ''),
          mimeType: String(req.get('X-LKS-Mime-Type') || ''),
          width: Number(req.get('X-LKS-Width')),
          height: Number(req.get('X-LKS-Height')),
          requestIdentity: String(req.get('X-LKS-Request-Identity') || ''),
          bytes,
        });
        return res.status(202).json({ state: 'processing' });
      } catch (error) {
        console.warn('Browser quotation-image completion rejected:', error);
        return res.status(400).type('text/plain').send('Quotation image artifact rejected.');
      }
    },
  );
  app.post(
    '/quotation-image/browser-bridge/fail',
    requireAdmin,
    requireSameOrigin,
    (req: Request, res: Response) => {
      BROWSER_QUOTATION_IMAGE_BRIDGE.fail(
        String(req.body?.request_id || ''),
        String(req.body?.error_code || 'quotation-image-browser-transport-render-failed'),
      );
      return res.status(204).end();
    },
  );
}

type AirtableMetadataField = {
  id?: string;
  name: string;
  type: string;
  options?: {
    choices?: Array<{ name: string }>;
    linkedTableId?: string;
  };
};

type AirtableMetadataTable = {
  id: string;
  name: string;
  fields: AirtableMetadataField[];
};

let airtableMetadataCache: { expiresAt: number; tables: AirtableMetadataTable[] } | null = null;

const getAirtableMetadataTables = async (): Promise<AirtableMetadataTable[]> => {
  if (LOCAL_QUOTE_FIXTURE) {
    return LOCAL_QUOTE_FIXTURE.metadataTables as AirtableMetadataTable[];
  }
  if (airtableMetadataCache && airtableMetadataCache.expiresAt > Date.now()) {
    return airtableMetadataCache.tables;
  }

  const apiKey = String(options.environment.AIRTABLE_API_KEY || '').trim();
  const baseId = String(options.environment.AIRTABLE_BASE_ID || '').trim();
  if (!apiKey || !baseId) throw new Error('Airtable metadata credentials are missing');

  const response = await withAirtableReadRetry(async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const result = await fetch(`https://api.airtable.com/v0/meta/bases/${encodeURIComponent(baseId)}/tables`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
      });
      if (result.status === 408 || result.status === 425 || result.status === 429 || result.status >= 500) {
        throw Object.assign(new Error(`Airtable metadata request failed (${result.status})`), { statusCode: result.status });
      }
      return result;
    } finally {
      clearTimeout(timeout);
    }
  }, {
    onRetry: ({ attempt, delayMs, error }) => {
      const detail = String((error as any)?.code || (error as any)?.message || error);
      console.warn(`Transient Airtable metadata failure; retry ${attempt + 1}/3 in ${delayMs}ms: ${detail}`);
    },
  });
  if (!response.ok) {
    throw new Error(`Airtable metadata request failed (${response.status})`);
  }

  const payload = await response.json() as { tables?: AirtableMetadataTable[] };
  const tables = Array.isArray(payload.tables) ? payload.tables : [];
  airtableMetadataCache = { expiresAt: Date.now() + 60_000, tables };
  return tables;
};

const findMetadataTable = (tables: AirtableMetadataTable[], configuredValue: string | undefined, fallbackName: string) => {
  const configured = String(configuredValue || '').trim();
  return tables.find(table => table.id === configured || table.name === configured)
    || tables.find(table => table.name === fallbackName);
};

const keepExistingAirtableFields = async (
  fields: FieldSet,
  configuredValue: string | undefined,
  fallbackTableName: string
): Promise<FieldSet | null> => {
  try {
    const tables = await getAirtableMetadataTables();
    const table = findMetadataTable(tables, configuredValue, fallbackTableName);
    if (!table) {
      console.warn(`Airtable table metadata not found for ${fallbackTableName}; skipping optional summary write.`);
      return null;
    }
    const availableNames = new Set(table.fields.map(field => field.name));
    return Object.fromEntries(
      Object.entries(fields).filter(([fieldName]) => availableNames.has(fieldName))
    ) as FieldSet;
  } catch (error) {
    console.warn(`Unable to read ${fallbackTableName} field metadata; skipping optional summary write:`, error);
    return null;
  }
};

const getSharedSelectOptions = async (
  fieldName: string,
  fallback: string[],
  allowed: string[] = fallback,
): Promise<string[]> => {
  try {
    const tables = await getAirtableMetadataTables();
    const quotesTable = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_QUOTES, 'Quotes');
    const ordersTable = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_ORDERS, 'Order_2026');
    const quoteChoices = quotesTable?.fields.find(field => field.name === fieldName)?.options?.choices?.map(choice => choice.name) || [];
    const orderChoices = ordersTable?.fields.find(field => field.name === fieldName)?.options?.choices?.map(choice => choice.name) || [];
    const allowedSet = new Set(allowed);
    const shared = quoteChoices.filter(choice => orderChoices.includes(choice) && allowedSet.has(choice));
    return shared.length ? shared : fallback.filter(choice => allowedSet.has(choice));
  } catch (error) {
    console.warn(`Unable to load dynamic Airtable options for ${fieldName}:`, error);
    return fallback;
  }
};

const renderSelectOptionTags = (options: string[]): string =>
  options.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join('');

const normalizeQuoteLanguage = (value: unknown): '中文' | 'English' =>
  String(value || '').trim() === 'English' ? 'English' : '中文';

const isEnglishLanguage = (value: unknown): boolean => normalizeQuoteLanguage(value) === 'English';

const mapDiscountReasonEn = (reason: string): string => {
  const map: Record<string, string> = {
    '首次落單優惠': 'First order offer',
    '舊客戶優惠': 'Returning customer offer',
    'ToyTV 專屬優惠': 'ToyTV exclusive offer',
    '新客戶優惠': 'New customer offer',
    '回購優惠': 'Returning customer offer'
  };
  return map[reason] || reason || 'Offer discount';
};

const buildDisplayDiscountText = (fields: FieldSet, isEnglish: boolean): string => {
  if (!isEnglish) return (fields['Discount Display Text'] as string) || '';
  const reason = mapDiscountReasonEn(String(fields['Discount Reason'] || ''));
  const type = String(fields['Discount Type'] || '');
  const amount = Number(fields['Discount Amount HKD'] || 0);
  const multiplier = Number(fields['Discount Multiplier'] || 0);
  if (type === '指定金額扣減' && amount > 0) return `${reason}: HKD $${Math.ceil(amount)} off`;
  if (type === '百分比折扣' && multiplier > 0) return `${reason}: ${Math.round((1 - multiplier) * 100)}% off`;
  return 'Offer discount';
};

const buildDisplayDeliveryText = (
  fields: FieldSet,
  isEnglish: boolean,
  validUntil?: unknown
): string => buildDeliveryWaiverText(fields, isEnglish, validUntil);

const getOrderLanguageFromSourceQuote = async (orderFields: FieldSet): Promise<'中文' | 'English'> => {
  if (orderFields['Quote Language']) return normalizeQuoteLanguage(orderFields['Quote Language']);
  const sourceQuoteRef = (orderFields['Source Quote Ref'] as string) || '';
  if (!sourceQuoteRef) return '中文';
  try {
    const quoteRecords = await tableQuotes.select({ filterByFormula: `{Quote Number} = '${sourceQuoteRef.replace(/'/g, "\\'")}'` }).firstPage();
    if (quoteRecords.length > 0) return normalizeQuoteLanguage(quoteRecords[0].fields['Quote Language']);
  } catch (error) {
    console.error('Failed to read source quote language:', error);
  }
  return '中文';
};

const escapeHtml = (unsafe: unknown): string =>
  String(unsafe ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const nl2br = (str: unknown): string =>
  escapeHtml(str).replace(/\n/g, '<br>');

// Public documents share this presentation boundary. A storage adapter must
// resolve asset_key to a short-lived URL for the current request; no URL is
// persisted in Quote Items JSON. Until such an adapter is configured, the
// helper returns an empty string and the Quote remains fully usable.
const renderOptionalQuotationImage = (
  presentation?: QuotationImagePresentation,
): string => {
  if (!QUOTATION_IMAGE_ENABLED) return '';
  if (!presentation) return '';
  return `<div class="quotation-image"><img src="${escapeHtml(presentation.src)}" alt="${escapeHtml(presentation.alt)}" loading="eager" fetchpriority="high"></div>`;
};

const renderOptionalQuotationImageRow = (
  presentation: QuotationImagePresentation | undefined,
  columnCount: number,
  disclaimer = '',
): string => {
  const content = renderOptionalQuotationImage(presentation);
  if (!content) return '';
  const caption = disclaimer
    ? `<div class="quotation-image-caption">${escapeHtml(disclaimer)}</div>`
    : '';
  return `<tr class="quotation-image-row"><td colspan="${columnCount}">${content}${caption}</td></tr>`;
};

const itemInternalDimensionLines = (item: any): { l: string[]; d: string[]; h: string[] } => {
  const single = {
    l: [formatDimensionWithUnit(item?.interL) || '-'],
    d: [formatDimensionWithUnit(item?.interD) || '-'],
    h: [formatDimensionWithUnit(item?.interH) || '-'],
  };
  if (!String(item?.itemType || '').includes('Display Case')) return single;

  const levels = Math.max(1, Number(item?.noOfLevels) || 1);
  try {
    const heights = resolveDisplayCaseLevelHeights(item?.levelHeights, levels, item?.interH);
    return {
      l: heights.map(() => formatDimensionWithUnit(item?.interL) || '-'),
      d: heights.map(() => formatDimensionWithUnit(item?.interD) || '-'),
      h: heights.map(height => formatDimensionWithUnit(height)),
    };
  } catch {
    return single;
  }
};

const renderDimensionLines = (values: string[]): string =>
  values.map(value => escapeHtml(value) || '-').join('<br>');


const formatDeliveryOfferReasonZh = (reason: string): string => {
  if (reason === '新客戶免運費' || reason === '首次落單優惠') return '首次落單優惠';
  return reason || '';
};

const formatDeliveryOfferReasonEn = (reason: string): string => {
  const reasonMap: Record<string, string> = {
    '新客戶免運費': 'First order offer',
    '首次落單優惠': 'First order offer',
    '加碼優惠': 'Bonus offer',
    'ToyTV 專屬優惠免運費': 'ToyTV exclusive free delivery offer'
  };
  return reasonMap[reason] || reason || '';
};

const buildDeliveryWaiverText = (
  fields: FieldSet,
  isEnglish: boolean,
  validUntil?: unknown
): string => {
  const mode = String(fields['Delivery Charge Mode'] || '');
  const reason = String(fields['Delivery Offer Reason'] || '');
  const validUntilText = String(validUntil || fields['Valid Until'] || '').trim();

  if (mode !== '已包本地送貨') {
    if (isEnglish && mode === 'LKS 車隊 運費到付') return 'LKS fleet delivery fee payable separately';
    return mode || '';
  }

  if (isEnglish) {
    const firstLine = reason
      ? `${formatDeliveryOfferReasonEn(reason)} | Local delivery included`
      : 'Local delivery included';
    const lines = [firstLine];
    if (validUntilText) lines.push(`Offer valid until quotation valid-until date: ${validUntilText}`);
    return lines.join('\n');
  }

  const firstLine = reason
    ? `${formatDeliveryOfferReasonZh(reason)}｜已包本地送貨`
    : '已包本地送貨';
  const lines = [firstLine];
  if (validUntilText) lines.push(`優惠有效期為此報價有效期 ${validUntilText}`);
  return lines.join('\n');
};

const findCustomerByPhone = async (phone: unknown) => {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;

  const customers = await tableCustomers.select({
    fields: ['Phone', 'Customer Name', 'Customer ID', 'Email', 'Address'],
  }).all();
  return customers.find((customer: any) => normalizePhone(customer.fields['Phone']) === normalized) || null;
};

const findCustomerByCustomerId = async (customerId: unknown) => {
  const normalized = extractCustomerId(customerId);
  if (!normalized) return null;

  const customers = await tableCustomers.select({
    fields: ['Phone', 'Customer Name', 'Customer ID', 'Email', 'Address'],
  }).all();
  return customers.find((customer: any) => extractCustomerId(customer.fields['Customer ID']) === normalized) || null;
};

const findLegacyCustomerByPhone = async (phone: unknown) => {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;

  const customers = await tableCustomersActive.select({
    fields: [
      'Customer Display', 'Company Name', 'Last Name', 'Shipping Address',
      'Shipping Phone', 'EmailID', 'MobilePhone', 'CF.Find Us', 'CF.Social Media',
      'CF.Keyword', 'CF.Why choose us', 'Department', 'Designation',
    ],
  }).all();
  return customers.find((customer: any) => [
    customer.fields['MobilePhone'],
    customer.fields['Shipping Phone'],
  ].some(value => normalizePhone(value) === normalized)) || null;
};

const getLinkedRecordId = (value: unknown): string | null => {
  if (!Array.isArray(value) || value.length === 0) return null;
  const first = value[0] as any;
  if (typeof first === 'string') return first;
  if (first && typeof first.id === 'string') return first.id;
  return null;
};

const findCanonicalInquiryForQuote = async (
  phone: unknown,
  customerId: string,
  quoteDate: string,
  preferredInquiryId = '',
): Promise<any | null> => {
  const normalized = normalizePhone(phone);
  if (!normalized && !customerId) return null;
  const [inquiries, quotes] = await Promise.all([
    tableInquiries.select({
      fields: [
        'Inquiry Date', 'Phone', 'Customer', 'Channel', 'Campaign / Source Detail',
        'Monthly Performance', 'Inquiry Status', 'Quote', 'Quotes', 'Order',
      ],
    }).all(),
    tableQuotes.select({ fields: ['Quote Date', 'Inquiry', 'Order Ref'] }).all(),
  ]);
  const quotesById = new Map(quotes.map(quote => [quote.id, quote]));
  const quoteActivityByInquiry = new Map<string, { dates: string[]; orderIds: string[] }>();
  for (const quote of quotes) {
    for (const inquiryId of linkedRecordIds(quote.fields['Inquiry'])) {
      const activity = quoteActivityByInquiry.get(inquiryId) || { dates: [], orderIds: [] };
      const quoteDateValue = String(quote.fields['Quote Date'] || '').trim();
      if (quoteDateValue) activity.dates.push(quoteDateValue);
      const orderId = getAirtableRecordId(quote.fields['Order Ref']);
      if (orderId) activity.orderIds.push(orderId);
      quoteActivityByInquiry.set(inquiryId, activity);
    }
  }
  const selected = selectCanonicalInquiry(
    inquiries.map(record => {
      const linkedQuoteIds = Array.from(new Set([
        ...linkedRecordIds(record.fields['Quote']),
        ...linkedRecordIds(record.fields['Quotes']),
      ]));
      const linkedQuoteDates = linkedQuoteIds
        .map(quoteId => quotesById.get(quoteId))
        .filter(Boolean)
        .map(quote => String(quote?.fields['Quote Date'] || '').trim())
        .filter(Boolean);
      const linkedQuoteOrderIds = linkedQuoteIds
        .map(quoteId => quotesById.get(quoteId))
        .filter(Boolean)
        .flatMap(quote => {
          const orderId = getAirtableRecordId(quote?.fields['Order Ref']);
          return orderId ? [orderId] : [];
        });
      const activity = quoteActivityByInquiry.get(record.id) || { dates: [], orderIds: [] };
      const inquiryDate = String(record.fields['Inquiry Date'] || '');
      return {
        id: record.id,
        inquiryDate,
        createdTime: String((record as any)?._rawJson?.createdTime || ''),
        lastActivityDate: [inquiryDate, ...linkedQuoteDates, ...activity.dates]
          .filter(Boolean)
          .sort()
          .at(-1) || inquiryDate,
        phone: normalizePhone(record.fields['Phone']),
        customerIds: linkedRecordIds(record.fields['Customer']),
        status: String(record.fields['Inquiry Status'] || ''),
        orderIds: Array.from(new Set([
          ...linkedRecordIds(record.fields['Order']),
          ...linkedQuoteOrderIds,
          ...activity.orderIds,
        ])),
      };
    }),
    normalized,
    customerId,
    {
      asOfDate: quoteDate,
      inactivityDays: resolveInquiryCycleInactivityDays(options.environment.INQUIRY_CYCLE_INACTIVITY_DAYS),
      preferredInquiryId,
    },
  );
  return selected ? inquiries.find(record => record.id === selected.id) || null : null;
};

const getAirtableRecordId = (value: unknown): string | null => {
  if (typeof value === 'string' && value.trim()) return value.trim();
  return getLinkedRecordId(value);
};

const getConvertedOrderForQuote = async (quoteFields: FieldSet): Promise<any | null> => {
  const linkedOrderId = getAirtableRecordId(quoteFields['Order Ref']);
  if (linkedOrderId) {
    try {
      return await tableOrders.find(linkedOrderId);
    } catch (error) {
      console.warn(`Unable to find converted Order ${linkedOrderId}; trying Source Quote Ref fallback.`, error);
    }
  }

  const quoteNumber = String(quoteFields['Quote Number'] || '').trim();
  if (!quoteNumber) return null;
  const safeQuoteNumber = quoteNumber.replace(/'/g, "\\'");
  try {
    const matchingOrders = await tableOrders.select({
      filterByFormula: `{Source Quote Ref} = '${safeQuoteNumber}'`,
      maxRecords: 1,
    }).firstPage();
    return matchingOrders[0] || null;
  } catch (error) {
    console.warn(`Unable to find converted Order for Quote ${quoteNumber}.`, error);
    return null;
  }
};

const getTextOrFallback = (fields: FieldSet, fieldName: string, fallback: unknown): string => {
  const value = fields[fieldName];
  return value !== undefined && value !== null && String(value).trim() !== ''
    ? String(value)
    : String(fallback ?? '');
};

const getOrderItemAccessories = (value: unknown, fallback: unknown): string[] => {
  if (!Array.isArray(value) || value.length === 0) {
    return Array.isArray(fallback) ? fallback.map(item => String(item)) : [];
  }
  return value.map(item => {
    if (typeof item === 'string') return item;
    if (item && typeof (item as any).name === 'string') return (item as any).name;
    return String(item ?? '');
  }).filter(Boolean);
};

const overlayConfirmedOrderItem = (baseItem: any, itemRecord: any): any => {
  const base = baseItem && typeof baseItem === 'object' ? baseItem : {};
  const fields = itemRecord.fields as FieldSet;
  const airtableDescription = String(fields['Description'] || '').trim();
  const originalCompositeDescription = [base.itemType, base.forWhat, base.description]
    .map(value => String(value || '').trim())
    .filter(Boolean)
    .join(' / ');
  const description = airtableDescription && airtableDescription !== originalCompositeDescription
    ? airtableDescription
    : String(base.description || '');
  const rawQty = fields['QTY'];
  const qty = rawQty !== undefined && rawQty !== null && String(rawQty).trim() !== ''
    ? Math.max(1, Number(rawQty) || 1)
    : (base.qty || 1);

  return {
    ...base,
    itemType: getTextOrFallback(fields, 'Item Type', base.itemType),
    dimensionBasis: getTextOrFallback(fields, '尺寸基準', base.dimensionBasis),
    forWhat: getTextOrFallback(fields, 'For What', base.forWhat),
    interL: getTextOrFallback(fields, 'Inter L', base.interL),
    interD: getTextOrFallback(fields, 'Inter D', base.interD),
    interH: getTextOrFallback(fields, 'Inter H', base.interH),
    outerL: getTextOrFallback(fields, 'Outer L', base.outerL),
    outerD: getTextOrFallback(fields, 'Outer D', base.outerD),
    outerH: getTextOrFallback(fields, 'Outer H', base.outerH),
    noOfLevels: fields['No. of Levels'] ?? base.noOfLevels ?? null,
    levelHeights: getTextOrFallback(fields, 'Level Heights', base.levelHeights),
    accessories: getOrderItemAccessories(fields['Accessories'], base.accessories),
    description,
    qty,
    // Existing confirmed Item prices stay untouched. Product Amount is only
    // used as a fallback for an Order Item that was added directly in Airtable.
    amount: base.amount ?? Number(fields['Product Amount'] || 0),
  };
};

const getConfirmedOrderItems = async (orderRecordId: string, baseItems: any[]): Promise<any[]> => {
  const records = await tableOrderItems.select().all();
  const linkedItems = records
    .filter(record => {
      const linkedOrders = Array.isArray(record.fields['Order'])
        ? record.fields['Order'] as string[]
        : [];
      return linkedOrders.includes(orderRecordId) && !isFulfilmentOnlyReissue(record.fields);
    })
    .sort((a, b) => String(a.fields['Item No'] || a.id).localeCompare(String(b.fields['Item No'] || b.id)));

  if (linkedItems.length === 0) return baseItems;
  return overlayConfirmedOrderItemsByIdentity(
    baseItems,
    linkedItems,
    (baseItem, itemRecord) => overlayConfirmedOrderItem(baseItem, itemRecord),
  );
};

const getCustomerText = (fields: FieldSet, fieldName: string): string =>
  String(fields[fieldName] ?? '').trim();

type QuoteShortMetadata = {
  fieldTypes: Record<string, string>;
  quoteSourceOptions: string[];
  promotionOptions: string[];
  discountTypeOptions: string[];
  discountReasonOptions: string[];
  deliveryOfferReasonOptions: string[];
  inquiryChannelOptions: string[];
};

const requireMetadataField = (
  table: AirtableMetadataTable | undefined,
  tableName: string,
  fieldName: string,
  expectedType?: string,
): AirtableMetadataField => {
  if (!table) throw new Error(`Production Airtable table not found: ${tableName}.`);
  const field = table.fields.find(item => item.name === fieldName);
  if (!field) throw new Error(`Production Airtable field not found: ${tableName}.${fieldName}.`);
  if (expectedType && field.type !== expectedType) {
    throw new Error(
      `Production Airtable field type mismatch: ${tableName}.${fieldName} is ${field.type}, expected ${expectedType}.`,
    );
  }
  return field;
};

const fieldChoices = (field: AirtableMetadataField): string[] =>
  Array.from(new Set(field.options?.choices?.map(choice => String(choice.name).trim()).filter(Boolean) || []));

const getQuoteShortMetadata = async (): Promise<QuoteShortMetadata> => {
  const tables = await getAirtableMetadataTables();
  const quotes = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_QUOTES, 'Quotes');
  const inquiries = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_INQUIRIES, 'Inquiries');
  const quoteSource = requireMetadataField(quotes, 'Quotes', 'Quote Source / Channel', 'singleSelect');
  const promotion = requireMetadataField(quotes, 'Quotes', 'Promotion / Offer Type', 'singleSelect');
  const discountType = requireMetadataField(quotes, 'Quotes', 'Discount Type', 'singleSelect');
  const discountReason = requireMetadataField(quotes, 'Quotes', 'Discount Reason', 'singleSelect');
  const deliveryOfferReason = requireMetadataField(quotes, 'Quotes', 'Delivery Offer Reason', 'singleSelect');
  const validUntil = requireMetadataField(quotes, 'Quotes', 'Valid Until');
  const quoteItems = requireMetadataField(quotes, 'Quotes', 'Quote Items JSON');
  const total = requireMetadataField(quotes, 'Quotes', 'Total');
  const inquiryChannel = requireMetadataField(inquiries, 'Inquiries', 'Channel', 'singleSelect');
  return {
    fieldTypes: {
      'Quotes.Quote Source / Channel': quoteSource.type,
      'Quotes.Promotion / Offer Type': promotion.type,
      'Quotes.Discount Type': discountType.type,
      'Quotes.Discount Reason': discountReason.type,
      'Quotes.Delivery Offer Reason': deliveryOfferReason.type,
      'Quotes.Valid Until': validUntil.type,
      'Quotes.Quote Items JSON': quoteItems.type,
      'Quotes.Total': total.type,
      'Inquiries.Channel': inquiryChannel.type,
    },
    quoteSourceOptions: fieldChoices(quoteSource),
    promotionOptions: fieldChoices(promotion),
    discountTypeOptions: fieldChoices(discountType),
    discountReasonOptions: fieldChoices(discountReason),
    deliveryOfferReasonOptions: fieldChoices(deliveryOfferReason),
    inquiryChannelOptions: fieldChoices(inquiryChannel),
  };
};

const safeFormulaLiteral = (value: unknown): string => String(value ?? '').replace(/'/g, "\\'");

const linkedRecordIds = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    if (typeof item === 'string' && item.trim()) return [item.trim()];
    if (item && typeof (item as any).id === 'string') return [String((item as any).id)];
    return [];
  });
};

const toMaintenanceRecord = (
  table: AirtableMetadataTable,
  record: { id: string; fields: FieldSet },
): MaintenanceRecord => ({
  tableId: table.id,
  tableName: table.name,
  id: record.id,
  fields: JSON.parse(JSON.stringify(record.fields || {})) as Record<string, unknown>,
});

const recordContainsMaintenanceToken = (record: { id: string; fields: FieldSet }, tokens: Set<string>): boolean => {
  const searchable = `${record.id}\n${JSON.stringify(record.fields || {})}`.toLocaleUpperCase();
  return [...tokens].some(token => token.length >= 3 && searchable.includes(token.toLocaleUpperCase()));
};

const maintenanceRecordSummary = (record: MaintenanceRecord) => {
  const identifiers = [
    'Quote Number',
    'Internal 1 Order No',
    'Internal Order No',
    'Invoice Number',
    'Receipt Number',
    'Delivery No',
    'Shipping No',
    'Status',
  ].flatMap(field => {
    const value = record.fields[field];
    return value === undefined || value === null || String(value).trim() === ''
      ? []
      : [{ field, value: String(value) }];
  });
  return {
    table: record.tableName,
    recordId: record.id,
    identifiers,
  };
};

const getQuoteByNumber = async (quoteNo: string) => {
  const records = await tableQuotes.select({
    filterByFormula: `{Quote Number} = '${safeFormulaLiteral(quoteNo)}'`,
    maxRecords: 2,
  }).firstPage();
  if (records.length > 1) throw new Error(`Duplicate Quote Number detected: ${quoteNo}.`);
  return records[0] || null;
};

const buildQuoteDeletionSnapshot = async (rawQuoteNo: unknown): Promise<QuoteDeletionSnapshot> => {
  const quoteNo = String(rawQuoteNo || '').trim().toLocaleUpperCase();
  if (!/^QT-\d{4}-\d{4,}$/.test(quoteNo)) throw new Error('An exact Quote No is required.');

  const [tables, quoteRecord] = await Promise.all([
    getAirtableMetadataTables(),
    getQuoteByNumber(quoteNo),
  ]);
  if (!quoteRecord) throw new Error(`Quote not found: ${quoteNo}.`);

  const quotesMeta = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_QUOTES, 'Quotes');
  const ordersMeta = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_ORDERS, 'Order_2026');
  const orderItemsMeta = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_ORDER_ITEMS, 'Order Items');
  const customersMeta = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_CUSTOMERS, 'Customers');
  if (!quotesMeta || !ordersMeta || !orderItemsMeta || !customersMeta) {
    throw new Error('Required production Airtable table metadata is incomplete.');
  }

  const quote = toMaintenanceRecord(quotesMeta, quoteRecord);
  const convertedMarkerNames = [
    'Converted Order No',
    'Converted Invoice No',
    'Order Ref',
    'Invoice Public Token',
    'Converted At',
  ];
  const convertedMarkers = Object.fromEntries(
    convertedMarkerNames.map(field => [field, quote.fields[field] ?? '']),
  );

  const initialTokens = new Set<string>([
    quote.id,
    quoteNo,
    ...convertedMarkerNames.flatMap(field => {
      const value = quote.fields[field];
      return [
        ...(Array.isArray(value) ? linkedRecordIds(value) : []),
        ...(value !== undefined && value !== null && !Array.isArray(value) ? [String(value)] : []),
      ];
    }),
  ].map(value => String(value).trim()).filter(Boolean));

  const orderRecords = await base(ordersMeta.id).select().all();
  const explicitOrderIds = new Set(linkedRecordIds(quote.fields['Order Ref']));
  const matchedOrders = orderRecords
    .filter(record => explicitOrderIds.has(record.id) || recordContainsMaintenanceToken(record, initialTokens))
    .map(record => toMaintenanceRecord(ordersMeta, record));

  const expandedTokens = new Set(initialTokens);
  for (const order of matchedOrders) {
    expandedTokens.add(order.id);
    for (const field of ['Internal 1 Order No', 'Internal Order No', 'Invoice Number', 'Source Quote Ref']) {
      const value = order.fields[field];
      if (value !== undefined && value !== null && String(value).trim()) expandedTokens.add(String(value).trim());
    }
  }

  const linkedCandidateTables = tables.filter(table => {
    if ([quotesMeta.id, customersMeta.id, ordersMeta.id].includes(table.id)) return false;
    if (table.id === orderItemsMeta.id) return true;
    if (/receipt|delivery/i.test(table.name)) return true;
    return table.fields.some(field =>
      field.type === 'multipleRecordLinks'
      && [quotesMeta.id, ordersMeta.id, orderItemsMeta.id].includes(String(field.options?.linkedTableId || ''))
    );
  });

  const dependencies: QuoteDeletionSnapshot['dependencies'] = {
    orders: matchedOrders,
    orderItems: [],
    receipts: [],
    deliveries: [],
    other: [],
  };
  const matchedDependencyTableIds = new Set<string>(matchedOrders.map(item => item.tableId));
  for (const table of linkedCandidateTables) {
    const records = await base(table.id).select().all();
    const matches = records
      .filter(record => recordContainsMaintenanceToken(record, expandedTokens))
      .map(record => toMaintenanceRecord(table, record));
    if (matches.length === 0) continue;
    matchedDependencyTableIds.add(table.id);
    if (table.id === orderItemsMeta.id) dependencies.orderItems.push(...matches);
    else if (/receipt/i.test(table.name)) dependencies.receipts.push(...matches);
    else if (/delivery/i.test(table.name)) dependencies.deliveries.push(...matches);
    else dependencies.other.push(...matches);
  }

  const protectedNotDeleted: MaintenanceRecord[] = [];
  for (const customerId of linkedRecordIds(quote.fields.Customer)) {
    try {
      const record = await tableCustomers.find(customerId);
      protectedNotDeleted.push({
        tableId: customersMeta.id,
        tableName: customersMeta.name,
        id: record.id,
        fields: {
          'Customer ID': record.fields['Customer ID'] ?? '',
          'Customer Name': record.fields['Customer Name'] ?? '',
          Phone: record.fields.Phone ?? '',
        },
      });
    } catch {
      protectedNotDeleted.push({
        tableId: customersMeta.id,
        tableName: customersMeta.name,
        id: customerId,
        fields: { note: 'Linked Customer record could not be read.' },
      });
    }
  }

  const relevantTableIds = new Set([
    quotesMeta.id,
    ordersMeta.id,
    orderItemsMeta.id,
    customersMeta.id,
    ...matchedDependencyTableIds,
  ]);
  const schema = tables
    .filter(table => relevantTableIds.has(table.id))
    .map(table => ({
      tableId: table.id,
      tableName: table.name,
      fields: table.fields.map(field => ({
        name: field.name,
        type: field.type,
        ...(field.options?.linkedTableId ? { linkedTableId: field.options.linkedTableId } : {}),
      })),
    }));

  return {
    capturedAt: new Date().toISOString(),
    quote,
    schema,
    convertedMarkers,
    dependencies,
    protectedNotDeleted,
  };
};

type ProductionEditTarget =
  | { type: 'quote'; quoteNo: string }
  | { type: 'order'; orderNo: string }
  | { type: 'customer'; phone?: string; customer?: string; customerRecordId?: string };

type ProductionContactChanges = {
  name?: string;
  phone?: string;
  email?: string;
  address?: string;
  syncLinked?: boolean;
};

type ProductionItemChanges = {
  itemIndex?: number;
  itemNo?: string;
  innerDimensions?: { length: number; depth: number; height: number };
  quantity?: number;
  accessories?: Record<string, number>;
  chinaFreight?: number;
  hongKongDelivery?: number;
  profit?: number;
  pricingMode?: 'specOnly' | 'reprice';
};

type ProductionEditRequest = {
  target: ProductionEditTarget;
  contact?: ProductionContactChanges;
  item?: ProductionItemChanges;
};

type ResolvedProductionTarget = {
  type: 'quote' | 'order' | 'customer';
  identifier: string;
  meta: AirtableMetadataTable;
  record: any;
  tables: AirtableMetadataTable[];
};

const cloneFieldValue = (value: unknown): unknown =>
  value === undefined ? null : JSON.parse(JSON.stringify(value));

const pickMutationFields = (fields: FieldSet, names: string[]): Record<string, unknown> =>
  Object.fromEntries(names.map(name => [name, cloneFieldValue(fields[name])]));

const assertExistingWritableField = (
  table: AirtableMetadataTable,
  fieldName: string,
  allowedTypes: string[],
): void => {
  const field = requireMetadataField(table, table.name, fieldName);
  if (!allowedTypes.includes(field.type)) {
    throw new Error(`${table.name}.${fieldName} is ${field.type} and is not writable by this assistant.`);
  }
};

const getOrderByNumber = async (rawOrderNo: unknown) => {
  const orderNo = String(rawOrderNo || '').trim();
  if (!orderNo || orderNo.length > 80) throw new Error('An exact Order No is required.');
  const records = await tableOrders.select({
    fields: ['Internal 1 Order No', 'Internal Order No', 'Invoice Number', 'Status', 'Customer', 'Source Quote Ref', 'Product Amount'],
  }).all();
  const matches = records.filter(record =>
    ['Internal 1 Order No', 'Internal Order No', 'Invoice Number']
      .some(field => String(record.fields[field] || '').trim().toLocaleUpperCase() === orderNo.toLocaleUpperCase())
  );
  if (matches.length > 1) throw new Error(`Order identifier is not unique: ${orderNo}.`);
  return matches[0] || null;
};

const resolveProductionTarget = async (
  rawTarget: unknown,
): Promise<ResolvedProductionTarget | { selectionRequired: true; candidates: unknown[] }> => {
  const target = rawTarget && typeof rawTarget === 'object'
    ? rawTarget as Record<string, unknown>
    : {};
  const type = String(target.type || '');
  const tables = await getAirtableMetadataTables();
  const quotesMeta = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_QUOTES, 'Quotes');
  const ordersMeta = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_ORDERS, 'Order_2026');
  const customersMeta = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_CUSTOMERS, 'Customers');
  if (!quotesMeta || !ordersMeta || !customersMeta) {
    throw new Error('Required production Airtable metadata is incomplete.');
  }
  if (type === 'quote') {
    const quoteNo = String(target.quoteNo || '').trim().toLocaleUpperCase();
    if (!/^QT-\d{4}-\d{4,}$/.test(quoteNo)) throw new Error('An exact Quote No is required.');
    const record = await getQuoteByNumber(quoteNo);
    if (!record) throw new Error(`Quote not found: ${quoteNo}.`);
    return { type, identifier: quoteNo, meta: quotesMeta, record, tables };
  }
  if (type === 'order') {
    const record = await getOrderByNumber(target.orderNo);
    if (!record) throw new Error(`Order not found: ${String(target.orderNo || '').trim()}.`);
    const identifier = String(
      record.fields['Internal 1 Order No']
      || record.fields['Internal Order No']
      || record.fields['Invoice Number']
      || target.orderNo
    ).trim();
    return { type, identifier, meta: ordersMeta, record, tables };
  }
  if (type === 'customer') {
    const customerRecordId = String(target.customerRecordId || '').trim();
    const phone = normalizePhone(target.phone);
    const name = String(target.customer || '').trim().toLocaleLowerCase();
    const supplied = [customerRecordId, phone, name].filter(Boolean);
    if (supplied.length !== 1) {
      throw new Error('Customer lookup requires exactly one selected record, phone, or customer name.');
    }
    if (customerRecordId) {
      const record = await tableCustomers.find(customerRecordId);
      return {
        type,
        identifier: String(record.fields['Customer ID'] || record.fields['Customer Name'] || record.id),
        meta: customersMeta,
        record,
        tables,
      };
    }
    const records = await tableCustomers.select({
      fields: ['Customer ID', 'Customer Name', 'Phone', 'Email', 'Address'],
    }).all();
    const matches = records.filter(record => phone
      ? normalizePhone(record.fields.Phone) === phone
      : String(record.fields['Customer Name'] || '').trim().toLocaleLowerCase().includes(name)
    );
    if (matches.length !== 1) {
      return {
        selectionRequired: true,
        candidates: matches.slice(0, 20).map(record => ({
          customerRecordId: record.id,
          customerId: record.fields['Customer ID'] || null,
          customer: record.fields['Customer Name'] || null,
          phone: record.fields.Phone || null,
        })),
      };
    }
    const record = matches[0];
    return {
      type,
      identifier: String(record.fields['Customer ID'] || record.fields['Customer Name'] || record.id),
      meta: customersMeta,
      record,
      tables,
    };
  }
  throw new Error('Target type must be quote, order, or customer.');
};

const appendMutation = (
  mutations: ProductionMutationRecord[],
  table: AirtableMetadataTable,
  record: any,
  identifier: string,
  after: Record<string, unknown>,
): void => {
  const fields = Object.keys(after);
  if (!fields.length) return;
  const before = pickMutationFields(record.fields, fields);
  const changedAfter = Object.fromEntries(Object.entries(after).filter(([field, value]) =>
    JSON.stringify(before[field] ?? null) !== JSON.stringify(value ?? null)
  ));
  if (!Object.keys(changedAfter).length) return;
  const existing = mutations.find(mutation =>
    mutation.tableId === table.id && mutation.recordId === record.id
  );
  if (existing) {
    existing.before = {
      ...existing.before,
      ...pickMutationFields(record.fields, Object.keys(changedAfter)),
    };
    existing.after = { ...existing.after, ...changedAfter };
    return;
  }
  mutations.push({
    tableId: table.id,
    tableName: table.name,
    recordId: record.id,
    identifier,
    before: pickMutationFields(record.fields, Object.keys(changedAfter)),
    after: changedAfter,
  });
};

const formalAccessoryName = (rawName: string): string => {
  const name = String(rawName || '').trim();
  const aliases: Record<string, string> = {
    上燈: '獨立燈板 - 上燈',
    下燈: '獨立燈板 - 下燈',
    '獨立燈板-上燈': '獨立燈板 - 上燈',
    '獨立燈板-下燈': '獨立燈板 - 下燈',
    背鏡: '背板鏡面',
    背圖: '背板圖片',
    白色刻字: '前板白色刻字',
    彩色刻字: '前板彩色刻字',
    '三圈燈｜獨立上燈板': '獨立燈板 - 上燈',
    '三圈燈｜獨立下燈板': '獨立燈板 - 下燈',
    '三圈燈｜獨立上下燈板': '獨立燈板 - 上下燈',
    '三圈上下燈': '上下燈',
  };
  return accessoryStorageName(aliases[name] || name);
};

const normalizeAccessoryMap = (value: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(value).map(([name, qty]) => [formalAccessoryName(name), qty]));

const accessoryMapFromStoredItem = (item: Record<string, unknown>): Record<string, number> => {
  const values = Array.isArray(item.accessories)
    ? item.accessories
    : Array.isArray(item.Accessories)
      ? item.Accessories
      : [];
  const fromList = Object.fromEntries(values.map(value => {
    const match = String(value).match(/^(.*?)\s+x(\d+)$/i);
    return match
      ? [formalAccessoryName(match[1]), Number(match[2])]
      : [formalAccessoryName(String(value)), 1];
  }));
  const fromQuantityMap = item.accessoryQty
    && typeof item.accessoryQty === 'object'
    && !Array.isArray(item.accessoryQty)
    ? Object.fromEntries(Object.entries(item.accessoryQty as Record<string, unknown>)
      .map(([name, qty]) => [formalAccessoryName(name), Number(qty) || 1]))
    : {};
  return { ...fromList, ...fromQuantityMap };
};

const calculatedItemFromStored = (
  item: Record<string, unknown>,
  changes: ProductionItemChanges,
) => calculatePilotItem({
  itemType: String(item.itemType || item['Item Type'] || '') as any,
  forWhat: String(item.forWhat || item['For What'] || ''),
  innerDimensions: changes.innerDimensions || {
    length: Number(item.interL ?? item['Inter L']),
    depth: Number(item.interD ?? item['Inter D']),
    height: Number(item.interH ?? item['Inter H']),
  },
  outerDimensions: {
    length: Number(item.outerL ?? item['Outer L']),
    depth: Number(item.outerD ?? item['Outer D']),
    height: Number(item.outerH ?? item['Outer H']),
  },
  quantity: changes.quantity ?? Number(item.qty ?? item.QTY ?? 1),
  levels: Number(item.noOfLevels ?? item['No. of Levels'] ?? 1),
  levelHeights: String(item.levelHeights ?? item['Level Heights'] ?? ''),
  accessories: changes.accessories
    ? normalizeAccessoryMap(changes.accessories)
    : accessoryMapFromStoredItem(item),
  description: String(item.description ?? item.Description ?? ''),
  chinaFreight: changes.chinaFreight ?? Number(item.freight ?? item['Quoted China Freight HKD'] ?? 0),
  hongKongDelivery: changes.hongKongDelivery ?? Number(item.hongKongDelivery ?? item['Quoted Local Delivery HKD'] ?? 0),
  profit: changes.profit ?? Number(item.profit ?? item['Quoted Profit HKD'] ?? 0),
});

const standalonePanelFormula = (face: unknown): string => {
  const text = String(face || '').trim();
  if (text === '前板' || text === '背板') return 'L×H';
  if (text === '左板' || text === '右板') return 'D×H';
  if (text === '頂板' || text === '底板') return 'L×D';
  return '';
};

const quoteItemDimensionSummary = (item: Record<string, unknown>): string => {
  const itemType = String(item.itemType || '');
  if (itemType === '單塊燈板') {
    const length = item.outerL || item.interL;
    const depth = item.outerD || item.interD;
    return length && depth ? `燈板外尺寸 ${length}*${depth}` : '';
  }
  if (itemType === '單塊板件') {
    const length = item.outerL || item.interL;
    const depth = item.outerD || item.interD;
    const height = item.outerH || item.interH;
    return length && depth && height
      ? `原盒外尺寸 ${length}*${depth}*${height}`
      : '';
  }
  return item.interL && item.interD && item.interH
    ? `內尺寸 ${item.interL}*${item.interD}*${item.interH}`
    : '';
};

const quoteItemDimensionNote = (item: Record<string, unknown>, isEnglish: boolean, label: string): string => {
  const itemType = String(item.itemType || '');
  if (itemType === '單塊燈板') {
    return isEnglish ? `${label}: Outer size` : `${label}：外尺寸為準`;
  }
  if (itemType === '單塊板件') {
    const face = String(item.forWhat || '');
    const formula = standalonePanelFormula(face);
    return isEnglish
      ? `${label}: Outer size | Panel: ${face || '-'}${formula ? ` (${formula})` : ''}`
      : `${label}：外尺寸為準｜板件位置：${face || '-'}${formula ? `（按 ${formula} 計價）` : ''}`;
  }
  return `${label}：${storedDimensionBasis(item.dimensionBasis) || (isEnglish ? 'Not recorded' : '未記錄')}`;
};

const quoteDescriptionSummary = (items: Array<Record<string, unknown>>): string =>
  items.map(item => [
    item.itemType,
    item.dimensionBasis ? `尺寸基準 ${item.dimensionBasis}` : '',
    item.forWhat,
    item.description,
    quoteItemDimensionSummary(item),
    !String(item.itemType || '').startsWith('單塊') && item.outerL && item.outerD && item.outerH
      ? `外尺寸 ${item.outerL}*${item.outerD}*${item.outerH}`
      : '',
    item.accessories ? `配件 ${(item.accessories as unknown[]).join(', ')}` : '',
    item.qty ? `QTY ${item.qty}` : '',
    item.freight ? `內地運費 $${item.freight}` : '',
    item.hongKongDelivery ? `香港運費 $${item.hongKongDelivery}` : '',
    item.profit ? `利潤 $${item.profit}` : '',
    item.amount ? `$${item.amount}` : '',
  ].filter(Boolean).join(' | ')).join('\n');

const quoteDiscountValue = (fields: FieldSet, subtotal: number): number => {
  const type = String(fields['Discount Type'] || '');
  if (type === '百分比折扣') {
    const multiplier = Number(fields['Discount Multiplier']);
    return Number.isFinite(multiplier) ? Math.max(0, subtotal * (1 - multiplier)) : 0;
  }
  if (type === '指定金額扣減') {
    return Math.max(0, Math.min(Number(fields['Discount Amount HKD']) || 0, subtotal));
  }
  return 0;
};

const findRelatedDeliveries = async (
  tables: AirtableMetadataTable[],
  tokens: Set<string>,
): Promise<Array<{ meta: AirtableMetadataTable; record: any; addressFields: string[] }>> => {
  const deliveryTables = tables.filter(table => /delivery/i.test(table.name));
  const results: Array<{ meta: AirtableMetadataTable; record: any; addressFields: string[] }> = [];
  for (const meta of deliveryTables) {
    const addressFields = meta.fields
      .filter(field => /address|地址|location/i.test(field.name)
        && ['singleLineText', 'multilineText'].includes(field.type))
      .map(field => field.name);
    const records = await base(meta.id).select().all();
    for (const record of records.filter(item => recordContainsMaintenanceToken(item, tokens))) {
      results.push({ meta, record, addressFields });
    }
  }
  return results;
};

const buildContactMutations = async (
  target: ResolvedProductionTarget,
  contact: ProductionContactChanges,
  mutations: ProductionMutationRecord[],
  notes: string[],
): Promise<void> => {
  const supplied = Object.entries(contact).filter(([key, value]) => key !== 'syncLinked' && value !== undefined);
  if (!supplied.length) return;
  const allowedTypes = ['singleLineText', 'multilineText', 'phoneNumber', 'email'];
  const quoteMeta = findMetadataTable(target.tables, options.environment.AIRTABLE_TABLE_QUOTES, 'Quotes')!;
  const customerMeta = findMetadataTable(target.tables, options.environment.AIRTABLE_TABLE_CUSTOMERS, 'Customers')!;
  let linkedCustomer: any | null = null;
  const customerId = target.type === 'customer'
    ? target.record.id
    : getLinkedRecordId(target.record.fields.Customer);
  if (customerId) {
    try { linkedCustomer = await tableCustomers.find(customerId); } catch { linkedCustomer = null; }
  }

  const quoteAfter: Record<string, unknown> = {};
  if (target.type === 'quote') {
    if (contact.name !== undefined) {
      assertExistingWritableField(quoteMeta, 'Contact Name', allowedTypes);
      assertExistingWritableField(quoteMeta, 'Customer Name', allowedTypes);
      quoteAfter['Contact Name'] = contact.name.trim();
      quoteAfter['Customer Name'] = contact.name.trim();
    }
    if (contact.phone !== undefined) {
      assertExistingWritableField(quoteMeta, 'Phone', allowedTypes);
      assertExistingWritableField(quoteMeta, 'Customer Phone', allowedTypes);
      quoteAfter.Phone = contact.phone.trim();
      quoteAfter['Customer Phone'] = contact.phone.trim();
    }
    if (contact.email !== undefined) {
      assertExistingWritableField(quoteMeta, 'Customer Email', allowedTypes);
      quoteAfter['Customer Email'] = contact.email.trim();
    }
    if (contact.address !== undefined) {
      assertExistingWritableField(quoteMeta, 'Chinese Delivery Address', allowedTypes);
      quoteAfter['Chinese Delivery Address'] = contact.address.trim();
    }
    appendMutation(mutations, quoteMeta, target.record, target.identifier, quoteAfter);
  }

  if (target.type === 'customer') linkedCustomer = target.record;
  if ((target.type === 'customer' || contact.syncLinked) && linkedCustomer) {
    const customerAfter: Record<string, unknown> = {};
    const mapping: Array<[keyof ProductionContactChanges, string]> = [
      ['name', 'Customer Name'],
      ['phone', 'Phone'],
      ['email', 'Email'],
      ['address', 'Address'],
    ];
    for (const [input, field] of mapping) {
      if (contact[input] === undefined) continue;
      assertExistingWritableField(customerMeta, field, allowedTypes);
      customerAfter[field] = String(contact[input]).trim();
    }
    appendMutation(mutations, customerMeta, linkedCustomer, String(linkedCustomer.fields['Customer ID'] || linkedCustomer.id), customerAfter);
  } else if (target.type !== 'quote' || linkedCustomer) {
    notes.push('Linked Customer snapshot was inspected but is not changed unless syncLinked is explicitly true.');
  }

  if (contact.syncLinked && linkedCustomer) {
    const linkedQuotes = await tableQuotes.select().all();
    for (const quote of linkedQuotes.filter(record =>
      linkedRecordIds(record.fields.Customer).includes(linkedCustomer.id)
      && !(target.type === 'quote' && record.id === target.record.id)
    )) {
      const after: Record<string, unknown> = {};
      if (contact.name !== undefined) {
        after['Contact Name'] = contact.name.trim();
        after['Customer Name'] = contact.name.trim();
      }
      if (contact.phone !== undefined) {
        after.Phone = contact.phone.trim();
        after['Customer Phone'] = contact.phone.trim();
      }
      if (contact.email !== undefined) after['Customer Email'] = contact.email.trim();
      if (contact.address !== undefined) after['Chinese Delivery Address'] = contact.address.trim();
      for (const field of Object.keys(after)) {
        assertExistingWritableField(quoteMeta, field, allowedTypes);
      }
      appendMutation(
        mutations,
        quoteMeta,
        quote,
        String(quote.fields['Quote Number'] || quote.id),
        after,
      );
    }
    notes.push('Linked Order customer fields are Airtable lookups; they follow the Customer record without direct writes.');
  }

  const tokens = new Set<string>([
    target.record.id,
    target.identifier,
    ...(customerId ? [customerId] : []),
  ]);
  const deliveries = await findRelatedDeliveries(target.tables, tokens);
  if (deliveries.length) {
    notes.push(`Found ${deliveries.length} linked Delivery record(s) with address-capable fields.`);
  }
  if (contact.address !== undefined && contact.syncLinked) {
    for (const delivery of deliveries) {
      if (!delivery.addressFields.length) {
        notes.push(`${delivery.meta.name}.${delivery.record.id} has no writable formal address field.`);
        continue;
      }
      const after = Object.fromEntries(delivery.addressFields.map(field => [field, contact.address!.trim()]));
      appendMutation(mutations, delivery.meta, delivery.record, delivery.record.id, after);
    }
  }
};

const buildQuoteItemMutation = (
  target: ResolvedProductionTarget,
  changes: ProductionItemChanges,
  mutations: ProductionMutationRecord[],
): ProductionMutationPlan['impact'] => {
  if (target.type !== 'quote') throw new Error('Quote item changes require an exact Quote target.');
  const status = String(target.record.fields.Status || '');
  const converted = ['Converted Order No', 'Converted Invoice No', 'Order Ref', 'Converted At']
    .some(field => String(target.record.fields[field] || '').trim());
  if (!/^(draft|test)$/i.test(status) || converted) {
    throw new Error('Quote item repricing is allowed only for an unconverted Draft／Test Quote.');
  }
  const items = parseQuoteItems(target.record.fields['Quote Items JSON'])
    .map(item => ({ ...item })) as Array<Record<string, unknown>>;
  const itemIndex = Number(changes.itemIndex || 1);
  if (!Number.isInteger(itemIndex) || itemIndex < 1 || itemIndex > items.length) {
    throw new Error(`Quote has ${items.length} item(s); provide an exact itemIndex.`);
  }
  const current = items[itemIndex - 1];
  const calculated = calculatedItemFromStored(current, changes);
  items[itemIndex - 1] = {
    ...current,
    itemType: calculated.itemType,
    forWhat: calculated.forWhat,
    interL: calculated.interL,
    interD: calculated.interD,
    interH: calculated.interH,
    outerL: calculated.outerL,
    outerD: calculated.outerD,
    outerH: calculated.outerH,
    noOfLevels: calculated.noOfLevels,
    levelHeights: calculated.levelHeights,
    accessories: calculated.accessories,
    accessoryQty: changes.accessories
      ? calculated.accessoryQty
      : (current.accessoryQty ?? calculated.accessoryQty),
    description: calculated.description,
    qty: calculated.qty,
    freight: calculated.freight,
    hongKongDelivery: calculated.hongKongDelivery,
    deliveryCostReserve: calculated.hongKongDelivery,
    profit: calculated.profit,
    estimatedPackageUnits: calculated.estimatedPackageUnits,
    amount: calculated.amount,
    // Preserve existing workflow flags/notes unless a separate approved
    // feature explicitly changes them.
    localDeliveryOverride: current.localDeliveryOverride ?? calculated.localDeliveryOverride,
    localDeliveryNotes: current.localDeliveryNotes ?? calculated.localDeliveryNotes,
  };
  const subtotal = Math.round(items.reduce((sum, item) => sum + Number(item.amount || 0), 0) * 100) / 100;
  const discountValue = Math.round(quoteDiscountValue(target.record.fields, subtotal) * 100) / 100;
  const total = Math.max(0, Math.ceil(subtotal - discountValue));
  const quotedProfit = items.reduce((sum, item) => sum + Number(item.profit || 0), 0);
  const quotedDelivery = items.reduce((sum, item) => sum + Number(item.hongKongDelivery || 0), 0);
  const estimatedNetProfit = Math.round(
    (quotedProfit - discountValue + quotedDelivery * (1 - DRIVER_SHARE_RATE)) * 100
  ) / 100;
  const after = {
    'Quote Items JSON': JSON.stringify(items),
    'Description Summary': quoteDescriptionSummary(items),
    'Sub Total': subtotal,
    Total: total,
  };
  for (const [field, types] of Object.entries({
    'Quote Items JSON': ['multilineText'],
    'Description Summary': ['multilineText'],
    'Sub Total': ['currency', 'number'],
    Total: ['currency', 'number'],
  })) assertExistingWritableField(target.meta, field, types);
  appendMutation(mutations, target.meta, target.record, target.identifier, after);
  return {
    pricingChanged: true,
    oldTotal: Number(target.record.fields.Total || 0),
    newTotal: total,
    estimatedNetProfit,
    quoteLinkChanged: false,
    invoiceMayReflectChange: false,
    labelMayReflectChange: false,
    deliveryMayReflectChange: false,
    notes: [
      'Authoritative Quote v4.6 pricing recalculated outer dimensions, product/accessories, freight, delivery and Quoted Profit.',
      'Estimated Net Profit = Quoted Profit − discount deduction + 10% company delivery retention; it is not Actual Profit.',
    ],
  };
};

const getOrderItemsForMutation = async (orderRecordId: string) => {
  const records = await tableOrderItems.select().all();
  return records
    .filter(record => linkedRecordIds(record.fields.Order).includes(orderRecordId))
    .sort((a, b) => String(a.fields['Item No'] || a.id).localeCompare(String(b.fields['Item No'] || b.id)));
};

const buildOrderItemMutation = async (
  target: ResolvedProductionTarget,
  changes: ProductionItemChanges,
  mutations: ProductionMutationRecord[],
): Promise<ProductionMutationPlan['impact']> => {
  if (target.type !== 'order') throw new Error('Order Item changes require an exact Order target.');
  if (!changes.pricingMode) {
    throw new Error('Converted Order requires pricingMode: specOnly or reprice.');
  }
  if (changes.pricingMode === 'specOnly'
    && [changes.chinaFreight, changes.hongKongDelivery, changes.profit].some(value => value !== undefined)) {
    throw new Error('Freight or profit changes require pricingMode reprice.');
  }
  const orderItemsMeta = findMetadataTable(
    target.tables,
    options.environment.AIRTABLE_TABLE_ORDER_ITEMS,
    'Order Items',
  );
  if (!orderItemsMeta) throw new Error('Order Items metadata is missing.');
  const records = await getOrderItemsForMutation(target.record.id);
  const itemNo = String(changes.itemNo || '').trim().toLocaleUpperCase();
  const itemLetterMatch = itemNo.match(/^ITEM\s*([A-Z])$/);
  const itemLetterIndex = itemLetterMatch
    ? itemLetterMatch[1].charCodeAt(0) - 'A'.charCodeAt(0)
    : -1;
  const selected = itemNo
    ? (
      records.find(record => String(record.fields['Item No'] || '').trim().toLocaleUpperCase() === itemNo)
      || (itemLetterIndex >= 0 ? records[itemLetterIndex] : undefined)
    )
    : records[Number(changes.itemIndex || 1) - 1];
  if (!selected) {
    const candidates = records.slice(0, 20).map((record, index) =>
      `${String.fromCharCode('A'.charCodeAt(0) + index)}=${String(record.fields['Item No'] || record.id)}`
    );
    throw new Error(`Exact Order Item was not found. Available items: ${candidates.join(', ') || 'none'}.`);
  }
  const calculated = calculatedItemFromStored(selected.fields as Record<string, unknown>, changes);
  const after: Record<string, unknown> = {};
  if (changes.innerDimensions) {
    after['Inter L'] = calculated.interL;
    after['Inter D'] = calculated.interD;
    after['Inter H'] = calculated.interH;
  }
  if (changes.innerDimensions || changes.accessories) {
    after['Outer L'] = calculated.outerL;
    after['Outer D'] = calculated.outerD;
    after['Outer H'] = calculated.outerH;
  }
  if (changes.quantity !== undefined) after.QTY = calculated.qty;
  if (changes.accessories) {
    const options = fieldChoices(requireMetadataField(orderItemsMeta, 'Order Items', 'Accessories', 'multipleSelects'));
    const optionAliases: Record<string, string[]> = {
      '獨立燈板 - 上燈': ['獨立燈板 - 上燈', '上燈'],
      '獨立燈板 - 下燈': ['獨立燈板 - 下燈', '下燈'],
      '獨立燈板 - 上下燈': ['獨立燈板 - 上下燈', '上下燈'],
      背板鏡面: ['背板鏡面', '背鏡'],
      背板圖片: ['背板圖片', '背圖'],
      前板白色刻字: ['前板白色刻字', '白色刻字'],
      前板彩色刻字: ['前板彩色刻字', '彩色刻字'],
    };
    after.Accessories = Object.entries(calculated.accessoryQty).map(([formalName, qty]) => {
      const candidates = optionAliases[formalName] || [formalName];
      const exactCandidates = qty > 1
        ? candidates.flatMap(candidate => [`${candidate} x${qty}`, candidate])
        : candidates;
      const existing = exactCandidates.find(candidate => options.includes(candidate));
      if (!existing) {
        throw new Error(`Order Items accessory is not an existing production option: ${formalName}.`);
      }
      if (qty > 1 && !existing.toLocaleLowerCase().endsWith(`x${qty}`)) {
        throw new Error(`Production has no existing quantity-${qty} option for accessory: ${formalName}.`);
      }
      return existing;
    });
  }
  if (changes.pricingMode === 'reprice') {
    after['Product Amount'] = calculated.amount;
    after['Quoted China Freight HKD'] = calculated.freight;
    after['Quoted Local Delivery HKD'] = calculated.hongKongDelivery;
    after['Quoted Profit HKD'] = calculated.profit;
  }
  for (const [field, value] of Object.entries(after)) {
    const allowed = field === 'Accessories'
      ? ['multipleSelects']
      : typeof value === 'number'
        ? ['number', 'currency']
        : ['singleLineText', 'multilineText'];
    assertExistingWritableField(orderItemsMeta, field, allowed);
  }
  appendMutation(
    mutations,
    orderItemsMeta,
    selected,
    String(selected.fields['Item No'] || selected.id),
    after,
  );
  let newTotal = Number(target.record.fields['Product Amount'] || 0);
  if (changes.pricingMode === 'reprice') {
    newTotal = Math.round(records.reduce((sum, record) =>
      sum + (record.id === selected.id ? calculated.amount : Number(record.fields['Product Amount'] || 0)), 0
    ) * 100) / 100;
    assertExistingWritableField(target.meta, 'Product Amount', ['currency', 'number']);
    appendMutation(mutations, target.meta, target.record, target.identifier, { 'Product Amount': newTotal });
  }
  return {
    pricingChanged: changes.pricingMode === 'reprice',
    oldTotal: Number(target.record.fields['Product Amount'] || 0),
    newTotal,
    quoteLinkChanged: false,
    invoiceMayReflectChange: true,
    labelMayReflectChange: true,
    deliveryMayReflectChange: true,
    notes: changes.pricingMode === 'specOnly'
      ? [
        `Resolved ${changes.itemNo || `itemIndex ${changes.itemIndex || 1}`} to linked Order Item ${String(selected.fields['Item No'] || selected.id)}.`,
        'Only explicitly requested Order Item specification fields change; confirmed prices remain untouched.',
      ]
      : ['Order Item and Order Product Amount are repriced through the current Quote v4.6 calculator.'],
  };
};

const registerMutationPlan = (
  plan: ProductionMutationPlan,
  confirmationSecret: string,
) => {
  const confirmationId = issueMutationConfirmation(plan, confirmationSecret);
  maintenanceMutationPlans.set(plan.nonce, plan);
  return {
    operation: plan.operation,
    target: plan.target,
    confirmationId,
    requiredConfirmation: plan.requiredConfirmation,
    expiresInMinutes: 30,
    mutations: plan.mutations.map(mutation => ({
      table: mutation.tableName,
      recordId: mutation.recordId,
      identifier: mutation.identifier,
      before: mutation.before,
      after: mutation.after,
    })),
    impact: plan.impact,
    backup: plan,
    productionWrite: false,
    productionWriteCount: 0,
  };
};

const buildProductionEditPreview = async (body: unknown) => {
  const request = body && typeof body === 'object' ? body as ProductionEditRequest : {} as ProductionEditRequest;
  if (!request.target) throw new Error('A mutation target is required.');
  const resolved = await resolveProductionTarget(request.target);
  if ('selectionRequired' in resolved) {
    return {
      operation: 'edit',
      selectionRequired: true,
      candidates: resolved.candidates,
      confirmationId: null,
      productionWrite: false,
      productionWriteCount: 0,
    };
  }
  if (!request.contact && !request.item) throw new Error('At least one allowed contact or item change is required.');
  const mutations: ProductionMutationRecord[] = [];
  const notes: string[] = [];
  if (request.contact) await buildContactMutations(resolved, request.contact, mutations, notes);
  let impact: ProductionMutationPlan['impact'] = {
    pricingChanged: false,
    quoteLinkChanged: false,
    invoiceMayReflectChange: resolved.type === 'order',
    labelMayReflectChange: resolved.type === 'order',
    deliveryMayReflectChange: Boolean(request.contact?.address),
    notes,
  };
  if (request.item) {
    impact = resolved.type === 'quote'
      ? buildQuoteItemMutation(resolved, request.item, mutations)
      : await buildOrderItemMutation(resolved, request.item, mutations);
    impact.notes.push(...notes);
  }
  if (!mutations.length) throw new Error('Requested values already match production; no write is needed.');
  if (mutations.length > 50) throw new Error('Mutation affects more than 50 records and is blocked for manual review.');
  const plan = makeMutationPlan('edit', resolved.identifier, mutations, impact);
  const { confirmationSecret } = getQuotePilotSecrets();
  return registerMutationPlan(plan, confirmationSecret);
};

const chooseExistingCancelStatus = (
  table: AirtableMetadataTable,
): string => {
  const status = requireMetadataField(table, table.name, 'Status', 'singleSelect');
  const choices = fieldChoices(status);
  const candidates = ['Cancelled', 'Canceled', '取消', '作廢', 'Void'];
  const value = candidates.find(candidate =>
    choices.some(choice => choice.toLocaleLowerCase() === candidate.toLocaleLowerCase())
  );
  if (!value) {
    throw new Error(`${table.name}.Status has no existing cancellation/void option; no new select option was created.`);
  }
  return choices.find(choice => choice.toLocaleLowerCase() === value.toLocaleLowerCase())!;
};

const buildProductionCancelPreview = async (body: unknown) => {
  const request = body && typeof body === 'object' ? body as { target?: ProductionEditTarget } : {};
  if (!request.target || !['quote', 'order'].includes(request.target.type)) {
    throw new Error('Cancel requires an exact Quote or Order target.');
  }
  const resolved = await resolveProductionTarget(request.target);
  if ('selectionRequired' in resolved) throw new Error('Cancel target must be exact.');
  const cancelStatus = chooseExistingCancelStatus(resolved.meta);
  const currentStatus = String(resolved.record.fields.Status || '');
  if (currentStatus.toLocaleLowerCase() === cancelStatus.toLocaleLowerCase()) {
    return {
      operation: 'cancel',
      target: resolved.identifier,
      alreadyCancelled: true,
      productionWrite: false,
      productionWriteCount: 0,
    };
  }
  const mutations: ProductionMutationRecord[] = [];
  appendMutation(mutations, resolved.meta, resolved.record, resolved.identifier, { Status: cancelStatus });
  const plan = makeMutationPlan('cancel', resolved.identifier, mutations, {
    pricingChanged: false,
    quoteLinkChanged: false,
    invoiceMayReflectChange: resolved.type === 'order',
    labelMayReflectChange: resolved.type === 'order',
    deliveryMayReflectChange: resolved.type === 'order',
    notes: [
      'This changes Status only; no Customer, Quote, Order Item, Receipt, Payment or Delivery record is deleted.',
      `Production existing Status option verified: ${cancelStatus}.`,
    ],
  });
  const { confirmationSecret } = getQuotePilotSecrets();
  return registerMutationPlan(plan, confirmationSecret);
};

const executeProductionMutation = async (
  confirmationId: string,
  confirmationText: string,
  expectedOperation: 'edit' | 'cancel',
) => {
  const { confirmationSecret } = getQuotePilotSecrets();
  const lock = verifyMutationConfirmation(confirmationId, confirmationSecret);
  if (lock.operation !== expectedOperation) throw new Error('Confirmation belongs to a different operation.');
  const completed = maintenanceMutationCompleted.get(confirmationId);
  if (completed) return completed;
  const plan = maintenanceMutationPlans.get(lock.nonce);
  if (!plan || mutationPlanFingerprint(plan) !== lock.fingerprint) {
    throw new Error('Mutation plan is unavailable or changed. Generate a new preview.');
  }
  if (confirmationText !== plan.requiredConfirmation) {
    throw new Error(`Mutation requires the exact confirmation text: ${plan.requiredConfirmation}`);
  }
  const existing = maintenanceMutationInFlight.get(confirmationId);
  if (existing) return existing;
  const operation = (async () => {
    const currentRecords: Array<{ mutation: ProductionMutationRecord; record: any }> = [];
    let allAlreadyApplied = true;
    for (const mutation of plan.mutations) {
      const record = await base(mutation.tableId).find(mutation.recordId);
      const current = record.fields as Record<string, unknown>;
      if (mutationFieldsMatch(current, mutation.after)) {
        currentRecords.push({ mutation, record });
        continue;
      }
      allAlreadyApplied = false;
      if (!mutationFieldsMatch(current, mutation.before)) {
        throw new Error(`${mutation.tableName}.${mutation.identifier} changed since preview. Generate a new preview.`);
      }
      currentRecords.push({ mutation, record });
    }
    if (allAlreadyApplied) {
      const replay = {
        operation: plan.operation,
        target: plan.target,
        applied: false,
        idempotentReplay: true,
        productionWrite: false,
        productionWriteCount: 0,
        audit: { plan, afterVerified: true },
      };
      maintenanceMutationCompleted.set(confirmationId, replay);
      return replay;
    }
    const grouped = new Map<string, ProductionMutationRecord[]>();
    for (const mutation of plan.mutations) {
      const values = grouped.get(mutation.tableId) || [];
      values.push(mutation);
      grouped.set(mutation.tableId, values);
    }
    for (const [tableId, mutations] of grouped) {
      for (let index = 0; index < mutations.length; index += 10) {
        await base(tableId).update(mutations.slice(index, index + 10).map(mutation => ({
          id: mutation.recordId,
          fields: mutation.after as FieldSet,
        })));
      }
    }
    const after: unknown[] = [];
    for (const mutation of plan.mutations) {
      const record = await base(mutation.tableId).find(mutation.recordId);
      if (!mutationFieldsMatch(record.fields as Record<string, unknown>, mutation.after)) {
        throw new Error(`Post-write verification failed for ${mutation.tableName}.${mutation.identifier}.`);
      }
      after.push({
        table: mutation.tableName,
        recordId: mutation.recordId,
        identifier: mutation.identifier,
        fields: pickMutationFields(record.fields, Object.keys(mutation.after)),
      });
    }
    const result = {
      operation: plan.operation,
      target: plan.target,
      applied: true,
      idempotentReplay: false,
      productionWrite: true,
      productionWriteCount: plan.mutations.length,
      audit: { plan, after, verifiedAt: new Date().toISOString() },
    };
    maintenanceMutationCompleted.set(confirmationId, result);
    return result;
  })();
  maintenanceMutationInFlight.set(confirmationId, operation);
  try {
    return await operation;
  } finally {
    maintenanceMutationInFlight.delete(confirmationId);
  }
};

const getHongKongDateAfterDays = (days: number): string => {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const start = new Date(`${today}T00:00:00+08:00`);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(start.getTime() + (days * 24 * 60 * 60 * 1000)));
};

const resolveShortQuoteRequest = async (
  shortText: string,
): Promise<
  | { clarification: ShortQuoteClarification }
  | { input: PilotQuoteInput; metadata: QuoteShortMetadata }
> => {
  const parsed = parseShortQuoteText(shortText);
  if (parsed.kind === 'clarification') return { clarification: parsed };
  if (parsed.itemType === 'Display Case 疊高展示櫃') {
    return {
      clarification: {
        kind: 'clarification',
        code: 'display-case-details-required',
        message: 'Quote v4.6 的展示櫃外尺寸及層數維持人手輸入；請補充外尺寸及層數後再預覽。',
        options: ['補充外尺寸及層數', '改為展示盒', '取消'],
      },
    };
  }
  if (parsed.itemType === '階梯') {
    return {
      clarification: {
        kind: 'clarification',
        code: 'stair-details-required',
        message: '階梯使用外尺寸計價，並需要記錄層數；請改用 Create Quote 輸入 Outer L／D／H 及 Levels。',
        options: ['使用 Create Quote', '改為展示盒', '取消'],
      },
    };
  }

  const metadata = await getQuoteShortMetadata();
  const source = resolveSourceAlias(parsed.sourceAlias, metadata.quoteSourceOptions);
  if (source.clarification) return { clarification: source.clarification };
  const offer = resolveOfferPreset(parsed, metadata.discountReasonOptions);
  if (offer.clarification) return { clarification: offer.clarification };
  if (!metadata.discountTypeOptions.includes('指定金額扣減') && offer.offer?.kind === 'fixed') {
    return {
      clarification: {
        kind: 'clarification',
        code: 'discount-type-unavailable',
        message: 'Production 現時沒有「指定金額扣減」正式選項，不能安全套用此優惠。',
      },
    };
  }

  const officialCustomer = await findCustomerByPhone(parsed.phone);
  const customerName = officialCustomer
    ? getCustomerText(officialCustomer.fields, 'Customer Name') || 'Mr/Miss'
    : 'Mr/Miss';
  const input: PilotQuoteInput = {
    customer: customerName,
    phone: parsed.phone,
    contactMethod: 'WhatsApp',
    quoteSourceChannel: source.value,
    validUntil: getHongKongDateAfterDays(parsed.validUntilDays),
    customerMatch: officialCustomer ? 'existing' : 'fallback',
    offerPresetLabel: offer.label,
    entryMode: 'short',
    offer: offer.offer,
    items: [{
      itemType: parsed.itemType,
      innerDimensions: parsed.innerDimensions,
      quantity: parsed.quantity,
      accessories: parsed.accessories,
      chinaFreight: parsed.chinaFreight,
      hongKongDelivery: parsed.hongKongDelivery,
      profit: parsed.profit,
    }],
  };
  return { input, metadata };
};

const buildCustomerSearchDisplay = (fields: FieldSet): string => {
  const customerId = getCustomerText(fields, 'Customer ID') || getCustomerText(fields, 'Customer Display');
  const name = getCustomerText(fields, 'Customer Name');
  const phone = getCustomerText(fields, 'Phone');
  return [customerId, name, phone].filter(Boolean).join(' | ');
};

const buildLegacyCustomerSearchDisplay = (fields: FieldSet): string => {
  const legacyRef = getCustomerText(fields, 'Customer Display');
  const company = getCustomerText(fields, 'Company Name');
  const name = getCustomerText(fields, 'Last Name');
  const phone = getCustomerText(fields, 'MobilePhone') || getCustomerText(fields, 'Shipping Phone');
  return [legacyRef, company || name, phone].filter(Boolean).join(' | ');
};

const buildLegacyNotes = (fields: FieldSet): string => {
  const lines = [
    getCustomerText(fields, 'CF.Find Us') ? `Find Us: ${getCustomerText(fields, 'CF.Find Us')}` : '',
    getCustomerText(fields, 'CF.Social Media') ? `Social Media: ${getCustomerText(fields, 'CF.Social Media')}` : '',
    getCustomerText(fields, 'CF.Keyword') ? `Keyword: ${getCustomerText(fields, 'CF.Keyword')}` : '',
    getCustomerText(fields, 'CF.Why choose us') ? `Why choose us: ${getCustomerText(fields, 'CF.Why choose us')}` : '',
    getCustomerText(fields, 'Department') ? `Department: ${getCustomerText(fields, 'Department')}` : '',
    getCustomerText(fields, 'Designation') ? `Designation: ${getCustomerText(fields, 'Designation')}` : '',
  ].filter(Boolean);
  return lines.join('\n');
};

const activateLegacyCustomer = async (legacyRecordId: string) => {
  const legacy = await tableCustomersActive.find(legacyRecordId);
  const f = legacy.fields;

  const legacyRef = getCustomerText(f, 'Customer Display');
  const legacyCustomerId = extractCustomerId(legacyRef);
  const companyName = getCustomerText(f, 'Company Name');
  const name = getCustomerText(f, 'Last Name') || companyName || legacyRef;
  const mobilePhone = getCustomerText(f, 'MobilePhone');
  const shippingPhone = getCustomerText(f, 'Shipping Phone');
  const primaryPhone = mobilePhone || shippingPhone;
  const alternatePhone = shippingPhone && normalizePhone(shippingPhone) !== normalizePhone(primaryPhone) ? shippingPhone : '';
  const email = getCustomerText(f, 'EmailID');
  const address = getCustomerText(f, 'Shipping Address');
  const legacyNotes = buildLegacyNotes(f);

  const existingByLegacyId = legacyCustomerId
    ? await findCustomerByCustomerId(legacyCustomerId)
    : null;
  const existingByPrimary = await findCustomerByPhone(primaryPhone);
  const existingByAlternate = !existingByPrimary && alternatePhone ? await findCustomerByPhone(alternatePhone) : null;
  const existing = existingByLegacyId || existingByPrimary || existingByAlternate;
  const existingCustomerId = existing ? extractCustomerId(existing.fields['Customer ID']) : '';
  let canonicalCustomerId = selectCanonicalCustomerId(legacyCustomerId, existingCustomerId, '');
  if (!canonicalCustomerId) canonicalCustomerId = await getNextCustomerId();

  const legacyFields: FieldSet = {
    'Customer ID': canonicalCustomerId,
    'Customer Name': name,
    'Phone': primaryPhone,
    'Email': email,
    'Address': address,
    'Customer Status': 'Legacy Activated',
    'Legacy Customer Ref': legacyRef,
    'Alternate Phone': alternatePhone,
    'Company Name': companyName,
    'Legacy Notes': legacyNotes,
  };

  if (existing) {
    await tableCustomers.update([{
      id: existing.id,
      fields: buildLegacyCustomerMergeFields(
        existing.fields as Record<string, unknown>,
        legacyFields as Record<string, unknown>,
      ) as FieldSet,
    }]);
    const updated = await tableCustomers.find(existing.id);
    return updated;
  }

  const created = await tableCustomers.create([{ fields: legacyFields }]);
  return created[0];
};

const resolveCustomerByPhone = async (phone: unknown) => {
  const legacy = await findLegacyCustomerByPhone(phone);
  if (legacy) return activateLegacyCustomer(legacy.id);
  return findCustomerByPhone(phone);
};

// A Quote may already point at a provisional/duplicate Customers record created by
// the old flow. A matching Legacy row remains authoritative so its original
// Customer ID and missing profile data can be restored before conversion.
const resolveCustomerForQuote = async (linkedCustomerRecordId: string | null, phone: unknown) => {
  const legacyRecord = await findLegacyCustomerByPhone(phone);
  let linkedRecord: any = null;
  if (linkedCustomerRecordId) {
    try {
      linkedRecord = await tableCustomers.find(linkedCustomerRecordId);
    } catch {
      linkedRecord = null;
    }
  }
  const phoneRecord = linkedRecord ? null : await findCustomerByPhone(phone);
  const selected = selectCustomerResolutionCandidate(legacyRecord, linkedRecord, phoneRecord);
  if (!selected) return null;
  if (selected.source === 'legacy') return activateLegacyCustomer(selected.record.id);
  return selected.record;
};

const searchCustomers = async (query: unknown) => {
  const q = String(query ?? '').trim().toLowerCase();
  const normalizedQ = normalizePhone(q);
  if (!q && !normalizedQ) return [];

  const {
    officialRecords,
    legacyRecords,
    failedSources,
  } = await loadCustomerSearchSources(
    () => tableCustomers.select({
      fields: ['Customer Display', 'Customer ID', 'Customer Name', 'Phone', 'Email', 'Address']
    }).all(),
    () => tableCustomersActive.select({
      fields: ['Customer Display', 'Company Name', 'Last Name', 'Shipping Address', 'Shipping Phone', 'EmailID', 'MobilePhone', 'CF.Find Us', 'CF.Social Media', 'CF.Keyword', 'CF.Why choose us', 'Department', 'Designation']
    }).all(),
  );
  if (failedSources.length > 0) {
    console.warn(`Customer search continued without source: ${failedSources.join(', ')}`);
  }

  const officialResults = officialRecords
    .filter((record: any) => {
      const f = record.fields;
      return customerSearchValuesMatch(q, [
        getCustomerText(f, 'Customer Display'),
        getCustomerText(f, 'Customer ID'),
        getCustomerText(f, 'Customer Name'),
        getCustomerText(f, 'Phone'),
        getCustomerText(f, 'Email'),
        getCustomerText(f, 'Address'),
      ], [getCustomerText(f, 'Phone')]);
    })
    .map((record: any) => {
      const f = record.fields;
      return {
        source: 'customers' as const,
        id: record.id,
        display: buildCustomerSearchDisplay(f),
        customerId: getCustomerText(f, 'Customer ID'),
        name: getCustomerText(f, 'Customer Name'),
        phone: getCustomerText(f, 'Phone'),
        email: getCustomerText(f, 'Email'),
        address: getCustomerText(f, 'Address'),
      };
    });

  const legacyResults = legacyRecords
    .filter((record: any) => {
      const f = record.fields;
      return customerSearchValuesMatch(q, [
        getCustomerText(f, 'Customer Display'),
        getCustomerText(f, 'Company Name'),
        getCustomerText(f, 'Last Name'),
        getCustomerText(f, 'Shipping Address'),
        getCustomerText(f, 'Shipping Phone'),
        getCustomerText(f, 'EmailID'),
        getCustomerText(f, 'MobilePhone'),
      ], [getCustomerText(f, 'MobilePhone'), getCustomerText(f, 'Shipping Phone')]);
    })
    .map((record: any) => {
      const f = record.fields;
      const mobilePhone = getCustomerText(f, 'MobilePhone');
      const shippingPhone = getCustomerText(f, 'Shipping Phone');
      return {
        source: 'legacy' as const,
        id: record.id,
        display: buildLegacyCustomerSearchDisplay(f),
        customerId: getCustomerText(f, 'Customer Display'),
        name: getCustomerText(f, 'Last Name') || getCustomerText(f, 'Company Name'),
        phone: mobilePhone || shippingPhone,
        email: getCustomerText(f, 'EmailID'),
        address: getCustomerText(f, 'Shipping Address'),
        companyName: getCustomerText(f, 'Company Name'),
        alternatePhone: shippingPhone && normalizePhone(shippingPhone) !== normalizePhone(mobilePhone || shippingPhone) ? shippingPhone : '',
      };
    });

  return reconcileCustomerSearchResults(officialResults, legacyResults).slice(0, 20);
};

// ─── Owner finance helpers ─────────────────────────────────────────────────
const MONTH_CODES: Record<string, string> = {
  JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12'
};

const getHongKongMonth = (): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit'
  }).formatToParts(new Date());
  const year = parts.find(part => part.type === 'year')?.value || String(new Date().getUTCFullYear());
  const month = parts.find(part => part.type === 'month')?.value || String(new Date().getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

const getOrderFinanceMonth = (orderNo: unknown): string | null => {
  const match = String(orderNo || '').toUpperCase().match(/^([A-Z]{3})(\d{2})/);
  if (!match || !MONTH_CODES[match[1]]) return null;
  return `20${match[2]}-${MONTH_CODES[match[1]]}`;
};

const getOrderSequenceKey = (orderNo: unknown): number | null => {
  const match = String(orderNo || '').toUpperCase().match(/^([A-Z]{3})(\d{2})(\d{2})$/);
  if (!match || !MONTH_CODES[match[1]]) return null;
  return (Number(match[2]) * 10000) + (Number(MONTH_CODES[match[1]]) * 100) + Number(match[3]);
};

const DRIVER_SHARE_START_ORDER_KEY = 260602; // JUN2602
const DRIVER_SHARE_RATE = 0.90;

const usesQuotedDeliveryDriverShare = (orderNo: unknown): boolean => {
  const key = getOrderSequenceKey(orderNo);
  return key !== null && key >= DRIVER_SHARE_START_ORDER_KEY;
};

const getDriverPayable = (fields: FieldSet): number => {
  const formulaValue = fields['Driver Payable HKD'];
  if (formulaValue !== undefined && formulaValue !== null && String(formulaValue).trim() !== '') {
    const value = Number(formulaValue);
    if (Number.isFinite(value)) return value;
  }

  const overrideValue = fields['Driver Payable Override HKD'];
  if (overrideValue !== undefined && overrideValue !== null && String(overrideValue).trim() !== '') {
    const value = Number(overrideValue);
    if (Number.isFinite(value)) return value;
  }

  const orderNo = fields['Internal 1 Order No'] || fields['Internal Order No'];
  if (usesQuotedDeliveryDriverShare(orderNo)) {
    return Number((numberField(fields, 'Quoted Local Delivery Total HKD') * DRIVER_SHARE_RATE).toFixed(2));
  }
  return numberField(fields, 'Actual Local Delivery Cost HKD');
};

const getOutstandingFinanceStatus = (fields: FieldSet): string => {
  const rawStatus = String(fields['Finance Data Status'] || '').trim();
  if (!rawStatus) return '';
  const orderNo = fields['Internal 1 Order No'] || fields['Internal Order No'];
  return parseOutstandingFinanceStatusParts(rawStatus)
    // From JUN2602 onward the driver payable is already known from the quote:
    // 90% to the driver and 10% retained by LKS. A not-yet-created Delivery is
    // therefore not missing finance data.
    .filter(part => !(usesQuotedDeliveryDriverShare(orderNo) && part.includes('未建立 Delivery')))
    .join(' | ');
};

const monthBounds = (month: string) => {
  const [year, monthNumber] = month.split('-').map(Number);
  if (!year || !monthNumber || monthNumber < 1 || monthNumber > 12) throw new Error('Invalid month; use YYYY-MM');
  const start = `${year}-${String(monthNumber).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const end = `${year}-${String(monthNumber).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
};

const numberField = (fields: FieldSet, name: string): number => {
  const value = Number(fields[name] || 0);
  return Number.isFinite(value) ? value : 0;
};

const dueDateForMonth = (month: string, duePattern: unknown): string => {
  const { end } = monthBounds(month);
  const maxDay = Number(end.slice(-2));
  const match = String(duePattern || '').match(/(?:^|\D)(\d{1,2})(?:st|nd|rd|th|日|號)?(?:\D|$)/i);
  const day = Math.min(Math.max(Number(match?.[1] || 1), 1), maxDay);
  return `${month}-${String(day).padStart(2, '0')}`;
};

const ensureRecurringExpenses = async (month: string): Promise<void> => {
  const [checklist, existing] = await Promise.all([
    tableExpenseChecklist.select().all(),
    tableBusinessExpenses.select().all(),
  ]);
  const existingKeys = new Set(existing.map(record => {
    const fields = record.fields;
    return `${String(fields['Month'] || '')}|${String(fields['Expense Name'] || '').trim().toLowerCase()}`;
  }));

  const creates = checklist.flatMap(record => {
    const fields = record.fields;
    if (!fields['Auto Post Monthly'] || String(fields['Active'] || '').toLowerCase() === 'no') return [];
    const amount = numberField(fields, 'Planning Amount HKD');
    const expenseName = String(fields['Expense Name'] || '').trim();
    if (!expenseName || amount <= 0) return [];
    const macbookInstallment = expenseName === MACBOOK_INSTALLMENT_EXPENSE_NAME
      ? getMacbookInstallmentNumber(month)
      : null;
    if (expenseName === MACBOOK_INSTALLMENT_EXPENSE_NAME && macbookInstallment === null) return [];
    const key = `${month}|${expenseName.toLowerCase()}`;
    if (existingKeys.has(key)) return [];
    return [{ fields: {
      'Expense Name': expenseName,
      'Expense Date': dueDateForMonth(month, fields['Due Pattern']),
      'Month': month,
      'Category': macbookInstallment === null ? 'Software Subscription' : 'Computer / Monthly Instalment',
      'Amount HKD': amount,
      'Status': 'Auto-accrued',
      'Notes': macbookInstallment === null
        ? 'Automatically generated from Expense Checklist. Only adjust when the price, payment status or subscription changes.'
        : `MacBook分期（第${macbookInstallment}/${MACBOOK_INSTALLMENT_COUNT}期）。完整資產成本只保留一次；本記錄供每月現金／business view，待Owner核對實際扣款。`
    } as FieldSet }];
  });
  if (creates.length) await tableBusinessExpenses.create(creates);
};

const syncMonthlyFinance = async (requestedMonth?: string): Promise<Record<string, unknown>> => {
  const month = requestedMonth || getHongKongMonth();
  const { start, end } = monthBounds(month);
  await ensureRecurringExpenses(month);

  const [orders, marketing, expenses, monthlyRows, orderItems, chinaShipments] = await Promise.all([
    tableOrders.select().all(),
    tableMarketingSpend.select().all(),
    tableBusinessExpenses.select().all(),
    tableMonthlyFinance.select().all(),
    tableOrderItems.select().all(),
    tableChinaShipments.select().all(),
  ]);

  const ordersById = new Map<string, FinanceRecord>(orders.map(record => [record.id, { id: record.id, fields: record.fields }]));
  const orderItemsById = new Map<string, FinanceRecord>(orderItems.map(record => [record.id, { id: record.id, fields: record.fields }]));
  const driverPaidByOrderId = buildDriverPaidByOrderId(chinaShipments, orderItemsById, ordersById);

  const finance = calculateOwnerFinanceSummary({
    month,
    orders,
    marketing,
    expenses,
    getOrderMonth: fields => getOrderFinanceMonth(
      fields['Internal 1 Order No'] || fields['Internal Order No']
    ),
    getDriverPayable: fields => getDriverPayable(fields as FieldSet),
    getDriverPaid: record => driverPaidByOrderId.get(record.id) || 0,
    getOutstandingFinanceStatus: fields => getOutstandingFinanceStatus(fields as FieldSet),
  });
  const missingExpenseItems = '';
  const hasGoogleAdsActivity = finance.allocatedMarketing.some(record =>
    /google/i.test(`${String(record.fields['Campaign Name'] || '')} ${String(record.fields['Channel'] || '')}`),
  );
  const googleAdsStatementPending = month === '2026-08' && !hasGoogleAdsActivity;
  const financeStatus = [
    finance.pendingCostOrders > 0 ? `暫計／尚欠${finance.pendingCostOrders}張訂單成本資料` : '',
    finance.unallocatedMarketing.length > 0 ? '有Marketing支出待分配月份' : '',
    googleAdsStatementPending ? '暫計／Google Ads官方8月月結待到' : '',
  ].filter(Boolean).join('；') || 'Complete';
  const fields: FieldSet = {
    'Month': month,
    'Month Start': start,
    'Month End': end,
    'Order Count': finance.confirmedOrders.length,
    'Total Revenue HKD': finance.revenue,
    'Supplier Cost HKD': finance.supplier,
    'China Freight HKD': finance.china,
    'Local Delivery Cost HKD': finance.deliveryPaid,
    'Reissue Cost HKD': finance.reissue,
    'Order Gross Profit HKD': finance.cashOrderGrossProfit,
    'Marketing Spend HKD': finance.marketingSpend,
    'Business Expenses HKD': finance.businessExpenses,
    'Capital Items HKD': finance.capitalItemsTotal,
    'Unallocated Marketing Spend HKD': finance.unallocatedMarketingSpend,
    'Ad Attributed Orders': finance.adOrders,
    'Pending Cost Orders': finance.pendingCostOrders,
    'Missing Expense Items': missingExpenseItems,
    'Finance Status': financeStatus,
    'Last Updated': new Date().toISOString(),
  };

  // Monthly Finance is an optional Airtable summary layer. Bases created at
  // different times do not always share every column, so only write fields
  // that actually exist instead of breaking the owner pages on an unknown name.
  const writableFields = await keepExistingAirtableFields(
    fields,
    options.environment.AIRTABLE_TABLE_MONTHLY_FINANCE,
    'Monthly Finance'
  );
  if (writableFields && Object.keys(writableFields).length > 0) {
    const existing = monthlyRows.find(record => String(record.fields['Month'] || '') === month);
    try {
      if (existing) await tableMonthlyFinance.update([{ id: existing.id, fields: writableFields }]);
      else await tableMonthlyFinance.create([{ fields: writableFields }]);
    } catch (error) {
      console.warn('Unable to update optional Monthly Finance summary; live owner dashboard will continue:', error);
    }
  }
  return {
    month,
    orderCount: finance.confirmedOrders.length,
    issuedInvoiceCount: finance.monthOrders.length,
    receivableCount: finance.receivableOrders.length,
    outstandingRevenue: finance.outstandingRevenue,
    marketingSpend: finance.marketingSpend,
    businessExpenses: finance.businessExpenses,
    capitalItems: finance.capitalItemsTotal,
    unallocatedMarketingSpend: finance.unallocatedMarketingSpend,
    pendingCostOrders: finance.pendingCostOrders,
    netProfit: finance.cashNetProfit,
  };
};

const getNextNumber = nextBusinessNumber;

const getHongKongDate = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const getNextCustomerId = async (): Promise<string> => {
  const [officialCustomers, legacyCustomers] = await Promise.all([
    tableCustomers.select({ fields: ['Customer ID'] }).all(),
    tableCustomersActive.select({ fields: ['Customer Display'] }).all(),
  ]);

  const numbers = [
    ...officialCustomers.map((record: any) => extractCustomerId(record.fields['Customer ID'])),
    ...legacyCustomers.map((record: any) => extractCustomerId(record.fields['Customer Display'])),
  ]
    .filter(Boolean)
    .map(value => parseInt(value.slice(1), 10))
    .filter(Number.isFinite);

  const next = (numbers.length ? Math.max(...numbers) : 0) + 1;
  return `L${String(next).padStart(4, '0')}`;
};

const ORDER_MONTH_PREFIXES = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

const ORDER_MONTH_SELECT_NAMES = [
  'January', 'Febuary', 'March', 'April', 'May', 'June',
  'July', 'August', 'Sepember', 'October', 'November', 'December',
];

const ITEM_MONTH_SELECT_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const getOrderMonthDetails = (dateText: string) => {
  const match = dateText.match(/^(\d{4})-(\d{2})-/);
  if (!match) throw new Error(`Invalid invoice date: ${dateText}`);
  const year = parseInt(match[1], 10);
  const monthIndex = parseInt(match[2], 10) - 1;
  if (monthIndex < 0 || monthIndex > 11) throw new Error(`Invalid invoice month: ${dateText}`);

  return {
    codePrefix: `${ORDER_MONTH_PREFIXES[monthIndex]}${String(year).slice(-2)}`,
    orderMonthSelect: `${ORDER_MONTH_SELECT_NAMES[monthIndex]}_${year}`,
    itemMonthSelect: `${ITEM_MONTH_SELECT_NAMES[monthIndex]}_${year}`,
  };
};

const getNextInternalOrderCode = async (dateText: string): Promise<string> => {
  const { codePrefix } = getOrderMonthDetails(dateText);
  const records = await tableOrders.select({ fields: ['Internal 1 Order No'] }).all();
  const numbers = records
    .map((record: any) => String(record.fields['Internal 1 Order No'] || '').trim().toUpperCase())
    .map(value => value.match(new RegExp(`^${codePrefix}(\\d+)$`)))
    .filter(Boolean)
    .map(match => parseInt((match as RegExpMatchArray)[1], 10))
    .filter(Number.isFinite);
  const next = (numbers.length ? Math.max(...numbers) : 0) + 1;
  return `${codePrefix}${String(next).padStart(2, '0')}`;
};

const itemSuffixFromIndex = (index: number): string => {
  let value = index + 1;
  let suffix = '';
  while (value > 0) {
    value -= 1;
    suffix = String.fromCharCode(65 + (value % 26)) + suffix;
    value = Math.floor(value / 26);
  }
  return suffix;
};

// ─── Shared CSS ─────────────────────────────────────────────────────────────
const SHARED_CSS = `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    background: #f3f4f6;
    color: #111;
    line-height: 1.6;
    padding: 20px;
    font-size: 14px;
  }
  a { color: #d8833b; text-decoration: none; }
  a:hover { text-decoration: underline; }

  /* ── Layout ── */
  .page-wrap { max-width: 900px; margin: 0 auto; }
  .doc-card {
    background: #fff;
    border-radius: 8px;
    box-shadow: 0 2px 12px rgba(0,0,0,0.08);
    overflow: hidden;
    margin-bottom: 24px;
  }
  .doc-body { padding: 28px 32px; }

  /* ── Header ── */
  .doc-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    padding: 20px 32px 16px;
    border-bottom: 3px solid #d8833b;
    background: #fff;
  }
  .doc-header .logo { width: 140px; flex-shrink: 0; }
  .doc-header .logo img { width: 100%; height: 94px; object-fit: cover; display: block; }
  .doc-header .doc-title {
    flex: 1;
    text-align: center;
    padding-top: 8px;
  }
  .doc-header .doc-title h1 {
    font-size: 26px;
    font-weight: 700;
    color: #d8833b;
    margin-bottom: 2px;
  }
  .doc-header .doc-title p {
    font-size: 14px;
    color: #d8833b;
    font-weight: 600;
  }
  .doc-header .company-info {
    text-align: right;
    font-size: 12px;
    line-height: 1.7;
    color: #333;
  }
  .doc-header .company-info strong { font-size: 14px; }

  /* ── Info Grid ── */
  .info-grid { display: grid; gap: 12px; margin-bottom: 16px; }
  .info-grid-2 { grid-template-columns: 1fr 1fr; }
  .info-grid-3 { grid-template-columns: 1fr 1fr 1fr; }
  .info-block .lbl { font-weight: 700; color: #d8833b; font-size: 12px; margin-bottom: 3px; text-transform: uppercase; letter-spacing: 0.5px; }
  .info-block .val { font-size: 15px; font-weight: 600; }
  .info-block .val-sm { font-size: 13px; }

  /* ── Section ── */
  .section { margin-bottom: 20px; }
  .section-title {
    font-weight: 700;
    color: #d8833b;
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin-bottom: 8px;
    padding-bottom: 4px;
    border-bottom: 1px solid #f0e0d0;
  }

  /* ── Items Table ── */
  .items-table { width: 100%; border-collapse: collapse; font-size: 13px; }
  /* Keep the customer quote grid at its full document width on narrow screens.
     Without a minimum width, the only flexible column (For What) collapses to
     zero and its content runs into Inter L, making values look like "-53 cm". */
  .quote-items-table { table-layout: fixed; min-width: 836px; }
  .invoice-items-table { table-layout: fixed; min-width: 1280px; }
  .items-table .col-index { width: 34px; }
  .items-table .col-item-type { width: 140px; }
  .items-table .col-levels { width: 54px; }
  .items-table .col-dimension { width: 72px; }
  .invoice-items-table .col-accessories { width: 150px; }
  .invoice-items-table .col-description { width: 180px; }
  .invoice-items-table .col-qty { width: 50px; }
  .invoice-items-table .col-amount { width: 90px; }
  .items-table th {
    background: #d8833b;
    color: #fff;
    padding: 9px 10px;
    text-align: left;
    font-weight: 600;
    white-space: nowrap;
  }
  .items-table td { border: 1px solid #e5e7eb; padding: 8px 10px; vertical-align: top; }
  .items-table tr:nth-child(even) td { background: #fdf8f5; }
  .items-table .item-sub-detail td { background: #fffaf5 !important; }
  .items-table .quotation-image-row td { background:#fff !important; text-align:center; }
  .dimension-basis-note { margin-top:4px; color:#9a3412; font-size:11px; font-weight:700; line-height:1.35; }
  .quotation-image { display:flex; justify-content:center; padding:8px 0; }
  .quotation-image img { display:block; width:min(100%, 420px); height:auto; aspect-ratio:1; object-fit:contain; }
  .quotation-image-caption { margin:0 auto 8px; max-width:520px; color:#6b7280; font-size:12px; line-height:1.5; text-align:center; }
  .mini-label { font-size: 11px; font-weight: 700; color: #d8833b; text-transform: uppercase; letter-spacing: 0.3px; margin-bottom: 4px; }
  .free-delivery-offer { font-weight: 700; color: #d8833b; font-size: 14px; }
  .offer-preview { background:#fffaf6; border:1px solid #f0e0d0; border-radius:6px; padding:12px; font-size:13px; }
  .offer-preview .line { display:flex; justify-content:space-between; gap:12px; margin-bottom:4px; }
  .offer-preview .final { border-top:1px solid #f0e0d0; padding-top:6px; margin-top:6px; font-size:16px; font-weight:700; color:#d8833b; }
  .discount-row span:last-child { color:#ef4444; }
  .delivery-row span:last-child { color:#d8833b; font-weight:700; }

  /* ── Accessories Tags ── */
  .acc-tags { display: flex; flex-wrap: wrap; gap: 4px; }
  .acc-tag {
    display: inline-block;
    border: 1px solid #d8833b;
    border-radius: 3px;
    padding: 2px 7px;
    font-size: 11px;
    color: #d8833b;
    background: #fff8f2;
    white-space: nowrap;
  }

  /* ── Totals ── */
  .totals-box { text-align: right; padding: 12px 0; border-top: 1px solid #e5e7eb; }
  .totals-box .row { display: flex; justify-content: flex-end; gap: 24px; margin-bottom: 4px; font-size: 14px; }
  .totals-box .row span:first-child { color: #666; }
  .totals-box .row.total-row { font-size: 17px; font-weight: 700; color: #d8833b; margin-top: 6px; border-top: 2px solid #d8833b; padding-top: 6px; }
  .totals-box .row.balance-row { font-size: 16px; font-weight: 700; }

  /* ── Badges ── */
  .badge {
    display: inline-block;
    padding: 3px 10px;
    border-radius: 12px;
    font-size: 12px;
    font-weight: 700;
    color: #fff;
    vertical-align: middle;
  }
  .badge-draft { background: #6b7280; }
  .badge-pending { background: #f59e0b; color: #000; }
  .badge-ready { background: #3b82f6; }
  .badge-converted { background: #10b981; }
  .badge-paid { background: #10b981; }
  .badge-unpaid { background: #ef4444; }
  .material-banner {
    background: #d8833b;
    color: #fff;
    padding: 8px 12px;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 700;
    margin-bottom: 12px;
    text-align: center;
  }
  .payment-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px; }
  .payment-card { border: 1px solid #f0e0d0; border-radius: 6px; padding: 12px; background: #fffaf6; font-size: 13px; }
  .payment-card .payment-title { font-weight: 700; color: #d8833b; margin-bottom: 6px; }

  /* ── Buttons ── */
  .btn {
    display: inline-block;
    padding: 9px 18px;
    border-radius: 5px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    border: none;
    text-decoration: none;
    transition: opacity 0.15s;
  }
  .btn:hover { opacity: 0.85; text-decoration: none; }
  .btn-primary { background: #d8833b; color: #fff; }
  .btn-secondary { background: #6b7280; color: #fff; }
  .btn-success { background: #10b981; color: #fff; }
  .btn-danger { background: #ef4444; color: #fff; }
  .btn-outline { background: #fff; color: #d8833b; border: 1.5px solid #d8833b; }
  .btn-sm { padding: 5px 12px; font-size: 12px; }

  /* ── Forms ── */
  .form-group { margin-bottom: 16px; }
  .form-group label { display: block; font-weight: 600; margin-bottom: 5px; font-size: 13px; color: #333; }
  .form-group input,
  .form-group select,
  .form-group textarea {
    width: 100%;
    padding: 9px 12px;
    border: 1.5px solid #d1d5db;
    border-radius: 5px;
    font-size: 14px;
    font-family: inherit;
    transition: border-color 0.15s;
  }
  .form-group input:focus,
  .form-group select:focus,
  .form-group textarea:focus {
    outline: none;
    border-color: #d8833b;
  }
  .form-row { display: grid; gap: 12px; }
  .form-row-2 { grid-template-columns: 1fr 1fr; }
  .form-row-3 { grid-template-columns: 1fr 1fr 1fr; }

  /* ── Alerts ── */
  .alert { padding: 12px 16px; border-radius: 5px; margin-bottom: 16px; font-size: 14px; }
  .alert-success { background: #d1fae5; color: #065f46; border: 1px solid #6ee7b7; }
  .alert-danger { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
  .alert-info { background: #dbeafe; color: #1e40af; border: 1px solid #93c5fd; }

  /* ── Dashboard Cards ── */
  .dash-grid { display: grid; gap: 14px; }
  .quote-card {
    background: #fff;
    border: 1px solid #e5e7eb;
    border-left: 4px solid #d8833b;
    border-radius: 6px;
    padding: 16px 20px;
  }
  .quote-card-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; }
  .quote-card-title { font-size: 16px; font-weight: 700; }
  .quote-card-meta { font-size: 12px; color: #6b7280; margin-top: 2px; }
  .quote-card-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; padding-top: 10px; border-top: 1px solid #f3f4f6; }
  .receipt-create-form { display: inline-flex; flex-wrap: wrap; gap: 6px; align-items: end; }
  .receipt-payment-method span { display: block; font-size: 10px; font-weight: 700; color: #6b7280; margin-bottom: 2px; }
  .receipt-payment-method select { min-width: 120px; padding: 5px 8px; border: 1.5px solid #d1d5db; border-radius: 5px; background: #fff; font: inherit; }

  /* ── Search / Filter Bar ── */
  .filter-bar { display: flex; gap: 10px; margin-bottom: 20px; flex-wrap: wrap; align-items: center; }
  .filter-bar input { flex: 1; min-width: 200px; padding: 8px 12px; border: 1.5px solid #d1d5db; border-radius: 5px; font-size: 14px; }
  .filter-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
  .filter-tab {
    padding: 5px 14px;
    border-radius: 20px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    border: 1.5px solid #d1d5db;
    background: #fff;
    color: #6b7280;
    text-decoration: none;
  }
  .filter-tab.active, .filter-tab:hover { background: #d8833b; color: #fff; border-color: #d8833b; text-decoration: none; }

  /* ── Items Input Table ── */
  .items-input-table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .items-input-table th {
    background: #f9fafb;
    border: 1px solid #d1d5db;
    padding: 7px 8px;
    text-align: left;
    font-weight: 600;
    color: #374151;
    font-size: 12px;
    white-space: nowrap;
  }
  .items-input-table td { border: 1px solid #d1d5db; padding: 5px 6px; vertical-align: middle; }
  .items-input-table input, .items-input-table select {
    width: 100%;
    padding: 5px 7px;
    border: 1px solid #e5e7eb;
    border-radius: 3px;
    font-size: 12px;
    font-family: inherit;
  }
  .items-input-table input:focus, .items-input-table select:focus {
    outline: none;
    border-color: #d8833b;
  }
  .items-input-table .f-dimension-basis-wrap label {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    line-height: 1.35;
  }
  .items-input-table input.f-dimension-basis {
    width: auto;
    flex: 0 0 auto;
    padding: 0;
    margin: 0;
    border: 0;
  }
  .optional-addons-box { margin: 8px 0; padding: 11px 12px; border: 1px solid #bfdbfe; border-radius: 7px; background: #eff6ff; }
  .optional-addons-title { color: #1d4ed8; font-weight: 800; margin-bottom: 7px; }
  .optional-addons-list { display: flex; flex-wrap: wrap; gap: 7px; }
  .optional-addons-list span { display: inline-block; padding: 5px 8px; border-radius: 999px; background: #fff; color: #1f2937; border: 1px solid #dbeafe; }
  .optional-addons-list strong { color: #b45309; }
  .optional-addons-disclaimer { margin-top: 8px; color: #6b7280; font-size: 12px; line-height: 1.45; }

  /* ── Privacy Notice ── */
  .privacy-notice {
    background: #f9fafb;
    border: 1px solid #e5e7eb;
    border-radius: 5px;
    padding: 12px 16px;
    font-size: 12px;
    color: #6b7280;
    margin-top: 16px;
  }

  /* ── Thank You ── */
  .thank-you { text-align: center; padding: 16px 0 4px; color: #d8833b; font-size: 16px; font-weight: 600; }

  /* ── Divider ── */
  .divider { border: none; border-top: 1px solid #e5e7eb; margin: 20px 0; }

  /* ── Responsive ── */
  .material-mobile { display: none; }
  @media (max-width: 640px) {
    body { padding: 10px; }
    .doc-header { flex-direction: column; gap: 12px; }
    .doc-header .company-info { text-align: left; }
    .doc-header .doc-title { text-align: left; }
    .info-grid-2, .info-grid-3 { grid-template-columns: 1fr 1fr; }
    .form-row-2, .form-row-3 { grid-template-columns: 1fr; }
    .doc-body { padding: 16px; }
    .items-input-table { font-size: 11px; }
    .items-input-table th, .items-input-table td { padding: 4px 4px; }
    .quote-items-wrap { overflow: visible; min-width: 0; max-width: 100%; }
    .quote-items-wrap .material-desktop { display: none; }
    .quote-items-wrap .material-mobile { display: block; white-space: nowrap; font-size: clamp(11px, 3.5vw, 14px); }
    .quote-items-table {
      display: block;
      width: 100%;
      min-width: 0;
      table-layout: auto;
      border-collapse: separate;
      border-spacing: 0;
    }
    .quote-items-table colgroup,
    .quote-items-table thead { display: none; }
    .quote-items-table tbody { display: block; width: 100%; }
    .quote-items-table .quote-item-card {
      border: 3px solid #a95318;
      border-radius: 10px;
      overflow: hidden;
      margin-bottom: 24px;
      font-size: 17px;
      font-weight: 700;
      background: #fff;
    }
    .quote-items-table .item-main-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      width: 100%;
      overflow: hidden;
      border: 0;
      border-radius: 0;
      background: #fff;
    }
    .quote-items-table .item-main-row td {
      display: block;
      min-width: 0;
      padding: 12px;
      border: 0;
      border-bottom: 2px solid #d6b89f;
      background: #fff !important;
      text-align: left !important;
      overflow-wrap: anywhere;
    }
    .quote-items-table .item-main-row td::before {
      content: attr(data-label);
      display: block;
      margin-bottom: 3px;
      color: #99460e;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.3px;
      text-transform: uppercase;
    }
    .quote-items-table .item-cell-index,
    .quote-items-table .item-cell-type,
    .quote-items-table .item-cell-for { grid-column: 1 / -1; }
    .quote-items-table .item-main-row .item-cell-index {
      padding: 10px 12px;
      color: #fff;
      background: #a95318 !important;
      font-size: 20px;
      font-weight: 800;
    }
    .quote-items-table .item-main-row .item-cell-index::before { content: 'Item '; display: inline; color: #fff; font-size: inherit; }
    .quote-items-table .item-cell-dimension { font-size: 19px; font-weight: 800; }
    .quote-items-table .item-sub-detail {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      width: 100%;
      margin-top: 0;
      overflow: hidden;
      border: 0;
      border-radius: 0;
      background: #fffaf5;
    }
    .quote-items-table .item-sub-detail td {
      display: block;
      min-width: 0;
      padding: 12px;
      border: 0;
      background: #fffaf5 !important;
      text-align: left !important;
      overflow-wrap: anywhere;
    }
    .quote-items-table .item-sub-spacer { display: none; }
    .quote-items-table .item-sub-accessories,
    .quote-items-table .item-sub-description { grid-column: 1 / -1; }
    .quote-items-table .mini-label { color: #99460e; font-size: 14px; font-weight: 800; }
    .quote-items-table .acc-tags { gap: 8px; }
    .quote-items-table .acc-tag { border: 2px solid #a95318; padding: 7px 9px; font-size: 17px; font-weight: 800; color: #72350c; white-space: normal; overflow-wrap: anywhere; }
    .quote-items-table .item-sub-description { border-top: 2px solid #d6b89f; border-bottom: 2px solid #d6b89f; }
    .quote-items-table .optional-addons-row, .quote-items-table .optional-addons-row td { display: block; width: 100%; }
    .quote-items-table .quotation-image-row {
      display: block;
      width: 100%;
      margin: 0;
      overflow: hidden;
      border: 0;
      border-top: 2px solid #d6b89f;
      border-radius: 0;
      background: #fff;
    }
    .quote-items-table .quotation-image-row td {
      display: block;
      width: 100%;
      padding: 10px;
      border: 0;
    }
    .quote-items-table .quotation-image { width: 100%; min-width: 0; }
    .quote-items-table .quotation-image img { width: 100%; max-width: 420px; }
  }
`;

// ─── HTML Page Template ──────────────────────────────────────────────────────
const renderPage = (title: string, content: string, extraHead = ''): string => `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow, noarchive, nosnippet">
  <meta name="description" content="Secure LKS document portal">
  <meta property="og:title" content="LKS Display Box Document Portal">
  <meta property="og:description" content="Secure document access">
  <title>${escapeHtml(title)} | LKS Display Box</title>
  <style>${SHARED_CSS}</style>
  ${extraHead}
</head>
<body>
  <div class="page-wrap">
    ${content}
  </div>
</body>
</html>`;

const publicDocumentNotFound = (res: Response): Response => res.status(404).send(
  renderPage('Not Found', '<div class="alert alert-danger">Document not found or link unavailable.</div>'),
);

const acceptedPublicToken = (token: unknown): token is string =>
  isValidPublicToken(token, Date.now(), PUBLIC_TOKEN_TTL_MS);

const publicQuotePath = (token: string): string => `/q/${encodeURIComponent(token)}`;
const publicCustomerInfoPath = (token: string): string => `/q/${encodeURIComponent(token)}/info`;
const publicInvoicePath = (token: string): string => `/i/${encodeURIComponent(token)}`;
const publicReceiptPath = (token: string): string => `/r/${encodeURIComponent(token)}`;

const logSafeError = (context: string, error: any): void => {
  console.error(context, {
    name: String(error?.name || 'Error'),
    code: String(error?.statusCode || error?.status || error?.code || ''),
  });
};

// ─── Shared Components ───────────────────────────────────────────────────────
const docHeader = (title: string, subtitle: string, isEnglish = false): string => `
<div class="doc-header">
  <div class="logo">
    <img src="${LOGO_URL}" alt="LKS Logo" crossorigin="anonymous">
  </div>
  <div class="doc-title">
    <h1>${title}</h1>
    ${subtitle ? `<p>${subtitle}</p>` : ''}
  </div>
  <div class="company-info">
    <strong>${COMPANY.name}</strong><br>
    ${isEnglish ? 'Unit G1, 35/F, Legend Tower, 7 Shing Yip Street' : COMPANY.address1}<br>
    ${isEnglish ? 'Kwun Tong, Kowloon, Hong Kong' : COMPANY.address2}<br>
    ${COMPANY.phone}<br>
    ${COMPANY.email}<br>
    <a href="${COMPANY.website}" target="_blank" rel="noopener noreferrer">${COMPANY.website.replace(/^https?:\/\//, '')}</a>
  </div>
</div>`;

const parseAccessories = (raw: unknown): string[] => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String).filter(s => s.length > 0);
  if (typeof raw === 'string') {
    if (raw.trim() === '' || raw.trim() === '-') return [];
    return raw.split(/[,，;\n]+/).map(s => s.trim()).filter(s => s.length > 0);
  }
  return [];
};

type StoredCustomAccessory = { name: string; amountHkd: number };

const storedCustomAccessories = (raw: unknown): StoredCustomAccessory[] => (
  Array.isArray(raw)
    ? raw.map((entry: any) => ({
      name: String(entry?.name || '').trim(),
      amountHkd: Math.max(0, Number(entry?.amountHkd || 0)),
    })).filter((entry: StoredCustomAccessory) => entry.name && Number.isFinite(entry.amountHkd))
    : []
);

const renderAccTags = (raw: unknown, customRaw: unknown = []): string => {
  const tags = parseAccessories(raw);
  const customAccessories = storedCustomAccessories(customRaw);
  if (tags.length === 0 && customAccessories.length === 0) return '<span style="color:#9ca3af">-</span>';
  const hasIntegratedMagnetic = tags.some(tag => String(tag || '').trim().startsWith('一體磁吸結構'));
  const displayTag = (rawTag: string): string => {
    const tag = String(rawTag || '').trim();
    if (hasIntegratedMagnetic && tag.startsWith('三圈燈｜獨立上燈板')) {
      return tag.replace(/^三圈燈｜獨立上燈板/, '三圈燈（三圈光／火牛配三腳插）｜上燈');
    }
    if (hasIntegratedMagnetic && tag.startsWith('三圈燈｜獨立下燈板')) {
      return tag.replace(/^三圈燈｜獨立下燈板/, '三圈燈（三圈光／火牛配三腳插）｜下燈');
    }
    if (hasIntegratedMagnetic && tag.startsWith('三圈上下燈')) {
      return tag.replace(/^三圈上下燈/, '三圈燈（三圈光／火牛配三腳插）｜上下燈');
    }
    if (tag.startsWith('彩燈｜獨立上燈板')) {
      return tag.replace(/^彩燈｜獨立上燈板/, '彩燈（多色／USB）｜上燈板');
    }
    if (tag.startsWith('彩燈｜獨立下燈板')) {
      return tag.replace(/^彩燈｜獨立下燈板/, '彩燈（多色／USB）｜下燈板');
    }
    if (tag.startsWith('彩燈｜獨立上下燈板')) {
      return tag.replace(/^彩燈｜獨立上下燈板/, '彩燈（多色／USB）｜上下燈');
    }
    if (tag.startsWith('彩燈｜')) return tag.replace(/^彩燈｜/, '彩燈（多色／USB）｜');
    if (tag.startsWith('三圈燈｜')) return tag.replace(/^三圈燈｜/, '三圈燈（三圈光／火牛配三腳插）｜');
    if (tag.startsWith('三圈上下燈')) return tag.replace(/^三圈上下燈/, '三圈燈（三圈光／火牛配三腳插）｜上下燈');
    if (tag.startsWith('獨立燈板 - 上下燈')) return tag.replace(/^獨立燈板 - 上下燈/, '三圈燈（三圈光／火牛配三腳插）｜獨立上下燈板');
    if (tag.startsWith('獨立燈板 - 上燈')) return tag.replace(/^獨立燈板 - 上燈/, '三圈燈（三圈光／火牛配三腳插）｜獨立上燈板');
    if (tag.startsWith('獨立燈板 - 下燈')) return tag.replace(/^獨立燈板 - 下燈/, '三圈燈（三圈光／火牛配三腳插）｜獨立下燈板');
    if (tag.startsWith('上下燈')) return tag.replace(/^上下燈/, '三圈燈（三圈光／火牛配三腳插）｜上下燈');
    return tag;
  };
  const standardTags = tags.map(t => `<span class="acc-tag">${escapeHtml(displayTag(t))}</span>`);
  const customTags = customAccessories.map(accessory => `<span class="acc-tag">${escapeHtml(accessory.name)}（+HK$${accessory.amountHkd.toFixed(2)}）</span>`);
  return `<div class="acc-tags">${standardTags.concat(customTags).join('')}</div>`;
};

type StoredOptionalAddon = { name: string; label: string; amountHkd: number };

const storedOptionalAddons = (item: any): StoredOptionalAddon[] => (
  Array.isArray(item?.optionalAddons)
    ? item.optionalAddons.map((addon: any) => ({
      name: String(addon?.name || '').trim(),
      label: String(addon?.label || '').trim(),
      amountHkd: Number(addon?.amountHkd || 0),
    })).filter((addon: StoredOptionalAddon) => addon.name && addon.label && addon.amountHkd > 0)
    : []
);

const renderOptionalAddonsRow = (item: any, columnCount: number, isEnglish = false): string => {
  const addons = storedOptionalAddons(item);
  if (addons.length === 0) return '';
  const disclaimer = isEnglish
    ? 'These optional items are not included in the quotation total. Prices are estimated for the current panel position, dimensions and design requirements; the final price is subject to an updated quotation if they change.'
    : '以下可加購項目未計入本報價總額。所列價格按目前板位、尺寸及設計要求估算；如板位、尺寸或設計內容有更改，最終價格以更新報價為準。';
  return `<tr class="optional-addons-row"><td colspan="${columnCount}">
    <div class="optional-addons-box">
      <div class="optional-addons-title">${isEnglish ? 'Optional Add-ons' : '可加購配件'}</div>
      <div class="optional-addons-list">${addons.map(addon => `<span>${escapeHtml(addon.label)} <strong>+HK$${addon.amountHkd.toFixed(2)}</strong></span>`).join('')}</div>
      <div class="optional-addons-disclaimer">${escapeHtml(disclaimer)}</div>
    </div>
  </td></tr>`;
};

const statusBadgeClass = (status: string): string => {
  const map: Record<string, string> = {
    'Draft': 'badge-draft',
    'Ready to Convert': 'badge-ready',
    'Mark as Paid': 'badge-paid',
    'Unpaid': 'badge-unpaid',
  };
  return map[status] || 'badge-draft';
};

type PhoneMatch = {
  type: 'Inquiry' | 'Quote' | 'Order' | 'Customer';
  id: string;
  title: string;
  detail: string;
  url?: string;
  blocksNewInquiry?: boolean;
};

const phoneValueMatches = (value: unknown, normalizedPhone: string): boolean => {
  if (Array.isArray(value)) return value.some(item => normalizePhone(item) === normalizedPhone);
  return normalizePhone(value) === normalizedPhone;
};

const findPhoneMatches = async (phone: unknown): Promise<PhoneMatch[]> => {
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) return [];

  const [inquiries, quotes, orders, customers] = await Promise.all([
    tableInquiries.select({ fields: ['Inquiry No', 'Inquiry Date', 'Customer Name', 'Phone', 'Channel', 'Inquiry Status'] }).all(),
    tableQuotes.select({ fields: ['Quote Number', 'Quote Date', 'Status', 'Phone', 'Customer Phone', 'Public Token'] }).all(),
    tableOrders.select({ fields: ['Internal 1 Order No', 'Invoice Number', 'Invoice Date', 'Status', 'Phone (from Customer)', 'Invoice Public Token'] }).all(),
    tableCustomers.select({ fields: ['Customer ID', 'Customer Name', 'Phone'] }).all(),
  ]);

  const matches: PhoneMatch[] = [];
  inquiries.forEach(record => {
    const fields = record.fields;
    if (!phoneValueMatches(fields['Phone'], normalizedPhone)) return;
    matches.push({
      type: 'Inquiry',
      id: record.id,
      title: String(fields['Inquiry No'] || 'Existing Inquiry'),
      detail: [fields['Inquiry Date'], fields['Customer Name'], fields['Channel'], fields['Inquiry Status']].filter(Boolean).map(String).join(' · '),
    });
  });
  quotes.forEach(record => {
    const fields = record.fields;
    if (!phoneValueMatches(fields['Phone'], normalizedPhone) && !phoneValueMatches(fields['Customer Phone'], normalizedPhone)) return;
    const token = String(fields['Public Token'] || '').trim();
    matches.push({
      type: 'Quote',
      id: record.id,
      title: String(fields['Quote Number'] || 'Existing Quote'),
      detail: [fields['Quote Date'], fields['Status']].filter(Boolean).map(String).join(' · '),
      ...(token ? { url: publicQuotePath(token) } : {}),
    });
  });
  orders.forEach(record => {
    const fields = record.fields;
    if (!phoneValueMatches(fields['Phone (from Customer)'], normalizedPhone)) return;
    const token = String(fields['Invoice Public Token'] || '').trim();
    matches.push({
      type: 'Order',
      id: record.id,
      title: String(fields['Internal 1 Order No'] || fields['Invoice Number'] || 'Existing Order'),
      detail: [fields['Invoice Number'], fields['Invoice Date'], fields['Status']].filter(Boolean).map(String).join(' · '),
      ...(token ? { url: publicInvoicePath(token) } : {}),
    });
  });
  customers.forEach(record => {
    const fields = record.fields;
    if (!phoneValueMatches(fields['Phone'], normalizedPhone)) return;
    matches.push({
      type: 'Customer',
      id: record.id,
      title: String(fields['Customer ID'] || 'Existing Customer'),
      detail: String(fields['Customer Name'] || ''),
    });
  });
  return matches;
};

const getMonthlyPerformanceRecordId = async (month: string): Promise<string | null> => {
  const records = await tableMonthlyPerformance.select({ fields: ['Month'] }).all();
  const record = records.find(item => String(item.fields['Month'] || '').trim() === month);
  return record?.id || null;
};

const getTableSelectOptions = async (tableName: string, fieldName: string, fallback: string[]): Promise<string[]> => {
  try {
    const tables = await getAirtableMetadataTables();
    const table = tables.find(item => item.name === tableName);
    const choices = table?.fields.find(field => field.name === fieldName)?.options?.choices?.map(choice => choice.name) || [];
    return choices.length ? choices : fallback;
  } catch (error) {
    console.warn(`Unable to load ${tableName}.${fieldName} options:`, error);
    return fallback;
  }
};

const rememberManualCampaignOption = async (
  campaignName: string,
  channel: string,
  sourceReference: string,
): Promise<void> => {
  const normalizedName = campaignName.trim();
  if (!normalizedName) return;
  const existing = await tableCampaigns.select({
    fields: ['Campaign Name'],
    maxRecords: 200,
  }).all();
  if (existing.some(record => String(record.fields['Campaign Name'] || '').trim().toLowerCase() === normalizedName.toLowerCase())) {
    return;
  }
  await tableCampaigns.create([{
    fields: {
      'Campaign Name': normalizedName,
      'Channel': channel,
      'Status': 'Active',
      'Notes': `Auto-saved from ${sourceReference}`,
    },
  }]);
};

type SavedCampaignOption = { name: string; channel: string };

const getActiveCampaignOptions = async (): Promise<SavedCampaignOption[]> => {
  const records = await tableCampaigns.select({
    fields: ['Campaign Name', 'Channel', 'Status'],
    sort: [{ field: 'Campaign Name', direction: 'asc' }],
    maxRecords: 200,
  }).all();
  return records
    .filter(record => !['inactive', 'paused', 'ended', 'archive', 'archived'].includes(String(record.fields['Status'] || '').trim().toLowerCase()))
    .map(record => ({
      name: String(record.fields['Campaign Name'] || '').trim(),
      channel: String(record.fields['Channel'] || '').trim(),
    }))
    .filter(option => Boolean(option.name));
};

const mapQuoteChannelToInquiryChannel = (channel: string): string =>
  channel === 'KOL' ? 'KOL / ToyTV' : channel;

const mapInquiryChannelToQuoteChannel = (channel: string): string =>
  channel === 'KOL / ToyTV' ? 'KOL' : channel;

const renderPhoneMatches = (matches: PhoneMatch[]): string => {
  if (!matches.length) return '';
  return `<div class="alert alert-danger"><strong>呢個電話已有記錄，系統未有重複新增。</strong><div style="margin-top:8px;display:grid;gap:7px;">${matches.map(match => {
    const label = `<strong>${escapeHtml(match.type)}｜${escapeHtml(match.title)}</strong>${match.detail ? `<br><span>${escapeHtml(match.detail)}</span>` : ''}`;
    return match.url ? `<a href="${escapeHtml(match.url)}" target="_blank" style="display:block;color:inherit;">${label}</a>` : `<div>${label}</div>`;
  }).join('')}</div></div>`;
};

const renderQuickInquiryForm = (
  values: Record<string, string> = {},
  matches: PhoneMatch[] = [],
  errorMessage = '',
  channelOptions: string[] = [],
  productOptions: string[] = [],
  campaignOptions: SavedCampaignOption[] = [],
): string => {
  const optionTags = (options: string[], selected: string) => options.map(option =>
    `<option value="${escapeHtml(option)}"${option === selected ? ' selected' : ''}>${escapeHtml(option)}</option>`
  ).join('');
  const displayedChannels = Array.from(new Set([...channelOptions, 'Threads Organic']));
  const campaignOptionTags = campaignOptions.map(option =>
    `<option value="${escapeHtml(option.name)}" label="${escapeHtml(option.channel)}"></option>`
  ).join('');
  const hasBlockingMatch = matches.some(match => match.blocksNewInquiry === true);
  return `
    <div class="doc-card">
      ${docHeader('快速新增查詢', 'Quick Inquiry')}
      <div class="doc-body">
        ${errorMessage ? `<div class="alert alert-danger">${escapeHtml(errorMessage)}</div>` : ''}
        ${renderPhoneMatches(matches)}
        <form method="POST" action="/inquiry/create">
          <div class="form-group">
            <label>客人電話 *</label>
            <input type="tel" inputmode="tel" autocomplete="tel" name="phone" id="quickInquiryPhone" required value="${escapeHtml(values.phone || '')}" placeholder="貼上 WhatsApp 電話，例如 +852 6898 3722">
            <div id="phoneCheckResult" style="margin-top:8px;font-size:13px;"></div>
          </div>
          <div class="form-row form-row-2">
            <div class="form-group"><label>客人名（選填）</label><input name="customerName" value="${escapeHtml(values.customerName || '')}"></div>
            <div class="form-group"><label>查詢來源 *</label><select name="channel" required><option value="">請選擇</option>${optionTags(displayedChannels, values.channel || '')}</select></div>
          </div>
          <div class="form-row form-row-2">
            <div class="form-group"><label>想問產品（選填）</label><select name="productInterest"><option value="">未決定</option>${optionTags(productOptions, values.productInterest || '')}</select></div>
            <div class="form-group"><label>Campaign / Source Detail（選填）</label><input name="campaignSourceDetail" list="quickInquiryCampaignOptions" value="${escapeHtml(values.campaignSourceDetail || '')}" placeholder="可直接揀舊來源，或輸入新名稱"><datalist id="quickInquiryCampaignOptions">${campaignOptionTags}</datalist></div>
          </div>
          <div class="form-group"><label>簡短備註（選填）</label><textarea name="notes" rows="3" placeholder="例如：問 Hot Toys 展示盒，未提供尺寸">${escapeHtml(values.notes || '')}</textarea></div>
          ${attributionRuntime ? `<div class="form-group"><label>Attribution code（內部選填）</label><input name="attributionCode" maxlength="200" value="${escapeHtml(values.attributionCode || '')}"></div>` : ''}
          ${hasBlockingMatch ? `<label style="display:flex;align-items:flex-start;gap:8px;margin:4px 0 16px;"><input type="checkbox" name="forceNew" value="1" style="margin-top:4px;"><span>今次係另一件新產品，確認仍然建立一筆新查詢</span></label>` : ''}
          <div style="display:flex;gap:10px;flex-wrap:wrap;"><button class="btn btn-primary" type="submit">儲存查詢</button><a class="btn btn-outline" href="/quotes">返回 Quote System</a></div>
        </form>
      </div>
    </div>`;
};

const adminLogoutForm = (): string => `
  <form method="POST" action="/logout" style="display:inline;">
    <button type="submit" class="btn btn-outline btn-sm">Logout</button>
  </form>`;

const renderLoginForm = (nextPath: string, errorMessage = ''): string => renderPage('Owner Login', `
  <div class="doc-card" style="max-width:480px;margin:48px auto;">
    <div class="doc-body">
      <h1 style="font-size:24px;margin-bottom:8px;color:#d8833b;">LKS Owner Login</h1>
      <p style="color:#6b7280;margin-bottom:22px;">Internal system access only.</p>
      ${errorMessage ? `<div class="alert alert-danger">${escapeHtml(errorMessage)}</div>` : ''}
      <form method="POST" action="/login" autocomplete="on">
        <input type="hidden" name="next" value="${escapeHtml(nextPath)}">
        <div class="form-group">
          <label for="admin-username">Username</label>
          <input id="admin-username" name="username" autocomplete="username" required>
        </div>
        <div class="form-group">
          <label for="admin-password">Password</label>
          <input id="admin-password" name="password" type="password" autocomplete="current-password" required>
        </div>
        <button class="btn btn-primary" type="submit">Login</button>
      </form>
    </div>
  </div>`);

app.get('/login', (req: Request, res: Response) => {
  if (!adminConfigured()) return res.status(503).type('text/plain').send('Owner login is unavailable.');
  const expected = getAdminCredentials();
  const cookie = parseCookies(req.headers.cookie)[ADMIN_SESSION_COOKIE] || '';
  const nextPath = sanitizeAdminNextPath(req.query.next);
  if (verifyAdminSession(cookie, expected.username, expected.sessionSecret)) return res.redirect(303, nextPath);
  return res.send(renderLoginForm(nextPath));
});

app.post('/login', requireSameOrigin, (req: Request, res: Response) => {
  if (!adminConfigured()) return res.status(503).type('text/plain').send('Owner login is unavailable.');
  const expected = getAdminCredentials();
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const nextPath = sanitizeAdminNextPath(req.body?.next);
  const rateKey = `${String(req.ip || req.socket.remoteAddress || 'unknown')}|${username.toLowerCase()}`;
  const currentLimit = loginRateLimiter.check(rateKey);
  if (!currentLimit.allowed) {
    res.setHeader('Retry-After', String(currentLimit.retryAfterSeconds));
    return res.status(429).send(renderLoginForm(nextPath, 'Too many login attempts. Please try again later.'));
  }
  if (!safeEqual(username, expected.username) || !safeEqual(password, expected.password)) {
    const updatedLimit = loginRateLimiter.fail(rateKey);
    if (!updatedLimit.allowed) res.setHeader('Retry-After', String(updatedLimit.retryAfterSeconds));
    return res.status(updatedLimit.allowed ? 401 : 429).send(renderLoginForm(nextPath, 'Invalid username or password.'));
  }
  loginRateLimiter.success(rateKey);
  const session = issueAdminSession(expected.username, expected.sessionSecret);
  res.setHeader('Set-Cookie', adminSessionCookie(session));
  return res.redirect(303, nextPath);
});

app.post('/logout', requireAdmin, requireSameOrigin, (_req: Request, res: Response) => {
  res.setHeader('Set-Cookie', clearAdminSessionCookie());
  return res.redirect(303, '/login');
});


// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: GET /api/customers/search  — Search existing customers for Create Quote
// ═══════════════════════════════════════════════════════════════════════════
app.get('/api/customers/search', requireAdmin, async (req: Request, res: Response) => {
  try {
    const q = (req.query.q as string) || '';
    const customers = await searchCustomers(q);
    res.json({ customers });
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: error.message || 'Customer search failed' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// API: Natural-language Quote Write Pilot
// Two-step, server-authenticated and fail-closed:
//   1) preview signs the exact calculated payload
//   2) create accepts only that signed payload plus the exact confirmation text
// ═══════════════════════════════════════════════════════════════════════════
app.post('/api/quote-pilot/preview', requireQuotePilotApi, async (req: Request, res: Response) => {
  try {
    const shortText = typeof req.body?.shortText === 'string' ? req.body.shortText.trim() : '';
    let input: PilotQuoteInput;
    let metadata: QuoteShortMetadata | null = null;
    if (shortText) {
      const resolved = await resolveShortQuoteRequest(shortText);
      if ('clarification' in resolved) {
        return res.json({
          preview: null,
          clarification: resolved.clarification,
          requiredConfirmation: null,
          dryRun: true,
          productionWrite: false,
        });
      }
      input = resolved.input;
      metadata = resolved.metadata;
    } else {
      input = req.body as PilotQuoteInput;
    }
    // Item identity is minted by this server before the signed preview.  The
    // signed payload then carries the same immutable ID through creation.
    input = {
      ...input,
      items: input.items.map(item => ({ ...item, item_id: createImmutableItemId() })),
    };
    const preview = buildPilotPreview(input);
    const { confirmationSecret } = getQuotePilotSecrets();
    const confirmationId = issueConfirmationId(input, confirmationSecret);
    const requiredConfirmation = input.entryMode === 'short'
      ? SHORT_QUOTE_CONFIRMATION_TEXT
      : PILOT_CONFIRMATION_TEXT;
    return res.json({
      preview,
      confirmationId,
      requiredConfirmation,
      expiresInMinutes: 120,
      dryRun: true,
      productionWrite: false,
      productionSchema: metadata ? {
        verified: true,
        fieldTypes: metadata.fieldTypes,
        mappedQuoteSource: preview.quoteSourceChannel,
        mappedOfferPreset: preview.offerPresetLabel,
      } : undefined,
    });
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || 'Unable to preview quote.' });
  }
});

app.post('/api/quote-pilot/create', requireQuotePilotApi, async (req: Request, res: Response) => {
  try {
    const confirmationId = String(req.body?.confirmationId || '').trim();
    const confirmationText = String(req.body?.confirmationText || '').trim();
    if (!(PILOT_CONFIRMATION_TEXTS as readonly string[]).includes(confirmationText)) {
      return res.status(409).json({ error: 'Creation requires the exact confirmation text from the latest preview.' });
    }
    const { confirmationSecret } = getQuotePilotSecrets();
    const { input, preview } = verifyConfirmationId(confirmationId, confirmationSecret);
    const expectedConfirmation = input.entryMode === 'short'
      ? SHORT_QUOTE_CONFIRMATION_TEXT
      : PILOT_CONFIRMATION_TEXT;
    if (confirmationText !== expectedConfirmation) {
      return res.status(409).json({ error: `Creation requires the exact confirmation text: ${expectedConfirmation}` });
    }
    const publicToken = idempotencyPublicToken(confirmationId, confirmationSecret);

    const existing = await tableQuotes.select({
      filterByFormula: `{Public Token} = '${publicToken}'`,
      maxRecords: 1,
    }).firstPage();
    if (existing.length > 0) {
      const fields = existing[0].fields;
      return res.json({
        quoteNumber: String(fields['Quote Number'] || ''),
        customer: String(fields['Customer Name'] || fields['Contact Name'] || preview.customer),
        total: Number(fields['Total'] || preview.finalTotal),
        shareView: `${PUBLIC_BASE_URL}${publicQuotePath(publicToken)}`,
        idempotentReplay: true,
      });
    }

    const existingInFlight = pilotCreateInFlight.get(publicToken);
    if (existingInFlight) return res.json(await existingInFlight);

    const creation = (async (): Promise<Record<string, unknown>> => {
      const body: Record<string, unknown> = {
        ...toCreateQuoteBody(input, preview),
        notes: DEFAULT_QUOTE_NOTES,
        terms: DEFAULT_TERMS,
        __pilotPublicToken: publicToken,
      };
      const officialCustomer = await resolveCustomerByPhone(preview.phone);
      if (officialCustomer) {
        body.customerRecordId = officialCustomer.id;
        body.customerSource = 'customers';
      }
      const internalResponse = await fetch(`http://127.0.0.1:${PORT}/quote/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-LKS-Quote-Pilot-Internal': PILOT_INTERNAL_TOKEN,
        },
        body: JSON.stringify(body),
      });
      const result = await internalResponse.json() as Record<string, unknown>;
      if (!internalResponse.ok) throw new Error(String(result.error || 'Create Quote flow failed.'));
      return {
        quoteNumber: result.quoteNumber,
        customer: preview.customer,
        total: result.total,
        shareView: result.publicLink,
        idempotentReplay: false,
      };
    })();
    pilotCreateInFlight.set(publicToken, creation);
    try {
      return res.json(await creation);
    } finally {
      pilotCreateInFlight.delete(publicToken);
    }
  } catch (error: any) {
    const message = error?.message || 'Unable to create quote.';
    const status = /expired|confirmation|Invalid/i.test(message) ? 409 : 500;
    return res.status(status).json({ error: message });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// API: Existing Quote Lookup (Phase 2C.1)
// Read only by construction: this route selects a minimal field set from Quotes
// and never calls Airtable create, update, replace, or destroy methods.
// ═══════════════════════════════════════════════════════════════════════════
app.post('/api/quote-pilot/lookup', requireQuotePilotApi, async (req: Request, res: Response) => {
  try {
    const query = validateQuoteLookupQuery(req.body);
    const records = await tableQuotes.select({
      fields: [
        'Quote Number',
        'Quote Date',
        'Status',
        'Customer Name',
        'Contact Name',
        'Customer Phone',
        'Phone',
        'Converted Order No',
        'Quote Items JSON',
        'Total',
      ],
    }).all();
    return res.json(lookupQuoteRecords(
      records.map(record => ({ id: record.id, fields: record.fields })) as StoredQuoteRecord[],
      query,
    ));
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || 'Unable to look up Quote.' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// API: Phase 2C.3 restricted production deletion
// Preview is read-only and returns a signed lock over the exact record and all
// discovered downstream dependencies. Confirm re-reads and compares that lock,
// then deletes only the one Quotes record.
// ═══════════════════════════════════════════════════════════════════════════
app.post('/api/production-maintenance/delete-preview', requireQuotePilotApi, async (req: Request, res: Response) => {
  try {
    const snapshot = await buildQuoteDeletionSnapshot(req.body?.quoteNo);
    const analysis = analyzeQuoteDeletion(snapshot);
    const { confirmationSecret } = getQuotePilotSecrets();
    const confirmationId = analysis.canDelete
      ? issueDeleteConfirmation(snapshot, confirmationSecret)
      : null;
    return res.json({
      operation: 'deleteQuote',
      readOnly: true,
      quote: {
        quoteNo: analysis.quoteNo,
        recordId: snapshot.quote.id,
        status: analysis.status,
        quoteDate: snapshot.quote.fields['Quote Date'] ?? null,
        customer: snapshot.quote.fields['Customer Name'] ?? snapshot.quote.fields['Contact Name'] ?? null,
        total: snapshot.quote.fields.Total ?? null,
      },
      convertedMarkers: snapshot.convertedMarkers,
      dependencies: {
        orders: snapshot.dependencies.orders.map(maintenanceRecordSummary),
        orderItems: snapshot.dependencies.orderItems.map(maintenanceRecordSummary),
        receipts: snapshot.dependencies.receipts.map(maintenanceRecordSummary),
        deliveries: snapshot.dependencies.deliveries.map(maintenanceRecordSummary),
        other: snapshot.dependencies.other.map(maintenanceRecordSummary),
      },
      protectedNotDeleted: snapshot.protectedNotDeleted.map(maintenanceRecordSummary),
      schema: snapshot.schema.map(table => ({
        table: table.tableName,
        fields: table.fields.map(field => ({
          name: field.name,
          type: field.type,
          ...(field.linkedTableId ? { linkedTableId: field.linkedTableId } : {}),
        })),
      })),
      analysis,
      confirmationId,
      requiredConfirmation: analysis.canDelete ? requiredDeleteConfirmation(analysis.quoteNo) : null,
      expiresInMinutes: analysis.canDelete ? 30 : null,
      backup: snapshot,
      productionWrite: false,
      productionWriteCount: 0,
    });
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || 'Unable to inspect Quote dependencies.' });
  }
});

app.post('/api/production-maintenance/delete-confirm', requireQuotePilotApi, async (req: Request, res: Response) => {
  try {
    const confirmationId = String(req.body?.confirmationId || '').trim();
    const confirmationText = String(req.body?.confirmationText || '').trim();
    const { confirmationSecret } = getQuotePilotSecrets();
    const locked = verifyDeleteConfirmation(confirmationId, confirmationSecret);
    const required = requiredDeleteConfirmation(locked.quoteNo);
    if (confirmationText !== required) {
      return res.status(409).json({ error: `Deletion requires the exact confirmation text: ${required}` });
    }

    const currentRecord = await getQuoteByNumber(locked.quoteNo);
    if (!currentRecord) {
      return res.json({
        operation: 'deleteQuote',
        quoteNo: locked.quoteNo,
        recordId: locked.recordId,
        deleted: false,
        alreadyAbsent: true,
        idempotentReplay: true,
        productionWrite: false,
        productionWriteCount: 0,
        audit: {
          confirmationText,
          after: { exists: false },
        },
      });
    }

    const currentSnapshot = await buildQuoteDeletionSnapshot(locked.quoteNo);
    const currentAnalysis = analyzeQuoteDeletion(currentSnapshot);
    if (currentSnapshot.quote.id !== locked.recordId) {
      return res.status(409).json({ error: 'Quote record identity changed. Generate a new delete preview.' });
    }
    if (maintenanceSnapshotFingerprint(currentSnapshot) !== locked.snapshotFingerprint) {
      return res.status(409).json({ error: 'Quote or dependency state changed. Generate a new delete preview.' });
    }
    if (!currentAnalysis.canDelete) {
      return res.status(409).json({
        error: 'Quote is no longer eligible for deletion.',
        blockers: currentAnalysis.blockers,
      });
    }

    const inFlightKey = crypto.createHash('sha256').update(confirmationId).digest('hex');
    const existingInFlight = maintenanceDeleteInFlight.get(inFlightKey);
    if (existingInFlight) return res.json(await existingInFlight);
    const deletion = (async (): Promise<Record<string, unknown>> => {
      await tableQuotes.destroy([locked.recordId]);
      const afterRecord = await getQuoteByNumber(locked.quoteNo);
      if (afterRecord) throw new Error('Quote still exists after deletion attempt.');
      return {
        operation: 'deleteQuote',
        quoteNo: locked.quoteNo,
        recordId: locked.recordId,
        deleted: true,
        alreadyAbsent: false,
        idempotentReplay: false,
        deletedTables: ['Quotes'],
        protectedNotDeleted: currentAnalysis.willNotDelete,
        productionWrite: true,
        productionWriteCount: 1,
        audit: {
          confirmationText,
          before: currentSnapshot,
          after: {
            verifiedAt: new Date().toISOString(),
            exists: false,
          },
        },
      };
    })();
    maintenanceDeleteInFlight.set(inFlightKey, deletion);
    try {
      return res.json(await deletion);
    } finally {
      maintenanceDeleteInFlight.delete(inFlightKey);
    }
  } catch (error: any) {
    const message = error?.message || 'Unable to delete Quote.';
    const status = /confirmation|expired|changed|eligible|identity/i.test(message) ? 409 : 500;
    return res.status(status).json({ error: message });
  }
});

app.post('/api/production-maintenance/edit-preview', requireQuotePilotApi, async (req: Request, res: Response) => {
  try {
    return res.json(await buildProductionEditPreview(req.body));
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || 'Unable to preview production edit.' });
  }
});

app.post('/api/production-maintenance/edit-confirm', requireQuotePilotApi, async (req: Request, res: Response) => {
  try {
    return res.json(await executeProductionMutation(
      String(req.body?.confirmationId || '').trim(),
      String(req.body?.confirmationText || '').trim(),
      'edit',
    ));
  } catch (error: any) {
    const message = error?.message || 'Unable to apply production edit.';
    const status = /confirmation|expired|changed|unavailable|different/i.test(message) ? 409 : 500;
    return res.status(status).json({ error: message });
  }
});

app.post('/api/production-maintenance/cancel-preview', requireQuotePilotApi, async (req: Request, res: Response) => {
  try {
    return res.json(await buildProductionCancelPreview(req.body));
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || 'Unable to preview cancellation.' });
  }
});

app.post('/api/production-maintenance/cancel-confirm', requireQuotePilotApi, async (req: Request, res: Response) => {
  try {
    return res.json(await executeProductionMutation(
      String(req.body?.confirmationId || '').trim(),
      String(req.body?.confirmationText || '').trim(),
      'cancel',
    ));
  } catch (error: any) {
    const message = error?.message || 'Unable to apply cancellation.';
    const status = /confirmation|expired|changed|unavailable|different/i.test(message) ? 409 : 500;
    return res.status(status).json({ error: message });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: Quick Inquiry — mobile-friendly capture before a Quote exists
// ═══════════════════════════════════════════════════════════════════════════
app.get('/api/inquiries/check-phone', requireAdmin, async (req: Request, res: Response) => {
  try {
    const phone = String(req.query.phone || '').trim();
    const normalized = normalizePhone(phone);
    if (!normalized) return res.json({ normalized: '', matches: [], blocking: false });
    const [matches, activeInquiry] = await Promise.all([
      findPhoneMatches(phone),
      findCanonicalInquiryForQuote(phone, '', getHongKongDate()),
    ]);
    const cycleAwareMatches = matches.map(match => ({
      ...match,
      blocksNewInquiry: match.type === 'Inquiry' && match.id === activeInquiry?.id,
    }));
    return res.json({ normalized, matches: cycleAwareMatches, blocking: Boolean(activeInquiry) });
  } catch (error: any) {
    console.error('Inquiry phone check failed:', error);
    return res.status(500).json({ error: error.message || 'Phone check failed' });
  }
});

app.get('/inquiry/create', requireAdmin, async (_req: Request, res: Response) => {
  const [channels, products, campaigns] = await Promise.all([
    getTableSelectOptions('Inquiries', 'Channel', ['Website', 'WhatsApp Direct', 'Meta Ads', 'Facebook Organic', 'Instagram Organic', 'Carousell', 'KOL / ToyTV', 'Google Search', 'Google Organic', 'Referral', 'Returning Customer', 'Other']),
    getTableSelectOptions('Inquiries', 'Product Interest', ['Display Box', 'Display Case', 'Ready Stock', 'Reissue', 'Other']),
    getActiveCampaignOptions().catch(() => []),
  ]);
  const extraHead = `<script>
    document.addEventListener('DOMContentLoaded', function() {
      var input = document.getElementById('quickInquiryPhone');
      var result = document.getElementById('phoneCheckResult');
      var timer;
      if (!input || !result) return;
      function checkPhone() {
        var phone = input.value.trim();
        if (phone.replace(/\\D/g, '').length < 7) { result.innerHTML = ''; return; }
        fetch('/api/inquiries/check-phone?phone=' + encodeURIComponent(phone))
          .then(function(response) { return response.json(); })
          .then(function(data) {
            result.innerHTML = '';
            if (!data.matches || !data.matches.length) {
              result.style.color = '#065f46';
              result.textContent = '✓ 未發現相同電話記錄';
              return;
            }
            result.style.color = data.blocking ? '#991b1b' : '#1e40af';
            var heading = document.createElement('strong');
            heading.textContent = data.blocking ? '⚠ 已有查詢／報價／訂單：' : 'ℹ 已有 Customer：';
            result.appendChild(heading);
            data.matches.forEach(function(match) {
              var line = document.createElement('div');
              line.textContent = match.type + '｜' + match.title + (match.detail ? '｜' + match.detail : '');
              result.appendChild(line);
            });
          })
          .catch(function() { result.textContent = '暫時未能檢查，儲存時會再核對。'; });
      }
      input.addEventListener('input', function() { clearTimeout(timer); timer = setTimeout(checkPhone, 450); });
      input.addEventListener('blur', checkPhone);
    });
  </script>`;
  res.send(renderPage('Quick Inquiry', renderQuickInquiryForm({}, [], '', channels, products, campaigns), extraHead));
});

app.post('/inquiry/create', requireAdmin, requireSameOrigin, async (req: Request, res: Response) => {
  const values: Record<string, string> = {
    phone: String(req.body.phone || '').trim(),
    customerName: String(req.body.customerName || '').trim(),
    channel: String(req.body.channel || '').trim(),
    productInterest: String(req.body.productInterest || '').trim(),
    campaignSourceDetail: String(req.body.campaignSourceDetail || '').trim(),
    notes: String(req.body.notes || '').trim(),
    ...(attributionRuntime ? { attributionCode: String(req.body.attributionCode || '').trim() } : {}),
  };
  const [channels, products, campaigns] = await Promise.all([
    getTableSelectOptions('Inquiries', 'Channel', ['Website', 'WhatsApp Direct', 'Meta Ads', 'Facebook Organic', 'Instagram Organic', 'Carousell', 'KOL / ToyTV', 'Google Search', 'Google Organic', 'Referral', 'Returning Customer', 'Other']),
    getTableSelectOptions('Inquiries', 'Product Interest', ['Display Box', 'Display Case', 'Ready Stock', 'Reissue', 'Other']),
    getActiveCampaignOptions().catch(() => []),
  ]);

  try {
    const normalizedPhone = normalizePhone(values.phone);
    if (normalizedPhone.length < 7 || normalizedPhone.length > 15) {
      return res.status(400).send(renderPage('Quick Inquiry', renderQuickInquiryForm(values, [], '請輸入正確電話號碼。', channels, products, campaigns)));
    }
    if (!values.channel) {
      return res.status(400).send(renderPage('Quick Inquiry', renderQuickInquiryForm(values, [], '請選擇查詢來源。', channels, products, campaigns)));
    }

    const [matches, activeInquiry] = await Promise.all([
      findPhoneMatches(values.phone),
      findCanonicalInquiryForQuote(values.phone, '', getHongKongDate()),
    ]);
    const cycleAwareMatches = matches.map(match => ({
      ...match,
      blocksNewInquiry: match.type === 'Inquiry' && match.id === activeInquiry?.id,
    }));
    const blockingMatches = cycleAwareMatches.filter(match => match.blocksNewInquiry);
    if (blockingMatches.length > 0 && String(req.body.forceNew || '') !== '1') {
      return res.status(409).send(renderPage('Duplicate Inquiry', renderQuickInquiryForm(values, cycleAwareMatches, '', channels, products, campaigns)));
    }

    const existingCustomer = await findCustomerByPhone(values.phone);
    const monthRecordId = await getMonthlyPerformanceRecordId(getHongKongMonth());
    const isThreads = values.channel === 'Threads Organic';
    const airtableChannel = isThreads ? 'Other' : values.channel;
    const campaignDetail = values.campaignSourceDetail || (isThreads ? 'Threads Organic' : '');
    const notes = [isThreads ? 'Source: Threads Organic' : '', values.notes].filter(Boolean).join('\n');
    const fields: FieldSet = {
      'Inquiry Date': getHongKongDate(),
      ...(values.customerName ? { 'Customer Name': values.customerName } : {}),
      'Phone': normalizedPhone,
      'Channel': airtableChannel,
      ...(campaignDetail ? { 'Campaign / Source Detail': campaignDetail } : {}),
      ...(values.productInterest ? { 'Product Interest': values.productInterest } : {}),
      'Inquiry Status': 'New',
      ...(notes ? { 'Notes': notes } : {}),
      ...(monthRecordId ? { 'Monthly Performance': [monthRecordId] } : {}),
      ...(existingCustomer ? { 'Customer': [existingCustomer.id] } : {}),
    };
    const created = await tableInquiries.create([{ fields }]);
    const inquiryId = created[0].id;
    const attributionResult = attributionRuntime?.hooks.inquiry(values.attributionCode, inquiryId);
    let inquiryNo = '';
    try {
      const refreshed = await tableInquiries.find(inquiryId);
      inquiryNo = String(refreshed.fields['Inquiry No'] || '');
    } catch { /* The record is already saved; formula refresh is optional. */ }

    if (values.campaignSourceDetail) {
      try {
        await rememberManualCampaignOption(
          values.campaignSourceDetail,
          airtableChannel,
          `Quick Inquiry ${inquiryNo || inquiryId}`,
        );
      } catch (campaignError) {
        // The Inquiry is already safely created. Remembering a reusable option
        // is a convenience and must never duplicate or block the Inquiry.
        console.error('Unable to remember Quick Inquiry Campaign / Source Detail:', campaignError);
      }
    }

    const customerMessage = existingCustomer
      ? `<div class="alert alert-info">已認出舊客並連接 Customer：${escapeHtml(String(existingCustomer.fields['Customer ID'] || existingCustomer.fields['Customer Name'] || existingCustomer.id))}</div>`
      : '';
    return res.send(renderPage('Inquiry Saved', `
      <div class="doc-card">${docHeader('查詢已儲存', 'Inquiry Saved')}<div class="doc-body">
        <div class="alert alert-success">${escapeHtml(inquiryNo || '新查詢')} 已成功儲存，狀態為 New／未報價。</div>
        ${attributionResult ? `<div class="alert alert-info">Automated attribution: ${escapeHtml(attributionResult.outcome)}${attributionResult.reason ? ` (${escapeHtml(attributionResult.reason)})` : ''}</div>` : ''}
        ${customerMessage}
        <div class="info-grid info-grid-2"><div class="info-block"><div class="lbl">Phone</div><div class="val">${escapeHtml(normalizedPhone)}</div></div><div class="info-block"><div class="lbl">Source</div><div class="val">${escapeHtml(values.channel)}</div></div></div>
        ${attributionResult?.outcome === 'matched' ? attributionOwnerTransferScript : ''}
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:20px;"><a class="btn btn-primary" href="/quote/create?inquiry=${encodeURIComponent(inquiryId)}"${attributionResult?.outcome === 'matched' ? ` data-inquiry="${escapeHtml(inquiryId)}" data-attribution-code="${escapeHtml(selectedAttributionCode(values.attributionCode) || '')}" onclick="window.lksAttributionOwnerSelection.remember(this.dataset.inquiry, this.dataset.attributionCode)"` : ''}>用此查詢建立 Quote</a><a class="btn btn-outline" href="/inquiry/create">再新增查詢</a><a class="btn btn-secondary" href="/quotes">返回 Dashboard</a></div>
      </div></div>`));
  } catch (error: any) {
    console.error('Quick Inquiry create failed:', error);
    return res.status(500).send(renderPage('Quick Inquiry Error', renderQuickInquiryForm(values, [], `儲存失敗：${error.message || 'Unknown error'}`, channels, products, campaigns)));
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: GET /quotes  — Dashboard
// ═══════════════════════════════════════════════════════════════════════════
installQuoteEditor({
  app, table: tableQuotes, requireAdmin, requireSameOrigin, formToken: () => getOwnerFormToken(), renderPage,
  renderEditor: async (req, res, record) => renderQuoteForm(req, res, record),
  converted: async fields => (await tableOrders.select({
    filterByFormula: `{Source Quote Ref} = '${safeFormulaLiteral(String(fields['Quote Number'] || ''))}'`, maxRecords: 1,
  }).firstPage()).length > 0,
  lifecycleLock: quoteLifecycleLock, itemsLock: quoteItemsMutationLock,
  calculate(fields, raw) {
    const original = parseQuoteItems(fields['Quote Items JSON']);
    const priceKeys = ['itemType', 'interL', 'interD', 'interH', 'outerL', 'outerD', 'outerH', 'noOfLevels', 'levelHeights', 'qty', 'dimensionBasis', 'accessories', 'accessoryQty', 'customAccessories', 'optionalAddonSelections'];
    const pricingValue = (item: any, key: string) => key === 'optionalAddonSelections'
      ? JSON.stringify(item.optionalAddonSelections ?? storedOptionalAddons(item).map(addon => addon.name))
      : item[key] && typeof item[key] === 'object' ? JSON.stringify(item[key]) : String(item[key] ?? '');
    const repriced = raw.items.map((item: any, index: number) => priceKeys.some(key => pricingValue(item, key) !== pricingValue(original[index], key))
      || (item.itemType === '單塊板件' && item.forWhat !== original[index].forWhat));
    const offerChanged = String(raw.promotionType) !== String(fields['Promotion / Offer Type'] || '')
      || String(raw.discountType) !== String(fields['Discount Type'] || '無折扣')
      || Number(raw.discountMultiplier || 0) !== Number(fields['Discount Multiplier'] || 0)
      || Number(raw.discountAmountHkd || 0) !== Number(fields['Discount Amount HKD'] || 0)
      || String(raw.deliveryOfferReason) !== String(fields['Delivery Offer Reason'] || '');
    if (repriced.some(Boolean) && !offerChanged && !fields['Discount Type'] && Number(fields.Discount ?? 1) < 1) {
      throw new Error('呢張舊報價嘅優惠未有完整記錄，請先核對優惠，避免重新計價時遺失折扣。');
    }
    raw.items = raw.items.map((item: any, index: number) => {
      if (repriced[index] && item.itemType === 'Display box 展示盒' && item.dimensionBasis === OUTER_DIMENSION_BASIS) {
        const reference = calculatedItemFromStored({ ...item, interL: item.interL || 1, interD: item.interD || 1, interH: item.interH || 1 }, {});
        const next = { ...item };
        for (const axis of ['L', 'D', 'H']) {
          const outside = `outer${axis}`;
          const inside = `inter${axis}`;
          next[inside] = String(Number(item[outside]) - (Number((reference as any)[outside]) - Number((reference as any)[inside])));
        }
        return next;
      }
      return item;
    });
    const items = ensureImmutableItemIds(raw.items.map((item: any, index: number) => repriced[index]
      ? { ...original[index], ...buildAuthoritativeQuoteBody({ ...raw, items: [item] }, true).items[0] }
      : { ...original[index], forWhat: item.forWhat, description: item.description }), { preserveExisting: true });
    const changed = items.filter((item, index) => !original[index].item_id || JSON.stringify(buildQuotationRenderRequestFromQuoteItem(item))
      !== JSON.stringify(buildQuotationRenderRequestFromQuoteItem(original[index])));
    for (const item of changed) delete item.quotation_image;
    const prepared = prepareNewQuoteItemsForQuotationImageJobs(changed, { enabled: QUOTATION_IMAGE_ENABLED, runtime: quotationImageRuntime });
    const preparedById = new Map(prepared.items.map(item => [item.item_id, item]));
    const finalItems = items.map(item => preparedById.get(item.item_id) || item);
    const subtotal = repriced.some(Boolean) ? Math.round(finalItems.reduce((sum, item) => sum + Number(item.amount || 0), 0) * 100) / 100 : Number(fields['Sub Total'] || 0);
    const offer = offerChanged ? buildAuthoritativeQuoteBody(raw, true) : null;
    const offerFields = offer ? {
      'Promotion / Offer Type': offer.promotionType || null,
      'Discount Type': offer.discountType,
      'Discount Multiplier': offer.discountType === '百分比折扣' ? offer.discountMultiplier : null,
      'Discount Amount HKD': offer.discountType === '指定金額扣減' ? offer.discountAmountHkd : 0,
      'Discount Reason': offer.discountReason || null,
      'Delivery Offer Reason': raw.deliveryOfferReason || null,
    } : {};
    const discount = quoteDiscountValue({ ...fields, ...offerFields }, subtotal);
    const recalculateTotal = repriced.some(Boolean) || offerChanged;
    const total = recalculateTotal ? Math.max(0, Math.ceil(subtotal - discount)) : Number(fields.Total || 0);
    return {
      fields: {
        'Quote Items JSON': JSON.stringify(finalItems), 'Description Summary': quoteDescriptionSummary(finalItems),
        'Sub Total': subtotal, Total: total,
        ...offerFields,
        ...(recalculateTotal ? { Discount: subtotal > 0 ? (subtotal - discount) / subtotal : 1 } : {}),
        Notes: raw.notes, 'Terms and Conditions': raw.terms, 'Quote Language': raw.quoteLanguage,
        'Valid Until': raw.validUntil || null,
      },
      jobs: prepared.jobs,
    };
  },
  schedule: (jobs, id) => scheduleQuotationImageJobsAfterWrite(jobs, id, quotationImageRuntime),
});

app.get('/quotes', requireAdmin, async (req: Request, res: Response) => {
  try {
    const filterStatus = (req.query.status as string) || 'all';
    const search = ((req.query.search as string) || '').toLowerCase().trim();

    const allRecords = await tableQuotes
      .select({ sort: [{ field: 'Created At', direction: 'desc' }] })
      .firstPage();

    let records = allRecords;

    // Filter by status tab
    if (filterStatus !== 'all') {
      const statusMap: Record<string, string[]> = {
        draft: ['Draft'],
        ready: ['Ready to Convert'],
        paid: ['Mark as Paid'],
      };
      const allowed = statusMap[filterStatus] || [];
      records = records.filter(r => allowed.includes(r.fields['Status'] as string));
    }

    // Search filter
    if (search) {
      const normalizedSearchPhone = normalizePhone(search);
      records = records.filter(r => {
        const qn = ((r.fields['Quote Number'] as string) || '').toLowerCase();
        const customerName = ((r.fields['Customer Name'] as string) || '').toLowerCase();
        const customerEmail = ((r.fields['Customer Email'] as string) || '').toLowerCase();
        const customerPhone = (r.fields['Customer Phone'] as string) || '';
        const contactName = ((r.fields['Contact Name'] as string) || '').toLowerCase();
        const quotePhone = (r.fields['Phone'] as string) || '';

        const textMatch = [qn, customerName, customerEmail, contactName, customerPhone.toLowerCase(), quotePhone.toLowerCase()]
          .some(value => value.includes(search));

        const phoneMatch = normalizedSearchPhone.length >= 4
          && [customerPhone, quotePhone]
            .map(normalizePhone)
            .some(value => value.includes(normalizedSearchPhone));

        return textMatch || phoneMatch;
      });
    }

    const tabs = [
      { key: 'all', label: 'All' },
      { key: 'draft', label: 'Draft' },
      { key: 'ready', label: 'Ready' },
      { key: 'paid', label: '待收款' },
    ];

    const tabsHtml = tabs.map(t => {
      const isActive = filterStatus === t.key;
      const url = `/quotes?status=${t.key}${search ? `&search=${encodeURIComponent(search)}` : ''}`;
      return `<a href="${url}" class="filter-tab${isActive ? ' active' : ''}">${t.label}</a>`;
    }).join('');

    // Pre-fetch receipt tokens from Order_2026 for quotes that have been converted
    const receiptStateMap: Record<string, { issued: boolean; token?: string }> = {};
    const convertedRecords = records.filter(r => r.fields['Order Ref']);
    if (convertedRecords.length > 0) {
      for (const cr of convertedRecords) {
        const orderRecordId = cr.fields['Order Ref'] as string;
        if (orderRecordId) {
          try {
            const orderRecord = await tableOrders.find(orderRecordId);
            if (orderRecord && hasIssuedReceipt(orderRecord.fields)) {
              const receiptToken = String(orderRecord.fields['Receipt Public Token'] || '').trim();
              receiptStateMap[cr.id] = {
                issued: true,
                ...(receiptToken ? { token: receiptToken } : {}),
              };
            }
          } catch { /* order not found, skip */ }
        }
      }
    }

    const cardsHtml = records.length === 0
      ? '<div style="text-align:center;padding:40px;color:#9ca3af;">No quotes found.</div>'
      : records.map(r => {
          const f = r.fields;
          const token = f['Public Token'] as string;
          const status = (f['Status'] as string) || 'Draft';
          const qNum = escapeHtml(f['Quote Number'] as string);
          const qDate = escapeHtml(f['Quote Date'] as string);
          const customerName = escapeHtml((f['Customer Name'] as string) || (f['Contact Name'] as string) || 'N/A');
          const phone = escapeHtml((f['Customer Phone'] as string) || (f['Phone'] as string) || '');
          const total = f['Total'] ? `$${f['Total']}` : '-';
          const invoiceToken = f['Invoice Public Token'] as string | undefined;
          const receiptState = receiptStateMap[r.id];
          const receiptToken = receiptState?.token;
          const receiptIssued = Boolean(receiptState?.issued);
          const quoteItems = parseQuoteItems(f['Quote Items JSON']);
          const hasOptionalAddons = quoteItems.some(item => storedOptionalAddons(item).length > 0);
          const canCreateRevision = hasOptionalAddons && !f['Order Ref'] && !f['Converted Order No'];

          // Build action buttons — ALL always shown
          const customerInfoLink = `${PUBLIC_BASE_URL}${publicCustomerInfoPath(token)}`;
          let actions = '';

          // 1. View Quote
          actions += `<a href="${publicQuotePath(token)}" class="btn btn-outline btn-sm" target="_blank">View Quote</a>`;
          if (isEditableDraft(f)) {
            actions += ` <a href="/admin/quote/${encodeURIComponent(r.id)}/edit" class="btn btn-primary btn-sm">修改報價</a>`;
          }

          if (canCreateRevision) {
            actions += ` <a href="/admin/quote/${encodeURIComponent(r.id)}/revise" class="btn btn-outline btn-sm">加入配件並建立修訂報價</a>`;
          }

          // 2. Copy Customer Info Link
          actions += ` <button type="button" class="btn btn-secondary btn-sm" onclick="copyLink('${customerInfoLink}', this)">Copy Customer Info Form Link</button>`;

          // 3. Convert to Invoice (always shown)
          actions += `
            <form method="POST" action="/admin/quote/${token}/convert" style="display:inline;" onsubmit="return confirm('Convert this quote to Invoice?')">
              <button type="submit" class="btn btn-primary btn-sm">Convert to Invoice</button>
            </form>`;

          // 4. View Invoice (only if token exists)
          if (invoiceToken) {
            actions += ` <a href="${publicInvoicePath(invoiceToken)}" class="btn btn-success btn-sm" target="_blank">View Invoice</a>`;
          }

          // 5. Receipt creation is the single full-settlement operation.  Once
          // a Receipt exists, no payment amount field or duplicate paid action
          // is rendered.
          if (invoiceToken && !receiptIssued) {
            const paymentRequestId = `recv_${crypto.randomBytes(16).toString('hex')}`;
            actions += `
              <form method="POST" action="/admin/invoice/${invoiceToken}/mark-paid" class="receipt-create-form" onsubmit="return confirm('建立收據並確認已全數收款？系統會以Invoice總額一次過記錄實收，毋須再輸入金額。')">
                <input type="hidden" name="csrf" value="${getOwnerFormToken()}">
                <input type="hidden" name="payment_request_id" value="${paymentRequestId}">
                <label class="receipt-payment-method"><span>付款方法</span><select name="payment_method" required>
                  <option value="" selected disabled>請選擇</option>
                  ${RECEIPT_PAYMENT_METHODS.map(method => `<option value="${escapeHtml(method)}">${escapeHtml(method)}</option>`).join('')}
                </select></label>
                <button type="submit" class="btn btn-primary btn-sm">建立收據＝確認全數收款</button>
              </form>`;
          }

          // 6. Existing Receipt is read-only from this dashboard.
          if (receiptIssued) {
            actions += ' <span class="badge badge-paid">已付款</span>';
            if (receiptToken) {
              actions += ` <a href="${publicReceiptPath(receiptToken)}" class="btn btn-success btn-sm" target="_blank">View Receipt</a>`;
            }
          }

          return `
            <div class="quote-card">
              <div class="quote-card-header">
                <div>
                  <div class="quote-card-title">${qNum} <span class="badge ${statusBadgeClass(receiptIssued ? 'Paid' : status)}">${receiptIssued ? '已付款' : escapeHtml(status)}</span></div>
                  <div class="quote-card-meta">${qDate}${phone ? ` · ${phone}` : ''}</div>
                </div>
                <div style="text-align:right;">
                  <div style="font-size:18px;font-weight:700;color:#d8833b;">${total}</div>
                  <div style="font-size:13px;color:#6b7280;">${customerName}</div>
                </div>
              </div>
              <div class="quote-card-actions">${actions}</div>
            </div>`;
        }).join('');

    const content = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
        <h2 style="font-size:22px;font-weight:700;">Quote Dashboard</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
          <a href="/admin/dashboard" class="btn btn-outline">老闆 Dashboard</a>
          <a href="/inquiry/create" class="btn btn-outline">+ 新增查詢</a>
          <a href="/quote/create" class="btn btn-primary">+ New Quote</a>
          ${adminLogoutForm()}
        </div>
      </div>

      <form method="GET" action="/quotes" style="margin-bottom:12px;">
        <div class="filter-bar">
          <input type="text" name="search" placeholder="Search quote no. / customer / phone..." value="${escapeHtml(search)}">
          <input type="hidden" name="status" value="${escapeHtml(filterStatus)}">
          <button type="submit" class="btn btn-secondary">Search</button>
          ${search ? `<a href="/quotes?status=${escapeHtml(filterStatus)}" class="btn btn-outline">Clear</a>` : ''}
        </div>
      </form>

      <div class="filter-tabs" style="margin-bottom:16px;">${tabsHtml}</div>

      <div class="dash-grid">${cardsHtml}</div>
      ${QUOTATION_IMAGE_BROWSER_WORKER_PATH
        ? `<iframe src="${QUOTATION_IMAGE_BROWSER_WORKER_PATH}" title="3D quotation image worker" style="position:absolute;width:1px;height:1px;border:0;left:-9999px" aria-hidden="true"></iframe>`
        : ''}
    `;

    const extraHead = `<script>
      function copyLink(url, btn) {
        navigator.clipboard.writeText(url).then(() => {
          const orig = btn.textContent;
          btn.textContent = 'Copied!';
          btn.style.background = '#10b981';
          setTimeout(() => { btn.textContent = orig; btn.style.background = ''; }, 2000);
        }).catch(() => {
          prompt('Copy this link:', url);
        });
      }
    </script>`;
    res.send(renderPage('Quote Dashboard', content, extraHead));
  } catch (error: any) {
    console.error(error);
    res.status(500).send(renderPage('Error', `<div class="alert alert-danger">Error loading dashboard: ${escapeHtml(error.message)}</div>`));
  }
});

// Owner-only one-click revision flow. It clones the original Quote, applies
// only the selected optional add-ons, and sends the result through the same
// authoritative Create Quote calculator. The original Quote is never changed.
app.get('/admin/quote/:recordId/revise', requireAdmin, async (req: Request, res: Response) => {
  try {
    const recordId = String(req.params.recordId || '').trim();
    if (!/^rec[A-Za-z0-9]{14}$/.test(recordId)) {
      return res.status(400).send(renderPage('Invalid Quote', '<div class="alert alert-danger">Invalid Quote reference.</div>'));
    }
    const record = await tableQuotes.find(recordId);
    const fields = record.fields;
    if (fields['Order Ref'] || fields['Converted Order No']) {
      return res.status(409).send(renderPage('Quote already converted', '<div class="alert alert-danger">呢張Quote已經轉成Invoice／Order，唔可以用完整修訂報價覆蓋。請另開加購單。</div>'));
    }
    const items = parseQuoteItems(fields['Quote Items JSON']);
    const available = items.flatMap((item: any, itemIndex: number) => (
      storedOptionalAddons(item).map((addon, addonIndex) => ({
        itemIndex,
        addonIndex,
        itemLabel: `${itemIndex + 1}. ${String(item.itemType || 'Item')}`,
        quantity: Math.max(1, Number(item.qty) || 1),
        ...addon,
      }))
    ));
    if (available.length === 0) {
      return res.status(409).send(renderPage('No optional add-ons', '<div class="alert alert-info">呢張Quote冇已顯示嘅可加購配件。</div>'));
    }

    const quoteNumber = String(fields['Quote Number'] || '').trim();
    const isEnglish = String(fields['Quote Language'] || '') === 'English';
    const revisionNote = isEnglish
      ? `This quotation is a revised version of ${quoteNumber}.`
      : `此報價為 ${quoteNumber} 的修訂版本。`;
    const baseNotes = String(fields['Notes'] || '');
    const customerRecordId = getLinkedRecordId(fields['Customer']) || '';
    const payload = {
      customerRecordId,
      customerSource: customerRecordId ? 'customers' : '',
      legacyCustomerRecordId: '',
      contactName: String(fields['Contact Name'] || fields['Customer Name'] || ''),
      phone: String(fields['Phone'] || fields['Customer Phone'] || ''),
      contactMethod: String(fields['Contact Method'] || 'WhatsApp'),
      contactHandle: String(fields['Contact Handle / Reference'] || ''),
      quoteLanguage: isEnglish ? 'English' : '中文',
      quoteSourceChannel: String(fields['Quote Source / Channel'] || ''),
      campaignSourceDetail: String(fields['Campaign / Source Detail'] || ''),
      campaignSourceDetailWasManual: false,
      inquiryRecordId: getLinkedRecordId(fields['Inquiry']) || '',
      performanceMonthRecordId: getLinkedRecordId(fields['Performance Month']) || '',
      promotionType: String(fields['Promotion / Offer Type'] || ''),
      discountType: String(fields['Discount Type'] || '無折扣'),
      discountMultiplier: Number(fields['Discount Multiplier'] || 0) || '',
      discountAmountHkd: Number(fields['Discount Amount HKD'] || 0),
      deliveryChargeMode: String(fields['Delivery Charge Mode'] || '已包本地送貨'),
      deliveryOfferReason: String(fields['Delivery Offer Reason'] || ''),
      validUntil: getHongKongDateAfterDays(7),
      notes: [baseNotes, revisionNote].filter(Boolean).join('\n\n'),
      terms: String(fields['Terms and Conditions'] || DEFAULT_TERMS),
      items: items.map((item: any) => ({
        ...item,
        optionalAddonSelections: storedOptionalAddons(item).map(addon => addon.name),
      })),
    };
    const payloadJson = JSON.stringify(payload).replace(/</g, '\\u003c');
    const rows = available.map(entry => `
      <label class="revision-addon-row">
        <input type="checkbox" class="revision-addon" data-item-index="${entry.itemIndex}" data-addon-index="${entry.addonIndex}" data-name="${escapeHtml(entry.name)}" data-amount="${entry.amountHkd}" data-quantity="${entry.quantity}">
        <span><strong>${escapeHtml(entry.itemLabel)}</strong><br>${escapeHtml(entry.label)} <b>+HK$${entry.amountHkd.toFixed(2)}</b>${entry.quantity > 1 ? ` × ${entry.quantity}件` : ''}</span>
      </label>`).join('');
    const originalSubtotal = Number(fields['Sub Total'] || 0);
    const originalTotal = Number(fields['Total'] || 0);
    const discountType = String(fields['Discount Type'] || '無折扣');
    const discountMultiplier = Number(fields['Discount Multiplier'] || 0);
    const discountAmount = Number(fields['Discount Amount HKD'] || 0);

    const content = `<div class="doc-card"><div class="doc-body">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;">
        <div><h2 style="margin:0;">加入配件並建立修訂報價</h2><div style="color:#6b7280;margin-top:4px;">原報價：${escapeHtml(quoteNumber)}</div></div>
        <a href="/quotes" class="btn btn-outline">返回</a>
      </div>
      <div class="alert alert-info">只會建立一張新Quote；原本Quote、Invoice及Order完全不會改動。</div>
      <form id="revisionForm">
        <div class="revision-addon-list">${rows}</div>
        <div class="form-group" style="margin-top:16px;max-width:260px;"><label>新Quote有效期</label><input type="date" id="revisionValidUntil" value="${getHongKongDateAfterDays(7)}" required></div>
        <div class="offer-preview" style="margin-top:16px;">
          <div class="line"><span>原本總額</span><span>HK$${originalTotal.toFixed(2)}</span></div>
          <div class="line"><span>已選加購（按Item QTY）</span><span id="revisionAddonTotal">HK$0.00</span></div>
          <div class="line final"><span>新報價預計總額</span><span id="revisionNewTotal">HK$${originalTotal.toFixed(2)}</span></div>
        </div>
        <div style="text-align:right;margin-top:18px;"><button type="submit" class="btn btn-primary">確認建立修訂報價</button></div>
      </form>
    </div></div>`;
    const extraHead = `<style>
      .revision-addon-list{display:grid;gap:8px}.revision-addon-row{display:flex;gap:10px;align-items:flex-start;padding:11px 12px;border:1px solid #dbeafe;border-radius:7px;background:#f8fbff;cursor:pointer}.revision-addon-row input{margin-top:4px}.revision-addon-row b{color:#b45309}
    </style><script>
      var revisionPayload=${payloadJson};
      var originalSubtotal=${JSON.stringify(originalSubtotal)};
      var originalTotal=${JSON.stringify(originalTotal)};
      var discountType=${JSON.stringify(discountType)};
      var discountMultiplier=${JSON.stringify(discountMultiplier)};
      var discountAmount=${JSON.stringify(discountAmount)};
      function selectedRevisionAddons(){return Array.from(document.querySelectorAll('.revision-addon:checked'));}
      function updateRevisionPreview(){
        var addonTotal=selectedRevisionAddons().reduce(function(sum,input){return sum+(Number(input.dataset.amount)||0)*(Number(input.dataset.quantity)||1);},0);
        var subtotal=originalSubtotal+addonTotal;
        var discount=0;
        if(discountType==='百分比折扣'&&discountMultiplier>0){discount=subtotal*(1-discountMultiplier);}
        if(discountType==='指定金額扣減'&&discountAmount>0){discount=Math.min(discountAmount,subtotal);}
        document.getElementById('revisionAddonTotal').textContent='HK$'+addonTotal.toFixed(2);
        document.getElementById('revisionNewTotal').textContent='HK$'+Math.ceil(Math.max(0,subtotal-discount)).toFixed(2);
      }
      document.addEventListener('DOMContentLoaded',function(){
        document.querySelectorAll('.revision-addon').forEach(function(input){input.addEventListener('change',updateRevisionPreview);});
        document.getElementById('revisionForm').addEventListener('submit',function(event){
          event.preventDefault();
          var selected=selectedRevisionAddons();
          if(!selected.length){alert('請最少選擇一項客人確認加購嘅配件。');return;}
          var payload=JSON.parse(JSON.stringify(revisionPayload));
          payload.validUntil=document.getElementById('revisionValidUntil').value;
          selected.forEach(function(input){
            var item=payload.items[Number(input.dataset.itemIndex)];
            var name=String(input.dataset.name||'');
            item.accessoryQty=item.accessoryQty||{};
            item.accessoryQty[name]=(Number(item.accessoryQty[name])||0)+1;
          });
          payload.items.forEach(function(item){
            var selectedNames=selected.filter(function(input){return Number(input.dataset.itemIndex)===payload.items.indexOf(item);}).map(function(input){return String(input.dataset.name||'');});
            item.optionalAddonSelections=(item.optionalAddonSelections||[]).filter(function(name){return selectedNames.indexOf(name)===-1;});
          });
          fetch('/quote/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
            .then(function(response){return response.text();})
            .then(function(html){document.open();document.write(html);document.close();})
            .catch(function(error){alert('Error: '+error.message);});
        });
        updateRevisionPreview();
      });
    </script>`;
    return res.send(renderPage(`修訂報價 ${quoteNumber}`, content, extraHead));
  } catch (error: any) {
    logSafeError('Quote revision preparation failed.', error);
    return res.status(500).send(renderPage('Unable to revise Quote', '<div class="alert alert-danger">暫時未能建立修訂報價。</div>'));
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: GET /quote/create
// ═══════════════════════════════════════════════════════════════════════════
const renderQuoteForm = async (req: Request, res: Response, editingRecord?: { id: string; fields: Record<string, any> }): Promise<void> => {
  let inquiryOptions = '<option value="">不連結查詢</option>';
  let performanceMonthOptions = '<option value="">不連結月份</option>';
  let campaignOptions = '<option value="">請選擇 Campaign / Ads</option>';
  const selectedInquiryRecordId = String(req.query.inquiry || '').trim();

  const [promotionTypeOptions, deliveryOfferReasonOptions] = await Promise.all([
    getSharedSelectOptions(
      'Promotion / Offer Type',
      ['首次落單優惠', '舊客戶優惠'],
      ['首次落單優惠', '舊客戶優惠'],
    ),
    getSharedSelectOptions(
      'Delivery Offer Reason',
      ['首次落單優惠', '加碼優惠'],
      ['首次落單優惠', '加碼優惠'],
    ),
  ]);

  const promotionTypeOptionTags = renderSelectOptionTags(promotionTypeOptions);
  const deliveryOfferReasonOptionTags = renderSelectOptionTags(deliveryOfferReasonOptions);
  try {
    const inquiryRecords = await tableInquiries.select({ maxRecords: 100, sort: [{ field: 'Inquiry Date', direction: 'desc' }] }).all();
    inquiryOptions += inquiryRecords.map((record) => {
      const f = record.fields;
      const label = String(f['Inquiry Ref'] || f['Inquiry No'] || f['Customer Name'] || f['Phone'] || record.id);
      const inquiryDate = String(f['Inquiry Date'] || '').slice(0, 10);
      const channel = f['Channel'] ? ` · ${String(f['Channel'])}` : '';
      const relatedQuoteNumbers = Array.isArray(f['Related Quote Numbers'])
        ? f['Related Quote Numbers'].map(value => String(value).trim()).filter(Boolean)
        : [];
      const quoteHistory = relatedQuoteNumbers.length ? ` · 已有 Quote: ${relatedQuoteNumbers.join('、')}` : '';
      const linkedMonthId = getLinkedRecordId(f['Monthly Performance']) || '';
      return `<option value="${record.id}"${record.id === selectedInquiryRecordId ? ' selected' : ''} data-name="${escapeHtml(String(f['Customer Name'] || ''))}" data-phone="${escapeHtml(String(f['Phone'] || ''))}" data-channel="${escapeHtml(String(f['Channel'] || ''))}" data-campaign="${escapeHtml(String(f['Campaign / Source Detail'] || ''))}" data-month="${escapeHtml(linkedMonthId)}">${escapeHtml((inquiryDate ? inquiryDate + ' · ' : '') + label + channel + quoteHistory)}</option>`;
    }).join('');
  } catch (error) {
    console.warn('Unable to load Inquiries for Create Quote:', error);
  }
  try {
    const performanceRecords = await tableMonthlyPerformance.select({ maxRecords: 60 }).all();
    performanceMonthOptions += performanceRecords.map((record) => {
      const f = record.fields;
      const label = String(f['Month'] || record.id);
      return `<option value="${record.id}">${escapeHtml(label)}</option>`;
    }).join('');
  } catch (error) {
    console.warn('Unable to load Monthly Performance for Create Quote:', error);
  }
  try {
    const campaignRecords = await tableCampaigns.select({
      fields: ['Campaign Name', 'Channel', 'Status'],
      sort: [{ field: 'Campaign Name', direction: 'asc' }],
      maxRecords: 200,
    }).all();
    campaignOptions += campaignRecords
      .filter(record => !['inactive', 'paused', 'ended', 'archive', 'archived'].includes(String(record.fields['Status'] || '').trim().toLowerCase()))
      .map(record => {
        const name = String(record.fields['Campaign Name'] || '').trim();
        const channel = String(record.fields['Channel'] || '').trim();
        if (!name) return '';
        return `<option value="${escapeHtml(name)}" data-channel="${escapeHtml(channel)}">${escapeHtml(name)}${channel ? ` · ${escapeHtml(channel)}` : ''}</option>`;
      })
      .join('');
    campaignOptions += '<option value="__manual__">其他／手動輸入</option>';
  } catch (error) {
    console.warn('Unable to load Campaigns for Create Quote:', error);
    campaignOptions += '<option value="__manual__">手動輸入 Campaign / Ads</option>';
  }

  const freightEstimatorModelJson = JSON.stringify(FREIGHT_ESTIMATOR_MODEL).replace(/</g, '\\u003c');
  const f = editingRecord?.fields;
  const editorScript = f && editingRecord ? quoteEditorFormScript({
    path: `/admin/quote/${editingRecord.id}/edit`, snapshot: quoteEditSnapshot(f), csrf: getOwnerFormToken(),
    fields: {
      contactName: f['Contact Name'] || f['Customer Name'] || '', phone: f.Phone || f['Customer Phone'] || '',
      contactMethod: f['Contact Method'] || 'WhatsApp', contactHandle: f['Contact Handle / Reference'] || '',
      quoteLanguage: f['Quote Language'] || '中文', channel: f['Quote Source / Channel'] || '',
      campaign: f['Campaign / Source Detail'] || '', inquiry: getLinkedRecordId(f.Inquiry) || '',
      month: getLinkedRecordId(f['Performance Month']) || '', promotionType: f['Promotion / Offer Type'] || '',
      discountType: f['Discount Type'] || '無折扣', discountMultiplier: f['Discount Multiplier'] ?? '',
      discountAmountHkd: f['Discount Amount HKD'] || 0, deliveryChargeMode: f['Delivery Charge Mode'] || '已包本地送貨',
      deliveryOfferReason: f['Delivery Offer Reason'] || '', validUntil: f['Valid Until'] || '',
      notes: f.Notes || '', terms: f['Terms and Conditions'] || '',
    },
    items: parseQuoteItems(f['Quote Items JSON']).map(item => {
      const keys = ['itemType', 'forWhat', 'description', 'dimensionBasis', 'interL', 'interD', 'interH', 'outerL', 'outerD', 'outerH', 'noOfLevels', 'levelHeights', 'qty', 'freight', 'hongKongDelivery', 'profit', 'amount'];
      const saved = Object.fromEntries(keys.map(key => [key, item[key] ?? '']));
      saved.hongKongDelivery = item.hongKongDelivery ?? item.deliveryCostReserve ?? 0;
      const reference = item.itemType === 'Display box 展示盒' && item.dimensionBasis === OUTER_DIMENSION_BASIS ? calculatedItemFromStored(item, {}) : null;
      const savedPricing = Object.fromEntries([...keys, 'accessories', 'accessoryQty', 'customAccessories'].filter(key => !['description', 'forWhat', 'freight', 'hongKongDelivery', 'profit', 'amount'].includes(key) && item[key] !== undefined).map(key => [key, item[key]]));
      savedPricing.optionalAddonSelections = storedOptionalAddons(item).map(addon => addon.name);
      return { ...saved, savedPricing, accessoryQty: accessoryMapFromStoredItem(item), customAccessories: item.customAccessories || [],
        optionalAddons: storedOptionalAddons(item), outerIncrements: Object.fromEntries(['L', 'D', 'H'].map(axis => [axis, reference ? Number((reference as any)[`outer${axis}`]) - Number((reference as any)[`inter${axis}`]) : 0])) };
    }),
  }) : '';
  const content = `
    <div class="doc-card">
      ${docHeader(editingRecord ? '修改報價' : '建立報價單', editingRecord ? 'Edit Quote' : 'Create Quote')}
      <div class="doc-body">
        ${f ? `<div class="alert alert-info"><strong>${escapeHtml(String(f['Quote Number'] || ''))}</strong> · 可修改現有項目嘅產品類型、配件、尺寸、層數、數量、內容及優惠，先預覽再儲存。中國運費、香港運費及利潤保留原數。</div>` : ''}
        <form id="quoteForm">

          <div class="section">
            <div class="section-title">報價單語言 / Quote Language</div>
            <div class="form-row form-row-2">
              <div class="form-group">
                <label>Share View 顯示語言</label>
                <select name="quoteLanguage" id="quoteLanguage">
                  <option value="中文">中文</option>
                  <option value="English">English</option>
                </select>
              </div>
              <div class="form-group" style="display:flex;align-items:flex-end;color:#6b7280;font-size:12px;">
                只影響客人 Share View 顯示；Create Quote 內部介面維持原本格式。
              </div>
            </div>
          </div>

          <div class="section">
            <div class="section-title">查詢來源 / Monthly Review</div>
            <div class="form-row form-row-2">
              <div class="form-group">
                <label>Quote Source / Channel</label>
                <select name="quoteSourceChannel" id="quoteSourceChannel">
                  <option value="">請選擇</option>
                  <option value="Website">Website</option>
                  <option value="WhatsApp Direct">WhatsApp Direct</option>
                  <option value="Meta Ads">Meta Ads</option>
                  <option value="Facebook Organic">Facebook Organic</option>
                  <option value="Instagram Organic">Instagram Organic</option>
                  <option value="Carousell">Carousell</option>
                  <option value="KOL">KOL</option>
                  <option value="Google Search">Google Search</option>
                  <option value="Google Organic">Google Organic</option>
                  <option value="Referral">Referral</option>
                  <option value="Returning Customer">Returning Customer</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div class="form-group">
                <label>Campaign / Source Detail</label>
                <select name="campaignSourceDetail" id="campaignSourceDetail" onchange="handleCampaignChange()">
                  ${campaignOptions}
                </select>
                <input type="text" id="campaignSourceDetailManual" placeholder="手動輸入 Campaign / Ads 名稱" style="display:none;margin-top:8px;">
              </div>
            </div>
            <div class="form-row form-row-2">
              <div class="form-group">
                <label>Inquiry</label>
                <select name="inquiryRecordId" id="inquiryRecordId" onchange="handleInquiryChange()">
                  ${inquiryOptions}
                </select>
              </div>
              <div class="form-group">
                <label>Performance Month</label>
                <select name="performanceMonthRecordId" id="performanceMonthRecordId">
                  ${performanceMonthOptions}
                </select>
              </div>
            </div>
            <div style="font-size:12px;color:#6b7280;margin-top:6px;">用於每月檢討：來源會跟 Quote 一齊保存，Convert to Invoice 時會帶去 Order_2026。</div>
            ${attributionRuntime ? `${attributionOwnerTransferScript}<div class="form-group"><label>Attribution code（內部選填）</label><input id="attributionCode" maxlength="200"><input type="hidden" id="attributionTransferredInquiryId"></div>` : ''}
          </div>

          <div class="section">
            <div class="section-title">Existing Customer 客戶搜尋</div>
            <input type="hidden" name="customerRecordId" id="customerRecordId">
            <input type="hidden" name="customerSource" id="customerSource">
            <input type="hidden" name="legacyCustomerRecordId" id="legacyCustomerRecordId">
            <div class="form-row form-row-2">
              <div class="form-group">
                <label>Search Customer ID / Name / Phone / Email</label>
                <input type="text" id="customerSearchInput" placeholder="例如：L0759 / 91945953 / +852 9194 5953 / 客人名">
              </div>
              <div class="form-group" style="display:flex;align-items:flex-end;gap:8px;">
                <button type="button" class="btn btn-secondary" onclick="searchExistingCustomers()">Search Customer</button>
                <button type="button" class="btn btn-outline" onclick="clearSelectedCustomer()">Clear</button>
              </div>
            </div>
            <div id="customerSearchResults" style="display:none;border:1px solid #e5e7eb;border-radius:6px;background:#fff;margin-top:8px;overflow:hidden;"></div>
            <div id="selectedCustomerBox" style="display:none;margin-top:10px;padding:10px 12px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:6px;font-size:13px;color:#065f46;"></div>
            <div style="font-size:12px;color:#6b7280;margin-top:6px;">可搜尋正式 Customers 或 Customers (Active) 舊客資料；如選擇 Legacy 舊客，建立 Quote 時會自動啟用到正式 Customers。</div>
          </div>

          <div class="section">
            <div class="section-title">Contact Information</div>
            <div class="form-row form-row-2">
              <div class="form-group">
                <label>Contact Name *</label>
                <input type="text" name="contactName" required>
              </div>
              <div class="form-group">
                <label>Phone *</label>
                <input type="text" name="phone" required>
              </div>
            </div>
            <div class="form-row form-row-2">
              <div class="form-group">
                <label>Contact Method</label>
                <select name="contactMethod">
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="IG">IG</option>
                  <option value="Facebook">Facebook</option>
                  <option value="網頁搜尋">網頁搜尋</option>
                </select>
              </div>
              <div class="form-group">
                <label>Contact Handle / Reference</label>
                <input type="text" name="contactHandle">
              </div>
            </div>
          </div>

          <div class="section">
            <div class="section-title">Items</div>
            <div style="overflow-x:auto;">
              <table class="items-input-table" id="itemsTable">
                <thead>
                  <tr>
                    <th>Item Type</th>
                    <th>For What</th>
                    <th>Inter L</th>
                    <th>Inter D</th>
                    <th>Inter H</th>
                    <th>Outer L</th>
                    <th>Outer D</th>
                    <th>Outer H</th>
                    <th>Levels</th>
                    <th>Level Heights</th>
                    <th>Accessories</th>
                    <th>Description</th>
                    <th>QTY</th>
                    <th>內地運費 ($)</th>
                    <th>香港運費總數 ($)</th>
                    <th>利潤 ($)</th>
                    <th>Amount ($)</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody id="itemsBody">
                  <tr>
                    <td style="min-width:178px;">
                      <select class="f-type"><option value="Display box 展示盒">Display box 展示盒</option><option value="Display Case 疊高展示櫃">Display Case 疊高展示櫃</option><option value="階梯">階梯</option><option value="單塊燈板">單塊燈板</option><option value="單塊板件">單塊板件</option></select>
                      <div class="f-stair-note" style="display:none;margin-top:6px;padding:6px 7px;border-radius:5px;background:#eff6ff;color:#1d4ed8;font-size:12px;line-height:1.4;">階梯以外尺寸計價：請填右邊 Outer L／D／H 及 Levels（層數）。</div>
                      <div class="f-standalone-note" style="display:none;margin-top:6px;padding:6px 7px;border-radius:5px;background:#eff6ff;color:#1d4ed8;font-size:11px;line-height:1.4;"></div>
                      <div class="f-dimension-basis-wrap" style="display:flex;flex-direction:column;gap:3px;margin-top:7px;padding:6px 7px;border:1px solid #e5e7eb;border-radius:5px;background:#f8fafc;font-size:12px;white-space:nowrap;">
                        <label><input type="radio" class="f-dimension-basis" value="內尺寸為準" checked> 內尺寸為準</label>
                        <label><input type="radio" class="f-dimension-basis" value="外尺寸為準"> 外尺寸為準</label>
                      </div>
                    </td>
                    <td>
                      <input type="text" class="f-for" placeholder="e.g. Shoes">
                      <div class="f-panel-face-wrap" style="display:none;min-width:100px;">
                        <select class="f-panel-face">
                          <option value="">選擇板件</option>
                          <option value="前板">前板</option><option value="背板">背板</option>
                          <option value="左板">左板</option><option value="右板">右板</option>
                          <option value="頂板">頂板</option><option value="底板">底板</option>
                        </select>
                        <div class="f-panel-face-note" style="margin-top:5px;color:#6b7280;font-size:11px;line-height:1.35;">揀板件後自動使用正確尺寸公式</div>
                      </div>
                    </td>
                    <td><input type="number" class="f-il" step="0.1" style="width:60px"></td>
                    <td><input type="number" class="f-id" step="0.1" style="width:60px"></td>
                    <td style="min-width:92px;">
                      <input type="number" class="f-ih" step="0.1" style="width:60px">
                      <div class="f-ih-case-note" style="display:none;font-size:11px;color:#6b7280;line-height:1.35;">由每層內高計算</div>
                    </td>
                    <td><input type="number" class="f-ol" step="0.1" style="width:60px;background:#f9fafb;" readonly></td>
                    <td><input type="number" class="f-od" step="0.1" style="width:60px;background:#f9fafb;" readonly></td>
                    <td><input type="number" class="f-oh" step="0.1" style="width:60px;background:#f9fafb;" readonly></td>
                    <td><input type="number" class="f-lv" min="1" style="width:50px"></td>
                    <td style="min-width:190px;">
                      <input type="hidden" class="f-lh">
                      <div class="f-level-heights-editor" style="font-size:12px;color:#6b7280;">選擇展示櫃及輸入 Levels 後設定</div>
                    </td>
                    <td>
                      <div class="f-stair-no-accessories" style="display:none;font-size:12px;color:#6b7280;">階梯不適用</div>
                      <div class="f-accessories-editor" style="min-width:330px;max-height:360px;overflow-y:auto;border:1px solid #e5e7eb;border-radius:4px;padding:8px;font-size:12px;background:#fff;">
                        <details class="f-accessory-group">
                          <summary>門款／結構</summary>
                          <div class="f-acc-wrap f-accessory-group-body">
                            <label><input type="checkbox" class="f-door-option" value="趟門"> 趟門</label>
                            <label><input type="checkbox" class="f-door-option" value="一體磁吸結構"> 一體磁吸結構</label>
                          </div>
                          <div class="f-structure-summary" style="display:none;margin:0 8px 8px;padding:6px 8px;border-radius:5px;background:#fff7ed;color:#9a3412;font-weight:700;line-height:1.45;"></div>
                        </details>
                        <details class="f-accessory-group f-panel-colour-section" style="display:none;">
                          <summary>頂板／底板</summary>
                          <div class="f-accessory-group-body">
                            <div class="f-top-panel-section" style="display:none;">
                              <div class="f-accessory-subtitle">頂板（一體磁吸結構）</div>
                              <div class="f-acc-wrap">
                                <label><input type="checkbox" class="f-top-panel-option" value="黑頂板"> 黑色頂板</label>
                                <label><input type="checkbox" class="f-top-panel-option" value="透明頂板"> 透明頂板</label>
                              </div>
                            </div>
                            <div class="f-bottom-panel-section">
                              <div class="f-accessory-subtitle">底板</div>
                              <div class="f-acc-wrap">
                                <label><input type="checkbox" class="f-bottom-base-option" value="黑底板"> 黑色底板</label>
                                <label><input type="checkbox" class="f-bottom-base-option" value="透明底板"> 透明底板</label>
                              </div>
                            </div>
                          </div>
                          <div class="f-panel-colour-note" style="margin:0 8px 8px;color:#6b7280;line-height:1.4;"></div>
                        </details>
                        <details class="f-accessory-group">
                          <summary>燈</summary>
                          <div class="f-accessory-group-body">
                            <div class="f-standard-light-section">
                              <div class="f-accessory-subtitle">三圈燈（三圈光／火牛配三腳插）</div>
                              <div class="f-acc-qty-wrap f-accessory-grid">
                                <label>三圈燈｜獨立上燈板</label><input type="number" min="0" class="f-acc-qty f-regular-light-input" data-name="獨立燈板 - 上燈" value="0">
                                <label>三圈燈｜獨立下燈板</label><input type="number" min="0" class="f-acc-qty f-regular-light-input" data-name="獨立燈板 - 下燈" value="0">
                                <label>三圈燈｜獨立上下燈板</label><input type="number" min="0" class="f-acc-qty f-regular-light-input" data-name="獨立燈板 - 上下燈" value="0">
                                <label>三圈上下燈</label><input type="number" min="0" class="f-acc-qty f-regular-light-input" data-name="上下燈" value="0">
                              </div>
                            </div>
                            <div class="f-rgb-light-section">
                              <div class="f-accessory-subtitle" style="color:#7c3aed;">彩燈（多色／USB）</div>
                              <div class="f-acc-qty-wrap f-accessory-grid">
                                <label>彩燈｜上燈板</label><input type="number" min="0" class="f-acc-qty f-regular-light-input" data-name="彩燈｜獨立上燈板" value="0">
                                <label>彩燈｜下燈板</label><input type="number" min="0" class="f-acc-qty f-regular-light-input" data-name="彩燈｜獨立下燈板" value="0">
                                <label>彩燈｜上下燈</label><input type="number" min="0" class="f-acc-qty f-regular-light-input" data-name="彩燈｜上下燈" value="0">
                              </div>
                            </div>
                            <div class="f-integrated-rgb-section" style="display:none;padding:8px;border-radius:5px;background:#f5f3ff;">
                              <label class="f-accessory-subtitle" style="color:#7c3aed;">一體磁吸結構燈款</label>
                              <select class="f-integrated-rgb-select" style="width:100%;">
                                <option value="">無燈</option>
                                <option value="獨立燈板 - 上燈">三圈燈｜上燈</option>
                                <option value="獨立燈板 - 下燈">三圈燈｜下燈</option>
                                <option value="上下燈">三圈燈｜上下燈</option>
                                <option value="彩燈｜獨立上燈板">彩燈｜上燈板</option>
                                <option value="彩燈｜獨立下燈板">彩燈｜下燈板</option>
                                <option value="彩燈｜上下燈">彩燈｜上下燈</option>
                              </select>
                              <div style="margin-top:5px;color:#6b7280;line-height:1.4;">一體磁吸結構沒有獨立燈板。</div>
                            </div>
                            <div class="f-accessory-grid" style="margin-top:8px;"><label>背燈</label><input type="number" min="0" class="f-acc-qty" data-name="背燈" value="0"></div>
                            <div class="f-rgb-meta" style="display:none;margin-top:7px;padding:6px 8px;border-radius:5px;background:#f5f3ff;color:#5b21b6;line-height:1.45;"></div>
                          </div>
                        </details>
                        <details class="f-accessory-group">
                          <summary>背景</summary>
                          <div class="f-acc-qty-wrap f-accessory-grid f-accessory-group-body">
                            <label>左板背景</label><input type="number" min="0" class="f-acc-qty" data-name="左板圖片" value="0">
                            <label>右板背景</label><input type="number" min="0" class="f-acc-qty" data-name="右板圖片" value="0">
                            <label>底板背景</label><input type="number" min="0" class="f-acc-qty" data-name="底板圖片" value="0">
                            <label>頂板背景</label><input type="number" min="0" class="f-acc-qty" data-name="頂板圖片" value="0">
                            <label>背板背景</label><input type="number" min="0" class="f-acc-qty" data-name="背板圖片" value="0">
                          </div>
                        </details>
                        <details class="f-accessory-group">
                          <summary>鏡面</summary>
                          <div class="f-acc-qty-wrap f-accessory-grid f-accessory-group-body">
                            <label>左板鏡面</label><input type="number" min="0" class="f-acc-qty" data-name="左板鏡面" value="0">
                            <label>右板鏡面</label><input type="number" min="0" class="f-acc-qty" data-name="右板鏡面" value="0">
                            <label>底板鏡面</label><input type="number" min="0" class="f-acc-qty" data-name="底板鏡面" value="0">
                            <label>頂板鏡面</label><input type="number" min="0" class="f-acc-qty" data-name="頂板鏡面" value="0">
                            <label>背板鏡面</label><input type="number" min="0" class="f-acc-qty" data-name="背板鏡面" value="0">
                          </div>
                        </details>
                        <details class="f-accessory-group">
                          <summary>刻字</summary>
                          <div class="f-acc-qty-wrap f-accessory-grid f-accessory-group-body">
                          <label>前板白色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="前板白色刻字" value="0" style="width:58px;">
                          <label>背板白色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="背板白色刻字" value="0" style="width:58px;">
                          <label>左板白色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="左板白色刻字" value="0" style="width:58px;">
                          <label>右板白色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="右板白色刻字" value="0" style="width:58px;">
                          <label>底板白色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="底板白色刻字" value="0" style="width:58px;">
                          <label>頂板白色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="頂板白色刻字" value="0" style="width:58px;">
                          <label>前板彩色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="前板彩色刻字" value="0" style="width:58px;">
                          <label>背板彩色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="背板彩色刻字" value="0" style="width:58px;">
                          <label>左板彩色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="左板彩色刻字" value="0" style="width:58px;">
                          <label>右板彩色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="右板彩色刻字" value="0" style="width:58px;">
                          <label>底板彩色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="底板彩色刻字" value="0" style="width:58px;">
                          <label>頂板彩色刻字</label><input type="number" min="0" class="f-acc-qty" data-name="頂板彩色刻字" value="0" style="width:58px;">
                          </div>
                        </details>
                        <details class="f-accessory-group f-custom-accessory-group">
                          <summary>自訂配件</summary>
                          <div class="f-accessory-group-body">
                            <div class="f-custom-accessories-list">
                              <div class="f-custom-accessory-row" style="display:grid;grid-template-columns:minmax(150px,1fr) 105px 34px;gap:6px;align-items:center;">
                                <input type="text" class="f-custom-accessory-name" maxlength="80" placeholder="配件名稱">
                                <input type="number" class="f-custom-accessory-price" min="0" step="0.01" value="0" placeholder="價錢">
                                <button type="button" class="btn btn-danger btn-sm" onclick="removeCustomAccessory(this)" aria-label="刪除自訂配件">✕</button>
                              </div>
                            </div>
                            <button type="button" class="btn btn-outline btn-sm" onclick="addCustomAccessory(this)">+ 加多一項</button>
                            <div style="color:#6b7280;line-height:1.4;">價錢會計入每件產品；不需要加錢請輸入 0。</div>
                          </div>
                        </details>
                        <details class="f-accessory-group f-optional-addons-group">
                          <summary>可加購配件（只顯示價錢）</summary>
                          <div class="f-accessory-group-body">
                            <div class="f-accessory-subtitle">背景</div>
                            <div class="f-optional-addon-grid">
                              <label><input type="checkbox" class="f-optional-addon" value="左板圖片"> 左板背景</label>
                              <label><input type="checkbox" class="f-optional-addon" value="右板圖片"> 右板背景</label>
                              <label><input type="checkbox" class="f-optional-addon" value="底板圖片"> 底板背景</label>
                              <label><input type="checkbox" class="f-optional-addon" value="頂板圖片"> 頂板背景</label>
                              <label><input type="checkbox" class="f-optional-addon" value="背板圖片"> 背板背景</label>
                            </div>
                            <div class="f-accessory-subtitle">鏡面</div>
                            <div class="f-optional-addon-grid">
                              <label><input type="checkbox" class="f-optional-addon" value="左板鏡面"> 左板鏡面</label>
                              <label><input type="checkbox" class="f-optional-addon" value="右板鏡面"> 右板鏡面</label>
                              <label><input type="checkbox" class="f-optional-addon" value="底板鏡面"> 底板鏡面</label>
                              <label><input type="checkbox" class="f-optional-addon" value="頂板鏡面"> 頂板鏡面</label>
                              <label><input type="checkbox" class="f-optional-addon" value="背板鏡面"> 背板鏡面</label>
                            </div>
                            <div class="f-accessory-subtitle">刻字</div>
                            <div class="f-optional-addon-grid">
                              ${['前板','背板','左板','右板','底板','頂板'].flatMap(face => [
                                `<label><input type="checkbox" class="f-optional-addon" value="${face}白色刻字"> ${face}白色刻字</label>`,
                                `<label><input type="checkbox" class="f-optional-addon" value="${face}彩色刻字"> ${face}彩色刻字</label>`,
                              ]).join('')}
                            </div>
                            <div class="f-optional-addon-note">剔選後只會顯示俾客人參考，唔會計入目前總價。</div>
                          </div>
                        </details>
                      </div>
                    </td>
                    <td><input type="text" class="f-desc" placeholder="Remarks"></td>
                    <td><input type="number" class="f-qty amount-input" min="1" value="1" style="width:55px"></td>
                    <td style="min-width:132px;vertical-align:top;"><input type="number" class="f-freight amount-input" step="0.01" style="width:100%;min-width:80px" title="內地運費"><div class="f-freight-estimate freight-estimate-hint" aria-live="polite">輸入尺寸後顯示建議</div></td>
                    <td style="min-width:142px;vertical-align:top;"><input type="number" class="f-hk-delivery amount-input" min="0" step="0.01" style="width:100%;min-width:95px" title="輸入此 Item 的香港本地送貨估算總數"><div class="f-hk-delivery-estimate freight-estimate-hint" aria-live="polite">輸入尺寸後顯示建議</div></td>
                    <td><input type="number" class="f-profit amount-input" step="0.01" style="width:80px"></td>
                    <td><input type="number" class="f-amt amount-input" step="0.01" style="width:90px;background:#f9fafb;" readonly><div class="f-calculation-note" aria-live="polite" style="font-size:12px;color:#b45309;line-height:1.4;margin-top:5px;"></div></td>
                    <td><button type="button" class="btn btn-danger btn-sm" onclick="removeRow(this)">✕</button></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div style="margin-top:10px;">
              <button type="button" class="btn btn-outline btn-sm" onclick="addRow()">+ Add Item</button>
            </div>
          </div>

          <div class="section">
            <div class="section-title">Pricing / 優惠及送貨設定</div>
            <div class="form-row form-row-3">
              <div class="form-group">
                <label>Subtotal ($)</label>
                <input type="number" name="subtotal" id="subtotal" step="0.01" readonly style="background:#f9fafb;">
              </div>
              <div class="form-group">
                <label>使用優惠</label>
                <select name="promotionType" id="promotionType" onchange="applyPromotionPreset(); recalcTotal();">
                  <option value="">不使用優惠</option>
                  ${promotionTypeOptionTags}
                </select>
              </div>
              <div class="form-group">
                <label>Total ($)</label>
                <input type="number" name="total" id="total" step="0.01" readonly style="background:#f9fafb;">
              </div>
            </div>

            <div class="form-row form-row-3">
              <div class="form-group">
                <label>折扣方式</label>
                <select name="discountType" id="discountType" onchange="toggleDiscountInputs(); recalcTotal();">
                  <option value="無折扣">無折扣</option>
                  <option value="百分比折扣">百分比折扣</option>
                  <option value="指定金額扣減">指定金額扣減</option>
                </select>
              </div>
              <div class="form-group" id="discountMultiplierGroup">
                <label>折扣倍率（0.9 = 9折 / 0.85 = 85折）</label>
                <input type="number" name="discountMultiplier" id="discountMultiplier" step="0.01" min="0" max="1" value="" oninput="recalcTotal()">
              </div>
              <div class="form-group" id="discountAmountGroup">
                <label>指定扣減金額 HKD</label>
                <input type="number" name="discountAmountHkd" id="discountAmountHkd" step="1" min="0" value="" oninput="recalcTotal()">
              </div>
            </div>

            <input type="hidden" name="discountReason" id="discountReason" value="">
            <div class="form-row form-row-2">
              <div class="form-group">
                <label>送貨收費方式</label>
                <select name="deliveryChargeMode" id="deliveryChargeMode" onchange="toggleDeliveryInputs(); recalcTotal();">
                  <option value="已包本地送貨">已包本地送貨</option>
                </select>
              </div>
              <div class="form-group" id="deliveryOfferReasonGroup">
                <label>免運費原因</label>
                <select name="deliveryOfferReason" id="deliveryOfferReason" onchange="recalcTotal()">
                  <option value="">不適用</option>
                  ${deliveryOfferReasonOptionTags}
                </select>
              </div>
            </div>

            <div class="offer-preview" id="offerPreview">
              <div class="line"><span>Subtotal</span><span id="previewSubtotal">$0.00</span></div>
              <div class="line" id="previewDiscountRow" style="display:none;"><span id="previewDiscountText">優惠折扣</span><span id="previewDiscountAmount">-$0.00</span></div>
              <div class="line"><span>送貨安排</span><span id="previewDeliveryText">已包本地送貨</span></div>
              <div class="line final"><span>Total</span><span id="previewTotal">$0</span></div>
            </div>
          </div>

          <div class="section">
            <div class="section-title">Additional Info</div>
            <div class="form-row form-row-2">
              <div class="form-group">
                <label>Valid Until</label>
                <input type="date" name="validUntil">
              </div>
              <div class="form-group">
                <label>Notes</label>
                <textarea name="notes" rows="14">${escapeHtml(DEFAULT_QUOTE_NOTES)}</textarea>
              </div>
            </div>
            <div class="form-group">
              <label>Terms and Conditions</label>
              <textarea name="terms" rows="6">${escapeHtml(DEFAULT_TERMS)}</textarea>
            </div>
          </div>

          <div style="text-align:right;">
            <button type="submit" class="btn btn-primary" style="font-size:16px;padding:12px 32px;">${editingRecord ? '重新計價並預覽' : 'Generate Quote'}</button>
          </div>
          ${editingRecord ? `<div class="offer-preview" id="quoteEditResult" style="display:none;margin-top:20px;"><div class="line"><span>原本總額</span><strong id="quoteEditOldTotal"></strong></div><div class="line final"><span>修改後總額</span><strong id="quoteEditNewTotal"></strong></div><p id="quoteEditMessage" role="status"></p><button type="button" id="quoteEditConfirm" class="btn btn-primary" style="display:none;">確認儲存修改</button><a id="quoteEditContinue" class="btn btn-primary" href="/admin/quote/${escapeHtml(editingRecord.id)}/edit" style="display:none;">繼續修改報價</a></div>` : ''}
        </form>
      </div>
    </div>
  `;

  const extraHead = `
  <style>
    .freight-estimate-hint{margin-top:6px;max-width:150px;font-size:11px;line-height:1.4;color:#64748b;white-space:normal}
    .freight-estimate-hint strong{color:#166534;font-size:12px}
    .freight-estimate-hint .freight-warning{display:block;margin-top:3px;color:#b91c1c;font-weight:700}
    .freight-estimate-hint .freight-caution{display:block;margin-top:3px;color:#9a3412;font-weight:700}
    .f-accessory-group{border:1px solid #e5e7eb;border-radius:6px;margin-bottom:6px;background:#fff}
    .f-accessory-group>summary{cursor:pointer;padding:8px 10px;font-weight:700;color:#9a5a20;background:#fffaf5;list-style-position:inside}
    .f-accessory-group[open]>summary{border-bottom:1px solid #f3e8dc}
    .f-accessory-group-body{padding:8px 10px;display:flex;flex-direction:column;gap:5px}
    .f-accessory-group-body label{display:block}
    .f-accessory-subtitle{font-weight:700;color:#d8833b;margin:3px 0 2px}
    .f-accessory-grid{display:grid;grid-template-columns:1fr 58px;gap:5px 7px;align-items:center}
    .f-accessory-grid input[type=number]{width:58px}
    .f-optional-addons-group>summary{color:#2563eb;background:#eff6ff}
    .f-optional-addon-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 8px}
    .f-optional-addon-grid label{display:flex;align-items:center;gap:6px;line-height:1.35}
    .f-optional-addon-grid input[type="checkbox"]{width:auto;min-width:14px;margin:0;flex:0 0 auto}
    .f-optional-addon-note{margin-top:6px;padding:7px 8px;border-radius:5px;background:#fef3c7;color:#92400e;line-height:1.45}
  </style>
  <script>
    ${editorScript}
    var RMB_DIVISOR = 0.85;
    var FREIGHT_ESTIMATOR_MODEL = ${freightEstimatorModelJson};

    function parseNum(val) {
      var n = parseFloat(val);
      return isNaN(n) ? 0 : n;
    }

    function getDims(row) {
      return {
        l: parseNum((row.querySelector('.f-il') || {}).value),
        d: parseNum((row.querySelector('.f-id') || {}).value),
        h: parseNum((row.querySelector('.f-ih') || {}).value)
      };
    }

    function isStandaloneItemType(itemType) {
      return itemType === '單塊燈板' || itemType === '單塊板件';
    }

    function updateStandaloneItemEditor(row) {
      var itemType = String((row.querySelector('.f-type') || {}).value || '');
      var isStair = itemType === '階梯';
      var isLightPanel = itemType === '單塊燈板';
      var isPanel = itemType === '單塊板件';
      var isStandalone = isLightPanel || isPanel;
      var previousItemType = String(row.getAttribute('data-item-type') || '');
      if (previousItemType && previousItemType !== itemType
        && (isStandalone || isStandaloneItemType(previousItemType))) {
        ['.f-il', '.f-id', '.f-ih', '.f-ol', '.f-od', '.f-oh'].forEach(function(selector) {
          var dimensionInput = row.querySelector(selector);
          if (dimensionInput) dimensionInput.value = '';
        });
      }
      row.setAttribute('data-item-type', itemType);
      var textFor = row.querySelector('.f-for');
      var faceWrap = row.querySelector('.f-panel-face-wrap');
      var faceSelect = row.querySelector('.f-panel-face');
      var basisWrap = row.querySelector('.f-dimension-basis-wrap');
      var note = row.querySelector('.f-standalone-note');
      var innerLength = row.querySelector('.f-il');
      var innerDepth = row.querySelector('.f-id');
      var innerHeight = row.querySelector('.f-ih');
      var innerHeightNote = row.querySelector('.f-ih-case-note');
      var outerLength = row.querySelector('.f-ol');
      var outerDepth = row.querySelector('.f-od');
      var outerHeight = row.querySelector('.f-oh');
      var levels = row.querySelector('.f-lv');
      var levelEditor = row.querySelector('.f-level-heights-editor');

      if (textFor) {
        textFor.style.display = isStandalone ? 'none' : '';
        textFor.disabled = isStandalone;
      }
      if (faceWrap) faceWrap.style.display = isPanel ? 'block' : 'none';
      if (faceSelect) faceSelect.disabled = !isPanel;
      if (basisWrap) basisWrap.style.display = isStandalone || isStair ? 'none' : 'flex';
      if (isStair) row.querySelectorAll('.f-dimension-basis').forEach(function(input) {
        input.checked = input.value === '外尺寸為準';
      });
      var stairNote = row.querySelector('.f-stair-note');
      if (stairNote) stairNote.style.display = isStair ? 'block' : 'none';
      if (note) {
        note.style.display = isStandalone ? 'block' : 'none';
        note.textContent = isLightPanel
          ? '外尺寸為準：輸入燈板 Outer L 及 Outer D；自動用現有燈板公式計價。'
          : (isPanel ? '外尺寸為準：輸入原盒 Outer L／D／H，再選前、背、左、右、頂或底板；系統自動揀正確兩邊計價。' : '');
      }
      [innerLength, innerDepth, innerHeight].forEach(function(input) {
        if (!input) return;
        input.style.display = isStandalone || isStair ? 'none' : '';
        input.disabled = isStandalone || isStair;
        if (isStandalone) input.value = '';
      });
      if (innerHeightNote && isStandalone) innerHeightNote.style.display = 'none';
      [outerLength, outerDepth].forEach(function(input) {
        if (!input) return;
        input.style.display = isStandalone ? '' : input.style.display;
      });
      if (outerHeight) outerHeight.style.display = isLightPanel ? 'none' : '';
      if (levels) {
        levels.style.display = isStandalone ? 'none' : '';
        levels.disabled = isStandalone;
        if (isStandalone) levels.value = '';
      }
      if (levelEditor && isStandalone) levelEditor.innerHTML = '單塊報價不適用';
      updateOuterDimensionMode(row);
    }

    function freightRoundOneUp(value) {
      return Math.ceil(Number(value || 0) * 10) / 10;
    }

    function freightRoundTenUp(value) {
      return Math.ceil(Number(value || 0) / 10) * 10;
    }

    function freightSurfaceArea(l, d, h) {
      return (2 * ((l * d) + (l * h) + (d * h))) / 10000;
    }

    function freightLocalDelivery(weightKg) {
      var model = FREIGHT_ESTIMATOR_MODEL;
      if (weightKg <= model.hkBaseWeightKg) return model.hkBaseChargeHkd;
      return model.hkBaseChargeHkd + ((weightKg - model.hkBaseWeightKg) * model.hkAdditionalHkdPerKg);
    }

    function calculateFreightEstimate(row) {
      var itemType = String((row.querySelector('.f-type') || {}).value || '');
      var isDisplayCase = itemType.indexOf('Display Case') !== -1;
      var isDisplayBox = itemType.indexOf('Display box') !== -1;
      if (!isDisplayCase && !isDisplayBox) {
        return { available: false, note: '未有足夠同類重量，請人手確認。' };
      }

      var dims = getDims(row);
      var qty = Math.max(1, parseInt((row.querySelector('.f-qty') || {}).value, 10) || 1);
      if (!(dims.l > 0 && dims.d > 0)) {
        return { available: false, note: '輸入完整尺寸後顯示建議。' };
      }

      var band = isDisplayCase ? FREIGHT_ESTIMATOR_MODEL.displayCase : FREIGHT_ESTIMATOR_MODEL.displayBox;
      var area = 0;
      var basePackageUnits = qty;
      if (isDisplayCase) {
        var levels = Math.max(2, parseInt((row.querySelector('.f-lv') || {}).value, 10) || 2);
        var heights = getLevelHeightsForCalculation(row, levels);
        if (!heights) return { available: false, note: '輸入每層內高後顯示建議。' };
        heights.forEach(function(height) { area += freightSurfaceArea(dims.l, dims.d, height); });
        area *= qty;
        basePackageUnits = heights.length * qty;
      } else {
        if (!(dims.h > 0)) return { available: false, note: '輸入完整尺寸後顯示建議。' };
        area = freightSurfaceArea(dims.l, dims.d, dims.h) * qty;
      }

      var packageUnits = Math.max(basePackageUnits, getEstimatedPackageUnits(row));
      var extraPackageRatio = Math.max(0, (packageUnits - basePackageUnits) / basePackageUnits);
      var accessoryUplift = 1 + Math.min(
        FREIGHT_ESTIMATOR_MODEL.accessoryPackageUpliftCap,
        extraPackageRatio * FREIGHT_ESTIMATOR_MODEL.accessoryPackageUpliftPerExtraUnit
      );
      var minWeight = freightRoundOneUp(area * band.medianKgPerSquareMetre);
      var maxWeight = freightRoundOneUp(area * band.upperKgPerSquareMetre * accessoryUplift);
      var chinaMin = freightRoundTenUp(Math.max(
        FREIGHT_ESTIMATOR_MODEL.chinaMinimumHkd,
        minWeight * FREIGHT_ESTIMATOR_MODEL.chinaMedianHkdPerKg
      ));
      var chinaMax = freightRoundTenUp(Math.max(
        FREIGHT_ESTIMATOR_MODEL.chinaMinimumHkd,
        maxWeight * FREIGHT_ESTIMATOR_MODEL.chinaObservedHighHkdPerKg
      ));
      var chinaRecommended = freightRoundTenUp(Math.max(
        FREIGHT_ESTIMATOR_MODEL.chinaMinimumHkd,
        maxWeight * FREIGHT_ESTIMATOR_MODEL.chinaRecommendedHkdPerKg
      ));
      var hkMin = freightRoundTenUp(freightLocalDelivery(minWeight));
      var hkMax = freightRoundTenUp(freightLocalDelivery(maxWeight));
      return {
        available: true,
        confidence: band.confidence,
        minWeight: minWeight,
        maxWeight: maxWeight,
        chinaMin: chinaMin,
        chinaMax: chinaMax,
        chinaRecommended: chinaRecommended,
        hkMin: hkMin,
        hkMax: hkMax,
        hkRecommended: hkMax
      };
    }

    function freightWarningHtml(input, recommended) {
      var entered = parseNum(input && input.value);
      if (!(entered > 0 && recommended > entered)) return '';
      return '<span class="freight-warning">⚠️ 低過建議 $' + freightRoundTenUp(recommended - entered) + '</span>';
    }

    function updateFreightEstimate(row) {
      var chinaHint = row.querySelector('.f-freight-estimate');
      var hkHint = row.querySelector('.f-hk-delivery-estimate');
      if (!chinaHint || !hkHint) return;
      var estimate = calculateFreightEstimate(row);
      if (!estimate.available) {
        chinaHint.textContent = estimate.note;
        hkHint.textContent = estimate.note;
        return;
      }
      var weightText = estimate.minWeight + '–' + estimate.maxWeight + 'kg';
      var caution = estimate.confidence === 'caution'
        ? '<span class="freight-caution">展示櫃差距較大，已用保守上限</span>'
        : '';
      chinaHint.innerHTML = '建議 <strong>$' + estimate.chinaRecommended + '</strong><br>'
        + '估算 $' + estimate.chinaMin + '–$' + estimate.chinaMax + '｜' + weightText
        + caution
        + freightWarningHtml(row.querySelector('.f-freight'), estimate.chinaRecommended);
      hkHint.innerHTML = '客人建議總收 <strong>$' + estimate.hkRecommended + '</strong><br>'
        + '估算 $' + estimate.hkMin + '–$' + estimate.hkMax + '｜' + weightText
        + freightWarningHtml(row.querySelector('.f-hk-delivery'), estimate.hkRecommended);
    }

    function getSingleAccessories(row) {
      var itemType = ((row.querySelector('.f-type') || {}).value || '');
      if (itemType === '階梯' || isStandaloneItemType(itemType)) return [];
      var acc = [];
      row.querySelectorAll('.f-acc-wrap input[type=checkbox]:checked').forEach(function(cb) {
        acc.push(cb.value);
      });
      return acc;
    }

    function getAccessoryQtyMap(row) {
      var itemType = ((row.querySelector('.f-type') || {}).value || '');
      if (itemType === '階梯' || isStandaloneItemType(itemType)) return {};
      var map = {};
      row.querySelectorAll('.f-acc-qty').forEach(function(input) {
        var name = input.getAttribute('data-name') || '';
        var qty = Math.max(0, parseInt(input.value, 10) || 0);
        if (name && qty > 0) map[name] = qty;
      });
      var integratedRgb = row.querySelector('.f-integrated-rgb-select');
      if (integratedRgb && integratedRgb.value) map[integratedRgb.value] = 1;
      return map;
    }

    function getOptionalAddonSelections(row) {
      var included = getAccessoryQtyMap(row);
      return Array.from(row.querySelectorAll('.f-optional-addon:checked'))
        .map(function(input) { return String(input.value || ''); })
        .filter(function(name) { return name && !(included[name] > 0); });
    }

    function getCustomAccessories(row) {
      return Array.from(row.querySelectorAll('.f-custom-accessory-row')).map(function(entry) {
        var nameInput = entry.querySelector('.f-custom-accessory-name');
        var priceInput = entry.querySelector('.f-custom-accessory-price');
        return {
          name: String((nameInput && nameInput.value) || '').trim(),
          amountHkd: Math.max(0, parseNum((priceInput && priceInput.value) || 0))
        };
      }).filter(function(entry) { return entry.name; });
    }

    function bindCustomAccessoryRow(entry) {
      entry.querySelectorAll('input').forEach(function(input) {
        input.addEventListener('input', recalcSubtotal);
      });
    }

    function addCustomAccessory(button) {
      var group = button.closest('.f-custom-accessory-group');
      var list = group && group.querySelector('.f-custom-accessories-list');
      if (!list || list.querySelectorAll('.f-custom-accessory-row').length >= 10) return;
      var entry = document.createElement('div');
      entry.className = 'f-custom-accessory-row';
      entry.style.cssText = 'display:grid;grid-template-columns:minmax(150px,1fr) 105px 34px;gap:6px;align-items:center;';
      entry.innerHTML = '<input type="text" class="f-custom-accessory-name" maxlength="80" placeholder="配件名稱">'
        + '<input type="number" class="f-custom-accessory-price" min="0" step="0.01" value="0" placeholder="價錢">'
        + '<button type="button" class="btn btn-danger btn-sm" onclick="removeCustomAccessory(this)" aria-label="刪除自訂配件">✕</button>';
      list.appendChild(entry);
      bindCustomAccessoryRow(entry);
      entry.querySelector('.f-custom-accessory-name').focus();
    }

    function removeCustomAccessory(button) {
      var group = button.closest('.f-custom-accessory-group');
      var list = group && group.querySelector('.f-custom-accessories-list');
      var entries = list ? list.querySelectorAll('.f-custom-accessory-row') : [];
      if (entries.length <= 1) {
        var entry = button.closest('.f-custom-accessory-row');
        if (entry) {
          var nameInput = entry.querySelector('.f-custom-accessory-name');
          var priceInput = entry.querySelector('.f-custom-accessory-price');
          if (nameInput) nameInput.value = '';
          if (priceInput) priceInput.value = '0';
        }
      } else {
        button.closest('.f-custom-accessory-row').remove();
      }
      recalcSubtotal();
    }

    function getAccessories(row) {
      var single = getSingleAccessories(row);
      var qtyMap = getAccessoryQtyMap(row);
      Object.keys(qtyMap).forEach(function(name) {
        single.push(name + ' x' + qtyMap[name]);
      });
      return single;
    }

    function levelHeightNumberText(value) {
      var rounded = Math.round(Number(value) * 100) / 100;
      return String(rounded);
    }

    function parseStoredLevelHeights(value) {
      var text = String(value || '').trim();
      if (!text) return [];
      return text.split(/[|｜,，、;；/／\\n]+/).map(function(part) {
        var matches = String(part || '').match(/-?\\d+(?:\\.\\d+)?/g) || [];
        return parseNum(matches[matches.length - 1]);
      }).filter(function(value) { return value > 0; });
    }

    function formatLevelHeights(values) {
      return values.map(function(value, index) {
        return '第' + (index + 1) + '層：' + levelHeightNumberText(value) + ' cm';
      }).join('｜');
    }

    function syncLevelHeights(row) {
      var hidden = row.querySelector('.f-lh');
      var inputs = Array.from(row.querySelectorAll('.f-level-height-input'));
      if (!hidden) return;
      var values = inputs.map(function(input) { return parseNum(input.value); });
      hidden.value = inputs.length > 0 && values.every(function(value) { return value > 0; })
        ? formatLevelHeights(values)
        : '';
      var itemType = ((row.querySelector('.f-type') || {}).value || '');
      var interHInput = row.querySelector('.f-ih');
      if (itemType.indexOf('Display Case') !== -1 && interHInput) {
        // Keep the first layer as a compatibility value for existing records,
        // but never require the user to enter Inter H for a Display Case.
        interHInput.value = values.length > 0 && values[0] > 0
          ? levelHeightNumberText(values[0])
          : '';
      }
    }

    function bindLevelHeightInputs(row) {
      row.querySelectorAll('.f-level-height-input').forEach(function(input) {
        if (input.getAttribute('data-bound') === 'true') return;
        input.setAttribute('data-bound', 'true');
        input.addEventListener('input', function() {
          syncLevelHeights(row);
          recalcSubtotal();
        });
      });
    }

    function updateLevelHeightEditor(row) {
      var itemType = ((row.querySelector('.f-type') || {}).value || '');
      var isDisplayCase = itemType.indexOf('Display Case') !== -1;
      var isStair = itemType === '階梯';
      var levelInput = row.querySelector('.f-lv');
      var enteredLevels = parseInt((levelInput || {}).value, 10);
      var levels = isDisplayCase
        ? Math.max(2, enteredLevels || 2)
        : Math.max(1, enteredLevels || 1);
      if (levelInput) {
        levelInput.min = isDisplayCase ? '2' : '1';
        if (isDisplayCase && (!(enteredLevels >= 2))) levelInput.value = '2';
      }
      var editor = row.querySelector('.f-level-heights-editor');
      var hidden = row.querySelector('.f-lh');
      var interHInput = row.querySelector('.f-ih');
      var interHNote = row.querySelector('.f-ih-case-note');
      if (!editor || !hidden) return;

      if (interHInput) {
        interHInput.style.display = isDisplayCase || isStair ? 'none' : '';
        interHInput.disabled = isDisplayCase || isStair;
      }
      if (interHNote) interHNote.style.display = isDisplayCase ? 'block' : 'none';

      if (!isDisplayCase) {
        editor.innerHTML = isStair ? '階梯不適用' : '只適用於疊高展示櫃';
        hidden.value = '';
        return;
      }

      var existingInputs = Array.from(editor.querySelectorAll('.f-level-height-input'));
      var existingValues = existingInputs.map(function(input) { return parseNum(input.value); });
      var storedValues = parseStoredLevelHeights(hidden.value);

      if (existingInputs.length !== levels) {
        var values = [];
        for (var i = 0; i < levels; i += 1) {
          values.push(existingValues[i] || storedValues[i] || existingValues[0] || storedValues[0] || 0);
        }
        var fields = values.map(function(value, index) {
          return '<label style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">'
            + '<span>第' + (index + 1) + '層</span>'
            + '<input type="number" min="0.1" step="0.1" class="f-level-height-input" value="'
            + (value > 0 ? levelHeightNumberText(value) : '')
            + '" style="width:78px;" placeholder="內高 cm">'
            + '</label>';
        }).join('');
        editor.innerHTML = fields
          + (levels > 1
            ? '<button type="button" class="btn btn-outline btn-sm f-apply-level-height" style="width:100%;margin-top:3px;">用第1層高度套用全部層</button>'
            : '');
        var applyButton = editor.querySelector('.f-apply-level-height');
        if (applyButton) {
          applyButton.addEventListener('click', function() {
            var firstInput = row.querySelector('.f-level-height-input');
            var height = parseNum(firstInput && firstInput.value);
            if (!(height > 0)) {
              alert('請先輸入第1層內高。');
              return;
            }
            row.querySelectorAll('.f-level-height-input').forEach(function(input) {
              input.value = levelHeightNumberText(height);
            });
            syncLevelHeights(row);
            recalcSubtotal();
          });
        }
      }

      bindLevelHeightInputs(row);
      syncLevelHeights(row);
    }

    function updateAccessoryEditor(row) {
      var itemType = ((row.querySelector('.f-type') || {}).value || '');
      var isStair = itemType === '階梯';
      var isStandalone = isStandaloneItemType(itemType);
      var unavailable = isStair || isStandalone;
      var editor = row.querySelector('.f-accessories-editor');
      var note = row.querySelector('.f-stair-no-accessories');
      if (editor) editor.style.display = unavailable ? 'none' : '';
      if (note) {
        note.style.display = unavailable ? 'block' : 'none';
        note.textContent = isStandalone ? '單塊報價不使用配件' : '階梯不適用';
      }
      if (!unavailable) {
        updateIntegratedMagneticOptions(row);
        return;
      }
      row.querySelectorAll('.f-acc-wrap input[type=checkbox]').forEach(function(input) {
        input.checked = false;
      });
      row.querySelectorAll('.f-acc-qty').forEach(function(input) {
        input.value = '0';
      });
      row.querySelectorAll('.f-optional-addon').forEach(function(input) {
        input.checked = false;
      });
      row.querySelectorAll('.f-custom-accessory-name').forEach(function(input) { input.value = ''; });
      row.querySelectorAll('.f-custom-accessory-price').forEach(function(input) { input.value = '0'; });
      var integratedRgb = row.querySelector('.f-integrated-rgb-select');
      if (integratedRgb) integratedRgb.value = '';
    }

    function updateIntegratedMagneticOptions(row) {
      var singles = getSingleAccessories(row);
      var integrated = singles.indexOf('一體磁吸結構') !== -1;
      var sliding = singles.indexOf('趟門') !== -1;
      var integratedSection = row.querySelector('.f-integrated-rgb-section');
      var integratedSelect = row.querySelector('.f-integrated-rgb-select');
      var standardSection = row.querySelector('.f-standard-light-section');
      var rgbSection = row.querySelector('.f-rgb-light-section');
      var panelSection = row.querySelector('.f-panel-colour-section');
      var topPanelSection = row.querySelector('.f-top-panel-section');
      var panelNote = row.querySelector('.f-panel-colour-note');

      if (integratedSection) integratedSection.style.display = integrated ? 'block' : 'none';
      if (standardSection) standardSection.style.display = integrated ? 'none' : 'block';
      if (rgbSection) rgbSection.style.display = integrated ? 'none' : 'block';
      if (integrated) {
        row.querySelectorAll('.f-regular-light-input').forEach(function(input) { input.value = '0'; });
      } else if (integratedSelect) {
        integratedSelect.value = '';
      }

      if (panelSection) panelSection.style.display = (integrated || sliding) ? 'block' : 'none';
      if (topPanelSection) topPanelSection.style.display = integrated ? 'block' : 'none';
      if (panelNote) {
        panelNote.textContent = integrated
          ? '一體磁吸結構可分別選擇頂板及底板顏色。'
          : (sliding ? '趟門只需選擇底板顏色。' : '');
      }
      if (!integrated) {
        row.querySelectorAll('.f-top-panel-option').forEach(function(input) { input.checked = false; });
      }
      if (!integrated && !sliding) {
        row.querySelectorAll('.f-bottom-base-option').forEach(function(input) { input.checked = false; });
      }
    }

    function getLevelHeightsForCalculation(row, levels) {
      var inputs = Array.from(row.querySelectorAll('.f-level-height-input'));
      if (inputs.length !== levels) {
        updateLevelHeightEditor(row);
        inputs = Array.from(row.querySelectorAll('.f-level-height-input'));
      }
      var values = inputs.map(function(input) { return parseNum(input.value); });
      return values.length === levels && values.every(function(value) { return value > 0; }) ? values : null;
    }

    function calcDisplayBoxRmb(l, d, h) {
      var fiveSideArea = (l * d) + ((l * h + d * h) * 2);
      return (fiveSideArea * 0.025) + (l * d * 0.013) + (l * d * 0.013) + 20;
    }

    function calcStairRmb(l, d, h) {
      var fiveSideArea = (l * d) + ((l * h + d * h) * 2);
      return (fiveSideArea * 0.025) + (l * d * 0.01) + (l * d * 0.01);
    }

    function calcLightBoardRmb(l, d) {
      return ((l * d + d * 2 + l * 2) * 2 * 0.023) + l + d;
    }

    function calcBackLightRmb(l, h) {
      return ((l * h + h * 2 + l * 2) * 2 * 0.02) + l + h;
    }

    function calcBackPanelRmb(l, h) {
      return l * h * 0.025;
    }

    function calcLdPanelRmb(l, d) {
      return l * d * 0.025;
    }

    function calcPanelAccessoryRmb(name, l, d, h) {
      if (String(name).indexOf('背板') === 0) return calcBackPanelRmb(l, h);
      if (String(name).indexOf('左板') === 0 || String(name).indexOf('右板') === 0) {
        return calcLdPanelRmb(d, h);
      }
      return calcLdPanelRmb(l, d);
    }

    function calcPowerRmb() {
      return 30;
    }

    function getOuterDimensionIncrease(row) {
      var qtyMap = getAccessoryQtyMap(row);
      var singles = getSingleAccessories(row);
      var hasIntegratedMagnetic = singles.indexOf('一體磁吸結構') !== -1;
      var hasTopStandard = (qtyMap['上下燈'] || 0) > 0 || (qtyMap['彩燈｜上下燈'] || 0) > 0;
      var hasTopSingleStandard = false;
      var hasTopIndependentSingle = (qtyMap['獨立燈板 - 上燈'] || 0) > 0 || (qtyMap['獨立燈板 - 下燈'] || 0) > 0
        || (qtyMap['彩燈｜獨立上燈板'] || 0) > 0 || (qtyMap['彩燈｜獨立下燈板'] || 0) > 0;
      var hasTopIndependentDouble = (qtyMap['獨立燈板 - 上下燈'] || 0) > 0 || (qtyMap['彩燈｜獨立上下燈板'] || 0) > 0;
      var hasBack = (qtyMap['背燈'] || 0) > 0;

      if (hasIntegratedMagnetic) {
        var hasTop = hasTopStandard || hasTopIndependentDouble
          || (qtyMap['獨立燈板 - 上燈'] || 0) > 0
          || (qtyMap['彩燈｜獨立上燈板'] || 0) > 0;
        var hasBottom = hasTopStandard || hasTopIndependentDouble
          || (qtyMap['獨立燈板 - 下燈'] || 0) > 0
          || (qtyMap['彩燈｜獨立下燈板'] || 0) > 0;
        return {
          outerLengthIncrease: 1,
          outerDepthIncrease: hasBack ? 2.8 : 1,
          outerHeightIncrease: hasTop && hasBottom ? 4.6 : (hasTop || hasBottom ? 2.3 : 1)
        };
      }

      var topLikeCount = 0;
      if (hasTopStandard) topLikeCount += 1;
      if (hasTopSingleStandard) topLikeCount += 1;
      if (hasTopIndependentSingle) topLikeCount += 1;
      if (hasTopIndependentDouble) topLikeCount += 1;

      var outerLengthIncrease = 2;
      var outerDepthIncrease = hasBack ? 3.5 : 2;
      var outerHeightIncrease = 1;

      if (hasTopIndependentDouble) {
        outerHeightIncrease = 6;
      } else if (hasTopStandard) {
        outerHeightIncrease = 5;
      } else if (hasTopIndependentSingle || hasTopSingleStandard) {
        outerHeightIncrease = 3.5;
      }

      return {
        outerLengthIncrease: outerLengthIncrease,
        outerDepthIncrease: outerDepthIncrease,
        outerHeightIncrease: outerHeightIncrease
      };
    }

    function updateOuterDimensionMode(row) {
      var itemType = ((row.querySelector('.f-type') || {}).value || '');
      var isDisplayCase = itemType.indexOf('Display Case') !== -1;
      var isStair = itemType === '階梯';
      var isStandalone = isStandaloneItemType(itemType);
      var isStandaloneLightPanel = itemType === '單塊燈板';
      var isManualOuter = isDisplayCase || isStair || isStandalone || row.getAttribute('data-edit-outer-basis') === 'true';
      ['.f-ol', '.f-od', '.f-oh'].forEach(function(selector) {
        var input = row.querySelector(selector);
        if (!input) return;
        input.readOnly = !isManualOuter;
        input.style.background = isManualOuter ? '#fff' : '#f9fafb';
        if (isStandalone) input.style.display = isStandaloneLightPanel && selector === '.f-oh' ? 'none' : '';
      });
      return isManualOuter;
    }

    function formatDimensionInputValue(value) {
      var number = Number(value);
      return Number.isFinite(number) ? String(number) : '';
    }

    function updateOuterDimensions(row) {
      var itemType = ((row.querySelector('.f-type') || {}).value || '');
      if (isStandaloneItemType(itemType)) {
        var standaloneSummary = row.querySelector('.f-structure-summary');
        if (standaloneSummary) standaloneSummary.style.display = 'none';
        updateOuterDimensionMode(row);
        return;
      }
      var isManualOuter = updateOuterDimensionMode(row);
      var structureSummary = row.querySelector('.f-structure-summary');
      if (isManualOuter) {
        if (structureSummary) structureSummary.style.display = 'none';
        return;
      }

      var dims = getDims(row);
      var l = dims.l, d = dims.d, h = dims.h;
      var outerLInput = row.querySelector('.f-ol');
      var outerDInput = row.querySelector('.f-od');
      var outerHInput = row.querySelector('.f-oh');

      if (!(l > 0 && d > 0 && h > 0)) {
        if (outerLInput) outerLInput.value = '';
        if (outerDInput) outerDInput.value = '';
        if (outerHInput) outerHInput.value = '';
        if (structureSummary) structureSummary.style.display = 'none';
        return;
      }

      var inc = getOuterDimensionIncrease(row);
      if (outerLInput) outerLInput.value = formatDimensionInputValue(l + inc.outerLengthIncrease);
      if (outerDInput) outerDInput.value = formatDimensionInputValue(d + inc.outerDepthIncrease);
      if (outerHInput) outerHInput.value = formatDimensionInputValue(h + inc.outerHeightIncrease);
      var singles = getSingleAccessories(row);
      var selectedStructure = singles.indexOf('一體磁吸結構') !== -1
        ? '一體磁吸結構'
        : (singles.indexOf('趟門') !== -1 ? '趟門' : '');
      if (structureSummary) {
        structureSummary.style.display = selectedStructure ? 'block' : 'none';
        structureSummary.textContent = selectedStructure
          ? selectedStructure + '｜外尺寸 '
            + formatDimensionInputValue(l + inc.outerLengthIncrease) + ' × '
            + formatDimensionInputValue(d + inc.outerDepthIncrease) + ' × '
            + formatDimensionInputValue(h + inc.outerHeightIncrease) + ' cm'
          : '';
      }
    }

    function getLightBoardPieceCount(row) {
      var qtyMap = getAccessoryQtyMap(row);
      var count = 0;
      count += (qtyMap['獨立燈板 - 上燈'] || 0);
      count += (qtyMap['獨立燈板 - 下燈'] || 0);
      count += ((qtyMap['獨立燈板 - 上下燈'] || 0) * 2);
      count += ((qtyMap['上下燈'] || 0) * 2);
      count += (qtyMap['彩燈｜獨立上燈板'] || 0);
      count += (qtyMap['彩燈｜獨立下燈板'] || 0);
      count += ((qtyMap['彩燈｜獨立上下燈板'] || 0) * 2);
      count += ((qtyMap['彩燈｜上下燈'] || 0) * 2);
      count += (qtyMap['背燈'] || 0);
      return count;
    }

    function getEstimatedPackageUnits(row) {
      var itemType = ((row.querySelector('.f-type') || {}).value || '');
      var isDisplayCase = itemType.indexOf('Display Case') !== -1;
      var qty = Math.max(1, parseInt((row.querySelector('.f-qty') || {}).value, 10) || 1);
      if (isStandaloneItemType(itemType)) return 0.5 * qty;
      var levels = Math.max(1, parseInt((row.querySelector('.f-lv') || {}).value, 10) || 1);

      // 包裝 / 運費邏輯：
      // 展示盒：每件 1 個基本包裝；展示櫃：每層 1 個基本包裝。
      // 燈類不論種類，每 1 件燈板加 0.5 個包裝單位；上下燈 / 獨立上下燈按 2 件燈板計。
      // QTY 代表同一 item 有幾件，包裝單位跟件數倍增。
      var basePackageCount = isDisplayCase ? levels : 1;
      var lightBoardPieces = getLightBoardPieceCount(row);
      var unitsPerSet = basePackageCount + (lightBoardPieces * 0.5);
      return unitsPerSet * qty;
    }

    function calcRowAmount(row) {
      var dims = getDims(row);
      var l = dims.l, d = dims.d, h = dims.h;
      var qty = Math.max(1, parseInt((row.querySelector('.f-qty') || {}).value, 10) || 1);
      var freight = parseNum((row.querySelector('.f-freight') || {}).value);
      var hkDelivery = parseNum((row.querySelector('.f-hk-delivery') || {}).value);
      var profit = parseNum((row.querySelector('.f-profit') || {}).value);
      var itemType = ((row.querySelector('.f-type') || {}).value || '');
      var isDisplayCase = itemType.indexOf('Display Case') !== -1;
      var isStair = itemType === '階梯';
      var isStandaloneLightPanel = itemType === '單塊燈板';
      var isStandalonePanel = itemType === '單塊板件';
      var isStandalone = isStandaloneLightPanel || isStandalonePanel;
      var panelFace = String((row.querySelector('.f-panel-face') || {}).value || '');
      var enteredLevels = parseInt((row.querySelector('.f-lv') || {}).value, 10);
      var levels = Math.max(1, enteredLevels || 1);
      var qtyMap = getAccessoryQtyMap(row);
      var levelHeights = isDisplayCase ? getLevelHeightsForCalculation(row, levels) : [h];
      var outerL = parseNum((row.querySelector('.f-ol') || {}).value);
      var outerD = parseNum((row.querySelector('.f-od') || {}).value);
      var outerH = parseNum((row.querySelector('.f-oh') || {}).value);
      if (isStandalone) {
        l = outerL;
        d = outerD;
        h = outerH;
      }

      var calculationNote = row.querySelector('.f-calculation-note');
      if (calculationNote) calculationNote.textContent = '';
      if (isStair) {
        var missingStairFields = [];
        if (!(outerL > 0)) missingStairFields.push('Outer L（外長）');
        if (!(outerD > 0)) missingStairFields.push('Outer D（外深）');
        if (!(outerH > 0)) missingStairFields.push('Outer H（外高）');
        if (!(enteredLevels > 0)) missingStairFields.push('Levels（層數）');
        if (calculationNote && missingStairFields.length) {
          calculationNote.textContent = '未能計價，請填：' + missingStairFields.join('、');
        }
      }

      if ((isStair && (!(outerL > 0 && outerD > 0 && outerH > 0) || !(enteredLevels > 0)))
        || (isStandaloneLightPanel && !(l > 0 && d > 0))
        || (isStandalonePanel && (!(l > 0 && d > 0 && h > 0) || !panelFace))
        || (!isStair && !isStandalone && (!(l > 0 && d > 0) || (!isDisplayCase && !(h > 0)) || !levelHeights))) {
        (row.querySelector('.f-amt') || {}).value = '';
        return 0;
      }
      var accessoryHeight = isDisplayCase ? levelHeights[0] : h;

      var panelFirst = 0;
      var panelSecond = 0;
      if (panelFace === '前板' || panelFace === '背板') {
        panelFirst = l; panelSecond = h;
      } else if (panelFace === '左板' || panelFace === '右板') {
        panelFirst = d; panelSecond = h;
      } else if (panelFace === '頂板' || panelFace === '底板') {
        panelFirst = l; panelSecond = d;
      }
      var sizeRmb = isStandaloneLightPanel
        ? calcLightBoardRmb(l, d) + calcPowerRmb()
        : isStandalonePanel
          ? calcLdPanelRmb(panelFirst, panelSecond)
          : isStair
            ? calcStairRmb(outerL, outerD, outerH)
            : levelHeights.reduce(function(sum, levelHeight) {
              return sum + calcDisplayBoxRmb(l, d, levelHeight);
            }, 0);
      var accessoryRmb = 0;
      var hkdAddons = 0;

      var lightBoardCount = 0;
      lightBoardCount += (qtyMap['獨立燈板 - 上燈'] || 0);
      lightBoardCount += (qtyMap['獨立燈板 - 下燈'] || 0);
      lightBoardCount += ((qtyMap['獨立燈板 - 上下燈'] || 0) * 2);
      lightBoardCount += ((qtyMap['上下燈'] || 0) * 2);
      lightBoardCount += (qtyMap['彩燈｜獨立上燈板'] || 0);
      lightBoardCount += (qtyMap['彩燈｜獨立下燈板'] || 0);
      lightBoardCount += ((qtyMap['彩燈｜獨立上下燈板'] || 0) * 2);
      lightBoardCount += ((qtyMap['彩燈｜上下燈'] || 0) * 2);
      if (lightBoardCount > 0) {
        accessoryRmb += calcLightBoardRmb(l, d) * lightBoardCount;
      }

      var rgbSingleMetres = (2 * (l + d)) / 100;
      var rgbSingleAccessoryCount = (qtyMap['彩燈｜獨立上燈板'] || 0)
        + (qtyMap['彩燈｜獨立下燈板'] || 0);
      var rgbDoubleAccessoryCount = (qtyMap['彩燈｜獨立上下燈板'] || 0)
        + (qtyMap['彩燈｜上下燈'] || 0);
      var rgbAccessoryQuantity = rgbSingleAccessoryCount + rgbDoubleAccessoryCount;
      var rgbLightMetres = Math.round((rgbSingleMetres * (rgbSingleAccessoryCount + (rgbDoubleAccessoryCount * 2))) * 100) / 100;
      var rgbSupplierSurchargeRmb = Math.round((rgbLightMetres * 10) * 100) / 100;
      accessoryRmb += rgbSupplierSurchargeRmb;
      hkdAddons += rgbAccessoryQuantity * 100;
      var rgbMeta = row.querySelector('.f-rgb-meta');
      if (rgbMeta) {
        rgbMeta.style.display = rgbAccessoryQuantity > 0 ? 'block' : 'none';
        rgbMeta.innerHTML = rgbAccessoryQuantity > 0
          ? '彩燈實際燈帶：<strong>' + rgbLightMetres + 'm</strong> ｜ 供應商追加：<strong>RMB ' + rgbSupplierSurchargeRmb.toFixed(2) + '</strong> ｜ 客人加價：<strong>HKD $' + (rgbAccessoryQuantity * 100) + '</strong>'
            + (rgbSingleMetres > 5 ? '<br><span style="color:#b91c1c;font-weight:700;">彩燈單組燈帶超過 5m，請確認控制器及亮度安排。</span>' : '')
          : '';
      }

      var backLightCount = qtyMap['背燈'] || 0;
      if (backLightCount > 0) {
        accessoryRmb += calcBackLightRmb(l, accessoryHeight) * backLightCount;
      }

      ['左板圖片','右板圖片','底板圖片','頂板圖片','背板圖片'].forEach(function(name) {
        var c = qtyMap[name] || 0;
        if (c > 0) {
          accessoryRmb += calcPanelAccessoryRmb(name, l, d, accessoryHeight) * c;
          hkdAddons += 100 * c;
        }
      });

      ['左板鏡面','右板鏡面','底板鏡面','頂板鏡面','背板鏡面'].forEach(function(name) {
        var c = qtyMap[name] || 0;
        if (c > 0) {
          accessoryRmb += calcPanelAccessoryRmb(name, l, d, accessoryHeight) * c;
        }
      });

      ['前板白色刻字','背板白色刻字','左板白色刻字','右板白色刻字','底板白色刻字','頂板白色刻字'].forEach(function(name) {
        hkdAddons += (qtyMap[name] || 0) * 90;
      });
      ['前板彩色刻字','背板彩色刻字','左板彩色刻字','右板彩色刻字','底板彩色刻字','頂板彩色刻字'].forEach(function(name) {
        hkdAddons += (qtyMap[name] || 0) * 120;
      });
      getCustomAccessories(row).forEach(function(accessory) {
        hkdAddons += accessory.amountHkd;
      });

      if (lightBoardCount > 0 || backLightCount > 0) {
        accessoryRmb += calcPowerRmb();
      }

      var unitProductAmount = ((sizeRmb + accessoryRmb) / RMB_DIVISOR) + hkdAddons;
      // QTY 只應該倍增產品 / 配件本身金額。
      // 內地運費、香港運費及利潤均視為該行 item 的總數，由使用者或系統直接填入，不再因 QTY 被重複相乘。
      var lineAmount = (unitProductAmount * qty) + freight + hkDelivery + profit;
      var amountInput = row.querySelector('.f-amt');
      if (amountInput) amountInput.value = lineAmount.toFixed(2);
      return lineAmount;
    }

    var dimensionBasisGroupSequence = 0;

    function prepareDimensionBasisInputs(row) {
      var inputs = Array.from(row.querySelectorAll('.f-dimension-basis'));
      var groupName = 'dimension-basis-' + (++dimensionBasisGroupSequence);
      inputs.forEach(function(input) { input.name = groupName; });
      if (!inputs.some(function(input) { return input.checked; }) && inputs[0]) {
        inputs[0].checked = true;
      }
    }

    function bindRowEvents(row) {
      prepareDimensionBasisInputs(row);
      row.querySelectorAll('input, select').forEach(function(el) {
        if (el.classList.contains('f-amt') || el.classList.contains('f-lh') || el.classList.contains('f-level-height-input')) return;
        var evt = (el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT') ? 'change' : 'input';
        el.addEventListener(evt, function() {
          if (el.classList.contains('f-door-option') && el.checked) {
            row.querySelectorAll('.f-door-option').forEach(function(option) {
              if (option !== el) option.checked = false;
            });
          }
          if (el.classList.contains('f-bottom-base-option') && el.checked) {
            row.querySelectorAll('.f-bottom-base-option').forEach(function(option) {
              if (option !== el) option.checked = false;
            });
          }
          if (el.classList.contains('f-top-panel-option') && el.checked) {
            row.querySelectorAll('.f-top-panel-option').forEach(function(option) {
              if (option !== el) option.checked = false;
            });
          }
          if (el.classList.contains('f-type') || el.classList.contains('f-lv')) {
            updateLevelHeightEditor(row);
          }
          if (el.classList.contains('f-type')) {
            updateAccessoryEditor(row);
            updateStandaloneItemEditor(row);
          }
          if (el.classList.contains('f-door-option') || el.classList.contains('f-integrated-rgb-select')) {
            updateIntegratedMagneticOptions(row);
          }
          updateOuterDimensions(row);
          recalcSubtotal();
        });
        // Native number controls and autofill may commit via change rather than input.
        if (el.type === 'number') el.addEventListener('change', function() {
          if (el.classList.contains('f-lv')) updateLevelHeightEditor(row);
          updateOuterDimensions(row);
          recalcSubtotal();
        });
      });
    }

    function addRow() {
      var tbody = document.getElementById('itemsBody');
      var first = tbody.querySelector('tr');
      var clone = first.cloneNode(true);
      Array.from(clone.querySelectorAll('.f-custom-accessory-row')).slice(1).forEach(function(entry) { entry.remove(); });
      // Give the detached clone its own radio group before checking its default.
      // Otherwise inserting a checked clone with the original group name can
      // silently clear the first row's dimension-basis selection.
      prepareDimensionBasisInputs(clone);
      clone.querySelectorAll('input, select').forEach(function(el) {
        if (el.type === 'checkbox') {
          el.checked = false;
        } else if (el.type === 'radio') {
          el.checked = el.value === '內尺寸為準';
        } else if (el.tagName === 'SELECT') {
          el.selectedIndex = 0;
        } else if (el.type === 'number') {
          if (el.classList.contains('f-qty')) {
            el.value = '1';
          } else if (el.classList.contains('f-acc-qty')) {
            el.value = '0';
          } else if (el.classList.contains('f-custom-accessory-price')) {
            el.value = '0';
          } else {
            el.value = '';
          }
        } else {
          el.value = '';
        }
      });
      tbody.appendChild(clone);
      bindRowEvents(clone);
      updateLevelHeightEditor(clone);
      updateAccessoryEditor(clone);
      updateStandaloneItemEditor(clone);
      updateOuterDimensionMode(clone);
      updateOuterDimensions(clone);
      recalcSubtotal();
    }
    function removeRow(btn) {
      var tbody = document.getElementById('itemsBody');
      if (tbody.querySelectorAll('tr').length <= 1) return;
      btn.closest('tr').remove();
      recalcSubtotal();
    }
    function recalcSubtotal() {
      var sum = 0;
      var rows = Array.from(document.querySelectorAll('#itemsBody tr'));
      rows.forEach(function(row) {
        sum += calcRowAmount(row);
        updateFreightEstimate(row);
      });
      if (typeof quoteEditReconcileSubtotal === 'function') sum = quoteEditReconcileSubtotal(rows);
      document.getElementById('subtotal').value = sum.toFixed(2);
      recalcTotal();
    }
    function getElValue(id) {
      var el = document.getElementById(id);
      return el ? el.value : '';
    }

    function setElValue(id, value) {
      var el = document.getElementById(id);
      if (el) el.value = value;
    }

    function handleCampaignChange() {
      var select = document.getElementById('campaignSourceDetail');
      var manual = document.getElementById('campaignSourceDetailManual');
      if (!select || !manual) return;
      var isManual = select.value === '__manual__';
      manual.style.display = isManual ? 'block' : 'none';
      if (!isManual) manual.value = '';

      var option = select.options[select.selectedIndex];
      var channel = option ? String(option.getAttribute('data-channel') || '') : '';
      if (channel === 'KOL / ToyTV') channel = 'KOL';
      if (channel) setElValue('quoteSourceChannel', channel);
    }

    function getCampaignDetailValue() {
      var selectValue = getElValue('campaignSourceDetail');
      if (selectValue === '__manual__') {
        return getElValue('campaignSourceDetailManual').trim();
      }
      return selectValue;
    }

    function handleInquiryChange() {
      var select = document.getElementById('inquiryRecordId');
      if (!select) return;
      var option = select.options[select.selectedIndex];
      if (!option || !select.value) return;
      var form = document.getElementById('quoteForm');
      var name = String(option.getAttribute('data-name') || '');
      var phone = String(option.getAttribute('data-phone') || '');
      var channel = String(option.getAttribute('data-channel') || '');
      var campaign = String(option.getAttribute('data-campaign') || '');
      var month = String(option.getAttribute('data-month') || '');
      if (form && name) form.querySelector('[name=contactName]').value = name;
      if (form && phone) form.querySelector('[name=phone]').value = phone;
      if (channel === 'KOL / ToyTV') channel = 'KOL';
      if (channel) setElValue('quoteSourceChannel', channel);
      if (month) setElValue('performanceMonthRecordId', month);
      if (campaign) {
        var campaignSelect = document.getElementById('campaignSourceDetail');
        var manual = document.getElementById('campaignSourceDetailManual');
        var found = false;
        if (campaignSelect) {
          Array.from(campaignSelect.options).forEach(function(item) {
            if (item.value === campaign) { campaignSelect.value = campaign; found = true; }
          });
          if (!found) campaignSelect.value = '__manual__';
        }
        if (manual) { manual.value = found ? '' : campaign; manual.style.display = found ? 'none' : 'block'; }
      }
    }

    function setText(id, value) {
      var el = document.getElementById(id);
      if (el) el.textContent = value;
    }

    function formatMoney(value, decimals) {
      var n = Number(value) || 0;
      var fixed = typeof decimals === 'number' ? n.toFixed(decimals) : String(Math.ceil(n));
      return '$' + fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function calculateDiscountValue(subtotal) {
      var discountType = getElValue('discountType');
      var multiplier = parseFloat(getElValue('discountMultiplier'));
      var amount = parseFloat(getElValue('discountAmountHkd')) || 0;

      if (discountType === '百分比折扣') {
        if (isNaN(multiplier)) multiplier = 1;
        return Math.max(0, subtotal * (1 - multiplier));
      }
      if (discountType === '指定金額扣減') {
        return Math.max(0, Math.min(amount, subtotal));
      }
      return 0;
    }

    function buildDiscountDisplayText() {
      var discountType = getElValue('discountType');
      var reason = getElValue('discountReason');
      var multiplier = parseFloat(getElValue('discountMultiplier'));
      var amount = parseFloat(getElValue('discountAmountHkd')) || 0;
      if (discountType === '百分比折扣' && reason && !isNaN(multiplier)) {
        return reason + '：' + (Math.round(multiplier * 100) / 10) + '折優惠';
      }
      if (discountType === '指定金額扣減' && reason && amount > 0) {
        return reason + '：全單減 HKD $' + Math.ceil(amount);
      }
      return '';
    }

    function buildDeliveryDisplayText() {
      var mode = getElValue('deliveryChargeMode');
      var reason = getElValue('deliveryOfferReason');
      if (mode === '已包本地送貨') {
        return reason ? reason + '｜已包本地送貨' : '已包本地送貨';
      }
      if (mode === 'LKS 車隊 運費到付') return 'LKS 車隊 運費到付';
      return mode || '';
    }

    function toggleDiscountInputs() {
      var discountType = getElValue('discountType');
      var promotion = getElValue('promotionType');
      var multiplierGroup = document.getElementById('discountMultiplierGroup');
      var amountGroup = document.getElementById('discountAmountGroup');
      if (multiplierGroup) multiplierGroup.style.display = discountType === '百分比折扣' ? 'block' : 'none';
      if (amountGroup) amountGroup.style.display = discountType === '指定金額扣減' ? 'block' : 'none';
      if (discountType !== '百分比折扣') setElValue('discountMultiplier', '');
      if (discountType !== '指定金額扣減') setElValue('discountAmountHkd', '');
      setElValue('discountReason', promotion === '首次落單優惠' || promotion === '舊客戶優惠' ? promotion : '');
    }

    function toggleDeliveryInputs() {
      var mode = getElValue('deliveryChargeMode');
      var group = document.getElementById('deliveryOfferReasonGroup');
      if (group) group.style.display = mode === '已包本地送貨' ? 'block' : 'none';
      if (mode !== '已包本地送貨') setElValue('deliveryOfferReason', '');
    }

    function getFirstOrderDiscountAmount() {
      var hasDisplayCase = Array.from(document.querySelectorAll('#itemsBody .f-type')).some(function(select) {
        return String(select.value || '').indexOf('Display Case') >= 0;
      });
      return hasDisplayCase ? 500 : 300;
    }

    function applyPromotionPreset() {
      var promotion = getElValue('promotionType');
      if (promotion === '首次落單優惠') {
        setElValue('discountType', '指定金額扣減');
        setElValue('discountAmountHkd', String(getFirstOrderDiscountAmount()));
        setElValue('discountMultiplier', '');
        setElValue('discountReason', '首次落單優惠');
        setElValue('deliveryChargeMode', '已包本地送貨');
        setElValue('deliveryOfferReason', '首次落單優惠');
      } else if (promotion === '舊客戶優惠') {
        setElValue('discountType', '指定金額扣減');
        setElValue('discountAmountHkd', '');
        setElValue('discountMultiplier', '');
        setElValue('discountReason', '舊客戶優惠');
        setElValue('deliveryChargeMode', '已包本地送貨');
        setElValue('deliveryOfferReason', '');
      } else if (promotion === '') {
        setElValue('discountType', '無折扣');
        setElValue('discountAmountHkd', '');
        setElValue('discountMultiplier', '');
        setElValue('discountReason', '');
        setElValue('deliveryChargeMode', '已包本地送貨');
        setElValue('deliveryOfferReason', '');
      }
      toggleDiscountInputs();
      toggleDeliveryInputs();
    }

    function recalcTotal() {
      var sub = parseFloat(document.getElementById('subtotal').value) || 0;
      var discountValue = calculateDiscountValue(sub);
      var total = Math.max(0, Math.ceil(sub - discountValue));
      var discountText = buildDiscountDisplayText();
      var deliveryText = buildDeliveryDisplayText();
      document.getElementById('total').value = total;
      setText('previewSubtotal', formatMoney(sub, 2));
      setText('previewTotal', formatMoney(total, 0));
      setText('previewDeliveryText', deliveryText || '-');
      var discountRow = document.getElementById('previewDiscountRow');
      if (discountValue > 0) {
        if (discountRow) discountRow.style.display = 'flex';
        setText('previewDiscountText', discountText || '優惠折扣');
        setText('previewDiscountAmount', '-' + formatMoney(discountValue, 2));
      } else {
        if (discountRow) discountRow.style.display = 'none';
        setText('previewDiscountText', '優惠折扣');
        setText('previewDiscountAmount', '-$0.00');
      }
    }
    function collectItems() {
      var items = [];
      document.querySelectorAll('#itemsBody tr').forEach(function(row) {
        var acc = getAccessories(row);
        var itemType = (row.querySelector('.f-type') || {}).value || '';
        var isStandalone = isStandaloneItemType(itemType);
        items.push({
          itemType: itemType,
          dimensionBasis: isStandalone ? '外尺寸為準' : ((row.querySelector('.f-dimension-basis:checked') || {}).value || '內尺寸為準'),
          forWhat: itemType === '單塊板件'
            ? ((row.querySelector('.f-panel-face') || {}).value || '')
            : (isStandalone ? '' : ((row.querySelector('.f-for') || {}).value || '')),
          interL: (row.querySelector('.f-il') || {}).value || '',
          interD: (row.querySelector('.f-id') || {}).value || '',
          interH: (row.querySelector('.f-ih') || {}).value || '',
          outerL: (row.querySelector('.f-ol') || {}).value || '',
          outerD: (row.querySelector('.f-od') || {}).value || '',
          outerH: (row.querySelector('.f-oh') || {}).value || '',
          noOfLevels: (row.querySelector('.f-lv') || {}).value || '',
          levelHeights: (row.querySelector('.f-lh') || {}).value || '',
          accessories: acc,
          accessoryQty: getAccessoryQtyMap(row),
          customAccessories: getCustomAccessories(row),
          optionalAddonSelections: getOptionalAddonSelections(row),
          description: (row.querySelector('.f-desc') || {}).value || '',
          qty: (row.querySelector('.f-qty') || {}).value || '1',
          freight: (row.querySelector('.f-freight') || {}).value || '0',
          hongKongDelivery: (row.querySelector('.f-hk-delivery') || {}).value || '0',
          deliveryCostReserve: (row.querySelector('.f-hk-delivery') || {}).value || '0',
          profit: (row.querySelector('.f-profit') || {}).value || '0',
          estimatedPackageUnits: String(getEstimatedPackageUnits(row) || 0),
          localDeliveryOverride: 'true',
          localDeliveryNotes: '香港運費由報價時人手輸入估算總數；客人版只顯示預計範圍',
          amount: (row.querySelector('.f-amt') || {}).value || '0'
        });
      });
      return items;
    }

    var selectedCustomer = null;

    function renderCustomerResults(customers) {
      var box = document.getElementById('customerSearchResults');
      if (!box) return;
      if (!customers || customers.length === 0) {
        box.style.display = 'block';
        box.innerHTML = '<div style="padding:10px 12px;color:#6b7280;font-size:13px;">沒有找到客戶。可直接建立新客 Quote。</div>';
        return;
      }
      box.style.display = 'block';
      box.innerHTML = customers.map(function(c) {
        var safe = function(v) { return String(v || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); };
        var badge = c.source === 'legacy' ? ' <span style="display:inline-block;background:#fef3c7;color:#92400e;border-radius:999px;padding:2px 7px;font-size:11px;margin-left:6px;">Legacy 舊客</span>' : ' <span style="display:inline-block;background:#dbeafe;color:#1d4ed8;border-radius:999px;padding:2px 7px;font-size:11px;margin-left:6px;">Customers</span>';
        return '<button type="button" class="customer-result-row" data-id="' + safe(c.id) + '" style="display:block;width:100%;text-align:left;padding:10px 12px;border:0;border-bottom:1px solid #f3f4f6;background:#fff;cursor:pointer;">'
          + '<div style="font-weight:700;color:#111827;">' + safe(c.display || c.name || c.phone || c.id) + badge + '</div>'
          + '<div style="font-size:12px;color:#6b7280;">' + safe([c.email, c.address].filter(Boolean).join(' · ')) + '</div>'
          + '</button>';
      }).join('');

      box.querySelectorAll('.customer-result-row').forEach(function(btn, idx) {
        btn.addEventListener('click', function() {
          selectExistingCustomer(customers[idx]);
        });
      });
    }

    function searchExistingCustomers() {
      var input = document.getElementById('customerSearchInput');
      var q = input ? input.value.trim() : '';
      if (!q) {
        alert('請先輸入 Customer ID、姓名、電話或 Email。');
        return;
      }
      fetch('/api/customers/search?q=' + encodeURIComponent(q))
        .then(function(res) {
          return res.json().then(function(data) {
            if (!res.ok) throw new Error(data.error || 'Customer search failed');
            return data;
          });
        })
        .then(function(data) { renderCustomerResults(data.customers || []); })
        .catch(function(err) {
          var box = document.getElementById('customerSearchResults');
          if (box) {
            box.style.display = 'block';
            box.innerHTML = '<div style="padding:10px 12px;color:#b91c1c;font-size:13px;">客戶搜尋暫時失敗，請再試一次。資料未有被建立或修改。</div>';
          }
          alert('Customer search error: ' + err.message);
        });
    }

    function selectExistingCustomer(customer) {
      selectedCustomer = customer;
      var idInput = document.getElementById('customerRecordId');
      var sourceInput = document.getElementById('customerSource');
      var legacyInput = document.getElementById('legacyCustomerRecordId');
      if (sourceInput) sourceInput.value = customer.source || 'customers';
      if (customer.source === 'legacy') {
        if (idInput) idInput.value = '';
        if (legacyInput) legacyInput.value = customer.id || '';
      } else {
        if (idInput) idInput.value = customer.id || '';
        if (legacyInput) legacyInput.value = '';
      }

      var form = document.getElementById('quoteForm');
      if (form) {
        if (customer.name) form.querySelector('[name=contactName]').value = customer.name;
        if (customer.phone) form.querySelector('[name=phone]').value = customer.phone;
      }

      var results = document.getElementById('customerSearchResults');
      if (results) results.style.display = 'none';
      var selectedBox = document.getElementById('selectedCustomerBox');
      if (selectedBox) {
        selectedBox.style.display = 'block';
        selectedBox.innerHTML = '<strong>已選擇客戶：</strong>'
          + (customer.source === 'legacy' ? '<span style="background:#fef3c7;color:#92400e;border-radius:999px;padding:2px 7px;font-size:11px;margin-right:6px;">Legacy 舊客</span>' : '')
          + [customer.customerId, customer.name, customer.phone].filter(Boolean).join(' | ')
          + (customer.email ? '<br>Email：' + customer.email : '')
          + (customer.address ? '<br>Address：' + customer.address : '');
      }
    }

    function clearSelectedCustomer() {
      selectedCustomer = null;
      var idInput = document.getElementById('customerRecordId');
      var sourceInput = document.getElementById('customerSource');
      var legacyInput = document.getElementById('legacyCustomerRecordId');
      if (idInput) idInput.value = '';
      if (sourceInput) sourceInput.value = '';
      if (legacyInput) legacyInput.value = '';
      var results = document.getElementById('customerSearchResults');
      if (results) results.style.display = 'none';
      var selectedBox = document.getElementById('selectedCustomerBox');
      if (selectedBox) {
        selectedBox.style.display = 'none';
        selectedBox.innerHTML = '';
      }
    }

    document.addEventListener('DOMContentLoaded', function() {
      document.querySelectorAll('#itemsBody tr').forEach(function(row) {
        bindRowEvents(row);
        updateLevelHeightEditor(row);
        updateAccessoryEditor(row);
        updateStandaloneItemEditor(row);
        updateOuterDimensions(row);
      });
      document.getElementById('quoteForm').addEventListener('submit', function(e) {
        e.preventDefault();
        var form = e.target;
        var promotion = getElValue('promotionType');
        var discountType = getElValue('discountType');
        var discountAmount = parseFloat(getElValue('discountAmountHkd')) || 0;
        if (discountType !== '無折扣' && !promotion) {
          alert('使用折扣前，請先選擇首次落單優惠或舊客戶優惠。');
          document.getElementById('promotionType').focus();
          return;
        }
        if (promotion === '舊客戶優惠' && discountType === '指定金額扣減' && discountAmount <= 0) {
          alert('請輸入舊客戶優惠的扣減金額。');
          document.getElementById('discountAmountHkd').focus();
          return;
        }
        var invalidLevelHeightInput = null;
        var invalidStairInput = null;
        var invalidStandaloneInput = null;
        document.querySelectorAll('#itemsBody tr').forEach(function(row) {
          syncLevelHeights(row);
          var itemType = ((row.querySelector('.f-type') || {}).value || '');
          var levels = Math.max(1, parseInt((row.querySelector('.f-lv') || {}).value, 10) || 1);
          var innerHeight = parseNum((row.querySelector('.f-ih') || {}).value);
          if (itemType.indexOf('Display Case') !== -1
            && (!(levels >= 2) || !getLevelHeightsForCalculation(row, levels, innerHeight))
            && !invalidLevelHeightInput) {
            invalidLevelHeightInput = row.querySelector('.f-level-height-input') || row.querySelector('.f-lv');
          }
          if (itemType === '階梯' && !invalidStairInput) {
            var outerL = parseNum((row.querySelector('.f-ol') || {}).value);
            var outerD = parseNum((row.querySelector('.f-od') || {}).value);
            var outerH = parseNum((row.querySelector('.f-oh') || {}).value);
            var stairLevels = parseInt((row.querySelector('.f-lv') || {}).value, 10);
            if (!(outerL > 0)) invalidStairInput = row.querySelector('.f-ol');
            else if (!(outerD > 0)) invalidStairInput = row.querySelector('.f-od');
            else if (!(outerH > 0)) invalidStairInput = row.querySelector('.f-oh');
            else if (!(stairLevels > 0)) invalidStairInput = row.querySelector('.f-lv');
          }
          if (itemType === '單塊燈板' && !invalidStandaloneInput) {
            var lightL = parseNum((row.querySelector('.f-ol') || {}).value);
            var lightD = parseNum((row.querySelector('.f-od') || {}).value);
            if (!(lightL > 0)) invalidStandaloneInput = row.querySelector('.f-ol');
            else if (!(lightD > 0)) invalidStandaloneInput = row.querySelector('.f-od');
          }
          if (itemType === '單塊板件' && !invalidStandaloneInput) {
            var panelL = parseNum((row.querySelector('.f-ol') || {}).value);
            var panelD = parseNum((row.querySelector('.f-od') || {}).value);
            var panelH = parseNum((row.querySelector('.f-oh') || {}).value);
            var panelFace = String((row.querySelector('.f-panel-face') || {}).value || '');
            if (!panelFace) invalidStandaloneInput = row.querySelector('.f-panel-face');
            else if (!(panelL > 0)) invalidStandaloneInput = row.querySelector('.f-ol');
            else if (!(panelD > 0)) invalidStandaloneInput = row.querySelector('.f-od');
            else if (!(panelH > 0)) invalidStandaloneInput = row.querySelector('.f-oh');
          }
        });
        if (invalidLevelHeightInput) {
          alert('請完整輸入疊高展示櫃每一層的內高。');
          invalidLevelHeightInput.focus();
          return;
        }
        if (invalidStairInput) {
          alert('階梯請完整輸入 Outer L／Outer D／Outer H 及 Levels。');
          invalidStairInput.focus();
          return;
        }
        if (invalidStandaloneInput) {
          alert('單塊燈板請輸入 Outer L／D；單塊板件請選擇板件位置並完整輸入原盒 Outer L／D／H。');
          invalidStandaloneInput.focus();
          return;
        }
        var payload = {
          customerRecordId: (document.getElementById('customerRecordId') || {}).value || '',
          customerSource: (document.getElementById('customerSource') || {}).value || '',
          legacyCustomerRecordId: (document.getElementById('legacyCustomerRecordId') || {}).value || '',
          contactName: form.querySelector('[name=contactName]').value,
          phone: form.querySelector('[name=phone]').value,
          contactMethod: form.querySelector('[name=contactMethod]').value,
          contactHandle: form.querySelector('[name=contactHandle]').value,
          subtotal: document.getElementById('subtotal').value,
          quoteLanguage: getElValue('quoteLanguage') || '中文',
          quoteSourceChannel: getElValue('quoteSourceChannel'),
          campaignSourceDetail: getCampaignDetailValue(),
          campaignSourceDetailWasManual: getElValue('campaignSourceDetail') === '__manual__',
          inquiryRecordId: getElValue('inquiryRecordId'),
          ${attributionRuntime ? "attributionCode: getElValue('attributionCode'), attributionTransferredInquiryId: getElValue('attributionTransferredInquiryId')," : ''}
          performanceMonthRecordId: getElValue('performanceMonthRecordId'),
          promotionType: getElValue('promotionType'),
          discountType: getElValue('discountType'),
          discountMultiplier: getElValue('discountMultiplier'),
          discountAmountHkd: getElValue('discountAmountHkd'),
          discountReason: getElValue('discountReason'),
          discountValueHkd: calculateDiscountValue(parseFloat(document.getElementById('subtotal').value) || 0),
          discountDisplayText: buildDiscountDisplayText(),
          deliveryChargeMode: getElValue('deliveryChargeMode'),
          deliveryOfferReason: getElValue('deliveryOfferReason'),
          deliveryDisplayText: buildDeliveryDisplayText(),
          total: document.getElementById('total').value,
          validUntil: form.querySelector('[name=validUntil]').value,
          notes: form.querySelector('[name=notes]').value,
          terms: form.querySelector('[name=terms]').value,
          items: collectItems()
        };
        if (typeof quoteEditSubmit === 'function') { quoteEditSubmit(payload); return; }
        fetch('/quote/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }).then(function(res) { return res.text(); })
          .then(function(html) {
            document.open();
            document.write(html);
            document.close();
          })
          .catch(function(err) { alert('Error: ' + err.message); });
      });
      toggleDiscountInputs();
      toggleDeliveryInputs();
      handleInquiryChange();
      ${attributionRuntime ? `
      var selectedAttribution = window.lksAttributionOwnerSelection.take(getElValue('inquiryRecordId'));
      if (selectedAttribution) {
        setElValue('attributionCode', selectedAttribution);
        setElValue('attributionTransferredInquiryId', getElValue('inquiryRecordId'));
        document.getElementById('inquiryRecordId').addEventListener('change', function () { setElValue('attributionCode', ''); setElValue('attributionTransferredInquiryId', ''); });
        document.getElementById('attributionCode').addEventListener('input', function () { setElValue('attributionTransferredInquiryId', ''); });
      }` : ''}
      if (typeof quoteEditInitialize === 'function') quoteEditInitialize();
      recalcSubtotal();
    });
  </script>`;

  res.send(renderPage(editingRecord ? 'Edit Quote' : 'Create Quote', content, extraHead));
};
app.get('/quote/create', requireAdmin, async (req: Request, res: Response) => { await renderQuoteForm(req, res); });

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: POST /quote/create
// ═══════════════════════════════════════════════════════════════════════════
app.post('/quote/create', requireAdminOrPilotInternal, requireSameOrigin, async (req: Request, res: Response) => {
  try {
    const internalPilotHeader = String(req.headers['x-lks-quote-pilot-internal'] || '');
    const isPilotInternal = internalPilotHeader.length > 0 && safeEqual(internalPilotHeader, PILOT_INTERNAL_TOKEN);
    // Both the existing Create Quote UI and the Natural-language Pilot pass
    // through this single authoritative v4.6 calculator before any write.
    // Only the signed internal Pilot route may preserve a pre-minted item ID;
    // ordinary Create Quote bodies always receive fresh server IDs here.
    const b = buildAuthoritativeQuoteBody(req.body, isPilotInternal);

    // Body is JSON from fetch — items is already a clean array
    let items: any[] = Array.isArray(b.items) ? b.items : [];
    // Filter empty rows
    items = items.filter((item: any) => item && (item.itemType || item.amount));
    // Normalize
    items = items.map((item: any) => ({
      ...(isPilotInternal && isImmutableItemId(item.item_id)
        ? { item_id: String(item.item_id).toLowerCase() }
        : {}),
      itemType: String(item.itemType || ''),
      dimensionBasis: String(item.itemType || '') === '單塊燈板' || String(item.itemType || '') === '單塊板件'
        ? OUTER_DIMENSION_BASIS
        : normalizeDimensionBasis(item.dimensionBasis),
      forWhat: String(item.forWhat || ''),
      interL: String(item.interL || ''),
      interD: String(item.interD || ''),
      interH: String(item.interH || ''),
      outerL: String(item.outerL || ''),
      outerD: String(item.outerD || ''),
      outerH: String(item.outerH || ''),
      noOfLevels: item.noOfLevels ? parseInt(String(item.noOfLevels)) : null,
      levelHeights: String(item.levelHeights || ''),
      accessories: Array.isArray(item.accessories) ? item.accessories.map((a: any) => String(a)) : [],
      accessoryQty: (item.accessoryQty && typeof item.accessoryQty === 'object') ? item.accessoryQty : {},
      customAccessories: storedCustomAccessories(item.customAccessories),
      description: String(item.description || ''),
      qty: parseInt(String(item.qty)) || 1,
      freight: parseFloat(String(item.freight)) || 0,
      hongKongDelivery: parseFloat(String(item.hongKongDelivery ?? item.deliveryCostReserve ?? item.localDelivery)) || 0,
      deliveryCostReserve: parseFloat(String(item.deliveryCostReserve ?? item.hongKongDelivery ?? item.localDelivery)) || 0,
      profit: parseFloat(String(item.profit)) || 0,
      estimatedPackageUnits: parseFloat(String(item.estimatedPackageUnits)) || 0,
      localDeliveryOverride: String(item.localDeliveryOverride) === 'true' || item.localDeliveryOverride === true,
      localDeliveryNotes: String(item.localDeliveryNotes || ''),
      rgbLightMetres: parseFloat(String(item.rgbLightMetres)) || 0,
      rgbSupplierSurchargeRmb: parseFloat(String(item.rgbSupplierSurchargeRmb)) || 0,
      rgbCustomerSurchargeHkd: parseFloat(String(item.rgbCustomerSurchargeHkd)) || 0,
      internalWarnings: Array.isArray(item.internalWarnings)
        ? item.internalWarnings.map((warning: unknown) => String(warning))
        : [],
      optionalAddons: Array.isArray(item.optionalAddons)
        ? item.optionalAddons.map((addon: any) => ({
          name: String(addon.name || ''),
          label: String(addon.label || ''),
          amountHkd: Math.max(0, Number(addon.amountHkd || 0)),
        })).filter((addon: any) => addon.name && addon.label && addon.amountHkd > 0)
        : [],
      amount: parseFloat(String(item.amount)) || 0,
    }));
    items = ensureImmutableItemIds(items, { preserveExisting: isPilotInternal });
    const preparedQuotationImages = prepareNewQuoteItemsForQuotationImageJobs(items, {
      enabled: QUOTATION_IMAGE_ENABLED,
      runtime: quotationImageRuntime,
    });
    items = preparedQuotationImages.items;

    const itemsJson = JSON.stringify(items);
    const descriptionSummary = items
      .map((item: any) => {
        const parts = [
          item.itemType,
          item.dimensionBasis ? `尺寸基準 ${item.dimensionBasis}` : '',
          item.forWhat,
          item.description,
          quoteItemDimensionSummary(item),
          !String(item.itemType || '').startsWith('單塊') && item.outerL && item.outerD && item.outerH
            ? `外尺寸 ${item.outerL}*${item.outerD}*${item.outerH}`
            : '',
          item.noOfLevels ? `${item.noOfLevels}層` : '',
          item.levelHeights ? `層高 ${item.levelHeights}` : '',
          item.accessories ? `配件 ${Array.isArray(item.accessories) ? item.accessories.join(', ') : item.accessories}` : '',
          item.customAccessories?.length
            ? `自訂配件 ${item.customAccessories.map((entry: StoredCustomAccessory) => `${entry.name} +$${entry.amountHkd.toFixed(2)}`).join(', ')}`
            : '',
          item.qty ? `QTY ${item.qty}` : '',
          item.freight ? `內地運費 $${item.freight}` : '',
          item.hongKongDelivery ? `香港運費 $${item.hongKongDelivery}` : '',
          item.profit ? `利潤 $${item.profit}` : '',
          item.amount ? `$${item.amount}` : '',
        ].filter(Boolean);
        return parts.join(' | ');
      })
      .join('\n');
    const subtotal = parseFloat(b.subtotal) || 0;
    const quoteLanguage = String(b.quoteLanguage || '中文') === 'English' ? 'English' : '中文';
    const promotionType = String(b.promotionType || '');
    const discountType = String(b.discountType || '無折扣');
    const discountMultiplierRaw = parseFloat(String(b.discountMultiplier));
    const discountMultiplier = Number.isFinite(discountMultiplierRaw) ? discountMultiplierRaw : null;
    const discountAmountHkd = parseFloat(String(b.discountAmountHkd)) || 0;
    const discountReason = String(b.discountReason || '');
    const deliveryChargeMode = String(b.deliveryChargeMode || '已包本地送貨');
    const deliveryOfferReason = String(b.deliveryOfferReason || '');
    const quoteSourceChannel = String(b.quoteSourceChannel || '').trim();
    const campaignSourceDetail = String(b.campaignSourceDetail || '').trim();
    const campaignSourceDetailWasManual = b.campaignSourceDetailWasManual === true || String(b.campaignSourceDetailWasManual) === 'true';
    const inquiryRecordId = String(b.inquiryRecordId || '').trim();
    const performanceMonthRecordId = String(b.performanceMonthRecordId || '').trim();

    let discountValueHkd = 0;
    if (discountType === '百分比折扣') {
      const multiplier = discountMultiplier ?? 1;
      discountValueHkd = Math.max(0, subtotal * (1 - multiplier));
    } else if (discountType === '指定金額扣減') {
      discountValueHkd = Math.max(0, Math.min(discountAmountHkd, subtotal));
    }
    discountValueHkd = Math.round(discountValueHkd * 100) / 100;

    const total = Math.max(0, Math.ceil(subtotal - discountValueHkd));
    // Airtable's legacy Order formula multiplies Product Amount by this field.
    // Saving a rounded total/subtotal ratio can push the raw value just above
    // the intended whole-dollar total (for example 1735.06 -> invoice 1736).
    // Keep no/fixed-discount records at 1; percentage discounts use the exact
    // approved multiplier. The authoritative Quote Total remains separately
    // rounded up to whole HKD.
    const discountRate = legacyDiscountMultiplier(discountType, discountMultiplier);

    const discountDisplayText = String(b.discountDisplayText || (discountValueHkd > 0
      ? (discountType === '百分比折扣' && discountReason && discountMultiplier
        ? `${discountReason}：${Math.round(discountMultiplier * 100) / 10}折優惠`
        : (discountType === '指定金額扣減' && discountReason
          ? `${discountReason}：全單減 HKD $${Math.ceil(discountAmountHkd)}`
          : '優惠折扣'))
      : ''));
    const deliveryDisplayText = String(b.deliveryDisplayText || (deliveryChargeMode === '已包本地送貨'
      ? (deliveryOfferReason && deliveryOfferReason !== '不適用' ? `${deliveryOfferReason}｜已包本地送貨` : '已包本地送貨')
      : deliveryChargeMode));

    const quoteNumber = await getNextNumber(tableQuotes, 'Quote Number', 'QT');
    const requestedPilotToken = isPilotInternal ? String(b.__pilotPublicToken || '').trim() : '';
    if (requestedPilotToken && !acceptedPublicToken(requestedPilotToken)) {
      throw new Error('Invalid internal Quote Pilot public token.');
    }
    const publicToken = requestedPilotToken || generateToken();
    const quoteDate = new Date().toISOString().split('T')[0];

    let selectedCustomerId = String(b.customerRecordId || '').trim();
    const customerSource = String(b.customerSource || '').trim();
    const legacyCustomerRecordId = String(b.legacyCustomerRecordId || '').trim();
    let selectedCustomerFields: FieldSet | null = null;

    if (customerSource === 'legacy' && legacyCustomerRecordId) {
      try {
        const activatedCustomer = await activateLegacyCustomer(legacyCustomerRecordId);
        selectedCustomerId = activatedCustomer.id;
        selectedCustomerFields = activatedCustomer.fields;
      } catch (error) {
        console.error('Legacy customer activation failed:', error);
        selectedCustomerId = '';
        selectedCustomerFields = null;
      }
    } else if (selectedCustomerId) {
      try {
        const selectedCustomerRecord = await tableCustomers.find(selectedCustomerId);
        selectedCustomerFields = selectedCustomerRecord.fields;
      } catch {
        selectedCustomerId = '';
        selectedCustomerFields = null;
      }
    }

    const quoteCustomerName = selectedCustomerFields ? getCustomerText(selectedCustomerFields, 'Customer Name') : '';
    const quoteCustomerPhone = selectedCustomerFields ? getCustomerText(selectedCustomerFields, 'Phone') : '';
    const quoteCustomerEmail = selectedCustomerFields ? getCustomerText(selectedCustomerFields, 'Email') : '';
    const quoteCustomerAddress = selectedCustomerFields ? getCustomerText(selectedCustomerFields, 'Address') : '';

    // Attribution belongs to the first customer inquiry, not to every Quote.
    // A repeat Quote reuses the earliest Inquiry for the same linked Customer
    // or normalized phone, preserving that first-touch channel and campaign.
    let selectedInquiry: any | null = null;
    if (inquiryRecordId) {
      try {
        selectedInquiry = await tableInquiries.find(inquiryRecordId);
      } catch {
        selectedInquiry = null;
      }
    }
    const selectedInquiryFields: FieldSet = selectedInquiry?.fields || {};
    let canonicalInquiry = await findCanonicalInquiryForQuote(
      quoteCustomerPhone || b.phone || selectedInquiryFields['Phone'],
      selectedCustomerId || getLinkedRecordId(selectedInquiryFields['Customer']) || '',
      quoteDate,
      inquiryRecordId,
    );
    let canonicalInquiryRecordId = canonicalInquiry?.id || '';
    let canonicalInquiryFields: FieldSet = canonicalInquiry?.fields || {};
    const canonicalChannel = firstTouchValue(canonicalInquiryFields['Channel'], '');
    const attributionSourceChannel = canonicalChannel
      ? mapInquiryChannelToQuoteChannel(canonicalChannel)
      : firstTouchValue('', quoteSourceChannel);
    const attributionCampaignSourceDetail = firstTouchValue(
      canonicalInquiryFields['Campaign / Source Detail'],
      campaignSourceDetail,
    );

    // Create the new purchase-cycle Inquiry before its first Quote. This makes
    // the Quote->Inquiry link atomic from the Quote's first persisted version.
    // If Quote creation later fails, the active Inquiry remains a safe cycle
    // anchor and the next attempt reuses it instead of creating a duplicate.
    if (!canonicalInquiryRecordId) {
      const firstItem = items[0] || {};
      const autoInquiryFields: FieldSet = {
        'Inquiry Date': quoteDate,
        'Customer Name': quoteCustomerName || String(b.contactName || '').trim(),
        'Phone': quoteCustomerPhone || String(b.phone || '').trim(),
        ...(quoteSourceChannel ? { 'Channel': mapQuoteChannelToInquiryChannel(quoteSourceChannel) } : {}),
        ...(campaignSourceDetail ? { 'Campaign / Source Detail': campaignSourceDetail } : {}),
        ...(firstItem.itemType ? {
          'Product Interest': mapQuoteItemTypeToInquiryProductInterest(firstItem.itemType),
        } : {}),
        'Inquiry Status': 'New',
        ...(performanceMonthRecordId ? { 'Monthly Performance': [performanceMonthRecordId] } : {}),
        ...(selectedCustomerId ? { 'Customer': [selectedCustomerId] } : {}),
        'Notes': `Auto-created for Create Quote ${quoteNumber}`,
      };
      const createdInquiryRecords = await tableInquiries.create([{ fields: autoInquiryFields }]);
      canonicalInquiry = createdInquiryRecords[0];
      canonicalInquiryRecordId = canonicalInquiry.id;
      canonicalInquiryFields = canonicalInquiry.fields as FieldSet;
    }

    const quoteFields: FieldSet = {
        'Quote Number': quoteNumber,
        'Quote Date': quoteDate,
        'Public Token': publicToken,
        'Quote Language': quoteLanguage,
        ...(attributionSourceChannel ? { 'Quote Source / Channel': attributionSourceChannel } : {}),
        ...(attributionCampaignSourceDetail ? { 'Campaign / Source Detail': attributionCampaignSourceDetail } : {}),
        ...(canonicalInquiryRecordId ? { 'Inquiry': [canonicalInquiryRecordId] } : {}),
        // Quote activity stays in the month when this Quote was made. The
        // canonical Inquiry keeps the separate first-touch acquisition month.
        ...(performanceMonthRecordId ? { 'Performance Month': [performanceMonthRecordId] } : {}),
        'Valid Until': b.validUntil && b.validUntil.trim() ? b.validUntil.trim() : null,
        'Contact Name': b.contactName,
        'Phone': b.phone,
        'Contact Method': b.contactMethod,
        'Contact Handle / Reference': b.contactHandle || '',
        'Sub Total': subtotal,
        // Legacy Discount is kept as an effective multiplier so old Airtable formulas/views stay compatible.
        'Discount': discountRate,
        'Total': total,
        'Promotion / Offer Type': promotionType || undefined,
        'Discount Type': discountType,
        'Discount Multiplier': discountType === '百分比折扣' && discountMultiplier !== null ? discountMultiplier : undefined,
        'Discount Amount HKD': discountType === '指定金額扣減' ? discountAmountHkd : 0,
        'Discount Reason': discountReason || undefined,
        // Discount Value HKD / Discount Display Text / Delivery Display Text are Airtable formula fields in Quotes, so do not write them here.
        'Delivery Charge Mode': deliveryChargeMode,
        'Delivery Offer Reason': deliveryOfferReason || undefined,
        'Quote Items JSON': itemsJson,
        'Description Summary': descriptionSummary,
        'Notes': b.notes || '',
        'Terms and Conditions': b.terms || '',
        'Created At': new Date().toISOString(),
        'Status': 'Draft',
        ...(selectedCustomerId ? {
          'Customer': [selectedCustomerId],
          'Customer Name': quoteCustomerName || b.contactName,
          'Customer Phone': quoteCustomerPhone || b.phone,
          'Customer Email': quoteCustomerEmail,
          'Chinese Delivery Address': quoteCustomerAddress,
        } : {}),
      };

    const createdQuoteRecords = await tableQuotes.create([{ fields: quoteFields }]);
    const createdQuoteRecordId = createdQuoteRecords[0].id;
    const transferredInquiryId = String(b.attributionTransferredInquiryId || '');
    const selectedCode = isPilotInternal || (transferredInquiryId && transferredInquiryId !== canonicalInquiryRecordId)
      ? '' : b.attributionCode;
    const attributionResult = attributionRuntime?.hooks.quote(selectedCode, canonicalInquiryRecordId, createdQuoteRecordId);
    // Enqueue only after the authoritative Quote exists. This call never
    // awaits rendering/storage and cannot delay or fail the create response.
    scheduleQuotationImageJobsAfterWrite(
      preparedQuotationImages.jobs,
      createdQuoteRecordId,
      quotationImageRuntime,
    );

    if (
      campaignSourceDetailWasManual
      && campaignSourceDetail
    ) {
      try {
        await rememberManualCampaignOption(campaignSourceDetail, quoteSourceChannel, quoteNumber);
      } catch (campaignError) {
        // The Quote is already safely created. A Campaign dropdown helper must
        // never block or duplicate the Quote creation transaction.
        console.error('Unable to remember manual Campaign / Source Detail:', campaignError);
      }
    }

    // One first-touch Inquiry may own many Quotes. Repeated quotations append
    // their link without replacing earlier Quotes or creating extra ad leads.
    try {
      const existingInquiry = canonicalInquiry || await tableInquiries.find(canonicalInquiryRecordId);
      const existingInquiryFields = existingInquiry.fields as FieldSet;
      const existingInquiryStatus = String(existingInquiryFields['Inquiry Status'] || '');
      const inquiryUpdateFields: FieldSet = {
        'Inquiry Status': existingInquiryStatus === 'Converted' ? 'Converted' : 'Quoted',
        'Quotes': appendLinkedRecordId(existingInquiryFields['Quotes'], createdQuoteRecordId),
        ...(!getLinkedRecordId(existingInquiryFields['Quote'])
          ? { 'Quote': [createdQuoteRecordId] }
          : {}),
        ...(!getLinkedRecordId(existingInquiryFields['Monthly Performance']) && performanceMonthRecordId
          ? { 'Monthly Performance': [performanceMonthRecordId] }
          : {}),
        ...(!String(existingInquiryFields['Channel'] || '').trim() && quoteSourceChannel
          ? { 'Channel': mapQuoteChannelToInquiryChannel(quoteSourceChannel) }
          : {}),
        ...(!String(existingInquiryFields['Campaign / Source Detail'] || '').trim() && campaignSourceDetail
          ? { 'Campaign / Source Detail': campaignSourceDetail }
          : {}),
        ...(!getLinkedRecordId(existingInquiryFields['Customer']) && selectedCustomerId
          ? { 'Customer': [selectedCustomerId] }
          : {}),
      };
      await tableInquiries.update([{ id: canonicalInquiryRecordId, fields: inquiryUpdateFields }]);
    } catch (inquiryError) {
      console.error('V13 inquiry auto-link failed:', inquiryError);
      // Do not block quote creation if Inquiry automation fails.
    }

    const publicLink = `${PUBLIC_BASE_URL}${publicQuotePath(publicToken)}`;
    const customerInfoLink = `${PUBLIC_BASE_URL}${publicCustomerInfoPath(publicToken)}`;

    if (isPilotInternal) {
      return res.json({
        quoteNumber,
        total,
        publicLink,
        customerInfoLink,
      });
    }

    res.send(renderPage('Quote Created', `
      <div class="doc-card">
        ${docHeader('報價單已建立', 'Quote Created')}
        <div class="doc-body">
          <div class="alert alert-success">Quote created successfully!</div>
          ${attributionResult ? `<div class="alert alert-info">Automated attribution: ${escapeHtml(attributionResult.outcome)}${attributionResult.reason ? ` (${escapeHtml(attributionResult.reason)})` : ''}</div>` : ''}
          <div class="info-grid info-grid-2" style="margin-bottom:20px;">
            <div class="info-block"><div class="lbl">Quote Number</div><div class="val">${escapeHtml(quoteNumber)}</div></div>
            <div class="info-block"><div class="lbl">Quote Date</div><div class="val">${quoteDate}</div></div>
          </div>
          <div class="section">
            <div class="section-title">Links</div>
            <p style="margin-bottom:8px;"><strong>Quote (Customer View):</strong><br>
              <a href="${publicLink}" target="_blank">${publicLink}</a>
            </p>
            <p><strong>Customer Info Form:</strong><br>
              <a href="${customerInfoLink}" target="_blank">${customerInfoLink}</a>
            </p>
          </div>
          ${preparedQuotationImages.jobs.length > 0 && QUOTATION_IMAGE_BROWSER_WORKER_PATH
            ? `<div class="section" aria-label="3D quotation image status">
                <div class="section-title">3D Quotation Image</div>
                <iframe src="${QUOTATION_IMAGE_BROWSER_WORKER_PATH}" title="3D quotation image status" style="display:block;width:100%;height:48px;border:0;"></iframe>
              </div>`
            : ''}
          <div style="margin-top:20px;display:flex;gap:10px;">
            <a href="/quotes" class="btn btn-secondary">Back to Dashboard</a>
            <a href="/quote/create" class="btn btn-outline">Create Another</a>
          </div>
        </div>
      </div>
    `));
  } catch (error: any) {
    console.error(error);
    res.status(500).send(renderPage('Error', `<div class="alert alert-danger">Error creating quote: ${escapeHtml(error.message)}</div><a href="/quote/create" class="btn btn-secondary" style="margin-top:10px;">Back</a>`));
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: GET /quote/:token  — Public Quote View
// ═══════════════════════════════════════════════════════════════════════════
app.get(['/quote/:token', '/q/:token'], async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    if (!acceptedPublicToken(token)) return publicDocumentNotFound(res);
    const records = await tableQuotes.select({ filterByFormula: `{Public Token} = '${token}'` }).firstPage();
    if (records.length === 0) return publicDocumentNotFound(res);

    const quote = records[0].fields;
    const convertedOrder = await getConvertedOrderForQuote(quote);
    const financialFields = convertedOrder?.fields || quote;
    const status = (quote['Status'] as string) || 'Draft';
    const quoteLanguage = ((quote['Quote Language'] as string) || '中文') === 'English' ? 'English' : '中文';
    const isEnglish = quoteLanguage === 'English';
    const storedNotes = String(quote['Notes'] || '');
    const displayedNotes = isEnglish && storedNotes.trim() === DEFAULT_QUOTE_NOTES.trim()
      ? DEFAULT_QUOTE_NOTES_EN
      : storedNotes;
    const L = {
      quoteTitle: isEnglish ? 'Quotation' : '報價單',
      quoteSubTitle: isEnglish ? '' : 'Quotation',
      quoteNumber: isEnglish ? 'Quote Number' : '報價編號',
      date: isEnglish ? 'Date' : '報價日期',
      validUntil: isEnglish ? 'Valid Until' : '報價有效日期',
      contactInfo: isEnglish ? 'Contact Information' : '客戶資料',
      contactName: isEnglish ? 'Contact Name' : '聯絡人',
      phone: isEnglish ? 'Phone' : '電話',
      contactMethod: isEnglish ? 'Contact Method' : '聯絡方式',
      contactHandle: isEnglish ? 'Contact Handle / Reference' : '聯絡帳號 / 參考',
      items: isEnglish ? 'Items' : '產品項目',
      itemType: isEnglish ? 'Item Type' : '產品類型',
      dimensionBasis: isEnglish ? 'Dimension Basis' : '尺寸基準',
      forWhat: isEnglish ? 'For What' : '擺放物品',
      interL: isEnglish ? 'Internal L' : '內長',
      interD: isEnglish ? 'Internal D' : '內深',
      interH: isEnglish ? 'Internal H' : '內高',
      outerL: isEnglish ? 'Outer L' : '外長',
      outerD: isEnglish ? 'Outer D' : '外深',
      outerH: isEnglish ? 'Outer H' : '外高',
      levels: isEnglish ? 'Levels' : '層數',
      accessories: isEnglish ? 'Accessories' : '配件',
      description: isEnglish ? 'Description' : '描述',
      qty: isEnglish ? 'QTY' : '數量',
      amount: isEnglish ? 'Amount' : '金額',
      subtotal: isEnglish ? 'Subtotal' : '小計',
      delivery: isEnglish ? 'Delivery Arrangement' : '送貨安排',
      total: isEnglish ? 'Total' : '總額',
      notes: isEnglish ? 'Notes' : '備註',
      terms: isEnglish ? 'Terms and Conditions' : '條款及細則',
      thankYou: isEnglish ? 'Thank you!' : '多謝！'
    };
    const mapDiscountReasonEn = (reason: string): string => {
      const map: Record<string, string> = {
        '首次落單優惠': 'First order offer',
        '舊客戶優惠': 'Returning customer offer',
        'ToyTV 專屬優惠': 'ToyTV exclusive offer',
        '新客戶優惠': 'New customer offer',
        '回購優惠': 'Returning customer offer'
      };
      return map[reason] || reason || 'Offer discount';
    };
    const buildShareDiscountText = (): string => {
      if (!isEnglish) return (financialFields['Discount Display Text'] as string) || '';
      const reason = mapDiscountReasonEn(String(financialFields['Discount Reason'] || ''));
      const type = String(financialFields['Discount Type'] || '');
      const amount = Number(financialFields['Discount Amount HKD'] || 0);
      const multiplier = Number(financialFields['Discount Multiplier'] || 0);
      if (type === '指定金額扣減' && amount > 0) return `${reason}: HKD $${Math.ceil(amount)} off`;
      if (type === '百分比折扣' && multiplier > 0) return `${reason}: ${Math.round((1 - multiplier) * 100)}% off`;
      return 'Offer discount';
    };
    // Parse items
    let items: any[] = [];
    items = parseQuoteItems(quote['Quote Items JSON']);
    if (convertedOrder) {
      items = await getConfirmedOrderItems(convertedOrder.id, items);
    }
    const quotationImagePresentations = await resolveQuotationImagePresentations(items, {
      enabled: QUOTATION_IMAGE_ENABLED,
      resolver: quotationImageRuntime.presentationResolver,
    });

    const buildShareDeliveryText = (): string =>
      buildDeliveryWaiverText(financialFields, isEnglish, quote['Valid Until']);

    const subtotal = Number(convertedOrder
      ? (financialFields['Product Amount'] ?? quote['Sub Total'])
      : financialFields['Sub Total']) || 0;
    const total = Number(convertedOrder
      ? (financialFields['Final Amount'] ?? quote['Total'])
      : financialFields['Total']) || 0;
    const discountAmount = Number(financialFields['Discount Value HKD'] || 0) || Math.max(0, subtotal - total);
    const discountDisplayText = discountAmount > 0 ? buildShareDiscountText() : '';
    const deliveryDisplayText = buildShareDeliveryText();

    // Items table rows
    const descriptionSummary = (quote['Description Summary'] as string) || '';
    const hasLevels = items.some((item: any) => Number(item?.noOfLevels) > 0);
    const itemColumnCount = hasLevels ? 10 : 9;

    const itemRows = items.length === 0
      ? (
          descriptionSummary
            ? `<tr>
                <td>1</td>
                <td colspan="${itemColumnCount - 1}" style="white-space:pre-line;">${nl2br(descriptionSummary)}</td>
              </tr>`
            : `<tr><td colspan="${itemColumnCount}" style="text-align:center;color:#9ca3af;">No items</td></tr>`
        )
      : items.map((item: any, idx: number) => {
          const internalDimensions = itemInternalDimensionLines(item);
          const itemHasLevels = Number(item?.noOfLevels) > 0;
          return `<tbody class="quote-item-card" aria-label="Item ${idx + 1}"><tr class="item-main-row">
            <td class="item-cell-index" data-label="#">${idx + 1}</td>
            <td class="item-cell-type" data-label="${L.itemType}">${escapeHtml(item.itemType) || '-'}<div class="dimension-basis-note">${escapeHtml(quoteItemDimensionNote(item, isEnglish, L.dimensionBasis))}</div></td>
            <td class="item-cell-for" data-label="${L.forWhat}">${escapeHtml(item.forWhat) || '-'}</td>
            ${hasLevels ? `<td class="item-cell-dimension" data-label="${L.levels}" style="text-align:center;">${itemHasLevels ? item.noOfLevels : '-'}</td>` : ''}
            <td class="item-cell-dimension" data-label="${L.interL}" style="text-align:center;line-height:1.7;">${renderDimensionLines(internalDimensions.l)}</td>
            <td class="item-cell-dimension" data-label="${L.interD}" style="text-align:center;line-height:1.7;">${renderDimensionLines(internalDimensions.d)}</td>
            <td class="item-cell-dimension" data-label="${L.interH}" style="text-align:center;line-height:1.7;">${renderDimensionLines(internalDimensions.h)}</td>
            <td class="item-cell-dimension" data-label="${L.outerL}" style="text-align:center;">${escapeHtml(formatDimensionWithUnit(item.outerL)) || '-'}</td>
            <td class="item-cell-dimension" data-label="${L.outerD}" style="text-align:center;">${escapeHtml(formatDimensionWithUnit(item.outerD)) || '-'}</td>
            <td class="item-cell-dimension" data-label="${L.outerH}" style="text-align:center;">${escapeHtml(formatDimensionWithUnit(item.outerH)) || '-'}</td>
          </tr>
          <tr class="item-sub-detail">
            <td class="item-sub-spacer"></td>
            <td class="item-sub-accessories" colspan="${hasLevels ? 4 : 3}"><div class="mini-label">${L.accessories}</div>${renderAccTags(item.accessories, item.customAccessories)}</td>
            <td class="item-sub-description" colspan="3"><div class="mini-label">${L.description}</div>${escapeHtml(item.description) || '-'}</td>
            <td class="item-sub-qty" style="text-align:center;"><div class="mini-label">${L.qty}</div>${item.qty || 1}</td>
            <td class="item-sub-amount" style="text-align:right;"><div class="mini-label">${L.amount}</div>$${item.amount || 0}</td>
          </tr>${renderOptionalAddonsRow(item, itemColumnCount, isEnglish)}${(() => {
            const presentation = quotationImagePresentations.get(String(item.item_id || ''));
            return renderOptionalQuotationImageRow(
              presentation,
              itemColumnCount,
              quotationImageDisclaimer(item, isEnglish, Boolean(presentation)),
            );
          })()}</tbody>`;
        }).join('');

    // Contact info block (always shown from Quotes table)
    const contactName = (quote['Contact Name'] as string) || '';
    const contactPhone = (quote['Phone'] as string) || '';
    const contactMethod = (quote['Contact Method'] as string) || '';
    const contactHandle = (quote['Contact Handle / Reference'] as string) || '';

    const contactBlock = `
      <div class="section">
        <div class="section-title">Contact Information</div>
        <div class="info-grid info-grid-2">
          <div class="info-block"><div class="lbl">${L.contactName}</div><div class="val-sm">${escapeHtml(contactName) || 'N/A'}</div></div>
          <div class="info-block"><div class="lbl">${L.phone}</div><div class="val-sm">${escapeHtml(contactPhone) || 'N/A'}</div></div>
          <div class="info-block"><div class="lbl">${L.contactMethod}</div><div class="val-sm">${escapeHtml(contactMethod) || 'N/A'}</div></div>
          <div class="info-block"><div class="lbl">${L.contactHandle}</div><div class="val-sm">${escapeHtml(contactHandle) || 'N/A'}</div></div>
        </div>
      </div>`;

    const content = `
      <div class="doc-card">
        ${docHeader(L.quoteTitle, L.quoteSubTitle, isEnglish)}
        <div class="doc-body">

          <div class="info-grid info-grid-3" style="margin-bottom:16px;">
            <div class="info-block">
              <div class="lbl">${L.quoteNumber}</div>
              <div class="val">${escapeHtml(quote['Quote Number'] as string)}</div>
            </div>
            <div class="info-block">
              <div class="lbl">${L.date}</div>
              <div class="val-sm">${escapeHtml(quote['Quote Date'] as string)}</div>
            </div>
            ${quote['Valid Until'] ? `<div class="info-block"><div class="lbl">${L.validUntil}</div><div class="val-sm">${escapeHtml(quote['Valid Until'] as string)}</div></div>` : '<div></div>'}
          </div>

          ${contactBlock}

          <div class="section">
            <div class="section-title">${L.items}</div>
            <div class="quote-items-wrap">
              <div class="material-banner"><span class="material-desktop">${escapeHtml(isEnglish ? MATERIAL_NOTE_EN : MATERIAL_NOTE)}</span><span class="material-mobile">${isEnglish ? 'Premium 5mm Crystal-Clear Acrylic' : '全線採用 5MM 高清亞加力厚板'}</span></div><table class="items-table quote-items-table">
                <colgroup>
                  <col class="col-index">
                  <col class="col-item-type">
                  <col class="col-for-what">
                  ${hasLevels ? '<col class="col-levels">' : ''}
                  <col class="col-dimension"><col class="col-dimension"><col class="col-dimension">
                  <col class="col-dimension"><col class="col-dimension"><col class="col-dimension">
                </colgroup>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>${L.itemType}</th>
                    <th>${L.forWhat}</th>
                    ${hasLevels ? `<th>${L.levels}</th>` : ''}
                    <th>${L.interL}</th>
                    <th>${L.interD}</th>
                    <th>${L.interH}</th>
                    <th>${L.outerL}</th>
                    <th>${L.outerD}</th>
                    <th>${L.outerH}</th>
                  </tr>
                </thead>
                ${items.length ? itemRows : `<tbody>${itemRows}</tbody>`}
              </table>
            </div>
          </div>

          <div class="totals-box">
            <div class="row"><span>${L.subtotal}</span><span>$${subtotal.toFixed(2)}</span></div>
            ${discountAmount > 0 ? `<div class="row discount-row"><span>${escapeHtml(discountDisplayText)}</span><span>-$${discountAmount.toFixed(2)}</span></div>` : ''}
            ${deliveryDisplayText ? `<div class="row delivery-row"><span>${L.delivery}</span><span>${nl2br(deliveryDisplayText)}</span></div>` : ''}
            <div class="row total-row"><span>${L.total}</span><span>$${Math.ceil(total)}</span></div>
          </div>

          ${displayedNotes ? `<div class="section" style="margin-top:16px;"><div class="section-title">${L.notes}</div><p style="font-size:14px;">${nl2br(displayedNotes)}</p></div>` : ''}
          ${renderQuoteResourceLinks(isEnglish)}
          ${quote['Terms and Conditions'] ? `<div class="section"><div class="section-title">${L.terms}</div><p style="font-size:13px;color:#374151;">${nl2br(isEnglish && String(quote['Terms and Conditions']).trim() === DEFAULT_TERMS.trim() ? DEFAULT_TERMS_EN : String(quote['Terms and Conditions']))}</p></div>` : ''}

          <div class="thank-you">${L.thankYou}</div>
        </div>
      </div>
    `;

    res.send(renderPage(`${isEnglish ? 'Quote' : '報價單'} ${quote['Quote Number']}`, content));
  } catch (error: any) {
    logSafeError('Public quote rendering failed.', error);
    res.status(500).send(renderPage('Error', '<div class="alert alert-danger">Unable to open this document.</div>'));
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: GET /quote/:token/customer-info  — Customer fills in details
// ═══════════════════════════════════════════════════════════════════════════
app.get(['/quote/:token/customer-info', '/q/:token/info'], async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    if (!acceptedPublicToken(token)) return publicDocumentNotFound(res);
    const records = await tableQuotes.select({ filterByFormula: `{Public Token} = '${token}'` }).firstPage();
    if (records.length === 0) return publicDocumentNotFound(res);

    const quote = records[0].fields;
    const status = (quote['Status'] as string) || 'Draft';
    const qNum = escapeHtml(quote['Quote Number'] as string);
    const quoteLanguage = normalizeQuoteLanguage(quote['Quote Language']);
    const isEnglish = quoteLanguage === 'English';
    const C = {
      infoTitle: isEnglish ? 'Customer Information' : '客戶資料',
      infoSubtitle: isEnglish ? '' : 'Customer Information',
      submittedAlert: isEnglish ? `Quote ${qNum} — Customer information has been submitted.` : `報價單 ${qNum} — 客戶資料已提交。`,
      name: isEnglish ? 'Name' : '姓名',
      phone: isEnglish ? 'Phone' : '電話',
      email: isEnglish ? 'Email' : '電郵',
      address: isEnglish ? 'Delivery Address' : '送貨地址',
      paymentMethod: isEnglish ? 'Payment Method' : '付款方式',
      howKnow: isEnglish ? 'How Did You Know Us' : '如何認識我們',
      backDashboard: isEnglish ? 'Back to Dashboard' : '返回後台',
      viewQuote: isEnglish ? 'View Quote' : '查看報價單',
      formTitle: isEnglish ? 'Confirm Order Details' : '填寫資料',
      formSubtitle: isEnglish ? 'Please fill in the details below for order arrangement' : '請填寫以下資料以便後續安排',
      productionTitle: isEnglish ? 'Production and Delivery Schedule' : '製作及發貨安排',
      installationTitle: isEnglish ? 'Installation Notes' : '安裝須知',
      orderConfirmAlert: isEnglish ? `You are confirming <strong>Quote ${qNum}</strong>. Please fill in the details below for order arrangement.` : `您正在確認 <strong>報價單 ${qNum}</strong> 的訂單。請填寫以下資料以便後續安排。`,
      yourInfo: isEnglish ? 'Your Information' : '您的資料',
      fullName: isEnglish ? 'Full Name *' : '姓名 *',
      chineseAddress: isEnglish ? 'Delivery Address *' : '中文送貨地址 *',
      howKnowRequired: isEnglish ? 'How did you hear about us? *' : '如何認識我們？*',
      select: isEnglish ? '-- Select --' : '-- 請選擇 --',
      privacy: isEnglish ? 'The personal information you provide will only be used for order follow-up, delivery arrangement and customer contact. All information will be kept confidential and will not be disclosed to third parties or used for other unauthorized purposes.' : '閣下所提供的個人資料僅作訂單跟進、送貨安排及客戶聯絡之用途，所有資料將予以保密，並不會向第三方公開或作其他未經授權之用途。',
      submit: isEnglish ? 'Submit & Confirm Order' : '提交並確認訂單',
      receivedTitle: isEnglish ? 'Thank You' : '多謝您的確認',
      receivedSubtitle: isEnglish ? 'Information received' : 'Thank You',
      receivedPageTitle: isEnglish ? 'Information Received' : '已收到資料',
    };
    const productionText = isEnglish
      ? `Lead time 🕐<br><br>📦 <strong>Tailor-made display box / stackable display case</strong><br>Usually ready for dispatch within <strong>30 working days</strong> ☺️<br><br>⚡ <strong>Ready-made / in-stock products</strong><br>Usually ready for dispatch within <strong>15 working days</strong> 😊<br><br>During long holidays such as Lunar New Year or National Day,<br>lead time may be extended by an additional <strong>10–15 working days</strong> 🙏🏻<br><br>Please do not place an order if the lead time is not suitable for you 🙏🏻<br><br>If the order is completed earlier, we will arrange dispatch as soon as possible 😊<br>🔥 Early ordering is recommended 🔥<br>❗️Rush orders are not accepted❗️`
      : `貨期時間🕐<br><br>📦 <strong>度身訂造展示盒／疊高展示櫃</strong><br>一般會於 <strong>30個工作天內發貨</strong> ☺️<br><br>⚡ <strong>現貨成品</strong><br>一般會於 <strong>15個工作天內發貨</strong> 😊<br><br>如遇農曆新年、國慶等長假期，<br>貨期需額外增加 <strong>10–15個工作天</strong> 🙏🏻<br><br>介意貨期者請勿下單🙏🏻<br><br>如提早完成，我哋會立即安排發貨😊<br>🔥 寧早莫遲，建議預早訂購 🔥<br>❗️不接急單❗️`;
    const installationText = isEnglish
      ? `🔧 Installation notes<br><br>Each display box and stair requires self-installation.<br>The installation process is simple ☺️<br><br>No glue is needed,<br>and no heavy force is required 💪🏻<br>If needed, the display box can also be disassembled and reassembled later 😉<br><br>An electronic installation guide will be provided upon delivery for easy reference 😎<br><br>For orders delivered by the LKS fleet, if any panel issue is found after delivery,<br>please contact us within 3 days after receiving the goods for panel replacement arrangement 🙏🏻<br><br>🌟 Human damage is excluded 🌟`
      : `🔧 安裝說明<br><br>每個展示盒及階梯均需要自行安裝，<br>安裝過程非常簡單☺️<br><br>全程唔需要用膠水，<br>亦唔需要「大力士」先裝到💪🏻<br>日後有需要時，亦可以自行拆卸及重新安裝😉<br><br>送貨時會附上電子版安裝說明書，方便跟住步驟安裝😎<br><br>使用 LKS 車隊送貨，如收貨後發現板件有問題，<br>可於收貨後 3 日內聯絡我哋安排補板🙏🏻<br><br>🌟 人為損壞除外 🌟`;

    // If already submitted, show read-only view
    if (status === 'Ready to Convert' || status === 'Mark as Paid') {
      const custName = escapeHtml((quote['Customer Name'] as string) || 'N/A');
      const custPhone = escapeHtml((quote['Customer Phone'] as string) || 'N/A');
      const custEmail = escapeHtml((quote['Customer Email'] as string) || 'N/A');
      const custAddr = escapeHtml((quote['Chinese Delivery Address'] as string) || 'N/A');
      const payMethod = escapeHtml((quote['Payment Method'] as string) || 'N/A');
      const storedHowKnow = String(quote['How Did You Know Us'] || '');
      const howKnow = escapeHtml(customerSourceLabel(storedHowKnow, isEnglish) || storedHowKnow || 'N/A');

      const content = `
        <div class="doc-card">
          ${docHeader(C.infoTitle, C.infoSubtitle, isEnglish)}
          <div class="doc-body">
            <div class="alert alert-info">${C.submittedAlert}</div>
            <div class="info-grid info-grid-2">
              <div class="info-block"><div class="lbl">${C.name}</div><div class="val-sm">${custName}</div></div>
              <div class="info-block"><div class="lbl">${C.phone}</div><div class="val-sm">${custPhone}</div></div>
              <div class="info-block"><div class="lbl">${C.email}</div><div class="val-sm">${custEmail}</div></div>
              <div class="info-block"><div class="lbl">${C.address}</div><div class="val-sm">${custAddr}</div></div>
              <div class="info-block"><div class="lbl">${C.paymentMethod}</div><div class="val-sm">${payMethod}</div></div>
              <div class="info-block"><div class="lbl">${C.howKnow}</div><div class="val-sm">${howKnow}</div></div>
            </div>
            <div style="margin-top:20px;display:flex;gap:10px;">
              <a href="/quotes" class="btn btn-secondary">${C.backDashboard}</a>
              <a href="${publicQuotePath(token)}" class="btn btn-outline" target="_blank">${C.viewQuote}</a>
            </div>
          </div>
        </div>`;
      return res.send(renderPage(`${C.infoTitle} — ${qNum}`, content));
    }

    // Show form for Draft / Pending Customer Info
    const prefillName = escapeHtml((quote['Customer Name'] as string) || '');
    const prefillPhone = escapeHtml((quote['Customer Phone'] as string) || (quote['Phone'] as string) || '');
    const prefillEmail = escapeHtml((quote['Customer Email'] as string) || '');
    const prefillAddr = escapeHtml((quote['Chinese Delivery Address'] as string) || '');
    const howKnowOptions = CUSTOMER_SOURCE_VALUES.map(value =>
      `<option value="${escapeHtml(value)}">${escapeHtml(customerSourceLabel(value, isEnglish))}</option>`
    ).join('');

    const content = `
      <div class="doc-card">
        ${docHeader(C.formTitle, C.formSubtitle, isEnglish)}
        <div class="doc-body">
          <div class="info-grid info-grid-2" style="margin-bottom:16px;">
            <div class="info-block">
              <div class="lbl">${C.productionTitle}</div>
              <div class="val-sm">${productionText}</div>
            </div>
            <div class="info-block">
              <div class="lbl">${C.installationTitle}</div>
              <div class="val-sm">${installationText}</div>
            </div>
          </div>

<div class="alert alert-info">${C.orderConfirmAlert}</div>

          <form action="${publicCustomerInfoPath(token)}" method="POST">
            <div class="section">
              <div class="section-title">${C.yourInfo}</div>
              <div class="form-row form-row-2">
                <div class="form-group">
                  <label>${C.fullName}</label>
                  <input type="text" name="customerName" value="${prefillName}" required>
                </div>
                <div class="form-group">
                  <label>${C.phone} *</label>
                  <input type="text" name="customerPhone" value="${prefillPhone}" required>
                </div>
              </div>
              <div class="form-group">
                <label>${C.email} *</label>
                <input type="email" name="customerEmail" value="${prefillEmail}" required>
              </div>
              <div class="form-group">
                <label>${C.chineseAddress}</label>
                <textarea name="chineseDeliveryAddress" rows="3" required>${prefillAddr}</textarea>
              </div>
              <div class="form-group">
                <label>${C.howKnowRequired}</label>
                <select name="howDidYouKnowUs" required>
                  <option value="">${C.select}</option>
                  ${howKnowOptions}
                </select>
              </div>
            </div>

<div class="privacy-notice">${C.privacy}</div>

            <div style="margin-top:20px;text-align:right;">
              <button type="submit" class="btn btn-primary" style="font-size:15px;padding:12px 28px;">${C.submit}</button>
            </div>
          </form>
        </div>
      </div>`;

    res.send(renderPage(`${C.formTitle} — ${qNum}`, content));
  } catch (error: any) {
    logSafeError('Public customer form rendering failed.', error);
    res.status(500).send(renderPage('Error', '<div class="alert alert-danger">Unable to open this form.</div>'));
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: POST /quote/:token/customer-info
// ═══════════════════════════════════════════════════════════════════════════
app.post(['/quote/:token/customer-info', '/q/:token/info'], async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    if (!acceptedPublicToken(token)) return publicDocumentNotFound(res);
    const { customerName, customerPhone, customerEmail, chineseDeliveryAddress, howDidYouKnowUs } = req.body;

    const records = await tableQuotes.select({ filterByFormula: `{Public Token} = '${token}'` }).firstPage();
    if (records.length === 0) return publicDocumentNotFound(res);

    const record = records[0];
    const isEnglish = isEnglishLanguage(record.fields['Quote Language']);
    const currentStatus = record.fields['Status'] as string;
    if (currentStatus === 'Mark as Paid') {
      return res.status(400).send(renderPage('Error', '<div class="alert alert-danger">This quote has already been converted.</div>'));
    }

    const normalizedHowDidYouKnowUs = normalizeCustomerSource(howDidYouKnowUs);
    if (!normalizedHowDidYouKnowUs) {
      const message = isEnglish
        ? 'Please select how you heard about us.'
        : '請選擇「如何認識我們？」。';
      return res.status(400).send(renderPage('Error', `<div class="alert alert-danger">${message}</div>`));
    }

    // Save customer info back to Quote
    await tableQuotes.update([{
      id: record.id,
      fields: {
        'Customer Name': customerName,
        'Customer Phone': customerPhone,
        'Customer Email': customerEmail,
        'Chinese Delivery Address': chineseDeliveryAddress,
        'How Did You Know Us': normalizedHowDidYouKnowUs,
        'Customer Submitted At': new Date().toISOString(),
        'Status': 'Ready to Convert',
      } as FieldSet
    }]);

    // Map howDidYouKnowUs to valid singleSelect options for Customers table
    const howKnowUsValue = normalizedHowDidYouKnowUs;

    // Upsert customer master. If the Quote is already linked to a Customer,
    // update that exact Customer first. Otherwise use normalized phone matching.
    const linkedCustomerId = getLinkedRecordId(record.fields['Customer']);
    const existingCustomer = await resolveCustomerForQuote(linkedCustomerId, customerPhone);

    let customerRecordId = '';
    if (existingCustomer) {
      customerRecordId = existingCustomer.id;
      await tableCustomers.update([{
        id: existingCustomer.id,
        fields: {
          ...nonBlankCustomerUpdates({
            'Customer Name': customerName,
            'Phone': customerPhone,
            'Email': customerEmail,
            'Address': chineseDeliveryAddress,
          }),
          ...(howKnowUsValue ? { 'How did you know us?': howKnowUsValue } : {}),
        } as FieldSet
      }]);
    } else {
      const newCustomerId = await getNextCustomerId();
      const newCustomer = await tableCustomers.create([{
        fields: {
          'Customer ID': newCustomerId,
          'Customer Name': customerName,
          'Phone': customerPhone,
          'Email': customerEmail,
          'Address': chineseDeliveryAddress,
          ...(howKnowUsValue ? { 'How did you know us?': howKnowUsValue } : {}),
        } as FieldSet
      }]);
      customerRecordId = newCustomer[0].id;
    }

    await tableQuotes.update([{
      id: record.id,
      fields: {
        'Customer': [customerRecordId],
      } as FieldSet
    }]);

    res.send(renderPage(isEnglish ? 'Information Received' : '已收到資料', `
      <div class="doc-card">
        ${docHeader(isEnglish ? 'Thank You' : '多謝您的確認', isEnglish ? 'Information received' : 'Thank You', isEnglish)}
        <div class="doc-body">
          <div class="alert alert-success" style="font-size:15px;line-height:1.8;">
            ${isEnglish
              ? `<strong>Thank you, ${escapeHtml(customerName)}!</strong><br>We have received your information.<br>We will prepare the invoice and send it to you by WhatsApp or email. Please check the payment details when received.<br><br>Please feel free to contact us if you have any questions.`
              : `<strong>多謝 ${escapeHtml(customerName)}！</strong><br>我們已經收到您的資料。<br>稍後我們會為您準備 Invoice（發票），並透過 WhatsApp 或電郵發送給您，請留意付款詳情。<br><br>如有任何查詢，歡迎隨時聯絡我們。`}
          </div>
          <div style="margin-top:16px;padding:16px;background:#f9fafb;border-radius:6px;font-size:14px;color:#374151;">
            <strong>${isEnglish ? 'Contact:' : '聯絡方式：'}</strong><br>
            📞 ${isEnglish ? 'WhatsApp / Phone' : 'WhatsApp / 電話'}：${COMPANY.phone}<br>
            📧 ${isEnglish ? 'Email' : '電郵'}：${COMPANY.email}
          </div>
        </div>
      </div>
    `));
  } catch (error: any) {
    logSafeError('Public customer form submission failed.', error);
    res.status(500).send(renderPage('Error', '<div class="alert alert-danger">Unable to submit this form.</div>'));
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: POST /admin/quote/:token/convert
// ═══════════════════════════════════════════════════════════════════════════
app.post('/admin/quote/:token/convert', requireAdmin, requireSameOrigin, async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    if (!acceptedPublicToken(token)) return publicDocumentNotFound(res);
    const records = await tableQuotes.select({ filterByFormula: `{Public Token} = '${token}'` }).firstPage();
    if (records.length === 0) return publicDocumentNotFound(res);

    return await quoteLifecycleLock.run(records[0].id, async () => {
    const quote = await tableQuotes.find(records[0].id);
    const qf = quote.fields;

    // Use submitted customer phone first; fall back to quote phone
    const submittedPhone = (qf['Customer Phone'] as string) || '';
    const quotePhone = (qf['Phone'] as string) || '';
    const lookupPhone = submittedPhone || quotePhone;
    if (!lookupPhone) {
      return res.status(400).send(renderPage('Error', '<div class="alert alert-danger">Quote has no customer phone number. Please ask customer to fill in the form first.</div><a href="/quotes" class="btn btn-secondary" style="margin-top:10px;">Back</a>'));
    }

    // A. Customers — use linked Customer first, then normalized phone matching.
    let customerRecordId: string;
    const submittedName = (qf['Customer Name'] as string) || (qf['Contact Name'] as string) || '';
    const submittedEmail = (qf['Customer Email'] as string) || '';
    const submittedAddress = (qf['Chinese Delivery Address'] as string) || '';
    const linkedCustomerId = getLinkedRecordId(qf['Customer']);

    const existingCustomer = await resolveCustomerForQuote(linkedCustomerId, lookupPhone);

    if (existingCustomer) {
      customerRecordId = existingCustomer.id;
      await tableCustomers.update([{
        id: existingCustomer.id,
        fields: nonBlankCustomerUpdates({
          'Customer Name': submittedName,
          'Phone': lookupPhone,
          'Email': submittedEmail,
          'Address': submittedAddress,
        }) as FieldSet
      }]);
    } else {
      const newCustomerId = await getNextCustomerId();
      const newCustomer = await tableCustomers.create([{
        fields: {
          'Customer ID': newCustomerId,
          'Customer Name': submittedName,
          'Phone': lookupPhone,
          'Email': submittedEmail,
          'Address': submittedAddress,
        } as FieldSet
      }]);
      customerRecordId = newCustomer[0].id;
    }

    // B. Order_2026. A failed conversion may already have created the Order
    // before an Order Item validation error stopped the request. Reuse that
    // exact Order on retry so the owner never gets duplicate Order/Invoice
    // numbers from one Quote.
    const existingConvertedOrder = await getConvertedOrderForQuote(qf);
    const existingOrderFields = existingConvertedOrder?.fields || {};
    const internalOrderNo = existingConvertedOrder
      ? String(existingOrderFields['Internal Order No'] || '')
      : await getNextNumber(tableOrders, 'Internal Order No', 'ORD');
    const invoiceNumber = existingConvertedOrder
      ? String(existingOrderFields['Invoice Number'] || '')
      : await getNextNumber(tableOrders, 'Invoice Number', 'INV');
    const invoicePublicToken = existingConvertedOrder
      ? String(existingOrderFields['Invoice Public Token'] || generateToken())
      : generateToken();
    const invoiceDate = existingConvertedOrder
      ? String(existingOrderFields['Invoice Date'] || getHongKongDate())
      : getHongKongDate();
    const internalOrderCode = existingConvertedOrder
      ? String(existingOrderFields['Internal 1 Order No'] || '')
      : await getNextInternalOrderCode(invoiceDate);
    if (!internalOrderNo || !invoiceNumber || !internalOrderCode) {
      throw new Error('Existing Order is missing required conversion identifiers.');
    }
    const { orderMonthSelect, itemMonthSelect } = getOrderMonthDetails(invoiceDate);

    const orderFields: FieldSet = {
      'Internal Order No': internalOrderNo,
      'Internal 1 Order No': internalOrderCode,
      'Invoice Number': invoiceNumber,
      'Order Month & Year': orderMonthSelect,
      'Invoice Public Token': invoicePublicToken,
      'Customer': [customerRecordId],
      'Product Amount': qf['Sub Total'],
      'Discount': qf['Discount'],
      'Promotion / Offer Type': qf['Promotion / Offer Type'] || undefined,
      'Discount Type': qf['Discount Type'] || '無折扣',
      'Discount Multiplier': (qf['Discount Multiplier'] as number | undefined) || undefined,
      'Discount Amount HKD': qf['Discount Amount HKD'] || 0,
      'Discount Reason': qf['Discount Reason'] || undefined,
      'Discount Value HKD': qf['Discount Value HKD'] || Math.max(0, Number(qf['Sub Total'] || 0) - Number(qf['Total'] || 0)),
      'Discount Display Text': qf['Discount Display Text'] || '',
      'Delivery Charge Mode': qf['Delivery Charge Mode'] || '',
      'Delivery Offer Reason': qf['Delivery Offer Reason'] || undefined,
      'Delivery Display Text': qf['Delivery Display Text'] || '',
      ...(qf['Quote Source / Channel'] ? { 'Order Source / Channel': qf['Quote Source / Channel'] } : {}),
      ...(qf['Campaign / Source Detail'] ? { 'Campaign / Source Detail': qf['Campaign / Source Detail'] } : {}),
      ...(Array.isArray(qf['Inquiry']) && qf['Inquiry'].length ? { 'Inquiry': qf['Inquiry'] } : {}),
      ...(Array.isArray(qf['Performance Month']) && qf['Performance Month'].length ? { 'Performance Month': qf['Performance Month'] } : {}),
      // 'Final Amount' is computed — do NOT write
      // 'Description' is computed — do NOT write
      'Payment Method': qf['Payment Method'] || '',
      'Invoice Date': invoiceDate,
      'Notes': qf['Notes'] || '',
      'Terms and Conditions': qf['Terms and Conditions'] || '',
      'Source Quote Ref': (qf['Quote Number'] as string) || '',
    };
    let orderRecordId: string;
    if (existingConvertedOrder) {
      orderRecordId = existingConvertedOrder.id;
      if (!existingOrderFields['Invoice Public Token']) {
        await tableOrders.update([{
          id: orderRecordId,
          fields: { 'Invoice Public Token': invoicePublicToken } as FieldSet,
        }]);
      }
    } else {
      const newOrder = await tableOrders.create([{ fields: orderFields }]);
      orderRecordId = newOrder[0].id;
    }
    attributionRuntime?.hooks.order(quote.id, orderRecordId);

    // V13: When a Quote converts to Invoice, mark the linked Inquiry as Converted and link the Order.
    try {
      const linkedInquiryId = getLinkedRecordId(qf['Inquiry']);
      if (linkedInquiryId) {
        await tableInquiries.update([{
          id: linkedInquiryId,
          fields: {
            'Inquiry Status': 'Converted',
            'Order': [orderRecordId],
          } as FieldSet,
        }]);
      }
    } catch (inquiryUpdateError) {
      console.error('V13 inquiry conversion update failed:', inquiryUpdateError);
      // Do not block invoice conversion if Inquiry update fails.
    }

    // C. Order Items
    let items: any[] = [];
    items = parseQuoteItems(qf['Quote Items JSON']);
    let itemsWithOrderItemIdentity = items;

    if (items.length > 0) {
      const existingOrderItemIds = existingConvertedOrder
        ? linkedRecordIds(existingOrderFields['Order Items'])
        : [];
      if (existingOrderItemIds.length > 0) {
        if (existingOrderItemIds.length !== items.length) {
          throw new Error('Existing Order has incomplete Order Items. Please review before retrying.');
        }
        itemsWithOrderItemIdentity = linkQuoteItemsToOrderItemRecords(
          items,
          existingOrderItemIds.map(id => ({ id })),
        );
      } else {
        const orderItemsPayload = items.map((item: any, itemIndex: number) => {
          // Accessories: Airtable Multiple Select requires an array of strings
          // from the existing approved option list. New top-panel colours and
          // free-text custom accessories stay in the authoritative Quote JSON
          // and are copied into the Order Item description, rather than trying
          // to create Airtable select options during conversion.
          const rawAccArray: string[] = item.accessoryQty && typeof item.accessoryQty === 'object'
            ? Object.keys(item.accessoryQty).filter(name => Number(item.accessoryQty[name]) > 0)
            : (Array.isArray(item.accessories)
              ? item.accessories.filter(Boolean)
              : (item.accessories ? String(item.accessories).split(',').map((s: string) => s.trim()).filter(Boolean) : []));
          const nonSelectAccessoryNames = new Set(['黑頂板', '透明頂板']);
          const topPanelSelections = rawAccArray
            .map(accessoryOrderItemName)
            .filter(name => nonSelectAccessoryNames.has(name));
          const accArray: string[] = Array.from(new Set(
            rawAccArray
              .map(accessoryOrderItemName)
              .filter(name => name && !nonSelectAccessoryNames.has(name)),
          ));
          const customAccessories = storedCustomAccessories(item.customAccessories);
          const operationalDetails = [
            topPanelSelections.length ? `頂板：${topPanelSelections.join('、')}` : '',
            customAccessories.length
              ? `自訂配件：${customAccessories.map(accessory => `${accessory.name}（HK$${accessory.amountHkd.toFixed(2)}）`).join('、')}`
              : '',
          ].filter(Boolean);
          const orderItemDescription = [String(item.description || '').trim(), ...operationalDetails]
            .filter(Boolean)
            .join('｜');

          const safeStr = (v: any) => (v != null && v !== '') ? String(v) : '';
          const dimensionBasis = storedDimensionBasis(item.dimensionBasis);
          const itemNo = `${internalOrderCode}-${itemSuffixFromIndex(itemIndex)}`;
          const fields: FieldSet = {
            'Item No': itemNo,
            'Month': itemMonthSelect,
            'Order': [orderRecordId],
            // Item Type and For What already have their own Airtable fields.
            // Keep the customer description, then append only operational
            // details that cannot safely be written as new Airtable options.
            'Description': orderItemDescription,
            'QTY': item.qty || 1,
            'Product Amount': item.amount || 0,
            'Quoted China Freight HKD': Number(item.freight) || 0,
            'Quoted Local Delivery HKD': Number(item.hongKongDelivery ?? item.deliveryCostReserve) || 0,
            'Quoted Profit HKD': Number(item.profit) || 0,
            'Estimated Package Units': Number(item.estimatedPackageUnits) || 0,
            'Local Delivery Override': Boolean(item.localDeliveryOverride),
            'Local Delivery Notes': safeStr(item.localDeliveryNotes),
            'Item Type': safeStr(item.itemType),
            ...(dimensionBasis ? { '尺寸基準': dimensionBasis } : {}),
            'For What': safeStr(item.forWhat),
            'Inter L': safeStr(item.interL),
            'Inter D': safeStr(item.interD),
            'Inter H': safeStr(item.interH),
            'No. of Levels': item.noOfLevels || null,
            'Level Heights': safeStr(item.levelHeights),
          };
          if (accArray.length > 0) fields['Accessories'] = accArray;
          if (item.outerL) fields['Outer L'] = safeStr(item.outerL);
          if (item.outerD) fields['Outer D'] = safeStr(item.outerD);
          if (item.outerH) fields['Outer H'] = safeStr(item.outerH);
          return { fields };
        });
        const createdOrderItems = await tableOrderItems.create(orderItemsPayload);
        itemsWithOrderItemIdentity = linkQuoteItemsToOrderItemRecords(items, createdOrderItems);
      }
    }

    // D. Update Quote. Serialize this Quote Items JSON write with image metadata
    // persistence and re-read the latest items so a just-finished image cannot
    // overwrite order identity (or vice versa).
    await quoteItemsMutationLock.run(quote.id, async () => {
      const latestQuote = await tableQuotes.find(quote.id);
      const latestItems = parseQuoteItems(latestQuote.fields['Quote Items JSON']);
      const linkedByItemId = new Map(itemsWithOrderItemIdentity
        .filter(item => isImmutableItemId(item.item_id))
        .map(item => [String(item.item_id).toLowerCase(), item.order_item_identity]));
      const mergedItems = latestItems.map((latestItem, index) => {
        const linkedIdentity = isImmutableItemId(latestItem.item_id)
          ? linkedByItemId.get(String(latestItem.item_id).toLowerCase())
          : itemsWithOrderItemIdentity[index]?.order_item_identity;
        return linkedIdentity ? { ...latestItem, order_item_identity: linkedIdentity } : latestItem;
      });
      await tableQuotes.update([{
        id: quote.id,
        fields: {
          'Converted Order No': internalOrderNo,
          'Converted Invoice No': invoiceNumber,
          'Order Ref': orderRecordId,
          'Customer': [customerRecordId],
          'Converted At': new Date().toISOString(),
          'Invoice Public Token': invoicePublicToken,
          'Quote Items JSON': JSON.stringify(mergedItems),
          'Status': 'Mark as Paid',
        }
      }]);
    });

    res.redirect(`/quotes?converted=${invoiceNumber}`);
    });
  } catch (error: any) {
    console.error(error);
    res.status(500).send(renderPage('Error', `<div class="alert alert-danger">Error converting quote: ${escapeHtml(error.message)}</div><a href="/quotes" class="btn btn-secondary" style="margin-top:10px;">Back</a>`));
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: GET /invoice/:token
// ═══════════════════════════════════════════════════════════════════════════
app.get(['/invoice/:token', '/i/:token'], async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    if (!acceptedPublicToken(token)) return publicDocumentNotFound(res);
    const records = await tableOrders.select({ filterByFormula: `{Invoice Public Token} = '${token}'` }).firstPage();
    if (records.length === 0) return publicDocumentNotFound(res);

    const order = records[0];
    const of = order.fields;
    const status = (of['Status'] as string) || 'Unpaid';
    const orderLanguage = await getOrderLanguageFromSourceQuote(of);
    const isEnglish = orderLanguage === 'English';
    const I = {
      invoiceTitle: isEnglish ? 'Invoice' : '發票',
      invoiceSubtitle: isEnglish ? '' : 'Invoice',
      invoiceNumber: isEnglish ? 'Invoice Number' : '發票編號',
      invoiceDate: isEnglish ? 'Invoice Date' : '發票日期',
      dueDate: isEnglish ? 'Due Date' : '付款日期',
      customerInfo: isEnglish ? 'Customer Information' : '客戶資料',
      name: isEnglish ? 'Name' : '姓名',
      phone: isEnglish ? 'Phone' : '電話',
      email: isEnglish ? 'Email' : '電郵',
      address: isEnglish ? 'Address' : '地址',
      items: isEnglish ? 'Items' : '產品項目',
      itemType: isEnglish ? 'Item Type' : '產品類型',
      dimensionBasis: isEnglish ? 'Dimension Basis' : '尺寸基準',
      forWhat: isEnglish ? 'For What' : '擺放物品',
      interL: isEnglish ? 'Internal L' : '內長',
      interD: isEnglish ? 'Internal D' : '內深',
      interH: isEnglish ? 'Internal H' : '內高',
      outerL: isEnglish ? 'Outer L' : '外長',
      outerD: isEnglish ? 'Outer D' : '外深',
      outerH: isEnglish ? 'Outer H' : '外高',
      levels: isEnglish ? 'Levels' : '層數',
      accessories: isEnglish ? 'Accessories' : '配件',
      description: isEnglish ? 'Description' : '描述',
      qty: isEnglish ? 'QTY' : '數量',
      amount: isEnglish ? 'Amount' : '金額',
      subtotal: isEnglish ? 'Subtotal' : '小計',
      delivery: isEnglish ? 'Delivery Arrangement' : '送貨安排',
      total: isEnglish ? 'Total' : '總額',
      balanceDue: isEnglish ? 'Balance Due' : '尚欠金額',
      selectedPayment: isEnglish ? 'Selected Payment Method' : '已選付款方式',
      notes: isEnglish ? 'Notes' : '備註',
      terms: isEnglish ? 'Terms and Conditions' : '條款及細則',
      paymentTerms: isEnglish ? 'Payment Terms' : '付款條款',
      thankYou: isEnglish ? 'Thank you for your business!' : '多謝您的訂購！',
      noItems: isEnglish ? 'No items' : '沒有產品項目'
    };

    // Customer info via Customer Ref
    let customer: Record<string, unknown> = {};
    const customerRef = (of['Customer'] as string[] | undefined) || (of['Customer Ref'] as string[] | undefined);
    if (customerRef && customerRef.length > 0) {
      const cr = await tableCustomers.find(customerRef[0]);
      if (cr) customer = cr.fields as Record<string, unknown>;
    }

    // Items — read from Source Quote's Quote Items JSON (same as Quote view)
    let items: any[] = [];
    let sourceQuoteFields: FieldSet | null = null;
    const sourceQuoteRef = (of['Source Quote Ref'] as string) || '';
    if (sourceQuoteRef) {
      const quoteRecords = await tableQuotes.select({ filterByFormula: `{Quote Number} = '${sourceQuoteRef}'` }).firstPage();
      if (quoteRecords.length > 0) {
        sourceQuoteFields = quoteRecords[0].fields;
        items = parseQuoteItems(sourceQuoteFields['Quote Items JSON']);
      }
    }
    items = await getConfirmedOrderItems(order.id, items);
    const quotationImagePresentations = await resolveQuotationImagePresentations(items, {
      enabled: QUOTATION_IMAGE_ENABLED,
      resolver: quotationImageRuntime.presentationResolver,
    });
    const hasLevels = items.some((item: any) => Number(item?.noOfLevels) > 0);
    const invoiceItemColumnCount = hasLevels ? 14 : 13;

    const itemRows = items.length === 0
      ? `<tr><td colspan="${invoiceItemColumnCount}" style="text-align:center;color:#9ca3af;">${I.noItems}</td></tr>`
      : items.map((item: any, idx: number) => {
          const internalDimensions = itemInternalDimensionLines(item);
          const itemHasLevels = Number(item?.noOfLevels) > 0;
          return `<tr>
            <td>${idx + 1}</td>
            <td>${escapeHtml(item.itemType) || '-'}<div class="dimension-basis-note">${escapeHtml(quoteItemDimensionNote(item, isEnglish, I.dimensionBasis))}</div></td>
            <td>${escapeHtml(item.forWhat) || '-'}</td>
            ${hasLevels ? `<td style="text-align:center;">${itemHasLevels ? item.noOfLevels : '-'}</td>` : ''}
            <td style="text-align:center;line-height:1.7;">${renderDimensionLines(internalDimensions.l)}</td>
            <td style="text-align:center;line-height:1.7;">${renderDimensionLines(internalDimensions.d)}</td>
            <td style="text-align:center;line-height:1.7;">${renderDimensionLines(internalDimensions.h)}</td>
            <td style="text-align:center;">${escapeHtml(formatDimensionWithUnit(item.outerL)) || '-'}</td>
            <td style="text-align:center;">${escapeHtml(formatDimensionWithUnit(item.outerD)) || '-'}</td>
            <td style="text-align:center;">${escapeHtml(formatDimensionWithUnit(item.outerH)) || '-'}</td>
            <td>${renderAccTags(item.accessories, item.customAccessories)}</td>
            <td>${escapeHtml(item.description) || '-'}</td>
            <td style="text-align:center;">${item.qty || 1}</td>
            <td style="text-align:right;">$${item.amount || 0}</td>
          </tr>${(() => {
            const presentation = quotationImagePresentations.get(String(item.item_id || ''));
            return renderOptionalQuotationImageRow(
              presentation,
              invoiceItemColumnCount,
              quotationImageDisclaimer(item, isEnglish, Boolean(presentation)),
            );
          })()}`;
        }).join('');

    const subtotal = (of['Product Amount'] as number) || 0;
    const discountRate = (of['Discount'] as number) ?? 1;
    const total =
      (of['Final Amount'] as number) ||
      Math.ceil(subtotal * discountRate);
    const discountAmount = Number(of['Discount Value HKD'] || 0) || Math.max(0, subtotal - total);
    const discountDisplayText = discountAmount > 0 ? buildDisplayDiscountText(of, isEnglish) : '';
    const deliveryDisplayText = buildDisplayDeliveryText(
      of,
      isEnglish,
      sourceQuoteFields?.['Valid Until']
    );
    const savedInvoiceTerms = String(of['Terms and Conditions'] || sourceQuoteFields?.['Terms and Conditions'] || DEFAULT_TERMS);
    const invoiceTerms = isEnglish && savedInvoiceTerms.trim() === DEFAULT_TERMS.trim()
      ? DEFAULT_TERMS_EN
      : savedInvoiceTerms;
    const balanceDue = status === 'Paid' ? 0 : total;

    const content = `
      <div class="doc-card">
        ${docHeader(I.invoiceTitle, I.invoiceSubtitle, isEnglish)}
        <div class="doc-body">

          <div class="info-grid info-grid-3" style="margin-bottom:16px;">
            <div class="info-block">
              <div class="lbl">${I.invoiceNumber}</div>
              <div class="val">${escapeHtml(of['Invoice Number'] as string)}</div>
            </div>
            <div class="info-block">
              <div class="lbl">${I.invoiceDate}</div>
              <div class="val-sm">${escapeHtml(of['Invoice Date'] as string)}</div>
            </div>
            <div class="info-block">
              <div class="lbl">${I.dueDate}</div>
              <div class="val-sm">${escapeHtml(of['Invoice Date'] as string)}</div>
            </div>
          </div>

          <div class="section">
            <div class="section-title">${I.customerInfo}</div>
            <div class="info-grid info-grid-2">
              <div class="info-block"><div class="lbl">${I.name}</div><div class="val-sm">${escapeHtml(customer['Customer Name'] as string || 'N/A')}</div></div>
              <div class="info-block"><div class="lbl">${I.phone}</div><div class="val-sm">${escapeHtml(customer['Phone'] as string || 'N/A')}</div></div>
              <div class="info-block"><div class="lbl">${I.email}</div><div class="val-sm">${escapeHtml(customer['Email'] as string || 'N/A')}</div></div>
              <div class="info-block"><div class="lbl">${I.address}</div><div class="val-sm">${escapeHtml(customer['Address'] as string || 'N/A')}</div></div>
            </div>
          </div>

          <div class="section">
            <div class="section-title">${I.items}</div>
            <div style="overflow-x:auto;">
              <table class="items-table invoice-items-table">
                <colgroup>
                  <col class="col-index">
                  <col class="col-item-type">
                  <col class="col-for-what">
                  ${hasLevels ? '<col class="col-levels">' : ''}
                  <col class="col-dimension"><col class="col-dimension"><col class="col-dimension">
                  <col class="col-dimension"><col class="col-dimension"><col class="col-dimension">
                  <col class="col-accessories"><col class="col-description"><col class="col-qty"><col class="col-amount">
                </colgroup>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>${I.itemType}</th>
                    <th>${I.forWhat}</th>
                    ${hasLevels ? `<th>${I.levels}</th>` : ''}
                    <th>${I.interL}</th>
                    <th>${I.interD}</th>
                    <th>${I.interH}</th>
                    <th>${I.outerL}</th>
                    <th>${I.outerD}</th>
                    <th>${I.outerH}</th>
                    <th>${I.accessories}</th>
                    <th>${I.description}</th>
                    <th>${I.qty}</th>
                    <th>${I.amount}</th>
                  </tr>
                </thead>
                <tbody>${itemRows}</tbody>
              </table>
            </div>
          </div>

          <div class="totals-box">
            <div class="row"><span>${I.subtotal}</span><span>$${subtotal.toFixed(2)}</span></div>
            ${discountAmount > 0 ? `<div class="row discount-row"><span>${escapeHtml(discountDisplayText)}</span><span>-$${discountAmount.toFixed(2)}</span></div>` : ''}
            ${deliveryDisplayText ? `<div class="row delivery-row"><span>${I.delivery}</span><span>${nl2br(deliveryDisplayText)}</span></div>` : ''}
            <div class="row total-row"><span>${I.total}</span><span>$${Math.ceil(total)}</span></div>
            <div class="row balance-row" style="color:${status === 'Paid' ? '#10b981' : '#ef4444'};">
              <span>${I.balanceDue}</span><span>$${Math.ceil(balanceDue)}</span>
            </div>
          </div>

          ${of['Payment Method'] ? `<div class="section" style="margin-top:16px;"><div class="section-title">${I.selectedPayment}</div><p style="font-size:13px;">${escapeHtml(of['Payment Method'] as string)}</p></div>` : ''}
          ${renderPaymentMethodHtml(isEnglish)}
          ${of['Notes'] ? `<div class="section" style="margin-top:16px;"><div class="section-title">${I.notes}</div><p style="font-size:13px;">${nl2br(of['Notes'])}</p></div>` : ''}
          <div class="section"><div class="section-title">${I.terms}</div><p style="font-size:12px;color:#374151;">${nl2br(invoiceTerms)}</p></div>
          <div class="section"><div class="section-title">${I.paymentTerms}</div><p style="font-size:12px;color:#374151;">${nl2br(isEnglish ? DEFAULT_PAYMENT_TERMS_EN : DEFAULT_PAYMENT_TERMS)}</p></div>

          <div class="thank-you">${I.thankYou}</div>
        </div>
      </div>
    `;

    res.send(renderPage(`${isEnglish ? 'Invoice' : '發票'} ${of['Invoice Number']}`, content));
  } catch (error: any) {
    logSafeError('Public invoice rendering failed.', error);
    res.status(500).send(renderPage('Error', '<div class="alert alert-danger">Unable to open this document.</div>'));
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: POST /admin/invoice/:token/mark-paid
// ═══════════════════════════════════════════════════════════════════════════
const ORDER_AMOUNT_RECEIVED_FIELD = 'Amount Received HKD';
const ORDER_OUTSTANDING_FIELD = 'Outstanding HKD';
const ORDER_PAYMENT_AUDIT_FIELD = 'Payment Audit Log';
const orderPaymentLock = new InProcessQuoteItemsLock();
const receiptSequenceLock = new InProcessQuoteItemsLock();

const requireOrderPaymentSchema = async (): Promise<void> => {
  const tables = await getAirtableMetadataTables();
  const table = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_ORDERS, 'Order_2026');
  if (!table) throw new Error('order-payment-schema-missing-table');
  const expected = new Map<string, string>([
    [ORDER_AMOUNT_RECEIVED_FIELD, 'currency'],
    [ORDER_OUTSTANDING_FIELD, 'formula'],
    [ORDER_PAYMENT_AUDIT_FIELD, 'multilineText'],
    ['Payment Method', 'singleLineText'],
  ]);
  for (const [name, type] of expected) {
    const field = table.fields.find(candidate => candidate.name === name);
    if (!field || field.type !== type) throw new Error(`order-payment-schema-invalid-${name}`);
  }
  const status = table.fields.find(candidate => candidate.name === 'Status');
  const choices = new Set((status?.options?.choices || []).map((choice: any) => String(choice.name)));
  if (!status || status.type !== 'singleSelect' || !['Unpaid', 'Partially Paid', 'Paid'].every(choice => choices.has(choice))) {
    throw new Error('order-payment-status-options-invalid');
  }
};

type ExpenseReceiptSchema = { attachmentFieldId: string };
const expenseReceiptUploadLock = new InProcessQuoteItemsLock();

const requireExpenseReceiptSchema = async (): Promise<ExpenseReceiptSchema> => {
  const tables = await getAirtableMetadataTables();
  const table = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_BUSINESS_EXPENSES, 'Business Expenses');
  if (!table) throw new Error('expense-receipt-schema-missing-table');
  const expected = new Map<string, string>([
    [EXPENSE_RECEIPT_FIELD, 'multipleAttachments'],
    [EXPENSE_RECEIPT_SHA_FIELD, 'singleLineText'],
    [EXPENSE_RECEIPT_UPLOAD_ID_FIELD, 'singleLineText'],
  ]);
  for (const [name, type] of expected) {
    const field = table.fields.find(candidate => candidate.name === name);
    if (!field || field.type !== type) throw new Error(`expense-receipt-schema-invalid-${name}`);
  }
  const attachment = table.fields.find(candidate => candidate.name === EXPENSE_RECEIPT_FIELD)!;
  if (!attachment.id && !LOCAL_QUOTE_FIXTURE) throw new Error('expense-receipt-schema-missing-field-id');
  return { attachmentFieldId: attachment.id || 'fld_local_expense_receipt' };
};

app.post('/admin/invoice/:token/mark-paid', requireAdmin, requireSameOrigin, async (req: Request, res: Response) => {
  try {
    if (!safeEqual(String(req.body.csrf || ''), getOwnerFormToken())) {
      return res.status(403).type('text/plain').send('Invalid form token.');
    }
    const paymentMethod = validateReceiptPaymentMethod(req.body.payment_method);
    const { token } = req.params;
    if (!acceptedPublicToken(token)) return publicDocumentNotFound(res);
    const records = await tableOrders.select({ filterByFormula: `{Invoice Public Token} = '${token}'` }).firstPage();
    if (records.length === 0) return publicDocumentNotFound(res);
    const paymentRequestId = validateOrderPaymentRequestId(req.body.payment_request_id);
    await requireOrderPaymentSchema();
    const initialOrder = records[0];
    await receiptSequenceLock.run('receipt-sequence', () => orderPaymentLock.run(initialOrder.id, async () => {
      const order = await tableOrders.find(initialOrder.id);
      const fields = order.fields as FieldSet;
      if (isCancelledOrder(fields)) throw new Error('order-payment-cancelled');
      // A stale/replayed dashboard form cannot create another Receipt or add a
      // second revenue event, even when it carries a different request ID.
      if (hasIssuedReceipt(fields)) return;

      const paidAt = new Date().toISOString();
      const payDate = getHongKongDate();
      const plan = planFullReceipt({
        total: fields['Final Amount'],
        log: fields[ORDER_PAYMENT_AUDIT_FIELD],
        requestId: paymentRequestId,
        paidAt,
      });
      const receiptNumber = String(fields['Receipt Number'] || '').trim()
        || await getNextNumber(tableOrders, 'Receipt Number', 'RCPT');
      const receiptToken = String(fields['Receipt Public Token'] || '').trim() || generateToken();

      // Airtable applies one record update atomically: Receipt identity, full
      // received total, paid status/date and idempotency log share one write.
      const updates: FieldSet = {
        [ORDER_AMOUNT_RECEIVED_FIELD]: plan.receivedCents / 100,
        [ORDER_PAYMENT_AUDIT_FIELD]: plan.log,
        'Pay Date': payDate,
        'Payment Method': paymentMethod,
        'Status': 'Paid',
        'Receipt Number': receiptNumber,
        'Receipt Public Token': receiptToken,
      };
      await tableOrders.update([{ id: order.id, fields: updates }]);

      const verified = await tableOrders.find(order.id);
      if (
        toHkdCents(verified.fields[ORDER_AMOUNT_RECEIVED_FIELD]) !== plan.receivedCents
        || String(verified.fields['Status'] || '') !== 'Paid'
        || String(verified.fields['Pay Date'] || '') !== payDate
        || String(verified.fields['Payment Method'] || '') !== paymentMethod
        || String(verified.fields['Receipt Number'] || '') !== receiptNumber
        || String(verified.fields['Receipt Public Token'] || '') !== receiptToken
        || !paymentLogHasRequest(verified.fields[ORDER_PAYMENT_AUDIT_FIELD], paymentRequestId)
      ) throw new Error('order-payment-write-verification-failed');

      const orderMonth = getOrderFinanceMonth(
        verified.fields['Internal 1 Order No'] || verified.fields['Internal Order No']
      );
      if (orderMonth) {
        try {
          await syncMonthlyFinance(orderMonth);
        } catch (error) {
          logSafeError('Receipt was recorded but Monthly Finance refresh will retry.', error);
        }
      }
    }));
    res.redirect('/quotes');
  } catch (error: any) {
    logSafeError('Order payment update rejected.', error);
    const message = '未有建立收據；請重新整理後再試一次。';
    res.status(400).send(renderPage('Receipt not created', `<div class="alert alert-danger">${message}</div><a href="/quotes" class="btn btn-secondary" style="margin-top:10px;">Back</a>`));
  }
});

type ReceiptAuditRecord = { id: string; fields: FieldSet };

const loadReceiptAuditRecords = async (): Promise<ReceiptAuditRecord[]> => {
  const fields = [
    'Final Amount', ORDER_AMOUNT_RECEIVED_FIELD, 'Status', 'Pay Date',
    'Receipt Number', 'Receipt Public Token', ORDER_PAYMENT_AUDIT_FIELD,
    'Internal 1 Order No', 'Internal Order No',
  ];
  const records = await tableOrders.select({ fields }).all();
  return records.map(record => ({ id: record.id, fields: record.fields }));
};

const receiptAuditResultFromQuery = (query: Request['query']): string => {
  if (query.done !== '1') return '';
  const integer = (name: string): number => Math.max(0, Number.parseInt(String(query[name] || '0'), 10) || 0);
  return `<div class="alert alert-success">Backfill完成：created ${integer('created')}／updated ${integer('updated')}／deduped ${integer('deduped')}／backup ${integer('backup')}／errors ${integer('errors')}</div>`;
};

app.get('/admin/receipts/audit', requireAdmin, async (req: Request, res: Response) => {
  try {
    await requireOrderPaymentSchema();
    const audit = auditReceiptBackfill(await loadReceiptAuditRecords());
    const content = `<div class="doc-card"><div class="doc-body">
      ${receiptAuditResultFromQuery(req.query)}
      <div class="section-title">Receipt匿名一致性Audit</div>
      <p>只顯示統計數字；不回傳客戶資料、Order編號、record ID、token或付款證明。</p>
      <div class="info-grid info-grid-2">
        <div class="info-block"><div class="lbl">已有Receipt</div><div class="val">${audit.receiptCount}</div></div>
        <div class="info-block"><div class="lbl">實收blank／0</div><div class="val">${audit.missingOrZeroReceived}</div></div>
        <div class="info-block"><div class="lbl">manual amount與Receipt total不一致</div><div class="val">${audit.manualAmountMismatch}</div></div>
        <div class="info-block"><div class="lbl">Status不一致</div><div class="val">${audit.statusMismatch}</div></div>
        <div class="info-block"><div class="lbl">缺Pay Date（安全阻擋）</div><div class="val">${audit.missingPayDate}</div></div>
        <div class="info-block"><div class="lbl">可安全backfill</div><div class="val">${audit.eligible}</div></div>
        <div class="info-block"><div class="lbl">exact deduped</div><div class="val">${audit.exactDeduped}</div></div>
        <div class="info-block"><div class="lbl">blocked</div><div class="val">${audit.blocked}</div></div>
      </div>
      <p style="margin-top:16px;">優先級：已簽發Receipt full total ＞ 舊manual Amount Received。Backfill只處理有正數Invoice total及原有Pay Date的Receipt；每筆先把舊amount／status／date寫入去識別化audit backup，再以exact marker防重。</p>
      ${audit.eligible > 0 ? `<form method="POST" action="/admin/receipts/backfill" onsubmit="return confirm('確認只按上面匿名audit結果執行Receipt full-total backfill？')">
        <input type="hidden" name="csrf" value="${getOwnerFormToken()}">
        <button class="btn btn-primary" type="submit">執行安全Backfill</button>
      </form>` : '<div class="alert alert-success">冇需要backfill嘅安全項目。</div>'}
      <a class="btn btn-outline" href="/quotes" style="margin-top:12px;">返回Dashboard</a>
    </div></div>`;
    res.send(renderPage('Receipt匿名Audit', content));
  } catch (error) {
    logSafeError('Receipt audit failed.', error);
    res.status(500).send(renderPage('Receipt audit failed', '<div class="alert alert-danger">Audit未能完成；沒有資料被修改。</div>'));
  }
});

app.post('/admin/receipts/backfill', requireAdmin, requireSameOrigin, async (req: Request, res: Response) => {
  if (!safeEqual(String(req.body.csrf || ''), getOwnerFormToken())) {
    return res.status(403).type('text/plain').send('Invalid form token.');
  }
  let updated = 0;
  let deduped = 0;
  let backups = 0;
  let errors = 0;
  const applied: Array<{ id: string; before: FieldSet; after: FieldSet }> = [];
  try {
    await requireOrderPaymentSchema();
    const initial = await loadReceiptAuditRecords();
    const candidates = initial.filter(record => makeReceiptBackfillUpdate(record, new Date().toISOString()));
    const affectedMonths = new Set<string>();
    for (const candidate of candidates) {
      const current = await tableOrders.find(candidate.id);
      const action = makeReceiptBackfillUpdate(
        { id: current.id, fields: current.fields },
        new Date().toISOString(),
      );
      if (!action) {
        if (auditReceiptBackfill([{ id: current.id, fields: current.fields }]).exactDeduped > 0) deduped += 1;
        continue;
      }
      // Airtable clears a previously blank field with null at runtime, while
      // its published FieldSet type omits null.  Keep the exact pre-write
      // values for rollback and narrow only at the API boundary.
      const before = {
        [ORDER_AMOUNT_RECEIVED_FIELD]: current.fields[ORDER_AMOUNT_RECEIVED_FIELD] ?? null,
        'Status': current.fields['Status'] ?? null,
        [ORDER_PAYMENT_AUDIT_FIELD]: current.fields[ORDER_PAYMENT_AUDIT_FIELD] ?? null,
      } as unknown as FieldSet;
      await tableOrders.update([{ id: current.id, fields: action.fields as FieldSet }]);
      const verified = await tableOrders.find(current.id);
      const totalCents = toHkdCents(verified.fields['Final Amount']);
      if (
        toHkdCents(verified.fields[ORDER_AMOUNT_RECEIVED_FIELD]) !== totalCents
        || String(verified.fields['Status'] || '') !== 'Paid'
        || !String(verified.fields[ORDER_PAYMENT_AUDIT_FIELD] || '').includes(`${action.marker}|`)
      ) throw new Error('receipt-backfill-verification-failed');
      applied.push({ id: current.id, before, after: action.fields as FieldSet });
      updated += 1;
      backups += 1;
      const month = getOrderFinanceMonth(
        verified.fields['Internal 1 Order No'] || verified.fields['Internal Order No']
      );
      if (month) affectedMonths.add(month);
    }
    for (const month of affectedMonths) await syncMonthlyFinance(month);
  } catch (error) {
    errors += 1;
    logSafeError('Receipt backfill failed; rolling back verified writes.', error);
    for (const item of applied.reverse()) {
      try {
        const current = await tableOrders.find(item.id);
        const stillMatches = Object.entries(item.after).every(([field, value]) =>
          JSON.stringify(current.fields[field] ?? null) === JSON.stringify(value ?? null));
        if (!stillMatches) throw new Error('receipt-backfill-rollback-concurrent-change');
        await tableOrders.update([{ id: item.id, fields: item.before }]);
      } catch (rollbackError) {
        errors += 1;
        logSafeError('Receipt backfill rollback failed.', rollbackError);
      }
    }
    updated = 0;
    backups = 0;
  }
  const params = new URLSearchParams({
    done: '1', created: '0', updated: String(updated), deduped: String(deduped),
    backup: String(backups), errors: String(errors),
  });
  return res.redirect(303, `/admin/receipts/audit?${params.toString()}`);
});

// ═══════════════════════════════════════════════════════════════════════════
// ROUTE: GET /receipt/:token
// ═══════════════════════════════════════════════════════════════════════════
app.get(['/receipt/:token', '/r/:token'], async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    if (!acceptedPublicToken(token)) return publicDocumentNotFound(res);
    const records = await tableOrders.select({ filterByFormula: `{Receipt Public Token} = '${token}'` }).firstPage();
    if (records.length === 0) return publicDocumentNotFound(res);

    const order = records[0];
    const of = order.fields;
    const orderLanguage = await getOrderLanguageFromSourceQuote(of);
    const isEnglish = orderLanguage === 'English';
    const R = {
      receiptTitle: isEnglish ? 'Receipt' : '收據',
      receiptSubtitle: isEnglish ? '' : 'Receipt',
      receiptNumber: isEnglish ? 'Receipt Number' : '收據編號',
      paidDate: isEnglish ? 'Paid Date' : '付款日期',
      relatedInvoice: isEnglish ? 'Related Invoice' : '相關發票',
      customerInfo: isEnglish ? 'Customer Information' : '客戶資料',
      name: isEnglish ? 'Name' : '姓名',
      phone: isEnglish ? 'Phone' : '電話',
      email: isEnglish ? 'Email' : '電郵',
      address: isEnglish ? 'Address' : '地址',
      paymentDetails: isEnglish ? 'Payment Details' : '付款詳情',
      paidInFull: isEnglish ? 'Paid in full' : '已全數付款',
      via: isEnglish ? 'via' : '付款方式：',
      thankYou: isEnglish ? 'Thank you for your payment!' : '多謝您的付款！'
    };

    // Customer info via Customer Ref
    let customer: Record<string, unknown> = {};
    const customerRef = (of['Customer'] as string[] | undefined) || (of['Customer Ref'] as string[] | undefined);
    if (customerRef && customerRef.length > 0) {
      const cr = await tableCustomers.find(customerRef[0]);
      if (cr) customer = cr.fields as Record<string, unknown>;
    }

    const subtotal = (of['Product Amount'] as number) || 0;
    const discountRate = (of['Discount'] as number) ?? 1;
    const total = (of['Final Amount'] as number) || Math.ceil(subtotal * discountRate);

    const content = `
      <div class="doc-card">
        ${docHeader(R.receiptTitle, R.receiptSubtitle, isEnglish)}
        <div class="doc-body">

          <div class="info-grid info-grid-3" style="margin-bottom:16px;">
            <div class="info-block">
              <div class="lbl">${R.receiptNumber}</div>
              <div class="val">${escapeHtml(of['Receipt Number'] as string)}</div>
            </div>
            <div class="info-block">
              <div class="lbl">${R.paidDate}</div>
              <div class="val-sm">${escapeHtml(of['Pay Date'] as string)}</div>
            </div>
            <div class="info-block">
              <div class="lbl">${R.relatedInvoice}</div>
              <div class="val-sm">${escapeHtml(of['Invoice Number'] as string)}</div>
            </div>
          </div>

          <div class="section">
            <div class="section-title">${R.customerInfo}</div>
            <div class="info-grid info-grid-2">
              <div class="info-block"><div class="lbl">${R.name}</div><div class="val-sm">${escapeHtml(customer['Customer Name'] as string || 'N/A')}</div></div>
              <div class="info-block"><div class="lbl">${R.phone}</div><div class="val-sm">${escapeHtml(customer['Phone'] as string || 'N/A')}</div></div>
              <div class="info-block"><div class="lbl">${R.email}</div><div class="val-sm">${escapeHtml(customer['Email'] as string || 'N/A')}</div></div>
              <div class="info-block"><div class="lbl">${R.address}</div><div class="val-sm">${escapeHtml(customer['Address'] as string || 'N/A')}</div></div>
            </div>
          </div>

          <div class="section">
            <div class="section-title">${R.paymentDetails}</div>
            <div style="background:#f0fdf4;border:1px solid #6ee7b7;border-radius:6px;padding:20px;text-align:center;">
              <div style="font-size:13px;color:#065f46;margin-bottom:6px;">${R.paidInFull}</div>
              <div style="font-size:32px;font-weight:700;color:#10b981;">$${Math.ceil(total)}</div>
              ${of['Payment Method'] ? `<div style="margin-top:8px;color:#374151;font-size:14px;">${R.via} ${escapeHtml(of['Payment Method'] as string)}</div>` : ''}
            </div>
          </div>

          <div class="thank-you">${R.thankYou}</div>
        </div>
      </div>
    `;

    res.send(renderPage(`${isEnglish ? 'Receipt' : '收據'} ${of['Receipt Number']}`, content));
  } catch (error: any) {
    logSafeError('Public receipt rendering failed.', error);
    res.status(500).send(renderPage('Error', '<div class="alert alert-danger">Unable to open this document.</div>'));
  }
});

// ─── Owner-only: pending supplier costs and finance sync ────────────────────
const getOwnerFormToken = (): string =>
  crypto.createHash('sha256').update(`${getAdminCredentials().password}:supplier-costs`).digest('hex');

const formatOwnerMoney = (value: number): string =>
  `HK$${(Number(value) || 0).toLocaleString('en-HK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const previousMonth = (month: string): string => {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};

const DRIVER_PAID_FIELD = 'Driver Paid Total HKD';
const DRIVER_STATUS_FIELD = 'Driver Payment Status';
const DRIVER_LAST_PAID_FIELD = 'Driver Last Paid At';
const DRIVER_PAYMENT_LOG_FIELD = 'Driver Payment Log';
const DRIVER_PAYMENT_DIFFERENCE_FIELD = 'Driver Payment Difference HKD';
const driverPaymentLock = new InProcessQuoteItemsLock();

type FinanceRecord = { id: string; fields: FieldSet };

const requireDriverPaymentSchema = async (): Promise<void> => {
  const tables = await getAirtableMetadataTables();
  const table = findMetadataTable(tables, options.environment.AIRTABLE_TABLE_CHINA_SHIPMENTS, 'China Shipments');
  if (!table) throw new Error('driver-payment-schema-missing-table');
  const expected = new Map<string, string>([
    [DRIVER_PAID_FIELD, 'currency'],
    [DRIVER_STATUS_FIELD, 'singleSelect'],
    [DRIVER_LAST_PAID_FIELD, 'dateTime'],
    [DRIVER_PAYMENT_LOG_FIELD, 'multilineText'],
    [DRIVER_PAYMENT_DIFFERENCE_FIELD, 'currency'],
  ]);
  for (const [name, type] of expected) {
    const field = table.fields.find(item => item.name === name);
    if (!field || field.type !== type) throw new Error(`driver-payment-schema-invalid:${name}`);
    if (name === DRIVER_STATUS_FIELD) {
      const choices = new Set(field.options?.choices?.map(choice => choice.name) || []);
      if (!['未付款', '部分付款', '已付款', '超付'].every(choice => choices.has(choice))) {
        throw new Error('driver-payment-schema-invalid:status-choices');
      }
    }
  }
};

const getShipmentDriverOrders = (
  shipment: FinanceRecord,
  orderItemsById: Map<string, FinanceRecord>,
  ordersById: Map<string, FinanceRecord>,
  firstShipmentByOrderId?: ReadonlyMap<string, string>,
): FinanceRecord[] => {
  const linkedItemIds = Array.isArray(shipment.fields['Order Items'])
    ? shipment.fields['Order Items'] as string[]
    : [];
  const linkedOrderIds = new Set<string>();
  for (const itemId of linkedItemIds) {
    const item = orderItemsById.get(itemId);
    const itemOrderIds = Array.isArray(item?.fields['Order']) ? item.fields['Order'] as string[] : [];
    itemOrderIds.forEach(orderId => linkedOrderIds.add(orderId));
  }
  return Array.from(linkedOrderIds)
    .map(orderId => ordersById.get(orderId))
    .filter((record): record is FinanceRecord => Boolean(record))
    .filter(record => usesQuotedDeliveryDriverShare(
      record.fields['Internal 1 Order No'] || record.fields['Internal Order No']
    ))
    .filter(record => getOrderAmountReceived(record.fields) > 0)
    .filter(record => !firstShipmentByOrderId || firstShipmentByOrderId.get(record.id) === shipment.id);
};

const buildFirstShipmentByOrderId = (
  shipments: readonly { id: string; fields: FieldSet }[],
  orderItemsById: Map<string, FinanceRecord>,
  ordersById: Map<string, FinanceRecord>,
): Map<string, string> => buildFirstDriverShipmentByOrder(shipments.map(shipment => ({
  shipmentId: shipment.id,
  shipmentDate: String(shipment.fields['Shipment Date'] || '9999-12-31'),
  orderIds: getShipmentDriverOrders(
    { id: shipment.id, fields: shipment.fields }, orderItemsById, ordersById,
  ).map(order => order.id),
})));

const getDriverBatchPayableCents = (orders: FinanceRecord[]): number =>
  orders.reduce((sum, order) => sum + toHkdCents(getDriverPayable(order.fields)), 0);

const buildDriverPaidByOrderId = (
  shipments: readonly { id: string; fields: FieldSet }[],
  orderItemsById: Map<string, FinanceRecord>,
  ordersById: Map<string, FinanceRecord>,
): Map<string, number> => {
  const result = new Map<string, number>();
  const firstShipmentByOrderId = buildFirstShipmentByOrderId(shipments, orderItemsById, ordersById);
  for (const shipment of shipments) {
    const linkedOrders = getShipmentDriverOrders(
      { id: shipment.id, fields: shipment.fields }, orderItemsById, ordersById, firstShipmentByOrderId,
    ).sort((a, b) => a.id.localeCompare(b.id));
    const totalPayableCents = getDriverBatchPayableCents(linkedOrders);
    const paidCents = Math.min(Math.max(0, toHkdCents(shipment.fields[DRIVER_PAID_FIELD])), totalPayableCents);
    if (paidCents <= 0 || totalPayableCents <= 0) continue;

    const allocations = linkedOrders.map(order => {
      const payableCents = toHkdCents(getDriverPayable(order.fields));
      return {
        order,
        payableCents,
        allocatedCents: Math.floor((paidCents * payableCents) / totalPayableCents),
      };
    });
    let remainder = paidCents - allocations.reduce((sum, item) => sum + item.allocatedCents, 0);
    for (const item of allocations) {
      if (remainder <= 0) break;
      if (item.allocatedCents < item.payableCents) {
        item.allocatedCents += 1;
        remainder -= 1;
      }
    }
    for (const item of allocations) {
      result.set(item.order.id, (result.get(item.order.id) || 0) + (item.allocatedCents / 100));
    }
  }
  return result;
};

app.get('/admin/analytics/purchase-cycles', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { from, to } = validateAggregateDateRange(req.query.from, req.query.to);
    const [inquiries, quotes, orders] = await Promise.all([
      tableInquiries.select({ fields: ['Inquiry Date', 'Channel'] }).all(),
      tableQuotes.select({ fields: ['Quote Date', 'Inquiry'] }).all(),
      tableOrders.select({ fields: ['Pay Date', 'Status'] }).all(),
    ]);
    return res.json(buildPurchaseCycleAggregate({ from, to, inquiries, quotes, orders }));
  } catch (error) {
    if (error instanceof Error && error.message === 'invalid-date-range') {
      return res.status(400).json({ error: 'Use a valid YYYY-MM-DD range of at most 366 days.' });
    }
    logSafeError('Purchase-cycle aggregate failed.', error);
    return res.status(500).json({ error: 'Unable to calculate the aggregate.' });
  }
});

app.get('/admin/dashboard', requireAdmin, async (req: Request, res: Response) => {
  try {
    const selectedMonth = String(req.query.month || getHongKongMonth());
    monthBounds(selectedMonth);
    const expenseReceiptState = String(req.query.expenseReceipt || '');
    const expenseReceiptNotice = expenseReceiptState === 'saved'
      ? '<div class="owner-ok">單據已安全存入Airtable待整理；金額暫為HK$0，未影響損益。</div>'
      : expenseReceiptState === 'duplicate'
        ? '<div class="owner-ok">同一張單據已存在，今次冇重複新增。</div>'
        : expenseReceiptState === 'error'
          ? '<div class="owner-alert">單據未有上傳，資料冇改動。請確認檔案係5MB或以下嘅圖片／PDF後再試。</div>'
          : '';

    // Refresh Airtable's Monthly Finance row before presenting the live figures.
    await syncMonthlyFinance(selectedMonth);

    const [orders, marketing, expenses, checklist, orderItems, chinaShipments] = await Promise.all([
      tableOrders.select().all(),
      tableMarketingSpend.select().all(),
      tableBusinessExpenses.select().all(),
      tableExpenseChecklist.select().all(),
      tableOrderItems.select().all(),
      tableChinaShipments.select().all(),
    ]);

    const ordersById = new Map<string, FinanceRecord>(orders.map(record => [record.id, { id: record.id, fields: record.fields }]));
    const orderItemsById = new Map<string, FinanceRecord>(orderItems.map(record => [record.id, { id: record.id, fields: record.fields }]));
    const driverPaidByOrderId = buildDriverPaidByOrderId(chinaShipments, orderItemsById, ordersById);

    const finance = calculateOwnerFinanceSummary({
      month: selectedMonth,
      orders,
      marketing,
      expenses,
      getOrderMonth: fields => getOrderFinanceMonth(
        fields['Internal 1 Order No'] || fields['Internal Order No']
      ),
      getDriverPayable: fields => getDriverPayable(fields as FieldSet),
      getDriverPaid: record => driverPaidByOrderId.get(record.id) || 0,
      getOutstandingFinanceStatus: fields => getOutstandingFinanceStatus(fields as FieldSet),
    });

    const monthOrders = finance.confirmedOrders
      .sort((a, b) => String(a.fields['Internal 1 Order No'] || a.fields['Internal Order No'])
        .localeCompare(String(b.fields['Internal 1 Order No'] || b.fields['Internal Order No'])));
    const monthExpenses = Array.from(new Map(
      [...finance.operatingExpenses, ...finance.cashExpenses].map(record => [record.id, record]),
    ).values());
    const totals = {
      revenue: finance.revenue,
      supplier: finance.supplier,
      china: finance.china,
      deliveryPayable: finance.deliveryPayable,
      deliveryPaid: finance.deliveryPaid,
      reissue: finance.reissue,
      pending: finance.pendingCostOrders,
      adOrders: finance.adOrders,
    };
    const marketingSpend = finance.marketingSpend;
    const businessExpenses = finance.businessExpenses;
    const cashBusinessExpenses = finance.cashBusinessExpenses;
    const orderCosts = finance.cashOrderCosts;
    const grossProfit = finance.cashOrderGrossProfit;
    const operatingProfit = finance.currentMonthOperatingProfit;
    const cashOutflow = finance.currentMonthCashOutflow;
    const accrualGrossProfit = finance.orderGrossProfit;
    const accrualNetProfit = finance.netProfit;
    const margin = finance.margin;

    const orderItemsByOrderId = new Map<string, FinanceRecord[]>();
    for (const item of orderItems) {
      const linkedOrderIds = Array.isArray(item.fields['Order']) ? item.fields['Order'] as string[] : [];
      for (const orderId of linkedOrderIds) {
        const existing = orderItemsByOrderId.get(orderId) || [];
        existing.push({ id: item.id, fields: item.fields });
        orderItemsByOrderId.set(orderId, existing);
      }
    }
    const costBreakdowns = finance.monthOrders
      .filter(record => !isCancelledOrder(record.fields))
      .sort((a, b) => String(a.fields['Internal 1 Order No'] || a.fields['Internal Order No'])
        .localeCompare(String(b.fields['Internal 1 Order No'] || b.fields['Internal Order No'])))
      .map(record => calculateOwnerOrderCostBreakdown({
        order: record,
        items: orderItemsByOrderId.get(record.id) || [],
        driverPayable: getDriverPayable(record.fields as FieldSet),
        driverPaid: driverPaidByOrderId.get(record.id) || 0,
        outstandingFinanceStatus: getOutstandingFinanceStatus(record.fields as FieldSet),
      }));
    const costCoverage = summarizeOwnerOrderCostCoverage(costBreakdowns);
    const costBreakdownRows = costBreakdowns.map(breakdown => {
      const profitLabel = breakdown.cashProfit === null
        ? '未收款，不計入盈利'
        : `截至目前現金毛利 ${formatOwnerMoney(breakdown.cashProfit)}`;
      const warningHtml = breakdown.warnings.length
        ? `<div class="owner-cost-warning">${breakdown.warnings.map(escapeHtml).join('｜')}</div>`
        : '<div class="owner-cost-complete">成本資料已齊</div>';
      const reserveReference = breakdown.quotedReserveProfit === null
        ? ''
        : `<div><span>如按報價中國運費預留</span><strong>${formatOwnerMoney(breakdown.quotedReserveProfit)}</strong><small>只供暫估，唔係實際盈利</small></div>`;
      return `<details class="owner-cost-detail">
        <summary><span><strong>${escapeHtml(breakdown.orderNo)}</strong><small>Source Quote ${escapeHtml(breakdown.sourceQuoteRef || '未填')}｜${breakdown.itemCount} items</small></span><span>${profitLabel}</span></summary>
        <div class="owner-cost-grid">
          <div><span>報價手動Profit</span><strong>${formatOwnerMoney(breakdown.quotedProfit)}</strong><small>${breakdown.itemCount} items合計</small></div>
          <div><span>全單優惠</span><strong>−${formatOwnerMoney(breakdown.quoteDiscount)}</strong></div>
          <div><span>報價中國運費預留</span><strong>${formatOwnerMoney(breakdown.quotedChinaFreight)}</strong></div>
          <div><span>報價香港送貨預留</span><strong>${formatOwnerMoney(breakdown.quotedLocalDelivery)}</strong></div>
          <div><span>實收收入</span><strong>${formatOwnerMoney(breakdown.received)}</strong></div>
          <div><span>實付小糖貨款</span><strong>${breakdown.supplierEntered ? formatOwnerMoney(breakdown.actualSupplier) : '— 未付款'}</strong><small>blank／0不扣現金淨利</small></div>
          <div><span>實付中國運費</span><strong>${breakdown.chinaFreightEntered ? formatOwnerMoney(breakdown.actualChinaFreight) : '— 未付款'}</strong><small>報價預留不當實付</small></div>
          <div><span>香港運費應付</span><strong>${formatOwnerMoney(breakdown.driverPayable)}</strong><small>未付部分不扣現金淨利</small></div>
          <div><span>實付香港運費</span><strong>${breakdown.driverPaid > 0 ? formatOwnerMoney(breakdown.driverPaid) : '— 未付款'}</strong></div>
          <div><span>補寄成本</span><strong>${formatOwnerMoney(breakdown.reissue)}</strong></div>
          <div class="owner-cost-profit"><span>截至目前現金毛利</span><strong>${breakdown.cashProfit === null ? '—' : formatOwnerMoney(breakdown.cashProfit)}</strong></div>
          <div><span>預計／權責毛利（上限）</span><strong>${breakdown.provisionalActualProfit === null ? '—' : formatOwnerMoney(breakdown.provisionalActualProfit)}</strong><small>包括應付，唔等於已付現金</small></div>
          ${reserveReference}
        </div>
        ${warningHtml}
      </details>`;
    }).join('');

    const campaignCounts = new Map<string, number>();
    for (const record of monthOrders) {
      const fields = record.fields;
      const source = String(fields['Campaign / Source Detail'] || '').trim()
        || (fields['Is Ad Attributed Order'] ? '廣告來源未填' : '非廣告／未填寫');
      campaignCounts.set(source, (campaignCounts.get(source) || 0) + 1);
    }
    const campaignRows = Array.from(campaignCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([source, count]) => {
        const percent = monthOrders.length ? Math.round((count / monthOrders.length) * 100) : 0;
        return `<tr><td><strong>${escapeHtml(source)}</strong></td><td>${count}</td><td><div class="owner-bar"><span style="width:${percent}%"></span></div><small>${percent}%</small></td></tr>`;
      }).join('');

    const activeChecklist = checklist.filter(record => {
      const fields = record.fields;
      return fields['Auto Post Monthly'] && String(fields['Active'] || '').trim().toLowerCase() !== 'no';
    });
    const expenseNames = new Set(monthExpenses.map(record => String(record.fields['Expense Name'] || '').trim().toLowerCase()));
    const missingExpenses = activeChecklist
      .map(record => String(record.fields['Expense Name'] || '').trim())
      .filter(name => name && !expenseNames.has(name.toLowerCase()));
    const hasGoogleAdsActivity = finance.allocatedMarketing.some(record =>
      /google/i.test(`${String(record.fields['Campaign Name'] || '')} ${String(record.fields['Channel'] || '')}`),
    );
    const googleAdsStatementPending = selectedMonth === '2026-08' && !hasGoogleAdsActivity;
    const expenseRows = monthExpenses
      .sort((a, b) => String(a.fields['Expense Date'] || '').localeCompare(String(b.fields['Expense Date'] || '')))
      .map(record => {
        const fields = record.fields;
        const rawStatus = String(fields['Status'] || '').trim().toLowerCase();
        const notes = String(fields['Notes'] || '');
        const status = /(?:usd|estimated|estimate|7\.8|匯率)/i.test(notes)
          ? '預估匯率／待實扣'
          : rawStatus === 'paid'
            ? '已付款'
            : rawStatus === 'auto-accrued'
              ? '待實扣'
              : String(fields['Status'] || '待核對');
        const operatingAmount = getBusinessExpenseOperatingAmount(fields, selectedMonth);
        const cashAmount = getBusinessExpenseCashAmount(fields, selectedMonth);
        return `<tr><td>${escapeHtml(getBusinessExpenseDashboardLabel(fields, selectedMonth))}</td><td>${escapeHtml(fields['Expense Date'] || selectedMonth)}</td><td>${formatOwnerMoney(operatingAmount)}</td><td>${formatOwnerMoney(cashAmount)}</td><td>${escapeHtml(status)}</td></tr>`;
      }).join('');
    const unallocatedMarketingRows = finance.unallocatedMarketing
      .map(record => `<tr><td>${escapeHtml(record.fields['Campaign Name'] || 'Marketing支出')}</td><td>${formatOwnerMoney(numberField(record.fields as FieldSet, 'Spend Amount HKD'))}</td><td>月份待分配</td></tr>`)
      .join('');

    const receivableRows = finance.receivableOrders
      .sort((a, b) => String(a.fields['Internal 1 Order No'] || a.fields['Internal Order No'])
        .localeCompare(String(b.fields['Internal 1 Order No'] || b.fields['Internal Order No'])))
      .map(record => {
        const fields = record.fields as FieldSet;
        return `<tr>
          <td><strong>${escapeHtml(fields['Internal 1 Order No'] || fields['Internal Order No'] || record.id)}</strong><small>${escapeHtml(fields['Invoice Number'] || '未有Invoice編號')}</small></td>
          <td>${formatOwnerMoney(numberField(fields, 'Final Amount'))}</td>
          <td>${formatOwnerMoney(getOrderAmountReceived(fields))}</td>
          <td><strong>${formatOwnerMoney(getOrderOutstandingAmount(fields))}</strong></td>
          <td>${escapeHtml(fields['Status'] || '未收款')}</td>
        </tr>`;
      }).join('');
    const cancelledRows = finance.cancelledOrders
      .sort((a, b) => String(a.fields['Internal 1 Order No'] || a.fields['Internal Order No'])
        .localeCompare(String(b.fields['Internal 1 Order No'] || b.fields['Internal Order No'])))
      .map(record => `<tr><td><strong>${escapeHtml(record.fields['Internal 1 Order No'] || record.fields['Internal Order No'] || record.id)}</strong></td><td>${escapeHtml(record.fields['Status'] || '取消／失效')}</td><td>${formatOwnerMoney(0)}</td></tr>`)
      .join('');

    const pendingRows = monthOrders
      .filter(record => getOutstandingFinanceStatus(record.fields as FieldSet))
      .map(record => `<li><strong>${escapeHtml(record.fields['Internal 1 Order No'] || record.fields['Internal Order No'] || record.id)}</strong>：${escapeHtml(getOutstandingFinanceStatus(record.fields as FieldSet) || '尚欠成本')}</li>`)
      .join('');

    const firstShipmentByOrderId = buildFirstShipmentByOrderId(chinaShipments, orderItemsById, ordersById);
    const driverBatchRows = chinaShipments.flatMap(shipment => {
      const shipmentRecord: FinanceRecord = { id: shipment.id, fields: shipment.fields };
      const allLinkedOrders = getShipmentDriverOrders(shipmentRecord, orderItemsById, ordersById);
      const linkedOrders = getShipmentDriverOrders(
        shipmentRecord, orderItemsById, ordersById, firstShipmentByOrderId,
      );
      if (linkedOrders.length === 0) return [];

      const monthlyTotals = new Map<string, number>();
      for (const order of linkedOrders) {
        const orderMonth = getOrderFinanceMonth(order.fields['Internal 1 Order No'] || order.fields['Internal Order No']);
        if (!orderMonth) continue;
        const payable = getDriverPayable(order.fields);
        monthlyTotals.set(orderMonth, (monthlyTotals.get(orderMonth) || 0) + payable);
      }
      if (!monthlyTotals.has(selectedMonth)) return [];

      const batchPayableCents = getDriverBatchPayableCents(linkedOrders);
      const settlement = getDriverSettlement(batchPayableCents / 100, shipment.fields[DRIVER_PAID_FIELD]);
      const storedStatus = String(shipment.fields[DRIVER_STATUS_FIELD] || '').trim();
      const storedDifferenceCents = toHkdCents(shipment.fields[DRIVER_PAYMENT_DIFFERENCE_FIELD]);
      const integrityWarning = (storedStatus && storedStatus !== settlement.status)
        || (shipment.fields[DRIVER_PAYMENT_DIFFERENCE_FIELD] !== undefined
          && storedDifferenceCents !== settlement.differenceCents);
      const paymentRequestId = `pay_${crypto.randomBytes(16).toString('hex')}`;
      const paymentForm = settlement.status === '未付款' || settlement.status === '部分付款' ? `<form class="owner-payment-form" method="POST" action="/admin/china-shipments/${encodeURIComponent(shipment.id)}/driver-payments" data-payable="${(settlement.payableCents / 100).toFixed(2)}" data-paid="${(settlement.paidCents / 100).toFixed(2)}" onsubmit="return confirmDriverPayment(this)">
        <input type="hidden" name="csrf" value="${getOwnerFormToken()}">
        <input type="hidden" name="month" value="${escapeHtml(selectedMonth)}">
        <input type="hidden" name="payment_request_id" value="${paymentRequestId}">
        <label>今次實際付款金額HK$<input name="payment_amount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="例如 ${(settlement.outstandingCents / 100).toFixed(2)}" required></label>
        <button class="btn btn-primary" type="submit">記錄付款／已付款</button>
      </form>` : `<span class="owner-paid-chip">${escapeHtml(settlement.status)}</span>`;

      const monthSplit = Array.from(monthlyTotals.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([month, amount]) => `${escapeHtml(month)}：<strong>${formatOwnerMoney(amount)}</strong>`)
        .join('<br>');
      const orderNumbers = allLinkedOrders
        .map(order => String(order.fields['Internal 1 Order No'] || order.fields['Internal Order No'] || order.id))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .join('、');
      const excludedOrderNumbers = allLinkedOrders
        .filter(order => !linkedOrders.some(linked => linked.id === order.id))
        .map(order => String(order.fields['Internal 1 Order No'] || order.fields['Internal Order No'] || order.id))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .join('、');
      return [`<tr>
        <td><strong>${escapeHtml(shipment.fields['Shipment No.'] || shipment.id)}</strong><small>${escapeHtml(orderNumbers)}</small>${excludedOrderNumbers ? `<small>補發不重複計司機費：${escapeHtml(excludedOrderNumbers)}</small>` : ''}</td>
        <td>${monthSplit}</td>
        <td><strong>${formatOwnerMoney(settlement.payableCents / 100)}</strong></td>
        <td><strong>${formatOwnerMoney(settlement.paidCents / 100)}</strong></td>
        <td><strong>${settlement.overpaidCents > 0
          ? `超付 ${formatOwnerMoney(settlement.overpaidCents / 100)}`
          : settlement.outstandingCents > 0
            ? `尚欠 ${formatOwnerMoney(settlement.outstandingCents / 100)}`
            : formatOwnerMoney(0)}</strong></td>
        <td><span class="owner-payment-status">${escapeHtml(settlement.status)}</span>${integrityWarning ? '<small class="owner-integrity-warning">付款狀態待核對</small>' : ''}</td>
        <td>${paymentForm}</td>
      </tr>`];
    }).join('');

    const isProvisional = Boolean(totals.pending || missingExpenses.length || googleAdsStatementPending);
    const statusClass = isProvisional ? 'owner-status warning' : 'owner-status complete';
    const statusText = isProvisional
      ? `暫計／上限｜${[
        totals.pending ? `尚欠${totals.pending}張Order成本` : '',
        missingExpenses.length ? '仍有每月支出待補' : '',
        googleAdsStatementPending ? 'Google Ads官方8月月結待到' : '',
      ].filter(Boolean).join('｜')}`
      : '本月資料完整';
    const content = `<div class="owner-dashboard">
      <div class="owner-topbar">
        <div><div class="owner-eyebrow">LKS OWNER</div><h1>老闆 Dashboard</h1><p>收入、成本、廣告及每月支出集中一頁。</p></div>
        <div class="owner-actions"><a class="btn btn-outline" href="/quotes">Quote System</a><a class="btn btn-primary" href="/admin/costs?month=${encodeURIComponent(selectedMonth)}">補成本資料</a>${adminLogoutForm()}</div>
      </div>
      <div class="owner-controls">
        <form method="GET" action="/admin/dashboard"><label>月份<input name="month" type="month" value="${escapeHtml(selectedMonth)}"></label><button class="btn btn-primary" type="submit">查看／重新整理</button></form>
        <div class="${statusClass}">${statusText}</div>
      </div>
      ${req.query.driverPayment === 'saved' ? '<div class="owner-ok">司機實付已記錄；應付成本不變，現金淨利只按實付更新。</div>' : ''}
      ${req.query.driverPayment === 'duplicate' ? '<div class="owner-ok">呢次付款要求已處理，冇重複累加。</div>' : ''}
      ${req.query.driverPayment === 'error' ? '<div class="owner-alert">付款未有記錄；請重新整理後按尚欠金額再試。</div>' : ''}
      <div class="owner-kpis">
        <div class="owner-kpi"><span>本月已收收入</span><strong>${formatOwnerMoney(totals.revenue)}</strong><small>${monthOrders.length} 張已收款 Order</small></div>
        <div class="owner-kpi"><span>未收Invoice／應收</span><strong>${formatOwnerMoney(finance.outstandingRevenue)}</strong><small>${finance.receivableOrders.length} 張未全數收款</small></div>
        <div class="owner-kpi"><span>截至目前現金毛利</span><strong>${formatOwnerMoney(grossProfit)}</strong><small>實收收入 − 已輸入實付訂單成本</small></div>
        <div class="owner-kpi owner-kpi-highlight"><span>本月營運盈利</span><strong>${formatOwnerMoney(operatingProfit)}</strong><small>${googleAdsStatementPending ? '8月Google Ads月結待到｜' : ''}實收收入 − 已付訂單成本 − 本月營運開支</small></div>
        <div class="owner-kpi"><span>本月營運現金流出</span><strong>${formatOwnerMoney(cashOutflow)}</strong><small>已付訂單成本＋本月實付公司開支；過往年度遲付只放呢度</small></div>
        <div class="owner-kpi"><span>預計／權責毛利（上限）</span><strong>${formatOwnerMoney(accrualGrossProfit)}</strong><small>包括已知應付，唔等於實付現金</small></div>
        <div class="owner-kpi"><span>預計／權責淨利（上限）</span><strong>${formatOwnerMoney(accrualNetProfit)}</strong><small>${totals.pending > 0 ? `尚欠${totals.pending}張Order成本｜` : ''}只供預計</small></div>
      </div>
      <div class="owner-grid">
        <section class="owner-panel" style="grid-column:1/-1"><div class="owner-panel-head"><h2>收款狀態分開睇</h2><strong>開Invoice ≠ 收入 ≠ 成交</strong></div>
          <div class="owner-payment-summary"><span>已收收入：${monthOrders.length}張</span><span>未收／部分收款：${finance.receivableOrders.length}張</span><span>取消／失效：${finance.cancelledOrders.length}張</span></div>
          ${receivableRows ? `<h3 class="owner-subhead">未收Invoice／應收</h3><div class="owner-table-wrap"><table><thead><tr><th>Order／Invoice</th><th>Invoice金額</th><th>已收</th><th>尚欠</th><th>狀態</th></tr></thead><tbody>${receivableRows}</tbody></table></div>` : '<div class="owner-ok">本月冇未收Invoice。</div>'}
          ${cancelledRows ? `<h3 class="owner-subhead">取消／失效</h3><div class="owner-table-wrap"><table><thead><tr><th>Order</th><th>狀態</th><th>計入收入</th></tr></thead><tbody>${cancelledRows}</tbody></table></div>` : ''}
          <p class="owner-note">收入只按「Amount Received HKD」實收金額；Unpaid／Cancelled一律計HK$0。Invoice、報價或一般附件唔會當付款證明。</p>
        </section>
      </div>
      <div class="owner-grid">
        <section class="owner-panel"><h2>成本分拆</h2><div class="owner-lines">
          <div><span>實付小糖貨款 <small>（${costCoverage.supplierEntered}/${costCoverage.orderCount}張有輸入；${costCoverage.supplierPending}張未付款／未輸入）</small></span><strong>${formatOwnerMoney(totals.supplier)}</strong></div>
          <div><span>實付中國運費</span><strong>${formatOwnerMoney(totals.china)}</strong></div>
          <div><span>實付香港運費</span><strong>${formatOwnerMoney(totals.deliveryPaid)}</strong></div>
          <div><span>香港運費應付 <small>（不扣現金淨利）</small></span><strong>${formatOwnerMoney(totals.deliveryPayable)}</strong></div>
          <div><span>補寄成本</span><strong>${formatOwnerMoney(totals.reissue)}</strong></div>
          <div class="owner-line-total"><span>實付訂單成本合計</span><strong>${formatOwnerMoney(orderCosts)}</strong></div>
          <div><span>Meta／Marketing</span><strong>${formatOwnerMoney(marketingSpend)}</strong></div>
          <div><span>本月營運開支 <small>（計入營運盈利）</small></span><strong>${formatOwnerMoney(businessExpenses)}</strong></div>
          <div><span>本月實付公司開支 <small>（計入現金流出）</small></span><strong>${formatOwnerMoney(cashBusinessExpenses)}</strong></div>
          <div><span>資產原值 <small>（另列；唔會同分期／折舊重複扣）</small></span><strong>${formatOwnerMoney(finance.capitalItemsTotal)}</strong></div>
          ${finance.unallocatedMarketingSpend > 0 ? `<div><span>Marketing待分配（不計入淨利）</span><strong>${formatOwnerMoney(finance.unallocatedMarketingSpend)}</strong></div>` : ''}
        </div></section>
        <section class="owner-panel"><h2>已收款 Order 來自邊個 Ads／來源</h2><p class="owner-note">廣告帶來已收款Order：${totals.adOrders}／${monthOrders.length}</p>
          ${campaignRows ? `<div class="owner-table-wrap"><table><thead><tr><th>Campaign / Source</th><th>Order</th><th>比例</th></tr></thead><tbody>${campaignRows}</tbody></table></div>` : '<div class="owner-empty">本月未有 Order。</div>'}
        </section>
      </div>
      <div class="owner-grid">
        <section class="owner-panel" style="grid-column:1/-1"><div class="owner-panel-head"><h2>每張 Order 成本及盈利明細</h2><strong>按入展開</strong></div>
          <p class="owner-note">實付欄有金額先扣現金淨利；blank／0顯示未付款。報價預留、應付同實付分開，唔會混數。</p>
          ${costBreakdownRows || '<div class="owner-empty">本月未有 Order 成本資料。</div>'}
        </section>
      </div>
      <div class="owner-grid">
        <section class="owner-panel" style="grid-column:1/-1"><div class="owner-panel-head"><h2>司機付款（按到港批次）</h2><strong>現金settlement</strong></div>
          ${driverBatchRows ? `<div class="owner-table-wrap"><table><thead><tr><th>批次／包括訂單</th><th>成本月份分拆</th><th>應付總額</th><th>累計已付</th><th>尚欠／超付差額</th><th>狀態</th><th>記錄付款</th></tr></thead><tbody>${driverBatchRows}</tbody></table></div>` : '<div class="owner-empty">本月未有已連接 China Shipment 嘅司機付款批次。</div>'}
          <p class="owner-note">由 JUN2602 起，司機應付成本＝報價香港運費 × 90%（或Owner override）；應付唔扣現金淨利。付款按鈕只記實付，下一次重算先按實付扣現金淨利，亦唔會另建Business Expense造成雙計。</p>
        </section>
      </div>
      <div class="owner-grid">
        <section class="owner-panel"><div class="owner-panel-head"><h2>每月營運開支／實付現金</h2><strong>營運 ${formatOwnerMoney(businessExpenses)}｜現金 ${formatOwnerMoney(cashBusinessExpenses)}</strong></div>
          ${expenseReceiptNotice}
          <form class="owner-expense-upload" method="POST" action="/admin/expenses/receipts" enctype="multipart/form-data">
            <input type="hidden" name="csrf" value="${getOwnerFormToken()}">
            <input type="hidden" name="month" value="${escapeHtml(selectedMonth)}">
            <input type="hidden" name="upload_request_id" value="exp_${crypto.randomBytes(16).toString('hex')}">
            <label><span>上傳支出單據（圖片／PDF，最多5MB）</span><input name="receipt_file" type="file" accept=".pdf,.png,.jpg,.jpeg,.heic,.heif,application/pdf,image/png,image/jpeg,image/heic,image/heif" required></label>
            <label><span>備註（可留空）</span><input name="receipt_note" type="text" maxlength="300" placeholder="例如：文具／供應商單據"></label>
            <button class="btn btn-primary" type="submit">上傳單據待整理</button>
          </form>
          <div class="owner-expense-folder-row">
            <button class="btn btn-outline" id="owner-expense-folder-button" type="button">連接桌面「稅務單據」（只需一次）</button>
            <span id="owner-expense-folder-status">正在檢查本機資料夾…</span>
          </div>
          <p class="owner-note">原檔會直接存入Airtable；已連接桌面「稅務單據」後，同一原檔亦會自動存到「00 待整理（所有單據先放這裡）」並寫入同步記錄。待核對金額及分類前會以HK$0標記，唔會計入損益。</p>
          ${missingExpenses.length ? `<div class="owner-alert">未見本月記錄：${missingExpenses.map(escapeHtml).join('、')}</div>` : '<div class="owner-ok">固定支出已按排程自動記錄，毋須逐張單據再入。</div>'}
          <p class="owner-note">「計入本月營運盈利」按所屬年度／月份分攤；「本月現金流出」只計實際已付。過往年度遲付唔會壓低本月營運盈利。</p>
          ${expenseRows ? `<div class="owner-table-wrap"><table><thead><tr><th>支出</th><th>付款／記錄日期</th><th>計入本月營運盈利</th><th>本月現金流出</th><th>狀態</th></tr></thead><tbody>${expenseRows}</tbody></table></div>` : '<div class="owner-empty">本月未有公司支出記錄。</div>'}
          ${unallocatedMarketingRows ? `<h3 class="owner-subhead">Marketing待分配</h3><div class="owner-table-wrap"><table><thead><tr><th>項目</th><th>金額</th><th>狀態</th></tr></thead><tbody>${unallocatedMarketingRows}</tbody></table></div>` : ''}
        </section>
        <section class="owner-panel"><div class="owner-panel-head"><h2>尚欠資料提醒</h2><a href="/admin/costs?month=${encodeURIComponent(selectedMonth)}">前往補資料 →</a></div>
          ${pendingRows ? `<ul class="owner-pending">${pendingRows}</ul>` : '<div class="owner-ok">所有 Order 成本資料已齊。</div>'}
          <p class="owner-note">現金口徑按實付發生；應付只作預計／權責參考，唔會未付款先扣現金淨利。</p>
        </section>
      </div>
      <div class="owner-footer-nav"><a href="/admin/dashboard?month=${previousMonth(selectedMonth)}">← 上一個月</a><a href="/admin/dashboard?month=${getHongKongMonth()}">返回今個月</a></div>
    </div>`;

    const extraHead = `<style>
      body{background:#f4f1ec;color:#172033}.page-wrap{max-width:1220px}.owner-dashboard{padding:12px 0 42px}.owner-topbar,.owner-controls,.owner-panel-head,.owner-footer-nav{display:flex;justify-content:space-between;align-items:center;gap:16px}.owner-topbar{margin-bottom:22px}.owner-topbar h1{font-size:32px;margin:3px 0}.owner-topbar p{margin:0;color:#64748b}.owner-eyebrow{font-size:11px;font-weight:800;letter-spacing:.18em;color:#d8833b}.owner-actions{display:flex;gap:8px}.owner-controls{background:#fff;border:1px solid #e5e0d8;border-radius:14px;padding:14px 16px;margin-bottom:16px}.owner-controls form{display:flex;align-items:end;gap:10px}.owner-controls label{font-size:12px;font-weight:700;color:#64748b}.owner-controls input{display:block;margin-top:5px}.owner-status{font-size:13px;font-weight:800;padding:8px 12px;border-radius:999px}.owner-status.complete,.owner-ok{color:#166534;background:#dcfce7}.owner-status.warning,.owner-alert{color:#9a3412;background:#ffedd5}.owner-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:12px}.owner-kpi,.owner-panel{background:#fff;border:1px solid #e5e0d8;border-radius:14px;box-shadow:0 4px 18px rgba(15,23,42,.04)}.owner-kpi{padding:18px}.owner-kpi span,.owner-kpi small{display:block;color:#64748b}.owner-kpi strong{display:block;font-size:25px;margin:8px 0}.owner-kpi-highlight{background:#172033;color:#fff}.owner-kpi-highlight span,.owner-kpi-highlight small{color:#cbd5e1}.owner-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}.owner-panel{padding:20px;min-width:0}.owner-panel h2{font-size:17px;margin:0 0 15px}.owner-panel h3.owner-subhead{font-size:14px;margin:18px 0 8px}.owner-panel-head h2{margin:0}.owner-panel-head{margin-bottom:15px}.owner-panel-head a{font-size:13px;color:#c66f28}.owner-payment-summary{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}.owner-payment-summary span{padding:7px 10px;border-radius:999px;background:#eef2f7;color:#334155;font-size:12px;font-weight:800}.owner-lines>div{display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #f1eee9}.owner-lines small{color:#64748b}.owner-line-total{font-size:16px;border-top:2px solid #172033!important;border-bottom:0!important;margin-top:5px}.owner-table-wrap{overflow-x:auto}.owner-panel table{width:100%;border-collapse:collapse;font-size:13px}.owner-panel th,.owner-panel td{text-align:left;padding:9px 7px;border-bottom:1px solid #eeeae4;vertical-align:top}.owner-panel td small{display:block;color:#64748b;margin-top:3px}.owner-bar{width:100px;height:7px;border-radius:9px;background:#eeeae4;display:inline-block;margin-right:7px;overflow:hidden}.owner-bar span{display:block;height:100%;background:#d8833b}.owner-ok,.owner-alert{padding:10px 12px;border-radius:8px;font-size:13px;margin-bottom:12px}.owner-pending{margin:0;padding-left:19px}.owner-pending li{margin:8px 0}.owner-note,.owner-empty{color:#64748b;font-size:13px}.owner-footer-nav{padding:7px 4px}.owner-footer-nav a{color:#c66f28;font-weight:700}.owner-payment-form{display:flex;align-items:end;gap:7px;min-width:250px}.owner-payment-form label{font-size:11px;font-weight:700;color:#64748b}.owner-payment-form input{display:block;width:105px;margin-top:4px}.owner-payment-form .btn{white-space:nowrap}.owner-payment-status,.owner-paid-chip{display:inline-block;padding:5px 8px;border-radius:999px;background:#e8eef5;font-weight:800;white-space:nowrap}.owner-integrity-warning{color:#b91c1c!important}.owner-paid-chip{background:#dcfce7;color:#166534}.owner-expense-upload{display:grid;grid-template-columns:1.25fr 1fr auto;gap:8px;align-items:end;padding:13px;border:1px solid #e5e0d8;border-radius:10px;background:#f8fafc;margin-bottom:8px}.owner-expense-upload label span{display:block;font-size:11px;font-weight:800;color:#64748b;margin-bottom:5px}.owner-expense-upload input{width:100%}.owner-expense-folder-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0}.owner-expense-folder-row span{font-size:12px;font-weight:700;color:#64748b}.owner-cost-detail{border:1px solid #e5e0d8;border-radius:12px;margin-top:10px;overflow:hidden}.owner-cost-detail summary{cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:16px;padding:13px 15px;background:#f8f6f2;font-size:13px}.owner-cost-detail summary small{display:block;color:#64748b;margin-top:3px}.owner-cost-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:#eeeae4;border-top:1px solid #e5e0d8}.owner-cost-grid>div{background:#fff;padding:12px}.owner-cost-grid span,.owner-cost-grid small{display:block;color:#64748b;font-size:11px}.owner-cost-grid strong{display:block;margin-top:5px}.owner-cost-profit{background:#fff7ed!important}.owner-cost-warning,.owner-cost-complete{padding:10px 13px;font-size:12px;font-weight:700}.owner-cost-warning{background:#fff1e7;color:#9a3412}.owner-cost-complete{background:#dcfce7;color:#166534}@media(max-width:850px){.owner-kpis{grid-template-columns:1fr 1fr}.owner-grid{grid-template-columns:1fr}.owner-cost-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.owner-topbar{align-items:flex-start;flex-direction:column}.owner-controls{align-items:flex-start;flex-direction:column}.owner-expense-upload{grid-template-columns:1fr}}@media(max-width:520px){.owner-kpis{grid-template-columns:1fr}.owner-actions{width:100%;flex-wrap:wrap}.owner-controls form{width:100%;flex-wrap:wrap}.owner-kpi strong{font-size:23px}.owner-cost-detail summary{align-items:flex-start;flex-direction:column}.owner-cost-grid{grid-template-columns:1fr 1fr}.owner-payment-form{min-width:190px;align-items:stretch;flex-direction:column}.owner-payment-form input{width:100%}}
    </style><script>
      var lksTaxFolderHandle = null;
      var lksTaxFolderDbName = 'lks-tax-receipt-folder-v1';
      function setTaxFolderStatus(text, ok) {
        var status = document.getElementById('owner-expense-folder-status');
        if (!status) return;
        status.textContent = text;
        status.style.color = ok ? '#166534' : '#9a3412';
      }
      function openTaxFolderDb() {
        return new Promise(function(resolve, reject) {
          var request = indexedDB.open(lksTaxFolderDbName, 1);
          request.onupgradeneeded = function() {
            if (!request.result.objectStoreNames.contains('settings')) request.result.createObjectStore('settings');
          };
          request.onsuccess = function() { resolve(request.result); };
          request.onerror = function() { reject(request.error); };
        });
      }
      async function readTaxFolderHandle() {
        var db = await openTaxFolderDb();
        return await new Promise(function(resolve, reject) {
          var request = db.transaction('settings').objectStore('settings').get('tax-root');
          request.onsuccess = function() { resolve(request.result || null); };
          request.onerror = function() { reject(request.error); };
        });
      }
      async function storeTaxFolderHandle(handle) {
        var db = await openTaxFolderDb();
        await new Promise(function(resolve, reject) {
          var request = db.transaction('settings', 'readwrite').objectStore('settings').put(handle, 'tax-root');
          request.onsuccess = function() { resolve(); };
          request.onerror = function() { reject(request.error); };
        });
      }
      async function hasTaxFolderPermission(handle, requestAccess) {
        var options = { mode: 'readwrite' };
        if (await handle.queryPermission(options) === 'granted') return true;
        return Boolean(requestAccess && await handle.requestPermission(options) === 'granted');
      }
      async function chooseTaxReceiptFolder() {
        if (!window.showDirectoryPicker) {
          setTaxFolderStatus('此瀏覽器唔支援自動存檔；Airtable上載仍可照常使用。', false);
          return null;
        }
        var handle = await window.showDirectoryPicker({ id: 'lks-tax-receipts', mode: 'readwrite' });
        if (!await hasTaxFolderPermission(handle, true)) throw new Error('tax-folder-permission-denied');
        await storeTaxFolderHandle(handle);
        lksTaxFolderHandle = handle;
        setTaxFolderStatus('已連接：' + handle.name + '；之後會自動存檔。', true);
        return handle;
      }
      function safeLocalReceiptFilename(value) {
        return String(value || 'receipt').normalize('NFKC').replace(/[\\/:*?"<>|]/g, '-').replace(/^\.+/, '').slice(0, 120) || 'receipt';
      }
      async function receiptFileSha256(file) {
        var digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        return Array.from(new Uint8Array(digest)).map(function(value) { return value.toString(16).padStart(2, '0'); }).join('');
      }
      async function existingReceiptSha256(handle) {
        return receiptFileSha256(await handle.getFile());
      }
      async function appendReceiptSyncLog(root, values) {
        var logFolder = await root.getDirectoryHandle('_系統記錄', { create: true });
        var logHandle = await logFolder.getFileHandle('單據自動同步記錄.csv', { create: true });
        var existing = await logHandle.getFile();
        var text = await existing.text();
        var csv = values.map(function(value) { return '"' + String(value).replace(/"/g, '""') + '"'; }).join(',') + '\\n';
        var writable = await logHandle.createWritable();
        await writable.write((text || '時間,月份,檔名,SHA-256,結果,Upload ID\\n') + csv);
        await writable.close();
      }
      async function saveExpenseReceiptToTaxFolder(file, month, uploadId) {
        var root = lksTaxFolderHandle;
        if (!root) throw new Error('tax-folder-not-connected');
        if (!await hasTaxFolderPermission(root, true)) throw new Error('tax-folder-permission-denied');
        var inbox = await root.getDirectoryHandle('00 待整理（所有單據先放這裡）', { create: true });
        var filename = safeLocalReceiptFilename(file.name);
        var digest = await receiptFileSha256(file);
        var target = null;
        try { target = await inbox.getFileHandle(filename); } catch (error) {
          if (!error || error.name !== 'NotFoundError') throw error;
        }
        var result = 'saved';
        if (target && await existingReceiptSha256(target) === digest) {
          result = 'duplicate-skipped';
        } else {
          if (target) {
            var dot = filename.lastIndexOf('.');
            filename = (dot > 0 ? filename.slice(0, dot) : filename) + '--' + digest.slice(0, 8) + (dot > 0 ? filename.slice(dot) : '');
          }
          target = await inbox.getFileHandle(filename, { create: true });
          var writable = await target.createWritable();
          await writable.write(file);
          await writable.close();
          if (await existingReceiptSha256(target) !== digest) throw new Error('tax-folder-write-verification-failed');
        }
        await appendReceiptSyncLog(root, [new Date().toISOString(), month, filename, digest, result, uploadId]);
        return result;
      }
      window.addEventListener('DOMContentLoaded', function() {
        var folderButton = document.getElementById('owner-expense-folder-button');
        var uploadForm = document.querySelector('.owner-expense-upload');
        if (!folderButton || !uploadForm) return;
        if (!window.showDirectoryPicker) {
          setTaxFolderStatus('此瀏覽器唔支援自動存檔；Airtable上載仍可照常使用。', false);
          return;
        }
        readTaxFolderHandle().then(async function(handle) {
          lksTaxFolderHandle = handle;
          if (!handle) return setTaxFolderStatus('未連接；首次上載前選擇一次「稅務單據」資料夾。', false);
          var permitted = await hasTaxFolderPermission(handle, false);
          setTaxFolderStatus(permitted ? '已連接：' + handle.name + '；之後會自動存檔。' : '已記住資料夾；下次上載會要求重新授權。', permitted);
        }).catch(function() { setTaxFolderStatus('未能讀取資料夾設定，請重新連接一次。', false); });
        folderButton.addEventListener('click', function() {
          chooseTaxReceiptFolder().catch(function() { setTaxFolderStatus('未有更改資料夾。', false); });
        });
        uploadForm.addEventListener('submit', async function(event) {
          if (uploadForm.getAttribute('data-local-saved') === '1') return;
          event.preventDefault();
          var fileInput = uploadForm.querySelector('input[name="receipt_file"]');
          var monthInput = uploadForm.querySelector('input[name="month"]');
          var uploadInput = uploadForm.querySelector('input[name="upload_request_id"]');
          var file = fileInput && fileInput.files && fileInput.files[0];
          if (!file) return;
          try {
            if (!lksTaxFolderHandle) await chooseTaxReceiptFolder();
            var outcome = await saveExpenseReceiptToTaxFolder(file, monthInput ? monthInput.value : '', uploadInput ? uploadInput.value : '');
            setTaxFolderStatus(outcome === 'duplicate-skipped' ? '本機已有同一檔案，已略過重複；正在上載Airtable…' : '已自動存入稅務單據；正在上載Airtable…', true);
            uploadForm.setAttribute('data-local-saved', '1');
            uploadForm.submit();
          } catch (error) {
            setTaxFolderStatus('本機未能存檔；Airtable尚未上載。請重新連接「稅務單據」。', false);
          }
        });
      });
      function confirmDriverPayment(form) {
        var input = form.querySelector('input[name="payment_amount"]');
        var amount = Number(input && input.value);
        if (!Number.isFinite(amount) || amount <= 0) return false;
        var payable = Number(form.getAttribute('data-payable')) || 0;
        var paid = Number(form.getAttribute('data-paid')) || 0;
        var nextPaid = paid + amount;
        var difference = nextPaid - payable;
        var balanceText = difference > 0
          ? '超付 HK$' + difference.toFixed(2)
          : difference < 0
            ? '尚欠 HK$' + Math.abs(difference).toFixed(2)
            : '剛好付清';
        return window.confirm(
          '請確認司機付款：\\n' +
          '應付總額 HK$' + payable.toFixed(2) + '\\n' +
          '目前已付 HK$' + paid.toFixed(2) + '\\n' +
          '今次實付 HK$' + amount.toFixed(2) + '\\n' +
          '付款後累計 HK$' + nextPaid.toFixed(2) + '\\n' +
          balanceText + '\\n\\n' +
          '呢次只記實付現金；唔會改兩張Order應付成本，亦唔會建立重複Business Expense。'
        );
      }
    </script>`;
    res.send(renderPage(`老闆 Dashboard ${selectedMonth}`, content, extraHead));
  } catch (error: any) {
    console.error('Unable to render owner dashboard:', error);
    res.status(500).send(renderPage('Error', `<div class="alert alert-danger">${escapeHtml(error.message)}</div>`));
  }
});

app.post('/admin/expenses/receipts', requireAdmin, requireSameOrigin, acceptExpenseReceiptUpload, async (req: Request, res: Response) => {
  const selectedMonth = String(req.body.month || getHongKongMonth());
  const redirect = (state: 'saved' | 'duplicate' | 'error') =>
    res.redirect(303, `/admin/dashboard?month=${encodeURIComponent(selectedMonth)}&expenseReceipt=${state}`);
  let createdRecordId = '';
  try {
    if (!safeEqual(String(req.body.csrf || ''), getOwnerFormToken())) {
      return res.status(403).type('text/plain').send('Invalid form token.');
    }
    monthBounds(selectedMonth);
    const uploadId = validateExpenseReceiptUploadId(req.body.upload_request_id);
    const file = req.file;
    if (!file?.buffer) throw new Error('expense-receipt-file-missing');
    const detected = detectExpenseReceiptFile(file.buffer);
    const digest = expenseReceiptSha256(file.buffer);
    const filename = safeExpenseReceiptFilename(file.originalname, detected.extension);
    const note = safeExpenseReceiptNote(req.body.receipt_note);
    const schema = await requireExpenseReceiptSchema();

    const outcome = await expenseReceiptUploadLock.run(digest, async (): Promise<'saved' | 'duplicate'> => {
      const byUploadId = await tableBusinessExpenses.select({
        filterByFormula: `{${EXPENSE_RECEIPT_UPLOAD_ID_FIELD}} = '${safeFormulaLiteral(uploadId)}'`,
        maxRecords: 1,
      }).firstPage();
      if (byUploadId.length) return 'duplicate';
      const byDigest = await tableBusinessExpenses.select({
        filterByFormula: `{${EXPENSE_RECEIPT_SHA_FIELD}} = '${digest}'`,
        maxRecords: 1,
      }).firstPage();
      if (byDigest.length) return 'duplicate';

      const notes = ['由老闆Dashboard上傳；待核對金額及分類。', note].filter(Boolean).join(' ');
      const [created] = await tableBusinessExpenses.create([{
        fields: {
          'Expense Name': `待整理單據｜${filename}`,
          'Expense Date': getHongKongDate(),
          'Month': selectedMonth,
          'Category': 'Receipt Inbox',
          'Amount HKD': 0,
          'Status': 'Pending Review',
          'Notes': notes,
          [EXPENSE_RECEIPT_SHA_FIELD]: digest,
          [EXPENSE_RECEIPT_UPLOAD_ID_FIELD]: uploadId,
        },
      }]);
      createdRecordId = created.id;

      if (LOCAL_QUOTE_FIXTURE) {
        await tableBusinessExpenses.update([{
          id: created.id,
          fields: {
            [EXPENSE_RECEIPT_FIELD]: [{
              id: `att_local_${digest.slice(0, 12)}`,
              filename,
              type: detected.contentType,
              size: file.size,
              url: `http://127.0.0.1/__test-only/expense-receipts/${digest}`,
            }],
          },
        }]);
      } else {
        await uploadExpenseReceiptToAirtable({
          apiKey: String(options.environment.AIRTABLE_API_KEY || ''),
          baseId: String(options.environment.AIRTABLE_BASE_ID || ''),
          recordId: created.id,
          attachmentFieldId: schema.attachmentFieldId,
          filename,
          contentType: detected.contentType,
          bytes: file.buffer,
        });
      }

      let verified: any;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        verified = await tableBusinessExpenses.find(created.id);
        const attachments = Array.isArray(verified.fields[EXPENSE_RECEIPT_FIELD])
          ? verified.fields[EXPENSE_RECEIPT_FIELD] as Array<Record<string, unknown>>
          : [];
        if (attachments.some(attachment =>
          String(attachment.filename || '') === filename
          && (!attachment.size || Number(attachment.size) === file.size)
        )) break;
        if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
      }
      const attachments = Array.isArray(verified?.fields?.[EXPENSE_RECEIPT_FIELD])
        ? verified.fields[EXPENSE_RECEIPT_FIELD] as Array<Record<string, unknown>>
        : [];
      if (
        String(verified?.fields?.[EXPENSE_RECEIPT_SHA_FIELD] || '') !== digest
        || String(verified?.fields?.[EXPENSE_RECEIPT_UPLOAD_ID_FIELD] || '') !== uploadId
        || !attachments.some(attachment => String(attachment.filename || '') === filename)
      ) throw new Error('expense-receipt-write-verification-failed');
      return 'saved';
    });
    return redirect(outcome);
  } catch (error) {
    if (createdRecordId) {
      try {
        await tableBusinessExpenses.destroy([createdRecordId]);
      } catch (rollbackError) {
        logSafeError('Expense receipt rollback needs manual review.', rollbackError);
      }
    }
    logSafeError('Expense receipt upload failed closed.', error);
    return redirect('error');
  }
});

app.post('/admin/china-shipments/:shipmentId/driver-payments', requireAdmin, requireSameOrigin, async (req: Request, res: Response) => {
  if (!safeEqual(String(req.body.csrf || ''), getOwnerFormToken())) {
    return res.status(403).type('text/plain').send('Invalid form token.');
  }
  const selectedMonth = String(req.body.month || getHongKongMonth());
  try {
    monthBounds(selectedMonth);
  } catch {
    return res.redirect(303, '/admin/dashboard?driverPayment=error');
  }
  const redirectTo = (state: 'saved' | 'duplicate' | 'error') => {
    const params = new URLSearchParams({ month: selectedMonth, driverPayment: state });
    return res.redirect(303, `/admin/dashboard?${params.toString()}`);
  };
  const shipmentId = String(req.params.shipmentId || '').trim();
  if (!/^rec[A-Za-z0-9]{14}$/.test(shipmentId)) return redirectTo('error');

  let paymentRequestId: string;
  let amountCents: number;
  try {
    paymentRequestId = validateDriverPaymentRequestId(req.body.payment_request_id);
    amountCents = parseDriverPaymentAmountCents(req.body.payment_amount);
  } catch {
    return redirectTo('error');
  }

  try {
    const state = await driverPaymentLock.run(shipmentId, async (): Promise<'saved' | 'duplicate'> => {
      await requireDriverPaymentSchema();
      const [shipment, allShipments, allOrderItems, allOrders] = await Promise.all([
        tableChinaShipments.find(shipmentId),
        tableChinaShipments.select().all(),
        tableOrderItems.select().all(),
        tableOrders.select().all(),
      ]);
      const orderItemsById = new Map<string, FinanceRecord>(allOrderItems.map(record => [
        record.id, { id: record.id, fields: record.fields },
      ]));
      const ordersById = new Map<string, FinanceRecord>(allOrders.map(record => [
        record.id, { id: record.id, fields: record.fields },
      ]));
      const shipmentRecord: FinanceRecord = { id: shipment.id, fields: shipment.fields };
      const firstShipmentByOrderId = buildFirstShipmentByOrderId(allShipments, orderItemsById, ordersById);
      const linkedOrders = getShipmentDriverOrders(
        shipmentRecord, orderItemsById, ordersById, firstShipmentByOrderId,
      );
      const payableCents = getDriverBatchPayableCents(linkedOrders);
      if (payableCents <= 0) throw new Error('driver-payment-no-payable');

      const paidAt = new Date().toISOString();
      const plan = planDriverPayment({
        payable: payableCents / 100,
        paid: shipment.fields[DRIVER_PAID_FIELD],
        log: shipment.fields[DRIVER_PAYMENT_LOG_FIELD],
        requestId: paymentRequestId,
        amountCents,
        paidAt,
      });
      if (plan.duplicate) return 'duplicate';
      await tableChinaShipments.update([{
        id: shipmentId,
        fields: {
          [DRIVER_PAID_FIELD]: plan.paidCents / 100,
          [DRIVER_STATUS_FIELD]: plan.status,
          [DRIVER_LAST_PAID_FIELD]: paidAt,
          [DRIVER_PAYMENT_LOG_FIELD]: plan.log,
          [DRIVER_PAYMENT_DIFFERENCE_FIELD]: plan.differenceCents / 100,
        },
      }]);

      const verified = await tableChinaShipments.find(shipmentId);
      if (
        toHkdCents(verified.fields[DRIVER_PAID_FIELD]) !== plan.paidCents
        || String(verified.fields[DRIVER_STATUS_FIELD] || '') !== plan.status
        || toHkdCents(verified.fields[DRIVER_PAYMENT_DIFFERENCE_FIELD]) !== plan.differenceCents
        || !paymentLogHasRequest(verified.fields[DRIVER_PAYMENT_LOG_FIELD], paymentRequestId)
      ) {
        throw new Error('driver-payment-write-verification-failed');
      }
      return 'saved';
    });
    return redirectTo(state);
  } catch (error) {
    logSafeError('Driver settlement update rejected.', error);
    return redirectTo('error');
  }
});

app.get('/admin/costs', requireAdmin, async (req: Request, res: Response) => {
  try {
    const selectedMonth = String(req.query.month || getHongKongMonth());
    monthBounds(selectedMonth);
    const [orders, orderItems] = await Promise.all([
      tableOrders.select().all(),
      tableOrderItems.select().all(),
    ]);
    const orderItemsByOrderId = new Map<string, Array<(typeof orderItems)[number]>>();
    for (const itemRecord of orderItems) {
      const linkedOrders = Array.isArray(itemRecord.fields['Order'])
        ? itemRecord.fields['Order'] as string[]
        : [];
      for (const orderId of linkedOrders) {
        const linkedItems = orderItemsByOrderId.get(orderId) || [];
        linkedItems.push(itemRecord);
        orderItemsByOrderId.set(orderId, linkedItems);
      }
    }
    const pending = orders
      .filter(record => {
        const fields = record.fields;
        const orderNo = fields['Internal 1 Order No'] || fields['Internal Order No'];
        return getOrderFinanceMonth(orderNo) === selectedMonth
          && getOutstandingFinanceStatus(fields) !== '';
      })
      .sort((a, b) => String(a.fields['Internal 1 Order No'] || a.fields['Internal Order No'])
        .localeCompare(String(b.fields['Internal 1 Order No'] || b.fields['Internal Order No'])));

    const rows = pending.map(record => {
      const fields = record.fields;
      const orderNo = String(fields['Internal 1 Order No'] || fields['Internal Order No'] || record.id);
      const supplierCost = numberField(fields, 'Supplier Cost Used HKD')
        || numberField(fields, 'Actual Supplier Cost HKD')
        || numberField(fields, 'Cost');
      const chinaFreight = numberField(fields, 'China Freight Used HKD')
        || numberField(fields, 'Actual China Freight HKD')
        || numberField(fields, 'China Freight Cost HKD');
      const reissueCost = numberField(fields, 'Actual Reissue Cost HKD');
      const deliveryCost = getDriverPayable(fields);
      const hasDelivery = Array.isArray(fields['Deliveries']) && fields['Deliveries'].length > 0;
      const linkedItems = (orderItemsByOrderId.get(record.id) || [])
        .sort((a, b) => String(a.fields['Item No'] || a.id).localeCompare(String(b.fields['Item No'] || b.id)));
      const supplierInput = supplierCost > 0
        ? `<strong>HK$${supplierCost.toFixed(2)}</strong>`
        : linkedItems.length > 0
          ? `<div class="owner-item-costs">${linkedItems.map(itemRecord => {
              const itemFields = itemRecord.fields;
              const itemNo = String(itemFields['Item No'] || itemRecord.id);
              const description = String(itemFields['Description'] || '').trim();
              const qty = Math.max(1, Number(itemFields['QTY']) || 1);
              const rawItemCost = itemFields['Supplier Cost HKD'];
              const itemCost = typeof rawItemCost === 'number' && Number.isFinite(rawItemCost)
                ? rawItemCost
                : '';
              return `<label class="owner-item-cost">
                <span><strong>${escapeHtml(itemNo)}</strong>${qty > 1 ? ` × ${qty}` : ''}${description ? `<small>${escapeHtml(description)}</small>` : ''}</span>
                <input name="supplier_item_${escapeHtml(itemRecord.id)}" type="number" min="0" step="0.01" inputmode="decimal" value="${itemCost}" placeholder="此 Item 小糖成本" aria-label="${escapeHtml(itemNo)} supplier cost">
              </label>`;
            }).join('')}</div>`
          : `<input name="supplier_${escapeHtml(record.id)}" type="number" min="0" step="0.01" inputmode="decimal" placeholder="小糖成本" aria-label="${escapeHtml(orderNo)} supplier cost">`;
      return `<tr>
        <td><strong>${escapeHtml(orderNo)}</strong></td>
        <td><small>${escapeHtml(getOutstandingFinanceStatus(fields))}</small></td>
        <td>${supplierInput}</td>
        <td>${chinaFreight > 0
          ? `HK$${chinaFreight.toFixed(2)}`
          : `<input name="china_${escapeHtml(record.id)}" type="number" min="0" step="0.01" inputmode="decimal" placeholder="中國運費" aria-label="${escapeHtml(orderNo)} China freight">`}</td>
        <td><input name="reissue_${escapeHtml(record.id)}" type="number" min="0" step="0.01" inputmode="decimal" value="${reissueCost > 0 ? reissueCost : ''}" placeholder="如有" aria-label="${escapeHtml(orderNo)} reissue cost"></td>
        <td>${usesQuotedDeliveryDriverShare(orderNo)
          ? `HK$${deliveryCost.toFixed(2)}｜報價運費90%`
          : hasDelivery ? `已建立｜HK$${deliveryCost.toFixed(2)}` : '等候 Delivery System 建立'}</td>
      </tr>`;
    }).join('');

    // China shipment entry now lives exclusively in Supplier Portal. Keep the
    // legacy POST receiver for historical compatibility and emergency rollback,
    // but do not expose a second owner entry surface that could duplicate data.
    const content = `<div class="doc-card"><div class="doc-body">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;"><div class="section-title" style="margin:0;flex:1;">待補訂單成本</div><a class="btn btn-outline" href="/admin/dashboard?month=${encodeURIComponent(selectedMonth)}">老闆 Dashboard</a></div>
      <p style="color:#64748b;margin-bottom:12px;">只顯示所選月份仍欠成本資料嘅訂單。小糖成本按每個 Item 分開輸入，全部填妥後會自動加總返去 Order。中國運費如已經由 China Shipment 自動分配，毋須手動再填。</p>
      <form method="GET" action="/admin/costs" style="display:flex;gap:10px;align-items:end;margin-bottom:18px;">
        <label><span style="display:block;font-size:12px;color:#64748b;margin-bottom:5px;">月份</span><input name="month" type="month" value="${escapeHtml(selectedMonth)}"></label>
        <button class="btn btn-outline" type="submit">查看</button>
      </form>
      ${pending.length ? `<form method="POST" action="/admin/costs">
        <input type="hidden" name="csrf" value="${getOwnerFormToken()}">
        <input type="hidden" name="month" value="${escapeHtml(selectedMonth)}">
        <div style="overflow-x:auto"><table class="items-table"><thead><tr><th>Order</th><th>尚欠資料</th><th>小糖成本 HKD</th><th>中國運費 HKD</th><th>補寄成本 HKD</th><th>香港送貨</th></tr></thead><tbody>${rows}</tbody></table></div>
        <div style="margin-top:20px"><button class="btn btn-primary" type="submit">儲存並更新 Dashboard</button></div>
      </form>` : '<div class="alert alert-success">所選月份所有訂單成本已齊，暫時冇資料需要填。</div>'}
    </div></div>`;
    const extraHead = `<style>
      .owner-item-costs{display:grid;gap:9px;min-width:250px}.owner-item-cost{display:grid;grid-template-columns:minmax(110px,1fr) minmax(125px,150px);align-items:center;gap:9px;padding-bottom:8px;border-bottom:1px solid #eee}.owner-item-cost:last-child{padding-bottom:0;border-bottom:0}.owner-item-cost span{font-size:12px}.owner-item-cost small{display:block;margin-top:2px;color:#64748b;font-weight:400;max-width:220px;white-space:normal}.owner-item-cost input{width:100%}@media(max-width:600px){.owner-item-cost{grid-template-columns:1fr}.owner-item-cost small{max-width:none}}
    </style>`;
    res.send(renderPage('待補訂單成本', content, extraHead));
  } catch (error: any) {
    console.error('Unable to render supplier cost page:', error);
    res.status(500).send(renderPage('Error', `<div class="alert alert-danger">${escapeHtml(error.message)}</div>`));
  }
});

const syncSupplierShippingFinance = async (orderItemIds: string[]): Promise<void> => {
  const orderIds = new Set<string>();
  for (const itemId of orderItemIds) {
    const item = await tableOrderItems.find(itemId);
    for (const orderId of Array.isArray(item.fields['Order']) ? item.fields['Order'] as string[] : []) {
      orderIds.add(orderId);
    }
  }
  const months = new Set<string>();
  for (const orderId of orderIds) {
    const order = await tableOrders.find(orderId);
    const month = getOrderFinanceMonth(order.fields['Internal 1 Order No'] || order.fields['Internal Order No']);
    if (month) months.add(month);
  }
  for (const month of months) await syncMonthlyFinance(month);
};

const supplierShippingAdapter = new AirtableSupplierShippingAdapter({
  orderItems: tableOrderItems as any,
  chinaShipments: tableChinaShipments as any,
  receipts: tableSupplierSyncReceipts as any,
}, syncSupplierShippingFinance);
const supplierShippingReceiver = new SupplierShippingReceiver(supplierShippingAdapter);

const logSupplierShippingStatus = (
  event: 'signature_rejected' | 'mapping_result' | 'mapping_lookup_failed' | 'batch_result' | 'batch_exception',
  detail: Record<string, string | number>,
): void => {
  // Deliberately log only bounded technical status. Never include request
  // headers, bodies, item numbers, record IDs, signatures, or credentials.
  console.warn('[supplier-shipping]', JSON.stringify({ event, ...detail }));
};

const requireSupplierShippingSignature = (req: Request, res: Response): boolean => {
  if (!supplierShippingEnabled()) {
    res.status(503).json({ status: 'disabled', code: 'supplier_shipping_not_enabled' });
    return false;
  }
  const verification = verifySupplierShippingApiRequest(req);
  if (!verification.ok) {
    const status = verification.code === 'not_configured_or_unknown_key' || verification.code === 'not_configured'
      ? 503
      : 401;
    logSupplierShippingStatus('signature_rejected', { code: verification.code, status });
    res.status(status).json({ status: 'rejected', code: verification.code });
    return false;
  }
  return true;
};

app.post('/api/integrations/supplier-shipping/v1/order-item-mappings', async (req: Request, res: Response) => {
  if (!requireSupplierShippingSignature(req, res)) return;
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)
      || Object.keys(req.body).some(key => key !== 'items')
      || !Array.isArray(req.body.items) || req.body.items.length < 1 || req.body.items.length > 20) {
      return res.status(400).json({ status: 'rejected', code: 'invalid_mapping_request' });
    }
    const seenSourceIds = new Set<string>();
    const requestedItems: Array<{
      sourceItemId: string;
      itemNo: string;
      fallbackKeys: string[];
    }> = [];
    const candidateItemNos = new Set<string>();
    for (const raw of req.body.items) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)
        || Object.keys(raw).some(key => !['sourceItemId', 'itemNo'].includes(key))) {
        return res.status(400).json({ status: 'rejected', code: 'invalid_mapping_request' });
      }
      const sourceItemId = String(raw.sourceItemId || '').trim();
      const itemNo = String(raw.itemNo || '').trim();
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(sourceItemId) || !itemNo || itemNo.length > 80 || /\p{Cc}/u.test(itemNo)
        || seenSourceIds.has(sourceItemId)) {
        return res.status(400).json({ status: 'rejected', code: 'invalid_mapping_request' });
      }
      seenSourceIds.add(sourceItemId);
      const exactKey = itemNo.normalize('NFKC').trim().toUpperCase();
      const fallbackKeys = supplierShippingItemNoLookupKeys(itemNo)
        .filter(key => key !== exactKey);
      requestedItems.push({ sourceItemId, itemNo, fallbackKeys });
      candidateItemNos.add(itemNo);
      for (const key of fallbackKeys) candidateItemNos.add(key);
    }
    const exactCandidateFormulas = [...candidateItemNos].map(key =>
      `{Item No} = '${safeFormulaLiteral(key)}'`);
    const records = await tableOrderItems.select({
      filterByFormula: exactCandidateFormulas.length === 1
        ? exactCandidateFormulas[0]
        : `OR(${exactCandidateFormulas.join(',')})`,
      maxRecords: 100,
    }).firstPage();
    const mappings = requestedItems.map(({ sourceItemId, itemNo, fallbackKeys }) => {
      const exactRecords = records.filter(record => String(record.fields['Item No'] || '') === itemNo);
      const matchedRecords = exactRecords.length > 0
        ? exactRecords
        : records.filter(record => fallbackKeys.includes(String(record.fields['Item No'] || '')));
      return matchedRecords.length === 1
        ? { sourceItemId, status: 'matched', orderItemRecordId: matchedRecords[0].id }
        : { sourceItemId, status: matchedRecords.length === 0 ? 'missing' : 'ambiguous' };
    });
    logSupplierShippingStatus('mapping_result', {
      matched: mappings.filter(mapping => mapping.status === 'matched').length,
      missing: mappings.filter(mapping => mapping.status === 'missing').length,
      ambiguous: mappings.filter(mapping => mapping.status === 'ambiguous').length,
    });
    res.json({ status: mappings.every(mapping => mapping.status === 'matched') ? 'matched' : 'review_required', mappings });
  } catch (error: any) {
    const upstreamStatus = Number(error?.statusCode ?? error?.status);
    logSupplierShippingStatus('mapping_lookup_failed', {
      status: 503,
      upstreamStatus: Number.isFinite(upstreamStatus) ? upstreamStatus : 0,
    });
    res.status(503).json({ status: 'retryable_failure', code: 'mapping_lookup_failed' });
  }
});

app.post('/api/integrations/supplier-shipping/v1/batches', async (req: Request, res: Response) => {
  if (!requireSupplierShippingSignature(req, res)) return;
  try {
    const result = await supplierShippingReceiver.receive(req.body);
    const status = result.status === 'committed'
      ? 201
      : result.status === 'already_committed'
        ? 200
        : result.status === 'retryable_failure'
          ? 503
          : 409;
    logSupplierShippingStatus('batch_result', {
      status,
      outcome: result.status,
      code: result.code,
    });
    res.status(status).json(result);
  } catch (error: any) {
    if (error instanceof SupplierShippingContractError) {
      logSupplierShippingStatus('batch_result', { status: 400, outcome: 'rejected', code: error.code });
      return res.status(400).json({ status: 'rejected', code: error.code });
    }
    const upstreamStatus = Number(error?.statusCode ?? error?.status);
    const rawCode = String(error?.error ?? error?.code ?? 'unknown');
    logSupplierShippingStatus('batch_exception', {
      status: 503,
      upstreamStatus: Number.isFinite(upstreamStatus) ? upstreamStatus : 0,
      code: /^[A-Za-z0-9_-]{1,80}$/.test(rawCode) ? rawCode : 'unknown',
    });
    res.status(503).json({ status: 'retryable_failure', code: 'supplier_shipping_unavailable' });
  }
});

app.post('/admin/china-shipments', requireAdmin, requireSameOrigin, async (req: Request, res: Response) => {
  try {
    if (!safeEqual(String(req.body.csrf || ''), getOwnerFormToken())) {
      return res.status(403).type('text/plain').send('Invalid form token.');
    }
    const selectedMonth = String(req.body.month || getHongKongMonth());
    monthBounds(selectedMonth);
    const shipmentDate = String(req.body.shipment_date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(shipmentDate)) throw new Error('請輸入正確 Shipment Date。');

    const selectedItemIds = Object.keys(req.body || {})
      .filter(key => key.startsWith('shipment_item_') && String(req.body[key] || '') === '1')
      .map(key => key.slice('shipment_item_'.length))
      .filter(Boolean);
    if (!selectedItemIds.length) throw new Error('請至少選擇一個 Order Item。');
    if (new Set(selectedItemIds).size !== selectedItemIds.length) throw new Error('Order Item 選擇重複，請重新整理再試。');

    const [allOrderItems, allOrders] = await Promise.all([
      tableOrderItems.select().all(),
      tableOrders.select().all(),
    ]);
    const orderItemsById = new Map(allOrderItems.map(record => [record.id, record]));
    const ordersById = new Map(allOrders.map(record => [record.id, record]));
    const shipmentItems: ChinaShipmentInputItem[] = [];
    const affectedMonths = new Set<string>();

    for (const itemId of selectedItemIds) {
      const itemRecord = orderItemsById.get(itemId);
      if (!itemRecord) throw new Error(`找不到 Order Item ${itemId}，請重新整理再試。`);
      const linkedShipments = Array.isArray(itemRecord.fields['China Shipments'])
        ? itemRecord.fields['China Shipments'] as string[]
        : [];
      if (linkedShipments.length > 0) {
        throw new Error(`${String(itemRecord.fields['Item No'] || itemId)} 已連接其他 China Shipment，今次冇建立重複批次。`);
      }
      const itemLabel = String(itemRecord.fields['Item No'] || itemId);
      const pieceCount = Number(req.body[`shipment_piece_count_${itemId}`]);
      if (!Number.isInteger(pieceCount) || pieceCount <= 0 || pieceCount > 100) {
        throw new Error(`請輸入 ${itemLabel} 正確嘅貨物件數（1–100）。`);
      }
      const pieceWeights: string[] = [];
      for (let pieceIndex = 1; pieceIndex <= pieceCount; pieceIndex += 1) {
        pieceWeights.push(String(req.body[`shipment_piece_weight_${itemId}_${pieceIndex}`] ?? ''));
      }
      shipmentItems.push({
        orderItemRecordId: itemId,
        itemLabel,
        linkedChinaShipmentIds: linkedShipments,
        pieceWeightsKg: pieceWeights,
      });

      const linkedOrders = Array.isArray(itemRecord.fields['Order']) ? itemRecord.fields['Order'] as string[] : [];
      for (const orderId of linkedOrders) {
        const order = ordersById.get(orderId);
        if (!order) continue;
        const month = getOrderFinanceMonth(order.fields['Internal 1 Order No'] || order.fields['Internal Order No']);
        if (month) affectedMonths.add(month);
      }
    }

    const plan = buildChinaShipmentWritePlan({
      shipmentNo: String(req.body.shipment_no || '').trim() || null,
      shipmentDate,
      sfFreightRmb: req.body.sf_freight_rmb,
      sfActualWeightKg: String(req.body.sf_actual_weight_kg ?? '').trim() || null,
      sfChargeableWeightKg: String(req.body.sf_chargeable_weight_kg ?? '').trim() || null,
      items: shipmentItems,
    }, date => `SF-${date.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`);
    const shipmentNo = plan.shipmentNo;
    const escapedShipmentNo = shipmentNo.replace(/'/g, "\\'");
    const duplicate = await tableChinaShipments.select({
      filterByFormula: `{Shipment No.} = '${escapedShipmentNo}'`,
      maxRecords: 1,
    }).firstPage();
    if (duplicate.length > 0) throw new Error(`Shipment No. ${shipmentNo} 已存在，請輸入另一個單號。`);

    const itemUpdates = plan.itemUpdates.map(update => ({
      id: update.id,
      fields: update.fields as unknown as FieldSet,
    }));
    for (let index = 0; index < itemUpdates.length; index += 10) {
      await tableOrderItems.update(itemUpdates.slice(index, index + 10));
    }

    await tableChinaShipments.create([{ fields: plan.shipmentFields as unknown as FieldSet }]);

    for (const month of affectedMonths) await syncMonthlyFinance(month);
    const params = new URLSearchParams({
      month: selectedMonth,
      chinaSaved: '1',
      shipmentNo,
      itemCount: String(plan.itemCount),
      pieceCount: String(plan.pieceCount),
      totalWeight: plan.totalWeightKg.toFixed(2),
      freight: Number(plan.shipmentFields['SF Freight RMB']).toFixed(2),
    });
    res.redirect(`/admin/costs?${params.toString()}`);
  } catch (error: any) {
    console.error('Unable to create China Shipment:', error);
    res.status(500).send(renderPage('建立中國運費批次失敗', `<div class="alert alert-danger">${escapeHtml(error.message)}</div><a class="btn btn-outline" href="/admin/costs">返回補成本資料</a>`));
  }
});

app.post('/admin/costs', requireAdmin, requireSameOrigin, async (req: Request, res: Response) => {
  try {
    if (!safeEqual(String(req.body.csrf || ''), getOwnerFormToken())) {
      return res.status(403).type('text/plain').send('Invalid form token.');
    }
    const selectedMonth = String(req.body.month || getHongKongMonth());
    const updatesById = new Map<string, FieldSet>();
    const itemUpdatesById = new Map<string, FieldSet>();
    const writablePrefixes: Record<string, string> = {
      supplier_: 'Actual Supplier Cost HKD',
      china_: 'Actual China Freight HKD',
      reissue_: 'Actual Reissue Cost HKD',
    };
    for (const [key, rawValue] of Object.entries(req.body || {})) {
      if (key.startsWith('supplier_item_')) {
        const id = key.slice('supplier_item_'.length);
        const raw = String(rawValue ?? '').trim();
        if (!id || !raw) continue;
        const value = Number(raw);
        if (!Number.isFinite(value) || value < 0) continue;
        itemUpdatesById.set(id, { 'Supplier Cost HKD': value });
        continue;
      }
      const prefix = Object.keys(writablePrefixes).find(candidate => key.startsWith(candidate));
      if (!prefix) continue;
      const id = key.slice(prefix.length);
      const raw = String(rawValue ?? '').trim();
      if (!id || !raw) continue;
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0) continue;
      const fields = updatesById.get(id) || {};
      fields[writablePrefixes[prefix]] = value;
      updatesById.set(id, fields);
    }
    const affectedOrderIds = new Set<string>();
    const itemUpdates = Array.from(itemUpdatesById, ([id, fields]) => ({ id, fields }));
    const existingOrderItems = itemUpdates.length > 0
      ? await tableOrderItems.select().all()
      : [];
    for (const itemUpdate of itemUpdates) {
      const existingItem = existingOrderItems.find(itemRecord => itemRecord.id === itemUpdate.id);
      const linkedOrders = existingItem && Array.isArray(existingItem.fields['Order'])
        ? existingItem.fields['Order'] as string[]
        : [];
      for (const orderId of linkedOrders) affectedOrderIds.add(orderId);
    }
    for (let index = 0; index < itemUpdates.length; index += 10) {
      const updatedItems = await tableOrderItems.update(itemUpdates.slice(index, index + 10));
      for (const itemRecord of updatedItems) {
        const linkedOrders = Array.isArray(itemRecord.fields['Order'])
          ? itemRecord.fields['Order'] as string[]
          : [];
        for (const orderId of linkedOrders) affectedOrderIds.add(orderId);
      }
    }

    // Only write the Order-level total when every linked Item has a supplier
    // cost. This keeps Finance Data Status pending if the owner fills one Item
    // now and returns to complete the remaining Item later.
    if (affectedOrderIds.size > 0) {
      const allOrderItems = await tableOrderItems.select().all();
      for (const orderId of affectedOrderIds) {
        const linkedItems = allOrderItems.filter(itemRecord => {
          const linkedOrders = Array.isArray(itemRecord.fields['Order'])
            ? itemRecord.fields['Order'] as string[]
            : [];
          return linkedOrders.includes(orderId);
        });
        const allItemCostsEntered = linkedItems.length > 0 && linkedItems.every(itemRecord => {
          const submittedFields = itemUpdatesById.get(itemRecord.id);
          const value = submittedFields?.['Supplier Cost HKD'] ?? itemRecord.fields['Supplier Cost HKD'];
          return typeof value === 'number' && Number.isFinite(value) && value >= 0;
        });
        if (!allItemCostsEntered) continue;
        const supplierTotal = linkedItems.reduce((sum, itemRecord) => {
          const submittedFields = itemUpdatesById.get(itemRecord.id);
          const itemCost = Number(submittedFields?.['Supplier Cost HKD'] ?? itemRecord.fields['Supplier Cost HKD']) || 0;
          // Supplier Cost HKD is already the actual total charged by 小糖 for
          // this whole Order Item, so QTY must not multiply it a second time.
          return sum + itemCost;
        }, 0);
        const fields = updatesById.get(orderId) || {};
        fields['Actual Supplier Cost HKD'] = supplierTotal;
        updatesById.set(orderId, fields);
      }
    }

    const updates = Array.from(updatesById, ([id, fields]) => ({ id, fields }));
    if (!updates.length && !itemUpdates.length) {
      return res.redirect(`/admin/costs?month=${encodeURIComponent(selectedMonth)}`);
    }
    for (let index = 0; index < updates.length; index += 10) {
      await tableOrders.update(updates.slice(index, index + 10));
    }
    const months = new Set<string>();
    const financeOrderIds = new Set([...updates.map(update => update.id), ...affectedOrderIds]);
    for (const orderId of financeOrderIds) {
      const record = await tableOrders.find(orderId);
      const month = getOrderFinanceMonth(record.fields['Internal 1 Order No'] || record.fields['Internal Order No']);
      if (month) months.add(month);
    }
    for (const month of months) await syncMonthlyFinance(month);
    res.redirect(`/admin/costs?month=${encodeURIComponent(selectedMonth)}&saved=1`);
  } catch (error: any) {
    console.error('Unable to save supplier costs:', error);
    res.status(500).send(renderPage('Error', `<div class="alert alert-danger">${escapeHtml(error.message)}</div>`));
  }
});

app.post('/admin/finance/sync', requireAdmin, requireSameOrigin, async (req: Request, res: Response) => {
  try {
    const month = String(req.body.month || req.query.month || getHongKongMonth());
    const result = await syncMonthlyFinance(month);
    res.json({ ok: true, ...result });
  } catch (error: any) {
    console.error('Finance sync failed:', error);
    res.status(500).json({ ok: false, error: error.message });
  }
});

// ─── Root redirect ───────────────────────────────────────────────────────────
app.get('/', (_req: Request, res: Response) => res.redirect('/quotes'));

// Search engines must be able to crawl the subdomain while response-level
// noindex directives remove previously indexed documents.
app.get('/robots.txt', (_req: Request, res: Response) => {
  res.type('text/plain').send('User-agent: *\nAllow: /\n');
});

app.all(['/sitemap.xml', '/sitemap_index.xml'], (_req: Request, res: Response) => {
  res.status(410).type('text/plain').send('Sitemap is not available.');
});

app.use((_req: Request, res: Response) => publicDocumentNotFound(res));

// ─── Start server ────────────────────────────────────────────────────────────
const onServerListening = () => {
  console.log(`LKS Quote System running on port ${PORT}`);
  console.log(`Public Base URL: ${PUBLIC_BASE_URL}`);
  console.log(`Dashboard: ${PUBLIC_BASE_URL}/quotes`);
  if (LOCAL_QUOTE_FIXTURE) {
    console.log(`TEST-ONLY original Create Quote: ${PUBLIC_BASE_URL}${LOCAL_QUOTE_FIXTURE.urls.create}`);
    console.log(`TEST-ONLY original Share: ${PUBLIC_BASE_URL}${LOCAL_QUOTE_FIXTURE.urls.share}`);
    console.log(`TEST-ONLY original Invoice: ${PUBLIC_BASE_URL}${LOCAL_QUOTE_FIXTURE.urls.invoice}`);
  }
  if (adminConfigured() && options.environment.NODE_ENV !== 'test') {
    syncMonthlyFinance().catch(error => console.error('Initial finance sync failed:', error));
    setInterval(() => {
      syncMonthlyFinance().catch(error => console.error('Scheduled finance sync failed:', error));
    }, 6 * 60 * 60 * 1000).unref();
  } else if (!adminConfigured()) {
    console.warn('Owner login configuration is incomplete; all owner routes are fail-closed.');
  }
};

return { app, configureAttribution: configureAttributionForApp, activateAttribution: activateAttributionForApp, start: () => {
  if (LOCAL_QUOTE_FIXTURE) app.listen(Number(PORT), '127.0.0.1', onServerListening);
  else app.listen(PORT, onServerListening);
} };
};

if (require.main === module) {
  require('dotenv').config();
  const runtime = createQuoteApp({
    environment: process.env,
    useLegacyFixture: true,
    onMissingRequiredEnvironment: name => {
      console.error(`Missing required environment variable: ${name}`);
      process.exit(1);
    },
  });
  activeAttributionConfiguration = runtime.configureAttribution;
  // Preparation may align runtime/config only. Production remains literal-disabled
  // until a separate, explicit activation approval changes this exact boolean.
  const ATTRIBUTION_ACTIVATION_ENABLED = false;
  // Separate literal gate: no probe route or plan read in the normal release.
  const ATTRIBUTION_SYNTHETIC_ACCEPTANCE_ENABLED = false;
  if (ATTRIBUTION_ACTIVATION_ENABLED) {
    try {
      const approvedDeployment = loadApprovedAttributionDeploymentFile(
        attributionDeploymentConfigPath,
        process.version,
        { kind: 'production' },
      );
      runtime.activateAttribution({
        enabled: true,
        storePath: approvedDeployment.storePath,
        pathPolicy: { kind: 'production' },
        exclusiveWriterConfirmed: approvedDeployment.exclusiveWriterConfirmed,
        proofKey: () => readAttributionProofKeyFile(attributionProofKeyPath),
        mapping: approvedDeployment.mapping,
        publicPaths: approvedDeployment.publicPaths,
        campaignKeys: approvedDeployment.campaignKeys,
        nodeVersion: process.version,
        now: () => Date.now(),
        report: message => console.error(message),
      }, ATTRIBUTION_SYNTHETIC_ACCEPTANCE_ENABLED);
    } catch {
      console.error(attributionConfigurationFailure);
    }
  }
  runtime.start();
}
