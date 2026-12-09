import { rbacFetch } from "./permissions"

/**
 * Order Processing client. Mirrors the enums in modules/orderProcessing/constants.ts — that file
 * is the spec; this is only the display layer.
 */

export type OrderStatusKey =
  | "backorder" | "new_order" | "confirmed" | "in_production" | "ready_to_dispatch" | "courier_booked"
  | "dispatched" | "delivered" | "cancelled" | "on_hold" | "returned" | "refunded"

export type PaymentStatusKey =
  | "unpaid" | "advance_paid" | "partially_paid" | "paid" | "cod" | "partially_refunded" | "refunded"

export type IssueStatusKey =
  | "none" | "returned" | "damaged" | "wrong_product" | "exchange_requested" | "refunded"

export type OrderTypeKey = "ready_stock" | "pre_order" | "custom"

type Color = "grey" | "blue" | "green" | "orange" | "red" | "purple"

export const ORDER_TYPE_META: Record<
  OrderTypeKey,
  { label: string; color: Color; touchesInventory: boolean }
> = {
  ready_stock: { label: "Ready Stock", color: "grey", touchesInventory: true },
  pre_order: { label: "Pre-order", color: "blue", touchesInventory: false },
  custom: { label: "Custom", color: "purple", touchesInventory: false },
}

export const ORDER_STATUS_META: Record<OrderStatusKey, { label: string; color: Color }> = {
  backorder:         { label: "⏳ Backorders",     color: "orange" },
  new_order:         { label: "New Order",         color: "grey" },
  confirmed:         { label: "Confirmed",         color: "blue" },
  in_production:     { label: "In Production",     color: "purple" },
  ready_to_dispatch: { label: "Ready to Dispatch", color: "purple" },
  courier_booked:    { label: "Courier Booked",    color: "blue" },
  dispatched:        { label: "Dispatched",        color: "blue" },
  delivered:         { label: "Delivered",         color: "green" },
  cancelled:         { label: "Cancelled",         color: "red" },
  on_hold:           { label: "On Hold",           color: "orange" },
  returned:          { label: "Returned",          color: "orange" },
  refunded:          { label: "Refunded",          color: "red" },
}

export const ORDER_STATUS_ORDER: OrderStatusKey[] = [
  "backorder", "new_order", "confirmed", "in_production", "ready_to_dispatch", "courier_booked",
  "dispatched", "delivered", "on_hold", "cancelled", "returned", "refunded",
]

/** Mirrors ORDER_PIPELINE in modules/orderProcessing/constants.ts — the happy path, in order. */
export const ORDER_PIPELINE: OrderStatusKey[] = [
  "backorder", "new_order", "confirmed", "in_production", "ready_to_dispatch", "courier_booked",
  "dispatched", "delivered",
]

/** Mirrors EXCEPTION_STATUSES — the exits, which are actions rather than steps on the line. */
export const EXCEPTION_STATUSES: OrderStatusKey[] = [
  "on_hold", "cancelled", "returned", "refunded",
]

// Mirrors PRODUCTION_ONLY_STATUSES in the backend constants: only the workshop stages are
// production-only. `courier_booked` is NOT here — every order type can be booked with a courier,
// so ready-stock timelines must show it too.
const PRODUCTION_ONLY: OrderStatusKey[] = ["in_production", "ready_to_dispatch"]

export const isExceptionStatus = (s: OrderStatusKey) => EXCEPTION_STATUSES.includes(s)

/** Mirrors orderPipelineFor — ready-stock skips the workshop entirely. */
export function pipelineFor(type: OrderTypeKey): OrderStatusKey[] {
  if (type === "ready_stock") return ORDER_PIPELINE.filter((s) => !PRODUCTION_ONLY.includes(s))
  return ORDER_PIPELINE
}

export const PAYMENT_STATUS_META: Record<PaymentStatusKey, { label: string; color: Color }> = {
  unpaid:         { label: "Unpaid",           color: "red" },
  advance_paid:   { label: "Advance Paid",     color: "blue" },
  partially_paid: { label: "Partially Paid",   color: "orange" },
  paid:           { label: "Paid",             color: "green" },
  cod:            { label: "Cash on Delivery", color: "grey" },
  partially_refunded: { label: "Partially Refunded", color: "orange" },
  refunded:       { label: "Refunded",         color: "red" },
}

export const ISSUE_STATUS_META: Record<IssueStatusKey, { label: string; color: Color }> = {
  none:               { label: "None",               color: "grey" },
  returned:           { label: "Returned",           color: "orange" },
  damaged:            { label: "Damaged",            color: "red" },
  wrong_product:      { label: "Wrong Product",      color: "orange" },
  exchange_requested: { label: "Exchange Requested", color: "blue" },
  refunded:           { label: "Refunded",           color: "red" },
}

/**
 * The action a step's button performs, phrased as an imperative — so the control reads like a verb
 * ("Mark as delivered") instead of a location ("Move here"). Keyed by the TARGET status.
 */
export const NEXT_ACTION_LABEL: Record<OrderStatusKey, string> = {
  backorder:         "Move to backorders",
  new_order:         "Reopen",
  confirmed:         "Confirm order",
  in_production:     "Start production",
  ready_to_dispatch: "Mark ready to dispatch",
  courier_booked:    "Send to courier",
  dispatched:        "Mark dispatched",
  delivered:         "Mark as delivered",
  returned:          "Mark returned",
  cancelled:         "Cancel order",
  on_hold:           "Put on hold",
  refunded:          "Refund",
}

/** What each status change will actually DO — shown in the confirmation, so nobody is surprised. */
export const TRANSITION_EFFECT: Partial<Record<OrderStatusKey, string>> = {
  new_order: "Puts the order back at the start of the line. Nothing moves in stock or cash.",
  confirmed:
    "Accepts the order and reserves its stock, so the goods are held for this customer. No cash moves and nothing ships yet.",
  in_production: "Marks it as being made. A record only — no stock or cash moves.",
  ready_to_dispatch:
    "Marks it packed and waiting to go. A record only — the goods are still on your shelf.",
  courier_booked:
    "Books the parcel with your active courier and stores the consignment. Stock does NOT move yet — it dispatches automatically when the courier reports pickup.",
  dispatched:
    "Creates the fulfilment: stock leaves the shelf and cost of goods is booked (FIFO).",
  delivered: "Captures the outstanding payment — the cash the courier collected lands in the books.",
  returned:
    "Records that the parcel turned around. Revenue reverses now — the customer isn't paying — but the stock only comes back when you mark it received, on the order page. No money is refunded; the courier fee stays a real cost.",
  cancelled:
    "If nothing shipped, releases the stock reservation. If it already went out, this is an RTO — the goods are marked coming back (restocked once received), and the courier fee is still a real cost.",
  on_hold: "Pauses the order where it is. Nothing moves; it rejoins the line where it left off.",
  refunded:
    "Refunds everything still held — money goes back to the customer, stock is untouched. For a part-refund, use Refund on the order page instead.",
}

export const REVERT_TO_CONFIRMED_LABEL = "Revert to Confirmed"

export const REVERT_TO_CONFIRMED_EFFECT =
  "Cancels the dispatch fulfillment without cancelling the order: stock goes back on the shelf (still reserved for this customer), cost of goods reverses, and the order returns to Confirmed so you can book a courier."

/** True when an order was marked Dispatched without booking a courier and can revert to Confirmed. */
export function isUnbookedDispatched(
  r: Pick<OrderRow, "order_status" | "consignment_id" | "tracking" | "allowed_next">
): boolean {
  return (
    r.order_status === "dispatched" &&
    !r.consignment_id &&
    !r.tracking &&
    r.allowed_next.includes("confirmed")
  )
}

export type OrderItemSummary = {
  title: string
  variant?: string | null
  quantity: number
}

export type OrderRow = {
  order_id: string
  display_id: number
  created_at: string
  customer: string
  currency_code: string
  items?: OrderItemSummary[]
  items_summary?: string
  order_type: OrderTypeKey
  /** Where it came from — website (storefront) vs manual (Quick Order page). */
  source: "website" | "manual"
  order_status: OrderStatusKey
  payment_status: PaymentStatusKey
  issue_status: IssueStatusKey
  product_revenue: number
  delivery_charged: number
  total: number
  cogs: number
  production_cost: number
  /** Pre-order/custom freight — inside cogs, next to production_cost. */
  production_freight: number
  courier_cost: number
  write_off: number
  delivery_margin: number
  net_profit: number
  /** What the customer paid toward a return/exchange — offsets the courier loss. */
  customer_return_paid: number
  captured: number
  refunded: number
  outstanding: number
  units_shipped: number
  /** Units physically back on the shelf. */
  units_returned: number
  /** Units the customer has sent back — includes any still in transit to us. */
  units_coming_back: number
  tracking: string | null
  courier_id: string | null
  courier_status: string | null
  consignment_id: string | null
  /** Standing note on the order — editable from the queue. */
  note: string | null
  /** Note entered during order placement (storefront customer note or manual note). */
  placement_note?: string | null
  cod_amount: number
  actual_delivery_charge: number | null
  /** Exchange links — the order this one replaces, and the one that replaced it. */
  replaces_order_id: string | null
  replaces_display_id: number | null
  replaced_by_order_id: string | null
  replaced_by_display_id: number | null
  /** Backorder and allocation info */
  is_backorder?: boolean
  can_allocate?: boolean
  shortages?: Array<{
    title: string
    requested: number
    available: number
    stocked?: number
    reserved?: number
    reserved_by?: Array<{ display_id: number | null; customer: string; quantity: number; order_id?: string | null }>
  }>
  /** What this row may legally move to next — type-aware, computed server-side. */
  allowed_next: OrderStatusKey[]
}

export type StatusEvent = {
  id: string
  field: string
  from_value: string | null
  to_value: string
  source: string
  note: string | null
  created_at: string
}

export type ResolutionKey =
  | "rebook_courier" | "return_only" | "return_refund" | "exchange"
  | "rto_refused" | "damaged_in_transit" | "damaged_on_return" | "wrong_slip_correction"

export type FaultKey = "our_fault" | "customer"

/** Mirrors RESOLUTION_META in modules/orderProcessing/constants.ts — display layer only. */
export const RESOLUTION_META: Record<ResolutionKey, { label: string; help: string }> = {
  rebook_courier: {
    label: "Missed pickup — rebook courier",
    help: "Book the same parcel again for the next day. No money moves.",
  },
  return_only: {
    label: "Returned — customer paid toward it",
    help: "The parcel comes back and restocks. No advance was taken so there is nothing to refund; enter whatever the customer put toward the return and the loss becomes the courier fee minus that.",
  },
  return_refund: {
    label: "Returned — refund the advance",
    help: "The parcel comes back and restocks, and an advance already taken on the order is returned to the customer.",
  },
  exchange: {
    label: "Send a replacement (exchange)",
    help: "The wrong/faulty item comes back; the correct one ships as its own order. Free delivery if it was our mistake.",
  },
  rto_refused: {
    label: "Refused on delivery (COD)",
    help: "The customer would not accept the COD parcel. It comes back and restocks, nothing was ever paid, and we bear the full courier fee.",
  },
  damaged_in_transit: {
    label: "Damaged in transit (write off)",
    help: "Destroyed on the way — NOT restocked. Written off at cost.",
  },
  /** Retired as a choice — damage is now ticked when receiving. Kept so historical orders read. */
  damaged_on_return: {
    label: "Came back damaged",
    help: "Returned and arrived broken: restocked, then written off as damage. Now recorded when receiving the goods.",
  },
  wrong_slip_correction: {
    label: "Wrong packing slip (goods correct)",
    help: "Right product, wrong paperwork. Nothing moves in stock or cash — just recorded.",
  },
}

export const FAULT_META: Record<FaultKey, { label: string }> = {
  our_fault: { label: "Our mistake" },
  customer: { label: "Customer's choice" },
}

export const opApi = {
  list: (params: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v)
    const qs = q.toString()
    return rbacFetch<{
      orders: OrderRow[]
      counts: Record<string, number>
      type_counts: Record<OrderTypeKey, number>
      total: number
      totals: Record<string, number>
    }>(`/order-processing${qs ? `?${qs}` : ""}`)
  },

  get: (orderId: string) =>
    rbacFetch<{
      order: OrderRow
      allowed_next: OrderStatusKey[]
      events: StatusEvent[]
    }>(`/order-processing/${orderId}`),

  update: (orderId: string, body: unknown) =>
    rbacFetch(`/order-processing/${orderId}`, { method: "POST", body: JSON.stringify(body) }),

  allocate: (orderId: string, opts: { force?: boolean } = {}) =>
    rbacFetch<{ success: boolean; message: string; order: OrderRow }>(
      `/order-processing/${orderId}/allocate`,
      { method: "POST", body: JSON.stringify(opts) }
    ),

  allocateBulk: (orderIds: string[], opts: { force?: boolean } = {}) =>
    rbacFetch<{ allocated_count: number; allocated: string[]; failed_count: number; failed: any[]; message: string }>(
      `/order-processing/allocate-bulk`,
      { method: "POST", body: JSON.stringify({ order_ids: orderIds, ...opts }) }
    ),

  bulkStatus: (orderIds: string[], to: OrderStatusKey, note?: string | null) =>
    rbacFetch<{
      moved_count: number
      moved: string[]
      failed_count: number
      failed: Array<{ order_id: string; message: string }>
      message: string
    }>("/order-processing/bulk-status", {
      method: "POST",
      body: JSON.stringify({ order_ids: orderIds, to, note }),
    }),

  resolveDelivered: (opts: { order_ids?: string[]; display_ids?: number[] } = {}) =>
    rbacFetch<{
      success: boolean
      resolved: any[]
      errors: any[]
      message: string
    }>(`/order-processing/resolve-delivered`, {
      method: "POST",
      body: JSON.stringify(opts),
    }),
}
