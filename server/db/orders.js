const { queryRows } = require('./pool')

async function listByCustomer(customerId) {
  return queryRows(
    `SELECT o.*, p.name AS product_name
     FROM orders o
     LEFT JOIN products_dim p ON p.id = o.product_id
     WHERE o.customer_id = $1
     ORDER BY o.order_date DESC, o.id DESC`,
    [customerId]
  )
}

module.exports = { listByCustomer }
