import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { buildCsv, type CsvColumn } from "../../../../lib/csv"
import { computeOrderEconomics, type OrderEconomics } from "../../../../lib/orders/order-economics"
import {
  ISSUE_STATUS_META,
  ORDER_STATUS_META,
  ORDER_TYPE_META,
  PAYMENT_STATUS_META,
} from "../../../../modules/orderProcessing/constants"

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

type ContactInfo = {
  email: string
  name: string
  phone: string
  address: string
  city: string
  province: string
  postal_code: string
  country_code: string
}

type OrderExportRow = OrderEconomics & { contact: ContactInfo }

const label = (meta: Record<string, { label: string }>, key: string | null | undefined) =>
  key ? meta[key]?.label ?? key : ""

const COLUMNS: CsvColumn<OrderExportRow>[] = [
  { header: "Order #", value: (r) => r.display_id },
  { header: "Order ID", value: (r) => r.order_id },
  { header: "Order Date", value: (r) => (r.created_at ? new Date(r.created_at).toISOString() : "") },
  { header: "Customer Name", value: (r) => r.contact.name || (r.customer !== "—" ? r.customer : "") },
  { header: "Email", value: (r) => r.contact.email },
  { header: "Phone", value: (r) => r.contact.phone },
  { header: "Address", value: (r) => r.contact.address },
  { header: "City / District", value: (r) => r.contact.city },
  { header: "Province", value: (r) => r.contact.province },
  { header: "Postal Code", value: (r) => r.contact.postal_code },
  { header: "Country", value: (r) => r.contact.country_code },
  { header: "Items", value: (r) => r.items_summary ?? "" },
  { header: "Units", value: (r) => (r.items ?? []).reduce((s, i) => s + (Number(i.quantity) || 0), 0) },
  { header: "Order Type", value: (r) => label(ORDER_TYPE_META, r.order_type) },
  { header: "Source", value: (r) => (r.source === "manual" ? "Manual" : "Website") },
  { header: "Order Status", value: (r) => label(ORDER_STATUS_META, r.order_status) },
  { header: "Payment Status", value: (r) => label(PAYMENT_STATUS_META, r.payment_status) },
  {
    header: "Issue",
    value: (r) => (r.issue_status && r.issue_status !== "none" ? label(ISSUE_STATUS_META, r.issue_status) : ""),
  },
  { header: "Currency", value: (r) => String(r.currency_code ?? "bdt").toUpperCase() },
  { header: "Order Total", value: (r) => round2(r.total) },
  { header: "Product Revenue", value: (r) => round2(r.product_revenue) },
  { header: "Delivery Charged", value: (r) => round2(r.delivery_charged) },
  { header: "Paid", value: (r) => round2(r.captured) },
  { header: "Refunded", value: (r) => round2(r.refunded) },
  { header: "Outstanding", value: (r) => round2(r.outstanding) },
  { header: "COD Amount", value: (r) => round2(r.cod_amount) },
  { header: "Courier", value: (r) => r.courier_id ?? "" },
  { header: "Consignment ID", value: (r) => r.consignment_id ?? "" },
  { header: "Tracking", value: (r) => r.tracking ?? "" },
  { header: "Courier Status", value: (r) => r.courier_status ?? "" },
  { header: "Courier Cost", value: (r) => round2(r.courier_cost) },
  { header: "COGS", value: (r) => round2(r.cogs) },
  { header: "Net Profit", value: (r) => round2(r.net_profit) },
  { header: "Units Shipped", value: (r) => r.units_shipped },
  { header: "Units Returned", value: (r) => r.units_coming_back },
  { header: "Replaces Order #", value: (r) => r.replaces_display_id ?? "" },
  { header: "Replaced By Order #", value: (r) => r.replaced_by_display_id ?? "" },
  { header: "Note", value: (r) => r.note ?? "" },
]

const EMPTY_CONTACT: ContactInfo = {
  email: "",
  name: "",
  phone: "",
  address: "",
  city: "",
  province: "",
  postal_code: "",
  country_code: "",
}

const str = (v: unknown) => String(v ?? "").trim()

/**
 * GET /admin/exports/orders[?from=YYYY-MM-DD&to=YYYY-MM-DD&status=&payment=&type=&source=&q=]
 *
 * One row per order: customer contact + delivery address, items, the same derived order/payment
 * statuses the Order Processing queue shows, cash collected, courier details and per-order P&L.
 * Figures come from computeOrderEconomics so the CSV always agrees with the admin screens.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { from, to, status, payment, type, source, q } = (req.query ?? {}) as Record<
    string,
    string | undefined
  >

  if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) {
    res.status(400).json({ message: "Dates must be in YYYY-MM-DD format." })
    return
  }

  const all = await computeOrderEconomics(req.scope, {
    from: from ? new Date(`${from}T00:00:00.000Z`) : undefined,
    to: to ? new Date(`${to}T23:59:59.999Z`) : undefined,
  })

  let rows = all
  if (status && status !== "all") rows = rows.filter((r) => r.order_status === status)
  if (payment && payment !== "all") rows = rows.filter((r) => r.payment_status === payment)
  if (type && type !== "all") rows = rows.filter((r) => r.order_type === type)
  if (source && source !== "all") rows = rows.filter((r) => r.source === source)

  // Contact details in a separate, relation-only query (never alongside totals — see
  // order-economics.ts for why mixing them zeroes the figures). Fetched by id in chunks.
  const contactById = new Map<string, ContactInfo>()
  const ids = rows.map((r) => r.order_id)
  const CHUNK = 200
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "email",
        "shipping_address.first_name",
        "shipping_address.last_name",
        "shipping_address.phone",
        "shipping_address.address_1",
        "shipping_address.address_2",
        "shipping_address.city",
        "shipping_address.province",
        "shipping_address.postal_code",
        "shipping_address.country_code",
        "billing_address.phone",
      ],
      filters: { id: ids.slice(i, i + CHUNK) },
    })
    for (const o of (data ?? []) as any[]) {
      const sa = o.shipping_address ?? {}
      contactById.set(o.id, {
        email: str(o.email),
        name: [str(sa.first_name), str(sa.last_name)].filter(Boolean).join(" "),
        phone: str(sa.phone) || str(o.billing_address?.phone),
        address: [str(sa.address_1), str(sa.address_2)].filter(Boolean).join(", "),
        city: str(sa.city),
        province: str(sa.province),
        postal_code: str(sa.postal_code),
        country_code: str(sa.country_code).toUpperCase(),
      })
    }
  }

  let exportRows: OrderExportRow[] = rows.map((r) => ({
    ...r,
    contact: contactById.get(r.order_id) ?? EMPTY_CONTACT,
  }))

  const search = str(q).toLowerCase()
  if (search) {
    exportRows = exportRows.filter((r) =>
      [
        r.display_id,
        `#${r.display_id}`,
        r.customer,
        r.contact.name,
        r.contact.email,
        r.contact.phone,
        r.contact.city,
        r.items_summary,
        r.tracking,
        r.consignment_id,
      ]
        .map((v) => String(v ?? ""))
        .join(" ")
        .toLowerCase()
        .includes(search)
    )
  }

  exportRows.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))

  const csv = buildCsv(COLUMNS, exportRows)
  const rangeTag =
    from || to ? `${from ?? "start"}_to_${to ?? new Date().toISOString().slice(0, 10)}` : new Date().toISOString().slice(0, 10)
  const filename = `orders-${rangeTag}.csv`

  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`)
  res.setHeader("Cache-Control", "no-store")
  res.status(200).send(csv)
}
