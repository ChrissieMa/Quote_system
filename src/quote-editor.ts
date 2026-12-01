import crypto from 'node:crypto';
import type { Express, RequestHandler, Request } from 'express';

type Fields = Record<string, any>;
type RecordLike = { id: string; fields: Fields };
type Plan = { recordId: string; snapshot: string; owner: string; expires: number; fields: Fields; jobs: any[]; applied?: boolean };

export const isEditableDraft = (fields: Fields): boolean => /^draft$/i.test(String(fields.Status || ''))
  && !['Order Ref', 'Converted Order No', 'Converted Invoice No', 'Converted At', 'Invoice Public Token']
    .some(name => Boolean(fields[name]));

export const quoteEditSnapshot = (fields: Fields): string => crypto.createHash('sha256')
  .update(JSON.stringify(Object.fromEntries(Object.entries(fields).sort(([a], [b]) => a.localeCompare(b)))))
  .digest('hex');

const itemFields = ['forWhat', 'description', 'dimensionBasis', 'interL', 'interD', 'interH', 'outerL', 'outerD', 'outerH', 'noOfLevels', 'levelHeights', 'qty'];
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
    promotionType: fields['Promotion / Offer Type'] || '',
    discountType: fields['Discount Type'] || '無折扣',
    discountMultiplier: fields['Discount Multiplier'] ?? '',
    discountAmountHkd: fields['Discount Amount HKD'] || 0,
    deliveryChargeMode: fields['Delivery Charge Mode'] || '已包本地送貨',
    deliveryOfferReason: fields['Delivery Offer Reason'] || '',
    notes: text(body.notes, 30000), terms: String(fields['Terms and Conditions'] || ''), quoteLanguage: language, validUntil,
    items: original.map((item, index) => {
      const submitted = body.items[index];
      if (!submitted || typeof submitted !== 'object') throw new Error('項目格式不正確。');
      const edited = { ...item };
      for (const key of itemFields) {
        if (submitted[key] !== undefined) edited[key] = text(submitted[key], ['description', 'levelHeights'].includes(key) ? 5000 : 500);
      }
      // Freight and profit are row totals. Always take them from the saved Quote,
      // never the browser, even when dimensions or QTY are changed.
      edited.freight = item.freight || 0;
      edited.hongKongDelivery = item.hongKongDelivery ?? item.deliveryCostReserve ?? 0;
      edited.profit = item.profit || 0;
      edited.optionalAddonSelections = (Array.isArray(item.optionalAddons) ? item.optionalAddons : []).map((addon: any) => addon.name);
      return edited;
    }),
  };
};

export const installQuoteEditor = (dependencies: {
  app: Express; table: any; requireAdmin: RequestHandler; requireSameOrigin: RequestHandler;
  formToken(): string; renderPage(title: string, content: string): string;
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
      const fields = record.fields;
      const items: Fields[] = JSON.parse(String(fields['Quote Items JSON'] || '[]'));
      const input = (label: string, key: string, value: unknown, numeric = false) => `<label>${escape(label)}<input data-key="${escape(key)}" type="${numeric ? 'number' : 'text'}" ${numeric ? 'min="0.1" step="0.1"' : ''} value="${escape(value)}"></label>`;
      const rows = items.map((item, index) => {
        const type = String(item.itemType || '');
        const manual = type === '階梯' || type.includes('Display Case') || type.startsWith('單塊');
        const dimensions = manual ? ['outerL', 'outerD', 'outerH'] : item.dimensionBasis === '外尺寸為準' ? ['outerL', 'outerD', 'outerH'] : ['interL', 'interD', 'interH'];
        return `<fieldset class="edit-item" data-index="${index}"><legend>${index + 1}. ${escape(type)}</legend>
          <p>${escape((item.accessories || []).join('、'))}</p>
          <p>${dimensions[0] === 'outerL' ? '外尺寸（cm）' : '內尺寸（cm）；外尺寸會按原有結構自動計算'}</p>
          <div class="edit-grid">${dimensions.filter(key => type !== '單塊燈板' || key !== 'outerH').map((key, i) => input(['長 L', '深 D', '高 H'][i], key, item[key], true)).join('')}
          ${type.includes('Display Case') ? ['interL', 'interD'].map((key, i) => input(['每層內長', '每層內深'][i], key, item[key], true)).join('') : ''}
          ${type === '階梯' || type.includes('Display Case') ? input('層數', 'noOfLevels', item.noOfLevels, true) : ''}
          ${type.includes('Display Case') ? input('每層內高（依次以 / 分開）', 'levelHeights', item.levelHeights) : ''}
          ${input('數量', 'qty', item.qty, true)}${!type.startsWith('單塊') ? input('擺放物品', 'forWhat', item.forWhat) : ''}</div>
          <label>描述<textarea data-key="description">${escape(item.description)}</textarea></label>
          <p>保留原數：中國運費 HK$${escape(item.freight || 0)}｜香港運費 HK$${escape(item.hongKongDelivery ?? item.deliveryCostReserve ?? 0)}｜利潤 HK$${escape(item.profit || 0)}（均為此行總數）</p>
        </fieldset>`;
      }).join('');
      const config = JSON.stringify({ path: `/admin/quote/${record.id}/edit`, snapshot: quoteEditSnapshot(fields), csrf: d.formToken() }).replace(/</g, '\\u003c');
      res.send(d.renderPage('修改報價', `<div class="doc-card"><div class="doc-body">
        <h2>修改報價 ${escape(fields['Quote Number'])}</h2><p>修改後會自動重計產品／配件價錢；中國運費、香港運費、利潤及原本優惠保持不變。原本報價連結會沿用。</p>
        <form id="quoteEditForm">${rows}<label>語言<select id="editLanguage"><option ${fields['Quote Language'] !== 'English' ? 'selected' : ''}>中文</option><option ${fields['Quote Language'] === 'English' ? 'selected' : ''}>English</option></select></label>
        <label>有效日期<input type="date" id="editValidUntil" value="${escape(fields['Valid Until'])}"></label>
        <label>Notes<textarea id="editNotes" rows="8">${escape(fields.Notes)}</textarea></label>
        <button class="btn btn-primary" id="editPreview" type="submit">重新計價並預覽</button> <a class="btn btn-outline" href="/quotes">返回</a>
        <div id="editResult" role="status" aria-live="polite"></div><button class="btn btn-primary" id="editConfirm" type="button" hidden>確認儲存修改</button></form>
        </div></div><style>.edit-item{padding:14px;margin:16px 0;border:1px solid #ddd}.edit-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}#quoteEditForm label{display:block;margin:8px 0}#quoteEditForm input,#quoteEditForm textarea,#quoteEditForm select{display:block;width:100%;padding:8px;box-sizing:border-box}#quoteEditForm [hidden]{display:none!important}#editResult{margin:14px 0;white-space:pre-line}.edit-item p{font-size:13px;color:#555}</style>
        <script>(function(){var config=${config},form=document.getElementById('quoteEditForm'),result=document.getElementById('editResult'),confirm=document.getElementById('editConfirm'),pending='',revision=0;
        function invalidate(){revision++;pending='';confirm.hidden=true;result.textContent='內容已更改，請重新計價並預覽。';}form.addEventListener('input',invalidate);form.addEventListener('change',invalidate);
        function send(path,body){return fetch(config.path+path,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json','x-csrf-token':config.csrf},body:JSON.stringify(body)}).then(function(r){return r.json().then(function(data){if(!r.ok)throw new Error(data.error||'未能儲存');return data;});});}
        form.addEventListener('submit',function(e){e.preventDefault();pending='';confirm.hidden=true;var requestedRevision=++revision;var items=Array.from(form.querySelectorAll('.edit-item')).map(function(row){var item={};row.querySelectorAll('[data-key]').forEach(function(input){item[input.getAttribute('data-key')]=input.value;});return item;});
        send('/preview',{snapshot:config.snapshot,items:items,notes:document.getElementById('editNotes').value,validUntil:document.getElementById('editValidUntil').value,quoteLanguage:document.getElementById('editLanguage').value}).then(function(data){if(requestedRevision!==revision)return;pending=data.confirmationId;result.textContent=['原本總額：HK$'+data.oldTotal,'重新計價後：HK$'+data.newTotal,'中國運費、香港運費及利潤已保留原數。請確認新總額後儲存。'].join(String.fromCharCode(10));confirm.hidden=false;}).catch(function(error){if(requestedRevision===revision)result.textContent=error.message;});});
        confirm.addEventListener('click',function(){if(!pending)return;confirm.disabled=true;send('/confirm',{confirmationId:pending}).then(function(){result.textContent='已儲存，報價連結維持不變。';confirm.hidden=true;document.getElementById('editPreview').disabled=true;form.querySelectorAll('input,textarea,select').forEach(function(input){input.disabled=true;});}).catch(function(error){result.textContent=error.message;confirm.disabled=false;});});})();</script>`));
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
