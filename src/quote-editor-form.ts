// This controller only hydrates and submits the existing Create Quote form.
// Its markup, item controls and live pricing remain owned by the shared form.
const sharedQuoteEditorClient = (config: any): void => {
  const w: any = window;
  const doc: any = document;
  let revision = 0;
  let pending = '';
  const priceFields: Record<string, string> = { interL: '.f-il', interD: '.f-id', interH: '.f-ih', outerL: '.f-ol', outerD: '.f-od', outerH: '.f-oh', noOfLevels: '.f-lv', levelHeights: '.f-lh', qty: '.f-qty' };
  const initialInputs: string[] = [];
  const readPrices = (row: any) => JSON.stringify({
    ...Object.fromEntries(Object.entries(priceFields).map(([key, selector]) => [key, String(row.querySelector(selector)?.value ?? '')])),
    itemType: row.querySelector('.f-type').value,
    dimensionBasis: row.querySelector('.f-dimension-basis:checked')?.value || '',
    panelFace: row.querySelector('.f-type').value === '單塊板件' ? row.querySelector('.f-panel-face').value : '',
    accessories: w.getAccessories(row), accessoryQty: w.getAccessoryQtyMap(row),
    customAccessories: w.getCustomAccessories(row), optionalAddonSelections: w.getOptionalAddonSelections(row),
  });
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
    return initialInputs[index] !== undefined && readPrices(row) !== initialInputs[index];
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
      const typeSelect = row.querySelector('.f-type');
      if (!Array.from(typeSelect.options).some((option: any) => option.value === item.itemType)) typeSelect.add(new Option(item.itemType, item.itemType));
      typeSelect.value = item.itemType;
      row.setAttribute('data-item-type', item.itemType);
      w.updateStandaloneItemEditor(row);
      const fields: Record<string, string> = { forWhat: '.f-for', interL: '.f-il', interD: '.f-id', interH: '.f-ih', outerL: '.f-ol', outerD: '.f-od', outerH: '.f-oh', noOfLevels: '.f-lv', levelHeights: '.f-lh', qty: '.f-qty', description: '.f-desc', freight: '.f-freight', hongKongDelivery: '.f-hk-delivery', profit: '.f-profit' };
      Object.entries(fields).forEach(([key, selector]) => { row.querySelector(selector).value = String(item[key] ?? ''); });
      row.querySelectorAll('.f-dimension-basis').forEach((input: any) => { input.checked = input.value === (item.dimensionBasis || '內尺寸為準'); });
      row.querySelector('.f-panel-face').value = item.forWhat || '';
      w.updateLevelHeightEditor(row);
      row.querySelectorAll('.f-acc-wrap input[type=checkbox]').forEach((input: any) => { input.checked = Boolean(item.accessoryQty[input.value]); });
      // Keep saved legacy choices editable instead of silently dropping options
      // that are no longer offered on brand-new Quotes.
      const known = new Set(Array.from(row.querySelectorAll('.f-acc-wrap input[type=checkbox],.f-acc-qty,.f-integrated-rgb-select option')).map((input: any) => input.getAttribute('data-name') || input.value));
      const legacy = Object.entries(item.accessoryQty).filter(([name, qty]) => Number(qty) > 0 && !known.has(name));
      if (legacy.length) {
        const group = doc.createElement('details'); group.className = 'f-accessory-group';
        const summary = doc.createElement('summary'); summary.textContent = '原有配件'; group.appendChild(summary);
        const body = doc.createElement('div'); body.className = 'f-acc-wrap f-accessory-group-body'; group.appendChild(body);
        legacy.forEach(([name, qty]) => {
          const label = doc.createElement('label'); label.textContent = name + ' ';
          const input = doc.createElement('input');
          if (Number(qty) === 1) {
            input.type = 'checkbox'; input.value = name; input.checked = true;
            if (name === '磁石門') {
              input.className = 'f-door-option';
              input.addEventListener('change', () => { if (input.checked) row.querySelectorAll('.f-door-option').forEach((other: any) => { if (other !== input) other.checked = false; }); });
            }
          } else { input.type = 'number'; input.className = 'f-acc-qty'; input.setAttribute('data-name', name); input.min = '0'; input.value = String(qty); }
          label.appendChild(input); body.appendChild(label);
        });
        row.querySelector('.f-accessories-editor').appendChild(group);
      }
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
      const syncDimensionBasis = () => {
        const outerBased = row.querySelector('.f-type').value === 'Display box 展示盒'
          && row.querySelector('.f-dimension-basis:checked')?.value === '外尺寸為準';
        row.setAttribute('data-edit-outer-basis', String(outerBased));
        ['.f-il', '.f-id', '.f-ih'].forEach(selector => { row.querySelector(selector).readOnly = outerBased; });
        if (outerBased) {
          const increase = w.getOuterDimensionIncrease(row);
          const increments: any = { L: increase.outerLengthIncrease, D: increase.outerDepthIncrease, H: increase.outerHeightIncrease };
          ['L', 'D', 'H'].forEach(axis => {
            const outer = Number(row.querySelector('.f-o' + axis.toLowerCase()).value);
            row.querySelector('.f-i' + axis.toLowerCase()).value = outer > 0 ? String(Number((outer - increments[axis]).toFixed(6))) : '';
          });
        }
        w.updateOuterDimensions(row);
      };
      syncDimensionBasis();
      ['input', 'change'].forEach(event => row.addEventListener(event, () => { syncDimensionBasis(); w.recalcSubtotal(); }));
      w.updateOuterDimensionMode(row);
      w.updateOuterDimensions(row);
      initialInputs[index] = readPrices(row);
      row.querySelector('.f-amt').readOnly = true;
      row.querySelectorAll('.f-freight,.f-hk-delivery,.f-profit').forEach((input: any) => { input.readOnly = true; });
      row.querySelector('[onclick="removeRow(this)"]').style.display = 'none';
    });
    ['[name=contactName]', '[name=phone]', '[name=contactHandle]'].forEach(selector => { doc.querySelector(selector).readOnly = true; });
    ['[name=contactMethod]', '#quoteSourceChannel', '#campaignSourceDetail', '#inquiryRecordId', '#performanceMonthRecordId', '#deliveryChargeMode'].forEach(selector => { doc.querySelector(selector).disabled = true; });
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
        doc.getElementById('quoteEditContinue').style.display = 'inline-block';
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
      payload.items = payload.items.map((item: any, index: number) => {
        if (changed(rows[index], index)) return item;
        const preserved = { ...item };
        [...Object.keys(priceFields), 'itemType', 'dimensionBasis', 'accessories', 'accessoryQty', 'customAccessories', 'optionalAddonSelections'].forEach(key => { delete preserved[key]; });
        return { ...preserved, ...Object.fromEntries(Object.entries(config.items[index].savedPricing).map(([key, value]) =>
          [key, value !== null && typeof value === 'object' ? value : String(value ?? '')])) };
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
