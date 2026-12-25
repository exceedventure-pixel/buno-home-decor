import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { buildCsv, type CsvColumn } from "../../../../lib/csv"

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

type CustomerExportRow = {
  id: string
  first_name: string
  last_name: string
  full_name: string
  email: string
  phone: string
  account_type: "Registered" | "Guest"
  company_name: string
  groups: string
  address: string
  city: string
  province: string
  postal_code: string
  country_code: string
  orders_count: number
  total_spent: number
  currency_code: string
  created_at: string
}

const COLUMNS: CsvColumn<CustomerExportRow>[] = [
  { header: "Customer ID", value: (r) => r.id },
  { header: "First Name", value: (r) => r.first_name },
  { header: "Last Name", value: (r) => r.last_name },
  { header: "Full Name", value: (r) => r.full_name },
  { header: "Email", value: (r) => r.email },
  { header: "Phone", value: (r) => r.phone },
  { header: "Account Type", value: (r) => r.account_type },
  { header: "Company", value: (r) => r.company_name },
  { header: "Customer Groups", value: (r) => r.groups },
  { header: "Address", value: (r) => r.address },
  { header: "City / District", value: (r) => r.city },
  { header: "Province", value: (r) => r.province },
  { header: "Postal Code", value: (r) => r.postal_code },
  { header: "Country", value: (r) => r.country_code },
  { header: "Orders Count", value: (r) => r.orders_count },
  { header: "Total Spent", value: (r) => r.total_spent },
  { header: "Currency", value: (r) => r.currency_code },
  { header: "Created At", value: (r) => r.created_at },
]

/**
 * GET /admin/exports/customers[?q=&account=all|registered|guest]
 *
 * Streams a complete UTF-8 CSV of store customers (including phone/address fallbacks from
 * saved addresses or latest orders, plus non-canceled order count and total spend).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { q, account } = (req.query ?? {}) as {
    q?: string
    account?: "all" | "registered" | "guest"
  }

  const PAGE = 200
  const customers: any[] = []
  let skip = 0
  for (;;) {
    const { data } = await query.graph({
      entity: "customer",
      fields: [
        "id",
        "email",
        "first_name",
        "last_name",
        "company_name",
        "phone",
        "has_account",
        "created_at",
        "groups.name",
        "addresses.first_name",
        "addresses.last_name",
        "addresses.phone",
        "addresses.address_1",
        "addresses.address_2",
        "addresses.city",
        "addresses.province",
        "addresses.postal_code",
        "addresses.country_code",
        "addresses.is_default_shipping",
        "addresses.is_default_billing",
      ],
      pagination: { skip, take: PAGE },
    })
    customers.push(...(data ?? []))
    if (!data || data.length < PAGE) break
    skip += data.length
  }

  // Two separate order queries on purpose: requesting order `total` alongside relations like
  // `shipping_address` in Medusa's query.graph zeroes item_total (see order-economics.ts).
  const orderTotals: any[] = []
  const orderAddresses: any[] = []
  let oSkip = 0
  for (;;) {
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "customer_id", "canceled_at", "total", "currency_code", "created_at"],
      pagination: { skip: oSkip, take: PAGE },
    })
    orderTotals.push(...(data ?? []))
    if (!data || data.length < PAGE) break
    oSkip += data.length
  }

  let aSkip = 0
  for (;;) {
    const { data } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "customer_id",
        "created_at",
        "shipping_address.first_name",
        "shipping_address.last_name",
        "shipping_address.phone",
        "shipping_address.address_1",
        "shipping_address.address_2",
        "shipping_address.city",
        "shipping_address.province",
        "shipping_address.postal_code",
        "shipping_address.country_code",
      ],
      pagination: { skip: aSkip, take: PAGE },
    })
    orderAddresses.push(...(data ?? []))
    if (!data || data.length < PAGE) break
    aSkip += data.length
  }

  const statsByCustomer = new Map<
    string,
    { count: number; spent: number; currency: string }
  >()
  for (const o of orderTotals) {
    if (!o?.customer_id || o.canceled_at) continue
    const prev = statsByCustomer.get(o.customer_id) ?? {
      count: 0,
      spent: 0,
      currency: String(o.currency_code ?? "bdt").toUpperCase(),
    }
    prev.count += 1
    prev.spent += num(o.total)
    if (o.currency_code) prev.currency = String(o.currency_code).toUpperCase()
    statsByCustomer.set(o.customer_id, prev)
  }

  // Latest shipping address per customer for guest orders that didn't save a profile address.
  const latestOrderAddr = new Map<string, { ts: number; addr: any }>()
  for (const o of orderAddresses) {
    if (!o?.customer_id || !o?.shipping_address) continue
    const ts = new Date(o.created_at ?? 0).getTime() || 0
    const cur = latestOrderAddr.get(o.customer_id)
    if (!cur || ts >= cur.ts) {
      latestOrderAddr.set(o.customer_id, { ts, addr: o.shipping_address })
    }
  }

  customers.sort(
    (a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()
  )

  const search = (q ?? "").trim().toLowerCase()

  const rows: CustomerExportRow[] = []
  for (const c of customers) {
    const isRegistered = Boolean(c.has_account)
    if (account === "registered" && !isRegistered) continue
    if (account === "guest" && isRegistered) continue

    const addrs = (c.addresses ?? []) as any[]
    const primaryAddr =
      addrs.find((a) => a?.is_default_shipping) ??
      addrs.find((a) => a?.is_default_billing) ??
      addrs[0] ??
      latestOrderAddr.get(c.id)?.addr ??
      null

    const firstName = String(c.first_name || primaryAddr?.first_name || "").trim()
    const lastName = String(c.last_name || primaryAddr?.last_name || "").trim()
    const fullName = [firstName, lastName].filter(Boolean).join(" ")
    const email = String(c.email ?? "").trim()
    const phone = String(c.phone || primaryAddr?.phone || "").trim()
    const company = String(c.company_name ?? "").trim()
    const groups = ((c.groups ?? []) as any[])
      .map((g) => g?.name)
      .filter(Boolean)
      .join("; ")

    const addrLine = [primaryAddr?.address_1, primaryAddr?.address_2]
      .map((s) => String(s ?? "").trim())
      .filter(Boolean)
      .join(", ")
    const city = String(primaryAddr?.city ?? "").trim()
    const province = String(primaryAddr?.province ?? "").trim()
    const postalCode = String(primaryAddr?.postal_code ?? "").trim()
    const country = String(primaryAddr?.country_code ?? "").trim().toUpperCase()

    if (search) {
      const haystack = [fullName, email, phone, company, city, addrLine, groups]
        .join(" ")
        .toLowerCase()
      if (!haystack.includes(search)) continue
    }

    const stats = statsByCustomer.get(c.id)

    rows.push({
      id: c.id,
      first_name: firstName,
      last_name: lastName,
      full_name: fullName,
      email,
      phone,
      account_type: isRegistered ? "Registered" : "Guest",
      company_name: company,
      groups,
      address: addrLine,
      city,
      province,
      postal_code: postalCode,
      country_code: country,
      orders_count: stats?.count ?? 0,
      total_spent: Math.round((stats?.spent ?? 0) * 100) / 100,
      currency_code: stats?.currency ?? "BDT",
      created_at: c.created_at ? new Date(c.created_at).toISOString() : "",
    })
  }

  const csv = buildCsv(COLUMNS, rows)
  const dateTag = new Date().toISOString().slice(0, 10)
  const filename = `customers-${dateTag}.csv`

  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`)
  res.setHeader("Cache-Control", "no-store")
  res.status(200).send(csv)
}
