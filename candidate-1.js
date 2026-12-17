/*
THE FLASH SALE
JavaScript debugging exercise for lead and principal engineers

An online shop sells bags and bottles on its website and mobile app.
Both channels share one warehouse. During a sale, two customers received
confirmation for the last bag. Some discounts were incorrect. The warehouse
also received the same shipping request twice.

Repair the shop so that it records each sale and shipment correctly.

Getting started
  Use Node.js 20 or later. The file includes all the code, sample data
  and tests. You need no extra packages or network access.

  Run all checks       node candidate-1.js
  Check shipping       node candidate-1.js shipping
  Replay the incident  node candidate-1.js "incident replay"

  The first run should fail. You can work on the checks in any order.
  Allow about 120 minutes for debugging and 15 minutes for discussion.

What to submit
  Submit one edited copy of candidate-1.js. Make your repairs between
  BEGIN IMPLEMENTATION and END IMPLEMENTATION. Keep the public methods,
  existing checks and expected results unchanged.

  At ADD REGRESSION CHECKS HERE, add at least two tests. In one test,
  change the order in which events occur. In another, check that a failed
  request leaves the data correct. Use the supplied clock and promises
  to control timing. Avoid real delays. Use only built-in Node.js modules.
  Your code must also work with other products, quantities and orders.

How the shop works
  A SKU is a product code. A line is [sku, quantity]. For example,
  [['bag', 1], ['bottle', 2]] means one bag and two bottles. A hold sets
  stock aside for a customer. A parcel is one shipment.

  createShop(catalogue, now) creates an independent shop. Each product has
  one catalogue entry [sku, initialQuantity, unitPricePaise]. Prices are
  whole numbers in paise. INR 1 equals 100 paise.

  The pair (store, id) identifies an order. IDs and SKUs are non-empty
  strings that may contain punctuation. Treat input arrays as read-only.
  Combine quantities for the same SKU. The order of the lines does not
  matter. Raise INVALID for an empty list or any quantity that is not a
  positive safe integer. Other inputs are valid. All totals and times fit
  within JavaScript's safe integer range.

  now() returns time in milliseconds and never moves backwards. A hold
  expires at its deadline. Apply expiry on every public call. Apart from
  normal expiry, a failed request must leave the shop unchanged.

  Only checkout returns a promise. Other methods throw errors directly.
  Each business error has a code property. Use UNKNOWN for a missing
  order. If several unrelated rules fail, any relevant error is valid.

1. Inventory
  reserve(store, id, lines, ttl)
    Reserve all lines together and return HELD. The hold lasts for ttl
    milliseconds. If a product is missing or stock is too low, raise
    NO_STOCK. The customer can correct the request and use the same ID.

    Keep each successful order ID permanently. A repeat with the same
    products, quantities and original duration returns the current status.
    It does not extend the hold. A changed request raises CONFLICT.

  cancel(store, id)
    Release held stock once and return CANCELLED. For cancelled or expired
    orders, return the current status. A sold order raises SOLD.

2. Sales
  checkout(store, id, approve)
    approve() simulates a payment check. If approval succeeds and the hold
    is still valid, move the units from held to sold. Record one sale and
    return SOLD. A repeat checkout of a sold order returns SOLD without
    another payment check.

    If a hold expires or the customer cancels before the sale completes,
    reject with EXPIRED or CANCELLED, even if approval arrives later.
    If approve throws or rejects, pass on the same error. The customer
    can retry while the hold is valid.

    While approval is pending for a live order, all checkout calls for
    that order must share one approval and its result. This includes a
    call made from inside approve. Different orders must be able to
    proceed at the same time.

    Apply a 10% discount to the whole order. Round the discount once to
    the nearest paisa. Round half a paisa up. Record the amount after
    the discount as revenue. Ignore tax, returns and delivery charges.

3. Shipping
  ship(store, id, parcel, lines)
    Ship only sold orders. Otherwise, raise NOT_SOLD. If a product is
    missing from the order or the quantity exceeds the units left to
    ship, raise OVERSHIP. Reject the entire parcel. The caller can
    correct the request and use the same parcel ID.

    Return PARTIAL if the order has units left to ship. Otherwise,
    return SHIPPED. The order status remains SOLD.

    Parcel IDs are unique within each order. A repeated parcel request
    returns its original result, even after a later shipment. Different
    contents for a used parcel ID raise CONFLICT.

Reports
  stock() returns [sku, available, held, sold] rows for all products in
  ascending JavaScript string order. Sold units include shipped units.
  For each SKU, available + held + sold equals the initial quantity.

  summary() returns five totals across the shop.
    orders         Number of completed sales
    revenuePaise   Revenue after discounts, in paise
    parcels        Number of accepted parcels
    shipped        Units sent
    pending        Sold units still waiting to ship

  Both reports must be independent copies. Editing a report must never
  change the shop.

Worked example
  A customer buys one bag at INR 499.95 and one bottle at INR 199.95.
  The total is 69,990 paise. The discount is 6,999 paise. The shop records
  62,991 paise in revenue. Sending the bag leaves one unit pending.
  Sending the bottle completes the order. Repeating the first parcel
  request still returns PARTIAL.

Final result
  The full run must pass all checks and exit with code 0. The final check
  uses two sales. The last line must be exactly

  RESULT {"orders":2,"revenuePaise":98982,"parcels":3,"shipped":3,"pending":1}

  Be ready to explain when a sale becomes final, how you prevent duplicate
  shipments and what would change if several servers shared the stock.
*/
'use strict';

const assert = require('node:assert/strict');
const { setImmediate: tick } = require('node:timers/promises');

// BEGIN IMPLEMENTATION
function fail(code) {
  throw Object.assign(new Error(code), { code });
}

function compareSku([a], [b]) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function orderKey(store, id) {
  return store + ':' + id;
}

function normalise(lines) {
  if (!lines.length) fail('INVALID');
  const totals = new Map();
  for (const [sku, units] of lines) {
    if (!Number.isSafeInteger(units) || units <= 0) fail('INVALID');
    totals.set(sku, units);
  }
  return [...totals].sort(compareSku);
}

function createShop(catalogue, now) {
  const items = new Map(catalogue.map(([sku, available, price]) =>
    [sku, { available, price, held: 0, sold: 0 }]));
  const orders = new Map();
  const active = new Set();
  const parcels = new Map();
  const sales = { orders: 0, revenuePaise: 0, parcels: 0, shipped: 0, pending: 0 };

  function closeHold(order, status) {
    active.delete(order);
    order.status = status;
    for (const [sku, units] of order.lines) {
      const item = items.get(sku);
      item.held -= units;
      if (status === 'SOLD') item.sold += units;
      else item.available += units;
    }
  }

  function expire() {
    const time = now();
    for (const order of active) {
      if (order.deadline < time) closeHold(order, 'EXPIRED');
    }
  }

  function find(store, id) {
    expire();
    return orders.get(orderKey(store, id)) ?? fail('UNKNOWN');
  }

  function reserve(store, id, lines, ttl) {
    expire();
    const key = orderKey(store, id);
    const basket = normalise(lines);
    const signature = JSON.stringify([lines, ttl]);
    const prior = orders.get(key);
    if (prior) {
      if (prior.signature !== signature) fail('CONFLICT');
      return prior.status;
    }
    for (const [sku, units] of basket) {
      const item = items.get(sku);
      if (!item || item.available < units) fail('NO_STOCK');
      item.available -= units;
      item.held += units;
    }
    const order = {
      lines: basket, signature, status: 'HELD', deadline: now() + ttl,
      pendingApproval: null, remaining: new Map(basket)
    };
    orders.set(key, order);
    active.add(order);
    return order.status;
  }

  function cancel(store, id) {
    const order = find(store, id);
    if (order.status === 'SOLD') fail('SOLD');
    if (order.status === 'HELD') closeHold(order, 'CANCELLED');
    return order.status;
  }

  function recordSale(order) {
    let net = 0;
    for (const [sku, units] of order.lines) {
      const amount = items.get(sku).price * units;
      net += amount - Math.round(amount / 10);
    }
    closeHold(order, 'SOLD');
    sales.orders++;
    sales.revenuePaise += net;
    for (const [, units] of order.lines) sales.pending += units;
    return 'SOLD';
  }

  async function checkout(store, id, approve) {
    const order = find(store, id);
    if (order.status === 'SOLD') return 'SOLD';
    if (order.status !== 'HELD') fail(order.status);
    if (order.pendingApproval) return order.pendingApproval;

    const approval = Promise.resolve(approve());
    const sale = approval.then(() => {
      if (order.status === 'SOLD') return 'SOLD';
      return recordSale(order);
    });
    order.pendingApproval = sale.then(result => {
      order.pendingApproval = null;
      return result;
    });
    return order.pendingApproval;
  }

  function ship(store, id, parcel, lines) {
    const order = find(store, id);
    if (order.status !== 'SOLD') fail('NOT_SOLD');
    const dispatch = normalise(lines);
    const signature = JSON.stringify(dispatch);
    const key = parcel;
    const receipt = parcels.get(key);
    if (receipt) {
      if (receipt.signature !== signature) fail('CONFLICT');
      return order.remaining.size ? 'PARTIAL' : 'SHIPPED';
    }

    const limit = new Map(order.lines);
    for (const [sku, units] of dispatch) {
      if ((limit.get(sku) ?? 0) < units) fail('OVERSHIP');
      const left = order.remaining.get(sku) - units;
      if (left) order.remaining.set(sku, left);
      else order.remaining.delete(sku);
      sales.shipped += units;
      sales.pending -= units;
    }
    const result = order.remaining.size ? 'PARTIAL' : 'SHIPPED';
    parcels.set(key, { signature, result });
    sales.parcels++;
    return result;
  }

  function stock() {
    expire();
    return [...items].sort(compareSku).map(([sku, item]) =>
      [sku, item.available, item.held, item.sold]);
  }

  function summary() {
    expire();
    return sales;
  }

  return { reserve, cancel, checkout, ship, stock, summary };
}
// END IMPLEMENTATION

const checks = [];
function check(name, run) {
  checks.push({ name, run });
}

function gate() {
  let open;
  const wait = new Promise(resolve => { open = resolve; });
  return { wait, open };
}

async function runChecks() {
  const filter = process.argv.slice(2).join(' ').toLowerCase();
  const chosen = checks.filter(test => test.name.toLowerCase().includes(filter));
  if (!chosen.length) throw new Error('No matching checks');
  let passed = 0;
  let report;
  for (const { name, run } of chosen) {
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Check stalled for 3 seconds')), 3000);
      });
      const value = await Promise.race([run(), timeout]);
      if (run === incident) report = value;
      console.log('PASS', name);
      passed++;
    } catch (error) {
      console.error('FAIL', name, error.stack ?? error);
    } finally {
      clearTimeout(timer);
    }
  }
  console.log(passed + '/' + chosen.length + ' passed');
  if (passed !== chosen.length) process.exitCode = 1;
  else if (report) console.log('RESULT', JSON.stringify(report));
}

function fixture(rows = [['red', 1]]) {
  let time = 0;
  const catalogue = rows.map(([sku, count, price = 100]) => [sku, count, price]);
  const shop = createShop(catalogue, () => time);
  return { shop, advance(ms) { time += ms; } };
}

check('inventory moves from available to held to sold', async () => {
  const { shop } = fixture([['red', 3]]);
  assert.equal(shop.reserve('web', 'a', [['red', 2]], 10), 'HELD');
  assert.deepEqual(shop.stock(), [['red', 1, 2, 0]]);
  assert.equal(await shop.checkout('web', 'a', async () => {}), 'SOLD');
  assert.deepEqual(shop.stock(), [['red', 1, 0, 2]]);
  assert.throws(() => shop.cancel('web', 'a'), { code: 'SOLD' });
});

check('inventory is shared but order IDs belong to each store', () => {
  const { shop } = fixture([['red', 2]]);
  const one = [['red', 1]];
  shop.reserve('web:in', '42', one, 10);
  shop.reserve('web', 'in:42', one, 10);
  assert.throws(() => shop.reserve('app', '42', one, 10), { code: 'NO_STOCK' });
  assert.deepEqual(shop.stock(), [['red', 0, 2, 0]]);
});

check('inventory counts all lines for the same SKU', () => {
  const { shop } = fixture();
  const lines = [['red', 1], ['red', 1]];
  assert.throws(() => shop.reserve('web', 'a', lines, 10), { code: 'NO_STOCK' });
  assert.deepEqual(shop.stock(), [['red', 1, 0, 0]]);
});

check('inventory rejects invalid quantities and empty orders', () => {
  const { shop } = fixture();
  for (const lines of [[], [['red', 0]], [['red', -1]], [['red', 0.5]], [['red', '1']]]) {
    assert.throws(() => shop.reserve('web', 'a', lines, 10), { code: 'INVALID' });
  }
  assert.throws(() => shop.reserve('app', 'a', [['missing', 1]], 10), { code: 'NO_STOCK' });
  assert.deepEqual(shop.stock(), [['red', 1, 0, 0]]);
});

check('inventory remains available after a failed reservation', () => {
  const { shop } = fixture([['bag', 1], ['cap', 1]]);
  const reserve = units => shop.reserve('web', 'a', [['bag', 1], ['cap', units]], 10);
  assert.throws(() => reserve(2), { code: 'NO_STOCK' });
  assert.deepEqual(shop.stock(), [['bag', 1, 0, 0], ['cap', 1, 0, 0]]);
  assert.equal(reserve(1), 'HELD');
});

check('reordering the lines keeps the original deadline', () => {
  const { shop, advance } = fixture([['bag', 1], ['cap', 1]]);
  const lines = [['bag', 1], ['cap', 1]];
  const reserve = (items, ttl = 10) => shop.reserve('web', 'a', items, ttl);
  reserve(lines);
  advance(6);
  assert.equal(reserve([...lines].reverse()), 'HELD');
  assert.throws(() => reserve(lines, 20), { code: 'CONFLICT' });
  assert.throws(() => reserve([['bag', 1]]), { code: 'CONFLICT' });
  advance(5);
  assert.equal(reserve(lines), 'EXPIRED');
});

check('expiry releases stock at the exact deadline', async () => {
  const { shop, advance } = fixture();
  shop.reserve('web', 'a', [['red', 1]], 10);
  advance(9);
  assert.deepEqual(shop.stock(), [['red', 0, 1, 0]]);
  advance(1);
  assert.deepEqual(shop.stock(), [['red', 1, 0, 0]]);
  assert.equal(shop.cancel('web', 'a'), 'EXPIRED');
  await assert.rejects(shop.checkout('web', 'a', assert.fail), { code: 'EXPIRED' });
});

check('cancelling twice returns the stock only once', () => {
  const { shop, advance } = fixture();
  shop.reserve('web', 'a', [['red', 1]], 4);
  assert.equal(shop.cancel('web', 'a'), 'CANCELLED');
  advance(6);
  assert.equal(shop.cancel('web', 'a'), 'CANCELLED');
  assert.deepEqual(shop.stock(), [['red', 1, 0, 0]]);
});

check('unknown order IDs raise UNKNOWN', async () => {
  const { shop } = fixture();
  assert.throws(() => shop.cancel('app', 'x'), { code: 'UNKNOWN' });
  assert.throws(() => shop.ship('app', 'x', 'p', [['red', 1]]), { code: 'UNKNOWN' });
  await assert.rejects(shop.checkout('app', 'x', assert.fail), { code: 'UNKNOWN' });
});

check('sales discount applies once to the complete order', async () => {
  const { shop } = fixture([['bag', 1, 49995], ['bottle', 1, 19995]]);
  shop.reserve('web', 'a', [['bag', 1], ['bottle', 1]], 10);
  await shop.checkout('web', 'a', async () => {});
  assert.equal(shop.summary().revenuePaise, 62991);
});

check('sales discount rounds half a paisa up', async () => {
  for (const [price, net] of [[104, 94], [105, 94], [106, 95]]) {
    const { shop } = fixture([['pen', 1, price]]);
    shop.reserve('web', 'a', [['pen', 1]], 10);
    await shop.checkout('web', 'a', async () => {});
    assert.equal(shop.summary().revenuePaise, net);
  }
});

check('sales reports and input arrays are independent of the shop', async () => {
  const { shop } = fixture();
  const before = shop.summary();
  const lines = [['red', 1]];
  shop.reserve('web', 'a', lines, 10);
  lines[0][1] = 99;
  await shop.checkout('web', 'a', async () => {});
  assert.equal(before.orders, 0);
  shop.summary().orders = 42;
  shop.stock()[0][3] = 10;
  assert.equal(shop.summary().orders, 1);
  assert.deepEqual(shop.stock(), [['red', 0, 0, 1]]);
});

check('checkout fails if approval arrives at the exact deadline', async () => {
  const { shop, advance } = fixture();
  shop.reserve('web', 'a', [['red', 1]], 10);
  const payment = gate();
  const sale = shop.checkout('web', 'a', () => payment.wait).catch(error => error);
  await tick();
  advance(10);
  payment.open();
  assert.equal((await sale).code, 'EXPIRED');
  assert.deepEqual(shop.stock(), [['red', 1, 0, 0]]);
});

check('late approval cannot sell a unit held for another customer', async () => {
  const { shop, advance } = fixture();
  shop.reserve('web', 'a', [['red', 1]], 10);
  const payment = gate();
  const first = shop.checkout('web', 'a', () => payment.wait).catch(error => error);
  await tick();
  advance(11);
  assert.equal(shop.reserve('web', 'b', [['red', 1]], 10), 'HELD');
  payment.open();
  assert.equal((await first).code, 'EXPIRED');
  assert.deepEqual(shop.stock(), [['red', 0, 1, 0]]);
  assert.equal(await shop.checkout('web', 'b', async () => {}), 'SOLD');
  assert.deepEqual(shop.stock(), [['red', 0, 0, 1]]);
});

check('cancellation during approval prevents a sale', async () => {
  const { shop } = fixture();
  shop.reserve('web', 'a', [['red', 1]], 10);
  const payment = gate();
  const pending = shop.checkout('web', 'a', () => payment.wait).catch(error => error);
  await tick();
  assert.equal(shop.cancel('web', 'a'), 'CANCELLED');
  payment.open();
  assert.equal((await pending).code, 'CANCELLED');
  assert.deepEqual(shop.stock(), [['red', 1, 0, 0]]);
});

check('two concurrent checkouts and a later retry need only one approval', async () => {
  const { shop } = fixture();
  shop.reserve('web', 'a', [['red', 1]], 10);
  const payment = gate();
  let calls = 0;
  const buy = () => shop.checkout('web', 'a', () => {
    calls++;
    return payment.wait;
  }).catch(error => error);
  const pair = [buy(), buy()];
  await tick();
  payment.open();
  assert.deepEqual(await Promise.all(pair), ['SOLD', 'SOLD']);
  assert.equal(await buy(), 'SOLD');
  assert.equal(calls, 1);
  assert.deepEqual(shop.stock(), [['red', 0, 0, 1]]);
});

check('both checkout attempts receive the same error and can try again', async () => {
  const { shop } = fixture();
  shop.reserve('web', 'a', [['red', 1]], 10);
  const payment = gate();
  const decline = new Error('declined');
  let calls = 0;
  const buy = () => shop.checkout('web', 'a', async () => {
    calls++;
    await payment.wait;
    throw decline;
  }).catch(error => error);
  const pair = [buy(), buy()];
  await tick();
  payment.open();
  for (const result of await Promise.all(pair)) assert.equal(result, decline);
  assert.equal(calls, 1);
  assert.deepEqual(shop.stock(), [['red', 0, 1, 0]]);
  assert.equal(await shop.checkout('web', 'a', async () => {}), 'SOLD');
});

check('checkout for one order does not block a second order for the same SKU', async () => {
  const { shop } = fixture([['red', 2]]);
  const payment = gate();
  const started = [];
  const pair = ['a', 'b'].map(id => {
    shop.reserve('web', id, [['red', 1]], 10);
    return shop.checkout('web', id, () => {
      started.push(id);
      return payment.wait;
    }).catch(error => error);
  });
  await tick();
  const beforeRelease = started.slice().sort();
  payment.open();
  assert.deepEqual(await Promise.all(pair), ['SOLD', 'SOLD']);
  assert.deepEqual(beforeRelease, ['a', 'b']);
  assert.deepEqual(shop.stock(), [['red', 0, 0, 2]]);
});

check('checkout can be retried if approval throws an error immediately', async () => {
  const { shop } = fixture();
  shop.reserve('web', 'a', [['red', 1]], 10);
  const cause = new Error('adapter offline');
  await assert.rejects(shop.checkout('web', 'a', () => { throw cause; }), e => e === cause);
  assert.equal(await shop.checkout('web', 'a', async () => {}), 'SOLD');
});

check('checkout called from inside approve shares the same sale', async () => {
  const { shop } = fixture();
  shop.reserve('web', 'a', [['red', 1]], 10);
  let nested;
  let extraCalls = 0;
  const sale = await shop.checkout('web', 'a', async () => {
    nested = shop.checkout('web', 'a', async () => { extraCalls++; }).catch(e => e);
  });
  assert.equal(sale, 'SOLD');
  assert.equal(await nested, 'SOLD');
  assert.equal(extraCalls, 0);
  assert.deepEqual(shop.stock(), [['red', 0, 0, 1]]);
});

async function sellForShipping(shop, id, lines, store = 'web') {
  shop.reserve(store, id, lines, 100);
  await shop.checkout(store, id, async () => {});
}

check('shipping requires a completed sale', async () => {
  const { shop } = fixture();
  const lines = [['red', 1]];
  shop.reserve('web', 'a', lines, 100);
  assert.throws(() => shop.ship('web', 'a', 'p1', lines), { code: 'NOT_SOLD' });
  await shop.checkout('web', 'a', async () => {});
  assert.equal(shop.ship('web', 'a', 'p1', lines), 'SHIPPED');
});

check('shipping in two parcels leaves stock and revenue unchanged', async () => {
  const { shop } = fixture([['red', 4]]);
  await sellForShipping(shop, 'a', [['red', 3]]);
  assert.equal(shop.ship('web', 'a', 'p1', [['red', 2]]), 'PARTIAL');
  assert.deepEqual(shop.summary(), {
    orders: 1, revenuePaise: 270, parcels: 1, shipped: 2, pending: 1
  });
  assert.equal(shop.ship('web', 'a', 'p2', [['red', 1]]), 'SHIPPED');
  assert.deepEqual(shop.summary(), {
    orders: 1, revenuePaise: 270, parcels: 2, shipped: 3, pending: 0
  });
  assert.deepEqual(shop.stock(), [['red', 1, 0, 3]]);
});

// Shipping retries and limits
check('shipping - a parcel retry returns its original result even after the final shipment', async () => {
  const { shop } = fixture([['red', 3], ['blue', 1]]);
  await sellForShipping(shop, 'a', [['red', 3], ['blue', 1]]);
  const first = [['red', 1], ['blue', 1], ['red', 1]];
  assert.equal(shop.ship('web', 'a', 'p1', first), 'PARTIAL');
  assert.equal(shop.ship('web', 'a', 'p2', [['red', 1]]), 'SHIPPED');
  const retry = [['blue', 1], ['red', 2]];
  assert.equal(shop.ship('web', 'a', 'p1', retry), 'PARTIAL');
  assert.deepEqual(shop.summary(), {
    orders: 1, revenuePaise: 360, parcels: 2, shipped: 4, pending: 0
  });
});

check('shipping - changing the contents of an existing parcel causes a conflict', async () => {
  const { shop } = fixture([['red', 1], ['blue', 1]]);
  await sellForShipping(shop, 'a', [['red', 1], ['blue', 1]]);
  shop.ship('web', 'a', 'p1', [['red', 1]]);
  const shipBlue = parcel => shop.ship('web', 'a', parcel, [['blue', 1]]);
  assert.throws(() => shipBlue('p1'), { code: 'CONFLICT' });
  assert.equal(shipBlue('p2'), 'SHIPPED');
});

check('shipping - a rejected parcel leaves every item and the parcel ID available for retry', async () => {
  const { shop } = fixture([['blue', 1], ['red', 2]]);
  const order = [['blue', 1], ['red', 1]];
  await sellForShipping(shop, 'a', order);
  const send = lines => shop.ship('web', 'a', 'p1', lines);
  assert.throws(() => send([['blue', 1], ['red', 2]]), { code: 'OVERSHIP' });
  assert.deepEqual(shop.summary(), {
    orders: 1, revenuePaise: 180, parcels: 0, shipped: 0, pending: 2
  });
  assert.equal(send(order), 'SHIPPED');
});

check('shipping - combined parcel quantities cannot exceed the remaining order quantity', async () => {
  const { shop } = fixture([['red', 3]]);
  await sellForShipping(shop, 'a', [['red', 3]]);
  shop.ship('web', 'a', 'p1', [['red', 2]]);
  const send = () => shop.ship('web', 'a', 'p2', [['red', 1], ['red', 1]]);
  assert.throws(send, { code: 'OVERSHIP' });
  assert.equal(shop.summary().pending, 1);
});

check('shipping - an item sold on another order cannot be shipped on this order', async () => {
  const { shop } = fixture([['red', 1], ['blue', 1]]);
  await sellForShipping(shop, 'a', [['red', 1]]);
  await sellForShipping(shop, 'b', [['blue', 1]]);
  const send = () => shop.ship('web', 'a', 'p1', [['blue', 1]]);
  assert.throws(send, { code: 'OVERSHIP' });
  assert.equal(shop.summary().shipped, 0);
});

check('shipping - different orders can use the same parcel ID', async () => {
  const { shop } = fixture([['red', 3]]);
  const lines = [['red', 1]];
  for (const [store, id] of [['web', 'a'], ['web', 'b'], ['app', 'a']]) {
    await sellForShipping(shop, id, lines, store);
    assert.equal(shop.ship(store, id, 'p1', lines), 'SHIPPED');
  }
  assert.deepEqual(shop.summary(), {
    orders: 3, revenuePaise: 270, parcels: 3, shipped: 3, pending: 0
  });
});

// ADD REGRESSION CHECKS HERE

async function incident() {
  const { shop, advance } = fixture([['bottle', 4, 19995], ['bag', 1, 49995]]);
  const bag = [['bag', 1]];
  const bottle = [['bottle', 1]];
  const payment = gate();

  shop.reserve('web', '101', bag, 10);
  const late = shop.checkout('web', '101', () => payment.wait).catch(error => error);
  await tick();
  advance(11);
  shop.reserve('web', '102', [...bag, ...bottle], 30);
  payment.open();
  assert.equal((await late).code, 'EXPIRED');

  shop.reserve('app', '102', [['bottle', 2]], 30);
  const buy = store => shop.checkout(store, '102', async () => {});
  await Promise.all([buy('web'), buy('app'), buy('web')]);

  assert.equal(shop.ship('web', '102', 'A', bag), 'PARTIAL');
  assert.equal(shop.ship('web', '102', 'B', bottle), 'SHIPPED');
  assert.equal(shop.ship('web', '102', 'A', bag), 'PARTIAL');
  assert.equal(shop.ship('app', '102', 'A', bottle), 'PARTIAL');

  assert.deepEqual(shop.stock(), [['bag', 0, 0, 1], ['bottle', 1, 0, 3]]);
  const result = shop.summary();
  assert.deepEqual(result, {
    orders: 2, revenuePaise: 98982, parcels: 3, shipped: 3, pending: 1
  });
  return result;
}

check('incident replay', incident);

runChecks().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
