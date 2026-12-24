// Adds marking codes (КИЗ) from a WB result file to a MoySklad shipment the way
// typing them into «Добавить позицию» does: one row per product, found by the GTIN
// inside the code, priced by the counterparty's price type (or the account default),
// VAT from the product card, and every code attached to its row.

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function parseDemandId(input) {
  const text = String(input || '').trim();
  if (UUID_PATTERN.test(text) && !text.includes('/')) {
    return text.match(UUID_PATTERN)[0];
  }
  if (!/#demand\/edit\?id=/i.test(text)) {
    return '';
  }
  const match = text.match(UUID_PATTERN);
  return match ? match[0] : '';
}

function stripQuery(href) {
  return String(href || '').split('?')[0];
}

function errorMessage(error) {
  return error && error.message ? error.message : String(error);
}

function findPrice(salePrices, priceType) {
  if (!priceType || !Array.isArray(salePrices)) {
    return null;
  }
  const match = salePrices.find((price) => price.priceType && price.priceType.meta
    && price.priceType.meta.href === priceType.meta.href);
  return match ? match.value : null;
}

class ShipmentKizService {
  constructor(msClient) {
    this.msClient = msClient;
  }

  async findAssortment(auth, gtin) {
    for (const barcode of [gtin, gtin.replace(/^0/, '')]) {
      const row = await this.msClient.findAssortmentRowByBarcode(auth, barcode);
      if (row) {
        return row;
      }
    }
    return null;
  }

  async priceFor(auth, row, priceType) {
    const own = findPrice(row.salePrices, priceType);
    if (own !== null || row.meta.type !== 'variant' || !row.product) {
      return own;
    }
    // A modification without its own price uses its product's price, as in the UI.
    const parent = await this.msClient.getByHref(auth, row.product.meta.href);
    return findPrice(parent && parent.salePrices, priceType);
  }

  // RunManager entry point: streams one progress event per product.
  async run(input, hooks = {}) {
    const result = await this.addCodes({ ...input, onProgress: hooks.onProgress });
    return { ok: true, ...result };
  }

  async addCodes({ settings, demandUrl, products, onProgress = () => {} }) {
    const demandId = parseDemandId(demandUrl);
    if (!demandId) {
      throw new Error('Вставьте ссылку на отгрузку МойСклад: https://online.moysklad.ru/app/#demand/edit?id=…');
    }

    const demand = await this.msClient.getDemand(settings, demandId);
    const agent = demand.agent || {};
    const priceType = agent.priceType || await this.msClient.getDefaultPriceType(settings);
    const rows = await this.msClient.getDemandPositions(settings, demandId);
    const existing = new Set(rows.flatMap((row) => (row.trackingCodes || []).map((code) => code.cis)));
    const rowByAssortment = new Map();
    for (const row of rows) {
      const href = stripQuery(row.assortment && row.assortment.meta && row.assortment.meta.href);
      if (href && !rowByAssortment.has(href)) {
        rowByAssortment.set(href, row);
      }
    }

    const result = {
      shipmentName: demand.name || '',
      counterpartyName: agent.name || '',
      priceTypeName: (priceType && priceType.name) || '',
      added: [],
      alreadyOnShipment: 0,
      failed: [],
    };

    const items = products || [];
    for (let index = 0; index < items.length; index += 1) {
      const row = await this.addProduct(settings, demandId, items[index], { existing, rowByAssortment, priceType, result });
      onProgress({ current: index + 1, total: items.length, name: (row && row.name) || items[index].gtin });
    }

    return result;
  }

  async addProduct(settings, demandId, item, { existing, rowByAssortment, priceType, result }) {
    const codes = (item.codes || []).filter((code) => !existing.has(code));
    result.alreadyOnShipment += (item.codes || []).length - codes.length;
    if (codes.length === 0) {
      return null;
    }

    let row = null;
    try {
      row = await this.findAssortment(settings, item.gtin);
      if (!row) {
        result.failed.push({ gtin: item.gtin, name: '', codes: codes.length, reason: 'Товар с таким штрихкодом не найден в МойСклад' });
        return null;
      }

      // Like manual entry: a product that already has a row gets the codes added to it.
      const current = rowByAssortment.get(stripQuery(row.meta.href));
      if (current) {
        await this.msClient.updateDemandPosition(settings, demandId, current.id, {
          quantity: (Number(current.quantity) || 0) + codes.length,
          trackingCodes: [
            ...(current.trackingCodes || []).map(({ cis, type }) => ({ cis, type })),
            ...codes.map((cis) => ({ cis, type: 'trackingcode' })),
          ],
        });
        result.added.push({ gtin: item.gtin, name: row.name || '', qty: codes.length, price: null, mergedIntoExistingRow: true });
        return row;
      }

      const price = await this.priceFor(settings, row, priceType);
      const vat = row.effectiveVat !== undefined ? row.effectiveVat : row.vat;
      const vatEnabled = row.effectiveVatEnabled !== undefined ? row.effectiveVatEnabled : row.vatEnabled;
      await this.msClient.addDemandPositions(settings, demandId, [{
        quantity: codes.length,
        assortment: { meta: row.meta },
        ...(price !== null ? { price } : {}),
        ...(vat !== undefined ? { vat } : {}),
        ...(vatEnabled !== undefined ? { vatEnabled } : {}),
        trackingCodes: codes.map((cis) => ({ cis, type: 'trackingcode' })),
      }]);
      result.added.push({ gtin: item.gtin, name: row.name || '', qty: codes.length, price });
    } catch (error) {
      result.failed.push({ gtin: item.gtin, name: (row && row.name) || '', codes: codes.length, reason: errorMessage(error) });
    }
    return row;
  }
}

module.exports = {
  ShipmentKizService,
  parseDemandId,
};
