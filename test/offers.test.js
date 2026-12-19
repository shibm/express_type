const test = require('node:test');
const assert = require('node:assert/strict');
const { cheapest, searchParams } = require('../dist/offers');

test('case and whitespace are ignored and first offer wins ties', () => {
  const first = { name: ' Inn ', price: 12, supplier: 'Supplier A' };
  assert.deepEqual(cheapest([first, { name: 'inn', price: 12 }, { name: 'Inn', price: 13 }]), [first]);
});

test('normalizes the city and accepts zero and decimal bounds', () => {
  assert.deepEqual(searchParams({ city: ' Delhi ', minPrice: '0', maxPrice: '5.5' }),
    { city: 'delhi', minPrice: 0, maxPrice: 5.5 });
});

test('rejects missing, malformed, repeated and inverted parameters', () => {
  for (const query of [{}, {city:' '}, {city:['a','b']}, {city:'a',minPrice:'-1'},
    {city:'a',maxPrice:'abc'}, {city:'a',minPrice:'5',maxPrice:'4'}]) {
    assert.equal(searchParams(query), undefined);
  }
});
