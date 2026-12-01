// This controller only hydrates and submits the existing Create Quote form.
// Its markup, item controls and live pricing remain owned by the shared form.
const sharedQuoteEditorClient = (config: any): void => {
  const w: any = window;
  const doc: any = document;
  let revision = 0;
  let pending = '';
  const priceFields: Record<string, string> = { interL: '.f-il', interD: '.f-id', interH: '.f-ih', outerL: '.f-ol', outerD: '.f-od', outerH: '.f-oh', noOfLevels: '.f-lv', levelHeights: '.f-lh', qty: '.f-qty' };
  const initialInputs: Record<string, string>[] = [];
  const readPrices = (row: any) => Object.fromEntries(Object.entries(priceFields).map(([key, selector]) => [key, String(row.querySelector(selector)?.value ?? '')]));
  const value = (selector: string, input: any) => {
    const el = doc.querySelector(selector);
    if (!el) return;
    const text = String(input ?? '');
    if (el.tagName === 'SELECT' && !Array.from(el.options).some((option: any) => option.value === text)) {
      el.add(new Option(text || '不適用', text));
    }
    el.value = text;
  };
  const changed = (row: any, index: number) => {
    return Object.entries(priceFields).some(([key, selector]) => String(row.querySelector(selector)?.value ?? '') !== String((initialInputs[index] || config.items[index])[key] ?? ''));
  };
  const send = async (suffix: string, body: any) => {
    const response = await fetch(config.path + suffix, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-csrf-token': config.csrf }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '未能儲存');
    return data;
  };
  w.quoteEditReconcileSubtotal = (rows: any[]) => rows.reduce((sum, row, index) => {
    if (!config.items[index]) return sum;
    const amount = changed(row, index) ? Number(row.querySelector('.f-amt').value || 0) : Number(config.items[index].amount || 0);
    row.querySelector('.f-amt').value = amount.toFixed(2);
    return sum + amount;
  }, 0);
  w.quoteEditInitialize = () => {
    const form = doc.getElementById('quoteForm');
    const mapping: Record<string, any> = {
      '[name=contactName]': config.fields.contactName, '[name=phone]': config.fields.phone,
      '[name=contactMethod]': config.fields.contactMethod, '[name=contactHandle]': config.fields.contactHandle,
      '#quoteLanguage': config.fields.quoteLanguage, '#quoteSourceChannel': config.fields.channel,
      '#campaignSourceDetail': config.fields.campaign, '#inquiryRecordId': config.fields.inquiry,
      '#performanceMonthRecordId': config.fields.month, '#promotionType': config.fields.promotionType,
      '#discountType': config.fields.discountType, '#discountMultiplier': config.fields.discountMultiplier,
      '#discountAmountHkd': config.fields.discountAmountHkd, '#deliveryChargeMode': config.fields.deliveryChargeMode,
      '#deliveryOfferReason': config.fields.deliveryOfferReason,
      '[name=validUntil]': config.fields.validUntil, '[name=notes]': config.fields.notes, '[name=terms]': config.fields.terms,
    };
    Object.entries(mapping).forEach(([selector, input]) => value(selector, input));
    while (doc.querySelectorAll('#itemsBody tr').length < config.items.length) w.addRow();
    const rows = Array.from(doc.querySelectorAll('#itemsBody tr')) as any[];
    rows.forEach((row, index) => {
      const item = config.items[index];
      row.querySelector('.f-type').value = item.itemType;
      row.setAttribute('data-item-type', item.itemType);
      w.updateStandaloneItemEditor(row);
      const fields: Record<string, string> = { forWhat: '.f-for', interL: '.f-il', interD: '.f-id', interH: '.f-ih', outerL: '.f-ol', outerD: '.f-od', outerH: '.f-oh', noOfLevels: '.f-lv', levelHeights: '.f-lh', qty: '.f-qty', description: '.f-desc', freight: '.f-freight', hongKongDelivery: '.f-hk-delivery', profit: '.f-profit' };
      Object.entries(fields).forEach(([key, selector]) => { row.querySelector(selector).value = String(item[key] ?? ''); });
      row.querySelectorAll('.f-dimension-basis').forEach((input: any) => { input.checked = input.value === (item.dimensionBasis || '內尺寸為準'); });
      row.querySelector('.f-panel-face').value = item.forWhat || '';
      w.updateLevelHeightEditor(row);
      row.querySelectorAll('.f-acc-wrap input[type=checkbox]').forEach((input: any) => { input.checked = Boolean(item.accessoryQty[input.value]); });
      w.updateAccessoryEditor(row);
      row.querySelectorAll('.f-acc-qty').forEach((input: any) => { input.value = String(item.accessoryQty[input.getAttribute('data-name')] || 0); });
      const integrated = Boolean(item.accessoryQty['一體磁吸結構']);
      const lights = row.querySelector('.f-integrated-rgb-select');
      if (integrated && lights) {
        const selected = Array.from(lights.options).find((option: any) => option.value && item.accessoryQty[option.value]) as any;
        lights.value = selected ? selected.value : '';
        row.querySelectorAll('.f-regular-light-input').forEach((input: any) => { input.value = '0'; });
      }
      row.querySelectorAll('.f-optional-addon').forEach((input: any) => { input.checked = item.optionalAddons.some((addon: any) => addon.name === input.value); });
      item.customAccessories.forEach((accessory: any, accessoryIndex: number) => {
        if (accessoryIndex > 0) w.addCustomAccessory(row.querySelector('.f-custom-accessory-group button'));
        const entry = row.querySelectorAll('.f-custom-accessory-row')[accessoryIndex];
        entry.querySelector('.f-custom-accessory-name').value = accessory.name;
        entry.querySelector('.f-custom-accessory-price').value = accessory.amountHkd;
      });
      if (item.itemType === 'Display box 展示盒' && item.dimensionBasis === '外尺寸為準') {
        row.setAttribute('data-edit-outer-basis', 'true');
        ['.f-il', '.f-id', '.f-ih'].forEach(selector => { row.querySelector(selector).readOnly = true; });
        const deriveInner = () => {
          ['L', 'D', 'H'].forEach(axis => {
            const outer = Number(row.querySelector('.f-o' + axis.toLowerCase()).value);
            row.querySelector('.f-i' + axis.toLowerCase()).value = outer > 0 ? String(Number((outer - item.outerIncrements[axis]).toFixed(6))) : '';
          });
          w.recalcSubtotal();
        };
        ['.f-ol', '.f-od', '.f-oh'].forEach(selector => { row.querySelector(selector).addEventListener('input', deriveInner); row.querySelector(selector).addEventListener('change', deriveInner); });
      }
      w.updateOuterDimensionMode(row);
      w.updateOuterDimensions(row);
      initialInputs[index] = readPrices(row);
      row.querySelector('.f-amt').readOnly = true;
      row.querySelectorAll('.f-freight,.f-hk-delivery,.f-profit').forEach((input: any) => { input.readOnly = true; });
      row.querySelectorAll('.f-type,.f-panel-face,.f-dimension-basis,.f-accessories-editor input,.f-accessories-editor select,.f-accessories-editor button').forEach((input: any) => { input.disabled = true; });
      row.querySelector('[onclick="removeRow(this)"]').style.display = 'none';
    });
    ['[name=contactName]', '[name=phone]', '[name=contactHandle]', '[name=terms]'].forEach(selector => { doc.querySelector(selector).readOnly = true; });
    ['[name=contactMethod]', '#quoteSourceChannel', '#campaignSourceDetail', '#inquiryRecordId', '#performanceMonthRecordId', '#promotionType', '#discountType', '#discountMultiplier', '#discountAmountHkd', '#deliveryChargeMode', '#deliveryOfferReason'].forEach(selector => { doc.querySelector(selector).disabled = true; });
    const search = doc.getElementById('customerSearchInput');
    if (search) search.closest('.section').style.display = 'none';
    form.querySelector('[onclick="addRow()"]').style.display = 'none';
    w.toggleDiscountInputs(); w.toggleDeliveryInputs();
    const invalidate = () => { revision++; pending = ''; doc.getElementById('quoteEditConfirm').style.display = 'none'; doc.getElementById('quoteEditResult').style.display = 'none'; };
    form.addEventListener('input', invalidate); form.addEventListener('change', invalidate);
    doc.getElementById('quoteEditConfirm').addEventListener('click', async () => {
      if (!pending) return;
      const button = doc.getElementById('quoteEditConfirm'); button.disabled = true;
      try {
        await send('/confirm', { confirmationId: pending });
        doc.getElementById('quoteEditMessage').textContent = '已儲存，原本報價連結維持不變。';
        form.querySelectorAll('input,select,textarea,button').forEach((input: any) => { input.disabled = true; });
        button.style.display = 'none';
      } catch (error: any) { doc.getElementById('quoteEditMessage').textContent = error.message; button.disabled = false; }
    });
  };
  w.quoteEditSubmit = async (payload: any) => {
    const requested = ++revision; pending = '';
    const result = doc.getElementById('quoteEditResult');
    const confirm = doc.getElementById('quoteEditConfirm'); confirm.style.display = 'none'; result.style.display = 'block';
    try {
      // Shared controls normalize legacy heights and derived dimensions on load.
      // A text-only edit must send the saved specifications, not that formatting.
      const rows = Array.from(doc.querySelectorAll('#itemsBody tr'));
      payload.items = payload.items.map((item: any, index: number) => changed(rows[index], index) ? item : {
        ...item, ...Object.fromEntries(Object.keys(priceFields).map(key => [key, String(config.items[index][key] ?? '')])),
      });
      const data = await send('/preview', { ...payload, snapshot: config.snapshot });
      if (requested !== revision) return;
      pending = data.confirmationId;
      doc.getElementById('quoteEditOldTotal').textContent = 'HK$' + data.oldTotal;
      doc.getElementById('quoteEditNewTotal').textContent = 'HK$' + data.newTotal;
      doc.getElementById('quoteEditMessage').textContent = '中國運費、香港運費及利潤保留原數。確認後儲存到原本報價。';
      confirm.style.display = 'inline-block';
    } catch (error: any) { if (requested === revision) doc.getElementById('quoteEditMessage').textContent = error.message; }
  };
};

export const quoteEditorFormScript = (seed: Record<string, unknown>): string =>
  `var quoteEditConfig = ${JSON.stringify(seed).replace(/</g, '\\u003c')};\n(${sharedQuoteEditorClient.toString()})(quoteEditConfig);`;
