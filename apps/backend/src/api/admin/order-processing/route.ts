import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { computeOrderEconomics } from "../../../lib/orders/order-economics"
import { allowedTransitions, ORDER_STATUSES } from "../../../modules/orderProcessing/constants"

/**
 * GET /admin/order-processing[?status=&issue=&payment=&from=&to=]
 *
 * The ops queue: every order with its derived statuses and its real P&L. Counts per status come
 * back too, so the tabs can show how much work is sitting in each stage.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { status, issue, payment, type, source, from, to } = req.query as Record<
    string,
    string | undefined
  >

  const all = await computeOrderEconomics(req.scope, {
    from: from ? new Date(from) : undefined,
    to: to ? new Date(`${to}T23:59:59.999Z`) : undefined,
  })

  /**
   * The "Pre-orders" queue defaults to pre_order + custom (that's what actually needs working
   * through a production pipeline). `type=all` opens it up to ready-stock too, and a single type
   * narrows it. Counts and totals reflect the type view, so the numbers match what's on screen.
   */
  const rows = type === "all" ? all : type ? all.filter((r) => r.order_type === type) : all

  // Counts are over everything in the (type-scoped) range, not the status-filtered view.
  const counts: Record<string, number> = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]))
  for (const r of rows) counts[r.order_status] = (counts[r.order_status] ?? 0) + 1
  const type_counts = { ready_stock: 0, pre_order: 0, custom: 0 } as Record<string, number>
  for (const r of all) type_counts[r.order_type] = (type_counts[r.order_type] ?? 0) + 1
  // Website vs manual, over the (type-scoped) rows so the tabs match what's on screen.
  const source_counts = { website: 0, manual: 0 } as Record<string, number>
  for (const r of rows) source_counts[r.source] = (source_counts[r.source] ?? 0) + 1

  let filtered = rows
  if (status) filtered = filtered.filter((r) => r.order_status === status)
  if (issue) filtered = filtered.filter((r) => r.issue_status === issue)
  if (payment) filtered = filtered.filter((r) => r.payment_status === payment)
  if (source) filtered = filtered.filter((r) => r.source === source)

  filtered.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))

  res.json({
    // allowed_next per row so the queue can offer a status change inline, using exactly the same
    // type-aware guards the order detail does. Deciding this in the browser would be a second
    // copy of the rules, free to drift from the ones the workflow actually enforces.
    orders: filtered.map((r) => ({
      ...r,
      allowed_next: allowedTransitions(r.order_type, r.order_status, {
        hasCourier: Boolean(r.consignment_id || r.tracking),
      }),
    })),
    counts,
    type_counts,
    source_counts,
    total: rows.length,
    totals: {
      revenue: filtered.reduce((s, r) => s + r.product_revenue, 0),
      delivery_charged: filtered.reduce((s, r) => s + r.delivery_charged, 0),
      courier_cost: filtered.reduce((s, r) => s + r.courier_cost, 0),
      delivery_margin: filtered.reduce((s, r) => s + r.delivery_margin, 0),
      cogs: filtered.reduce((s, r) => s + r.cogs, 0),
      write_off: filtered.reduce((s, r) => s + r.write_off, 0),
      net_profit: filtered.reduce((s, r) => s + r.net_profit, 0),
      outstanding: filtered.reduce((s, r) => s + r.outstanding, 0),
      captured: filtered.reduce((s, r) => s + r.captured, 0),
      refunded: filtered.reduce((s, r) => s + r.refunded, 0),
    },
  })
}
