const test = require('node:test');
const assert = require('node:assert/strict');
const { ShipmentKizService, parseDemandId } = require('../server/lib/shipment-kiz-service');

const DEMAND_ID = '4af591f7-ffcd-11f1-0a80-03910000bc79';
const SALE = { meta: { href: 'https://api/pricetype/sale' }, name: 'Цена продажи' };
const WHOLESALE = { meta: { href: 'https://api/pricetype/wholesale' }, name: 'Цена оптовая' };

function assortmentRow(name, { vat = 10, sale = 30000, wholesale = 27900, type = 'product' } = {}) {
  return {
    name,
    meta: { href: `https://api/entity/${type}/${name}`, type },
    vat,
    vatEnabled: true,
    effectiveVat: vat,
    effectiveVatEnabled: true,
    salePrices: [
      { value: sale, priceType: SALE },
      { value: wholesale, priceType: WHOLESALE },
    ],
  };
}

function fakeClient({ agentPriceType = WHOLESALE, existingRows = [], catalog = {}, failPostFor = [] } = {}) {
  const posted = [];
  const updated = [];
  return {
    posted,
    updated,
    async getDemand() {
      return { name: '01218', agent: { name: 'ООО "РВБ"', priceType: agentPriceType || undefined } };
    },
    async getDefaultPriceType() {
      return SALE;
    },
    async getDemandPositions() {
      return existingRows;
    },
    async updateDemandPosition(_, id, positionId, body) {
      assert.equal(id, DEMAND_ID);
      updated.push({ positionId, body });
    },
    async findAssortmentRowByBarcode(_, barcode) {
      return catalog[barcode] || null;
    },
    async getByHref() {
      return { salePrices: [] };
    },
    async addDemandPositions(_, id, positions) {
      assert.equal(id, DEMAND_ID);
      if (failPostFor.includes(positions[0].assortment.meta.href)) {
        const error = new Error('Ошибка сохранения документа: неверный формат кода маркировки');
        error.statusCode = 412;
        throw error;
      }
      posted.push(...positions);
    },
  };
}

const product = (gtin, codes) => ({ gtin, ean13: gtin.replace(/^0/, ''), qty: codes.length, codes });

test('parseDemandId accepts a MoySklad shipment link or a bare id', () => {
  assert.equal(parseDemandId(`https://online.moysklad.ru/app/#demand/edit?id=${DEMAND_ID}`), DEMAND_ID);
  assert.equal(parseDemandId(` ${DEMAND_ID} `), DEMAND_ID);
  assert.equal(parseDemandId('https://online.moysklad.ru/app/#customerorder/edit?id=x'), '');
});

test('adds one row per product with its codes, the counterparty price type and product VAT', async () => {
  const client = fakeClient({
    catalog: { '04850046436815': assortmentRow('Майка KB5001-4', { vat: 10, wholesale: 27900 }) },
  });
  const result = await new ShipmentKizService(client).addCodes({
    settings: {},
    demandUrl: DEMAND_ID,
    products: [product('04850046436815', ['0104850046436815215aaa', '0104850046436815215bbb'])],
  });

  assert.deepEqual(client.posted, [{
    quantity: 2,
    assortment: { meta: { href: 'https://api/entity/product/Майка KB5001-4', type: 'product' } },
    price: 27900,
    vat: 10,
    vatEnabled: true,
    trackingCodes: [
      { cis: '0104850046436815215aaa', type: 'trackingcode' },
      { cis: '0104850046436815215bbb', type: 'trackingcode' },
    ],
  }]);
  assert.equal(result.shipmentName, '01218');
  assert.equal(result.priceTypeName, 'Цена оптовая');
  assert.deepEqual(result.added, [{ gtin: '04850046436815', name: 'Майка KB5001-4', qty: 2, price: 27900 }]);
  assert.deepEqual(result.failed, []);
});

test('uses the default price type when the counterparty has none, and finds products by EAN-13', async () => {
  const client = fakeClient({
    agentPriceType: null,
    catalog: { '4850035962257': assortmentRow('Носки BG-1910-2', { sale: 129000 }) },
  });
  const result = await new ShipmentKizService(client).addCodes({
    settings: {},
    demandUrl: DEMAND_ID,
    products: [product('04850035962257', ['0104850035962257215ccc'])],
  });

  assert.equal(client.posted[0].price, 129000);
  assert.equal(result.priceTypeName, 'Цена продажи');
});

function existingRow(id, name, codes, quantity = codes.length) {
  return {
    id,
    quantity,
    assortment: { meta: { href: `https://api/entity/product/${name}` } },
    trackingCodes: codes.map((cis) => ({ cis, type: 'trackingcode' })),
  };
}

test('skips codes already on the shipment so a second run adds nothing twice', async () => {
  const client = fakeClient({
    existingRows: [
      existingRow('row-1', 'Майка', ['0104850046436815215aaa', '0104850046436815215bbb']),
      existingRow('row-2', 'Носки', ['0104850035962257215ccc']),
    ],
    catalog: {
      '04850046436815': assortmentRow('Майка'),
      '04850035962257': assortmentRow('Носки'),
    },
  });
  const result = await new ShipmentKizService(client).addCodes({
    settings: {},
    demandUrl: DEMAND_ID,
    products: [
      product('04850046436815', ['0104850046436815215aaa', '0104850046436815215bbb']),
      product('04850035962257', ['0104850035962257215ccc']),
    ],
  });

  assert.equal(client.posted.length, 0);
  assert.equal(client.updated.length, 0);
  assert.equal(result.alreadyOnShipment, 3);
});

test('adds new codes to the row the product already has, like manual entry', async () => {
  const client = fakeClient({
    existingRows: [existingRow('row-1', 'Майка', ['0104850046436815215aaa'])],
    catalog: { '04850046436815': assortmentRow('Майка') },
  });
  const result = await new ShipmentKizService(client).addCodes({
    settings: {},
    demandUrl: DEMAND_ID,
    products: [product('04850046436815', ['0104850046436815215aaa', '0104850046436815215bbb', '0104850046436815215ccc'])],
  });

  assert.equal(client.posted.length, 0);
  assert.deepEqual(client.updated, [{
    positionId: 'row-1',
    body: {
      quantity: 3,
      trackingCodes: [
        { cis: '0104850046436815215aaa', type: 'trackingcode' },
        { cis: '0104850046436815215bbb', type: 'trackingcode' },
        { cis: '0104850046436815215ccc', type: 'trackingcode' },
      ],
    },
  }]);
  assert.equal(result.alreadyOnShipment, 1);
  assert.deepEqual(result.added, [{ gtin: '04850046436815', name: 'Майка', qty: 2, price: null, mergedIntoExistingRow: true }]);
});

test('a missing product or a rejected row is reported and the rest still goes in', async () => {
  const client = fakeClient({
    catalog: {
      '04850000000001': assortmentRow('Плохой'),
      '04850000000003': assortmentRow('Хороший'),
    },
    failPostFor: ['https://api/entity/product/Плохой'],
  });
  const result = await new ShipmentKizService(client).addCodes({
    settings: {},
    demandUrl: DEMAND_ID,
    products: [
      product('04850000000001', ['0104850000000001215a']),
      product('04850000000002', ['0104850000000002215b']),
      product('04850000000003', ['0104850000000003215c']),
    ],
  });

  assert.deepEqual(result.added.map((row) => row.name), ['Хороший']);
  assert.deepEqual(result.failed, [
    { gtin: '04850000000001', name: 'Плохой', codes: 1, reason: 'Ошибка сохранения документа: неверный формат кода маркировки' },
    { gtin: '04850000000002', name: '', codes: 1, reason: 'Товар с таким штрихкодом не найден в МойСклад' },
  ]);
});

test('rejects a link that is not a shipment', async () => {
  await assert.rejects(
    new ShipmentKizService(fakeClient()).addCodes({ settings: {}, demandUrl: 'https://example.com', products: [] }),
    /ссылку на отгрузку/,
  );
});

test('run reports progress per product for the progress bar and returns the result', async () => {
  const client = fakeClient({
    catalog: {
      '04850000000001': assortmentRow('Первый'),
      '04850000000002': assortmentRow('Второй'),
    },
  });
  const progress = [];
  const result = await new ShipmentKizService(client).run({
    settings: {},
    demandUrl: DEMAND_ID,
    products: [product('04850000000001', ['0104850000000001215a']), product('04850000000002', ['0104850000000002215b'])],
  }, { onProgress: (event) => progress.push(event) });

  assert.deepEqual(progress, [
    { current: 1, total: 2, name: 'Первый' },
    { current: 2, total: 2, name: 'Второй' },
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.added.length, 2);
});
