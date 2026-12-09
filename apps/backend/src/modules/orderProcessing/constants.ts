/**
 * ORDER PROCESSING — the spec. Models, validators, workflows and the admin UI all derive from
 * this file. Read it before changing anything about order status.
 *
 * ---------------------------------------------------------------------------------
 * RULE 1: Never store a second copy of something Medusa already knows.
 * ---------------------------------------------------------------------------------
 *
 * The instant we save `payment_status = "paid"` into our own column, someone captures a
 * payment natively in Medusa and our column is a lie. Same for fulfilment, cancellation and
 * returns. A status that can disagree with reality is worse than no status.
 *
 * So the three dimensions are sourced very differently:
 *
 *   PAYMENT  — 100% DERIVED, never stored. captured/refunded amounts vs the order total.
 *   ORDER    — HYBRID. Only the stages Medusa has no concept of are stored (see STAGES);
 *              everything from Dispatched onwards is derived from Medusa's own truth.
 *   ISSUE    — STORED. It is a human judgement ("this came back damaged") that no amount of
 *              order data can tell us.
 *
 * ---------------------------------------------------------------------------------
 * RULE 2: A status change performs the real action.
 * ---------------------------------------------------------------------------------
 *
 * Setting "Dispatched" CREATES the fulfilment (stock leaves, COGS books, packaging draws).
 * Setting "Delivered" CAPTURES the COD. Setting "Returned" RESTOCKS. The status is the control
 * surface, not a sticker — which is the only way it can stay honest.
 */

/* ------------------------------------ order type ----------------------------------- */

/**
 * HOW the order was sold — and it changes almost everything downstream: whether stock is
 * touched, how cost of goods is worked out, and which stages the pipeline offers.
 *
 *   ready_stock — off the shelf. Website orders and normal manual orders. Reserves and cuts
 *                 real inventory; cost of goods comes from the FIFO batches.
 *   pre_order   — sold before it's made. Never touches inventory (the goods don't exist yet);
 *                 cost is a per-order production cost you enter. Full production pipeline.
 *   custom      — made to order, not in the catalogue at all. Same as pre_order, but the line
 *                 items are free-form rather than a catalogue product.
 *
 * The load-bearing rule: pre_order and custom line items carry NO variant_id, so Medusa never
 * reserves or deducts stock for them. That is what makes "ship directly, cost per order" safe.
 */
export const ORDER_TYPES = ["ready_stock", "pre_order", "custom"] as const
export type OrderType = (typeof ORDER_TYPES)[number]

export const ORDER_TYPE_META: Record<
  OrderType,
  { label: string; color: "grey" | "blue" | "purple"; touches_inventory: boolean; help: string }
> = {
  ready_stock: {
    label: "Ready Stock",
    color: "grey",
    touches_inventory: true,
    help: "Sold off the shelf. Reserves and cuts real inventory; costed from your FIFO batches.",
  },
  pre_order: {
    label: "Pre-order",
    color: "blue",
    touches_inventory: false,
    help:
      "Sold before it's made. No inventory is touched — you enter what it cost to produce, and " +
      "it moves through the production pipeline before it ships.",
  },
  custom: {
    label: "Custom",
    color: "purple",
    touches_inventory: false,
    help:
      "Made to order and not in your catalogue. Free-form items, a per-order production cost, " +
      "and the same production pipeline as a pre-order.",
  },
}

/** The two types that skip inventory entirely and cost per order. */
export const PRODUCTION_TYPES: OrderType[] = ["pre_order", "custom"]

/* ----------------------------------- order status ---------------------------------- */

export const ORDER_STATUSES = [
  "backorder",
  "new_order",
  "confirmed",
  "in_production",
  "ready_to_dispatch",
  "courier_booked",
  "dispatched",
  "delivered",
  "cancelled",
  "on_hold",
  "returned",
  "refunded",
] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

/**
 * The ONLY statuses we store. Each is a step that exists purely inside the business — Medusa
 * has no idea whether a vase is "in production" or "ready to dispatch".
 *
 * Everything else (dispatched, delivered, cancelled, returned, refunded) is DERIVED from
 * Medusa, so it can never contradict what actually happened.
 */
export const STORED_STAGES = [
  "new_order",
  "confirmed",
  "in_production",
  "ready_to_dispatch",
  "courier_booked",
  "on_hold",
] as const
export type StoredStage = (typeof STORED_STAGES)[number]

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; color: "grey" | "blue" | "green" | "orange" | "red" | "purple"; derived: boolean }
> = {
  backorder:         { label: "Backorders",        color: "orange", derived: true },
  new_order:         { label: "New Order",         color: "grey",   derived: false },
  confirmed:         { label: "Confirmed",         color: "blue",   derived: false },
  in_production:     { label: "In Production",     color: "purple", derived: false },
  ready_to_dispatch: { label: "Ready to Dispatch", color: "purple", derived: false },
  courier_booked:    { label: "Courier Booked",    color: "blue",   derived: false },
  on_hold:           { label: "On Hold",           color: "orange", derived: false },
  dispatched:        { label: "Dispatched",        color: "blue",   derived: true },
  delivered:         { label: "Delivered",         color: "green",  derived: true },
  cancelled:         { label: "Cancelled",         color: "red",    derived: true },
  returned:          { label: "Returned",          color: "orange", derived: true },
  refunded:          { label: "Refunded",          color: "red",    derived: true },
}

/**
 * What a transition is allowed to follow. Guards exist so the books can't be corrupted by a
 * click: you cannot deliver an order that never shipped, and you cannot dispatch one that
 * nobody confirmed.
 */
export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  backorder:         ["new_order", "cancelled", "on_hold"],
  new_order:         ["confirmed", "cancelled", "on_hold"],
  confirmed:         ["in_production", "ready_to_dispatch", "cancelled", "on_hold"],
  in_production:     ["ready_to_dispatch", "cancelled", "on_hold"],
  ready_to_dispatch: ["courier_booked", "dispatched", "cancelled", "on_hold"],
  courier_booked:    ["dispatched", "cancelled", "on_hold"],
  // Once goods have physically left via courier, the ways out are delivery, return, or cancellation
  // (RTO). If an order was marked Dispatched WITHOUT booking a courier (e.g. accidental bulk
  // dispatch), `allowedTransitions` also allows reverting back to `confirmed` (`!hasCourier`).
  dispatched:        ["delivered", "confirmed", "returned", "cancelled", "on_hold"],
  delivered:         ["returned", "refunded"],
  returned:          ["refunded"],
  on_hold:           ["confirmed", "in_production", "ready_to_dispatch", "cancelled"],
  cancelled:         [],
  refunded:          [],
}

/**
 * The production stages only exist for pre-order/custom. A ready-stock order goes straight from
 * confirmed to ready — there is nothing to "produce". Offering those buttons on a ready-stock
 * order would be inviting a meaningless click, so we strip them per type.
 *
 * `courier_booked` is deliberately NOT here: every order type can be booked with a courier
 * ("Send to Steadfast") before it ships, ready-stock website orders included.
 */
const PRODUCTION_ONLY_STATUSES: OrderStatus[] = [
  "in_production",
  "ready_to_dispatch",
]

export type TransitionOptions = {
  /**
   * Whether a courier parcel (consignment / tracking) has already been booked for this order.
   * Dispatched orders with a courier booking cannot be reverted back to `confirmed`.
   */
  hasCourier?: boolean
}

/**
 * What THIS type of order may do next. Same guards as ALLOWED_TRANSITIONS, minus the production
 * stages for ready-stock. Confirmed → dispatched becomes valid for ready-stock, because there's
 * no production step in between.
 *
 * Reverting `dispatched` → `confirmed` is only offered when NO courier has been booked
 * (`!opts?.hasCourier`), letting staff undo an accidental manual/bulk dispatch.
 */
export function allowedTransitions(
  type: OrderType,
  from: OrderStatus,
  opts?: TransitionOptions
): OrderStatus[] {
  let base = ALLOWED_TRANSITIONS[from] ?? []
  if (from === "dispatched" && opts?.hasCourier) {
    base = base.filter((s) => s !== "confirmed")
  }
  if (PRODUCTION_TYPES.includes(type)) return [...base]

  // Ready-stock: drop the production stages, and let "confirmed" reach "dispatched" and
  // "courier_booked" directly (no production step in between).
  const stripped = base.filter((s) => !PRODUCTION_ONLY_STATUSES.includes(s))
  if (from === "confirmed") {
    if (!stripped.includes("dispatched")) stripped.unshift("dispatched")
    if (!stripped.includes("courier_booked")) stripped.unshift("courier_booked")
  }
  return stripped
}

/** Stored stages offered for a type — powers the stage dropdown, per type. */
export function storedStagesFor(type: OrderType): StoredStage[] {
  if (PRODUCTION_TYPES.includes(type)) return [...STORED_STAGES]
  return STORED_STAGES.filter((s) => !PRODUCTION_ONLY_STATUSES.includes(s as OrderStatus))
}

/* ------------------------------------ the pipeline --------------------------------- */

/**
 * The happy path, in order. An order walks this line from left to right and every step is a
 * place it can legitimately sit — which is what makes it drawable as a timeline.
 *
 * ORDER_PIPELINE is deliberately NOT the same list as ORDER_STATUSES: the four below are
 * excluded because they are not steps on the way anywhere.
 */
export const ORDER_PIPELINE = [
  "backorder",
  "new_order",
  "confirmed",
  "in_production",
  "ready_to_dispatch",
  "courier_booked",
  "dispatched",
  "delivered",
] as const

/**
 * The exits. None of these is a stage in a journey — they are things that HAPPEN to an order and
 * stop (or suspend) it, so they can't sit on the timeline without implying every order should
 * eventually reach them. They're offered as separate actions instead.
 *
 *   on_hold   — paused; it rejoins the pipeline where it left off.
 *   cancelled / returned / refunded — the order came off the line.
 */
export const EXCEPTION_STATUSES = ["on_hold", "cancelled", "returned", "refunded"] as const
export type ExceptionStatus = (typeof EXCEPTION_STATUSES)[number]

export function isExceptionStatus(s: OrderStatus): s is ExceptionStatus {
  return (EXCEPTION_STATUSES as readonly OrderStatus[]).includes(s)
}

/**
 * The pipeline THIS type of order actually walks. Ready-stock has no workshop, so it goes
 * straight from confirmed to dispatched — drawing "In Production" on its timeline would promise
 * a step that will never happen.
 */
export function orderPipelineFor(type: OrderType): OrderStatus[] {
  const base = [...ORDER_PIPELINE] as OrderStatus[]
  if (PRODUCTION_TYPES.includes(type)) return base
  return base.filter((s) => !PRODUCTION_ONLY_STATUSES.includes(s))
}

/* ---------------------------------- payment status --------------------------------- */

export const PAYMENT_STATUSES = [
  "unpaid",
  "advance_paid",
  "partially_paid",
  "paid",
  "cod",
  /** Some of the money went back, not all — a goodwill or partial refund. */
  "partially_refunded",
  "refunded",
] as const
export type OrderPaymentStatus = (typeof PAYMENT_STATUSES)[number]

export const PAYMENT_STATUS_META: Record<
  OrderPaymentStatus,
  { label: string; color: "grey" | "blue" | "green" | "orange" | "red" }
> = {
  unpaid:         { label: "Unpaid",           color: "red" },
  advance_paid:   { label: "Advance Paid",     color: "blue" },
  partially_paid: { label: "Partially Paid",   color: "orange" },
  paid:           { label: "Paid",             color: "green" },
  cod:            { label: "Cash on Delivery", color: "grey" },
  partially_refunded: { label: "Partially Refunded", color: "orange" },
  refunded:       { label: "Refunded",         color: "red" },
}

/* ----------------------------------- issue status ---------------------------------- */

export const ISSUE_STATUSES = [
  "none",
  "returned",
  "damaged",
  "wrong_product",
  "exchange_requested",
  "refunded",
] as const
export type IssueStatus = (typeof ISSUE_STATUSES)[number]

export const ISSUE_STATUS_META: Record<
  IssueStatus,
  { label: string; color: "grey" | "blue" | "green" | "orange" | "red"; help: string }
> = {
  none: {
    label: "None",
    color: "grey",
    help: "Nothing wrong with this order.",
  },
  returned: {
    label: "Returned",
    color: "orange",
    help: "The parcel came back. Goods go back on the shelf and their COGS reverses.",
  },
  damaged: {
    label: "Damaged",
    color: "red",
    help:
      "Goods were destroyed in transit. They are NOT restocked — they are written off at cost, " +
      "so the loss is real and visible. Record any courier compensation as Other income.",
  },
  wrong_product: {
    label: "Wrong Product",
    color: "orange",
    help: "We shipped the wrong item. It comes back to stock and the right one goes out.",
  },
  exchange_requested: {
    label: "Exchange Requested",
    color: "blue",
    help: "The customer wants a swap. The old item returns to stock; the replacement ships out.",
  },
  refunded: {
    label: "Refunded",
    color: "red",
    help: "Money was given back to the customer.",
  },
}

/**
 * Issue statuses are REASONS, not mechanisms — they only record WHY.
 *
 * The MECHANISM lives in RESOLUTION_TYPES below: resolving an issue performs the real action
 * (restock, refund, exchange, write-off, rebook) and sets issue_status as a byproduct, so an
 * issue is never a bare label that changes nothing.
 */

/* ----------------------------------- resolutions ----------------------------------- */

/**
 * WHO caused the problem — drives who bears the delivery cost and whether the customer paid
 * anything toward the return.
 *   our_fault — we shipped wrong/damaged: a free reship, no customer charge.
 *   customer  — changed mind / refused / ordered by mistake: they may bear delivery.
 */
export const FAULTS = ["our_fault", "customer"] as const
export type Fault = (typeof FAULTS)[number]

/**
 * HOW an order issue is resolved. Each maps to a real action (see the resolve workflow) and, as a
 * byproduct, an issue_status. This is the single control surface for after-sales.
 */
export const RESOLUTION_TYPES = [
  "rebook_courier",
  "return_only",
  "return_refund",
  "exchange",
  "rto_refused",
  "damaged_in_transit",
  "damaged_on_return",
  "wrong_slip_correction",
] as const
export type ResolutionType = (typeof RESOLUTION_TYPES)[number]

export const RESOLUTION_META: Record<
  ResolutionType,
  { label: string; help: string }
> = {
  rebook_courier: {
    label: "Rebook courier (missed pickup)",
    help: "The pickup was missed. Book the same parcel again for the next day. No money moves.",
  },
  return_only: {
    label: "Returned — customer paid toward it",
    help: "The parcel comes back and restocks. No advance was taken so there is nothing to refund; enter whatever the customer put toward the return and the loss becomes the courier fee minus that.",
  },
  return_refund: {
    label: "Returned — refund the advance",
    help: "The parcel comes back and restocks, and an advance already taken on the order is returned to the customer. Only offered when the order actually holds an advance.",
  },
  exchange: {
    label: "Exchange (send a replacement)",
    help: "The wrong/faulty item comes back; the correct one ships as its own order. Free delivery if it was our mistake.",
  },
  rto_refused: {
    label: "Refused on delivery (COD)",
    help: "The customer would not accept the COD parcel. It comes back and restocks, nothing was ever paid, and we bear the full courier fee the courier charged us.",
  },
  damaged_in_transit: {
    label: "Damaged in transit (write off)",
    help: "Destroyed on the way — NOT restocked. Written off at cost; record any courier compensation as Other income.",
  },
  /**
   * RETIRED as a choice — damage is now a tick on the receive step ("it came back damaged"), because
   * you only know the condition once the parcel is physically in your hands. Kept in the type and
   * the DB check constraint so historical orders resolved this way still read correctly.
   */
  damaged_on_return: {
    label: "Came back damaged",
    help: "Returned and arrived broken: restocked, then written off as damage so the loss shows as shrinkage. Now recorded by ticking 'it came back damaged' when receiving the goods.",
  },
  wrong_slip_correction: {
    label: "Wrong packing slip (goods correct)",
    help: "The right product shipped with the wrong paperwork. Nothing moves in stock or cash — just recorded.",
  },
}

/**
 * The issue_status a resolution leaves on the order. Exchange depends on fault: our mistake reads
 * as "wrong_product", a customer swap as "exchange_requested".
 */
export function issueForResolution(resolution: ResolutionType, fault?: Fault | null): IssueStatus {
  switch (resolution) {
    case "return_only":
    case "rto_refused":
    case "damaged_on_return":
      return "returned"
    case "return_refund":
      return "refunded"
    case "exchange":
      return fault === "customer" ? "exchange_requested" : "wrong_product"
    case "damaged_in_transit":
      return "damaged"
    case "rebook_courier":
    case "wrong_slip_correction":
    default:
      return "none"
  }
}

