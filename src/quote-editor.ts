import crypto from 'node:crypto';
import type { Express, RequestHandler, Request, Response } from 'express';

type Fields = Record<string, any>;
type RecordLike = { id: string; fields: Fields };
type Plan = { recordId: string; snapshot: string; owner: string; expires: number; fields: Fields; jobs: any[]; applied?: boolean };

export const isEditableDraft = (fields: Fields): boolean => /^draft$/i.test(String(fields.Status || ''))
  && !['Order Ref', 'Converted Order No', 'Converted Invoice No', 'Converted At', 'Invoice Public Token']
    .some(name => Boolean(fields[name]));

export const quoteEditSnapshot = (fields: Fields): string => crypto.createHash('sha256')
  .update(JSON.stringify(Object.fromEntries(Object.entries(fields).sort(([a], [b]) => a.localeCompare(b)))))
  .digest('hex');

const itemFields = ['itemType', 'dimensionBasis', 'forWhat', 'description', 'interL', 'interD', 'interH', 'outerL', 'outerD', 'outerH', 'noOfLevels', 'levelHeights', 'qty'];
export const quoteEditorInput = (fields: Fields, body: any): Fields => {
  if (!isEditableDraft(fields)) throw new Error('只可修改未轉 Invoice 嘅 Draft 報價。');
  const original: Fields[] = JSON.parse(String(fields['Quote Items JSON'] || '[]'));
  if (!original.length || !Array.isArray(body.items) || body.items.length !== original.length) {
    throw new Error('項目數量已改變，請重新開啟修改頁面。');
  }
  const text = (value: unknown, limit: number) => {
    if (typeof value !== 'string' || value.length > limit) throw new Error('內容過長或格式不正確。');
    return value;
  };
  const language = text(body.quoteLanguage, 20);
  if (!['中文', 'English'].includes(language)) throw new Error('報價語言不正確。');
  const validUntil = text(body.validUntil, 10);
  if (validUntil && (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil) || !Number.isFinite(Date.parse(validUntil)))) {
    throw new Error('有效日期不正確。');
  }
  return {
    promotionType: body.promotionType === undefined ? fields['Promotion / Offer Type'] || '' : text(body.promotionType, 100),
    discountType: body.discountType === undefined ? fields['Discount Type'] || '無折扣' : text(body.discountType, 100),
    discountMultiplier: body.discountMultiplier === undefined ? fields['Discount Multiplier'] ?? '' : text(body.discountMultiplier, 100),
    discountAmountHkd: body.discountAmountHkd === undefined ? fields['Discount Amount HKD'] || 0 : text(body.discountAmountHkd, 100),
    deliveryChargeMode: fields['Delivery Charge Mode'] || '已包本地送貨',
    deliveryOfferReason: body.deliveryOfferReason === undefined ? fields['Delivery Offer Reason'] || '' : text(body.deliveryOfferReason, 100),
    notes: text(body.notes, 30000), terms: body.terms === undefined ? String(fields['Terms and Conditions'] || '') : text(body.terms, 30000), quoteLanguage: language, validUntil,
    items: original.map((item, index) => {
      const submitted = body.items[index];
      if (!submitted || typeof submitted !== 'object') throw new Error('項目格式不正確。');
      const edited = { ...item };
      for (const key of itemFields) {
        if (submitted[key] !== undefined) edited[key] = text(submitted[key], ['description', 'levelHeights'].includes(key) ? 5000 : 500);
      }
      if (edited.itemType !== item.itemType && !['Display box 展示盒', 'Display Case 疊高展示櫃', '階梯', '單塊燈板', '單塊板件'].includes(edited.itemType)) throw new Error('產品類型不正確。');
      if (submitted.dimensionBasis !== undefined && !['內尺寸為準', '外尺寸為準'].includes(edited.dimensionBasis)) throw new Error('尺寸基準不正確。');
      const names = (value: any, limit: number) => {
        if (!Array.isArray(value) || value.length > limit) throw new Error('配件格式不正確。');
        return value.map(name => text(name, 200));
      };
      if (submitted.accessories !== undefined) edited.accessories = names(submitted.accessories, 100);
      if (submitted.accessoryQty !== undefined) {
        const quantities = submitted.accessoryQty;
        if (!quantities || typeof quantities !== 'object' || Array.isArray(quantities) || Object.keys(quantities).length > 100) throw new Error('配件數量格式不正確。');
        edited.accessoryQty = Object.fromEntries(Object.entries(quantities).map(([name, value]) => {
          const quantity = Number(value);
          if (name.length > 200 || !Number.isInteger(quantity) || quantity < 0 || quantity > 100) throw new Error('配件數量不正確。');
          return [name, quantity];
        }));
      }
      if (submitted.customAccessories !== undefined) {
        if (!Array.isArray(submitted.customAccessories) || submitted.customAccessories.length > 10) throw new Error('自訂配件格式不正確。');
        edited.customAccessories = submitted.customAccessories.map((entry: any) => {
          const amountHkd = Number(entry?.amountHkd);
          if (!Number.isFinite(amountHkd) || amountHkd < 0 || amountHkd > 1_000_000) throw new Error('自訂配件價錢不正確。');
          return { name: text(entry?.name, 80), amountHkd };
        });
      }
      // Freight and profit are row totals. Always take them from the saved Quote,
      // never the browser, even when dimensions or QTY are changed.
      edited.freight = item.freight || 0;
      edited.hongKongDelivery = item.hongKongDelivery ?? item.deliveryCostReserve ?? 0;
      edited.profit = item.profit || 0;
      edited.optionalAddonSelections = submitted.optionalAddonSelections === undefined
        ? (Array.isArray(item.optionalAddons) ? item.optionalAddons : []).map((addon: any) => addon.name)
        : names(submitted.optionalAddonSelections, 30);
      return edited;
    }),
  };
};

export const installQuoteEditor = (dependencies: {
  app: Express; table: any; requireAdmin: RequestHandler; requireSameOrigin: RequestHandler;
  formToken(): string; renderPage(title: string, content: string): string;
  renderEditor(req: Request, res: Response, record: RecordLike): Promise<void>;
  calculate(fields: Fields, body: Fields): { fields: Fields; jobs: any[] };
  converted(fields: Fields): Promise<boolean>;
  lifecycleLock: { run<T>(id: string, operation: () => Promise<T>): Promise<T> };
  itemsLock: { run<T>(id: string, operation: () => Promise<T>): Promise<T> };
  schedule(jobs: any[], id: string): void;
}): void => {
  const d = dependencies;
  const plans = new Map<string, Plan>();
  const escape = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const owner = (req: Request) => crypto.createHash('sha256').update(String(req.headers.cookie || '')).digest('hex');
  const eligible = async (record: RecordLike) => {
    if (!isEditableDraft(record.fields) || await d.converted(record.fields)) throw new Error('呢張報價已轉 Invoice 或已非 Draft，不能覆蓋。');
  };
  const find = async (id: string): Promise<RecordLike> => {
    if (!/^rec[A-Za-z0-9_]{1,100}$/.test(id)) throw new Error('報價記錄不正確。');
    return d.table.find(id);
  };
  const csrf: RequestHandler = (req, res, next) => {
    const a = Buffer.from(String(req.get('x-csrf-token') || ''));
    const b = Buffer.from(d.formToken());
    if (!a.length || a.length !== b.length || !crypto.timingSafeEqual(a, b)) { res.sendStatus(403); return; }
    next();
  };
  d.app.get('/admin/quote/:recordId/edit', d.requireAdmin, async (req, res) => {
    try {
      const record = await find(req.params.recordId);
      await eligible(record);
      await d.renderEditor(req, res, record);
    } catch (error: any) { res.status(409).send(d.renderPage('未能修改報價', `<p>${escape(error.message)}</p><a href="/quotes">返回報價清單</a>`)); }
  });
  d.app.post('/admin/quote/:recordId/edit/preview', d.requireAdmin, d.requireSameOrigin, csrf, async (req, res) => {
    try {
      const record = await find(req.params.recordId);
      await eligible(record);
      if (req.body.snapshot !== quoteEditSnapshot(record.fields)) throw new Error('報價已被更新，請重新開啟修改頁面。');
      const raw = quoteEditorInput(record.fields, req.body);
      const calculated = d.calculate(record.fields, raw);
      for (const [key, plan] of plans) if (plan.expires < Date.now()) plans.delete(key);
      if (plans.size >= 100) throw new Error('修改預覽暫時繁忙，請稍後再試。');
      const confirmationId = crypto.randomBytes(24).toString('hex');
      plans.set(confirmationId, { recordId: record.id, snapshot: quoteEditSnapshot(record.fields), owner: owner(req), expires: Date.now() + 15 * 60_000, ...calculated });
      res.json({ confirmationId, oldTotal: Number(record.fields.Total || 0), newTotal: calculated.fields.Total });
    } catch (error: any) { res.status(409).json({ error: error.message }); }
  });
  d.app.post('/admin/quote/:recordId/edit/confirm', d.requireAdmin, d.requireSameOrigin, csrf, async (req, res) => {
    try {
      const plan = plans.get(String(req.body.confirmationId || ''));
      if (!plan || plan.expires < Date.now() || plan.owner !== owner(req) || plan.recordId !== req.params.recordId) throw new Error('修改確認已過期，請重新預覽。');
      await d.lifecycleLock.run(plan.recordId, () => d.itemsLock.run(plan.recordId, async () => {
        if (plan.applied) return;
        const current = await find(plan.recordId);
        if (Object.entries(plan.fields).every(([key, value]) => JSON.stringify(current.fields[key] ?? null) === JSON.stringify(value ?? null))) {
          plan.applied = true;
          return;
        }
        await eligible(current);
        if (quoteEditSnapshot(current.fields) !== plan.snapshot) throw new Error('報價已被更新，請重新開啟修改頁面。');
        await d.table.update([{ id: plan.recordId, fields: plan.fields }]);
        const saved = await find(plan.recordId);
        if (Object.entries(plan.fields).some(([key, value]) => JSON.stringify(saved.fields[key] ?? null) !== JSON.stringify(value ?? null))) throw new Error('儲存後核對未通過，請重新開啟報價核實。');
        plan.applied = true;
      }));
      if (plan.jobs.length) { const jobs = plan.jobs; plan.jobs = []; d.schedule(jobs, plan.recordId); }
      res.json({ saved: true, total: plan.fields.Total });
    } catch (error: any) { res.status(409).json({ error: error.message }); }
  });
};
