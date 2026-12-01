/** Explicit, non-selling fulfilment lines. Ordinary replacement product sales
 * and legacy order suffixes must remain visible on customer documents. */
export const isFulfilmentOnlyReissue = (fields: Record<string, unknown>): boolean =>
  fields['Item Type'] === '補發配件'
  && /^[A-Z]{3}\d{4}-R[1-9]\d*$/.test(String(fields['Item No'] || '').trim().toUpperCase())
  && fields['Product Amount'] === 0;
