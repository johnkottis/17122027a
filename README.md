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

  Run all checks       node 01-candidate.js
  Check shipping       node 01-candidate.js shipping
  Replay the incident  node 01-candidate.js "incident replay"

  The first run should fail. You can work on the checks in any order.
  Allow about 120 minutes for debugging and 15 minutes for discussion.

What to submit
  Submit one edited copy of 01-candidate.js. Make your repairs between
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
