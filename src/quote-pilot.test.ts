import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {
  ACCESSORY_DISPLAY_LABELS,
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
  RGB_LIGHT_WARNING,
  resolveAuthoritativeOffer,
  resolveDisplayCaseLevelHeights,
  standalonePanelDimensions,
  verifyConfirmationId,
} from './quote-pilot';
import { estimateQuoteFreight, freightUnderquoteGap } from './freight-estimator';

test('Create Quote stair fields explain incomplete input and recalculate via both native input events', () => {
  const source = readFileSync(__dirname + '/index.ts', 'utf8');
  const script = source.slice(source.indexOf('    function parseNum(val)'), source.indexOf('    function getElValue(id)'));
  const nodes = new Map<string, any>();
  const numeric = ['il', 'id', 'ih', 'ol', 'od', 'oh', 'lv', 'qty', 'freight', 'hk-delivery', 'profit', 'amt'];
  for (const name of [...numeric, 'type', 'lh', 'level-heights-editor', 'ih-case-note', 'calculation-note', 'stair-note', 'dimension-basis-wrap']) {
    const listeners: Record<string, Array<() => void>> = {};
    nodes.set('.f-' + name, {
      value: name === 'type' ? '階梯' : name === 'qty' ? '1' : '',
      type: numeric.includes(name) ? 'number' : 'text', tagName: name === 'type' ? 'SELECT' : 'INPUT',
      style: {}, disabled: false, textContent: '', innerHTML: '', listeners,
      classList: { contains: (className: string) => className === 'f-' + name },
      addEventListener: (event: string, fn: () => void) => (listeners[event] ||= []).push(fn),
      querySelectorAll: () => [],
    });
  }
  const basis = [{ value: '內尺寸為準', checked: true }, { value: '外尺寸為準', checked: false }];
  const attributes = new Map<string, string>();
  const row = {
    querySelector: (selector: string) => nodes.get(selector) || null,
    querySelectorAll: (selector: string) => selector === '.f-dimension-basis' ? basis
      : selector === 'input, select' ? [...numeric, 'type'].map(name => nodes.get('.f-' + name)) : [],
    getAttribute: (name: string) => attributes.get(name) || '',
    setAttribute: (name: string, value: string) => attributes.set(name, value),
  };
  const context: any = { RMB_DIVISOR: 0.85 };
  vm.createContext(context);
  vm.runInContext(script, context);
  context.updateStandaloneItemEditor(row);
  for (const dimension of ['il', 'id', 'ih']) {
    assert.equal(nodes.get('.f-' + dimension).style.display, 'none');
    assert.equal(nodes.get('.f-' + dimension).disabled, true);
  }
  assert.equal(nodes.get('.f-stair-note').style.display, 'block');
  assert.equal(basis[1].checked, true);
  context.calcRowAmount(row);
  assert.match(nodes.get('.f-calculation-note').textContent, /Outer L.*Outer D.*Outer H.*Levels/);
  for (const [name, value] of [['ol', '50'], ['od', '14'], ['oh', '6']]) nodes.get('.f-' + name).value = value;
  context.calcRowAmount(row);
  assert.equal(nodes.get('.f-amt').value, '');
  assert.equal(nodes.get('.f-calculation-note').textContent, '未能計價，請填：Levels（層數）');
  nodes.get('.f-lv').value = '2';
  context.updateLevelHeightEditor(row);
  assert.equal(nodes.get('.f-ih').style.display, 'none', 'editing Levels must not reopen the irrelevant inner height');
  assert.equal(context.calcRowAmount(row).toFixed(2), '59.65');
  assert.equal(nodes.get('.f-calculation-note').textContent, '');
  context.recalcSubtotal = () => context.calcRowAmount(row);
  context.bindRowEvents(row);
  nodes.get('.f-od').value = '18';
  for (const listener of nodes.get('.f-od').listeners.change) listener();
  assert.equal(nodes.get('.f-amt').value, '71.65');
  nodes.get('.f-od').value = '12';
  for (const listener of nodes.get('.f-od').listeners.input) listener();
  assert.equal(nodes.get('.f-amt').value, '53.65');
});

const displayBoxItem = (
  accessories: Record<string, number>,
  innerDimensions = { length: 27, depth: 27, height: 36 },
) => calculatePilotItem({
  itemType: 'Display box 展示盒',
  innerDimensions,
  quantity: 1,
  accessories,
  chinaFreight: 0,
  hongKongDelivery: 0,
  profit: 0,
});

const baselineInput = {
  customer: 'DRY RUN CUSTOMER',
  phone: '00000000',
  items: [{
    itemType: 'Display box 展示盒' as const,
    forWhat: 'Dry run only',
    innerDimensions: { length: 30, depth: 20, height: 25 },
    quantity: 2,
    accessories: { '獨立燈板 - 上燈': 1, '前板白色刻字': 1 },
    chinaFreight: 100,
    hongKongDelivery: 200,
    profit: 500,
  }],
  offer: { kind: 'fixed' as const, amountHkd: 100, reason: 'Approved dry-run discount' },
};

test('v4.6 pricing preview calculates outer dimensions, costs and final total', () => {
  const preview = buildPilotPreview(baselineInput);
  assert.deepEqual(
    { l: preview.items[0].outerL, d: preview.items[0].outerD, h: preview.items[0].outerH },
    { l: '32', d: '22', h: '28.5' },
  );
  assert.equal(preview.items[0].qty, 2);
  assert.equal(preview.items[0].profit, 500);
  assert.equal(preview.subtotal, preview.items[0].amount);
  assert.equal(preview.discountValueHkd, 100);
  assert.equal(preview.finalTotal, Math.ceil(preview.subtotal - 100));
});

test('legacy Airtable Discount never derives a rounded total/subtotal ratio', () => {
  assert.equal(legacyDiscountMultiplier('無折扣', null), 1);
  assert.equal(legacyDiscountMultiplier('指定金額扣減', null), 1);
  assert.equal(legacyDiscountMultiplier('百分比折扣', 0.9), 0.9);
  assert.throws(() => legacyDiscountMultiplier('百分比折扣', 1.2), /between 0 and 1/);
});

test('dimension display removes trailing zeroes but preserves real decimals', () => {
  assert.equal(formatDimensionValue('35.0'), '35');
  assert.equal(formatDimensionValue(35), '35');
  assert.equal(formatDimensionValue('35.50'), '35.5');
  assert.equal(formatDimensionValue('35.25'), '35.25');
  assert.equal(formatDimensionValue('-'), '-');
});

test('dimension display adds cm after actual values only', () => {
  assert.equal(formatDimensionWithUnit('35.0'), '35 cm');
  assert.equal(formatDimensionWithUnit('35.50'), '35.5 cm');
  assert.equal(formatDimensionWithUnit('35 cm'), '35 cm');
  assert.equal(formatDimensionWithUnit('-'), '-');
  assert.equal(formatDimensionWithUnit(''), '');
});

test('單塊燈板沿用現有燈板公式並每件包括一個火牛成本', () => {
  const item = calculatePilotItem({
    itemType: '單塊燈板',
    innerDimensions: {},
    outerDimensions: { length: 30, depth: 20, height: 0 },
    quantity: 2,
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  });
  assert.equal(item.baseProductAmountHkd, 132);
  assert.equal(item.productAndAccessoriesTotalHkd, 264);
  assert.equal(item.amount, 264);
  assert.deepEqual([item.interL, item.interD, item.interH], ['', '', '']);
  assert.deepEqual([item.outerL, item.outerD, item.outerH], ['30', '20', '']);
  assert.deepEqual(item.accessories, []);
});

test('單塊普通板件按板件位置選用 L×H、D×H 或 L×D', () => {
  const dimensions = { length: 30, depth: 20, height: 25 };
  assert.deepEqual(standalonePanelDimensions('前板', dimensions), { first: 30, second: 25, formula: 'L×H' });
  assert.deepEqual(standalonePanelDimensions('左板', dimensions), { first: 20, second: 25, formula: 'D×H' });
  assert.deepEqual(standalonePanelDimensions('頂板', dimensions), { first: 30, second: 20, formula: 'L×D' });

  const make = (forWhat: '前板' | '背板' | '左板' | '右板' | '頂板' | '底板') => calculatePilotItem({
    itemType: '單塊板件',
    forWhat,
    innerDimensions: {},
    outerDimensions: dimensions,
    quantity: 1,
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  });
  assert.equal(make('前板').baseProductAmountHkd, 22.06);
  assert.equal(make('背板').baseProductAmountHkd, 22.06);
  assert.equal(make('左板').baseProductAmountHkd, 14.71);
  assert.equal(make('右板').baseProductAmountHkd, 14.71);
  assert.equal(make('頂板').baseProductAmountHkd, 17.65);
  assert.equal(make('底板').baseProductAmountHkd, 17.65);
});

test('單塊板件必須選位置，兩款單塊報價均拒絕配件', () => {
  const base = {
    innerDimensions: {},
    outerDimensions: { length: 30, depth: 20, height: 25 },
    quantity: 1,
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  };
  assert.throws(() => calculatePilotItem({ ...base, itemType: '單塊板件' }), /必須選擇前板/);
  assert.throws(() => calculatePilotItem({
    ...base,
    itemType: '單塊燈板',
    accessories: { 背燈: 1 },
  }), /不使用 Accessories/);
});

test('舊單塊記錄仍可由原有內尺寸欄讀取，但重新計算後明確輸出外尺寸', () => {
  const item = calculatePilotItem({
    itemType: '單塊板件',
    forWhat: '左板',
    innerDimensions: { length: 30, depth: 20, height: 25 },
    quantity: 1,
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  });
  assert.deepEqual([item.interL, item.interD, item.interH], ['', '', '']);
  assert.deepEqual([item.outerL, item.outerD, item.outerH], ['30', '20', '25']);
  assert.equal(item.baseProductAmountHkd, 14.71);
});

test('Create Quote 提供兩個獨立單塊類型及板件位置選擇', () => {
  const source = readFileSync(__dirname + '/index.ts', 'utf8');
  assert.match(source, /<option value="單塊燈板">單塊燈板<\/option>/);
  assert.match(source, /<option value="單塊板件">單塊板件<\/option>/);
  for (const face of ['前板', '背板', '左板', '右板', '頂板', '底板']) {
    assert.match(source, new RegExp(`<option value="${face}">${face}<\\/option>`));
  }
  assert.match(source, /輸入原盒 Outer L／D／H，再選前、背、左、右、頂或底板/);
  assert.match(source, /dimensionBasis: isStandalone \? '外尺寸為準'/);
  assert.match(source, /單塊報價不使用配件/);
});

test('Create Quote 六面均提供白色和彩色刻字，並按每塊統一加價', () => {
  const source = readFileSync(__dirname + '/index.ts', 'utf8');
  const faces = ['前板', '背板', '左板', '右板', '底板', '頂板'];
  const baseAccessories = displayBoxItem({}).accessoriesAmountHkd;
  for (const face of faces) {
    const whiteName = `${face}白色刻字`;
    const colourName = `${face}彩色刻字`;
    assert.match(source, new RegExp(`data-name="${whiteName}"`));
    assert.match(source, new RegExp(`data-name="${colourName}"`));
    assert.equal(displayBoxItem({ [whiteName]: 1 }).accessoriesAmountHkd - baseAccessories, 90);
    assert.equal(displayBoxItem({ [colourName]: 1 }).accessoriesAmountHkd - baseAccessories, 120);
  }
  assert.equal(displayBoxItem({ '左板白色刻字': 2 }).accessoriesAmountHkd - baseAccessories, 180);
  assert.equal(displayBoxItem({ '頂板彩色刻字': 2 }).accessoriesAmountHkd - baseAccessories, 240);
});

test('可加購背景、鏡面及刻字按實際板位計單價，但不加入目前總價', () => {
  const input = {
    itemType: 'Display box 展示盒' as const,
    innerDimensions: { length: 60, depth: 25, height: 40 },
    quantity: 1,
    accessories: {},
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  };
  const base = calculatePilotItem(input);
  const addons = calculateOptionalAddonQuotes(input, [
    '左板圖片', '背板圖片', '左板鏡面', '背板鏡面',
    '頂板白色刻字', '右板彩色刻字',
  ]);
  const byName = Object.fromEntries(addons.map(addon => [addon.name, addon]));
  assert.equal(base.amount, calculatePilotItem(input).amount);
  assert.ok(byName['左板圖片'].amountHkd < byName['背板圖片'].amountHkd);
  assert.ok(byName['左板鏡面'].amountHkd < byName['背板鏡面'].amountHkd);
  assert.equal(byName['頂板白色刻字'].amountHkd, 90);
  assert.equal(byName['右板彩色刻字'].amountHkd, 120);
  assert.equal(byName['左板圖片'].label, '左板背景');
});

test('Create Quote用箭嘴分類配件，並只收集已剔選的可加購板位', () => {
  const source = readFileSync(__dirname + '/index.ts', 'utf8');
  for (const category of ['門款／結構', '頂板／底板', '燈', '背景', '鏡面', '刻字', '自訂配件', '可加購配件（只顯示價錢）']) {
    assert.match(source, new RegExp(`<summary>${category.replace(/[（）]/g, '\\$&')}<\\/summary>`));
  }
  assert.match(source, /class="f-optional-addon" value="背板圖片"/);
  assert.match(source, /optionalAddonSelections: getOptionalAddonSelections\(row\)/);
  assert.match(source, /renderOptionalAddonsRow\(item, itemColumnCount, isEnglish\)/);
  assert.match(source, /加入配件並建立修訂報價/);
  assert.match(source, /renderQuoteResourceLinks\(isEnglish\)/);
});

test('舊三圈燈保留 internal keys 並只改客人顯示名稱', () => {
  assert.deepEqual(ACCESSORY_DISPLAY_LABELS, {
    '獨立燈板 - 上燈': '三圈燈｜獨立上燈板',
    '獨立燈板 - 下燈': '三圈燈｜獨立下燈板',
    '獨立燈板 - 上下燈': '三圈燈｜獨立上下燈板',
    '上下燈': '三圈上下燈',
    '彩燈｜獨立上燈板': '彩燈｜上燈板',
    '彩燈｜獨立下燈板': '彩燈｜下燈板',
    '彩燈｜獨立上下燈板': '彩燈｜上下燈',
  });
  const item = displayBoxItem({ '獨立燈板 - 上燈': 1 });
  assert.deepEqual(item.accessoryQty, { '獨立燈板 - 上燈': 1 });
  assert.deepEqual(item.accessories, ['三圈燈｜獨立上燈板 x1']);
  assert.equal(accessoryStorageName('三圈燈｜獨立上燈板'), '獨立燈板 - 上燈');
  assert.equal(accessoryOrderItemName('三圈燈｜獨立上燈板 x2'), '獨立燈板 - 上燈');
  assert.equal(accessoryOrderItemName('三圈燈｜上燈 x1'), '獨立燈板 - 上燈');
  assert.equal(accessoryOrderItemName('三圈燈｜下燈 x1'), '獨立燈板 - 下燈');
  assert.equal(accessoryOrderItemName('三圈燈｜上下燈 x1'), '上下燈');
  assert.equal(accessoryOrderItemName('彩燈｜上下燈 x2'), '彩燈｜上下燈');
  assert.equal(item.accessoriesAmountHkd, 144.12);
});

test('普通 Display Box 非一體磁吸保留舊尺寸規則', () => {
  const item = displayBoxItem({ '獨立燈板 - 上燈': 1 });
  assert.deepEqual(
    { l: item.outerL, d: item.outerD, h: item.outerH },
    { l: '29', d: '29', h: '39.5' },
  );
});

test('一體磁吸結構尺寸按無燈、單燈、上下燈及背燈組合計算', () => {
  const cases: Array<[Record<string, number>, [string, string, string]]> = [
    [{ '一體磁吸結構': 1 }, ['28', '28', '37']],
    [{ '一體磁吸結構': 1, '彩燈｜獨立上燈板': 1 }, ['28', '28', '38.3']],
    [{ '一體磁吸結構': 1, '彩燈｜獨立下燈板': 1 }, ['28', '28', '38.3']],
    [{ '一體磁吸結構': 1, '彩燈｜上下燈': 1 }, ['28', '28', '40.6']],
    [{ '一體磁吸結構': 1, '背燈': 1 }, ['28', '29.8', '37']],
    [{ '一體磁吸結構': 1, '彩燈｜獨立上燈板': 1, '背燈': 1 }, ['28', '29.8', '38.3']],
    [{ '一體磁吸結構': 1, '彩燈｜上下燈': 1, '背燈': 1 }, ['28', '29.8', '40.6']],
  ];
  for (const [accessories, expected] of cases) {
    const item = displayBoxItem(accessories);
    assert.deepEqual([item.outerL, item.outerD, item.outerH], expected);
  }
});

test('一體磁吸顯示三圈燈和彩燈各三款，並可分別選擇頂板及底板', () => {
  const top = displayBoxItem({
    '一體磁吸結構': 1,
    '彩燈｜獨立上燈板': 1,
    '黑底板': 1,
  });
  assert.ok(top.accessories.includes('彩燈｜上燈板 x1'));
  assert.ok(top.accessories.includes('黑底板'));
  assert.equal(accessoryOrderItemName('彩燈｜上燈 x1'), '彩燈｜獨立上燈板');

  const tripleTop = displayBoxItem({
    '一體磁吸結構': 1,
    '獨立燈板 - 上燈': 1,
    '透明底板': 1,
  });
  assert.ok(tripleTop.accessories.includes('三圈燈｜上燈 x1'));
  assert.ok(tripleTop.accessories.includes('透明底板'));
  assert.equal(tripleTop.rgbCustomerSurchargeHkd, 0);
  assert.ok(displayBoxItem({ '一體磁吸結構': 1, '獨立燈板 - 下燈': 1 }).accessories.includes('三圈燈｜下燈 x1'));
  assert.ok(displayBoxItem({ '一體磁吸結構': 1, '上下燈': 1 }).accessories.includes('三圈燈｜上下燈 x1'));
  assert.throws(() => displayBoxItem({
    '一體磁吸結構': 1,
    '彩燈｜獨立上下燈板': 1,
  }), /沒有獨立燈板/);
  assert.throws(() => displayBoxItem({
    '一體磁吸結構': 1,
    '獨立燈板 - 上燈': 1,
    '彩燈｜獨立上燈板': 1,
  }), /只可選擇一款燈/);
  assert.throws(() => displayBoxItem({
    '一體磁吸結構': 1,
    '彩燈｜獨立上燈板': 1,
    '黑底板': 1,
    '透明底板': 1,
  }), /底板只可選擇黑色或透明其中一款/);

  const panels = displayBoxItem({
    '一體磁吸結構': 1,
    '黑頂板': 1,
    '透明底板': 1,
  });
  assert.ok(panels.accessories.includes('黑頂板'));
  assert.ok(panels.accessories.includes('透明底板'));
  assert.throws(() => displayBoxItem({
    '一體磁吸結構': 1,
    '黑頂板': 1,
    '透明頂板': 1,
  }), /頂板只可選擇黑色或透明其中一款/);
  assert.throws(() => displayBoxItem({
    '趟門': 1,
    '黑頂板': 1,
  }), /只有一體磁吸結構可以選擇頂板顏色/);
  assert.ok(displayBoxItem({ '趟門': 1, '黑底板': 1 }).accessories.includes('黑底板'));
});

test('自訂配件保留 HKD 0，正數按每件產品計入總價', () => {
  const base = calculatePilotItem({
    itemType: 'Display box 展示盒',
    innerDimensions: { length: 27, depth: 27, height: 36 },
    quantity: 3,
    accessories: { '趟門': 1 },
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  });
  const item = calculatePilotItem({
    itemType: 'Display box 展示盒',
    innerDimensions: { length: 27, depth: 27, height: 36 },
    quantity: 3,
    accessories: { '趟門': 1 },
    customAccessories: [
      { name: '特別出線位', amountHkd: 0 },
      { name: '額外固定件', amountHkd: 50 },
    ],
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  });
  assert.deepEqual(item.customAccessories, [
    { name: '特別出線位', amountHkd: 0 },
    { name: '額外固定件', amountHkd: 50 },
  ]);
  assert.equal(Math.round((item.amount - base.amount) * 100) / 100, 150);
});

test('彩燈客人加價按 accessory quantity，不按米數', () => {
  const topOne = displayBoxItem({ '彩燈｜獨立上燈板': 1 });
  const topTwo = displayBoxItem({ '彩燈｜獨立上燈板': 2 });
  const independentBothTwo = displayBoxItem({ '彩燈｜獨立上下燈板': 2 });
  const standardBothOne = displayBoxItem({ '彩燈｜上下燈': 1 });
  assert.equal(topOne.rgbCustomerSurchargeHkd, 100);
  assert.equal(topTwo.rgbCustomerSurchargeHkd, 200);
  assert.equal(independentBothTwo.rgbCustomerSurchargeHkd, 200);
  assert.equal(standardBothOne.rgbCustomerSurchargeHkd, 100);
});

test('25x25 彩燈米數、供應商追加成本及原燈成本累加正確', () => {
  const dimensions = { length: 25, depth: 25, height: 30 };
  const legacyTop = displayBoxItem({ '獨立燈板 - 上燈': 1 }, dimensions);
  const rgbTop = displayBoxItem({ '彩燈｜獨立上燈板': 1 }, dimensions);
  const rgbBoth = displayBoxItem({ '彩燈｜獨立上下燈板': 1 }, dimensions);
  assert.equal(rgbTop.rgbLightMetres, 1);
  assert.equal(rgbTop.rgbSupplierSurchargeRmb, 10);
  assert.equal(rgbBoth.rgbLightMetres, 2);
  assert.equal(rgbBoth.rgbSupplierSurchargeRmb, 20);
  assert.equal(rgbTop.accessoriesAmountHkd, 245.12);
  assert.ok(rgbTop.accessoriesAmountHkd > legacyTop.accessoriesAmountHkd + 100);
});

test('彩燈單組燈帶超過 5m 只顯示 internal warning，不阻擋報價', () => {
  const item = displayBoxItem(
    { '彩燈｜獨立上燈板': 1 },
    { length: 200, depth: 60, height: 40 },
  );
  assert.equal(item.rgbLightMetres, 5.2);
  assert.deepEqual(item.internalWarnings, [RGB_LIGHT_WARNING]);
  assert.ok(item.amount > 0);
});

test('Create Quote 畫面顯示新命名並保留舊三圈燈 internal key', () => {
  const source = readFileSync(__dirname + '/index.ts', 'utf8');
  assert.match(source, /> 一體磁吸結構<\/label>/);
  assert.match(source, /三圈燈（三圈光／火牛配三腳插）/);
  assert.match(source, /彩燈（多色／USB）/);
  assert.match(source, /三圈燈｜獨立上燈板<\/label><input[^>]+data-name="獨立燈板 - 上燈"/);
  assert.match(source, /<label>彩燈｜上燈板<\/label><input[^>]+data-name="彩燈｜獨立上燈板"/);
  assert.match(source, /<label>彩燈｜下燈板<\/label><input[^>]+data-name="彩燈｜獨立下燈板"/);
  assert.match(source, /<label>彩燈｜上下燈<\/label><input[^>]+data-name="彩燈｜上下燈"/);
  assert.doesNotMatch(source, /<label>彩燈｜獨立(?:上|下|上下)燈板<\/label>/);
  assert.doesNotMatch(source, /data-name="彩燈｜獨立上下燈板"/);
  assert.match(source, /<option value="獨立燈板 - 上燈">三圈燈｜上燈<\/option>/);
  assert.match(source, /<option value="獨立燈板 - 下燈">三圈燈｜下燈<\/option>/);
  assert.match(source, /<option value="上下燈">三圈燈｜上下燈<\/option>/);
  assert.match(source, /<option value="彩燈｜獨立上燈板">彩燈｜上燈板<\/option>/);
  assert.match(source, /<option value="彩燈｜獨立下燈板">彩燈｜下燈板<\/option>/);
  assert.match(source, /一體磁吸結構沒有獨立燈板/);
  assert.match(source, /一體磁吸結構可分別選擇頂板及底板顏色/);
  assert.match(source, /趟門只需選擇底板顏色/);
  assert.match(source, /value="黑頂板"/);
  assert.match(source, /value="透明頂板"/);
  assert.match(source, /價錢會計入每件產品；不需要加錢請輸入 0/);
  assert.match(source, /購買任何展示盒或展示櫃，附送趟門或一體磁吸結構/);
});

test('Quote and Invoice customer-facing accessories explain both light families', () => {
  const source = readFileSync(__dirname + '/index.ts', 'utf8');
  assert.match(source, /彩燈（多色／USB）｜/);
  assert.match(source, /三圈燈（三圈光／火牛配三腳插）｜/);
  assert.match(source, /data-name="獨立燈板 - 上燈"/);
  assert.match(source, /data-name="彩燈｜獨立上燈板"/);
});

test('included-delivery wording is offer-first and omits the old estimated-weight waiver line', () => {
  const source = readFileSync(__dirname + '/index.ts', 'utf8');
  assert.match(source, /`\$\{formatDeliveryOfferReasonZh\(reason\)\}｜已包本地送貨`/);
  assert.match(source, /`\$\{formatDeliveryOfferReasonEn\(reason\)\} \| Local delivery included`/);
  assert.doesNotMatch(source, /運費以重量計算｜預計運費約/);
  assert.doesNotMatch(source, /Delivery fee is calculated by estimated weight \| Estimated delivery fee/);
});

test('Quote and Invoice terms include the integrated magnetic no-stacking rule', () => {
  const source = readFileSync(__dirname + '/index.ts', 'utf8');
  assert.match(source, /一體磁吸結構只適用於單層展示盒，不可疊高使用/);
  assert.match(source, /Integrated magnetic structures are designed for single-level display boxes only and must not be stacked/);
  assert.match(source, /const invoiceTerms = isEnglish/);
  assert.match(source, /<div class="section-title">\$\{I\.terms\}<\/div>/);
});

test('27x27x36 展示盒即時計出保守重量、中國運費及香港運費建議', () => {
  const estimate = estimateQuoteFreight({
    itemType: 'Display box 展示盒',
    lengthCm: 27,
    depthCm: 27,
    heightCm: 36,
    quantity: 1,
    packageUnits: 1,
  });
  assert.equal(estimate.available, true);
  assert.equal(estimate.confidence, 'medium');
  assert.equal(estimate.estimatedWeightMinKg, 4.1);
  assert.equal(estimate.estimatedWeightMaxKg, 6.6);
  assert.equal(estimate.recommendedChinaFreightHkd, 80);
  assert.equal(estimate.recommendedHkDeliveryHkd, 120);
});

test('燈板增加包裝單位時會提高保守重量及運費建議', () => {
  const plain = estimateQuoteFreight({
    itemType: 'Display box 展示盒',
    lengthCm: 27,
    depthCm: 27,
    heightCm: 36,
    quantity: 1,
    packageUnits: 1,
  });
  const withLightBoard = estimateQuoteFreight({
    itemType: 'Display box 展示盒',
    lengthCm: 27,
    depthCm: 27,
    heightCm: 36,
    quantity: 1,
    packageUnits: 1.5,
  });
  assert.ok(Number(withLightBoard.estimatedWeightMaxKg) > Number(plain.estimatedWeightMaxKg));
  assert.ok(Number(withLightBoard.recommendedChinaFreightHkd) > Number(plain.recommendedChinaFreightHkd));
  assert.ok(Number(withLightBoard.recommendedHkDeliveryHkd) > Number(plain.recommendedHkDeliveryHkd));
});

test('疊高展示櫃按每層高度計算並標示保守提示', () => {
  const estimate = estimateQuoteFreight({
    itemType: 'Display Case 疊高展示櫃',
    lengthCm: 55,
    depthCm: 30,
    levelHeightsCm: [50, 50, 40],
    quantity: 1,
    packageUnits: 3,
  });
  assert.equal(estimate.available, true);
  assert.equal(estimate.confidence, 'caution');
  assert.ok(Number(estimate.estimatedWeightMaxKg) > Number(estimate.estimatedWeightMinKg));
  assert.match(estimate.note, /保守上限/);
});

test('階梯或尺寸未完整時不會扮作精準估價', () => {
  const stair = estimateQuoteFreight({
    itemType: '階梯',
    lengthCm: 30,
    depthCm: 20,
    heightCm: 10,
  });
  const incomplete = estimateQuoteFreight({
    itemType: 'Display box 展示盒',
    lengthCm: 30,
    depthCm: 20,
  });
  assert.equal(stair.available, false);
  assert.equal(incomplete.available, false);
  assert.match(stair.note, /人手確認/);
  assert.match(incomplete.note, /完整尺寸/);
});

test('輸入低過建議價先顯示收少提示', () => {
  assert.equal(freightUnderquoteGap(100, 140), 40);
  assert.equal(freightUnderquoteGap(140, 140), 0);
  assert.equal(freightUnderquoteGap('', 140), 0);
});

test('Create Quote 運費輸入格下面包含即時計算及低價警告位置', () => {
  const source = readFileSync(__dirname + '/index.ts', 'utf8');
  assert.match(source, /class="f-freight-estimate freight-estimate-hint"/);
  assert.match(source, /class="f-hk-delivery-estimate freight-estimate-hint"/);
  assert.match(source, /客人建議總收/);
  assert.match(source, /function updateFreightEstimate\(row\)/);
  assert.match(source, /⚠️ 低過建議/);
  assert.match(source, /rows\.forEach\(function\(row\)[\s\S]+updateFreightEstimate\(row\)/);
});

test('a signed confirmation locks the exact preview and creates a stable idempotency token', () => {
  const secret = 'test-secret-that-never-reaches-production';
  const now = 1_750_000_000_000;
  const confirmationId = issueConfirmationId(baselineInput, secret, now, 'fixed-nonce');
  const verified = verifyConfirmationId(confirmationId, secret, now + 1_000);
  assert.deepEqual(verified.preview, buildPilotPreview(baselineInput));
  assert.equal(idempotencyPublicToken(confirmationId, secret), idempotencyPublicToken(confirmationId, secret));
  assert.equal(PILOT_CONFIRMATION_TEXT, '確認開報價');
});

test('tampering, expiry and offer stacking fail closed', () => {
  const secret = 'test-secret-that-never-reaches-production';
  const now = 1_750_000_000_000;
  const confirmationId = issueConfirmationId(baselineInput, secret, now, 'fixed-nonce');
  assert.throws(() => verifyConfirmationId(`${confirmationId}x`, secret, now), /Invalid confirmation ID/);
  assert.throws(() => verifyConfirmationId(confirmationId, secret, now + (2 * 60 * 60 * 1000) + 1), /expired/);
  assert.throws(() => buildPilotPreview({
    ...baselineInput,
    offer: { kind: 'percentage', multiplier: 1.2, reason: 'invalid' },
  }), /between 0 and 1/);
});

test('Display Case keeps the v4.6 manual outer-dimension rule', () => {
  assert.throws(() => buildPilotPreview({
    ...baselineInput,
    items: [{
      ...baselineInput.items[0],
      itemType: 'Display Case 疊高展示櫃',
      levels: 3,
    }],
  }), /requires outerDimensions/);
});

test('Display Case prices non-uniform inner heights layer by layer while keeping one item', () => {
  const calculated = calculatePilotItem({
    itemType: 'Display Case 疊高展示櫃',
    innerDimensions: { length: 55, depth: 30 },
    outerDimensions: { length: 57, depth: 32, height: 140 },
    quantity: 1,
    levels: 3,
    levelHeights: '第1層：50 cm｜第2層：50 cm｜第3層：40 cm',
    accessories: { '獨立燈板 - 上下燈': 1 },
    chinaFreight: 120,
    hongKongDelivery: 300,
    profit: 1000,
  });
  const displayBoxRmb = (l: number, d: number, h: number) => {
    const fiveSideArea = (l * d) + ((l * h + d * h) * 2);
    return (fiveSideArea * 0.025) + (l * d * 0.013) + (l * d * 0.013) + 20;
  };
  const expectedBaseHkd = Math.round(
    ((displayBoxRmb(55, 30, 50) * 2 + displayBoxRmb(55, 30, 40)) / 0.85) * 100,
  ) / 100;

  assert.equal(calculated.noOfLevels, 3);
  assert.equal(calculated.interH, '50');
  assert.equal(calculated.levelHeights, '第1層：50 cm｜第2層：50 cm｜第3層：40 cm');
  assert.equal(calculated.baseProductAmountHkd, expectedBaseHkd);
  assert.equal(
    Math.round((calculated.amount - calculated.unitProductAndAccessoriesHkd) * 100) / 100,
    1420,
  );
});

test('same-height Display Case remains equivalent to the existing Levels multiplication', () => {
  const common = {
    itemType: 'Display Case 疊高展示櫃' as const,
    innerDimensions: { length: 55, depth: 30, height: 50 },
    outerDimensions: { length: 57, depth: 32, height: 156 },
    quantity: 1,
    levels: 3,
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  };
  const fallback = calculatePilotItem({ ...common, levelHeights: '' });
  const explicit = calculatePilotItem({ ...common, levelHeights: '50, 50, 50' });
  const levelHeightsOnly = calculatePilotItem({
    ...common,
    innerDimensions: { length: 55, depth: 30 },
    levelHeights: '50, 50, 50',
  });
  assert.equal(explicit.baseProductAmountHkd, fallback.baseProductAmountHkd);
  assert.equal(explicit.amount, fallback.amount);
  assert.equal(levelHeightsOnly.amount, fallback.amount);
});

test('Display Case accessories keep their entered quantities and are not multiplied by Levels', () => {
  const accessories = { '獨立燈板 - 上燈': 1, '前板彩色刻字': 1 };
  const box = calculatePilotItem({
    itemType: 'Display box 展示盒',
    innerDimensions: { length: 55, depth: 30, height: 50 },
    quantity: 1,
    accessories,
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  });
  const displayCase = calculatePilotItem({
    itemType: 'Display Case 疊高展示櫃',
    innerDimensions: { length: 55, depth: 30, height: 50 },
    outerDimensions: { length: 57, depth: 32, height: 140 },
    quantity: 1,
    levels: 3,
    levelHeights: '50, 50, 40',
    accessories,
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  });
  assert.equal(displayCase.accessoriesAmountHkd, box.accessoriesAmountHkd);
});

test('Display Case rejects an incomplete per-level height list', () => {
  assert.deepEqual(resolveDisplayCaseLevelHeights('', 3, 50), [50, 50, 50]);
  assert.throws(() => resolveDisplayCaseLevelHeights('', 3), /exactly 3 positive heights/);
  assert.throws(() => resolveDisplayCaseLevelHeights('50, 40', 3, 50), /exactly 3 positive heights/);
});

test('Display box still requires Inter H', () => {
  assert.throws(() => calculatePilotItem({
    itemType: 'Display box 展示盒',
    innerDimensions: { length: 55, depth: 30 },
    quantity: 1,
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  }), /Inner height/);
});

test('階梯 uses entered Outer L D H and the confirmed 3MM formula without Level Heights or Accessories', () => {
  const calculated = calculatePilotItem({
    itemType: '階梯',
    innerDimensions: {},
    outerDimensions: { length: 30, depth: 20, height: 15 },
    quantity: 2,
    levels: 3,
    chinaFreight: 100,
    hongKongDelivery: 200,
    profit: 500,
  });
  const area = (30 * 20) + ((30 * 15 + 20 * 15) * 2);
  const expectedRmb = (area * 0.025) + (30 * 20 * 0.01) + (30 * 20 * 0.01);
  const expectedProductTotal = Math.round(((expectedRmb / 0.85) * 2) * 100) / 100;

  assert.deepEqual(
    { l: calculated.outerL, d: calculated.outerD, h: calculated.outerH },
    { l: '30', d: '20', h: '15' },
  );
  assert.deepEqual(
    { l: calculated.interL, d: calculated.interD, h: calculated.interH },
    { l: '', d: '', h: '' },
  );
  assert.equal(calculated.noOfLevels, 3);
  assert.equal(calculated.levelHeights, '');
  assert.deepEqual(calculated.accessories, []);
  assert.equal(calculated.baseProductAmountHkd, Math.round((expectedRmb / 0.85) * 100) / 100);
  assert.equal(calculated.productAndAccessoriesTotalHkd, expectedProductTotal);
  assert.equal(calculated.amount, Math.round((expectedProductTotal + 100 + 200 + 500) * 100) / 100);
});

test('階梯 rejects Accessories and requires manual outer dimensions plus Levels', () => {
  const common = {
    itemType: '階梯' as const,
    innerDimensions: {},
    outerDimensions: { length: 30, depth: 20, height: 15 },
    quantity: 1,
    levels: 3,
    chinaFreight: 0,
    hongKongDelivery: 0,
    profit: 0,
  };
  assert.throws(() => calculatePilotItem({ ...common, accessories: { '趟門': 1 } }), /不使用 Accessories/);
  assert.throws(() => calculatePilotItem({ ...common, outerDimensions: undefined }), /requires outerDimensions/);
  assert.throws(() => calculatePilotItem({ ...common, levels: undefined }), /Levels/);
});

test('Create Quote preserves an explicit discount even when a Promotion is also selected', () => {
  assert.deepEqual(resolveAuthoritativeOffer({
    promotionType: '首次落單優惠',
    discountType: '指定金額扣減',
    discountAmountHkd: 500,
    discountReason: '首次落單優惠',
  }), {
    kind: 'fixed',
    amountHkd: 500,
    reason: '首次落單優惠',
  });
});

test('retired promotion choices no longer resolve as current presets', () => {
  assert.deepEqual(resolveAuthoritativeOffer({ promotionType: 'ToyTV 專屬優惠' }), { kind: 'none' });
  assert.deepEqual(resolveAuthoritativeOffer({ promotionType: '現貨優惠' }), { kind: 'none' });
  assert.deepEqual(resolveAuthoritativeOffer({ promotionType: '新客戶免運費' }), { kind: 'none' });
});

test('first-order preset defaults to $300 for boxes and $500 when the quote contains a Display Case', () => {
  const box = buildPilotPreview({
    ...baselineInput,
    offer: { kind: 'promotion', promotionType: '首次落單優惠' },
  });
  assert.equal(box.discountAmountHkd, 300);
  assert.equal(box.discountValueHkd, 300);
  assert.equal(box.promotionType, '首次落單優惠');

  const displayCase = buildPilotPreview({
    ...baselineInput,
    items: [{
      ...baselineInput.items[0],
      itemType: 'Display Case 疊高展示櫃',
      levels: 3,
      outerDimensions: { length: 32, depth: 22, height: 78 },
    }],
    offer: { kind: 'promotion', promotionType: '首次落單優惠' },
  });
  assert.equal(displayCase.discountAmountHkd, 500);
  assert.equal(displayCase.discountValueHkd, 500);
  assert.equal(displayCase.promotionType, '首次落單優惠');
});

test('Phase 2C.2B preview exposes pricing components and estimated net profit without double-deducting delivery', () => {
  const preview = buildPilotPreview({
    customer: 'Mr/Miss',
    phone: '92503576',
    customerMatch: 'fallback',
    quoteSourceChannel: 'Facebook Organic',
    validUntil: '2026-08-06',
    offerPresetLabel: '盒-300',
    entryMode: 'short',
    items: [{
      itemType: 'Display box 展示盒',
      innerDimensions: { length: 76, depth: 23, height: 40 },
      quantity: 1,
      accessories: {
        '趟門': 1,
        '獨立燈板 - 上燈': 1,
        '背板圖片': 1,
      },
      chinaFreight: 150,
      hongKongDelivery: 260,
      profit: 800,
    }],
    offer: { kind: 'fixed', amountHkd: 300, reason: '首次落單優惠' },
  });
  assert.deepEqual(
    { l: preview.items[0].outerL, d: preview.items[0].outerD, h: preview.items[0].outerH },
    { l: '78', d: '25', h: '43.5' },
  );
  assert.equal(preview.items[0].baseProductAmountHkd, 361.35);
  assert.equal(preview.items[0].accessoriesAmountHkd, 446.49);
  assert.equal(preview.items[0].productAndAccessoriesTotalHkd, 807.84);
  assert.equal(preview.subtotal, 2017.84);
  assert.equal(preview.discountValueHkd, 300);
  assert.equal(preview.finalTotal, 1718);
  assert.equal(preview.quotedProfitTotal, 800);
  assert.equal(preview.estimatedDriverPayableHkd, 234);
  assert.equal(preview.estimatedCompanyDeliveryRetentionHkd, 26);
  assert.equal(preview.estimatedNetProfitHkd, 526);
  assert.equal(preview.review.duplicateDeductions, false);
  assert.equal(preview.review.localDeliveryDeductedAsOffer, false);
});
